import type { AST, Scope, SourceCode } from 'eslint';
import type {
	ArrayExpression,
	ArrowFunctionExpression,
	CallExpression,
	FunctionDeclaration,
	FunctionExpression,
	Identifier,
	Node
} from 'estree';
import { getKeyName } from './config-keys.ts';

/** A function, which may be a component, and whose body runs later. */
export type ComponentFunction =
	| FunctionDeclaration
	| FunctionExpression
	| ArrowFunctionExpression;

// A node that only wraps another expression without changing its value.
type TransparentWrapper = Node & { expression: Node };

// A name's variable and its single definition.
type SingleBinding = {
	variable: Scope.Variable;
	def: Scope.Definition;
};

// A name a declarator declares, as ESLint records its definition.
type VariableDefinition = Extract<Scope.Definition, { type: 'Variable' }>;

// Looks a name up from a scope.
type ScopeFinder<T> = (scope: Scope.Scope, name: string) => T | null;

/** A name destructured off a value: the value, and the key it reads. */
export type DestructuredRead = { object: Node; key: string };

// A name a Vue template expression reads, as vue-eslint-parser records it on
// the expression's container: the identifier, and the template variable
// (`v-for`, `v-slot`) that binds it, or null when the `<script>` does.
type TemplateReference = { id: object; variable: object | null };

// The structural minimum to walk a node's ancestors, across the ESTree and Vue
// template node kinds alike.
type ParentedNode = {
	type: string;
	range?: AST.Range | undefined;
	parent?: ParentedNode | null;
	references?: ReadonlyArray<TemplateReference>;
};

type TemplateContainer = ParentedNode & {
	references: ReadonlyArray<TemplateReference>;
};

// Where a value ends up: the node it's written in once passed on as part of
// the values around it, and the value as written there.
type ValuePlace = { holder: Node; value: Node };

// Whether `value`, written in `holder`, is passed on as part of it.
type PassesOn = (holder: Node, value: Node) => boolean;

// Type-only wrappers (`as`, `satisfies`, `!`, `<T>`, and type arguments given
// without a call, `sv<T>`), which the TypeScript parser adds and ESTree's own
// node types don't list, and the optional-chain wrapper around `a?.b` /
// `a?.()`.
const TRANSPARENT_WRAPPER_TYPES: ReadonlySet<string> = new Set([
	'ChainExpression',
	'TSAsExpression',
	'TSInstantiationExpression',
	'TSNonNullExpression',
	'TSSatisfiesExpression',
	'TSTypeAssertion'
]);

/** Whether `node` is a type-only or optional-chain wrapper of another. */
export const isTransparentWrapper = (node: {
	type: string;
}): node is TransparentWrapper =>
	TRANSPARENT_WRAPPER_TYPES.has(node.type) && 'expression' in node;

// The expression a chain of transparent wrappers stands for: `x as const`,
// `x satisfies T` and `x!` are read as `x`.
export const unwrapExpression = (node: Node): Node => {
	let current = node;

	while (isTransparentWrapper(current)) {
		current = current.expression;
	}

	return current;
};

const isTemplateContainer = (node: ParentedNode): node is TemplateContainer =>
	node.type === 'VExpressionContainer' && node.references !== undefined;

/**
 * The Vue template expression container `node` sits in, or null outside a Vue
 * template (any other file only pays for the parser-services check).
 */
export const findTemplateContainer = (
	node: ParentedNode,
	sourceCode: SourceCode
): TemplateContainer | null => {
	if (
		typeof sourceCode.parserServices.defineTemplateBodyVisitor !==
		'function'
	) {
		return null;
	}

	let current = node.parent;

	while (current) {
		if (isTemplateContainer(current)) {
			return current;
		}

		current = current.parent;
	}

	return null;
};

/** Whether `node` is written in a Vue template expression. */
export const isInTemplate = (node: Node, sourceCode: SourceCode): boolean =>
	findTemplateContainer(node, sourceCode) !== null;

// The innermost scope the program node owns — the module scope holding the
// file's own bindings, rather than the global one `getScope()` hands back for
// a Program.
export const getModuleScope = (sourceCode: SourceCode): Scope.Scope =>
	/* c8 ignore next -- a Program node always owns a scope */
	sourceCode.scopeManager.acquire(sourceCode.ast, true) ??
	sourceCode.getScope(sourceCode.ast);

/**
 * The scope a name read at `node` is looked up from. A Vue template expression
 * gets a scope of its own that never reaches the `<script>` bindings it names,
 * so it reads the script's module scope instead — unless the template itself
 * binds the name (`v-for`, `v-slot`), which is null: nothing it can be
 * resolved to statically.
 */
export const getLookupScope = (
	node: Node,
	sourceCode: SourceCode
): Scope.Scope | null => {
	const container = findTemplateContainer(node, sourceCode);

	if (container === null) {
		return sourceCode.getScope(node);
	}

	const isTemplateBound = container.references.some(
		(reference) => reference.id === node && reference.variable !== null
	);

	if (isTemplateBound) {
		return null;
	}

	return getModuleScope(sourceCode);
};

// Walks outward so shadowing is respected.
export const findVariable = (
	scope: Scope.Scope,
	name: string
): Scope.Variable | null => {
	let current: Scope.Scope | null = scope;

	while (current) {
		const variable = current.set.get(name);

		if (variable) {
			return variable;
		}

		current = current.upper;
	}

	return null;
};

/**
 * What `find` finds for an identifier's name, looked up from where
 * `getLookupScope` says it's read. Null when nothing is found there, or a Vue
 * template binds the name.
 */
export const findInLookupScope = <T>(
	node: Identifier,
	sourceCode: SourceCode,
	find: ScopeFinder<T>
): T | null => {
	const scope = getLookupScope(node, sourceCode);

	if (scope === null) {
		return null;
	}

	return find(scope, node.name);
};

// Whether a definition the TypeScript parser records declares no value of its
// own: a type alias, interface or type parameter, or a function overload
// signature. Read as strings, as ESLint's own types list none of these kinds.
const isTypeOnlyDef = (def: Scope.Definition): boolean => {
	const kind: string = def.type;
	const nodeType: string = def.node.type;

	return kind === 'Type' || nodeType === 'TSDeclareFunction';
};

// The one value definition `name` resolves to, with the scope it's declared
// in, or null when it's unbound or declared more than once. A type sharing the
// name (`type Size = keyof typeof Size`) doesn't count as another declaration.
export const findSingleBinding = (
	scope: Scope.Scope,
	name: string
): SingleBinding | null => {
	const variable = findVariable(scope, name);

	if (!variable) {
		return null;
	}

	const [def, extra] = variable.defs.filter((item) => !isTypeOnlyDef(item));

	// A global has no definition, a redeclared name more than one
	if (def === undefined || extra !== undefined) {
		return null;
	}

	return { variable, def };
};

const isRangeWithin = (
	[start, end]: AST.Range,
	[containerStart, containerEnd]: AST.Range
): boolean => start >= containerStart && end <= containerEnd;

// Whether `node` is a function, whose body runs later than where it's written.
export const isComponentFunction = (node: {
	type: string;
}): node is ComponentFunction =>
	node.type === 'FunctionDeclaration' ||
	node.type === 'FunctionExpression' ||
	node.type === 'ArrowFunctionExpression';

// Whether `node` is a Svelte `{@const name = value}` tag, which declares its
// names as a `const` does.
const isSvelteConst = (node: { type: string }): boolean =>
	node.type === 'SvelteConstTag';

// Whether a definition is a `const`'s: a declaration's, or a Svelte
// `{@const}` tag's.
const isConstDef = (def: Scope.Definition): def is VariableDefinition =>
	def.type === 'Variable' &&
	(def.parent.kind === 'const' || isSvelteConst(def.parent));

// Whether `node` runs later than the code around it: a function body, a class
// field's value, or a Vue or Svelte template expression.
const isDeferred = (node: ParentedNode): boolean =>
	isComponentFunction(node) ||
	node.type === 'PropertyDefinition' ||
	node.type === 'VExpressionContainer' ||
	node.type.startsWith('Svelte');

// Whether reading a `const` at `node` may run before its `declarator` has
// set it: the read is written before the declarator ends, and no deferred
// code between them puts it off. Such a read throws at runtime, and following
// it is the only way a chain of `const` reads can loop (`const a = [a]`,
// `const a = [b]; const b = [a]`), so it's never followed. Neither is a read
// in a Svelte `{@const}` tag of one a later tag declares.
const isReadBeforeInit = (
	node: Identifier,
	declarator: Node,
	sourceCode: SourceCode
): boolean => {
	const declared = sourceCode.getRange(declarator);

	if (sourceCode.getRange(node)[0] >= declared[1]) {
		return false;
	}

	const read: ParentedNode = node;
	const { parent }: ParentedNode = declarator;
	const isInMarkup = parent != null && isSvelteConst(parent);
	let current = read.parent;

	while (current && !isDeferred(current)) {
		if (current.range && isRangeWithin(declared, current.range)) {
			return true;
		}

		current = current.parent;
	}

	return isInMarkup && current != null && isSvelteConst(current);
};

// The initializer of a `const name = <value>` definition, or null for any other
// kind of definition — let/var, imports, function parameters — and for a
// destructuring pattern.
export const getConstDefInit = (def: Scope.Definition): Node | null => {
	if (!isConstDef(def) || def.node.id.type !== 'Identifier') {
		return null;
	}

	const { init } = def.node;

	// An ambient `declare const` has a type but no value to read
	if (!init) {
		return null;
	}

	return unwrapExpression(init);
};

/**
 * The value and key a `const { key: name } = value` definition binds `name`
 * to. Null for any other definition, and for a name a nested pattern, a
 * default value, a rest element or a computed key binds.
 */
export const getDestructuredRead = (
	node: Identifier,
	sourceCode: SourceCode
): DestructuredRead | null => {
	const binding = findInLookupScope(node, sourceCode, findSingleBinding);

	if (binding === null) {
		return null;
	}

	const { def } = binding;

	if (
		!isConstDef(def) ||
		def.node.id.type !== 'ObjectPattern' ||
		!def.node.init
	) {
		return null;
	}

	for (const property of def.node.id.properties) {
		if (
			property.type === 'Property' &&
			property.value.type === 'Identifier' &&
			property.value.name === node.name
		) {
			const key = getKeyName(property);

			if (key === null) {
				return null;
			}

			return { object: unwrapExpression(def.node.init), key };
		}
	}

	return null;
};

// Follows `const` bindings so a hoisted constant (`const base = 'flex'`) is
// analyzed as its value. Returns the original node when it doesn't resolve to
// a readable const, or when the read may run before the const is set
// (`const list = ['flex', list]`).
export const resolveStaticValue = (
	node: Node,
	sourceCode: SourceCode
): Node => {
	let current = unwrapExpression(node);

	while (current.type === 'Identifier') {
		const binding = findInLookupScope(
			current,
			sourceCode,
			findSingleBinding
		);

		if (binding === null) {
			return current;
		}

		const init = getConstDefInit(binding.def);

		if (!init || isReadBeforeInit(current, binding.def.node, sourceCode)) {
			return current;
		}

		current = init;
	}

	return current;
};

// A config container (`variants`, a variant's value record, a compound array,
// …) read through `const` bindings, like a class value is. Undefined stays
// undefined, for a config key that isn't set.
export const resolveContainer = (
	node: Node | undefined,
	sourceCode: SourceCode
): Node | undefined => {
	if (node === undefined) {
		return undefined;
	}

	return resolveStaticValue(node, sourceCode);
};

// A list config value (`compoundVariants`, a group's slots, …) read through
// `const` bindings, or null when it's unset or not an array literal.
export const resolveArray = (
	node: Node | undefined,
	sourceCode: SourceCode
): ArrayExpression | null => {
	const list = resolveContainer(node, sourceCode);

	if (list === undefined || list.type !== 'ArrayExpression') {
		return null;
	}

	return list;
};

// Whether `node` is written inside `container`, rather than in a `const`
// declared elsewhere that other code may share.
export const isWithinNode = (
	sourceCode: SourceCode,
	node: Node,
	container: Node
): boolean =>
	isRangeWithin(sourceCode.getRange(node), sourceCode.getRange(container));

// Whether `node` is declared inside an `export` declaration.
export const isExportedDeclaration = (
	sourceCode: SourceCode,
	node: Node
): boolean =>
	sourceCode
		.getAncestors(node)
		.some((ancestor) => ancestor.type === 'ExportNamedDeclaration');

// Whether `arg` names a `const` holding `config` that nothing else reads: only
// `arg` reads it, and it isn't exported to other modules.
const readsUnsharedConst = (
	sourceCode: SourceCode,
	arg: Node,
	config: Node
): boolean => {
	const name = unwrapExpression(arg);

	if (name.type !== 'Identifier') {
		return false;
	}

	const binding = findInLookupScope(name, sourceCode, findSingleBinding);

	if (binding === null || getConstDefInit(binding.def) !== config) {
		return false;
	}

	const reads = binding.variable.references.filter((reference) =>
		reference.isRead()
	);

	return (
		reads.length === 1 &&
		!isExportedDeclaration(sourceCode, binding.def.node)
	);
};

/**
 * Whether the config `call` reads may be read by other calls too: it isn't
 * written in the call, nor in a `const` only the call reads. A fix there is
 * applied for all of them, so it can't rest on what this call inherits.
 */
export const isSharedConfig = (
	sourceCode: SourceCode,
	config: Node,
	call: CallExpression
): boolean =>
	!isWithinNode(sourceCode, config, call) &&
	!call.arguments.some((arg) => readsUnsharedConst(sourceCode, arg, config));

/**
 * Where `node` ends up, past every ancestor that passes it on.
 */
export const findValuePlace = (
	node: Node,
	sourceCode: SourceCode,
	passesOn: PassesOn
): ValuePlace => {
	let holder: Node = sourceCode.ast;
	let value = node;

	for (const ancestor of sourceCode.getAncestors(node).reverse()) {
		if (!passesOn(ancestor, value)) {
			holder = ancestor;
			break;
		}

		value = ancestor;
	}

	return { holder, value };
};

/**
 * Whether the value of `node` is named as a parent in this file: written as an
 * `extend` value, or held in a variable read there, straight or through other
 * variables.
 */
export const isExtendedInFile = (
	node: Node,
	sourceCode: SourceCode
): boolean => {
	// Type-only wrappers pass the value on
	const { holder, value } = findValuePlace(
		node,
		sourceCode,
		isTransparentWrapper
	);

	if (holder.type === 'Property') {
		return holder.value === value && getKeyName(holder) === 'extend';
	}

	if (holder.type !== 'VariableDeclarator') {
		return false;
	}

	// A declarator holding a read holds it as its value. A read made at the
	// variable's own name is no read of its value: the Vue parser makes one to
	// mark a `<script setup>` binding its template uses.
	return sourceCode
		.getDeclaredVariables(holder)
		.some((variable) =>
			variable.references.some(
				(reference) =>
					reference.isRead() &&
					reference.identifier.type === 'Identifier' &&
					!variable.identifiers.includes(reference.identifier) &&
					isExtendedInFile(reference.identifier, sourceCode)
			)
		);
};
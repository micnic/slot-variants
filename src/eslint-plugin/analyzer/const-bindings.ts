import type { AST, Scope, SourceCode } from 'eslint';
import type {
	ArrayExpression,
	ArrowFunctionExpression,
	CallExpression,
	FunctionDeclaration,
	FunctionExpression,
	Identifier,
	Node,
	VariableDeclarator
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

type VariableSet = Set<Scope.Variable>;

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

// Where a value is written, past any type-only wrappers and, for an element,
// its list.
type ValueHolder = ValuePlace & { inList: boolean };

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

// The variables whose values read each variable; kept per variable, as every
// read of it asks.
const dependentVariables = new WeakMap<
	Scope.Variable,
	ReadonlySet<Scope.Variable>
>();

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
// own: a type alias, interface or type parameter, a function overload
// signature, or a namespace, which only adds members to what it merges with.
// Read as strings, as ESLint's own types list none of these kinds.
const isTypeOnlyDef = (def: Scope.Definition): boolean => {
	const kind: string = def.type;
	const nodeType: string = def.node.type;

	return (
		kind === 'Type' ||
		kind === 'TSModuleName' ||
		nodeType === 'TSDeclareFunction'
	);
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

const isDeclarator = (
	node: ParentedNode
): node is ParentedNode & VariableDeclarator =>
	node.type === 'VariableDeclarator';

// Adds to `readers` each variable whose initializer evaluates what's written
// at `range`, from `node` on: one declared around it, up to the nearest
// function, whose body runs later. Only the declarators among its ancestors
// can hold it, so only those are read.
const addReaders = (
	node: ParentedNode,
	range: AST.Range,
	sourceCode: SourceCode,
	readers: VariableSet
) => {
	let current = node.parent;

	while (current && !isComponentFunction(current)) {
		if (
			isDeclarator(current) &&
			current.init &&
			isRangeWithin(range, sourceCode.getRange(current.init))
		) {
			for (const variable of sourceCode.getDeclaredVariables(current)) {
				readers.add(variable);
			}
		}

		current = current.parent;
	}
};

const addVariableReaders = (
	variable: Scope.Variable,
	sourceCode: SourceCode,
	readers: VariableSet
) => {
	for (const reference of variable.references) {
		const { identifier } = reference;

		/* c8 ignore next 3 -- every parsed node has a range */
		if (!identifier.range) {
			continue;
		}

		addReaders(identifier, identifier.range, sourceCode, readers);
	}
};

// The variables whose values read `variable` as they're evaluated, straight
// (`const a = [variable]`) or through other values.
const getDependents = (
	variable: Scope.Variable,
	sourceCode: SourceCode
): ReadonlySet<Scope.Variable> => {
	const known = dependentVariables.get(variable);

	if (known) {
		return known;
	}

	const dependents: VariableSet = new Set();

	addVariableReaders(variable, sourceCode, dependents);

	// A set also iterates the items added along the way.
	for (const dependent of dependents) {
		addVariableReaders(dependent, sourceCode, dependents);
	}

	dependentVariables.set(variable, dependents);

	return dependents;
};

// Whether reading `variable` at `node` closes a cycle: `node` is written in
// its own value (`const a = [a]`), or in a value its own reads
// (`const a = [b]; const b = [a]`).
const closesCycle = (
	node: Identifier,
	variable: Scope.Variable,
	sourceCode: SourceCode
): boolean => {
	const readers: VariableSet = new Set();

	addReaders(node, sourceCode.getRange(node), sourceCode, readers);

	for (const reader of readers) {
		if (
			reader === variable ||
			getDependents(reader, sourceCode).has(variable)
		) {
			return true;
		}
	}

	return false;
};

// The initializer of a `const name = <value>` definition, or null for any other
// kind of definition — let/var, imports, function parameters — and for a
// destructuring pattern.
export const getConstDefInit = (def: Scope.Definition): Node | null => {
	if (def.type !== 'Variable' || def.parent.kind !== 'const') {
		return null;
	}

	if (def.node.id.type !== 'Identifier') {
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
		def.type !== 'Variable' ||
		def.parent.kind !== 'const' ||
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

// Follows `const` bindings from `node` to the value it names. A read that
// closes a reference cycle ends it, as following that one would never end;
// with `entersCycle`, only from the second binding on.
const followConstBindings = (
	node: Node,
	sourceCode: SourceCode,
	entersCycle: boolean
): Node => {
	let current = unwrapExpression(node);
	let guarded = !entersCycle;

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

		if (!init) {
			return current;
		}

		if (guarded && closesCycle(current, binding.variable, sourceCode)) {
			return current;
		}

		guarded = true;
		current = init;
	}

	return current;
};

// Follows `const` bindings so a hoisted constant (`const base = 'flex'`) is
// analyzed as its value. Returns the original node when it doesn't resolve to
// a readable const, or when reading it there closes a reference cycle
// (`const list = ['flex', list]`).
export const resolveStaticValue = (node: Node, sourceCode: SourceCode): Node =>
	followConstBindings(node, sourceCode, false);

// Like `resolveStaticValue`, but a `const` is read even where that closes a
// cycle (`const a = { ...a }`), for a caller that tracks the values it has
// entered and stops at one itself.
export const resolveEnteredValue = (node: Node, sourceCode: SourceCode): Node =>
	followConstBindings(node, sourceCode, true);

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

// Where `node` is written, past any type-only wrappers around it and, once, a
// list holding it.
const getValueHolder = (node: Node, sourceCode: SourceCode): ValueHolder => {
	let inList = false;
	const place = findValuePlace(node, sourceCode, (ancestor) => {
		if (isTransparentWrapper(ancestor)) {
			return true;
		}

		if (ancestor.type === 'ArrayExpression' && !inList) {
			inList = true;

			return true;
		}

		return false;
	});

	return { ...place, inList };
};

/**
 * Whether the value of `node` is named as a parent in this file: written as an
 * `extend` value, alone or in its list, or held in a variable read there,
 * straight or through other variables.
 */
export const isExtendedInFile = (
	node: Node,
	sourceCode: SourceCode
): boolean => {
	const { holder, value, inList } = getValueHolder(node, sourceCode);

	if (holder.type === 'Property') {
		return holder.value === value && getKeyName(holder) === 'extend';
	}

	if (inList || holder.type !== 'VariableDeclarator') {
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
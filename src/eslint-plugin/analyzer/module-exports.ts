import type { SourceCode } from 'eslint';
import type {
	ExportNamedDeclaration,
	ExportSpecifier,
	Node,
	Program
} from 'estree';
import { getOrCreate } from '../map-utils.ts';
import { findWrappedComponent, type ImportSource } from './components.ts';
import {
	type ComponentFunction,
	isTransparentWrapper
} from './const-bindings.ts';
import {
	DEFAULT_EXPORT,
	getExportName,
	getModuleSpecifier
} from './module-syntax.ts';

/**
 * Where an export name leads: a binding in the same module, a function node
 * exported without a name of its own, an anonymous value that may be a
 * factory (`export default createSV()`), or another module to look in.
 */
export type ExportTarget =
	| { kind: 'local'; name: string }
	| { kind: 'node'; node: ComponentFunction }
	| { kind: 'value'; node: Node }
	| { kind: 'forward'; source: ImportSource };

/** A module's export names with their targets, and its `export *` sources. */
type ExportTable = {
	named: ReadonlyMap<string, ReadonlyArray<ExportTarget>>;
	starSources: ReadonlyArray<string>;
};

type AddTarget = (name: string, target: ExportTarget) => void;

// A TypeScript export of a type alone (`export type { A }`), which the
// compiled module doesn't hold.
const isTypeOnlyExport = (node: Node | ExportSpecifier): boolean =>
	'exportKind' in node && node.exportKind === 'type';

// A `declare`d declaration, which the compiled module holds no value for.
const isDeclaredOnly = (node: Node): boolean =>
	'declare' in node && node.declare === true;

const collectFromDeclaration = (
	declaration: Node | null | undefined,
	add: AddTarget,
	sourceCode: SourceCode
) => {
	if (!declaration || isDeclaredOnly(declaration)) {
		return;
	}

	const addLocal = (name: string) => {
		add(name, { kind: 'local', name });
	};

	if (declaration.type === 'VariableDeclaration') {
		// Every name its patterns declare (`{ a, b: [c] }` declares a and c).
		for (const variable of sourceCode.getDeclaredVariables(declaration)) {
			addLocal(variable.name);
		}

		return;
	}

	// A function or a class: a value name of the module's own, which shadows
	// any `export *` of it.
	if ('id' in declaration && declaration.id?.type === 'Identifier') {
		addLocal(declaration.id.name);
	}
};

const collectFromSpecifiers = (
	node: ExportNamedDeclaration,
	add: AddTarget
) => {
	let source: string | null = null;

	if (node.source) {
		source = getModuleSpecifier(node.source);
	}

	for (const specifier of node.specifiers) {
		if (isTypeOnlyExport(specifier)) {
			continue;
		}

		const exported = getExportName(specifier.exported);
		const local = getExportName(specifier.local);

		if (source === null) {
			add(exported, { kind: 'local', name: local });
		} else {
			add(exported, {
				kind: 'forward',
				source: { specifier: source, exportName: local }
			});
		}
	}
};

const collectDefaultExport = (
	node: Program['body'][number],
	add: AddTarget
) => {
	if (node.type !== 'ExportDefaultDeclaration') {
		return;
	}

	const { declaration } = node;

	// A call, read through type-only wrappers, may be a `createSV()` factory,
	// tried before any component it wraps.
	if (
		declaration.type === 'CallExpression' ||
		isTransparentWrapper(declaration)
	) {
		add(DEFAULT_EXPORT, { kind: 'value', node: declaration });
	}

	// A re-exported binding is reached through the module scope, as is a named
	// component handed to a wrapper (`memo(Impl)`); a function — bare, or
	// inside a wrapper call like `forwardRef()` — is the target itself.
	// Anything else a default export can be carries no component.
	const wrapped = findWrappedComponent(declaration);

	if (wrapped === null) {
		return;
	}

	if (wrapped.type === 'Identifier') {
		add(DEFAULT_EXPORT, { kind: 'local', name: wrapped.name });

		return;
	}

	add(DEFAULT_EXPORT, { kind: 'node', node: wrapped });
};

/**
 * Every name a module exports, each with the places it may resolve to in
 * source order, and the sources of its `export * from` entries. Those come
 * after a module's own targets for a name, since a name declared in the module
 * itself always wins over one it re-exports.
 */
export const collectExportTable = (sourceCode: SourceCode): ExportTable => {
	const named = new Map<string, ExportTarget[]>();
	const starSources: string[] = [];
	const add: AddTarget = (name, target) => {
		getOrCreate(named, name, () => []).push(target);
	};

	for (const node of sourceCode.ast.body) {
		if (node.type === 'ExportAllDeclaration') {
			// `export * as ns from` exports a namespace object, not the names
			// inside it, so it never answers a plain name, and `export type *`
			// exports no value at all.
			if (node.exported === null && !isTypeOnlyExport(node)) {
				starSources.push(getModuleSpecifier(node.source));
			}

			continue;
		}

		collectDefaultExport(node, add);

		if (node.type === 'ExportNamedDeclaration' && !isTypeOnlyExport(node)) {
			collectFromDeclaration(node.declaration, add, sourceCode);
			collectFromSpecifiers(node, add);
		}
	}

	return { named, starSources };
};
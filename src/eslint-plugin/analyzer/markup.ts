import type { Rule, SourceCode } from 'eslint';
import type { Expression, Identifier, Node } from 'estree';
import { unwrapExpression } from './const-bindings.ts';
import { isSeparatedText } from './literals.ts';
import { createBaseContext, pushTokensFromText } from './token-extraction.ts';
import type { Entry } from './token-model.ts';

// Minimal shapes for the framework AST nodes this rule reads. They are
// declared here rather than pulled from each framework's parser so the plugin
// keeps its single optional peer dependency on ESLint — every field below is
// only ever reached after its `type` has been checked.

type JsxIdentifier = { type: 'JSXIdentifier'; name: string };

// An attribute's container always holds an expression — `class={}` is a parse
// error, so the `JSXEmptyExpression` a child container can hold never reaches
// the visitor here.
type JsxExpressionContainer = {
	type: 'JSXExpressionContainer';
	expression: Expression;
};

export type JsxAttribute = {
	type: 'JSXAttribute';
	name: JsxIdentifier | { type: 'JSXNamespacedName' };
	value: Node | JsxExpressionContainer | null;
};

// `<UI.Button>`: a member read off a name, possibly off another member.
type JsxMemberName = {
	type: 'JSXMemberExpression';
	object: JsxIdentifier | { type: 'JSXMemberExpression' };
	property: JsxIdentifier;
};

// `{...props}`: every prop of an object.
type JsxSpreadAttribute = { type: 'JSXSpreadAttribute'; argument: Node };

export type JsxOpeningElement = {
	type: 'JSXOpeningElement';
	name: JsxIdentifier | JsxMemberName | { type: 'JSXNamespacedName' };
	attributes: ReadonlyArray<JsxAttribute | JsxSpreadAttribute>;
};

type SvelteLiteral = {
	type: 'SvelteLiteral';
	value: string;
	range: [number, number];
};

export type SvelteAttributePart = SvelteLiteral | SvelteMustacheTag;

type SvelteMustacheTag = {
	type: 'SvelteMustacheTag';
	expression: Expression;
};

export type SvelteAttribute = {
	type: 'SvelteAttribute';
	key: { name: string };
	value: ReadonlyArray<SvelteAttributePart>;
};

// `{size}`: an attribute named after the expression it passes.
type SvelteShorthandAttribute = {
	type: 'SvelteShorthandAttribute';
	key: { name: string };
	value: Expression;
};

// `{...props}`: every prop of an object.
type SvelteSpreadAttribute = {
	type: 'SvelteSpreadAttribute';
	argument: Expression;
};

// A directive: `bind:size={value}` is of kind `Binding`.
// A `class:active={on}` directive: its expression is the condition its class
// applies under, the class itself when it's shorthand (`class:active`).
export type SvelteClassDirective = {
	type: 'SvelteDirective';
	kind: 'Class';
	key: { name: { name: string; range: [number, number] } };
	expression: Expression;
};

type SvelteOtherDirective = {
	type: 'SvelteDirective';
	kind:
		| 'Action'
		| 'Animation'
		| 'Binding'
		| 'EventHandler'
		| 'Let'
		| 'Ref'
		| 'Transition';
	key: { name: { name: string } };
};

type SvelteDirective = SvelteClassDirective | SvelteOtherDirective;

// `this={value}`: what a `<svelte:component>` or `<svelte:element>` renders.
type SvelteThisDirective = {
	type: 'SvelteSpecialDirective';
	expression: Expression;
};

// Every other attribute kind svelte-eslint-parser emits on a start tag.
type SvelteOtherAttribute = { type: 'SvelteStyleDirective' };

export type SvelteStartTag = {
	type: 'SvelteStartTag';
	attributes: ReadonlyArray<
		| SvelteAttribute
		| SvelteShorthandAttribute
		| SvelteSpreadAttribute
		| SvelteDirective
		| SvelteThisDirective
		| SvelteOtherAttribute
	>;
};

// `<UI.Button>`: a member read off a name, possibly off another member.
type SvelteMemberName = {
	type: 'SvelteMemberExpressionName';
	object:
		| { type: 'Identifier'; name: string }
		| { type: 'SvelteMemberExpressionName' };
	property: { name: string };
};

// A component element names its import (`<Button>`) or a member of one
// (`<UI.Button>`); a host element and a special one (`<svelte:head>`) carry a
// `SvelteName`.
type SvelteElement = {
	type: 'SvelteElement';
	kind: 'component' | 'html' | 'special';
	name:
		| { type: 'Identifier'; name: string }
		| SvelteMemberName
		| { type: 'SvelteName'; name: string };
	startTag: SvelteStartTag;
};

type VIdentifier = { type: 'VIdentifier'; name: string };

type VLiteral = { type: 'VLiteral'; value: string; range: [number, number] };

type VExpressionContainer = {
	type: 'VExpressionContainer';
	expression: Expression | null;
};

export type VDirectiveKey = {
	type: 'VDirectiveKey';
	name: { name: string };
	argument: VIdentifier | { type: 'VExpressionContainer' } | null;
};

export type VAttribute = {
	type: 'VAttribute';
	key: VIdentifier | VDirectiveKey;
	value: VLiteral | VExpressionContainer | null;
};

type VText = { type: 'VText'; value: string };

type VTemplateChild = VElement | VText | { type: 'VExpressionContainer' };

// The `<template>` element of a Vue file, as far as its children go.
type VTemplateBody = { children: ReadonlyArray<VTemplateChild> };

export type VElement = {
	type: 'VElement';
	rawName: string;
	startTag: { attributes: ReadonlyArray<VAttribute> };
};

/**
 * Every node type a `no-restyle` visitor may be handed. ESLint types extra
 * visitor keys with the estree node union, so the framework shapes are joined
 * to it here and narrowed by `type` inside each handler.
 */
export type MarkupNode =
	| Rule.Node
	| JsxOpeningElement
	| SvelteElement
	| VElement;

/**
 * A component as an element names it (`Button`, `UI.Button`), and the name it
 * starts with, which is looked up where it's written.
 */
export type ComponentReference = { name: string; root: Identifier };

export const CLASS_ATTRIBUTES = new Set(['class', 'className']);

// The tags of the Vue element that renders the component its `is` names.
const VUE_DYNAMIC_TAGS = new Set(['component', 'Component']);

// The tags a Vue template's root may be that render no element of their own.
const VUE_FRAGMENT_TAGS = new Set(['template', 'slot']);

const isTemplateBody = (value: unknown): value is VTemplateBody =>
	typeof value === 'object' &&
	value !== null &&
	'children' in value &&
	Array.isArray(value.children);

const hasVueDirective = (element: VElement, name: string): boolean =>
	element.startTag.attributes.some(
		({ key }) => key.type === 'VDirectiveKey' && key.name.name === name
	);

// Whether elements make up one `v-if` chain: the first with `v-if`, each one
// after it with `v-else-if` or `v-else`.
const isVueIfChain = (elements: ReadonlyArray<VElement>): boolean =>
	elements.every((element, index) => {
		if (index === 0) {
			return hasVueDirective(element, 'if');
		}

		return (
			hasVueDirective(element, 'else-if') ||
			hasVueDirective(element, 'else')
		);
	});

// Whether an element renders a single element of its own, rather than a
// fragment or a list.
const isSingleVueElement = (element: VElement): boolean =>
	!VUE_FRAGMENT_TAGS.has(element.rawName) && !hasVueDirective(element, 'for');

/**
 * The elements a Vue template renders as its single root, which the
 * attributes a component doesn't declare as props fall through to: the one
 * element it holds, or each of a `v-if` chain. None for a template rendering
 * a fragment, or a file without one.
 */
export const getVueRootElements = (
	program: object
): ReadonlyArray<VElement> => {
	/* c8 ignore next 3 -- only a file with a template visits its elements */
	if (!('templateBody' in program) || !isTemplateBody(program.templateBody)) {
		return [];
	}

	const elements: VElement[] = [];

	for (const child of program.templateBody.children) {
		if (child.type === 'VElement') {
			elements.push(child);
		} else if (child.type !== 'VText' || child.value.trim() !== '') {
			return [];
		}
	}

	if (
		elements.length === 0 ||
		!elements.every(isSingleVueElement) ||
		(elements.length > 1 && !isVueIfChain(elements))
	) {
		return [];
	}

	return elements;
};

/**
 * Tokenizes a run of raw class text addressed by source range, stripping a
 * surrounding quote pair when the range includes one. Used where no string
 * literal node covers the text: HTML-style attribute values and the text runs
 * between a Svelte attribute's substitutions.
 */
export const pushRawRangeTokens = (
	sourceCode: SourceCode,
	[start, end]: readonly [number, number],
	literals: Entry[]
) => {
	const raw = sourceCode.getText().slice(start, end);
	const quote = raw[0];
	const sink = createBaseContext(literals, sourceCode);

	if (quote === '"' || quote === "'") {
		pushTokensFromText(raw.slice(1, -1), start + 1, sink);

		return;
	}

	pushTokensFromText(raw, start, sink);
};

// Whether whitespace separates a Svelte attribute part from the substitutions
// beside it, so no class name straddles the boundary.
const isIsolatedSveltePart = (
	part: SvelteAttributePart,
	index: number,
	parts: ReadonlyArray<SvelteAttributePart>
): boolean => {
	const next = parts[index + 1];

	if (part.type === 'SvelteMustacheTag') {
		// Two substitutions side by side join into one class name.
		return next === undefined || next.type === 'SvelteLiteral';
	}

	return isSeparatedText(part.value, index > 0, next !== undefined);
};

/**
 * The Svelte counterpart of `hasIsolatedQuasis`: every substitution in a
 * class attribute stands apart from the text around it, so the text's
 * classes tokenize on their own (`class="{c}p-4"` is one class, `p-2p-4`).
 */
export const hasIsolatedSvelteParts = (attribute: SvelteAttribute): boolean =>
	attribute.value.every(isIsolatedSveltePart);

// `UI.Button` for a member read off a name, null for one read off another
// member: only a namespace import's direct members are resolved.
const getDottedName = ({ object, property }: JsxMemberName): string | null => {
	if (object.type !== 'JSXIdentifier') {
		return null;
	}

	return `${object.name}.${property.name}`;
};

/** A JSX attribute's name, or null for a namespaced one (`xlink:href`). */
export const getJsxAttributeName = (node: JsxAttribute): string | null => {
	if (node.name.type !== 'JSXIdentifier') {
		return null;
	}

	return node.name.name;
};

/**
 * The component name a JSX element opens, or null for a host element. A
 * lowercase first character marks a DOM tag in every JSX dialect, and a
 * member read off a name (`<UI.Button>`) is always a component, named as
 * written; a deeper member or a namespaced name names none.
 */
export const getJsxComponentName = (node: JsxOpeningElement): string | null => {
	if (node.name.type === 'JSXMemberExpression') {
		return getDottedName(node.name);
	}

	if (node.name.type !== 'JSXIdentifier') {
		return null;
	}

	const { name } = node.name;
	const initial = name.charAt(0);

	if (initial !== initial.toUpperCase()) {
		return null;
	}

	return name;
};

/**
 * The component a value handed to a dynamic element names, `Button` or
 * `UI.Button`. Null for any other expression, as it may pick one at runtime.
 */
export const getComponentReference = (
	value: Node
): ComponentReference | null => {
	const node = unwrapExpression(value);

	if (node.type === 'Identifier') {
		return { name: node.name, root: node };
	}

	if (
		node.type !== 'MemberExpression' ||
		node.computed ||
		node.object.type !== 'Identifier' ||
		node.property.type !== 'Identifier'
	) {
		return null;
	}

	return {
		name: `${node.object.name}.${node.property.name}`,
		root: node.object
	};
};

// The component a `<svelte:component this={Button}>` names.
const getSvelteDynamicComponent = ({
	attributes
}: SvelteStartTag): ComponentReference | null => {
	const directive = attributes.find(
		(attribute) => attribute.type === 'SvelteSpecialDirective'
	);

	/* c8 ignore next 3 -- the parser requires a `this` */
	if (directive === undefined) {
		return null;
	}

	return getComponentReference(directive.expression);
};

/**
 * The component a Svelte element renders, by its tag or as a
 * `<svelte:component>`. Null for a host element or a deeper member.
 */
export const getSvelteComponent = (
	node: SvelteElement
): ComponentReference | null => {
	const { name } = node;

	if (name.type === 'SvelteName') {
		if (name.name !== 'svelte:component') {
			return null;
		}

		return getSvelteDynamicComponent(node.startTag);
	}

	if (name.type === 'Identifier') {
		return { name: name.name, root: name };
	}

	if (name.object.type !== 'Identifier') {
		return null;
	}

	return {
		name: `${name.object.name}.${name.property.name}`,
		root: name.object
	};
};

const capitalize = (word: string): string =>
	word.charAt(0).toUpperCase() + word.slice(1);

/** `icon-size` as `iconSize`, the way Vue reads a kebab-case name. */
export const camelize = (name: string): string =>
	name.replace(/-(\w)/g, (_match, letter: string) => letter.toUpperCase());

/**
 * The binding a Vue template element refers to, or null for a host element.
 * A PascalCase tag names its import directly; a kebab-case one (`<my-button>`)
 * is the PascalCase import spelled the HTML way.
 */
export const getVueComponentName = (node: VElement): string | null => {
	const { rawName } = node;

	if (rawName.includes('-')) {
		return capitalize(camelize(rawName));
	}

	if (rawName === capitalize(rawName)) {
		return rawName;
	}

	return null;
};

/** The name a Vue attribute binds, plain or through `v-bind`. */
export const getVueAttributeName = (node: VAttribute): string | null => {
	if (node.key.type === 'VIdentifier') {
		return node.key.name;
	}

	// A dynamic argument (`:[name]="…"`) names no attribute statically
	if (
		node.key.name.name !== 'bind' ||
		node.key.argument?.type !== 'VIdentifier'
	) {
		return null;
	}

	return node.key.argument.name;
};

/**
 * What the `is` a Vue `<component>` binds holds, null for any other element
 * or a static `is`, which names a component registered elsewhere.
 */
export const getVueDynamicValue = (node: VElement): Node | null => {
	if (!VUE_DYNAMIC_TAGS.has(node.rawName)) {
		return null;
	}

	for (const attribute of node.startTag.attributes) {
		if (
			getVueAttributeName(attribute) === 'is' &&
			attribute.value?.type === 'VExpressionContainer'
		) {
			return attribute.value.expression;
		}
	}

	return null;
};
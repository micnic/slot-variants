import type { AST, Rule } from 'eslint';
import type { Node, ObjectExpression, TemplateLiteral } from 'estree';
import { isClassValueOnly } from './class-positions.ts';
import { getKeyName } from './config-keys.ts';
import { resolveStaticValue } from './const-bindings.ts';
import {
	getInnerText,
	getQuasiInnerRange,
	getQuasiText,
	getStaticStringText,
	planLiteralRewrite,
	replaceLiteral,
	splitClassTokens
} from './literals.ts';
import { getConfigProperties, getProperties } from './properties.ts';
import { isStaticTernaryTemplate } from './static-predicates.ts';
import type { StyledContext } from './styled-values.ts';
import {
	forEachCnBranch,
	forEachCompoundClass,
	forEachStaticItem,
	forEachStringRecordKey
} from './token-extraction.ts';

type SvConfigValueChecker = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	node: Node
) => void;

// A quasi's text range inside its delimiters, and the text it should hold.
type QuasiRewrite = { range: AST.Range; text: string };

// Whether `text` holds only characters the literal's `raw` text already holds
// as written. Rewritten from the cooked value, an escape that isn't a
// separator would become a raw character (a NUL, a BOM, a line separator).
const writesOnlyRawChars = (raw: string, text: string): boolean => {
	for (const char of text) {
		if (char !== ' ' && !raw.includes(char)) {
			return false;
		}
	}

	return true;
};

// Highlights the whole literal: span-level reports would need to chase
// raw-text/escape-sequence mismatches. Not `fixable`, it is reported alone, as
// is one other code reads too (a `const` it reads beside class values), which
// the fix would change.
const reportRedundantSpaces = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	node: Node,
	value: string,
	fixable = true
) => {
	const tokens = splitClassTokens(value);

	if (tokens.join(' ') === value) {
		return;
	}

	const rewrite = planLiteralRewrite(context.sourceCode, node, tokens);

	context.report({
		node,
		messageId: 'redundant',
		fix: (fixer) => {
			if (
				!fixable ||
				rewrite === null ||
				!isClassValueOnly(node, ctx) ||
				!writesOnlyRawChars(
					getInnerText(context.sourceCode, node),
					rewrite.nextText
				)
			) {
				return null;
			}

			return replaceLiteral(fixer, rewrite);
		}
	});
};

// The text a template's quasi should hold: its classes joined by single
// spaces, with one space on each side a substitution sits.
const getCanonicalQuasi = (
	tokens: ReadonlyArray<string>,
	hasLeft: boolean,
	hasRight: boolean
): string => {
	let text = tokens.join(' ');

	if (hasLeft && (tokens.length > 0 || hasRight)) {
		text = ` ${text}`;
	}

	if (hasRight && tokens.length > 0) {
		text = `${text} `;
	}

	return text;
};

// The quasis of a ternary template whose text isn't canonical, each with the
// text it should hold, or null when one of them holds an escape, which the
// rewrite can't keep.
const planQuasiRewrites = (
	context: Rule.RuleContext,
	node: TemplateLiteral
): QuasiRewrite[] | null => {
	const rewrites: QuasiRewrite[] = [];
	const last = node.quasis.length - 1;

	for (const [index, quasi] of node.quasis.entries()) {
		const { raw } = quasi.value;
		const cooked = getQuasiText(quasi);
		const text = getCanonicalQuasi(
			splitClassTokens(cooked),
			index > 0,
			index < last
		);

		if (cooked === text) {
			continue;
		}

		if (raw !== cooked) {
			return null;
		}

		rewrites.push({
			range: getQuasiInnerRange(context.sourceCode, quasi),
			text
		});
	}

	return rewrites;
};

// A template whose substitutions are whitespace-isolated ternaries of static
// strings: each branch is a class string of its own, and the text around the
// substitutions is canonical with one space on each side of them.
const visitTernaryTemplate = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	node: TemplateLiteral
) => {
	for (const expression of node.expressions) {
		visitForRedundantSpaces(context, ctx, expression, true);
	}

	const rewrites = planQuasiRewrites(context, node);

	if (rewrites !== null && rewrites.length === 0) {
		return;
	}

	context.report({
		node,
		messageId: 'redundant',
		fix: (fixer) => {
			if (rewrites === null || !isClassValueOnly(node, ctx)) {
				return null;
			}

			return rewrites.map(({ range, text }) =>
				fixer.replaceTextRange(range, text)
			);
		}
	});
};

// How many keys of a cn-style record name each class text, their redundant
// spaces left out: a key fixed to the name of another would merge the two,
// and the later one's condition would replace its own.
const countRecordClassKeys = (node: ObjectExpression): Map<string, number> => {
	const counts = new Map<string, number>();

	for (const prop of node.properties) {
		if (prop.type !== 'Property') {
			continue;
		}

		const name = getKeyName(prop);

		if (name === null) {
			continue;
		}

		const text = splitClassTokens(name).join(' ');

		counts.set(text, (counts.get(text) ?? 0) + 1);
	}

	return counts;
};

// Visits each value of an object, read through `const` bindings; anything else
// has no values to visit.
const visitObjectForRedundantSpaces = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	node: Node
) => {
	const record = resolveStaticValue(node, context.sourceCode);

	for (const value of getProperties(record).values()) {
		visitForRedundantSpaces(context, ctx, value);
	}
};

export const visitForRedundantSpaces = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	node: Node,
	cnStyle = false
) => {
	node = resolveStaticValue(node, context.sourceCode);

	const text = getStaticStringText(node);

	if (text !== null) {
		reportRedundantSpaces(context, ctx, node, text);
		return;
	}

	if (isStaticTernaryTemplate(node)) {
		visitTernaryTemplate(context, ctx, node);
		return;
	}

	const isBranch =
		cnStyle &&
		forEachCnBranch(node, (branch) => {
			visitForRedundantSpaces(context, ctx, branch, true);
		});

	if (isBranch) {
		return;
	}

	if (node.type === 'ArrayExpression') {
		forEachStaticItem(node.elements, (element) => {
			visitForRedundantSpaces(context, ctx, element, cnStyle);
		});
		return;
	}

	if (node.type === 'ObjectExpression') {
		if (cnStyle) {
			const counts = countRecordClassKeys(node);

			forEachStringRecordKey(node, (key, text) => {
				reportRedundantSpaces(
					context,
					ctx,
					key,
					text,
					counts.get(splitClassTokens(text).join(' ')) === 1
				);
			});
			return;
		}

		for (const value of getProperties(node).values()) {
			visitForRedundantSpaces(context, ctx, value);
		}
	}
};

const checkCompoundsForRedundantSpaces = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	node: Node
) => {
	forEachCompoundClass(node, context.sourceCode, (cls) => {
		visitForRedundantSpaces(context, ctx, cls);
	});
};

// A Map, so a key named like an `Object.prototype` member finds no checker.
const svRedundantSpacesConfigValueCheckers: ReadonlyMap<
	string,
	SvConfigValueChecker
> = new Map([
	['base', visitForRedundantSpaces],
	['slots', visitObjectForRedundantSpaces],
	['variants', visitObjectForRedundantSpaces],
	['compoundVariants', checkCompoundsForRedundantSpaces],
	['compoundSlots', checkCompoundsForRedundantSpaces]
]);

// Reads the config through the objects it spreads, as `sv()` does.
export const checkConfigForRedundantSpaces = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	configNode: ObjectExpression
) => {
	for (const [key, value] of getConfigProperties(
		configNode,
		context.sourceCode
	)) {
		svRedundantSpacesConfigValueCheckers.get(key)?.(context, ctx, value);
	}
};
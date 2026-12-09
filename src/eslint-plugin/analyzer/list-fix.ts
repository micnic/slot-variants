import type { AST, Rule, SourceCode } from 'eslint';
import type { Comment, Node } from 'estree';
import { findTemplateContainer } from './const-bindings.ts';

type ListItems = ReadonlyArray<Node | null>;

// Built by `makeListFix` for a call/array list element, or supplied directly
// for a config property.
export type EmptyFix = (fixer: Rule.RuleFixer) => Rule.Fix | null;

// The tokens beside a list element and the comments its removal may take,
// read where it is written: a Vue template expression has tokens and comments
// of its own, which the file's leave out.
type ListTokens = {
	before: (token: Node | AST.Token) => AST.Token | null;
	after: (token: Node | AST.Token) => AST.Token | null;
	comments: ReadonlyArray<Comment>;
};

// The part of vue-eslint-parser's template token store read here.
type TemplateTokenStore = {
	getTokenBefore: (token: Node | AST.Token) => AST.Token | null;
	getTokenAfter: (token: Node | AST.Token) => AST.Token | null;
	getCommentsInside: (node: object) => Comment[];
};

// A list element as written: its range with any parentheses wrapping it, and
// the tokens on either side of that.
type ListElement = {
	range: AST.Range;
	before: AST.Token | null;
	after: AST.Token | null;
};

// Where a line ends, at a `\n` or the `\r` of a `\r\n`, or where the list
// (a call, array or object) closes, right after a trailing comma.
const LINE_OR_LIST_ENDS: ReadonlySet<string> = new Set([
	'\n',
	'\r',
	')',
	']',
	'}'
]);

// `charAt` returns '' past either end of the string, so neither of the walks
// below needs a bounds check.
const isSpaceOrTab = (char: string): boolean => char === ' ' || char === '\t';

// The end of the run of horizontal whitespace starting at `from`. A newline
// stops it: a line break belongs to the line that follows, so it's removed with
// the element ahead of it rather than trailed behind.
const skipSpacesAndTabs = (text: string, from: number): number => {
	let index = from;

	while (isSpaceOrTab(text.charAt(index))) {
		index += 1;
	}

	return index;
};

// The start of the run of horizontal whitespace ending at `to`.
const skipSpacesAndTabsBack = (text: string, to: number): number => {
	let index = to;

	while (isSpaceOrTab(text.charAt(index - 1))) {
		index -= 1;
	}

	return index;
};

// The offset of the line break introducing the element at `start`, when the
// element sits on its own line and so owns the indentation before it: the `\r`
// of a `\r\n`, so the whole break goes with it. Null when it shares a line with
// whatever precedes it.
const startOfOwnLine = (text: string, start: number): number | null => {
	const index = skipSpacesAndTabsBack(text, start);

	if (text.charAt(index - 1) !== '\n') {
		return null;
	}

	if (text.charAt(index - 2) === '\r') {
		return index - 2;
	}

	return index - 1;
};

const isToken = (token: AST.Token | null, value: string): token is AST.Token =>
	token !== null && token.value === value;

// The tokens and comments around `node`: the template's own for one written in
// a Vue template expression, which only that expression's comments can lie
// among.
const getListTokens = (sourceCode: SourceCode, node: Node): ListTokens => {
	const container = findTemplateContainer(node, sourceCode);

	if (container === null) {
		return {
			before: (token) => sourceCode.getTokenBefore(token),
			after: (token) => sourceCode.getTokenAfter(token),
			comments: sourceCode.getAllComments()
		};
	}

	const store: TemplateTokenStore =
		sourceCode.parserServices.getTemplateBodyTokenStore();

	return {
		before: (token) => store.getTokenBefore(token),
		after: (token) => store.getTokenAfter(token),
		comments: store.getCommentsInside(container)
	};
};

// `node` with the parentheses wrapping it, which go with it when it's removed.
// An element of a list with others always has a comma on one side, so a `(`
// and a `)` around it are its own.
const getListElement = (
	sourceCode: SourceCode,
	tokens: ListTokens,
	node: Node
): ListElement => {
	let range = sourceCode.getRange(node);
	let before = tokens.before(node);
	let after = tokens.after(node);

	while (isToken(before, '(') && isToken(after, ')')) {
		range = [before.range[0], after.range[1]];
		before = tokens.before(before);
		after = tokens.after(after);
	}

	return { range, before, after };
};

// Whether any comment lies within `[start, end]`, so removing that range would
// silently delete it.
const hasCommentInRange = (
	sourceCode: SourceCode,
	comments: ReadonlyArray<Comment>,
	[start, end]: AST.Range
): boolean =>
	comments.some((comment) => {
		const [commentStart, commentEnd] = sourceCode.getRange(comment);

		return commentStart >= start && commentEnd <= end;
	});

// Removes `range` unless one of `comments` would go with it.
const removeRangeKeepingComments = (
	fixer: Rule.RuleFixer,
	sourceCode: SourceCode,
	comments: ReadonlyArray<Comment>,
	range: AST.Range
): Rule.Fix | null => {
	if (hasCommentInRange(sourceCode, comments, range)) {
		return null;
	}

	return fixer.removeRange(range);
};

// The items a list holds, skipping the holes of a sparse array.
export const countListItems = (list: ListItems): number => {
	let count = 0;

	for (const item of list) {
		if (item) {
			count += 1;
		}
	}

	return count;
};

// Removes `node` along with one adjacent comma so the surrounding call, array
// or object literal stays syntactically valid, and with the separating whitespace
// on that same side so no double space or dangling indent is left behind.
// Returns null when removal would empty the list — that's reported
// separately, so we leave it for the developer — or would delete a comment.
export const removeFromList = (
	fixer: Rule.RuleFixer,
	sourceCode: SourceCode,
	node: Node,
	list: ListItems
): Rule.Fix | null => {
	if (countListItems(list) <= 1) {
		return null;
	}

	const source = sourceCode.getText();
	const tokens = getListTokens(sourceCode, node);
	const { comments } = tokens;
	const {
		range: [start, end],
		before,
		after
	} = getListElement(sourceCode, tokens, node);

	if (isToken(after, ',')) {
		const ownLine = startOfOwnLine(source, start);

		// An own-line element takes the line break and indentation that
		// introduce it, so the elements after it keep theirs.
		if (ownLine !== null) {
			return removeRangeKeepingComments(fixer, sourceCode, comments, [
				ownLine,
				after.range[1]
			]);
		}

		const spacesEnd = skipSpacesAndTabs(source, after.range[1]);

		// The last element of its line, or of the list before a trailing
		// comma, takes the whitespace on both sides of it, so no space is
		// left trailing.
		if (LINE_OR_LIST_ENDS.has(source.charAt(spacesEnd))) {
			return removeRangeKeepingComments(fixer, sourceCode, comments, [
				skipSpacesAndTabsBack(source, start),
				spacesEnd
			]);
		}

		return removeRangeKeepingComments(fixer, sourceCode, comments, [
			start,
			spacesEnd
		]);
	}

	/* c8 ignore next 3 -- a trailing element always has a comma before it */
	if (!isToken(before, ',')) {
		return null;
	}

	// The last element: its own comma is the one before it, and the whitespace
	// after that comma separates the two.
	return removeRangeKeepingComments(fixer, sourceCode, comments, [
		before.range[0],
		end
	]);
};

// Removes the only item of a list: with the comma trailing it, as nothing is
// left to separate, and with the line break and indentation introducing it
// when it sits on its own line. Null when a comment would go with it.
export const removeSoleItem = (
	fixer: Rule.RuleFixer,
	sourceCode: SourceCode,
	node: Node
): Rule.Fix | null => {
	const tokens = getListTokens(sourceCode, node);
	const { comments } = tokens;
	const {
		range: [start, end],
		after
	} = getListElement(sourceCode, tokens, node);
	const removeStart = startOfOwnLine(sourceCode.getText(), start) ?? start;
	let removeEnd = end;

	if (isToken(after, ',')) {
		[, removeEnd] = after.range;
	}

	return removeRangeKeepingComments(fixer, sourceCode, comments, [
		removeStart,
		removeEnd
	]);
};

export const makeListFix =
	(context: Rule.RuleContext, node: Node, list: ListItems): EmptyFix =>
	(fixer) =>
		removeFromList(fixer, context.sourceCode, node, list);
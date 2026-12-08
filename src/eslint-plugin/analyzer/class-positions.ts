import type { Scope } from 'eslint';
import type { Node, VariableDeclarator } from 'estree';
import { isTransparentWrapper } from './const-bindings.ts';
import { isStaticTernaryTemplate } from './static-predicates.ts';
import type { StyledContext } from './styled-values.ts';

// Where a value ends up: the node it's written in once passed on as part of
// the values around it, and the value as written there.
type ValuePlace = { holder: Node; value: Node };

// Whether `value`, written in `holder`, is passed on as part of it: an element,
// a property, a spread, a branch rather than a test, or a substitution of a
// class template.
const passesOn = (holder: Node, value: Node): boolean => {
	switch (holder.type) {
		case 'ArrayExpression':
		case 'ObjectExpression':
		case 'Property':
		case 'SpreadElement':
			return true;
		case 'ConditionalExpression':
			return holder.test !== value;
		case 'LogicalExpression':
			return holder.operator !== '&&' || holder.right === value;
		case 'TemplateLiteral':
			return isStaticTernaryTemplate(holder);
		default:
			return isTransparentWrapper(holder);
	}
};

// Where `node` ends up, past every value that passes it on.
const findValuePlace = (node: Node, ctx: StyledContext): ValuePlace => {
	let holder: Node = ctx.sourceCode.ast;
	let value = node;

	for (const ancestor of ctx.sourceCode.getAncestors(node).reverse()) {
		if (!passesOn(ancestor, value)) {
			holder = ancestor;
			break;
		}

		value = ancestor;
	}

	return { holder, value };
};

// Whether `declarator` stays in this module, and every read of what it
// declares is a class value too. A variable already being checked answers
// true: its other reads decide.
const readsAsClassesOnly = (
	declarator: VariableDeclarator,
	ctx: StyledContext,
	checked: Set<Scope.Variable>
): boolean => {
	const { sourceCode } = ctx;

	if (
		sourceCode
			.getAncestors(declarator)
			.some((node) => node.type === 'ExportNamedDeclaration')
	) {
		return false;
	}

	return sourceCode.getDeclaredVariables(declarator).every((variable) => {
		if (checked.has(variable)) {
			return true;
		}

		checked.add(variable);

		return variable.references.every(
			(reference) =>
				!reference.isRead() ||
				(reference.identifier.type === 'Identifier' &&
					isClassValueOnly(reference.identifier, ctx, checked))
		);
	});
};

/**
 * Whether `node` is only ever read as a class value, so a rewrite that keeps
 * its classes keeps every output it reaches: passed on into an argument of a
 * tracked call, or into a `const` read only that way, through the elements,
 * properties, spreads and branches holding it.
 */
export const isClassValueOnly = (
	node: Node,
	ctx: StyledContext,
	checked = new Set<Scope.Variable>()
): boolean => {
	const { holder, value } = findValuePlace(node, ctx);

	if (holder.type === 'CallExpression') {
		return (
			holder.arguments.some((arg) => arg === value) &&
			ctx.matchCall(holder) !== null
		);
	}

	// A read is never a declarator's name, so one holding it holds it as its
	// value.
	if (holder.type === 'VariableDeclarator') {
		return readsAsClassesOnly(holder, ctx, checked);
	}

	return false;
};
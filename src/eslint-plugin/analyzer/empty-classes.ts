import type { Rule } from 'eslint';
import type { ArrayExpression, Node, ObjectExpression } from 'estree';
import { type ConfigMarkers, getConfigMarkers } from './call-matching.ts';
import { isClassValueOnly } from './class-positions.ts';
import { getKeyName } from './config-keys.ts';
import { resolveArray, resolveStaticValue } from './const-bindings.ts';
import { type EmptyFix, makeListFix } from './list-fix.ts';
import { getStaticStringText } from './literals.ts';
import {
	collectSpreadKeys,
	getClassValue,
	getProperties
} from './properties.ts';
import { isSideEffectFree } from './side-effects.ts';
import { mayInheritKey, type StyledContext } from './styled-values.ts';
import {
	COMPOUND_NON_MATCHER_KEYS,
	forEachCnBranch,
	forEachStaticItem,
	forEachStringRecordKey,
	type NodeVisitor
} from './token-extraction.ts';

type EmptyConfigChecker = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	value: Node,
	remove: EmptyFix | undefined,
	key: string
) => void;

const isEmptyStringNode = (node: Node): boolean =>
	getStaticStringText(node) === '';

const isEmptyArrayLiteral = (node: Node): boolean =>
	node.type === 'ArrayExpression' && node.elements.length === 0;

// `[]` and `{}` are the empty forms of a config container. `requiredVariants`
// and `multiSlots` also accept a boolean, which is never empty.
const isEmptyContainer = (value: Node): boolean => {
	if (value.type === 'ObjectExpression') {
		return value.properties.length === 0;
	}

	return isEmptyArrayLiteral(value);
};

const isWhollyEmpty = (context: Rule.RuleContext, value: Node): boolean => {
	const node = resolveStaticValue(value, context.sourceCode);

	return isEmptyStringNode(node) || isEmptyContainer(node);
};

// The fix a cn-style branch inherits, which removes the whole enclosing
// argument or element. That drops the branch's condition too, so the fix is
// kept only when the condition has no side effects. An `&&` applies classes
// only through its right operand, so it inherits it then; a ternary only when
// both branches are also empty — otherwise the removal would drop the other
// branch's classes.
const getBranchFix = (
	context: Rule.RuleContext,
	node: Node,
	fix: EmptyFix | undefined
): EmptyFix | undefined => {
	// Besides a ternary, the only cn-style branch is an `&&`
	if (node.type !== 'ConditionalExpression') {
		if (node.type === 'LogicalExpression' && isSideEffectFree(node.left)) {
			return fix;
		}

		return undefined;
	}

	if (
		isSideEffectFree(node.test) &&
		isWhollyEmpty(context, node.consequent) &&
		isWhollyEmpty(context, node.alternate)
	) {
		return fix;
	}

	return undefined;
};

// In cn-style position an ObjectExpression is a clsx-style
// record whose keys are the class strings, so an empty
// string-literal key is an empty class value.
const checkRecordKeysForEmpty = (
	context: Rule.RuleContext,
	node: ObjectExpression
) => {
	forEachStringRecordKey(node, (key, text) => {
		if (text === '') {
			context.report({ node: key, messageId: 'emptyString' });
		}
	});
};

const visitArrayForEmptyClasses = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	node: ArrayExpression,
	site: Node,
	fix: EmptyFix | undefined,
	cnStyle: boolean
) => {
	if (node.elements.length === 0) {
		context.report({ node: site, messageId: 'emptyArray', fix });
		return;
	}

	// Removed from a list other code reads too, an element would change what
	// that code reads, so it's only removed from one read as classes alone.
	const removeElement = (element: Node): EmptyFix => {
		const remove = makeListFix(context, element, node.elements);

		return (fixer) => {
			if (!isClassValueOnly(node, ctx)) {
				return null;
			}

			return remove(fixer);
		};
	};

	forEachStaticItem(node.elements, (element) => {
		visitForEmptyClasses(
			context,
			ctx,
			element,
			false,
			removeElement(element),
			cnStyle
		);
	});
};

// `allowEmptyString` is set at the top of a `slots[key]` value, where `''` is
// a meaningful "slot with no default classes" declaration. `cnStyle` marks a
// cn-style position, where an ObjectExpression is a clsx-style record and a
// `&&`/ternary is a runtime branch rather than a class value itself.
export const visitForEmptyClasses = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	node: Node,
	allowEmptyString: boolean,
	fix?: EmptyFix,
	cnStyle = false
) => {
	// An empty value read through a `const` is reported where it's used:
	// that's what the fix removes, and the declaration may serve other uses.
	const site = node;

	node = resolveStaticValue(node, context.sourceCode);

	if (!allowEmptyString && isEmptyStringNode(node)) {
		context.report({ node: site, messageId: 'emptyString', fix });
		return;
	}

	const isBranch =
		cnStyle &&
		forEachCnBranch(node, (branch) => {
			visitForEmptyClasses(
				context,
				ctx,
				branch,
				false,
				getBranchFix(context, node, fix),
				true
			);
		});

	if (isBranch) {
		return;
	}

	if (node.type === 'ArrayExpression') {
		visitArrayForEmptyClasses(context, ctx, node, site, fix, cnStyle);
		return;
	}

	if (node.type === 'ObjectExpression') {
		if (node.properties.length === 0) {
			context.report({ node: site, messageId: 'emptyObject', fix });
			return;
		}

		if (cnStyle) {
			checkRecordKeysForEmpty(context, node);
		}
	}
};

// A record is a container: reported where it's used when empty, otherwise
// each of its values is visited. False when `rawValue` isn't a record.
const visitRecordForEmpty = (
	context: Rule.RuleContext,
	rawValue: Node,
	remove: EmptyFix | undefined,
	visitValue: NodeVisitor
): boolean => {
	const node = resolveStaticValue(rawValue, context.sourceCode);

	if (node.type !== 'ObjectExpression') {
		return false;
	}

	if (node.properties.length === 0) {
		context.report({
			node: rawValue,
			messageId: 'emptyObject',
			fix: remove
		});
		return true;
	}

	for (const value of getProperties(node).values()) {
		visitValue(value);
	}

	return true;
};

// Visits a slot-keyed record's values with `visitValue`, or else the value
// itself as a class value.
const visitRecordOrClass = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	rawValue: Node,
	allowEmpty: boolean,
	visitValue: NodeVisitor
) => {
	if (!visitRecordForEmpty(context, rawValue, undefined, visitValue)) {
		visitForEmptyClasses(context, ctx, rawValue, allowEmpty);
	}
};

// Empty strings are allowed at a direct variant-value position — a plain
// value, a slot-keyed branch, a boolean shorthand — the same way `slots[key]`
// allows them: a variant value that adds no classes is a meaningful
// declaration. The records along the way are containers, so they're still
// reported when empty, and `visitForEmptyClasses` doesn't carry the allowance
// into array elements.
const visitVariantValueForEmpty = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	rawValue: Node
) => {
	visitRecordOrClass(context, ctx, rawValue, true, (value) => {
		visitVariantValueForEmpty(context, ctx, value);
	});
};

const checkVariantsForEmpty = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	rawValue: Node,
	remove: EmptyFix | undefined
) => {
	visitRecordForEmpty(context, rawValue, remove, (variantValue) => {
		visitVariantValueForEmpty(context, ctx, variantValue);
	});
};

// A compound matcher (any entry key other than `class`, `className`, `slots`
// and `preset`) whose value is a literal empty array could never match, and a
// `compoundSlots` entry whose `slots` is one targets no slot, so `sv()`
// rejects either: the config throws when it's compiled. An entry's class is
// checked like a variant's, without the empty string allowance.
const checkCompoundEntryForEmpty = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	compound: ReadonlyMap<string, Node>,
	key: string
) => {
	for (const [name, raw] of compound) {
		const value = resolveStaticValue(raw, context.sourceCode);

		if (!isEmptyArrayLiteral(value)) {
			continue;
		}

		if (name === 'slots' && key === 'compoundSlots') {
			context.report({ node: raw, messageId: 'emptySlotTargets' });
		} else if (!COMPOUND_NON_MATCHER_KEYS.has(name)) {
			context.report({
				node: raw,
				messageId: 'emptyMatcher',
				data: { key: name }
			});
		}
	}

	const rawClass = getClassValue(compound);

	if (rawClass) {
		visitRecordOrClass(context, ctx, rawClass, false, (slotClass) => {
			visitForEmptyClasses(context, ctx, slotClass, false);
		});
	}
};

const checkCompoundsForEmpty = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	rawValue: Node,
	remove: EmptyFix | undefined,
	key: string
) => {
	const value = resolveArray(rawValue, context.sourceCode);

	if (value === null) {
		return;
	}

	if (value.elements.length === 0) {
		context.report({
			node: rawValue,
			messageId: 'emptyArray',
			fix: remove
		});
		return;
	}

	forEachStaticItem(value.elements, (element) => {
		const entry = resolveStaticValue(element, context.sourceCode);

		checkCompoundEntryForEmpty(context, ctx, getProperties(entry), key);
	});
};

const checkSlotsForEmpty = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	rawValue: Node,
	remove: EmptyFix | undefined
) => {
	visitRecordForEmpty(context, rawValue, remove, (slotValue) => {
		visitForEmptyClasses(context, ctx, slotValue, true);
	});
};

// The config containers that hold no class values of their own — variant
// selections and slot/variant name lists. Empty, each is inert: it reads as
// configuration but changes nothing about the output, so it's reported to be
// removed rather than left to look meaningful.
const checkEmptyConfigContainer: EmptyConfigChecker = (
	context,
	_ctx,
	rawValue,
	remove,
	key
) => {
	if (!isEmptyContainer(resolveStaticValue(rawValue, context.sourceCode))) {
		return;
	}

	context.report({
		node: rawValue,
		messageId: 'emptyConfig',
		data: { key },
		fix: remove
	});
};

// A Map rather than a plain object: a `createSV()` config may hold any key,
// and a key named like an `Object.prototype` member (`toString`,
// `__defineGetter__`) must find no checker.
const svEmptyConfigValueCheckers: ReadonlyMap<string, EmptyConfigChecker> =
	new Map<string, EmptyConfigChecker>([
		[
			'base',
			(context, ctx, node, remove) => {
				visitForEmptyClasses(context, ctx, node, false, remove);
			}
		],
		['slots', checkSlotsForEmpty],
		['groups', checkEmptyConfigContainer],
		['variants', checkVariantsForEmpty],
		['compoundVariants', checkCompoundsForEmpty],
		['compoundSlots', checkCompoundsForEmpty],
		['defaultVariants', checkEmptyConfigContainer],
		['requiredVariants', checkEmptyConfigContainer],
		['multiSlots', checkEmptyConfigContainer],
		['presets', checkEmptyConfigContainer]
	]);

// An empty `slots` or `variants` is what makes the object a config while it's
// the only one of the two the config defines, so it isn't reported then. When
// both are defined and `slots` is empty, `variants` is the one to keep:
// removing every marker would turn the config into a class record.
const getMarkerToKeep = (
	{ slots, variants }: ConfigMarkers,
	isEmpty: (key: string) => boolean
): string | null => {
	if (!variants) {
		return 'slots';
	}

	if (!slots || isEmpty('slots')) {
		return 'variants';
	}

	return null;
};

// The empty marker left unreported, if any. Only the config's own properties
// are reported, so a marker a spread object holds is never removed.
const getKeptMarker = (
	context: Rule.RuleContext,
	config: ObjectExpression
): string | null => {
	const own = getProperties(config);
	const isEmpty = (key: string) => {
		const value = own.get(key);

		return (
			value !== undefined &&
			isEmptyContainer(resolveStaticValue(value, context.sourceCode))
		);
	};
	const marker = getMarkerToKeep(
		getConfigMarkers(config, context.sourceCode),
		isEmpty
	);

	if (marker !== null && isEmpty(marker)) {
		return marker;
	}

	return null;
};

// Adds the keys a config spread sets to those of the spreads before it, or
// null once some spread's keys can't all be read.
const addSpreadKeys = (
	context: Rule.RuleContext,
	spreadKeys: Set<string> | null,
	argument: Node
): Set<string> | null => {
	if (
		spreadKeys === null ||
		!collectSpreadKeys(argument, context.sourceCode, spreadKeys)
	) {
		return null;
	}

	return spreadKeys;
};

// A `createSV()` factory config may carry a spread or computed key (reported
// as dynamic by no-dynamic-classes); those aren't class-bearing, so they're
// skipped here. Each checker gets the value as written and resolves it, so an
// empty value read through a `const` is reported in this config. `inherited`
// holds the defaults of the call's `createSV()` factory. A config `shared`
// with other calls, whose factories may set any key, keeps a wholly empty
// value it reports, as removing it could bring back one of theirs.
export const checkConfigForEmptyClasses = (
	context: Rule.RuleContext,
	ctx: StyledContext,
	config: ObjectExpression,
	inherited: ReadonlySet<string> | null,
	shared: boolean
) => {
	const keptMarker = getKeptMarker(context, config);

	let spreadKeys: Set<string> | null = new Set();

	for (const prop of config.properties) {
		if (prop.type !== 'Property') {
			spreadKeys = addSpreadKeys(context, spreadKeys, prop.argument);
			continue;
		}

		const key = getKeyName(prop);

		if (key === null) {
			continue;
		}

		const checker = svEmptyConfigValueCheckers.get(key);
		const whollyEmpty = isWhollyEmpty(context, prop.value);

		if (
			checker === undefined ||
			key === keptMarker ||
			// A key a spread before it or the call's `createSV()` defaults may
			// also set: an empty value clears that one, so it has an effect.
			(whollyEmpty &&
				(mayInheritKey(spreadKeys, key) ||
					mayInheritKey(inherited, key)))
		) {
			continue;
		}

		let fix: EmptyFix | undefined;

		if (!whollyEmpty || !shared) {
			fix = makeListFix(context, prop, config.properties);
		}

		checker(context, ctx, prop.value, fix, key);
	}
};
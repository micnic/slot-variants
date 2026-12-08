import type { Rule } from 'eslint';
import type {
	ArrayExpression,
	Expression,
	Node,
	ObjectExpression,
	Property,
	SpreadElement
} from 'estree';
import { getKeyName } from './config-keys.ts';
import { resolveEnteredValue, resolveStaticValue } from './const-bindings.ts';
import {
	collectSlotKeyedProperties,
	getConfigProperties,
	getStrictProperties
} from './properties.ts';
import {
	isSkippedClassValue,
	isStaticStringNode,
	isStaticTernaryTemplate,
	isUndefinedValue
} from './static-predicates.ts';
import {
	forEachCnBranch,
	forEachStaticItem,
	type NodeVisitor
} from './token-extraction.ts';

type StaticClassValueOptions = {
	cnStyle: boolean;
	isStyled?: (node: Node) => boolean;
};

type PropertyVisitor = (prop: Property) => void;

// The names a slot object of the config may be keyed by, or null when a parent
// that can't be read may give it any.
type SlotNames = ReadonlySet<string> | null;

const CONFIG_CLASS_VALUE: StaticClassValueOptions = { cnStyle: false };

const reportDynamic = (context: Rule.RuleContext, node: Node) => {
	context.report({ node, messageId: 'dynamic' });
};

// Reports a spread in a list as dynamic, as it may hold anything.
const reportSpread = (context: Rule.RuleContext) => (spread: SpreadElement) => {
	reportDynamic(context, spread);
};

// The shapes only a cn-style position can hold: a placeholder `cn()` skips,
// the conditional forms of its calling convention, each validated with the
// same affordances as the position they sit in, and a clsx-style record. True
// when the node was one of them, so it needs no further checking.
const checkCnStyleClassValue = (
	context: Rule.RuleContext,
	node: Node,
	options: StaticClassValueOptions
): boolean => {
	if (isSkippedClassValue(node)) {
		return true;
	}

	const isBranch = forEachCnBranch(node, (branch) => {
		checkClassValueIsStatic(context, branch, options);
	});

	if (isBranch || isStaticTernaryTemplate(node)) {
		return true;
	}

	// A record's keys are class names, its values runtime conditions. Only the
	// keys must be statically known, so forEachStaticProperty reports dynamic
	// ones; values are left alone.
	if (node.type === 'ObjectExpression') {
		forEachStaticProperty(context, node, () => {});
		return true;
	}

	return false;
};

const checkArrayClassValue = (
	context: Rule.RuleContext,
	node: ArrayExpression,
	options: StaticClassValueOptions
) => {
	forEachStaticItem(
		node.elements,
		(element) => {
			// A config class array is flat, read through `const` bindings too.
			const resolved = resolveStaticValue(element, context.sourceCode);

			if (!options.cnStyle && resolved.type === 'ArrayExpression') {
				reportDynamic(context, element);
				return;
			}

			checkClassValueIsStatic(context, element, options);
		},
		reportSpread(context)
	);
};

const checkClassValueIsStatic = (
	context: Rule.RuleContext,
	node: Node,
	options: StaticClassValueOptions
) => {
	const resolved = resolveStaticValue(node, context.sourceCode);

	if (isStaticStringNode(resolved)) {
		return;
	}

	if (options.cnStyle && checkCnStyleClassValue(context, resolved, options)) {
		return;
	}

	if (resolved.type === 'ArrayExpression') {
		checkArrayClassValue(context, resolved, options);
		return;
	}

	// Read where it is written: a Vue template reads a `computed` bare
	if (options.isStyled?.(node) === true) {
		return;
	}

	reportDynamic(context, resolved);
};

const checkConfigClassValueIsStatic = (
	context: Rule.RuleContext,
	node: Node
) => {
	// A config's class value may be `undefined` as a whole, not inside one.
	if (isUndefinedValue(resolveStaticValue(node, context.sourceCode))) {
		return;
	}

	checkClassValueIsStatic(context, node, CONFIG_CLASS_VALUE);
};

const visitStaticProperty = (
	context: Rule.RuleContext,
	prop: Property,
	visit: PropertyVisitor
) => {
	if (prop.computed) {
		reportDynamic(context, prop.key);
		return;
	}

	visit(prop);
};

const forEachStaticProperty = (
	context: Rule.RuleContext,
	node: ObjectExpression,
	visit: PropertyVisitor
) => {
	for (const prop of node.properties) {
		if (prop.type === 'SpreadElement') {
			reportDynamic(context, prop);
			continue;
		}

		visitStaticProperty(context, prop, visit);
	}
};

// Like forEachStaticProperty, but a spread of an object literal is entered, as
// `sv()` reads the config it builds. `seen` stops an object that spreads
// itself (`const a = { ...a }`).
const forEachConfigProperty = (
	context: Rule.RuleContext,
	node: ObjectExpression,
	visit: PropertyVisitor,
	seen: Set<ObjectExpression>
) => {
	seen.add(node);

	for (const prop of node.properties) {
		if (prop.type === 'Property') {
			visitStaticProperty(context, prop, visit);
			continue;
		}

		const spread = resolveEnteredValue(prop.argument, context.sourceCode);

		if (spread.type !== 'ObjectExpression') {
			reportDynamic(context, prop);
			continue;
		}

		if (!seen.has(spread)) {
			forEachConfigProperty(context, spread, visit, seen);
		}
	}
};

// Visits each property of the record `raw` resolves to; anything else is
// reported as dynamic.
const forEachResolvedProperty = (
	context: Rule.RuleContext,
	raw: Node,
	visit: PropertyVisitor
) => {
	const node = resolveStaticValue(raw, context.sourceCode);

	if (node.type !== 'ObjectExpression') {
		reportDynamic(context, node);
		return;
	}

	forEachStaticProperty(context, node, visit);
};

// Visits each element, resolved, of the array `raw` resolves to; anything else
// is reported as dynamic.
const forEachResolvedElement = (
	context: Rule.RuleContext,
	raw: Node,
	visit: NodeVisitor
) => {
	const node = resolveStaticValue(raw, context.sourceCode);

	if (node.type !== 'ArrayExpression') {
		reportDynamic(context, node);
		return;
	}

	forEachStaticItem(
		node.elements,
		(item) => {
			visit(resolveStaticValue(item, context.sourceCode));
		},
		reportSpread(context)
	);
};

// A slot-keyed record's values, keyed by the config's slot names, or by any
// static keys when those can't all be read; null for anything else.
const readSlotKeyed = (
	node: Node,
	slotNames: SlotNames
): ReadonlyMap<string, Node> | null => {
	if (slotNames !== null) {
		return collectSlotKeyedProperties(node, slotNames);
	}

	const properties = getStrictProperties(node);

	if (properties === null || properties.size === 0) {
		return null;
	}

	return properties;
};

// A slot-keyed record holds one class value per slot; anything else is a plain
// class value.
const checkVariantBranchValue = (
	context: Rule.RuleContext,
	raw: Node,
	slotNames: SlotNames
) => {
	const node = resolveStaticValue(raw, context.sourceCode);
	const slotKeyed = readSlotKeyed(node, slotNames);

	if (slotKeyed) {
		for (const value of slotKeyed.values()) {
			checkConfigClassValueIsStatic(context, value);
		}
		return;
	}

	checkConfigClassValueIsStatic(context, node);
};

const checkVariantDefinition = (
	context: Rule.RuleContext,
	raw: Node,
	slotNames: SlotNames
) => {
	const node = resolveStaticValue(raw, context.sourceCode);

	// A record is keyed by variant value; anything else is a boolean shorthand.
	if (node.type === 'ObjectExpression') {
		forEachStaticProperty(context, node, (prop) => {
			checkVariantBranchValue(context, prop.value, slotNames);
		});
		return;
	}

	checkConfigClassValueIsStatic(context, node);
};

// Other keys on compound entries are runtime matchers and are not validated.
const checkCompoundEntryProperty = (
	context: Rule.RuleContext,
	prop: Property,
	hasSlotsKey: boolean,
	slotNames: SlotNames
) => {
	const key = getKeyName(prop);

	if (key === 'class' || key === 'className') {
		// A compoundSlots entry already targets specific slots, so its class
		// value is plain; a compoundVariants class follows a variant branch's
		// shape and may be a slot-keyed record.
		if (hasSlotsKey) {
			checkConfigClassValueIsStatic(context, prop.value);
			return;
		}

		checkVariantBranchValue(context, prop.value, slotNames);
		return;
	}

	if (key === 'slots' && hasSlotsKey) {
		forEachResolvedElement(context, prop.value, (element) => {
			if (!isStaticStringNode(element)) {
				reportDynamic(context, element);
			}
		});
	}
};

const checkCompoundEntries = (
	context: Rule.RuleContext,
	raw: Node,
	hasSlotsKey: boolean,
	slotNames: SlotNames
) => {
	forEachResolvedElement(context, raw, (element) => {
		forEachResolvedProperty(context, element, (prop) => {
			checkCompoundEntryProperty(context, prop, hasSlotsKey, slotNames);
		});
	});
};

const checkSvConfigProperty = (
	context: Rule.RuleContext,
	prop: Property,
	slotNames: SlotNames
) => {
	// A key left `undefined` is one the config doesn't set.
	if (isUndefinedValue(resolveStaticValue(prop.value, context.sourceCode))) {
		return;
	}

	const key = getKeyName(prop);

	if (key === 'base') {
		checkConfigClassValueIsStatic(context, prop.value);
		return;
	}

	if (key === 'slots') {
		forEachResolvedProperty(context, prop.value, (slot) => {
			checkConfigClassValueIsStatic(context, slot.value);
		});
		return;
	}

	if (key === 'variants') {
		forEachResolvedProperty(context, prop.value, (variant) => {
			checkVariantDefinition(context, variant.value, slotNames);
		});
		return;
	}

	if (key === 'compoundVariants') {
		checkCompoundEntries(context, prop.value, false, slotNames);
		return;
	}

	if (key === 'compoundSlots') {
		checkCompoundEntries(context, prop.value, true, slotNames);
	}
};

/**
 * Checks a config's class values. `slotNames` are the names its slot objects
 * may be keyed by, those of its parents in `extend` included, or null when a
 * parent that can't be read may add any.
 */
export const checkSvConfig = (
	context: Rule.RuleContext,
	configNode: ObjectExpression,
	slotNames: SlotNames
) => {
	const properties = getConfigProperties(configNode, context.sourceCode);
	const effective = new Set(properties.values());
	// A spread object's key that a later one overrides is never read.
	const visit: PropertyVisitor = (prop) => {
		if (effective.has(prop.value)) {
			checkSvConfigProperty(context, prop, slotNames);
		}
	};

	forEachConfigProperty(context, configNode, visit, new Set());
};

export const checkCnArguments = (
	context: Rule.RuleContext,
	args: ReadonlyArray<Expression | SpreadElement>,
	isStyled: (node: Node) => boolean
) => {
	forEachStaticItem(
		args,
		(arg) => {
			checkClassValueIsStatic(context, arg, { cnStyle: true, isStyled });
		},
		reportSpread(context)
	);
};
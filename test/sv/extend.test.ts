import t from 'tap';
import { createSV, sv, type VariantProps } from '../../src/index.ts';

// sv() - extend

t.test('appends base classes after the parent ones', (t) => {
	const parent = sv('btn', { base: 'font-medium', variants: {} });
	const child = sv({ extend: parent, base: 'inline-flex', variants: {} });

	t.equal(child(), 'btn font-medium inline-flex', 'parent base first');

	t.end();
});

t.test('child base args follow the parent base classes', (t) => {
	const parent = sv('btn', { variants: {} });
	const child = sv('gap-2', ['px-4'], {
		extend: parent,
		base: 'flex',
		variants: {}
	});

	t.equal(child(), 'btn gap-2 px-4 flex', 'base args then base field');

	t.end();
});

t.test('child base classes follow the parent base slot', (t) => {
	const parent = sv({ base: 'p-base', slots: { base: 'p-slot', icon: 'i' } });

	t.equal(
		sv({ extend: parent, base: 'c-base', variants: {} })().base,
		'p-base p-slot c-base',
		'child base field after the parent base slot'
	);
	t.equal(
		sv('c-arg', { extend: parent, variants: {} })().base,
		'p-base p-slot c-arg',
		'child base args after the parent base slot'
	);
	t.equal(
		sv({ extend: parent, base: 'c-base', slots: { base: 'c-slot' } })()
			.base,
		'p-base p-slot c-base c-slot',
		'child base field then child base slot'
	);

	t.end();
});

t.test('keeps the parent base when the child has none', (t) => {
	const parent = sv('btn', { variants: {} });
	const child = sv({ extend: parent, variants: {} });

	t.equal(child(), 'btn', 'inherited base only');

	t.end();
});

t.test('merges variants and their values', (t) => {
	const parent = sv('btn', {
		variants: {
			size: { sm: 'text-sm', lg: 'text-lg' },
			intent: { primary: 'bg-blue-500' }
		},
		defaultVariants: { size: 'sm' }
	});
	const child = sv({
		extend: parent,
		variants: {
			size: { sm: 'p-1', xl: ['text-xl', 'p-4'] },
			round: { true: 'rounded-full' }
		}
	});

	t.equal(
		child(),
		'btn text-sm p-1',
		'value in both is joined, parent first'
	);
	t.equal(child({ size: 'lg' }), 'btn text-lg', 'parent-only value kept');
	t.equal(child({ size: 'xl' }), 'btn text-xl p-4', 'child-only value kept');
	t.equal(
		child({ intent: 'primary', round: true }),
		'btn text-sm p-1 bg-blue-500 rounded-full',
		'variants from both sides'
	);

	t.end();
});

t.test('merges a boolean shorthand with a value record', (t) => {
	const parent = sv('btn', {
		variants: { disabled: 'opacity-50', loading: { true: 'cursor-wait' } }
	});
	const child = sv({
		extend: parent,
		variants: {
			disabled: { true: 'cursor-not-allowed', false: 'cursor-pointer' },
			loading: 'animate-pulse'
		}
	});

	t.equal(
		child({ disabled: true, loading: true }),
		'btn opacity-50 cursor-not-allowed cursor-wait animate-pulse',
		'shorthand stands for its true value'
	);
	t.equal(child({ disabled: false }), 'btn cursor-pointer', 'false value');

	t.end();
});

t.test('merges slots and per-slot variant values', (t) => {
	const parent = sv('border', {
		slots: { header: 'font-bold', body: 'py-4' },
		variants: {
			size: {
				sm: { header: 'text-sm' },
				lg: 'p-6'
			}
		}
	});
	const child = sv('shadow', {
		extend: parent,
		slots: { body: 'px-4', footer: 'pt-2' },
		variants: {
			size: {
				sm: 'p-2',
				lg: { header: 'text-lg', footer: 'text-lg' }
			}
		}
	});

	t.same(
		child({ size: 'sm' }),
		{
			base: 'border shadow p-2',
			header: 'font-bold text-sm',
			body: 'py-4 px-4',
			footer: 'pt-2'
		},
		'class value merges into base, per-slot object kept'
	);
	t.same(
		child({ size: 'lg' }),
		{
			base: 'border shadow p-6',
			header: 'font-bold text-lg',
			body: 'py-4 px-4',
			footer: 'pt-2 text-lg'
		},
		'per-slot objects from both sides'
	);

	t.end();
});

t.test('merges per-slot values that both set a slot', (t) => {
	const parent = sv('border', {
		slots: { header: 'font-bold' },
		variants: { size: { sm: { header: 'text-sm' } } }
	});
	const child = sv({
		extend: parent,
		variants: { size: { sm: { header: 'leading-tight' } } }
	});

	t.equal(
		child({ size: 'sm' }).header,
		'font-bold text-sm leading-tight',
		'slot classes joined, parent first'
	);

	t.end();
});

t.test('an undefined value on either side adds nothing', (t) => {
	const parent = sv('border', {
		slots: { header: 'font-bold', body: undefined },
		variants: { size: { sm: undefined, lg: 'text-lg' } }
	});
	const child = sv({
		extend: parent,
		slots: { header: undefined, body: 'py-4' },
		variants: { size: { sm: 'text-sm', lg: undefined } }
	});

	t.same(
		child({ size: 'sm' }),
		{ base: 'border text-sm', header: 'font-bold', body: 'py-4' },
		'undefined parent value takes the child one'
	);
	t.equal(child({ size: 'lg' }).base, 'border text-lg', 'undefined child');

	t.end();
});

t.test('merges variants named like Object.prototype members', (t) => {
	const parent = sv('btn', { variants: { toString: { a: 'text-a' } } });
	const child = sv({
		extend: parent,
		variants: { toString: { b: 'text-b' }, valueOf: { c: 'text-c' } }
	});

	// Every prototype-named variant is passed, as TypeScript checks a literal's
	// inherited members against the declared ones
	t.equal(
		child({ toString: 'a', valueOf: 'c' }),
		'btn text-a text-c',
		'inherited value'
	);
	t.equal(child({ toString: 'b', valueOf: 'c' }), 'btn text-b text-c', 'own');

	t.end();
});

t.test('child defaults win over parent defaults', (t) => {
	const parent = sv('btn', {
		variants: {
			size: { sm: 'text-sm', lg: 'text-lg' },
			intent: { primary: 'bg-blue-500', danger: 'bg-red-500' }
		},
		defaultVariants: { size: 'sm', intent: 'primary' }
	});
	const child = sv({
		extend: parent,
		variants: {},
		defaultVariants: { size: 'lg' }
	});

	t.equal(child(), 'btn text-lg bg-blue-500', 'merged defaults');

	t.end();
});

t.test('concatenates compound variants and slots, parent first', (t) => {
	const parent = sv('border', {
		slots: { header: 'font-bold' },
		variants: { size: { sm: 'p-2', lg: 'p-6' } },
		compoundVariants: [{ size: 'lg', class: 'uppercase' }],
		compoundSlots: [{ slots: ['header'], class: 'px-2' }]
	});
	const child = sv({
		extend: parent,
		variants: {},
		compoundVariants: [{ size: 'lg', class: 'tracking-wide' }],
		compoundSlots: [{ size: 'lg', slots: ['header'], class: 'px-6' }]
	});

	t.same(
		child({ size: 'lg' }),
		{
			base: 'border p-6 uppercase tracking-wide',
			header: 'font-bold px-2 px-6'
		},
		'compounds from both sides'
	);

	t.end();
});

t.test('keeps compound entries when only one side has them', (t) => {
	const parent = sv('btn', {
		variants: { size: { lg: 'text-lg' } },
		compoundVariants: [{ size: 'lg', class: 'uppercase' }]
	});
	const child = sv({ extend: parent, variants: {} });
	const plain = sv('btn', { variants: { size: { lg: 'text-lg' } } });
	const grandchild = sv({
		extend: plain,
		variants: {},
		compoundVariants: [{ size: 'lg', class: 'italic' }]
	});

	t.equal(child({ size: 'lg' }), 'btn text-lg uppercase', 'parent only');
	t.equal(grandchild({ size: 'lg' }), 'btn text-lg italic', 'child only');

	t.end();
});

t.test('unions groups, joining a group in both', (t) => {
	const parent = sv('border', {
		slots: { header: 'font-bold', body: 'py-4', footer: 'pt-2' },
		groups: { content: ['header', 'body'], edges: ['header'] }
	});
	const child = sv({
		extend: parent,
		groups: { content: ['body', 'footer'], all: ['base', 'footer'] },
		variants: {}
	});

	t.same(
		child({ class: { content: 'px-4', edges: 'mt-1', all: 'm-0' } }),
		{
			base: 'border m-0',
			header: 'font-bold px-4 mt-1',
			body: 'py-4 px-4',
			footer: 'pt-2 px-4 m-0'
		},
		'merged groups'
	);

	t.end();
});

t.test('keeps child classes after a parent group class', (t) => {
	const grandparent = sv({
		slots: { header: 'h', body: 'b' },
		groups: { content: ['header', 'body'] },
		variants: { size: { sm: { header: 'p1' } } }
	});
	const parent = sv({
		extend: grandparent,
		variants: { size: { sm: { content: 'p2' } } }
	});
	const child = sv({
		extend: parent,
		variants: { size: { sm: { header: 'c1' } } }
	});

	t.same(
		child({ size: 'sm' }),
		{ base: '', header: 'h p1 p2 c1', body: 'b p2' },
		'joined per slot'
	);

	// Joined per slot, the group still stands for the slots it ends up with.
	const grown = sv({
		extend: child,
		slots: { footer: 'f' },
		groups: { content: ['footer'] },
		variants: {}
	});

	t.equal(
		grown({ size: 'sm' }).footer,
		'f p2',
		'a slot added to the group later'
	);

	t.end();
});

t.test('a config repeated along one chain is kept', (t) => {
	const required = sv({
		variants: { size: { sm: 'a', lg: 'b' } },
		requiredVariants: ['size']
	});
	const defaulted = sv({
		extend: required,
		variants: {},
		defaultVariants: { size: 'sm' }
	});
	const requiredAgain = sv({
		extend: defaulted,
		variants: { size: { sm: 'a', lg: 'b' } },
		requiredVariants: ['size']
	});
	const child = sv({ extend: requiredAgain, variants: {} });
	const other = sv({ base: 'o', variants: {} });
	const listed = sv({ extend: [other, requiredAgain], variants: {} });

	t.throws(
		// @ts-expect-error - the parent requires size again
		() => child(),
		{ message: 'Missing required variant: "size"' },
		'the requirement the parent restores stays'
	);
	t.equal(child({ size: 'lg' }), 'b b', 'the parent classes stay');

	t.throws(
		// @ts-expect-error - the listed parent requires size again
		() => listed(),
		{ message: 'Missing required variant: "size"' },
		'the requirement a listed parent restores stays'
	);
	t.equal(listed({ size: 'lg' }), 'o b b', 'a listed parent classes stay');

	t.end();
});

t.test('parents with the same config count as one', (t) => {
	const required = sv({
		variants: { size: { sm: 'a', lg: 'b' } },
		requiredVariants: ['size']
	});
	const defaulted = sv({
		variants: { size: { sm: 'c', lg: 'd' } },
		defaultVariants: { size: 'sm' }
	});
	const twin = sv({
		variants: { size: { sm: 'a', lg: 'b' } },
		requiredVariants: ['size']
	});
	const child = sv({ extend: [required, defaulted, twin], variants: {} });

	// The types can't tell `twin` from `required`, so neither does the merge:
	// it requires nothing again after `defaulted`.
	t.equal(child(), 'a c', 'the twin adds nothing');

	const list = sv({ base: ['x', 'y'], variants: {} });
	const sameList = sv({ base: ['x', 'y'], variants: {} });
	const otherItem = sv({ base: ['x', 'z'], variants: {} });
	const shorter = sv({ base: ['x'], variants: {} });
	const text = sv({ base: 'x', variants: {} });

	t.equal(
		sv({
			extend: [list, sameList, otherItem, shorter, text],
			variants: {}
		})(),
		'x y x z x x',
		'a different class list is another config'
	);

	const upper = (className: string) => className.toUpperCase();
	const shouting = sv({ base: 'x', variants: {}, postProcess: upper });
	const sameFn = sv({ base: 'x', variants: {}, postProcess: upper });
	const otherFn = sv({
		base: 'x',
		variants: {},
		postProcess: (className: string) => className.toUpperCase()
	});

	t.equal(
		sv({ extend: [shouting, sameFn, otherFn], variants: {} })(),
		'X X',
		'a different function is another config'
	);

	const unsetA = sv({ slots: { a: undefined } });
	const unsetB = sv({ slots: { b: undefined } });

	t.same(
		sv({ extend: [unsetA, unsetB], slots: { base: 'z' } })(),
		{ base: 'z', a: '', b: '' },
		'records with other keys are other configs, though all are unset'
	);

	t.end();
});

t.test('keeps the own order of a group and one of its slots', (t) => {
	const shared = {
		slots: { header: 'h', body: 'b' },
		groups: { content: ['header', 'body'] }
	} as const;
	const slotParent = sv({
		...shared,
		variants: { size: { lg: { header: 'm-1' } } }
	});
	const groupParent = sv({
		...shared,
		variants: { size: { lg: { content: 'm-1' } } }
	});
	const groupFirst = sv({
		extend: slotParent,
		variants: { size: { lg: { content: 'p-2', header: 'p-4' } } }
	});
	const slotFirst = sv({
		extend: groupParent,
		variants: { size: { lg: { header: 'p-4', content: 'p-2' } } }
	});

	t.same(
		groupFirst({ size: 'lg' }),
		{ base: '', header: 'h m-1 p-2 p-4', body: 'b p-2' },
		'group class ahead of the slot class'
	);
	t.same(
		slotFirst({ size: 'lg' }),
		{ base: '', header: 'h m-1 p-4 p-2', body: 'b m-1 p-2' },
		'slot class ahead of the group class'
	);

	t.end();
});

t.test('a parent group class reaches slots a child adds to it', (t) => {
	const parent = sv({
		slots: { a: 'a', b: 'b' },
		groups: { g: ['a'] },
		variants: { s: { x: { g: 'pg' } } }
	});
	const child = sv({
		extend: parent,
		groups: { g: ['b'] },
		variants: { s: { x: { a: 'ca' } } }
	});

	t.same(child({ s: 'x' }), { base: '', a: 'a pg ca', b: 'b pg' });

	t.end();
});

t.test('unions presets, merging a preset in both', (t) => {
	const parent = sv('btn', {
		variants: {
			size: { sm: 'text-sm', lg: 'text-lg' },
			intent: { primary: 'bg-blue-500', danger: 'bg-red-500' }
		},
		presets: {
			cta: { size: 'lg', intent: 'primary' },
			subtle: { size: 'sm' }
		}
	});
	const child = sv({
		extend: parent,
		variants: {},
		presets: { cta: { intent: 'danger' }, alert: { intent: 'danger' } }
	});

	t.equal(child({ preset: 'cta' }), 'btn text-lg bg-red-500', 'merged');
	t.equal(child({ preset: 'subtle' }), 'btn text-sm', 'parent only');
	t.equal(child({ preset: 'alert' }), 'btn bg-red-500', 'child only');

	t.end();
});

t.test('unions required variants', (t) => {
	const parent = sv('btn', {
		variants: {
			size: { sm: 'text-sm' },
			intent: { primary: 'bg-blue-500' }
		},
		requiredVariants: ['intent']
	});
	const child = sv({
		extend: parent,
		variants: { tone: { soft: 'opacity-80' } },
		requiredVariants: ['tone']
	});

	t.throws(
		// @ts-expect-error - inherited required variant missing
		() => child({ tone: 'soft' }),
		{ message: 'Missing required variant: "intent"' },
		'inherited requirement'
	);
	t.throws(
		// @ts-expect-error - own required variant missing
		() => child({ intent: 'primary' }),
		{ message: 'Missing required variant: "tone"' },
		'own requirement'
	);
	t.equal(
		child({ intent: 'primary', tone: 'soft' }),
		'btn bg-blue-500 opacity-80',
		'both passed'
	);

	t.end();
});

t.test('resolves requiredVariants: true on each side', (t) => {
	const parent = sv('btn', {
		variants: { size: { sm: 'text-sm' } },
		requiredVariants: true
	});
	const child = sv({
		extend: parent,
		variants: { tone: { soft: 'opacity-80' } }
	});
	const strict = sv({
		extend: parent,
		variants: { tone: { soft: 'opacity-80' } },
		requiredVariants: true
	});

	t.equal(child({ size: 'sm' }), 'btn text-sm', 'parent true covers its own');
	t.throws(
		// @ts-expect-error - tone is required by the child's true
		() => strict({ size: 'sm' }),
		{ message: 'Missing required variant: "tone"' },
		'child true covers every variant'
	);

	t.end();
});

t.test('requiredVariants: true with no variants requires nothing', (t) => {
	const parent = sv('btn', { variants: {} });
	const child = sv({ extend: parent, variants: {}, requiredVariants: true });

	t.equal(child(), 'btn', 'nothing to require');

	t.end();
});

t.test('a child default lifts an inherited requirement', (t) => {
	const parent = sv('btn', {
		variants: { intent: { primary: 'bg-blue-500', danger: 'bg-red-500' } },
		requiredVariants: ['intent']
	});
	const child = sv({
		extend: parent,
		variants: {},
		defaultVariants: { intent: 'danger' },
		requiredVariants: false
	});

	t.equal(child(), 'btn bg-red-500', 'default used, no longer required');

	t.end();
});

t.test('an undefined child preset value keeps the inherited one', (t) => {
	const parent = sv('btn', {
		variants: {
			size: { sm: 'text-sm', lg: 'text-lg' },
			tone: { a: 'bg-a', b: 'bg-b' }
		},
		presets: { cta: { size: 'lg', tone: 'a' } }
	});
	const child = sv({
		extend: parent,
		variants: {},
		// An explicit undefined preset value is only reachable from untyped
		// code, as with `exactOptionalPropertyTypes` off.
		// @ts-expect-error explicit undefined preset value
		presets: { cta: { size: undefined, tone: 'b' } }
	});

	t.equal(
		child({ preset: 'cta' }),
		'btn text-lg bg-b',
		'inherited size kept, own tone wins'
	);

	t.end();
});

t.test("an undefined default keeps another parent's requirement", (t) => {
	const required = sv({
		variants: { intent: { primary: 'bg-blue-500' } },
		requiredVariants: ['intent']
	});
	const unset = sv({
		variants: { intent: { primary: 'text-white' } },
		// @ts-expect-error - an undefined default sets nothing
		defaultVariants: { intent: undefined }
	});
	const child = sv({ extend: [required, unset], variants: {} });

	t.throws(
		() => child(),
		{ message: 'Missing required variant: "intent"' },
		'an undefined default lifts nothing'
	);
	t.equal(
		child({ intent: 'primary' }),
		'bg-blue-500 text-white',
		'the variant still applies'
	);

	t.end();
});

t.test('an undefined child default keeps an inherited requirement', (t) => {
	const parent = sv('btn', {
		variants: { intent: { primary: 'bg-blue-500', danger: 'bg-red-500' } },
		requiredVariants: ['intent']
	});
	const child = sv({
		extend: parent,
		variants: { size: { sm: 'text-sm' } },
		// @ts-expect-error - an undefined default leaves intent required
		defaultVariants: { intent: undefined, size: 'sm' }
	});

	t.throws(
		() => child(),
		{ message: 'Missing required variant: "intent"' },
		'still required'
	);
	t.equal(
		child({ intent: 'primary' }),
		'btn bg-blue-500 text-sm',
		'passed value used'
	);

	t.end();
});

t.test('a child requirement drops an inherited default', (t) => {
	const parent = sv('btn', {
		variants: { size: { sm: 'text-sm', lg: 'text-lg' } },
		defaultVariants: { size: 'sm' }
	});
	const child = sv({
		extend: parent,
		variants: {},
		requiredVariants: ['size']
	});

	t.throws(
		// @ts-expect-error - size is required by the child
		() => child(),
		{ message: 'Missing required variant: "size"' },
		'no longer defaulted'
	);
	t.equal(child({ size: 'lg' }), 'btn text-lg', 'passed value used');

	t.end();
});

t.test('a later parent requirement drops an earlier default', (t) => {
	const defaulted = sv('btn', {
		variants: { size: { sm: 'text-sm', lg: 'text-lg' } },
		defaultVariants: { size: 'sm' }
	});
	const required = sv({
		variants: { size: { sm: 'p-1', lg: 'p-4' } },
		requiredVariants: ['size']
	});
	const child = sv({ extend: [defaulted, required], variants: {} });

	t.throws(
		// @ts-expect-error - size is required by the later parent
		() => child(),
		{ message: 'Missing required variant: "size"' },
		'the later requirement wins'
	);
	t.equal(child({ size: 'lg' }), 'btn text-lg p-4', 'passed value used');

	t.end();
});

t.test('createSV requiredVariants: true drops inherited defaults', (t) => {
	const strict = createSV({ requiredVariants: true });
	const parent = sv('btn', {
		variants: { size: { sm: 'text-sm', lg: 'text-lg' } },
		defaultVariants: { size: 'sm' }
	});
	const child = strict({ extend: parent, variants: {} });

	t.throws(
		// @ts-expect-error - every variant is required by the factory default
		() => child(),
		{ message: 'Missing required variant: "size"' },
		'factory requirement wins over the parent default'
	);
	t.equal(child({ size: 'lg' }), 'btn text-lg', 'passed value used');

	t.end();
});

t.test('unions multi slots, resolving true on each side', (t) => {
	const parent = sv('border', {
		slots: { header: 'font-bold', body: 'py-4' },
		multiSlots: ['header'],
		variants: { size: { sm: { header: 'text-sm', body: 'text-sm' } } }
	});
	const child = sv({ extend: parent, slots: { footer: 'pt-2' } });
	const all = sv({
		extend: parent,
		slots: { footer: 'pt-2' },
		multiSlots: true
	});
	const fromTrue = sv('border', {
		slots: { header: 'font-bold' },
		multiSlots: true
	});
	const extended = sv({ extend: fromTrue, slots: { footer: 'pt-2' } });

	const result = child();

	t.equal(typeof result.header, 'function', 'inherited multi slot');
	t.equal(result.header({ size: 'sm' }), 'font-bold text-sm', 'slot fn');
	t.equal(result.footer, 'pt-2', 'other slots stay strings');
	t.equal(typeof all().footer, 'function', 'child true covers all slots');
	t.equal(typeof extended().header, 'function', 'parent true resolved');
	t.equal(extended().footer, 'pt-2', 'parent true only covers its slots');

	t.end();
});

t.test('a parent group in multi slots covers only its own slots', (t) => {
	const parent = sv({
		slots: { a: 'a', b: 'b' },
		groups: { g: ['a'] },
		multiSlots: ['g']
	});
	const child = sv({
		extend: parent,
		slots: { c: 'c' },
		groups: { g: ['c'] }
	});
	const own = sv({ extend: parent, slots: { c: 'c' }, multiSlots: ['g'] });
	const result = child();

	t.equal(typeof result.a, 'function', 'the group slot it had');
	t.equal(result.c, 'c', 'a slot the child adds to the group');
	t.equal(typeof own().a, 'function', 'a child naming the group');

	t.end();
});

t.test('inherits behaviour options unless the child sets them', (t) => {
	const upper = (className: string) => className.toUpperCase();
	const lower = (className: string) => className.toLowerCase();
	const parent = sv('Btn', {
		variants: { size: { sm: 'Text-Sm' } },
		cacheSize: 1,
		introspection: true,
		postProcess: upper
	});
	const child = sv({ extend: parent, variants: {} });
	const own = sv({
		extend: parent,
		variants: {},
		cacheSize: 4,
		introspection: false,
		postProcess: lower
	});

	t.equal(child({ size: 'sm' }), 'BTN TEXT-SM', 'postProcess inherited');
	t.same(child.variantKeys, ['size'], 'introspection inherited');
	child();
	t.equal(child.getCacheSize(), 1, 'cacheSize inherited');
	t.equal(own({ size: 'sm' }), 'btn text-sm', 'own postProcess');
	t.notOk('variantKeys' in own, 'own introspection');

	t.end();
});

t.test('extends several parents left to right', (t) => {
	const sized = sv('btn', {
		variants: { size: { sm: 'text-sm', lg: 'text-lg' } },
		defaultVariants: { size: 'sm' },
		introspection: true
	});
	const toned = sv('inline-flex', {
		variants: {
			size: { sm: 'p-1', lg: 'px-4' },
			tone: { soft: 'opacity-80' }
		},
		defaultVariants: { size: 'lg' }
	});
	const child = sv({ extend: [sized, toned], base: 'gap-2', variants: {} });

	t.equal(child(), 'btn inline-flex gap-2 text-lg px-4', 'later parent wins');
	t.equal(
		child({ size: 'sm', tone: 'soft' }),
		'btn inline-flex gap-2 text-sm p-1 opacity-80',
		'values joined in parent order'
	);
	t.same(
		child.variantKeys,
		['size', 'tone'],
		'a parent leaving introspection unset defers to an earlier one'
	);

	t.end();
});

t.test('a factory default fills in introspection no parent sets', (t) => {
	const introspectSV = createSV({ introspection: true });
	const plain = sv({ variants: { size: { sm: 'a' } } });
	const off = sv({ variants: { size: { sm: 'a' } }, introspection: false });
	const offFactory = createSV({ introspection: false })({
		variants: { size: { sm: 'a' } }
	});

	const child = introspectSV({ extend: plain, variants: {} });

	t.same(child.variantKeys, ['size'], 'unset parent');

	const offChild = introspectSV({ extend: off, variants: {} });
	const offFactoryChild = introspectSV({ extend: offFactory, variants: {} });

	// @ts-expect-error - the parent turns it off
	t.notOk(offChild.variantKeys, 'parent sets false');
	// @ts-expect-error - the parent's factory turns it off
	t.notOk(offFactoryChild.variantKeys, "parent's factory sets false");

	const grandchild = sv({ extend: child, variants: {} });

	t.same(grandchild.variantKeys, ['size'], 'the resolved value is inherited');

	t.end();
});

t.test('a parent shaped like an earlier one requires nothing again', (t) => {
	const required = sv({
		variants: { size: { sm: 'a', lg: 'b' } },
		requiredVariants: ['size']
	});
	const defaulted = sv({
		variants: { size: { sm: 'c', lg: 'd' } },
		defaultVariants: { size: 'sm' }
	});
	const twin = sv({
		variants: { size: { sm: 'e', lg: 'f' } },
		requiredVariants: ['size']
	});
	const child = sv({ extend: [required, defaulted, twin], variants: {} });
	const pair = sv({ extend: [required, twin], variants: {} });

	// The types can't tell `twin` from `required` here either, though its
	// classes differ.
	t.equal(child(), 'a c e', 'the twin adds its classes only');
	t.equal(child({ size: 'lg' }), 'b d f', 'for every value');
	t.throws(
		// @ts-expect-error - the first parent's requirement stays
		() => pair(),
		{ message: 'Missing required variant: "size"' },
		'a requirement nothing lifts stays'
	);

	const hidden = sv({
		slots: { icon: 'a' },
		groups: { all: ['base', 'icon'] },
		variants: { tone: { soft: 'b' } },
		introspection: false
	});
	const shown = sv({ variants: { on: { yes: 'c' } }, introspection: true });
	const hiddenTwin = sv({
		slots: { icon: 'a' },
		groups: { all: ['icon', 'base'] },
		variants: { tone: { soft: 'e' } },
		introspection: false
	});
	const merged = sv({ extend: [hidden, shown, hiddenTwin], variants: {} });

	t.equal(merged.getMaxEntries(), 4, 'the twin leaves introspection on');
	t.same(
		merged({ tone: 'soft' }),
		{ base: 'b e', icon: 'a a' },
		'the twin classes stay'
	);

	const shownTwin = sv({
		variants: { on: { yes: 'f' } },
		introspection: true
	});
	const turnedOn = sv({ extend: [shown, hidden, shownTwin], variants: {} });

	// Types that tell the twins apart turn introspection on, so it is.
	t.ok('getMaxEntries' in turnedOn, 'a twin turning introspection on does');

	t.end();
});

t.test('merges a shared ancestor once', (t) => {
	const root = sv('a', {
		variants: { s: { x: 'ax' } },
		compoundVariants: [{ s: 'x', class: 'cmp' }]
	});
	const left = sv({ extend: root, base: 'b', variants: {} });
	const right = sv({ extend: root, base: 'c', variants: {} });

	t.equal(
		sv({ extend: [left, right], variants: {} })({ s: 'x' }),
		'a b c ax cmp',
		'diamond'
	);
	t.equal(
		sv({ extend: [root, left], variants: {} })({ s: 'x' }),
		'a b ax cmp',
		'a parent that also extends an earlier one'
	);
	t.equal(
		sv({ extend: [root, root], variants: {} })({ s: 'x' }),
		'a ax cmp',
		'the same parent twice'
	);

	t.end();
});

t.test('types merge a shared ancestor once', (t) => {
	const required = sv({
		variants: { size: { sm: 's' } },
		requiredVariants: ['size']
	});
	const lifted = sv({
		extend: required,
		variants: {},
		defaultVariants: { size: 'sm' }
	});
	const plain = sv({ extend: required, base: 'p', variants: {} });

	t.equal(
		sv({ extend: [lifted, plain], variants: {} })(),
		'p s',
		'a default one parent gives stays'
	);

	const defaulted = sv({
		variants: { size: { sm: 's' } },
		defaultVariants: { size: 'sm' }
	});
	const requiring = sv({
		extend: defaulted,
		variants: {},
		requiredVariants: ['size']
	});
	const other = sv({ extend: defaulted, base: 'o', variants: {} });
	const diamond = sv({ extend: [requiring, other], variants: {} });
	const repeated = sv({ extend: [requiring, defaulted], variants: {} });

	t.throws(
		// @ts-expect-error - the first parent's requirement stays
		() => diamond(),
		{ message: 'Missing required variant: "size"' },
		'a requirement one parent adds stays'
	);
	t.throws(
		// @ts-expect-error - the repeated parent adds nothing
		() => repeated(),
		{ message: 'Missing required variant: "size"' },
		'a parent repeated after its child adds nothing'
	);

	const shown = sv({ variants: { size: { sm: 's' } }, introspection: true });
	const hidden = sv({ extend: shown, variants: {}, introspection: false });
	const merged = sv({ extend: [hidden, shown], variants: {} });

	// @ts-expect-error - introspection stays off
	void merged.getVariantValues;
	t.notOk('getVariantValues' in merged, 'introspection stays off');

	t.end();
});

t.test('a child name is checked against inherited presets and groups', (t) => {
	const preset = sv({
		variants: { size: { sm: 's' } },
		presets: { tone: { size: 'sm' } }
	});
	const grouped = sv({ slots: { a: 'a' }, groups: { g: ['a'] } });

	t.throws(
		() =>
			// @ts-expect-error - a variant can't be named like a preset
			sv({ extend: preset, variants: { tone: { warm: 'w' } } }),
		{ message: 'Preset "tone" cannot have the same name as a variant' },
		'a variant named like an inherited preset'
	);
	t.throws(
		() =>
			// @ts-expect-error - a group can't be named like a slot
			sv({ extend: grouped, groups: { a: ['a'] }, variants: {} }),
		{ message: 'Group "a" cannot have the same name as a slot' },
		'a group named like an inherited slot'
	);
	t.throws(
		() =>
			// @ts-expect-error - a slot can't be named like a group
			sv({ extend: grouped, slots: { g: 'g' } }),
		{ message: 'Group "g" cannot have the same name as a slot' },
		'a slot named like an inherited group'
	);

	t.end();
});

t.test('parents must not give one name two meanings', (t) => {
	const preset = sv({
		variants: { size: { sm: 's' } },
		presets: { tone: { size: 'sm' } }
	});
	const toned = sv({ variants: { tone: { warm: 'w' } } });
	const grouped = sv({ slots: { a: 'a' }, groups: { g: ['a'] } });
	const slotted = sv({ slots: { g: 'g' } });

	t.throws(
		// @ts-expect-error - one parent's preset is another's variant
		() => sv({ extend: [preset, toned], variants: {} }),
		{ message: 'Preset "tone" cannot have the same name as a variant' },
		'a preset then a variant'
	);
	t.throws(
		// @ts-expect-error - one parent's variant is another's preset
		() => sv({ extend: [toned, preset], variants: {} }),
		{ message: 'Preset "tone" cannot have the same name as a variant' },
		'a variant then a preset'
	);
	t.throws(
		// @ts-expect-error - one parent's group is another's slot
		() => sv({ extend: [grouped, slotted], variants: {} }),
		{ message: 'Group "g" cannot have the same name as a slot' },
		'a group then a slot'
	);
	t.doesNotThrow(
		() => sv({ extend: [preset, grouped], variants: {} }),
		'distinct names'
	);

	t.end();
});

t.test('introspection types follow the merged values', (t) => {
	const parent = sv({
		slots: { icon: 'i' },
		variants: { size: { sm: { icon: 'pi' }, lg: 'pl' } },
		presets: { cta: { size: 'lg' } }
	});
	const child = sv({
		extend: parent,
		variants: { size: { sm: 'cs', lg: 'cl' } },
		presets: { cta: { size: 'sm' }, quiet: { size: 'lg' } },
		introspection: true
	});
	const { sm, lg } = child.variants.size;
	const icon: string | string[] | undefined = sm.icon;
	const joined: string = lg;
	const ctaSize: 'sm' | 'lg' | undefined = child.presets.cta.size;

	t.same(sm, { icon: 'pi', base: 'cs' }, 'a slot record and a class');
	t.equal(icon, 'pi', 'the inherited slot class');
	t.equal(joined, 'pl cl', 'two classes joined');
	t.equal(ctaSize, 'sm', 'a preset both define, the child winning');

	t.end();
});

t.test('a parent requiring every variant keeps to its own', (t) => {
	const toned = sv({ variants: { tone: { soft: 'opacity-80' } } });
	const sized = sv({
		variants: { size: { sm: 'text-sm' } },
		slots: { icon: 'size-4' },
		requiredVariants: true,
		multiSlots: true
	});
	const child = sv({ extend: [toned, sized], variants: {} });
	const { base, icon } = child({ size: 'sm' });

	t.equal(base(), 'text-sm', 'tone stays optional');
	t.equal(icon(), 'size-4', 'slots of the parent are multi slots');

	t.end();
});

t.test('an empty extend list is the same as none', (t) => {
	const button = sv('btn', {
		extend: [],
		variants: { size: { sm: 'text-sm' } }
	});

	t.equal(button({ size: 'sm' }), 'btn text-sm', 'plain component');

	t.end();
});

t.test('grandchildren inherit the merged config', (t) => {
	const root = sv('btn', { variants: { size: { sm: 'text-sm' } } });
	const middle = sv('inline-flex', {
		extend: root,
		variants: { size: { sm: 'p-1' } }
	});
	const leaf = sv({ extend: middle, variants: { size: { sm: 'gap-1' } } });

	t.equal(leaf({ size: 'sm' }), 'btn inline-flex text-sm p-1 gap-1', 'chain');

	t.end();
});

t.test('introspection reports the merged config', (t) => {
	const parent = sv('btn', {
		variants: { size: { sm: 'text-sm' } },
		compoundVariants: [{ size: 'sm', class: 'italic' }]
	});
	const child = sv({
		extend: parent,
		base: 'flex',
		variants: { tone: { soft: 'opacity-80' } },
		introspection: true
	});

	t.equal(child.base, 'btn flex', 'merged base');
	t.same(child.variantKeys, ['size', 'tone'], 'merged variant keys');
	t.same(
		child.compoundVariants,
		[{ size: 'sm', class: 'italic' }],
		'inherited compounds'
	);

	t.end();
});

t.test('explain shows inherited classes', (t) => {
	const parent = sv('btn', { variants: { size: { sm: 'text-sm' } } });
	const child = sv({
		extend: parent,
		variants: { size: { sm: 'p-1' } },
		introspection: true
	});

	t.same(
		child.explain({ size: 'sm' }).slots.base.variants,
		{ size: 'text-sm p-1' },
		'merged variant value'
	);

	t.end();
});

t.test('throws when extend names something other than a component', (t) => {
	const notComponent = () => 'btn';

	t.throws(
		// @ts-expect-error - not an sv() component
		() => sv({ extend: notComponent, variants: {} }),
		{ message: 'extend must be an sv() component' },
		'plain function'
	);
	t.throws(
		// @ts-expect-error - not an sv() component
		() => sv({ extend: [notComponent], variants: {} }),
		{ message: 'extend must be an sv() component' },
		'in a list'
	);

	t.end();
});

t.test('throws for a config with extend but no slots or variants', (t) => {
	const parent = sv({ base: 'a', variants: {} });

	t.throws(
		// @ts-expect-error - a config defines slots or variants
		() => sv({ extend: parent, base: 'b' }),
		{ message: 'A config with "extend" must define "slots" or "variants"' },
		'a single parent'
	);
	t.throws(
		// @ts-expect-error - a config defines slots or variants
		() => sv('b', { extend: [parent] }),
		{ message: 'A config with "extend" must define "slots" or "variants"' },
		'a list of parents'
	);
	t.equal(sv({ extend: true }), 'extend', 'a class named extend is one');
	t.equal(sv({ extend: [true] }), 'extend', 'whatever its condition');

	t.end();
});

t.test('validates the merged config', (t) => {
	const parent = sv('btn', {
		variants: { size: { sm: 'text-sm' } },
		requiredVariants: ['size']
	});

	t.throws(
		() =>
			sv({
				extend: parent,
				variants: {},
				// @ts-expect-error - own required variant with a default
				defaultVariants: { size: 'sm' },
				requiredVariants: ['size']
			}),
		{ message: /size/ },
		'own requirement with a default'
	);

	t.end();
});

t.test('createSV defaults sit below the parents', (t) => {
	const upper = (className: string) => className.toUpperCase();
	const lower = (className: string) => className.toLowerCase();
	const factory = createSV({ base: 'Factory', postProcess: lower });
	const parent = sv('Btn', { variants: {}, postProcess: upper });
	const bare = sv({ variants: {} });

	t.equal(
		factory({ extend: parent, variants: {} })(),
		'BTN',
		'parent postProcess kept'
	);
	t.equal(
		factory({ extend: bare, variants: {} })(),
		'factory',
		'factory fills what nobody sets'
	);

	t.end();
});

t.test('createSV list defaults apply to the child side', (t) => {
	const strict = createSV({ requiredVariants: true, multiSlots: true });
	const parent = sv('btn', {
		slots: { icon: 'size-4' },
		variants: { size: { sm: 'text-sm' } }
	});
	const child = strict({
		extend: parent,
		variants: { tone: { soft: 'opacity-80' } }
	});

	t.throws(
		// @ts-expect-error - every variant is required by the factory default
		() => child({ tone: 'soft' }),
		{ message: 'Missing required variant: "size"' },
		'factory true covers the merged variants'
	);
	t.equal(
		typeof child({ size: 'sm', tone: 'soft' }).icon,
		'function',
		'factory multiSlots covers the merged slots'
	);

	t.end();
});

t.test('a component built with createSV can be extended', (t) => {
	const factory = createSV({ postProcess: (value) => `${value}!` });
	const parent = factory('btn', { variants: {} });
	const child = sv({ extend: parent, base: 'flex', variants: {} });

	t.equal(child(), 'btn flex!', 'factory postProcess inherited');

	t.end();
});

// --- extend type tests ---

const _tParent = sv('btn', {
	slots: { icon: 'size-4' },
	groups: { parts: ['base', 'icon'] },
	variants: {
		size: { sm: 'text-sm', lg: 'text-lg' },
		intent: { primary: 'bg-blue-500', danger: 'bg-red-500' }
	},
	presets: { cta: { size: 'lg' } },
	requiredVariants: ['intent'],
	multiSlots: ['icon']
});

const _tChild = sv({
	extend: _tParent,
	slots: { label: 'truncate' },
	variants: {
		size: { xl: { icon: 'size-6', label: 'text-xl' } },
		round: { true: 'rounded-full' }
	},
	compoundVariants: [{ size: 'lg', intent: 'danger', class: { icon: 'x' } }],
	compoundSlots: [{ preset: 'cta', slots: ['parts', 'label'], class: 'y' }],
	defaultVariants: { size: 'xl' }
});

type TChildProps = VariantProps<typeof _tChild>;

type AssertTSize =
	Exclude<TChildProps['size'], null | undefined> extends 'sm' | 'lg' | 'xl'
		? 'xl' extends TChildProps['size']
			? true
			: false
		: false;
const _assertTSize: AssertTSize = true;

type AssertTRound = TChildProps['round'] extends boolean | null | undefined
	? true
	: false;
const _assertTRound: AssertTRound = true;

// Without presets, an inherited required variant stays required
const _tReq = sv('btn', {
	variants: { intent: { primary: 'bg-blue-500', danger: 'bg-red-500' } },
	requiredVariants: ['intent']
});
const _tReqChild = sv({
	extend: _tReq,
	variants: { size: { sm: 'text-sm' } },
	defaultVariants: { size: 'sm' }
});

type AssertTIntentRequired = undefined extends VariantProps<
	typeof _tReqChild
>['intent']
	? false
	: true;
const _assertTIntentRequired: AssertTIntentRequired = true;

type TChildResult = ReturnType<typeof _tChild>;

type AssertTSlots = keyof TChildResult extends 'base' | 'icon' | 'label'
	? 'label' extends keyof TChildResult
		? true
		: false
	: false;
const _assertTSlots: AssertTSlots = true;

type AssertTMultiSlot = TChildResult['icon'] extends string ? false : true;
const _assertTMultiSlot: AssertTMultiSlot = true;

// An inherited required variant with a child default is no longer required
const _tLifted = sv({
	extend: _tReq,
	variants: {},
	defaultVariants: { intent: 'danger' }
});

type AssertTLifted = undefined extends VariantProps<typeof _tLifted>['intent']
	? true
	: false;
const _assertTLifted: AssertTLifted = true;

// Several parents merge their variants
const _tOther = sv({ variants: { tone: { soft: 'opacity-80' } } });
const _tMulti = sv({ extend: [_tParent, _tOther], variants: {} });

type AssertTMulti = 'tone' extends keyof VariantProps<typeof _tMulti>
	? true
	: false;
const _assertTMulti: AssertTMulti = true;

// Introspection is inherited from the last parent
const _tIntro = sv({ variants: { size: { sm: 'a' } }, introspection: true });
const _tIntroChild = sv({ extend: _tIntro, variants: {} });

type AssertTIntro = 'variantKeys' extends keyof typeof _tIntroChild
	? true
	: false;
const _assertTIntro: AssertTIntro = true;

const _tErrors = () => {
	sv({
		extend: _tParent,
		variants: {},
		// @ts-expect-error - unknown inherited variant value
		compoundVariants: [{ size: 'xx', class: 'x' }]
	});
	sv({
		extend: _tParent,
		variants: {},
		// @ts-expect-error - unknown variant
		defaultVariants: { nope: 'x' }
	});
	sv({
		extend: _tParent,
		// @ts-expect-error - unknown slot
		variants: { size: { sm: { nope: 'x' } } }
	});
	sv({
		extend: _tParent,
		// @ts-expect-error - unknown slot beside an inherited one
		variants: { size: { sm: { base: 'x', nope: 'y' } } }
	});
	// @ts-expect-error - intent is still required
	_tReqChild({ size: 'sm' });
};
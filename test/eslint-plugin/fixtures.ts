import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import t from 'tap';
import { IMPORT, IMPORT_SV_CN } from './helpers.ts';

// Cross-file resolution needs modules that really exist on disk, so the
// fixtures below are written to a temp directory for the duration of the run.
export const fixtureDir = mkdtempSync(join(tmpdir(), 'slot-variants-'));

export const writeFixture = (name: string, content: string): string => {
	const path = join(fixtureDir, name);

	mkdirSync(join(path, '..'), { recursive: true });
	writeFileSync(path, content);

	return path;
};

t.teardown(() => {
	rmSync(fixtureDir, { recursive: true, force: true });
});

writeFixture(
	'ui/button.tsx',
	`${IMPORT}const button = sv({
		base: 'p-2 rounded',
		variants: { size: { sm: 'text-sm', lg: 'mt-8' } },
		defaultVariants: { size: 'sm' }
	});

	export function Button({ className, size }) {
		return <button className={button({ size, class: className })} />;
	}

	export default function Chip({ className }) {
		return <span className={button({ class: className })} />;
	}

	export const NotAComponent = 5;
	`
);

writeFixture(
	'ui/card.tsx',
	`${IMPORT}const card = sv('border rounded-lg', { slots: { header: 'px-4' } });

	const Card = ({ class: cls }) => <div class={card({ class: cls }).base} />;

	export { Card };
	export { Card as Panel };
	`
);

// A barrel: one named re-export, one star re-export.
writeFixture(
	'ui/index.ts',
	`export { Button } from './button.tsx';
	export * from './card.tsx';
	`
);

// A barrel that imports first and re-exports the bindings: by name, and as
// its default export.
writeFixture(
	'ui/relay.ts',
	`import Chip, { Button } from './button.tsx';

	export { Button as RelayedButton };
	export default Chip;
	`
);

// A component whose own file never calls sv().
writeFixture(
	'ui/plain.tsx',
	'export function Plain({ className }) { return <i className={className} />; }\n'
);

// A module whose own exports shadow the components its `export *` sources
// export under the same names: one forwards its class prop to no sv() call,
// the other is a class.
writeFixture(
	'ui/shadowing.tsx',
	`export function Button({ className }) {
		return <i className={className} />;
	}

	export class Badge {}

	export * from './button.tsx';
	export * from './badge.tsx';
	`
);

// Own exports declared through binding patterns and TypeScript values shadow
// `export *` too; type-only and erased ones don't.
writeFixture(
	'ui/shadowing-declarations.ts',
	`export const { Button, ...rest } = lib;
	export const [, Badge = 1, ...others] = list;
	export enum Card { A }
	export namespace Tag { export const x = 1; }
	export declare function Chip(): void;
	export type Pill = string;
	export const enum Ghost { A }
	export namespace Phantom {
		type T = 1;
		export interface I {}
		export { T };
		namespace Inner {}
		declare const y: number;
	}
	export type { Shade } from './padded.tsx';
	export { type Mist } from './padded.tsx';

	export * from './button.tsx';
	export * from './badge.tsx';
	export * from './padded.tsx';
	`
);

// Components the declarations above may shadow.
writeFixture(
	'ui/padded.tsx',
	`${IMPORT}const padded = sv({ base: 'p-2', variants: {} });

	${['Card', 'Tag', 'Chip', 'Pill', 'Ghost', 'Phantom', 'Shade', 'Mist']
		.map(
			(name) =>
				`export function ${name}({ className }) {
		return <i className={padded({ class: className })} />;
	}`
		)
		.join('\n\n\t')}
	`
);

// A barrel that only star-exports a module with a default export, which
// `export *` doesn't carry over.
writeFixture('ui/star-only.ts', "export * from './button.tsx';\n");

// Every default-export shape, plus a class export, which names no component,
// and an export name that isn't an identifier.
writeFixture(
	'ui/anon.tsx',
	`${IMPORT}const anon = sv({ base: 'm-1', variants: {} });

	export class Ignored {}

	export default function ({ className }) {
		return <i className={anon({ class: className })} />;
	}
	`
);

writeFixture(
	'ui/arrow.tsx',
	`${IMPORT}const arrow = sv({ base: 'm-2', variants: {} });

	export default ({ className }) => <i className={arrow({ class: className })} />;
	`
);

writeFixture(
	'ui/named-default.tsx',
	`${IMPORT}const named = sv({ base: 'm-3', variants: {} });

	function Named({ className }) {
		return <i className={named({ class: className })} />;
	}

	export default Named;
	export { Named as "odd name" };
	`
);

// An anonymous default export that forwards nothing, and one that is neither
// a function nor a call.
writeFixture('ui/bare.tsx', 'export default ({ id }) => <i id={id} />;\n');

writeFixture('ui/object.tsx', "export default { name: 'x' };\n");

// A default-exported call that wraps neither a function nor a name.
writeFixture('ui/factory.tsx', "export default createThing({ name: 'x' });\n");

// An exported name bound more than once, which resolves to no single binding.
writeFixture(
	'ui/redeclared.ts',
	'var Twice = () => null;\nvar Twice = () => null;\nexport { Twice };\n'
);

// Two modules re-exporting each other — the walk must stop rather than loop.
writeFixture('ui/loop-a.ts', "export { Looped } from './loop-b.ts';\n");

writeFixture('ui/loop-b.ts', "export { Looped } from './loop-a.ts';\n");

// A file the parser can't read at all.
writeFixture('ui/broken.tsx', 'export function Broken( { unclosed\n');

// Components wrapped in `forwardRef()` / `memo()`, exported both ways.
writeFixture(
	'ui/wrapped.tsx',
	`${IMPORT}const wrapped = sv({ base: 'm-5', variants: {} });

	export const Memoized = memo(function Memoized({ className }) {
		return <i className={wrapped({ class: className })} />;
	});

	export default forwardRef(({ className }, ref) => <i ref={ref} className={wrapped({ class: className })} />);
	`
);

// Components wrapped by name: a function declared here, and one imported.
writeFixture(
	'ui/wrapped-by-name.tsx',
	`${IMPORT}import { Button } from './button.tsx';
	const named = sv({ base: 'm-7', variants: {} });

	function Impl({ className }) {
		return <i className={named({ class: className })} />;
	}

	export const Named = memo(Impl);
	export const WrappedButton = memo(Button);
	export default memo(Impl);
	`
);

// A barrel with more `export *` lines than the re-export hop limit, ahead of
// the one that leads to the component.
for (let index = 0; index < 11; index += 1) {
	writeFixture(
		`ui/many/empty-${index}.ts`,
		`export const value${index} = ${index};\n`
	);
}

writeFixture(
	'ui/many/index.ts',
	`${Array.from({ length: 11 }, (_, index) => `export * from './empty-${index}.ts';`).join('\n')}\nexport * from '../button.tsx';\n`
);

// Single-file components: the module itself is the component, whose props
// come from `$props()` (Svelte) or `defineProps()` / `useAttrs()` (Vue).
writeFixture(
	'ui/Button.svelte',
	`<script>
	${IMPORT}const button = sv({ base: 'p-2 rounded', variants: {} });
	let { class: className = '', ...rest } = $props();
	</script>
	<button class={button({ class: className })} {...rest}>x</button>`
);

// The template above the script, a whole-props object, and a `cn()` sibling.
writeFixture(
	'ui/Chip.svelte',
	`<span class={cn(chip(), props.class)}>x</span>
	<script>
	${IMPORT_SV_CN}const chip = sv({ base: 'px-1', variants: {} });
	const props = $props();
	</script>`
);

// Variants read from the component's own props.
writeFixture(
	'ui/Sized.svelte',
	`<script>
	${IMPORT}const sized = sv({ base: 'p-2', variants: { size: { sm: 'text-sm', md: 'text-base' }, flat: { true: 'shadow-none', false: 'shadow' } }, defaultVariants: { size: 'md', flat: false } });
	let { class: className, size, flat } = $props();
	</script>
	<b class={sized({ size, flat, class: className })}>x</b>`
);

writeFixture(
	'ui/Sized.vue',
	`<script setup>
	${IMPORT}const sized = sv({ base: 'p-2', variants: { iconSize: { sm: 'text-sm', md: 'text-base' } }, defaultVariants: { iconSize: 'md' } });
	const props = withDefaults(defineProps({ class: String, iconSize: String }));
	</script>
	<template><b :class="sized({ iconSize: props.iconSize, class: props.class })">x</b></template>`
);

// A variant a bare `v-model` sets: Vue 3 binds it to `modelValue`.
writeFixture(
	'ui/Toggle.vue',
	`<script setup>
	${IMPORT}const toggle = sv({ base: 'p-2', variants: { modelValue: { on: 'text-sm', off: 'text-base' } }, defaultVariants: { modelValue: 'off' } });
	const props = defineProps({ class: String, modelValue: String });
	</script>
	<template><b :class="toggle({ modelValue: props.modelValue, class: props.class })">x</b></template>`
);

// Vue templates reading a `defineProps()` prop by its bare name, with and
// without a `withDefaults()` default; and names that are no prop: a `v-for`
// binding, a script binding, and a global read in the script.
const BARE_CONFIG = `${IMPORT}const sized = sv({ base: 'p-2', variants: { size: { sm: 'text-sm', lg: 'mt-8' } }, defaultVariants: { size: 'sm' } });`;

writeFixture(
	'ui/Bare.vue',
	`<script setup>
	${BARE_CONFIG}
	const props = defineProps({ class: String, size: String });
	</script>
	<template><b :class="sized({ size, class: props.class })">x</b></template>`
);

writeFixture(
	'ui/BareDefault.vue',
	`<script setup>
	${BARE_CONFIG}
	const props = withDefaults(defineProps({ class: String, size: String }), { size: 'lg' });
	</script>
	<template><b :class="sized({ size, class: props.class })">x</b></template>`
);

writeFixture(
	'ui/Looped.vue',
	`<script setup>
	${BARE_CONFIG}
	const props = defineProps({ class: String, size: String });
	</script>
	<template><b v-for="size in sizes" :class="sized({ size, class: props.class })">x</b></template>`
);

writeFixture(
	'ui/Picked.vue',
	`<script setup>
	${BARE_CONFIG}
	const props = defineProps({ class: String, size: String });
	let picked = pick();
	</script>
	<template><b :class="sized({ size: picked, class: props.class })">x</b></template>`
);

writeFixture(
	'ui/ScriptGlobal.vue',
	`<script setup>
	${BARE_CONFIG}
	const props = defineProps({ class: String, size: String });
	const classes = () => sized({ size: globalSize, class: props.class });
	</script>
	<template><b :class="classes()">x</b></template>`
);

// Vue defaults: `withDefaults()`, and a runtime declaration's `default`.
writeFixture(
	'ui/Defaulted.vue',
	`<script setup>
	${IMPORT}const sized = sv({ base: 'p-2', variants: { size: { sm: 'text-sm', md: 'text-base' } }, defaultVariants: { size: 'md' } });
	const props = withDefaults(defineProps(), { size: 'sm' });
	</script>
	<template><b :class="sized({ size: props.size, class: props.class })">x</b></template>`
);

writeFixture(
	'ui/RuntimeDefault.vue',
	`<script setup>
	${IMPORT}const sized = sv({ base: 'p-2', variants: { size: { sm: 'text-sm', md: 'text-base' } }, defaultVariants: { size: 'md' } });
	const { size, class: cls } = defineProps({ class: String, size: { type: String, default: 'sm' } });
	</script>
	<template><b :class="sized({ size, class: cls })">x</b></template>`
);

// Vue casts a `Boolean` prop left out to `false`, however its type is written.
const FLAT_CONFIG = `${IMPORT}const flat = sv({ base: 'p-2', variants: { flat: { true: 'shadow-none', false: 'shadow' } } });`;

for (const [name, declaration] of [
	['Flat', 'Boolean'],
	['FlatTyped', '{ type: Boolean }'],
	['FlatListed', '[String, , Boolean]'],
	['FlatString', '{ type: String }'],
	['FlatStrings', '{ type: [String] }'],
	['FlatUntyped', '{ required: false }']
]) {
	writeFixture(
		`ui/${name}.vue`,
		`<script setup>
	${FLAT_CONFIG}
	const props = defineProps({ class: String, flat: ${declaration} });
	</script>
	<template><b :class="flat({ flat: props.flat, class: props.class })">x</b></template>`
	);
}

// The Options API spelling of props: a `props` option, read in the template
// by bare name or off `$props`. Only a name it declares is a prop, and only
// when every one can be read: any other name the template reads may come from
// `data()`, `computed` or what `setup()` returns.
for (const [name, config, options, read] of [
	[
		'Default',
		BARE_CONFIG,
		"{ props: { size: { type: String, default: 'lg' } } }",
		'sized({ size })'
	],
	[
		'Dollar',
		BARE_CONFIG,
		"defineComponent({ props: { size: { default: 'lg' } } })",
		'sized({ size: $props.size })'
	],
	['Listed', BARE_CONFIG, "{ props: ['size'] }", 'sized({ size })'],
	[
		'Flat',
		FLAT_CONFIG,
		'{ props: { flat: Boolean } }',
		'flat({ flat: $props.flat })'
	],
	[
		'Data',
		BARE_CONFIG,
		"{ props: ['label'], data: () => ({ size: 'lg' }) }",
		'sized({ size })'
	],
	[
		'Spread',
		BARE_CONFIG,
		"{ props: { ...shared, size: { default: 'lg' } } }",
		'sized({ size })'
	],
	['Unlisted', BARE_CONFIG, "{ props: ['size', name] }", 'sized({ size })']
]) {
	writeFixture(
		`ui/options/${name}.vue`,
		`<script>
	${config}
	export default ${options};
	</script>
	<template><b :class="${read}">x</b></template>`
	);
}

writeFixture(
	'ui/Plain.svelte',
	'<script>let { id } = $props();</script>\n<i {id}></i>'
);

// TypeScript syntax, which the default parser can't read.
writeFixture(
	'ui/typed.ts',
	`${IMPORT}const typed = sv({ base: 'p-2', variants: {} });

	export const Typed = ({ className }: { className: string }) =>
		typed({ class: className });
	`
);

// Barrels of single-file components: plain script modules, which the Svelte
// parser can't read.
writeFixture(
	'ui/svelte-barrel.js',
	"export { default as Button } from './Button.svelte';\n"
);

// Scripts the Svelte parser reads as the text of a component: a barrel with
// no braces, and a factory.
writeFixture('ui/svelte-star.js', "export * from './svelte-barrel.js';\n");

writeFixture(
	'ui/svelte-factory.js',
	"import { createSV } from 'slot-variants';\nexport const plainSV = createSV();\n"
);

// Markup under a script's name, which reads as nothing either way.
writeFixture('ui/markup.js', '<b>text</b>\n');

// A module with no extension.
writeFixture(
	'ui/bare',
	`${IMPORT}const bare = sv({ base: 'p-2', variants: {} });

	export function Bare({ className }) {
		return bare({ class: className });
	}
	`
);

writeFixture(
	'ui/svelte-ts-barrel.ts',
	"export type Size = 'sm' | 'lg';\nexport { default as Chip } from './Chip.svelte';\n"
);

writeFixture(
	'ui/Button.vue',
	`<script setup>
	${IMPORT}const button = sv({ base: 'p-2 rounded', variants: { size: { sm: 'text-sm' } } });
	const props = defineProps({ class: String, size: String });
	</script>
	<template><button :class="button({ size: props.size, class: props.class })">x</button></template>`
);

writeFixture(
	'ui/Chip.vue',
	`<script setup>
	${IMPORT_SV_CN}const chip = sv({ base: 'px-1', variants: {} });
	const { class: cls } = withDefaults(defineProps(), {});
	</script>
	<template><span :class="cn(chip(), cls)">x</span></template>`
);

writeFixture(
	'ui/Tag.vue',
	`<script setup>
	${IMPORT}const tag = sv({ base: 'm-1', variants: {} });
	const attrs = useAttrs();
	</script>
	<template><span :class="[tag(), attrs.class]">x</span></template>`
);

// Attributes spread into a call, which leave out the props the component
// declares: the element's `size` never reaches it.
writeFixture(
	'ui/AttrsSized.vue',
	`<script setup>
	${IMPORT}const sized = sv({ base: 'flex', variants: { size: { sm: 'p-2', lg: 'm-2' } }, defaultVariants: { size: 'lg' } });
	defineProps({ size: String });
	</script>
	<template><span :class="sized($attrs)">x</span></template>`
);

writeFixture(
	'ui/UseAttrsSized.vue',
	`<script setup>
	${IMPORT}const sized = sv({ base: 'flex', variants: { size: { sm: 'p-2', lg: 'm-2' } }, defaultVariants: { size: 'lg' } });
	const attrs = useAttrs();
	defineProps(['size']);
	</script>
	<template><span :class="sized({ ...attrs })">x</span></template>`
);

// `$attrs` read in a template, and names that only look like it: a script
// binding, and one the template binds itself.
writeFixture(
	'ui/Attrs.vue',
	`<script setup>
	${IMPORT}const tag = sv({ base: 'm-1', variants: {} });
	</script>
	<template><span :class="[tag(), $attrs.class]">x</span></template>`
);

writeFixture(
	'ui/AttrsShadowed.vue',
	`<script setup>
	${IMPORT}const tag = sv({ base: 'm-1', variants: {} });
	const $attrs = { class: 'p-1' };
	defineOptions({ inheritAttrs: false });
	</script>
	<template><span :class="[tag(), $attrs.class]">x</span></template>`
);

writeFixture(
	'ui/AttrsLooped.vue',
	`<script setup>
	${IMPORT}const tag = sv({ base: 'm-1', variants: {} });
	</script>
	<template><span v-for="$attrs in items" :class="[tag(), $attrs.class]">x</span></template>`
);

// A Svelte component passing a class list that forwards its class through an
// object it spreads into an element's attributes.
writeFixture(
	'ui/SpreadClass.svelte',
	`<script>
	${IMPORT_SV_CN}const tag = sv({ base: 'm-1', variants: {} });
	let { class: c } = $props();
	const classes = cn(tag(), c);
	</script>
	<i {...{ class: classes }}></i>`
);

// Components whose undeclared attributes fall through to their root element,
// or don't.
const writeRoot = (name: string, template: string, script = '') => {
	writeFixture(
		`ui/root/${name}.vue`,
		`<script setup>
		${IMPORT}const tag = sv({ base: 'm-1', variants: {} });
		${script}
		</script>
		<template>${template}</template>`
	);
};

writeRoot('Single', '\n<b :class="tag()">x</b>\n');
writeRoot(
	'Chain',
	'<b v-if="a" :class="tag()">x</b><i v-else-if="b" class="p-2">y</i><i v-else class="w-2">z</i>'
);
writeRoot(
	'Inherited',
	'<b :class="tag()">x</b>',
	'defineOptions({ inheritAttrs: true });'
);
writeRoot(
	'Off',
	'<b :class="tag()">x</b>',
	'defineOptions({ inheritAttrs: false });'
);
writeRoot(
	'Unread',
	'<b :class="tag()">x</b>',
	'defineOptions({ inheritAttrs: flag });'
);
writeRoot('Declared', '<b :class="tag()">x</b>', "defineProps(['class']);");
writeRoot('Fragment', '<b :class="tag()">x</b><i>y</i>');
writeRoot('Unchained', '<b v-if="a" :class="tag()">x</b><i v-if="b">y</i>');
writeRoot('Unopened', '<b v-else :class="tag()">x</b><i v-else>y</i>');
writeRoot('Text', 'text <b :class="tag()">x</b>');
writeRoot('Looped', '<b v-for="i in items" :class="tag()">x</b>');
writeRoot('Wrapped', '<template v-if="a"><b :class="tag()">x</b></template>');
writeRoot('Empty', '');

// The Options API spelling: options as the default export.
writeFixture(
	'ui/root/Options.vue',
	`<script>
	${IMPORT}const tag = sv({ base: 'm-1', variants: {} });
	export default { inheritAttrs: false, setup: () => ({ tag }) };
	</script>
	<template><b :class="tag()">x</b></template>`
);

writeFixture(
	'ui/root/OptionsProps.vue',
	`<script>
	${IMPORT}const tag = sv({ base: 'm-1', variants: {} });
	export default defineComponent({ props: { class: String } });
	</script>
	<template><b :class="tag()">x</b></template>`
);

writeFixture(
	'ui/vue-barrel.js',
	"export { default as Button } from './Button.vue';\n"
);

writeFixture(
	'ui/Plain.vue',
	'<script setup>defineProps({ id: String });</script>\n<template><i /></template>'
);

// Imported with a `.js` specifier that only exists as `.tsx`.
writeFixture(
	'ui/badge.tsx',
	`${IMPORT}const badge = sv({ base: 'px-1 text-xs', variants: {} });

	export function Badge({ className }) {
		return <b className={badge({ class: className })} />;
	}
	`
);

// A `.js` specifier whose source file sits beside stale build output.
writeFixture(
	'ui/stale.tsx',
	`${IMPORT}const stale = sv({ base: 'p-2', variants: {} });

	export function Stale({ className }) {
		return <i className={stale({ class: className })} />;
	}
	`
);

writeFixture(
	'ui/stale.js',
	'export function Stale({ className }) { return <i className={className} />; }\n'
);

// Components exported through type assertions, and a barrel that re-exports
// only types.
writeFixture(
	'ui/asserted.tsx',
	`${IMPORT}const asserted = sv({ base: 'm-5', variants: {} });

	function Impl({ className }: { className?: string }) {
		return <i className={asserted({ class: className })} />;
	}

	export const Cast = memo(Impl) as typeof Impl;
	export default Impl as typeof Impl;
	`
);

writeFixture('ui/type-star.ts', "export type * from './button.tsx';\n");

// A re-export chain longer than the loader will follow.
const HOP_COUNT = 12;

for (let index = 0; index < HOP_COUNT; index++) {
	writeFixture(
		`hops/hop${index}.ts`,
		`export { Hopped } from './hop${index + 1}.ts';\n`
	);
}

writeFixture(
	`hops/hop${HOP_COUNT}.tsx`,
	`${IMPORT}const hopped = sv({ base: 'p-2', variants: {} });

	export function Hopped({ className }) {
		return <i className={hopped({ class: className })} />;
	}
	`
);

// Enough modules to push the loader's bounded cache past its limit, so the
// oldest entry is evicted rather than the map growing without end.
const CACHED_MODULE_COUNT = 210;

export const cacheImports: string[] = [];

export const cacheUsages: string[] = [];

for (let index = 0; index < CACHED_MODULE_COUNT; index++) {
	writeFixture(
		`many/mod${index}.tsx`,
		`${IMPORT}const mod = sv({ base: 'p-2', variants: {} });

		export function Mod${index}({ className }) {
			return <i className={mod({ class: className })} />;
		}
		`
	);
	cacheImports.push(`import { Mod${index} } from './many/mod${index}.tsx';`);
	cacheUsages.push(`<Mod${index} className="gap-1" />;`);
}
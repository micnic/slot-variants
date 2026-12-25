import { IMPORT_SV_CN } from './helpers.ts';

export type Framework = 'react' | 'solid' | 'svelte' | 'vue';

// One pattern as each framework writes it, null where one has no such form.
type Sources = Record<Framework, string | null>;

type ComponentRow = {
	name: string;
	attributes: string;
	conflicts: string[];
	sources: Sources;
};

// A form only one framework has.
type FrameworkRow = {
	name: string;
	framework: Framework;
	source: string;
	element: string;
	conflicts: string[];
};

type ElementRow = { name: string; conflicts: string[]; sources: Sources };

const STYLES = `${IMPORT_SV_CN}
const box = sv('flex p-4', {
	variants: {
		size: { sm: 'm-2', lg: 'gap-2' },
		on: { true: 'z-1', false: 'z-2' }
	}
});
const card = sv({ slots: { base: 'flex', item: 'p-4' } });
`;

const vue = (setup: string, template: string) =>
	`<script lang="ts">${STYLES}</script>
<script setup lang="ts">${setup}</script>
<template>${template}</template>`;

const svelte = (script: string, markup: string) =>
	`<script module lang="ts">${STYLES}</script>
<script lang="ts">${script}</script>
${markup}`;

const jsx = (code: string) => `${STYLES}${code}`;

const BASE = ['p-8 vs p-4'];
const SMALL = ['m-8 vs m-2'];

// The component every element of `ELEMENT_ROWS` renders.
export const FORWARDING: Record<Framework, string> = {
	react: jsx(
		'export const B = ({ className }) => <i className={box({ className })} />;'
	),
	solid: jsx(
		'export const B = (props) => <i class={box({ class: props.class })} />;'
	),
	svelte: svelte(
		'let { class: k } = $props();',
		'<i class={box({ class: k })}></i>'
	),
	vue: vue(
		"const props = defineProps(['class']);",
		'<i :class="box({ class: props.class })" />'
	)
};

// Components that forward their class, each rendered with `attributes`.
export const COMPONENT_ROWS: ComponentRow[] = [
	{
		name: 'class passed to the call',
		attributes: 'class="p-8"',
		conflicts: BASE,
		sources: FORWARDING
	},
	{
		name: 'class beside the result',
		attributes: 'class="p-8"',
		conflicts: BASE,
		sources: {
			react: jsx(
				'export const B = ({ className }) => <i className={cn(box(), className)} />;'
			),
			solid: jsx(
				'export const B = (props) => <i class={cn(box(), props.class)} />;'
			),
			svelte: svelte(
				'let { class: k } = $props();',
				'<i class={cn(box(), k)}></i>'
			),
			vue: vue(
				"const props = defineProps(['class']);",
				'<i :class="cn(box(), props.class)" />'
			)
		}
	},
	{
		name: 'class in a native class list',
		attributes: 'class="p-8"',
		conflicts: BASE,
		sources: {
			react: null,
			solid: jsx(
				'export const B = (props) => <i class={[box(), props.class]} />;'
			),
			svelte: svelte(
				'let { class: k } = $props();',
				'<i class={[box(), k]}></i>'
			),
			vue: vue(
				"const props = defineProps(['class']);",
				'<i :class="[box(), props.class]" />'
			)
		}
	},
	{
		name: 'class of no result',
		attributes: 'class="p-8"',
		conflicts: [],
		sources: {
			react: jsx(
				'export const B = ({ className }) => <i className={className} />;'
			),
			solid: jsx(
				'export const B = (props) => <i class={props.class} />;'
			),
			svelte: svelte('let { class: k } = $props();', '<i class={k}></i>'),
			vue: vue(
				"const props = defineProps(['class']);",
				'<i :class="props.class" />'
			)
		}
	},
	{
		name: 'whole props passed to the call',
		attributes: 'class="p-8"',
		conflicts: BASE,
		sources: {
			react: jsx(
				'export const B = (props) => <i className={box(props)} />;'
			),
			solid: jsx('export const B = (props) => <i class={box(props)} />;'),
			svelte: svelte(
				'const props = $props();',
				'<i class={box(props)}></i>'
			),
			vue: vue(
				"const props = defineProps(['class', 'size']);",
				'<i :class="box(props)" />'
			)
		}
	},
	{
		name: 'rest of the props spread into the call',
		attributes: 'class="p-8"',
		conflicts: BASE,
		sources: {
			react: jsx(
				'export const B = ({ id, ...rest }) => <i className={box({ ...rest })} />;'
			),
			solid: jsx(
				`import { omit } from 'solid-js';
				export const B = (props) => {
					const rest = omit(props, 'id');
					return <i class={box({ ...rest })} />;
				};`
			),
			svelte: svelte(
				'let { id, ...rest } = $props();',
				'<i class={box({ ...rest })}></i>'
			),
			vue: vue(
				"const { id, ...rest } = defineProps(['class', 'id']);",
				'<i :class="box({ ...rest })" />'
			)
		}
	},
	...[
		{
			name: 'prop default selects a variant',
			attributes: 'class="m-8"',
			conflicts: SMALL
		},
		{
			name: 'element value rules a variant out',
			attributes: 'size="lg" class="m-8"',
			conflicts: []
		}
	].map((row) => ({
		...row,
		sources: {
			react: jsx(
				"export const B = ({ size = 'sm', className }) => <i className={box({ size, on: true, className })} />;"
			),
			solid: jsx(
				`import { merge } from 'solid-js';
				export const B = (props) => {
					const all = merge({ size: 'sm' }, props);
					return <i class={box({ size: all.size, on: true, class: all.class })} />;
				};`
			),
			svelte: svelte(
				"let { size = 'sm', class: k } = $props();",
				'<i class={box({ size, on: true, class: k })}></i>'
			),
			vue: vue(
				"const { size = 'sm', class: k } = defineProps(['size', 'class']);",
				'<i :class="box({ size, on: true, class: k })" />'
			)
		}
	})),
	...[
		{
			name: 'props object destructured later, prop left out',
			attributes: 'class="m-8"',
			conflicts: SMALL
		},
		{
			name: 'props object destructured later, prop passed',
			attributes: 'size="lg" class="m-8"',
			conflicts: []
		}
	].map((row) => ({
		...row,
		sources: {
			react: jsx(
				`export const B = (props) => {
					const { size = 'sm', className } = props;
					return <i className={box({ size, on: true, className })} />;
				};`
			),
			solid: jsx(
				`import { mergeProps, splitProps } from 'solid-js';
				export const B = (props) => {
					const all = mergeProps({ size: 'sm' }, props);
					const [own, rest] = splitProps(all, ['class']);
					return <i class={box({ size: rest.size, on: true, class: own.class })} />;
				};`
			),
			svelte: svelte(
				`const props = $props();
				const { size = 'sm', class: k } = $derived(props);`,
				'<i class={box({ size, on: true, class: k })}></i>'
			),
			vue: vue(
				`import { toRefs } from 'vue';
				const props = withDefaults(
					defineProps<{ size?: string; class?: string }>(),
					{ size: 'sm' }
				);
				const { size, class: k } = toRefs(props);`,
				'<i :class="box({ size, on: true, class: k })" />'
			)
		}
	})),
	{
		name: 'memoized slots',
		attributes: 'class="p-8"',
		conflicts: ['p-8 vs p-4 (item)'],
		sources: {
			react: jsx(
				`import { useMemo } from 'react';
				export const B = ({ className }) => {
					const { item } = useMemo(() => card(), []);
					return <i className={cn(item, className)} />;
				};`
			),
			solid: jsx(
				`import { createMemo } from 'solid-js';
				export const B = (props) => {
					const classes = createMemo(() => card());
					return <i class={cn(classes().item, props.class)} />;
				};`
			),
			svelte: svelte(
				`let { class: k } = $props();
				const { item } = $derived(card());`,
				'<i class={cn(item, k)}></i>'
			),
			vue: vue(
				`import { computed } from 'vue';
				const props = defineProps(['class']);
				const classes = computed(() => card());`,
				'<i :class="cn(classes.item, props.class)" />'
			)
		}
	},
	{
		name: 'memoized result taking the class',
		attributes: 'class="p-8"',
		conflicts: BASE,
		sources: {
			react: jsx(
				`import { useMemo } from 'react';
				export const B = ({ className }) => {
					const classes = useMemo(() => box({ className }), [className]);
					return <i className={classes} />;
				};`
			),
			solid: jsx(
				`import { createMemo } from 'solid-js';
				export const B = (props) => {
					const classes = createMemo(() => box({ class: props.class }));
					return <i class={classes()} />;
				};`
			),
			svelte: svelte(
				`let { class: k } = $props();
				const classes = $derived(box({ class: k }));`,
				'<i class={classes}></i>'
			),
			vue: vue(
				`import { computed, toRefs } from 'vue';
				const props = defineProps(['class']);
				const { class: k } = toRefs(props);
				const classes = computed(() => box({ class: k.value }));`,
				'<i :class="classes" />'
			)
		}
	},
	{
		name: 'result held in the markup',
		attributes: 'class="p-8"',
		conflicts: ['p-8 vs p-4 (item)'],
		sources: {
			react: jsx(
				`export const B = ({ className }) => [1].map(() => {
					const classes = card();
					return <i className={cn(classes.item, className)} />;
				});`
			),
			solid: jsx(
				`import { For } from 'solid-js';
				export const B = (props) => (
					<For each={[1]}>
						{() => {
							const classes = card();
							return <i class={cn(classes.item, props.class)} />;
						}}
					</For>
				);`
			),
			svelte: svelte(
				'let { class: k } = $props();',
				`{#each [1] as _}
					{@const classes = card()}
					<i class={cn(classes.item, k)}></i>
				{/each}`
			),
			// A Vue template declares no constants
			vue: null
		}
	}
];

// Elements rendering the `FORWARDING` component, `B`, also reached as `N.B`.
export const ELEMENT_ROWS: ElementRow[] = [
	{
		name: 'no class',
		conflicts: [],
		sources: {
			react: '<B />',
			solid: '<B />',
			svelte: '<B />',
			vue: '<B />'
		}
	},
	{
		name: 'conditional class',
		conflicts: BASE,
		sources: {
			react: "<B className={on ? 'p-8' : ''} />",
			solid: "<B class={on ? 'p-8' : ''} />",
			svelte: "<B class={on ? 'p-8' : ''} />",
			vue: `<B :class="on ? 'p-8' : ''" />`
		}
	},
	{
		name: 'spread class',
		conflicts: BASE,
		sources: {
			react: "<B {...{ className: 'p-8' }} />",
			solid: "<B {...{ class: 'p-8' }} />",
			svelte: "<B {...{ class: 'p-8' }} />",
			vue: `<B v-bind="{ class: 'p-8' }" />`
		}
	},
	{
		name: 'class object',
		conflicts: BASE,
		sources: {
			react: null,
			solid: "<B class={{ 'p-8': on }} />",
			svelte: "<B class={{ 'p-8': on }} />",
			vue: `<B :class="{ 'p-8': on }" />`
		}
	},
	{
		name: 'namespace member',
		conflicts: BASE,
		sources: {
			react: '<N.B className="p-8" />',
			solid: '<N.B class="p-8" />',
			svelte: '<N.B class="p-8" />',
			vue: '<N.B class="p-8" />'
		}
	},
	{
		name: 'dynamic component',
		conflicts: BASE,
		sources: {
			react: '<Alias className="p-8" />',
			solid: '<Dynamic component={B} class="p-8" />',
			svelte: '<svelte:component this={B} class="p-8" />',
			vue: '<component :is="B" class="p-8" />'
		}
	},
	{
		name: 'dynamic namespace member',
		conflicts: BASE,
		sources: {
			// React renders a member by its tag alone
			react: null,
			solid: '<Dynamic component={N.B} class="p-8" />',
			svelte: '<svelte:component this={N.B} class="p-8" />',
			vue: '<component :is="N.B" class="p-8" />'
		}
	},
	{
		name: 'dynamic component picked by a condition',
		conflicts: [],
		sources: {
			react: '<Picked className="p-8" />',
			solid: '<Dynamic component={on ? B : \'i\'} class="p-8" />',
			svelte: '<svelte:component this={on ? B : null} class="p-8" />',
			vue: `<component :is="on ? B : 'i'" class="p-8" />`
		}
	}
];
const vueRow = (name: string, setup: string, template: string) => ({
	name,
	framework: 'vue' as const,
	source: vue(setup, template)
});

const elementRow = (
	framework: Framework,
	name: string,
	element: string,
	conflicts: string[]
) => ({ name, framework, source: FORWARDING[framework], element, conflicts });

const svelteRow = (name: string, markup: string, conflicts: string[]) => ({
	name,
	framework: 'svelte' as const,
	source: svelte('const props = $props();', markup),
	element: '<B class="p-8" />',
	conflicts
});

export const FRAMEWORK_ROWS: FrameworkRow[] = [
	{
		...vueRow(
			'toRef() read in the template',
			`const props = defineProps(['class', 'size']);
			const k = toRef(props, 'class');
			const size = toRef(props, 'size', 'sm');`,
			'<i :class="box({ size, class: k })" />'
		),
		element: '<B class="m-8" />',
		conflicts: SMALL
	},
	{
		...vueRow(
			'toRef() read through .value',
			`import { computed } from 'vue';
			const props = defineProps(['class']);
			const k = toRef(props, 'class');
			const classes = computed(() => box({ class: k.value }));`,
			'<i :class="classes" />'
		),
		element: '<B class="p-8" />',
		conflicts: BASE
	},
	{
		...vueRow(
			'toRefs() object read through .value',
			`import { computed } from 'vue';
			const props = defineProps(['class']);
			const all = toRefs(props);
			const classes = computed(() => box({ class: all.class.value }));`,
			'<i :class="classes" />'
		),
		element: '<B class="p-8" />',
		conflicts: BASE
	},
	{
		...vueRow(
			'refs of anything but a prop',
			`const props = defineProps(['class']);
			const { class: own, ...rest } = props;
			const a = toRef(other, 'class');
			const b = toRef(props);
			const c = toRef(props, name);
			const d = toRef(rest, 'class');
			const e = toRef();`,
			'<i :class="cn(box(), a, b, c, d, e, props.class.value, own.value)" />'
		),
		element: '<B class="p-8" />',
		conflicts: []
	},
	{
		// `option.value` is a field of the prop, which may select any size
		...vueRow(
			'field named value of a prop',
			"const { option, class: k } = defineProps(['option', 'class']);",
			'<i :class="box({ size: option.value, class: k })" />'
		),
		element: '<B option="sm" class="gap-8" />',
		conflicts: ['gap-8 vs gap-2']
	},
	{
		...vueRow(
			'prop named value',
			"const props = defineProps(['value', 'class']);",
			'<i :class="box({ size: props.value, class: props.class })" />'
		),
		element: '<B value="lg" class="m-8" />',
		conflicts: []
	},
	elementRow(
		'vue',
		'dynamic component the template binds',
		'<div v-for="B in list"><component :is="B" class="p-8" /></div>',
		[]
	),
	elementRow(
		'vue',
		'component registered under a name',
		'<component id="x" is="B" class="p-8" />',
		[]
	),
	elementRow(
		'solid',
		'Dynamic of Solid 1',
		'<Dynamic1 component={B} class="p-8" />',
		BASE
	),
	elementRow(
		'solid',
		'Dynamic of another module',
		'<OwnDynamic component={B} class="p-8" />',
		[]
	),
	elementRow(
		'solid',
		'component prop of another component',
		'<B component={OwnDynamic} class="p-8" />',
		BASE
	),
	elementRow(
		'solid',
		'Dynamic of a computed or deeper member',
		`<>
			<Dynamic component={N['B']} class="p-8" />
			<Dynamic component={N.B.C} class="p-8" />
		</>`,
		[]
	),
	elementRow('svelte', 'deeper member', '<N.B.C class="p-8" />', []),
	elementRow(
		'svelte',
		'dynamic host element',
		'<svelte:element this={B} class="p-8" />',
		[]
	),
	elementRow(
		'svelte',
		'component held in the markup',
		'{#if on}{@const Tag = B}<Tag class="p-8" />{/if}',
		BASE
	),
	svelteRow(
		'names destructured in the markup',
		`{#if props.on}
			{@const { item } = card()}
			{@const { class: k } = props}
			<i class={cn(item, k)}></i>
		{/if}`,
		['p-8 vs p-4 (item)']
	),
	svelteRow(
		'markup constants that read each other',
		`{#if props.on}
			{@const a = b}
			{@const b = a}
			<i class={cn(a, props.class)}></i>
		{/if}`,
		[]
	),
	{
		name: 'markup constant reading a script below it',
		framework: 'svelte',
		source: `{#if props.on}
				{@const classes = below}
				<i class={cn(classes, props.class)}></i>
			{/if}
			<script>${STYLES}const props = $props(); const below = box();</script>`,
		element: '<B class="p-8" />',
		conflicts: BASE
	}
];
import t from 'tap';
import { rules } from '../../src/eslint-plugin.ts';
import {
	IMPORT,
	repeat,
	shared,
	tester,
	tsTester,
	vueTester
} from './helpers.ts';
import {
	NO_SHARED_TOKENS_INVALID,
	NO_SHARED_TOKENS_VALID
} from './no-shared-tokens.cases.ts';

t.test('no-shared-tokens', (t) => {
	const sharedRule = rules['no-shared-tokens'];

	t.doesNotThrow(() => {
		tester.run('no-shared-tokens', sharedRule, {
			valid: NO_SHARED_TOKENS_VALID,
			invalid: NO_SHARED_TOKENS_INVALID
		});
	}, 'rule tester passes');
	t.end();
});

// A compound entry with a TS wrapper is removed whole, wrapper included.
t.test('no-shared-tokens removes a wrapped compound entry whole', (t) => {
	const variants =
		"variants: { size: { sm: 'a', lg: 'b' }, on: { true: 'o' } }";
	const lift = "{ size: { sm: 'a x', lg: 'b' }, on: { true: 'o' } }";
	const kept = "{ size: 'lg', on: true, class: 'y' }";

	t.doesNotThrow(() => {
		tsTester.run('no-shared-tokens', rules['no-shared-tokens'], {
			valid: [],
			invalid: [
				{
					code: `${IMPORT}sv({ ${variants}, compoundVariants: [{ size: 'sm', class: 'x' } as B, ${kept}] });`,
					filename: 'test.ts',
					output: `${IMPORT}sv({ variants: ${lift}, compoundVariants: [${kept}] });`,
					errors: [{ messageId: 'singleKeyCompound' }]
				},
				{
					code: `${IMPORT}sv({ ${variants}, compoundVariants: [${kept}, { size: 'sm', class: 'x' } satisfies B] });`,
					filename: 'test.ts',
					output: `${IMPORT}sv({ variants: ${lift}, compoundVariants: [${kept}] });`,
					errors: [{ messageId: 'singleKeyCompound' }]
				}
			]
		});
	}, 'rule tester passes');
	t.end();
});

// A component named in an `extend` through a type-only wrapper is extended
// too, whatever else reads it, a JSX tag included.
t.test('no-shared-tokens reads an extend through type-only wrappers', (t) => {
	const parent = (base: string, sm: string, lg: string) =>
		`sv({ ${base}variants: { size: { sm: '${sm}', lg: '${lg}' } }, requiredVariants: ['size'] })`;
	const rest =
		'\nconst el = <P />;\nsv({ extend: [P as Parent], variants: {} });';

	t.doesNotThrow(() => {
		tsTester.run('no-shared-tokens', rules['no-shared-tokens'], {
			valid: [],
			invalid: [
				{
					code: `${IMPORT}const P = ${parent('', 'x a', 'x b')};${rest}`,
					filename: 'test.tsx',
					output: null,
					errors: repeat(
						{
							messageId: 'shared',
							suggestions: [
								{
									messageId: 'liftSharedExtended',
									output: `${IMPORT}const P = ${parent("base: 'x', ", 'a', 'b')};${rest}`
								}
							]
						},
						2
					)
				}
			]
		});
	}, 'rule tester passes');
	t.end();
});

// A compound list or value wrapped in `as const` or `satisfies` is read and
// rewritten through the wrapper, as is the `base` or slot the tokens join.
t.test('no-shared-tokens fixes through type-only wrappers', (t) => {
	t.doesNotThrow(() => {
		tsTester.run('no-shared-tokens', rules['no-shared-tokens'], {
			valid: [],
			invalid: [
				{
					code:
						IMPORT +
						"sv({ variants: { size: { sm: 'p-1', lg: 'p-2' } }, compoundVariants: [{ size: 'sm', class: 'gap-2' }] as const });",
					filename: 'test.ts',
					output:
						IMPORT +
						"sv({ variants: { size: { sm: 'p-1 gap-2', lg: 'p-2' } } });",
					errors: [{ messageId: 'singleKeyCompound' }]
				},
				{
					code:
						IMPORT +
						"sv({ base: 'flex' as const, variants: { size: { sm: 'a x' as const, lg: { base: 'b x' } satisfies T } }, requiredVariants: true });",
					filename: 'test.ts',
					output:
						IMPORT +
						"sv({ base: 'flex x' as const, variants: { size: { sm: 'a' as const, lg: { base: 'b' } satisfies T } }, requiredVariants: true });",
					errors: [{ messageId: 'shared' }, { messageId: 'shared' }]
				},
				{
					code:
						IMPORT +
						"sv('flex' as const, { slots: { icon: 'i' as const }, variants: { size: { sm: { icon: 'a x' }, lg: { icon: 'b x' } } }, requiredVariants: true });",
					filename: 'test.ts',
					output:
						IMPORT +
						"sv('flex' as const, { slots: { icon: 'i x' as const }, variants: { size: { sm: { icon: 'a' }, lg: { icon: 'b' } } }, requiredVariants: true });",
					errors: [{ messageId: 'shared' }, { messageId: 'shared' }]
				}
			]
		});
	}, 'rule tester passes');
	t.end();
});
// A Vue `<script setup>` marks each binding its template reads with a read at
// the binding's own name, which names no parent: a config the template uses is
// fixed like any other, and one an `extend` names is still extended.
t.test('no-shared-tokens reads a config a Vue template uses', (t) => {
	const config = (base: string, sm: string, md: string) =>
		`sv({ ${base}variants: { size: { sm: '${sm}', md: '${md}' } }, requiredVariants: true })`;
	const template =
		'\n<template><div :class="button({ size: \'sm\' })"></div></template>';
	const setup = (code: string) =>
		`<script setup>${IMPORT}const button = ${code};</script>${template}`;
	const module = (code: string) =>
		`<script>${IMPORT}const button = ${code};</script>\n<script setup>const on = true;</script>${template}`;
	const extended = (code: string) =>
		`<script setup>${IMPORT}const button = ${code};\nconst child = sv({ extend: button, variants: {} });</script>${template}`;

	t.doesNotThrow(() => {
		vueTester.run('no-shared-tokens', rules['no-shared-tokens'], {
			valid: [],
			invalid: [
				...[setup, module].map((file) => ({
					code: file(config('', 'p-2 a', 'p-2 b')),
					filename: 'a.vue',
					output: file(config("base: 'p-2', ", 'a', 'b')),
					errors: repeat(shared('p-2', 'size'), 2)
				})),
				{
					code: extended(config('', 'p-2 a', 'p-2 b')),
					filename: 'a.vue',
					output: null,
					errors: repeat(
						{
							...shared('p-2', 'size'),
							suggestions: [
								{
									messageId: 'liftSharedExtended',
									data: { variant: 'size', slot: 'base' },
									output: extended(
										config("base: 'p-2', ", 'a', 'b')
									)
								}
							]
						},
						2
					)
				}
			]
		});
	}, 'rule tester passes');
	t.end();
});
import t from 'tap';
import { Linter } from 'eslint';
import plugin, { rules } from '../../src/eslint-plugin.ts';
import { IMPORT, tester, tsTester, vueFile, vueTester } from './helpers.ts';
import {
	SV_CONFIG_STYLE_BASE_INVALID,
	SV_CONFIG_STYLE_BASE_VALID,
	SV_CONFIG_STYLE_ORDER_INVALID,
	SV_CONFIG_STYLE_ORDER_VALID
} from './sv-config-style.cases.ts';

t.test('sv-config-style (key order)', (t) => {
	const styleRule = rules['sv-config-style'];

	t.doesNotThrow(() => {
		tester.run('sv-config-style', styleRule, {
			valid: SV_CONFIG_STYLE_ORDER_VALID,
			invalid: SV_CONFIG_STYLE_ORDER_INVALID
		});
	}, 'rule tester passes');
	t.end();
});

t.test('sv-config-style (base style)', (t) => {
	const styleRule = rules['sv-config-style'];

	t.doesNotThrow(() => {
		tester.run('sv-config-style', styleRule, {
			valid: SV_CONFIG_STYLE_BASE_VALID,
			invalid: SV_CONFIG_STYLE_BASE_INVALID
		});
	}, 'rule tester passes');
	t.end();
});

// A type-only wrapper has the side effects of the value it wraps, no more.
t.test('sv-config-style reads through type-only wrappers', (t) => {
	t.doesNotThrow(() => {
		tsTester.run('sv-config-style', rules['sv-config-style'], {
			valid: [],
			invalid: [
				{
					code:
						IMPORT +
						'sv({ variants: { size: {} } as const, presets: <P>p, defaultVariants: d! satisfies D, cacheSize: f<T>, base: g() });',
					errors: [
						{
							messageId: 'wrongOrder',
							data: { key: 'base', before: 'cacheSize' }
						}
					],
					output:
						IMPORT +
						'sv({ base: g(), variants: { size: {} } as const, presets: <P>p, defaultVariants: d! satisfies D, cacheSize: f<T> });',
					filename: 'test.ts'
				},
				{
					code: IMPORT + 'sv({ variants: f() as V, base: g() });',
					errors: [
						{
							messageId: 'wrongOrder',
							data: { key: 'base', before: 'variants' }
						}
					],
					output: null,
					filename: 'test.ts'
				}
			]
		});
	}, 'rule tester passes');
	t.end();
});

// ESLint discards a fix whose output fails to parse, which would hide a broken
// fix from the rule tester, so the raw fixes are inspected instead.
t.test('sv-config-style offers no base fix around parentheses', (t) => {
	const linter = new Linter();
	const config: Linter.Config[] = [
		{
			plugins: { 'slot-variants': plugin },
			rules: { 'slot-variants/sv-config-style': 'error' }
		}
	];
	const messages = linter.verify(
		`${IMPORT}sv(('flex'), { variants: {} });`,
		config,
		{ filename: 'test.js' }
	);

	t.same(
		messages.map(({ messageId, fix }) => ({ messageId, fix })),
		[{ messageId: 'wrongBaseStyle', fix: undefined }],
		'parenthesized leading argument'
	);

	t.end();
});
// A config a Vue template uses is checked and fixed in the script.
t.test('sv-config-style reads a Vue <script setup>', (t) => {
	const variants = "variants: { size: { sm: 'm-1', lg: 'm-2' } }";
	const template = `<div :class="button({ size: 'sm' })"></div>`;

	t.doesNotThrow(() => {
		vueTester.run('sv-config-style', rules['sv-config-style'], {
			valid: [],
			invalid: [
				{
					code: vueFile(
						`${IMPORT}const button = sv({ ${variants}, base: 'p-2' });`,
						template
					),
					filename: 'a.vue',
					output: vueFile(
						`${IMPORT}const button = sv({ base: 'p-2', ${variants} });`,
						template
					),
					errors: [
						{
							messageId: 'wrongOrder',
							data: { key: 'base', before: 'variants' }
						}
					]
				}
			]
		});
	}, 'rule tester passes');
	t.end();
});
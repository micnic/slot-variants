import t from 'tap';
import { rules } from '../../src/eslint-plugin.ts';
import {
	IMPORT_CN,
	IMPORT_SV_CN,
	tester,
	tsTester,
	vueFile,
	vueTester
} from './helpers.ts';
import {
	NO_EMPTY_CLASSES_INVALID,
	NO_EMPTY_CLASSES_VALID
} from './no-empty-classes.cases.ts';

t.test('no-empty-classes', (t) => {
	const emptyRule = rules['no-empty-classes'];

	t.doesNotThrow(() => {
		tester.run('no-empty-classes', emptyRule, {
			valid: NO_EMPTY_CLASSES_VALID,
			invalid: NO_EMPTY_CLASSES_INVALID
		});
	}, 'rule tester passes');
	t.end();
});
// A type-only wrapper has the side effects of the value it wraps, no more.
t.test('no-empty-classes reads through type-only wrappers', (t) => {
	t.doesNotThrow(() => {
		tsTester.run('no-empty-classes', rules['no-empty-classes'], {
			valid: [],
			invalid: [
				{
					code: IMPORT_CN + "cn('flex', (on as boolean) && '');",
					output: IMPORT_CN + "cn('flex');",
					errors: [{ messageId: 'emptyString' }],
					filename: 'test.ts'
				},
				{
					code: IMPORT_CN + "cn('flex', <boolean>on! ? '' : '');",
					output: IMPORT_CN + "cn('flex');",
					errors: [
						{ messageId: 'emptyString' },
						{ messageId: 'emptyString' }
					],
					filename: 'test.ts'
				},
				{
					code: IMPORT_CN + "cn('flex', (f() as boolean) && '');",
					output: null,
					errors: [{ messageId: 'emptyString' }],
					filename: 'test.ts'
				}
			]
		});
	}, 'rule tester passes');
	t.end();
});
// A Vue template expression has tokens of its own, read to remove an empty
// item from a list written there, its parentheses included; one a comment sits
// beside is kept. The config the template uses is checked in the script.
t.test('no-empty-classes reads a Vue <script setup> and template', (t) => {
	const script = `${IMPORT_SV_CN}const button = sv({ base: 'p-2', variants: { size: { sm: [], lg: 'm-2' } } });\nconst x = cn('m-1', '');`;
	const fixed = `${IMPORT_SV_CN}const button = sv({ base: 'p-2', variants: { size: { sm: [], lg: 'm-2' } } });\nconst x = cn('m-1');`;

	t.doesNotThrow(() => {
		vueTester.run('no-empty-classes', rules['no-empty-classes'], {
			valid: [],
			invalid: [
				{
					code: vueFile(
						script,
						`<div :class="[button({ size: 'sm' }), cn('m-1', ''), cn((''), 'm-2')]"></div>`
					),
					filename: 'a.vue',
					output: vueFile(
						fixed,
						`<div :class="[button({ size: 'sm' }), cn('m-1'), cn('m-2')]"></div>`
					),
					errors: [
						{ messageId: 'emptyArray' },
						{ messageId: 'emptyString' },
						{ messageId: 'emptyString' },
						{ messageId: 'emptyString' }
					]
				},
				{
					code: vueFile(
						IMPORT_CN,
						`<div :class="cn('m-1', /* kept */ '')"></div>`
					),
					filename: 'a.vue',
					output: null,
					errors: [{ messageId: 'emptyString' }]
				}
			]
		});
	}, 'rule tester passes');
	t.end();
});
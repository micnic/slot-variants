import t from 'tap';
import { rules } from '../../src/eslint-plugin.ts';
import { IMPORT_CN, tester, tsTester } from './helpers.ts';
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
import t from 'tap';
import { rules } from '../../src/eslint-plugin.ts';
import { IMPORT_CN, jsxTester, tester } from './helpers.ts';
import {
	NO_REDUNDANT_SPACES_INVALID,
	NO_REDUNDANT_SPACES_VALID
} from './no-redundant-spaces.cases.ts';

t.test('no-redundant-spaces', (t) => {
	const spacesRule = rules['no-redundant-spaces'];

	t.doesNotThrow(() => {
		tester.run('no-redundant-spaces', spacesRule, {
			valid: NO_REDUNDANT_SPACES_VALID,
			invalid: NO_REDUNDANT_SPACES_INVALID
		});
	}, 'rule tester passes');
	t.end();
});
// A hoisted value read as a JSX tag is read by other code too, so it's fixed
// no more than one read by any other expression.
t.test('no-redundant-spaces leaves a value a JSX tag reads unfixed', (t) => {
	t.doesNotThrow(() => {
		jsxTester.run('no-redundant-spaces', rules['no-redundant-spaces'], {
			valid: [],
			invalid: [
				{
					code: `${IMPORT_CN}const X = 'a  b';\ncn(X);\nconst el = <X />;`,
					output: null,
					errors: 1
				}
			]
		});
	}, 'rule tester passes');
	t.end();
});
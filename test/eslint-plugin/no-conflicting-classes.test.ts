import t from 'tap';
import {
	dup,
	dupCn,
	IMPORT,
	IMPORT_CN,
	IMPORT_NS,
	IMPORT_SV_CN,
	rule,
	tester,
	tsTester,
	vueFile,
	vueTester
} from './helpers.ts';
import {
	NO_CONFLICTING_DUP_INVALID,
	NO_CONFLICTING_DUP_VALID,
	NO_CONFLICTING_NS_INVALID,
	NO_CONFLICTING_NS_VALID
} from './no-conflicting-classes.cases.ts';

t.test('no-conflicting-classes (duplicate detection)', (t) => {
	t.doesNotThrow(() => {
		tester.run('no-conflicting-classes', rule, {
			valid: NO_CONFLICTING_DUP_VALID,
			invalid: NO_CONFLICTING_DUP_INVALID
		});
	}, 'rule tester passes');
	t.end();
});

t.test('no-conflicting-classes (namespace conflicts)', (t) => {
	t.doesNotThrow(() => {
		tester.run('no-conflicting-classes', rule, {
			valid: NO_CONFLICTING_NS_VALID,
			invalid: NO_CONFLICTING_NS_INVALID
		});
	}, 'rule tester passes');
	t.end();
});

t.test('no-conflicting-classes (exclusiveGroups validation)', (t) => {
	t.doesNotThrow(() => {
		tester.run('no-conflicting-classes', rule, {
			valid: [
				{
					code: IMPORT + "sv('flex');",
					options: [
						{
							exclusiveGroups: [
								['a', 'b'],
								['c', 'd']
							]
						}
					]
				}
			],
			invalid: []
		});
	}, 'non-overlapping custom groups pass');

	t.throws(
		() => {
			tester.run('no-conflicting-classes', rule, {
				valid: [
					{
						code: IMPORT + "sv('flex');",
						options: [
							{
								exclusiveGroups: [
									['a', 'b'],
									['b', 'c']
								]
							}
						]
					}
				],
				invalid: []
			});
		},
		/slot-variants\/no-conflicting-classes: "exclusiveGroups" lists "b" in more than one group \(groups 0 and 1\)/,
		'a token listed in two custom groups throws'
	);

	t.end();
});
// Callees behind type-only wrappers, and namespace members read through a
// `const` alias or destructured, still name their export.
t.test('no-conflicting-classes (wrapped and destructured callees)', (t) => {
	const config = "({ base: 'w-1 w-1', variants: {} });";

	t.doesNotThrow(() => {
		tsTester.run('no-conflicting-classes', rule, {
			valid: [
				// Destructured off anything but the namespace import.
				`${IMPORT_NS}const { sv } = other;\nsv${config}`,
				`${IMPORT_NS}let { sv } = SV;\nsv${config}`,
				`${IMPORT_NS}const { sv } = SV;\nfunction f(sv) { sv${config} }`
			],
			invalid: [
				`${IMPORT}(sv as any)${config}`,
				`${IMPORT}sv!${config}`,
				`${IMPORT_NS}(SV.sv as any)${config}`,
				`${IMPORT_NS}const s = SV.sv;\ns${config}`,
				`${IMPORT_NS}const NS = SV;\nNS.sv${config}`,
				`${IMPORT_NS}const { sv } = SV;\nsv${config}`,
				`${IMPORT_NS}const { sv: build } = SV as any;\nbuild${config}`
			].map((code) => ({ code, errors: [dup('w-1'), dup('w-1')] }))
		});
	}, 'rule tester passes');
	t.end();
});

// A condition behind a type-only wrapper is the same condition, so its
// branches stay exclusive with those of the bare one.
t.test('no-conflicting-classes (type-wrapped conditions)', (t) => {
	t.doesNotThrow(() => {
		tsTester.run('no-conflicting-classes', rule, {
			valid: [
				"cn(c! && 'p-2', !c && 'p-4');",
				"cn(c && 'p-2', !(c as boolean) && 'p-4');",
				"cn(c ? 'p-2' : 'x', (c satisfies unknown) ? 'y' : 'p-4');"
			].map((code) => IMPORT_CN + code),
			invalid: []
		});
	}, 'rule tester passes');
	t.end();
});
// A config a Vue template uses is checked in the script, and a call written in
// the template is checked there.
t.test(
	'no-conflicting-classes reads a Vue <script setup> and template',
	(t) => {
		t.doesNotThrow(() => {
			vueTester.run('no-conflicting-classes', rule, {
				valid: [],
				invalid: [
					{
						code: vueFile(
							`${IMPORT_SV_CN}const button = sv({ base: 'p-2 p-2', variants: { size: { sm: 'm-1', lg: 'm-2' } } });`,
							`<div :class="[button({ size: 'sm' }), cn('m-1 m-1')]"></div>`
						),
						filename: 'a.vue',
						errors: [
							dup('p-2'),
							dup('p-2'),
							dupCn('m-1'),
							dupCn('m-1')
						]
					}
				]
			});
		}, 'rule tester passes');
		t.end();
	}
);
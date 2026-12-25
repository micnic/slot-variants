import { join } from 'node:path';
import { Linter } from 'eslint';
import * as svelteParser from 'svelte-eslint-parser';
import t from 'tap';
import { parser as tsParser } from 'typescript-eslint';
import * as vueParser from 'vue-eslint-parser';
import { rules } from '../../src/eslint-plugin.ts';
import { fixtureDir, writeFixture } from './fixtures.ts';
import {
	COMPONENT_ROWS,
	ELEMENT_ROWS,
	FORWARDING,
	FRAMEWORK_ROWS,
	type Framework
} from './framework-parity.cases.ts';

type FrameworkSetup = {
	extension: string;
	languageOptions: Linter.LanguageOptions;
	page: (imports: string, element: string) => string;
};

const jsxOptions: Linter.LanguageOptions = {
	parser: tsParser,
	parserOptions: { ecmaFeatures: { jsx: true } }
};

const jsxPage = (imports: string, element: string) =>
	`${imports}\nexport const App = ({ on }) => ${element};`;

const FRAMEWORKS: Record<Framework, FrameworkSetup> = {
	react: {
		extension: 'jsx',
		languageOptions: jsxOptions,
		page: (imports, element) =>
			jsxPage(
				`${imports}
				const Alias = B;
				const Picked = on ? B : 'i';`,
				element
			)
	},
	solid: {
		extension: 'jsx',
		languageOptions: jsxOptions,
		page: (imports, element) =>
			jsxPage(
				`${imports}\nimport { Dynamic } from '@solidjs/web';
import { Dynamic as Dynamic1 } from 'solid-js/web';
import { Dynamic as OwnDynamic } from './own';`,
				element
			)
	},
	svelte: {
		extension: 'svelte',
		languageOptions: {
			parser: svelteParser,
			parserOptions: { parser: tsParser }
		},
		page: (imports, element) =>
			`<script lang="ts">${imports}\nlet { on } = $props();</script>\n${element}`
	},
	vue: {
		extension: 'vue',
		languageOptions: {
			parser: vueParser,
			parserOptions: { parser: tsParser }
		},
		page: (imports, element) =>
			`<script setup lang="ts">${imports}\ndefineProps(['on']);</script>\n<template>${element}</template>`
	}
};

const NAMES: Framework[] = ['react', 'solid', 'svelte', 'vue'];

const linter = new Linter({ cwd: fixtureDir });

// A `no-restyle` message as `p-8 vs p-4`, naming any slot but `base`.
const summarize = (message: string): string =>
	message
		.replace(
			/^Class "(.+)" conflicts with "(.+)" applied to the "(.+)" slot\.$/,
			'$1 vs $2 ($3)'
		)
		.replace(' (base)', '');

// What `no-restyle` finds on a page rendering `element`, with the component
// `source` declares imported as `B`, and its module as `N`.
const lintElement = (
	framework: Framework,
	directory: string,
	source: string,
	element: string
): string[] => {
	const { extension, languageOptions, page } = FRAMEWORKS[framework];
	const folder = join('parity', framework, directory);
	let imports = `import { B } from './b.jsx'; import * as N from './b.jsx';`;

	writeFixture(join(folder, `b.${extension}`), source);

	if (extension !== 'jsx') {
		writeFixture(
			join(folder, 'index.js'),
			`export { default as B } from './b.${extension}';`
		);
		imports = `import B from './b.${extension}'; import * as N from './index.js';`;
	}

	return linter
		.verify(
			page(imports, element),
			[
				{
					files: ['**/*.*'],
					languageOptions,
					plugins: { 'slot-variants': { rules } },
					rules: { 'slot-variants/no-restyle': 'error' }
				}
			],
			join(fixtureDir, folder, `page.${extension}`)
		)
		.map(({ message }) => summarize(message));
};

t.test('every framework finds the same component conflicts', (t) => {
	for (const [index, row] of COMPONENT_ROWS.entries()) {
		for (const framework of NAMES) {
			const source = row.sources[framework];
			let { attributes } = row;

			if (source === null) {
				continue;
			}

			if (framework === 'react') {
				attributes = attributes.replace('class=', 'className=');
			}

			t.strictSame(
				lintElement(
					framework,
					`component-${index}`,
					source,
					`<B ${attributes} />`
				),
				row.conflicts,
				`${row.name} (${framework})`
			);
		}
	}

	t.end();
});

t.test('every framework finds the same element conflicts', (t) => {
	for (const [index, row] of ELEMENT_ROWS.entries()) {
		for (const framework of NAMES) {
			const element = row.sources[framework];

			if (element === null) {
				continue;
			}

			t.strictSame(
				lintElement(
					framework,
					`element-${index}`,
					FORWARDING[framework],
					element
				),
				row.conflicts,
				`${row.name} (${framework})`
			);
		}
	}

	t.end();
});
t.test('forms of one framework', (t) => {
	for (const [index, row] of FRAMEWORK_ROWS.entries()) {
		t.strictSame(
			lintElement(
				row.framework,
				`framework-${index}`,
				row.source,
				row.element
			),
			row.conflicts,
			`${row.name} (${row.framework})`
		);
	}

	t.end();
});
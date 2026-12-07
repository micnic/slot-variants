import { getOrCreate } from './map-utils.ts';

// `true` enables the built-in Tailwind groups; an array supplies custom groups
// (replacing the built-ins); anything else (including the default `undefined`)
// leaves single-word grouping off.
export type ExclusiveGroupsOption =
	| boolean
	| ReadonlyArray<ReadonlyArray<string>>
	| undefined;

// --- Property classification for overloaded prefixes ------------------------
//
// A dash count alone can't separate utilities that share a first segment and
// dash count but set different CSS properties (`bg-white` color vs `bg-cover`
// size, `text-white` color vs `text-sm` size). For a curated set of such
// prefixes we classify the value into a coarse property category and key on
// that instead. Unlisted prefixes keep the plain dash-count category, and an
// unmatched value falls back to a `short` (single value segment) or `long`
// (multi-segment) bucket — so a custom color like `text-brand-500` still groups
// with the built-in colors via `long: 'color'`, without any color palette.

type PrefixSpec = {
	keywords: ReadonlyMap<string, string>;
	nested?: ReadonlyMap<string, PrefixSpec>;
	flattensIntoParent?: boolean;
	short?: string;
	long?: string;
	variable?: string;
	reverseComposes?: boolean;
	arbitraryImage?: boolean;
	arbitraryPosition?: boolean;
	namedColors?: boolean;
	fallback: string;
};

// The pieces of a split, never empty: text with no separator is one segment.
type Segments = [string, ...string[]];

// A value's declared type, or null when it's arbitrary but untyped; `variable`
// tells the two arbitrary spellings apart, since only the CSS-variable
// shorthand carries a meaning of its own when untyped (see `baseCategory`).
type ArbitraryValue = {
	hint: string | null;
	variable: boolean;
};

// The conflict key plus the pieces an overlap merge needs: the variant prefix
// and the overlap node the token belongs to (null for tokens outside every
// overlap family, including exclusive-group keys).
export type ConflictKeyInfo = {
	key: string;
	variantPrefix: string;
	overlap: string | null;
};

// The parts of the rule's options that shape a token's conflict key.
export type ConflictOptions = {
	exclusiveGroups: ReadonlyMap<string, string>;
	prefix: string;
	conflictKeys: Map<string, ConflictKeyInfo | null>;
};

// Curated sets of Tailwind utilities that set the same CSS property but which
// the dash-namespace heuristic can't group — single words (`flex`, `absolute`)
// or hyphenated siblings that don't share a first segment (`inline-block` vs
// `flex`). Opt-in via `exclusiveGroups: true`, since a project's own
// single-word class names would otherwise be flagged.

// Every `display` value. The single-word subset (`SINGLE_WORD_DISPLAY_KEYWORDS`
// below) is also reachable via the always-on `line-clamp` overlap — unlike the
// rest of this group, which is opt-in.
const DISPLAY_KEYWORDS: ReadonlyArray<string> = [
	'block',
	'inline-block',
	'inline',
	'flex',
	'inline-flex',
	'table',
	'inline-table',
	'table-caption',
	'table-cell',
	'table-column',
	'table-column-group',
	'table-footer-group',
	'table-header-group',
	'table-row-group',
	'table-row',
	'flow-root',
	'grid',
	'inline-grid',
	'contents',
	'list-item',
	'hidden'
];

// The subset of `DISPLAY_KEYWORDS` with no `-` of their own, so a conflict key
// of their own is all they can get (see `SINGLE_WORD_OVERLAP_NODES`). The
// hyphenated members (`table-cell`, `inline-block`, …) keep the key their
// dashed family gives them — several are grouped by the `table`/`inline`
// `PREFIX_SPECS` entries, which an own-key node would shadow — and take part in
// the overlap graph through `DISPLAY_OVERLAP_NODES` instead.
const SINGLE_WORD_DISPLAY_KEYWORDS: ReadonlyArray<string> =
	DISPLAY_KEYWORDS.filter((word) => !word.includes('-'));

const TAILWIND_EXCLUSIVE_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
	// display
	DISPLAY_KEYWORDS,
	// position
	['static', 'fixed', 'absolute', 'relative', 'sticky'],
	// visibility
	['visible', 'invisible', 'collapse'],
	// text-transform
	['uppercase', 'lowercase', 'capitalize', 'normal-case'],
	// text-decoration-line
	['underline', 'overline', 'line-through', 'no-underline'],
	// font-style
	['italic', 'not-italic'],
	// font-smoothing
	['antialiased', 'subpixel-antialiased'],
	// isolation
	['isolate', 'isolation-auto'],
	// screen-reader visibility
	['sr-only', 'not-sr-only']
	// Font-variant-numeric (`tabular-nums`, `normal-nums`, …) is NOT here: it's
	// a star shape, not a flat mutually-exclusive set (see the `fvn-*` entries
	// in `SINGLE_WORD_OVERLAP_NODES`, which is default-on instead).
];

// Variants that pick another element than the one before them: their place
// in a stack decides what's styled (`hover:*:` vs `*:hover:`), so they aren't
// reordered. Any arbitrary `[...]` variant counts too. Mirrors tailwind-merge's
// default `orderSensitiveModifiers`.
const ORDER_SENSITIVE_VARIANTS: ReadonlySet<string> = new Set([
	'*',
	'**',
	'after',
	'backdrop',
	'before',
	'details-content',
	'file',
	'first-letter',
	'first-line',
	'marker',
	'placeholder',
	'selection'
]);

const COLOR_KEYWORDS = ['inherit', 'current', 'transparent', 'black', 'white'];

// The one-word named sizes; the digit-led ones (`2xl`, `2xs`) aren't words, so
// they never read as a named color and reach the `short` bucket on their own.
const SIZE_KEYWORDS = ['xs', 'sm', 'md', 'lg', 'xl'];

const SIDES = ['t', 'r', 'b', 'l', 'x', 'y', 's', 'e', 'bs', 'be'];

// The sides an `x`/`y` axis utility sets, physical and logical alike.
const INLINE_SIDES = ['r', 'l', 's', 'e'];

const BLOCK_SIDES = ['t', 'b', 'bs', 'be'];

const CORNERS = [
	't',
	'r',
	'b',
	'l',
	's',
	'e',
	'tl',
	'tr',
	'bl',
	'br',
	'ss',
	'se',
	'es',
	'ee'
];

// Tailwind's other hyphenated utility families, whose values aren't classified
// per property: every value of one family sets the same property, so any two
// conflict (`w-4`/`w-8`, `mt-2`/`mt-safe-bottom`, `z-10`/`z-dropdown-menu`).
// Any other first segment names a project class (`btn-primary`, `card-body`),
// which says nothing about the property it sets.
const SINGLE_PROPERTY_PREFIXES: ReadonlySet<string> = new Set([
	'animate',
	'appearance',
	'aspect',
	'backface',
	'basis',
	'blur',
	'bottom',
	'brightness',
	'caption',
	'clear',
	'columns',
	'contrast',
	'delay',
	'duration',
	'end',
	'field',
	'filter',
	'float',
	'forced',
	'grayscale',
	'grow',
	'h',
	'hue',
	'hyphens',
	'indent',
	'invert',
	'leading',
	'left',
	'm',
	'mb',
	'mbe',
	'mbs',
	'me',
	'ml',
	'mr',
	'ms',
	'mt',
	'mx',
	'my',
	'opacity',
	'order',
	'p',
	'pb',
	'pbe',
	'pbs',
	'pe',
	'pl',
	'pointer',
	'pr',
	'ps',
	'pt',
	'px',
	'py',
	'resize',
	'right',
	'saturate',
	'select',
	'sepia',
	'shrink',
	'size',
	'start',
	'tab',
	'top',
	'tracking',
	'underline',
	'w',
	'will',
	'z',
	'zoom'
]);

// The unclassified families whose values set one property per dash count:
// `box-border` sets `box-sizing`, `box-decoration-slice` another property.
const DASH_COUNT_PREFIXES: ReadonlySet<string> = new Set(['box']);

// The CSS named colors, which Tailwind reads a bare arbitrary word as
// (`text-[red]`), with the two color keywords.
const CSS_NAMED_COLORS: ReadonlySet<string> = new Set([
	'aliceblue',
	'antiquewhite',
	'aqua',
	'aquamarine',
	'azure',
	'beige',
	'bisque',
	'black',
	'blanchedalmond',
	'blue',
	'blueviolet',
	'brown',
	'burlywood',
	'cadetblue',
	'chartreuse',
	'chocolate',
	'coral',
	'cornflowerblue',
	'cornsilk',
	'crimson',
	'cyan',
	'darkblue',
	'darkcyan',
	'darkgoldenrod',
	'darkgray',
	'darkgreen',
	'darkgrey',
	'darkkhaki',
	'darkmagenta',
	'darkolivegreen',
	'darkorange',
	'darkorchid',
	'darkred',
	'darksalmon',
	'darkseagreen',
	'darkslateblue',
	'darkslategray',
	'darkslategrey',
	'darkturquoise',
	'darkviolet',
	'deeppink',
	'deepskyblue',
	'dimgray',
	'dimgrey',
	'dodgerblue',
	'firebrick',
	'floralwhite',
	'forestgreen',
	'fuchsia',
	'gainsboro',
	'ghostwhite',
	'gold',
	'goldenrod',
	'gray',
	'green',
	'greenyellow',
	'grey',
	'honeydew',
	'hotpink',
	'indianred',
	'indigo',
	'ivory',
	'khaki',
	'lavender',
	'lavenderblush',
	'lawngreen',
	'lemonchiffon',
	'lightblue',
	'lightcoral',
	'lightcyan',
	'lightgoldenrodyellow',
	'lightgray',
	'lightgreen',
	'lightgrey',
	'lightpink',
	'lightsalmon',
	'lightseagreen',
	'lightskyblue',
	'lightslategray',
	'lightslategrey',
	'lightsteelblue',
	'lightyellow',
	'lime',
	'limegreen',
	'linen',
	'magenta',
	'maroon',
	'mediumaquamarine',
	'mediumblue',
	'mediumorchid',
	'mediumpurple',
	'mediumseagreen',
	'mediumslateblue',
	'mediumspringgreen',
	'mediumturquoise',
	'mediumvioletred',
	'midnightblue',
	'mintcream',
	'mistyrose',
	'moccasin',
	'navajowhite',
	'navy',
	'oldlace',
	'olive',
	'olivedrab',
	'orange',
	'orangered',
	'orchid',
	'palegoldenrod',
	'palegreen',
	'paleturquoise',
	'palevioletred',
	'papayawhip',
	'peachpuff',
	'peru',
	'pink',
	'plum',
	'powderblue',
	'purple',
	'rebeccapurple',
	'red',
	'rosybrown',
	'royalblue',
	'saddlebrown',
	'salmon',
	'sandybrown',
	'seagreen',
	'seashell',
	'sienna',
	'silver',
	'skyblue',
	'slateblue',
	'slategray',
	'slategrey',
	'snow',
	'springgreen',
	'steelblue',
	'tan',
	'teal',
	'thistle',
	'tomato',
	'turquoise',
	'violet',
	'wheat',
	'white',
	'whitesmoke',
	'yellow',
	'yellowgreen',
	'transparent',
	'currentcolor'
]);

// A bracketed bare word (`[red]`), before any `/opacity` modifier.
const BRACKETED_WORD = /^\[([a-z]+)\]/i;

// A bracketed background position (`[center]`, `[50%]`, `[10px_20px]`): only
// position keywords, lengths and percentages.
const BRACKETED_POSITION =
	/^\[(?:(?:center|top|bottom|left|right|[+-]?(?:\d+\.?\d*|\.\d+)(?:%|[a-z]+)?)(?:_|(?=\])))+\]$/;

const COLOR_FUNCTIONS = [
	'rgb',
	'rgba',
	'hsl',
	'hsla',
	'hwb',
	'lab',
	'lch',
	'oklab',
	'oklch',
	'color'
];

// --- Typed arbitrary values --------------------------------------------------
//
// A Tailwind arbitrary value can name its own CSS data type, either bracketed
// (`text-[color:var(--x)]`) or as the v4 CSS-variable shorthand
// (`text-(color:--x)`). The hint says which of the prefix's properties the
// value sets, which is exactly what the dash-count heuristic can't see: a
// one-segment `text-(color:--x)` would otherwise land in the `size` bucket.
// Each hint maps to the candidate category names it can stand for, and only a
// category the prefix actually declares is used — so `gap-(color:--x)`, whose
// prefix has no color property, falls back to the plain heuristic.
const HINT_CATEGORIES: ReadonlyMap<string, ReadonlyArray<string>> = new Map([
	['color', ['color']],
	['image', ['image']],
	['position', ['position', 'pos']],
	['size', ['size']],
	['length', ['width', 'size', 'length', 'pos', 'position']],
	['percentage', ['pos', 'position', 'size']],
	['number', ['weight', 'width', 'size']],
	['family-name', ['family']],
	['generic-name', ['family']],
	['shadow', ['box', 'size', 'shadow']],
	['angle', ['angle']]
]);

// A bracketed value that is nothing but one `var()` (`[var(--x)]`,
// `[var(--x,red)]`).
const BRACKETED_VARIABLE = /^\[var\(--[\w-]+(?:,.*)?\)\]$/;

// Every category name a spec can produce. Cached per spec — the specs are
// module-level constants, and a hinted value would otherwise rebuild the set on
// every token.
const specCategoryCache = new Map<PrefixSpec, ReadonlySet<string>>();

// Bare single-word utilities that are the unsuffixed default of a wider family
// (`rounded` is `rounded-DEFAULT`, `border` is `border-1`, `transition` is
// `transition-DEFAULT`, …). Each maps to a representative dashed value so it
// resolves to the very same conflict key as its sibling — `rounded` collides
// with `rounded-lg`, `transition` with `transition-none` — while `border` still
// stays clear of `border-gray-200` (a color, not a width).
const BARE_UTILITIES: ReadonlyMap<string, ReadonlyArray<string>> = new Map(
	Object.entries({
		rounded: ['lg'],
		border: ['2'],
		ring: ['2'],
		outline: ['2'],
		shadow: ['md'],
		blur: ['sm'],
		grow: ['0'],
		shrink: ['0'],
		transition: ['all'],
		transform: ['none'],
		filter: ['none'],
		resize: ['none'],
		grayscale: ['0'],
		invert: ['0'],
		sepia: ['0']
	})
);

const EMPTY_NODE_LIST: ReadonlyArray<string> = [];

// The margin and padding nodes, shared by the plain spacing utilities and the
// scroll-margin/scroll-padding categories of the `scroll` prefix.
const SPACING_OVERLAP_NODES: ReadonlyArray<string> = [
	'm',
	...SIDES.map((side) => `m${side}`),
	'p',
	...SIDES.map((side) => `p${side}`)
];

// Segments that are an overlap node by themselves: every value of these
// prefixes sets the same property regardless of value shape (`w-4`, `w-[…]`,
// `mt-2`, `top-1/2`), so the value category is irrelevant to the node.
const SEGMENT_OVERLAP_NODES: ReadonlySet<string> = new Set([
	'size',
	'w',
	'h',
	'top',
	'right',
	'bottom',
	'left',
	'start',
	'end',
	'grow',
	'shrink',
	'basis',
	'whitespace',
	'leading',
	...SPACING_OVERLAP_NODES
]);

// Prefixes classified by axisSpec whose bare form sets all axes: the category
// picks between the whole-property node and a per-axis node.
// `scale`/`skew` are deliberately excluded: unlike `gap`/`overflow`/
// `overscroll`/`translate`/`inset`, tailwind-merge does not treat the bare
// form as conflicting with its `-x`/`-y` siblings (they compose as
// independent per-axis overrides). `translate` and `inset` have extra nodes
// of their own in `CATEGORY_OVERLAP_NODES`, consulted first.
const AXIS_OVERLAP_PREFIXES: ReadonlySet<string> = new Set([
	'gap',
	'overflow',
	'overscroll',
	'translate',
	'inset'
]);

// Segment -> category -> overlap node, for the families whose node is a
// plain lookup of the value category. A category missing here falls through
// to the per-axis naming for an `AXIS_OVERLAP_PREFIXES` family, and to no node
// otherwise.
const CATEGORY_OVERLAP_NODES: ReadonlyMap<
	string,
	ReadonlyMap<string, string>
> = new Map([
	// `translate-none` resets every axis including `z`, unlike the bare form
	// (which only reaches `x`/`y` through the generic axis handling) — see
	// `translateSpec` and the `translate-none` entry in `OVERLAP_COVERS`.
	[
		'translate',
		new Map([
			['none', 'translate-none'],
			['z', 'translate-z']
		])
	],
	// `inset-s`/`inset-e` are tailwind-merge's own aliases for the standalone
	// `start`/`end` utilities (the very same classGroup), so they resolve to
	// those nodes directly rather than the generic per-axis naming.
	[
		'inset',
		new Map([
			['s', 'start'],
			['e', 'end']
		])
	],
	// The scroll-margin/scroll-padding categories of the `scroll` prefix spec
	// — the only `scroll-*` utilities with a shorthand overlap.
	[
		'scroll',
		new Map(
			SPACING_OVERLAP_NODES.map((category) => [
				category,
				`scroll-${category}`
			])
		)
	],
	// The `flex` sizing values (`flex-1`, `flex-auto`, `flex-none`) overlap
	// grow/shrink/basis; the direction and wrap categories don't. A v3
	// longhand (`flex-grow-0`) resolves to the same node as its standalone
	// spelling (`grow-0`), so the two are one conflict group.
	[
		'flex',
		new Map([
			['flex', 'flex-sizing'],
			['grow-value', 'grow'],
			['shrink-value', 'shrink'],
			['basis-value', 'basis']
		])
	],
	// A font-size utility always overlaps its sibling sizes, and — only when
	// it carries a `/leading` postfix modifier (see `getConflictKey`) — the
	// separate `leading-*` utility too, since the modifier sets line-height
	// directly.
	[
		'text',
		new Map([
			['overflow', 'text-overflow'],
			['size', 'text-size']
		])
	],
	// `line-clamp-*` sets display and overflow as a side effect (see
	// `OVERLAP_COVERS['line-clamp']`); `line-through` and other `line-*`
	// categories take no part in the overlap graph.
	['line', new Map([['clamp-value', 'line-clamp']])],
	// `touch-none`/`touch-auto`/`touch-manipulation` overlap the `pan`/`pinch`
	// sub-utilities; the other pan directions (`left`/`right`/`up`/`down`)
	// compose instead of conflicting, so they're left unconnected.
	[
		'touch',
		new Map([
			['base', 'touch'],
			['pan-x', 'touch-x'],
			['pan-y', 'touch-y'],
			['pinch', 'touch-pz']
		])
	]
]);

// Single-word utilities that set the properties of several other namespaces
// (`truncate` is overflow + text-overflow + white-space at once), so they get
// a conflict key of their own despite having no dashed family — no
// exclusive-groups opt-in needed.
//
// Every single-word `display` value gets its own node too (`display-flex`,
// `display-block`, …, never one shared across keywords), so `line-clamp`
// (which always sets `display`) can reach any of them without making the
// keywords conflict with *each other* by default (that stays behind
// `exclusiveGroups: true`). The hyphenated keywords get the same kind of node
// from `DISPLAY_OVERLAP_NODES`, but not a key from here.
//
// Font-variant-numeric is a star, not a flat set: `lining-nums`/`oldstyle-nums`
// share a node and conflict directly, but a figure style doesn't conflict with
// a spacing (`tabular-nums`) or fraction (`diagonal-fractions`) style — only
// `normal-nums` reaches every value, via the `fvn-normal` bridge in
// `OVERLAP_COVERS`. Default-on (unlike `display`) since these words are
// unlikely to collide with a project's own class names.
const SINGLE_WORD_OVERLAP_NODES: ReadonlyMap<string, string> = new Map([
	['truncate', 'truncate'],
	...SINGLE_WORD_DISPLAY_KEYWORDS.map(
		(word) => [word, `display-${word}`] as const
	),
	['normal-nums', 'fvn-normal'],
	['ordinal', 'fvn-ordinal'],
	['slashed-zero', 'fvn-slashed-zero'],
	['lining-nums', 'fvn-figure'],
	['oldstyle-nums', 'fvn-figure'],
	['proportional-nums', 'fvn-spacing'],
	['tabular-nums', 'fvn-spacing'],
	['diagonal-fractions', 'fvn-fraction'],
	['stacked-fractions', 'fvn-fraction']
]);

// A node for every display keyword, so `line-clamp-*` reaches the hyphenated
// ones (`inline-flex`, `table-cell`, `flow-root`, `list-item`) as well
// as the single words above. Only the node comes from here — a hyphenated
// keyword keeps whatever conflict key its dashed family gives it, so
// `table-cell` stays grouped with `table-row`.
const DISPLAY_OVERLAP_NODES: ReadonlyMap<string, string> = new Map(
	DISPLAY_KEYWORDS.map((word) => [word, `display-${word}`])
);

const CONTAINER_TYPE_PREFIX = '@container';

// The property name of an arbitrary property: a CSS property, vendor-prefixed
// or not, or a custom property (`color`, `-webkit-line-clamp`, `--x`).
const ARBITRARY_PROPERTY_NAME = /^-{0,2}[a-z][\w-]*$/i;

const categoryMap = (
	groups: ReadonlyArray<readonly [string, ReadonlyArray<string>]>
): ReadonlyMap<string, string> => {
	const map = new Map<string, string>();

	for (const [category, tokens] of groups) {
		for (const token of tokens) {
			map.set(token, category);
		}
	}

	return map;
};

// Maps each token to a category named after itself — for axes (`x`/`y`), grid
// lines (`span`/`start`), sides, and filter functions the segment itself names
// the sub-property.
const selfMap = (tokens: ReadonlyArray<string>): ReadonlyMap<string, string> =>
	categoryMap(tokens.map((token) => [token, [token]] as const));

// --- Shorthand/longhand overlap nodes ----------------------------------------
//
// A shorthand utility overrides several longhand utilities at once: `size-*`
// sets width and height, `m-*` sets every margin side, `inset-x-*` sets left
// and right, `rounded-t-*` sets both top corners. Related utilities can't
// simply share a conflict key — that would also make the longhand siblings
// conflict with each other (`w-4`/`h-4`, `mt-2`/`mb-2`) — so each conflict
// group is instead tagged with an overlap node, and groups whose nodes are
// connected through the covers relation below (under the same variant prefix)
// are merged before reporting. Siblings never touch without their shorthand.

// The side nodes of a spacing-style family (`m`, `p`, `scroll-m`, `scroll-p`):
// the bare prefix covers every side, and each axis covers both its physical
// and its logical sides — `px-*` sets `padding-inline`, which `ps-*`/`pe-*`
// are the longhands of, and `py-*` likewise covers `pbs-*`/`pbe-*`.
const sideOverlapCovers = (
	prefix: string
): ReadonlyArray<readonly [string, ReadonlyArray<string>]> => [
	[prefix, SIDES.map((side) => `${prefix}${side}`)],
	[`${prefix}x`, INLINE_SIDES.map((side) => `${prefix}${side}`)],
	[`${prefix}y`, BLOCK_SIDES.map((side) => `${prefix}${side}`)]
];

// An axis family (`gap`, `overflow`, `translate`, …): the bare form sets all
// axes, so it covers the per-axis forms; the axes stay independent otherwise.
const axisOverlapCovers = (
	prefix: string
): readonly [string, ReadonlyArray<string>] => [
	prefix,
	[`${prefix}-x`, `${prefix}-y`]
];

// The undirected adjacency of the covers relation, so component merging can
// walk from a shorthand down to its longhands and from a longhand back up.
const buildOverlapNeighborsMap = (): ReadonlyMap<
	string,
	ReadonlyArray<string>
> => {
	const map = new Map<string, string[]>();

	for (const [node, covered] of OVERLAP_COVERS) {
		for (const target of covered) {
			getOrCreate(map, node, () => []).push(target);
			getOrCreate(map, target, () => []).push(node);
		}
	}

	return map;
};

const getAxisOverlapNode = (
	segment: string,
	category: string
): string | null => {
	if (category === 'all') {
		return segment;
	}

	if (
		category === 'x' ||
		category === 'y' ||
		category === 'bs' ||
		category === 'be'
	) {
		return `${segment}-${category}`;
	}

	return null;
};

const getRoundedOverlapNode = (category: string): string => {
	if (category === 'all') {
		return 'rounded';
	}

	// The remaining rounded categories are the corner names themselves.
	return `rounded-${category}`;
};

const getBorderOverlapNode = (category: string): string | null => {
	if (category === 'width') {
		return 'border-w';
	}

	if (category === 'color') {
		return 'border-color';
	}

	// A per-side width category is `${side}-width` (see `borderSideSpec`).
	if (category.endsWith('-width')) {
		return `border-w-${category.slice(0, -'-width'.length)}`;
	}

	// A per-side color category is `${side}-color` (see `borderSideSpec`).
	if (category.endsWith('-color')) {
		return `border-color-${category.slice(0, -'-color'.length)}`;
	}

	if (category.startsWith('spacing-')) {
		return getAxisOverlapNode(
			'border-spacing',
			category.slice('spacing-'.length)
		);
	}

	return null;
};

const NO_KEYWORDS: ReadonlyMap<string, string> = new Map();

// x/y/z axis utilities (`gap-x`, `translate-y`, …); a bare value sets all axes.
const axisSpec: PrefixSpec = {
	keywords: selfMap(['x', 'y', 'z']),
	fallback: 'all'
};

// `space-x-*` is an axis utility that also has a composing `space-x-reverse`.
const spaceSpec: PrefixSpec = { ...axisSpec, reverseComposes: true };

// `scale-3d` enables 3D scaling and is independent of the scale factor
// (`scale-150 scale-3d` composes) — unlike the `x`/`y`/`z` axis keywords
// `axisSpec` shares with `gap`/`skew`/`rotate`/etc, which set the factor along
// one axis, `scale` also has this standalone keyword, so it can't share the
// common spec.
const scaleSpec: PrefixSpec = {
	keywords: selfMap(['x', 'y', 'z', '3d']),
	fallback: 'all'
};

// `translate-none` is a keyword value (not an axis), and it's a special case:
// it resets every axis including `z`, while the bare form (`translate-4`)
// only sets `x`/`y` — so `none` gets its own category, distinct from the
// `all` fallback the bare form uses (see `getOverlapNode`). `translate-3d`,
// like `scale-3d`, only enables 3D and composes with every amount.
const translateSpec: PrefixSpec = {
	keywords: selfMap(['x', 'y', 'z', 'none', '3d']),
	fallback: 'all'
};

// `ring-offset-*` is both a width (`ring-offset-2`) and a color
// (`ring-offset-red-500`), classified from the segments after `offset`.
const offsetSpec: PrefixSpec = {
	keywords: categoryMap([['color', COLOR_KEYWORDS]]),
	short: 'width',
	long: 'color',
	namedColors: true,
	fallback: 'color'
};

// A per-side border utility is both a width (`border-t-2`, bare `border-t`)
// and a color (`border-t-red-500`), classified from the segments after the
// side; an empty remainder is the bare 1px width form.
const borderSideSpec: PrefixSpec = {
	keywords: categoryMap([['color', COLOR_KEYWORDS]]),
	short: 'width',
	long: 'color',
	namedColors: true,
	fallback: 'width'
};

// `text-shadow-*`/`inset-shadow-*` size-or-color value (`text-shadow-sm`,
// `text-shadow-red-500`); the bare form (`text-shadow`, `inset-shadow`) is
// the default preset, itself a size — unlike `offsetSpec`/`borderSideSpec`,
// whose bare form is a width.
const shadowSizeSpec: PrefixSpec = {
	keywords: categoryMap([
		['color', COLOR_KEYWORDS],
		['size', [...SIZE_KEYWORDS, 'none']]
	]),
	// An untyped variable is the shadow itself (`text-shadow-(--x)`); a
	// color needs the `color:` hint.
	variable: 'size',
	short: 'size',
	long: 'color',
	namedColors: true,
	fallback: 'size'
};

// `drop-shadow-*` (`drop-shadow-sm`, `drop-shadow-red-500`) is a size-or-color
// value nested under the literal `shadow` segment, mirroring `shadowSizeSpec`
// — the bare `drop-shadow` is the default preset, itself a size, and the two
// compose (`drop-shadow-sm drop-shadow-red-500` is valid together).
const dropShadowSpec: PrefixSpec = {
	keywords: NO_KEYWORDS,
	nested: new Map([['shadow', shadowSizeSpec]]),
	fallback: 'other'
};

// `inset` has no `z` axis but does have logical sides (`inset-s`/`inset-e`,
// the aliases tailwind-merge treats as the very same classGroup as the
// standalone `start`/`end` utilities, and the block sides `inset-bs`/
// `inset-be`), unlike the other axis utilities that share `axisSpec`. Its
// `shadow`/`ring` keywords introduce the unrelated `inset-shadow-*`/
// `inset-ring-*` families — without this, they'd fall into the `all`
// bucket and falsely conflict with the physical/logical offset utilities.
const insetSpec: PrefixSpec = {
	keywords: selfMap(['x', 'y', 'bs', 'be', 's', 'e']),
	nested: new Map([
		['shadow', shadowSizeSpec],
		['ring', borderSideSpec]
	]),
	fallback: 'all'
};

// `touch-pan-x`/`-left`/`-right` all set the same CSS value (`pan-x`), so they
// conflict with each other; `touch-pan-y`/`-up`/`-down` likewise share
// `pan-y`. The two axes are independent of each other and compose
// (`touch-pan-x touch-pan-y` is valid).
const panSpec: PrefixSpec = {
	keywords: categoryMap([
		['x', ['x', 'left', 'right']],
		['y', ['y', 'up', 'down']]
	]),
	fallback: 'other'
};

// `col-start-*`/`col-end-*` are their own classGroups (kept as distinct
// categories), but `col-auto`, `col-span-*`, and a bare `col-3` are all one
// `col-start-end` classGroup — they share one category, and the
// bare-integer/arbitrary form reaches it through the fallback. `row` alike.
const gridLineSpec: PrefixSpec = {
	keywords: categoryMap([
		['value', ['span', 'auto']],
		['start', ['start']],
		['end', ['end']]
	]),
	fallback: 'value'
};

// Size bounds (`min-*`/`max-*`): each dimension is its own category.
const sizeBoundSpec: PrefixSpec = {
	keywords: selfMap(['w', 'h', 'inline', 'block']),
	fallback: 'other'
};

// Single-property color utilities (`fill`, `accent`, `caret`): every value is a
// color, so they all share one category regardless of shape.
const colorSpec: PrefixSpec = {
	keywords: NO_KEYWORDS,
	short: 'color',
	long: 'color',
	fallback: 'color'
};

// Gradient color stops (`from`/`via`/`to`): a color, or a `%`/number stop
// position, which is a distinct property that composes with the color. A
// single word (`from-brand`) is a custom color, never a position.
const gradientStopSpec: PrefixSpec = {
	keywords: categoryMap([['color', COLOR_KEYWORDS]]),
	short: 'position',
	long: 'color',
	namedColors: true,
	fallback: 'color'
};

// Single-property utilities whose values simply replace one another (`ease-*`
// timing function, `cursor-*`, `origin-*`, `align-*` vertical-align,
// `whitespace-*`, `scheme-*` color-scheme): every value collapses to one
// category regardless of shape, so a one-segment value collides with a
// hyphenated one (`ease-in`/`ease-in-out`, `scheme-dark`/`scheme-only-dark`).
const unifiedSpec: PrefixSpec = {
	keywords: NO_KEYWORDS,
	short: 'value',
	long: 'value',
	fallback: 'value'
};

// `mix-blend-*` (`mix-blend-normal`, `mix-blend-color-dodge`, …) is one
// mix-blend-mode property regardless of how many segments the keyword itself
// has, so every value shares a category via the nested `unifiedSpec` rather
// than the generic dash-count fallback (which would wrongly split 2-segment
// keywords like `normal` from 3-segment ones like `color-dodge`).
const mixSpec: PrefixSpec = {
	keywords: NO_KEYWORDS,
	nested: new Map([['blend', unifiedSpec]]),
	fallback: 'other'
};

// `perspective-near`/`-none`/etc (a bare value) and `perspective-origin-*`
// (`perspective-origin-center`, `perspective-origin-top-left`, …) are two
// distinct properties; nesting `origin` avoids the same dash-count split
// mix-blend has, since a two-word origin keyword (`top-left`) has one more
// segment than a one-word one (`center`).
const perspectiveSpec: PrefixSpec = {
	keywords: NO_KEYWORDS,
	nested: new Map([['origin', unifiedSpec]]),
	fallback: 'value'
};

// `transition-*` property (`transition-colors`, bare `transition`) and
// `transition-behavior` (`transition-normal`/`transition-discrete`) are
// distinct properties sharing the `transition` first segment, and compose
// (`transition-colors transition-discrete` is valid together).
const transitionSpec: PrefixSpec = {
	keywords: categoryMap([['behavior', ['normal', 'discrete']]]),
	fallback: 'property'
};

// `inline-size` (`inline-4`, `inline-full`, …) is a single CSS property, but
// the hyphenated display keywords `inline-block`/`inline-flex`/`inline-table`/
// `inline-grid` share the `inline` first segment too — they set the unrelated
// `display` property and compose with an inline-size value
// (`inline-flex inline-4` is valid together).
const inlineSpec: PrefixSpec = {
	keywords: categoryMap([['display', ['block', 'flex', 'table', 'grid']]]),
	short: 'value',
	long: 'value',
	fallback: 'value'
};

// `line-clamp-*` (`line-clamp-3`, `line-clamp-none`, an arbitrary value) sets
// display and overflow as a side effect, so it gets its own overlap node (see
// `getOverlapNode`); `line-through` is an unrelated single-word utility that
// happens to share the `line` first segment.
const lineSpec: PrefixSpec = {
	keywords: categoryMap([['through', ['through']]]),
	nested: new Map([['clamp', unifiedSpec]]),
	fallback: 'other'
};

// `mask-{t,r,b,l,x,y,linear,conic,radial}-{from,to}-*` gradient-stop value: a
// position/percentage or a color — mirroring `gradientStopSpec`, the two
// don't merge since a position and a color modifier compose
// (`mask-t-from-30% mask-t-from-red-500` is valid together).
const maskStopSpec: PrefixSpec = {
	keywords: categoryMap([['color', COLOR_KEYWORDS]]),
	short: 'pos',
	long: 'color',
	namedColors: true,
	fallback: 'pos'
};

// The `from`/`to` stops every mask gradient family takes.
const MASK_STOPS: ReadonlyMap<string, PrefixSpec> = new Map([
	['from', maskStopSpec],
	['to', maskStopSpec]
]);

// A directional mask gradient (`mask-t-from-*`, `mask-r-to-*`, …its `x`/`y`
// axis siblings): only its `from`/`to` stops are meaningful, classified by
// `maskStopSpec`.
const maskDirectionSpec: PrefixSpec = {
	keywords: NO_KEYWORDS,
	nested: MASK_STOPS,
	fallback: 'other'
};

// `mask-linear-*`/`mask-conic-*`: a bare angle (`mask-linear-45`) alongside
// the same `from`/`to` stops as the directional families.
const maskAngleStopSpec: PrefixSpec = {
	keywords: NO_KEYWORDS,
	nested: MASK_STOPS,
	short: 'angle',
	fallback: 'angle'
};

// `mask-radial-*`: a shape (`circle`/`ellipse`), a size (`closest`/`farthest`,
// each paired with `side`/`corner` — the pairing is ignored since all four
// combinations set the same property and conflict with each other), a
// position (`mask-radial-at-*`), or the same `from`/`to` stops as the other
// gradient families. An arbitrary shorthand value (`mask-radial-[...]`) falls
// back to its own bucket.
const maskRadialSpec: PrefixSpec = {
	keywords: categoryMap([
		['shape', ['circle', 'ellipse']],
		['size', ['closest', 'farthest']],
		['at', ['at']]
	]),
	nested: MASK_STOPS,
	fallback: 'value'
};

// `mask-no-clip`/`mask-no-repeat` are the boolean-off form of the `clip`/
// `repeat` sub-properties, so each takes its positive counterpart's category
// exactly — `mask-clip-*` is classified by the nested `unifiedSpec` (hence
// `clip-value`), while `mask-repeat-*` is a plain `mask` keyword. The two
// sub-properties stay independent of each other.
const maskNoSpec: PrefixSpec = {
	keywords: categoryMap([
		['clip-value', ['clip']],
		['repeat', ['repeat']]
	]),
	flattensIntoParent: true,
	fallback: 'other'
};

// `transform-gpu`/`transform-cpu` (a GPU/CPU rendering hint, sharing its
// category with the bare `transform`/`transform-none` forms) and
// `transform-3d`/`transform-flat` (the unrelated `transform-style` property)
// compose (`transform-gpu transform-3d` is valid together), so they need
// distinct categories.
const transformSpec: PrefixSpec = {
	keywords: categoryMap([['style', ['3d', 'flat']]]),
	fallback: 'hint'
};

const PREFIX_SPECS: ReadonlyMap<string, PrefixSpec> = new Map(
	Object.entries({
		text: {
			keywords: categoryMap([
				[
					'align',
					['left', 'center', 'right', 'justify', 'start', 'end']
				],
				['wrap', ['wrap', 'nowrap', 'balance', 'pretty']],
				['overflow', ['ellipsis', 'clip']],
				['color', COLOR_KEYWORDS],
				['size', [...SIZE_KEYWORDS, 'base']],
				['opacity', ['opacity']]
			]),
			nested: new Map([['shadow', shadowSizeSpec]]),
			short: 'size',
			long: 'color',
			namedColors: true,
			fallback: 'color'
		},
		bg: {
			keywords: categoryMap([
				['color', COLOR_KEYWORDS],
				// The bare keyword forms (`bg-cover`, `bg-center`) and the
				// explicit `bg-size-*`/`bg-position-*` namespaces Tailwind 4.1
				// added are the same two properties, so each namespace segment
				// joins its keyword's category — `bg-size-[3px_4px]` collides
				// with `bg-cover`, and neither is mistaken for the color
				// fallback.
				['size', ['auto', 'cover', 'contain', 'size']],
				[
					'position',
					['bottom', 'center', 'left', 'right', 'top', 'position']
				],
				['repeat', ['repeat', 'no']],
				['attach', ['fixed', 'local', 'scroll']],
				['image', ['none', 'gradient', 'linear', 'radial', 'conic']],
				['clip', ['clip']],
				['origin', ['origin']],
				['blend', ['blend']],
				['opacity', ['opacity']]
			]),
			arbitraryImage: true,
			arbitraryPosition: true,
			fallback: 'color'
		},
		border: {
			keywords: categoryMap([
				[
					'style',
					['solid', 'dashed', 'dotted', 'double', 'hidden', 'none']
				],
				['color', COLOR_KEYWORDS],
				['collapse', ['collapse', 'separate']],
				['opacity', ['opacity']]
			]),
			// `border-spacing-x`/`-y` compose into the single `border-spacing`
			// property, so they're keyed per axis rather than lumped together;
			// each side introduces its own width/color sub-properties.
			nested: new Map<string, PrefixSpec>([
				['spacing', axisSpec],
				...SIDES.map((side): [string, PrefixSpec] => [
					side,
					borderSideSpec
				])
			]),
			short: 'width',
			long: 'color',
			namedColors: true,
			fallback: 'color'
		},
		ring: {
			keywords: categoryMap([
				['inset', ['inset']],
				['color', COLOR_KEYWORDS],
				['opacity', ['opacity']]
			]),
			nested: new Map([['offset', offsetSpec]]),
			short: 'width',
			long: 'color',
			namedColors: true,
			fallback: 'color'
		},
		outline: {
			keywords: categoryMap([
				[
					'style',
					['none', 'dashed', 'dotted', 'double', 'solid', 'hidden']
				],
				['offset', ['offset']],
				['color', COLOR_KEYWORDS]
			]),
			short: 'width',
			long: 'color',
			namedColors: true,
			fallback: 'color'
		},
		divide: {
			keywords: categoryMap([
				[
					'style',
					['solid', 'dashed', 'dotted', 'double', 'hidden', 'none']
				],
				['color', COLOR_KEYWORDS],
				['width-x', ['x']],
				['width-y', ['y']],
				['opacity', ['opacity']]
			]),
			reverseComposes: true,
			long: 'color',
			fallback: 'color'
		},
		decoration: {
			keywords: categoryMap([
				['style', ['solid', 'double', 'dotted', 'dashed', 'wavy']],
				// Tailwind v3's box-decoration-break spelling (v4 renamed these
				// to `box-decoration-*`) — an unrelated property that would
				// otherwise fall into the thickness bucket and collide with
				// `decoration-2`.
				['break', ['clone', 'slice']],
				['color', COLOR_KEYWORDS],
				['thickness', ['from', 'auto']]
			]),
			// An untyped variable is the narrower property here:
			// `decoration-(--x)` is a thickness, not a color.
			variable: 'thickness',
			short: 'thickness',
			long: 'color',
			namedColors: true,
			fallback: 'color'
		},
		stroke: {
			// `stroke-none` sets the `stroke` color property to `none`,
			// unlike `border-none`/`outline-none`/etc, which are a
			// `style` keyword — so it joins `COLOR_KEYWORDS` here
			// rather than falling to the `width` bucket.
			keywords: categoryMap([['color', [...COLOR_KEYWORDS, 'none']]]),
			short: 'width',
			long: 'color',
			namedColors: true,
			fallback: 'color'
		},
		shadow: {
			keywords: categoryMap([
				['color', COLOR_KEYWORDS],
				['box', [...SIZE_KEYWORDS, 'none', 'inner']]
			]),
			// `shadow-(--x)` is the shadow itself; a color needs `color:`.
			variable: 'box',
			short: 'box',
			long: 'color',
			namedColors: true,
			fallback: 'color'
		},
		mask: {
			keywords: categoryMap([
				['composite', ['add', 'subtract', 'intersect', 'exclude']],
				['mode', ['alpha', 'luminance', 'match']],
				// `mask-position-*`/`mask-size-*` join their keyword forms, the
				// same way the `bg` spec above pairs them.
				[
					'position',
					['center', 'top', 'bottom', 'left', 'right', 'position']
				],
				['size', ['auto', 'cover', 'contain', 'size']],
				['repeat', ['repeat']],
				['image', ['none']]
			]),
			// `mask-[url(/a.svg)]` is a mask-image, like the `bg` equivalent,
			// and so is an untyped `mask-(--x)`.
			arbitraryImage: true,
			variable: 'image',
			nested: new Map([
				['linear', maskAngleStopSpec],
				['conic', maskAngleStopSpec],
				['radial', maskRadialSpec],
				['t', maskDirectionSpec],
				['r', maskDirectionSpec],
				['b', maskDirectionSpec],
				['l', maskDirectionSpec],
				['x', maskDirectionSpec],
				['y', maskDirectionSpec],
				['clip', unifiedSpec],
				['origin', unifiedSpec],
				['type', unifiedSpec],
				['no', maskNoSpec]
			]),
			fallback: 'other'
		},
		fill: colorSpec,
		accent: colorSpec,
		caret: colorSpec,
		placeholder: {
			keywords: categoryMap([['opacity', ['opacity']]]),
			short: 'color',
			long: 'color',
			fallback: 'color'
		},
		from: gradientStopSpec,
		via: gradientStopSpec,
		to: gradientStopSpec,
		// `table-auto`/`table-fixed` are `table-layout`;
		// every other `table-*` (`table-cell`, `table-row`,
		// `table-header-group`, …) is a `display` value.
		table: {
			keywords: categoryMap([['layout', ['auto', 'fixed']]]),
			fallback: 'display'
		},
		content: {
			keywords: categoryMap([
				[
					'align',
					[
						'center',
						'start',
						'end',
						'between',
						'around',
						'evenly',
						'normal',
						'stretch',
						'baseline'
					]
				]
			]),
			fallback: 'prop'
		},
		flex: {
			keywords: categoryMap([
				['direction', ['row', 'col']],
				['wrap', ['wrap', 'nowrap']]
			]),
			// Tailwind v3's `flex-grow-*`/`flex-shrink-*`/`flex-basis-*`
			// spellings are three independent properties — and each is the very
			// same property as the standalone `grow`/`shrink`/`basis` utility,
			// which the overlap nodes below reunite them with. Without them all
			// three would share the `flex` sizing category, so
			// `flex-grow-0 flex-shrink-0` would read as a conflict.
			nested: new Map([
				['grow', unifiedSpec],
				['shrink', unifiedSpec],
				['basis', unifiedSpec]
			]),
			fallback: 'flex'
		},
		font: {
			keywords: categoryMap([
				[
					'weight',
					[
						'thin',
						'extralight',
						'light',
						'normal',
						'medium',
						'semibold',
						'bold',
						'extrabold',
						'black'
					]
				]
			]),
			// `font-stretch-*` (`font-stretch-condensed`, `font-stretch-50%`,
			// …) and `font-features-*` (font-feature-settings) are each their
			// own font sub-property, distinct from weight and family and from
			// each other.
			nested: new Map([
				['stretch', unifiedSpec],
				['features', unifiedSpec]
			]),
			// `font-(--x)` is a weight; a family needs `family-name:`.
			variable: 'weight',
			fallback: 'family'
		},
		grid: {
			keywords: selfMap(['cols', 'rows', 'flow']),
			fallback: 'other'
		},
		auto: { keywords: selfMap(['cols', 'rows']), fallback: 'other' },
		object: {
			keywords: categoryMap([
				['fit', ['contain', 'cover', 'fill', 'none', 'scale']],
				['position', ['bottom', 'center', 'left', 'right', 'top']]
			]),
			// `object-fit` is keyword-only, so every other value — arbitrary or
			// a multi-word keyword pair like `object-left-top` — is an
			// object-position.
			fallback: 'position'
		},
		list: {
			keywords: categoryMap([
				['position', ['inside', 'outside']],
				['image', ['image']],
				// `list-item` is a `display` value, not a list-style-type like
				// every other bare `list-*` keyword.
				['display', ['item']]
			]),
			fallback: 'type'
		},
		place: {
			keywords: selfMap(['items', 'content', 'self']),
			fallback: 'other'
		},
		justify: { keywords: selfMap(['items', 'self']), fallback: 'content' },
		items: unifiedSpec,
		self: unifiedSpec,
		inline: inlineSpec,
		block: unifiedSpec,
		col: gridLineSpec,
		row: gridLineSpec,
		min: sizeBoundSpec,
		max: sizeBoundSpec,
		rounded: { keywords: selfMap(CORNERS), fallback: 'all' },
		backdrop: {
			keywords: selfMap([
				'blur',
				'brightness',
				'contrast',
				'grayscale',
				'hue',
				'invert',
				'opacity',
				'saturate',
				'sepia'
			]),
			fallback: 'other'
		},
		scroll: {
			keywords: categoryMap([
				['behavior', ['smooth', 'auto']],
				...SPACING_OVERLAP_NODES.map((side) => [side, [side]] as const)
			]),
			fallback: 'other'
		},
		scrollbar: {
			keywords: categoryMap([['w', ['auto', 'thin', 'none']]]),
			nested: new Map([
				['thumb', colorSpec],
				['track', colorSpec],
				['gutter', unifiedSpec]
			]),
			fallback: 'other'
		},
		snap: {
			keywords: categoryMap([
				['axis', ['x', 'y', 'both', 'none']],
				['strict', ['mandatory', 'proximity']],
				['align', ['start', 'center', 'end', 'align']],
				['stop', ['normal', 'always']]
			]),
			fallback: 'other'
		},
		break: {
			keywords: categoryMap([
				// `break-words` sets `overflow-wrap` while `-all`/`-keep` set
				// `word-break` and `-normal` both, but they share one category
				// as tailwind-merge's `break` group does, so a merge keeping
				// only the last one is reported.
				['word', ['normal', 'words', 'all', 'keep']],
				['before', ['before']],
				['after', ['after']],
				['inside', ['inside']]
			]),
			fallback: 'other'
		},
		touch: {
			keywords: categoryMap([
				['base', ['auto', 'none', 'manipulation']],
				['pinch', ['pinch']]
			]),
			nested: new Map([['pan', panSpec]]),
			fallback: 'base'
		},
		transform: transformSpec,
		transition: transitionSpec,
		mix: mixSpec,
		perspective: perspectiveSpec,
		ease: unifiedSpec,
		origin: unifiedSpec,
		cursor: unifiedSpec,
		align: unifiedSpec,
		whitespace: unifiedSpec,
		wrap: unifiedSpec,
		scheme: unifiedSpec,
		drop: dropShadowSpec,
		line: lineSpec,
		gap: axisSpec,
		space: spaceSpec,
		translate: translateSpec,
		scale: scaleSpec,
		skew: axisSpec,
		rotate: axisSpec,
		inset: insetSpec,
		overflow: axisSpec,
		overscroll: axisSpec
	})
);

const OVERLAP_COVERS: ReadonlyMap<string, ReadonlyArray<string>> = new Map<
	string,
	ReadonlyArray<string>
>([
	['size', ['w', 'h']],
	...sideOverlapCovers('m'),
	...sideOverlapCovers('p'),
	...sideOverlapCovers('scroll-m'),
	...sideOverlapCovers('scroll-p'),
	[
		'inset',
		[
			'inset-x',
			'inset-y',
			'inset-bs',
			'inset-be',
			'top',
			'right',
			'bottom',
			'left',
			'start',
			'end'
		]
	],
	['inset-x', ['right', 'left', 'start', 'end']],
	['inset-y', ['top', 'bottom', 'inset-bs', 'inset-be']],
	axisOverlapCovers('gap'),
	axisOverlapCovers('overflow'),
	axisOverlapCovers('overscroll'),
	axisOverlapCovers('translate'),
	// `translate-none` resets every axis, including `z` — which the bare
	// `translate` shorthand above does not reach.
	[
		'translate-none',
		['translate', 'translate-x', 'translate-y', 'translate-z']
	],
	axisOverlapCovers('border-spacing'),
	['rounded', CORNERS.map((corner) => `rounded-${corner}`)],
	['rounded-t', ['rounded-tl', 'rounded-tr']],
	['rounded-r', ['rounded-tr', 'rounded-br']],
	['rounded-b', ['rounded-bl', 'rounded-br']],
	['rounded-l', ['rounded-tl', 'rounded-bl']],
	['rounded-s', ['rounded-ss', 'rounded-es']],
	['rounded-e', ['rounded-se', 'rounded-ee']],
	['border-w', SIDES.map((side) => `border-w-${side}`)],
	['border-w-x', INLINE_SIDES.map((side) => `border-w-${side}`)],
	['border-w-y', BLOCK_SIDES.map((side) => `border-w-${side}`)],
	['border-color', SIDES.map((side) => `border-color-${side}`)],
	['border-color-x', INLINE_SIDES.map((side) => `border-color-${side}`)],
	['border-color-y', BLOCK_SIDES.map((side) => `border-color-${side}`)],
	['touch', ['touch-x', 'touch-y', 'touch-pz']],
	// Only a modifier-bearing font size reaches `leading` — a plain one reads
	// its line-height through `--tw-leading`, which `leading-*` sets, so the
	// two compose (`text-sm leading-6`), while a `/leading` modifier sets the
	// line-height directly (see `getConflictKey`).
	['text-size', ['text-size-leading']],
	['text-size-leading', ['leading']],
	// `flex-1`/`flex-auto`/`flex-none` set flex-grow, flex-shrink, and
	// flex-basis at once.
	['flex-sizing', ['grow', 'shrink', 'basis']],
	// `truncate` sets overflow (both axes), text-overflow, and white-space.
	[
		'truncate',
		['overflow', 'overflow-x', 'overflow-y', 'text-overflow', 'whitespace']
	],
	// `line-clamp-*` sets `display` (to `-webkit-box`) and `overflow` (to
	// `hidden`) unconditionally — unlike `truncate`, it doesn't set
	// `text-overflow`/`white-space`, and it reaches every display keyword, the
	// hyphenated ones included (see `DISPLAY_OVERLAP_NODES`).
	[
		'line-clamp',
		[
			...DISPLAY_OVERLAP_NODES.values(),
			'overflow',
			'overflow-x',
			'overflow-y'
		]
	],
	// Naming a container also sets its type, so it conflicts with a plain,
	// unnamed `container-type` utility too.
	['container-named', ['container-type']],
	// `normal-nums` resets the whole font-variant-numeric property, so it
	// conflicts with every other value — but a figure/spacing/fraction style
	// doesn't conflict with a style from a different one of those three.
	[
		'fvn-normal',
		[
			'fvn-ordinal',
			'fvn-slashed-zero',
			'fvn-figure',
			'fvn-spacing',
			'fvn-fraction'
		]
	]
]);

const OVERLAP_NEIGHBORS = buildOverlapNeighborsMap();

const SEGMENT_OVERLAP_HANDLERS: ReadonlyMap<
	string,
	(category: string) => string | null
> = new Map([
	['rounded', getRoundedOverlapNode],
	['border', getBorderOverlapNode]
]);

const resolveExclusiveGroups = (
	option: ExclusiveGroupsOption
): ReadonlyArray<ReadonlyArray<string>> => {
	if (option === true) {
		return TAILWIND_EXCLUSIVE_GROUPS;
	}

	if (Array.isArray(option)) {
		return option;
	}

	return [];
};

// A lookup from each grouped utility to a stable per-group id, so tokens in the
// same exclusive group share a conflict key. Empty when grouping is disabled,
// in which case getConflictKey behaves exactly as before.
export const buildExclusiveGroupMap = (
	ruleName: string,
	option: ExclusiveGroupsOption
): ReadonlyMap<string, string> => {
	const map = new Map<string, string>();

	for (const [index, group] of resolveExclusiveGroups(option).entries()) {
		const groupId = String(index);

		for (const token of group) {
			const firstGroupId = map.get(token);

			// A utility in two groups has no coherent meaning — which group's
			// id should its conflict key use? — so it's rejected outright
			// rather than silently resolved (last group wins).
			if (firstGroupId !== undefined) {
				throw new Error(
					`slot-variants/${ruleName}: "exclusiveGroups" lists "${token}" in more than one group (groups ${firstGroupId} and ${groupId}) — remove it from all but one.`
				);
			}

			map.set(token, groupId);
		}
	}

	return map;
};

// A bracketed CSS named color (`[red]`, `[rebeccapurple]/50`). Any other bare
// word (`[large]`, `[thin]`) isn't one.
const isNamedColorValue = (segment: string): boolean => {
	const word = BRACKETED_WORD.exec(segment)?.[1];

	return word !== undefined && CSS_NAMED_COLORS.has(word.toLowerCase());
};

// Detects an arbitrary color value (`text-[#f00]`, `bg-[rgb(0,0,0)]`,
// `text-[color:var(--x)]`, `text-[red]`) so it classifies as a color rather
// than falling into the size/width bucket. A bracketed length (`text-[16px]`)
// or otherwise un-hinted value is left alone.
const isArbitraryColorValue = (segment: string): boolean => {
	if (!segment.startsWith('[')) {
		return false;
	}

	const inner = segment.slice(1);

	if (inner.startsWith('#') || inner.startsWith('color:')) {
		return true;
	}

	return (
		isNamedColorValue(segment) ||
		COLOR_FUNCTIONS.some((fn) => inner.startsWith(`${fn}(`))
	);
};

// Detects an arbitrary image value (`bg-[url(/hero.png)]`,
// `bg-[image:var(--x)]`, `bg-[linear-gradient(...)]`) so it classifies as an
// image on prefixes that opt in via `arbitraryImage`.
const isArbitraryImageValue = (segment: string): boolean =>
	segment.startsWith('[url(') ||
	segment.startsWith('[image:') ||
	/^\[(?:repeating-)?(?:linear|radial|conic)-gradient\(/.test(segment);

const specCategories = (spec: PrefixSpec): ReadonlySet<string> =>
	getOrCreate(specCategoryCache, spec, () => {
		const categories = new Set<string>(spec.keywords.values());

		if (spec.short !== undefined) {
			categories.add(spec.short);
		}

		if (spec.long !== undefined) {
			categories.add(spec.long);
		}

		categories.add(spec.fallback);

		return categories;
	});

// Parses `[type:value]`, `(type:--var)`, `[value]` and `(--var)`, returning
// undefined for a value that isn't arbitrary at all. A colon that isn't a type
// hint (`[url(data:image/png)]`) reads as untyped. A lone `[var(--x)]` is what
// Tailwind expands `(--x)` into, so it counts as the shorthand.
const parseArbitraryValue = (segment: string): ArbitraryValue | undefined => {
	const variable =
		segment.startsWith('(') || BRACKETED_VARIABLE.test(segment);

	if (!variable && !segment.startsWith('[')) {
		return undefined;
	}

	const inner = segment.slice(1, -1);
	const colonIndex = inner.indexOf(':');

	if (colonIndex === -1) {
		return { hint: null, variable };
	}

	const hint = inner.slice(0, colonIndex);

	if (/^[a-z-]+$/.test(hint)) {
		return { hint, variable };
	}

	return { hint: null, variable };
};

// The spec's own name for the property a type hint names, or undefined when the
// prefix has no such property.
const hintedCategory = (spec: PrefixSpec, hint: string): string | undefined => {
	const candidates = HINT_CATEGORIES.get(hint);

	if (candidates === undefined) {
		return undefined;
	}

	const categories = specCategories(spec);

	return candidates.find((candidate) => categories.has(candidate));
};

// Strips a trailing top-level `/opacity` or `/leading` modifier (`white/50`,
// `lg/6`) before a keyword lookup, so the modifier doesn't shadow the exact
// keyword match (`text-white/50` should still resolve `white` to `color`).
const withoutModifier = (segment: string): string =>
	splitOutsideBrackets(segment, '/')[0];

// A bracketed bare number (`font-[550]`), which names no CSS unit and so can
// only be a unitless property — a weight, on the prefixes that have one.
const isBareNumberValue = (segment: string): boolean =>
	/^\[\d+(?:\.\d+)?\]$/.test(segment);

// An untyped CSS-variable shorthand takes the prefix's widest value type —
// `text-(--x)` is a color, the same bucket a multi-segment value lands in, not
// the `size` its single segment would suggest.
const variableCategory = (spec: PrefixSpec): string =>
	spec.variable ?? spec.long ?? spec.fallback;

// The category an arbitrary value names on its own: from a type hint, from the
// CSS-variable shorthand rule above, or from a bare number, which carries no
// unit and so is a weight on the prefixes that have one (`font-[550]`).
// Undefined when the value isn't arbitrary, or names nothing this prefix has —
// a bracketed untyped value then keeps the segment-count heuristic, where
// `text-[16px]` really is a size.
const arbitraryCategory = (
	spec: PrefixSpec,
	segment: string
): string | undefined => {
	const arbitrary = parseArbitraryValue(segment);

	if (arbitrary === undefined) {
		return undefined;
	}

	if (arbitrary.hint !== null) {
		return hintedCategory(spec, arbitrary.hint);
	}

	if (arbitrary.variable) {
		return variableCategory(spec);
	}

	if (isBareNumberValue(segment) && specCategories(spec).has('weight')) {
		return 'weight';
	}

	return undefined;
};

const baseCategory = (
	spec: PrefixSpec,
	value: ReadonlyArray<string>,
	head: string
): string => {
	const unmodified = withoutModifier(head);
	const keyworded = spec.keywords.get(unmodified);

	if (keyworded !== undefined) {
		return keyworded;
	}

	if (spec.arbitraryImage === true && isArbitraryImageValue(head)) {
		return 'image';
	}

	// Tailwind reads an untyped length, percentage or position keyword as a
	// background position, and only what's left as a color.
	if (spec.arbitraryPosition === true && BRACKETED_POSITION.test(head)) {
		return 'position';
	}

	// A color-capable prefix keys an arbitrary color to `color` regardless of
	// segment count, so `text-[#f00]` groups with `text-red-500` and not
	// `text-sm`.
	if (spec.long === 'color' && isArbitraryColorValue(head)) {
		return 'color';
	}

	const arbitrary = arbitraryCategory(spec, unmodified);

	if (arbitrary !== undefined) {
		return arbitrary;
	}

	if (
		spec.namedColors === true &&
		value.length === 1 &&
		/^[a-z]+$/.test(unmodified)
	) {
		return 'color';
	}

	if (value.length === 1 && spec.short !== undefined) {
		return spec.short;
	}

	if (value.length >= 2 && spec.long !== undefined) {
		return spec.long;
	}

	return spec.fallback;
};

const categorizeWithSpec = (
	spec: PrefixSpec,
	value: ReadonlyArray<string>
): string => {
	const [head = ''] = value;

	// A nested keyword introduces its own sub-property, classified from the
	// remaining segments (`ring-offset-2` → `offset-width`,
	// `ring-offset-red-500` → `offset-color`).
	const nested = spec.nested?.get(head);

	if (nested) {
		if (nested.flattensIntoParent === true) {
			return categorizeWithSpec(nested, value.slice(1));
		}

		return `${head}-${categorizeWithSpec(nested, value.slice(1))}`;
	}

	const category = baseCategory(spec, value, head);

	// A composing `reverse` flag (`space-x-reverse`) sits alongside the width,
	// so it gets a distinct — but still axis-aware — category from `space-x-2`.
	if (spec.reverseComposes && value[value.length - 1] === 'reverse') {
		return `${category}-reverse`;
	}

	return category;
};

// Whether a hyphenated token's first segment names a Tailwind utility family
// at all — the families `categorize` knows how to group.
const isTailwindFamily = (firstSegment: string): boolean =>
	PREFIX_SPECS.has(firstSegment) ||
	SINGLE_PROPERTY_PREFIXES.has(firstSegment) ||
	DASH_COUNT_PREFIXES.has(firstSegment);

// The property category for a token's value (the segments after the first):
// one for every value of a single-property family, and the dash count as a
// string for a family whose dash count picks the property.
const categorize = (
	firstSegment: string,
	value: ReadonlyArray<string>
): string => {
	const spec = PREFIX_SPECS.get(firstSegment);

	if (spec) {
		return categorizeWithSpec(spec, value);
	}

	if (DASH_COUNT_PREFIXES.has(firstSegment)) {
		return String(value.length);
	}

	return 'value';
};

export const overlapNeighbors = (node: string): ReadonlyArray<string> => {
	const neighbors = OVERLAP_NEIGHBORS.get(node);

	/* c8 ignore next 3 -- every getOverlapNode node is in the covers table */
	if (neighbors === undefined) {
		return EMPTY_NODE_LIST;
	}

	return neighbors;
};

// The overlap node for a token's conflict group, or null when the token takes
// part in no shorthand/longhand relation.
const getOverlapNode = (segment: string, category: string): string | null => {
	if (SEGMENT_OVERLAP_NODES.has(segment)) {
		return segment;
	}

	const categoryNode = CATEGORY_OVERLAP_NODES.get(segment)?.get(category);

	if (categoryNode !== undefined) {
		return categoryNode;
	}

	const handler = SEGMENT_OVERLAP_HANDLERS.get(segment);

	if (handler) {
		return handler(category);
	}

	if (AXIS_OVERLAP_PREFIXES.has(segment)) {
		return getAxisOverlapNode(segment, category);
	}

	return null;
};

// The `prefix` option in the form `getConflictKey` wants it. Tailwind v3 writes
// it with the trailing `-` it prepends to every class (`prefix: 'tw-'`), but a
// config that leaves the dash out means the same thing, so it's added back.
export const normalizePrefix = (option: string | undefined): string => {
	if (option === undefined) {
		return '';
	}

	if (option.endsWith('-')) {
		return option;
	}

	return `${option}-`;
};

// The index of the quote closing the string `text` opens at `start`, past any
// escaped character, or the text's end when the string is left open.
const skipQuoted = (text: string, start: number): number => {
	const quote = text.charAt(start);
	let index = start + 1;

	while (index < text.length && text.charAt(index) !== quote) {
		if (text.charAt(index) === '\\') {
			index += 1;
		}

		index += 1;
	}

	return index;
};

// Splits `text` on `separator` characters that sit outside square brackets or
// parens, so arbitrary values keep their content intact as a single segment —
// `[calc(100%-2rem)]` isn't split on its inner dash, `[url(data:image/png)]`
// isn't split on its inner colon, and a Tailwind v4 CSS-variable shorthand
// like `w-(--my-var)` isn't split on the dash inside the variable name. A
// bracket in a quoted string or escaped with `\` counts for none, and a
// closing one with none open is passed over.
const splitOutsideBrackets = (text: string, separator: string): Segments => {
	// Starts as the whole text; each top-level separator cuts the last segment
	// in two.
	const segments: Segments = [text];
	let depth = 0;
	let start = 0;

	for (let index = 0; index < text.length; index += 1) {
		const char = text.charAt(index);

		if (char === '\\') {
			index += 1;
		} else if (char === "'" || char === '"') {
			index = skipQuoted(text, index);
		} else if (char === '[' || char === '(') {
			depth += 1;
		} else if ((char === ']' || char === ')') && depth > 0) {
			depth -= 1;
		} else if (char === separator && depth === 0) {
			segments[segments.length - 1] = text.slice(start, index);
			start = index + 1;
			segments.push(text.slice(start));
		}
	}

	return segments;
};

const isOrderSensitiveVariant = (variant: string): boolean =>
	variant.startsWith('[') || ORDER_SENSITIVE_VARIANTS.has(variant);

// Sorts each run of variants between order-sensitive ones, which stay in place.
const sortVariants = (variants: ReadonlyArray<string>): string[] => {
	const sorted: string[] = [];
	let run: string[] = [];

	for (const variant of variants) {
		if (isOrderSensitiveVariant(variant)) {
			sorted.push(...run.sort(), variant);
			run = [];
		} else {
			run.push(variant);
		}
	}

	sorted.push(...run.sort());

	return sorted;
};

// Splits a token into its variant prefix and utility on the top-level colons.
// Variant segments are sorted so stacked variants in any order
// (`hover:focus:w-2` vs `focus:hover:w-2`) share one canonical prefix, except
// around order-sensitive ones — the prefix only ever feeds the conflict key,
// never a report message.
const splitVariantPrefix = (
	token: string
): { variantPrefix: string; utility: string } => {
	const [first, ...rest] = splitOutsideBrackets(token, ':');
	const utility = rest.pop();

	// A single segment is the utility alone, with no variants.
	if (utility === undefined) {
		return { variantPrefix: '', utility: first };
	}

	return { variantPrefix: sortVariants([first, ...rest]).join(':'), utility };
};

// `@container`/`@container-normal`/`@container-size` all set one property
// (`container-type`), so they conflict directly regardless of keyword — unlike
// every other prefix here, they don't split into further categories. A `/name`
// suffix on any of the three additionally names the container
// (`container-named`), which still conflicts with a plain, unnamed
// `container-type` utility since naming also sets the type (see
// `OVERLAP_COVERS`); different names aren't distinguished from each other,
// matching tailwind-merge's own `container-named` classGroupId. This bypasses
// the regular dash-segment parsing entirely because `@container`/
// `@container/name` have no top-level `-` while `@container-size/name` does —
// too inconsistent for the normal `firstSegment` model.
const getContainerConflictKey = (
	bare: string,
	variantPrefix: string
): ConflictKeyInfo | null => {
	if (
		bare !== CONTAINER_TYPE_PREFIX &&
		!bare.startsWith(`${CONTAINER_TYPE_PREFIX}-`) &&
		!bare.startsWith(`${CONTAINER_TYPE_PREFIX}/`)
	) {
		return null;
	}

	// A named container (`@container/main`) and an unnamed one never overlap.
	let kind = 'type';

	if (splitOutsideBrackets(bare, '/').length > 1) {
		kind = 'named';
	}

	return {
		key: `${variantPrefix}|container|${kind}`,
		variantPrefix,
		overlap: `container-${kind}`
	};
};

// An arbitrary property (`[mask-type:alpha]`, `[--x:1]`) sets exactly the CSS
// property it names, so two of them conflict when they name the same one.
// Null for anything else.
const getArbitraryPropertyKey = (
	bare: string,
	variantPrefix: string
): ConflictKeyInfo | null => {
	if (!bare.startsWith('[') || !bare.endsWith(']')) {
		return null;
	}

	const colonIndex = bare.indexOf(':');

	if (colonIndex === -1) {
		return null;
	}

	const property = bare.slice(1, colonIndex);

	if (!ARBITRARY_PROPERTY_NAME.test(property)) {
		return null;
	}

	return {
		key: `${variantPrefix}|[${property}]`,
		variantPrefix,
		overlap: null
	};
};

// The utility a token names, with its variant prefix split off and every marker
// stripped: the `!` important marker — trailing (Tailwind v4 `w-200!`) or
// leading (Tailwind v3 `!w-200`) — the negative `-`, and a configured Tailwind
// v3 `prefix`, which sits after the negative marker (`-tw-mt-2`). Null when a
// prefix is configured and the token lacks it, since it's then one of the
// project's own class names rather than a utility — without stripping, `tw`
// would be the namespace and the dash count the category, so every two-segment
// utility would collide with every other.
const splitUtility = (
	token: string,
	prefix: string
): { variantPrefix: string; bare: string } | null => {
	let stripped = token;

	if (token.endsWith('!')) {
		stripped = token.slice(0, -1);
	}

	const { variantPrefix, utility } = splitVariantPrefix(stripped);
	let bare = utility;

	if (bare.startsWith('!')) {
		bare = bare.slice(1);
	}

	if (bare.startsWith('-')) {
		bare = bare.slice(1);
	}

	if (prefix !== '') {
		if (!bare.startsWith(prefix)) {
			return null;
		}

		bare = bare.slice(prefix.length);
	}

	return { variantPrefix, bare };
};

// `text-lg/6` sets both font-size and line-height, so it also conflicts with a
// bare `leading-*` — but plain `text-lg` (no modifier) doesn't. The two get
// distinct keys so a plain and a modifier-bearing font-size never share a group
// by mistake; the `text-size`/`text-size-leading` overlap nodes reunite them
// whenever both are actually present (see `OVERLAP_COVERS`). Null when this
// isn't a modifier-bearing font size.
const getFontSizeLeadingKey = (
	firstSegment: string,
	category: string,
	value: ReadonlyArray<string>,
	variantPrefix: string
): ConflictKeyInfo | null => {
	if (firstSegment !== 'text' || category !== 'size') {
		return null;
	}

	/* c8 ignore next -- value is non-empty, a bare utility's included */
	const lastValueSegment = value[value.length - 1] ?? '';

	if (splitOutsideBrackets(lastValueSegment, '/').length < 2) {
		return null;
	}

	return {
		key: `${variantPrefix}|text|size-leading`,
		variantPrefix,
		overlap: 'text-size-leading'
	};
};

// Returns null for tokens that don't look like a namespaced utility — single
// words (`flex`), purely-prefixed (`-`), or anything without a top-level `-`
// after the optional leading negative marker.
const computeConflictKey = (
	token: string,
	{ exclusiveGroups, prefix }: ConflictOptions
): ConflictKeyInfo | null => {
	const split = splitUtility(token, prefix);

	if (split === null) {
		return null;
	}

	const { variantPrefix, bare } = split;

	// Matched on the full, un-split string — many of these words contain a
	// `-` themselves (`inline-block`, `table-caption`, `diagonal-fractions`),
	// so this has to run before the dash-split below, not inside its
	// `value.length === 0` branch (which would miss every hyphenated one).
	const ownKeyOverlap = SINGLE_WORD_OVERLAP_NODES.get(bare);
	// A hyphenated display keyword takes only the node, and keeps the key its
	// dashed family gives it further down.
	const wordOverlap = ownKeyOverlap ?? DISPLAY_OVERLAP_NODES.get(bare);

	// Takes precedence — can unify utilities the heuristic can't (single words,
	// or hyphenated siblings that don't share a prefix). The overlap node
	// survives the group key, so a grouped utility keeps the always-on
	// shorthand bridges it has without the option: `flex` shares the group key
	// with every other `display` value *and* still conflicts with
	// `line-clamp-3`, which sets `display` itself.
	const groupId = exclusiveGroups.get(bare);

	if (groupId !== undefined) {
		return {
			key: `${variantPrefix}|#${groupId}`,
			variantPrefix,
			overlap: wordOverlap ?? null
		};
	}

	const containerInfo = getContainerConflictKey(bare, variantPrefix);

	if (containerInfo !== null) {
		return containerInfo;
	}

	if (ownKeyOverlap !== undefined) {
		return {
			key: `${variantPrefix}|${ownKeyOverlap}`,
			variantPrefix,
			overlap: ownKeyOverlap
		};
	}

	const arbitraryProperty = getArbitraryPropertyKey(bare, variantPrefix);

	if (arbitraryProperty !== null) {
		return arbitraryProperty;
	}

	const [firstSegment, ...rest] = splitOutsideBrackets(bare, '-');
	let value: ReadonlyArray<string> = rest;

	// A bare single-word utility (`rounded`, `border`) keys off the
	// representative value `BARE_UTILITIES` gives it. A single word that names
	// no family is every project class name that reaches here.
	if (rest.length === 0) {
		const bareValue = BARE_UTILITIES.get(firstSegment);

		if (bareValue === undefined) {
			return null;
		}

		value = bareValue;
	}

	// A project class (`btn-primary`, `card-body`) shares a prefix with its
	// siblings, but nothing says they set the same property. A display
	// keyword of no family (`flow-root`) still sets `display`.
	if (!isTailwindFamily(firstSegment)) {
		if (wordOverlap === undefined) {
			return null;
		}

		return {
			key: `${variantPrefix}|${bare}`,
			variantPrefix,
			overlap: wordOverlap
		};
	}

	// Tokens collide when they share a first segment and resolve to the same
	// property category (see `categorize`): `text-sm` (size) and `text-red-500`
	// (color) don't, while `text-red-500` and `text-blue-500` do.
	const category = categorize(firstSegment, value);
	const fontSizeLeading = getFontSizeLeadingKey(
		firstSegment,
		category,
		value,
		variantPrefix
	);

	if (fontSizeLeading !== null) {
		return fontSizeLeading;
	}

	return {
		key: `${variantPrefix}|${firstSegment}|${category}`,
		variantPrefix,
		overlap: wordOverlap ?? getOverlapNode(firstSegment, category)
	};
};

// A token's key depends only on the options, which are shared by every file
// linted with them, so each token is worked out once per options.
export const getConflictKey = (
	token: string,
	options: ConflictOptions
): ConflictKeyInfo | null =>
	getOrCreate(options.conflictKeys, token, () =>
		computeConflictKey(token, options)
	);

// The pairwise form of the grouping `no-conflicting-classes` does over whole
// token sets: two tokens collide when they share a conflict key, or when their
// overlap nodes are the same or adjacent in the covers relation (`p` vs `px`).
// Tokens under different variant prefixes never collide.
export const areConflictingKeys = (
	a: ConflictKeyInfo,
	b: ConflictKeyInfo
): boolean => {
	if (a.key === b.key) {
		return true;
	}

	if (a.variantPrefix !== b.variantPrefix) {
		return false;
	}

	if (a.overlap === null || b.overlap === null) {
		return false;
	}

	if (a.overlap === b.overlap) {
		return true;
	}

	return overlapNeighbors(a.overlap).includes(b.overlap);
};
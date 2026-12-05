# Shared UI foundations — ui.controls.v1

The host owns the common controls used by its screens and integrated add-ons.
Native HTML keeps form values, validation, submission and platform behavior;
the shared implementation adds consistent styling, field feedback, search,
comboboxes, tab navigation and modal focus. Domain code owns records, query
semantics, save policy, authorization and specialized layouts.

This preserves the original reusable-UI direction. A new skin overrides semantic
tokens; it does not copy keyboard or lifecycle code. Classic and Moonlit are
the built-in themes: the DM sets the site default (a revisioned campaign
setting) and each browser may pick its own in Settings → Appearance. External
theme-package registration is a separate feature and is not required to style
these controls.

## Researched choices

Reviewed September 16, 2026. These are design decisions derived from the sources,
not a claim that automated tests establish full WCAG conformance.

| Element or combination | Decision and reason | Primary guidance |
| --- | --- | --- |
| Text, number, password, file, range and multiline fields | Keep native input types, names, autocomplete, bounds and required semantics. Associate a visible label separately from help/error text. Do not implement generic numeric bounds in presentation. | [WAI field labels](https://www.w3.org/WAI/tutorials/forms/labels/), [notifications](https://www.w3.org/WAI/tutorials/forms/notifications/) |
| Short single choice | Native select; radios when comparison benefits from seeing every choice. A searchable widget would add unnecessary interaction for a small list. | [GOV.UK select guidance](https://design-system.service.gov.uk/components/select/) |
| Long single choice | Explicitly opted-in editable combobox over a native select. Query text and stored identity are distinct. Arrows navigate enabled matches, Enter commits, Escape/Tab dismiss without changing the value. Text editing keys remain native. | [APG combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/), [USWDS combo box](https://designsystem.digital.gov/components/combo-box/) |
| Choice descriptions and duplicate names | Rows show only the label, plus the value as an identifier when labels repeat, so a long list stays scannable. A plain-text description appears in a fixed details area under the list for the highlighted option; each row still exposes it as its accessible description. | [APG listbox](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/) |
| Multiple choice | Native checkboxes grouped by fieldset/legend; existing native multiple selects remain native. Do not disguise a multi-selection workflow as the single-choice combobox. | [WAI grouping](https://www.w3.org/WAI/tutorials/forms/grouping/), [GOV.UK select guidance](https://design-system.service.gov.uk/components/select/) |
| Search | Native search input with a named clear action. Publish settled IME text once. Search produces results, never a stored selection. Owners choose live filtering or an explicit submit. | [USWDS search](https://designsystem.digital.gov/components/search/) |
| Search + filters + sort | Separate labelled controls in a wrapping row, a result count outside the fields, visible applied filters and an explicit reset. Draft/apply behavior stays with the owning workflow. This composition is our application of the search and form guidance. | [USWDS search](https://designsystem.digital.gov/components/search/), [WAI forms](https://www.w3.org/WAI/tutorials/forms/) |
| Actions and pending work | Native buttons and links retain their semantics. Primary/danger/quiet variants only change appearance. A busy or aria-disabled button stays focusable but cannot trigger another action. The owner supplies a meaningful pending label and owns request cancellation. | [APG button](https://www.w3.org/WAI/ARIA/apg/patterns/button/), [status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) |
| Loading, empty, unavailable, success and error | Routine updates use status; urgent errors use alert. Empty/unavailable explanations remain readable without repeatedly interrupting users. A retry is a real button supplied by the owner. Never move focus just to announce a result count. | [WAI notifications](https://www.w3.org/WAI/tutorials/forms/notifications/), [status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) |
| Tabs | One tab stop, orientation-aware arrows and Home/End; activate through the owner's click behavior. Only opt in when switching is immediate. Slow remote navigation should use links or manual activation, not these automatic tabs. | [APG tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) |
| Dialogs and confirmations | Native showModal supplies the top layer, inert background and normal focus return. Shared Tab containment includes visible controls only. Owners supply a title, close action, initial focus and any dirty/pending close guard. An open combo consumes the first Escape. | [APG dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/), [W3C native dialog technique](https://www.w3.org/WAI/WCAG21/Techniques/html/H102) |
| Skins, focus and responsive layout | Semantic colors, visible focus, wrapping controls and viewport-bounded popups. Default buttons are 40 CSS px high, 44 on coarse pointers; checkbox/radio labels provide the larger target. Support forced colors without animation dependence. | [WCAG contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), [reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) |

## Compact actions

`.ui-action` is the one compact action for headings, toolbars, panels and
rows: a native button or link, 2rem high (the coarse-pointer target on touch),
with the same `data-ui-variant="primary|danger|quiet"` values as form buttons
and `aria-pressed` for toggles. It works in any view, enhanced or not, and an
action inside an enhanced root keeps this look. Feature styles only position
it (margins, a smaller masthead size); they never restyle its colours or
variants. Settings ledgers keep the same compact look for their unclassed
buttons and use the same variant attribute.

## Entity card actions

Collection, party and companion cards use the same `ui-card` wrapper and
`ui-card-action` presentation from the shared stylesheet. The host's
`ui/card-actions.ts` renders the pencil once; entity views supply only the
destination and localized accessible name. Integrated add-ons can use the same
classes in their owned DOM with a native link (or a button for an in-place
operation), an accessible name, and a decorative icon. No host DOM access or
additional interaction controller is needed.

The edit link is a sibling of the main card link, anchored at the upper trailing
corner, with a visible focus ring and a target of at least 44 CSS pixels. It uses
the semantic UI colors in each skin; a localized title supplements its accessible
name. This follows the [native link pattern](https://www.w3.org/WAI/ARIA/apg/patterns/link/)
and [enhanced target-size guidance](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html).
Visibility badges occupy the opposite corner. Artwork and fallback marks reserve
the same media area (3:4 for character collection cards); artwork presence never
selects a smaller card layout.

## Entity artwork

The host's [`ui/artwork.ts`](../../frontend/src/ui/artwork.ts) owns portrait and
emblem loading for all nine entity collections, record articles, the party roster,
companions and the portrait editor. Each view supplies its validated source,
fallback, geometry, attitude treatment and optional accessible label. The native
image uses a fixed wrapper rather than its intrinsic dimensions to size the slot.
Both skins use the same [`artwork.css`](../../frontend/src/ui/artwork.css);
`--ui-artwork-position` selects the crop position, with companions centered.

Empty, loading and unavailable images keep the emblem visible. Loaded images
replace it within the same bounds. A 404, denied read or browser decoding failure
does not change the record, remove media, retry writes or collapse a card.
Replacing the source creates a new native image; an earlier image's completion
cannot change the current result, including when a URL is selected again.
Disconnected completions are retained for the same Lit owner's reconnect. The
editor owns its file and object URLs and renews a revoked preview on reconnect.

This is the host's application of [native image load/error behavior](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/img),
[Lit async directive lifetimes](https://lit.dev/docs/templates/custom-directives/#async-directives)
and [`keyed` element replacement](https://lit.dev/docs/templates/directives/#keyed),
reviewed October 2, 2026. Card/article artwork is decorative because nearby text
names the entity; it follows [WAI decorative-image guidance](https://www.w3.org/WAI/tutorials/images/decorative/).
Editor previews have an explicit localized image name, including the unavailable
state. Fallbacks do not take focus or announce routine loads.

The host renderer is internal. Integrated add-ons continue to own their media
authorization, validated sources and DOM; this does not add an SDK method or
change `ui.controls.v1`. Common image presentation remains in the shared skin.

## Public integration

Declare required capability `ui.controls.v1`. The capability adds no data or
network permission. The checked [TypeScript contract](../../contracts/addons/v3/ui-controls.d.ts)
is:

```ts
interface UIControlsHandle {
  refresh(): void;
  dispose(): void;
}
// Integrated BrowserUIAPI:
enhance(root: HTMLElement): UIControlsHandle;
```

Call `context.ui.enhance(ownRoot)` once for a contribution-owned root. Keep its
handle, call `refresh()` after synchronous DOM/property updates when immediate
focus is needed, and `dispose()` in disconnectedCallback. The host also disposes
handles when their SDK session/generation ends. Do not enhance document.body,
another add-on's subtree or the same root twice. Nested enhanced roots are
independent; parent handles skip them.

The implementation observes child/attribute changes in that root. It does not
replace the owner's original controls or attach data services. Programmatic
`.value` changes need `refresh()`; value properties do not produce DOM mutation
records. Disconnect/reconnect disposes and creates a new handle. Disposal removes
popups, handlers and timers, restores native select/label behavior and retains
native values. It does not provide durable drafts or recover an entire destroyed
domain screen; add-ons that need drafts to survive a forced replacement keep
them themselves, as DM Tools does.

A minimal composition (all dynamic strings must use textContent/DOM APIs):

```html
<form>
  <div data-ui-toolbar>
    <div data-ui-field data-ui-key="query">
      <label for="entry-query">Search entries</label>
      <input id="entry-query" type="search" data-ui="search" name="query">
      <small data-ui-help>Search within the selected sources.</small>
    </div>
    <div data-ui-field data-ui-key="source">
      <label for="entry-source">Source</label>
      <select id="entry-source" name="source" data-ui="combobox">
        <option value="">All sources</option>
        <option value="mountains" title="Northern campaign">The mountains</option>
      </select>
    </div>
  </div>
  <div data-ui-actions>
    <button type="submit" data-ui-variant="primary">Apply</button>
    <button type="reset">Reset</button>
  </div>
  <p role="status" aria-atomic="true">Result count supplied by the owner</p>
</form>
```

Use a separate `label for` inside the field container for composite search and
combobox controls. Their clear/toggle buttons must sit outside the label; an
implicit label should contain only its one native control. The clear action uses
an accessible localized name and a compact visible ×. Native validation message
language follows the browser; the shared controls take their own messages
from the host catalog's `controls` section in the language of the nearest
`lang` attribute, falling back to English.

Listen to `codex-query` on a marked search input for a bubbling/composed
`CustomEvent<{ value: string }>`. It emits only changed, settled user input,
including the clear action. Reset and programmatic updates do not invent a user
query. An owner retaining an applied query must handle its form reset as well.
For a combobox listen to ordinary input/change on the **original select** and
read its value. Filtering never emits a selection event. Tests and assistive
technology should address the visible combobox by role/name; the hidden native
select remains present for FormData and constraints.

### Supported markers

| Marker | Contract |
| --- | --- |
| `data-ui-field` | One labelled native control plus optional help/error elements. Label text, help and errors receive separate accessible associations. Native invalid feedback is shown after validation; do not announce required errors on initial load. |
| `data-ui-help`, `data-ui-error` | Plain text help / owner-provided error. Hidden errors are not active. Owners decide server-error recovery and whether an error blocks submission. |
| `data-ui="combobox"` | Single select only; existing options/optgroups/required/disabled/form/reset are authoritative. Multiple selects are left native. An empty-valued first option is the field's placeholder: its label shows as placeholder text, and it is listed only to clear a chosen value of an optional select. The chosen option is marked in the list. |
| Option `title`, `data-ui-keywords` | Plain-text explanation (line breaks kept) shown in the details area while the option is highlighted, and additional filter terms. Labels and values stay distinct; disabled options/groups cannot commit. |
| `data-ui-options-state="loading\|error"` and `data-ui-options-message` | Temporarily prevent selection and explain why. Owner handles async fetch, epoch checks, abort and retry; the UI library never fetches. Clear the state after publishing the latest options. |
| `data-ui="search"` | Native search input plus shared clear/query behavior. |
| `data-ui="chips"` | Multiple select only. Selected options show as removable chips beside a searchable "add" field; the native select keeps options, selection, FormData, reset, disabled state and its input/change events. Nothing is highlighted until the user points at an option or presses an arrow key, so Enter in an empty field adds nothing; Backspace in an empty field removes the last chip. |
| `fieldset[data-ui="choices"]` | Two to five short choices drawn as joined buttons. Each choice is a `label` wrapping a native radio (one choice) or checkbox (several); the inputs keep keyboard behavior, FormData, reset and disabled state. An optional `legend` labels the group. Use a select for longer or changing lists. |
| `data-ui-actions`, `data-ui-toolbar` | Responsive action and field composition; these are layout groups, not ARIA toolbars with a different keyboard model. |
| `data-ui-variant="primary\|danger\|quiet"` | Native button presentation. Default is secondary; ordinary submit/button/link behavior remains native. |
| `data-ui-state="loading\|empty\|unavailable\|info\|success\|error"` | Shared notice presentation and appropriate status/alert/note semantics. Keep content meaningful; the library supplies no domain-specific messages. |
| `data-ui-tabs` | A native button-based role=tablist with correct tab/panel IDs, aria-selected and tabIndex supplied by the owner. Shared automatic keyboard activation, including vertical and RTL layouts. |
| `data-ui-dialog` | Native labelled dialog opened with showModal; shared focus containment/style. Owner supplies cancel/close logic, initial focus and a visible close button. |
| `data-ui-key` | Unique field key inside this root; restores focus to an equivalent field after owner rerender if focus otherwise fell to the document body. It does not steal focus from another control. |
| `data-ui-icon="<UIIconName>"` | Decorative or labelled (`aria-label`) icon slot rendered from the active campaign or personal icon pack (`medieval`, `modern`, `scifi` or a custom pack) and updated automatically when the style or `data-ui-icon` changes. Optional `data-ui-icon-size="sm\|lg"` selects the compact or large scale. |
| `data-ui-skip` | Exclude a specialized subtree such as planner canvas ports from generic control enhancement. |

List rendering is bounded to 100 matching options with a localized narrowing
message. Search matches ignore case and combining accents. Query, selected value,
enabled state and active option are separate. Home/End and selection shortcuts
remain text editing; Up/Down navigate, Alt+Up dismisses, Enter selects, Escape
restores the committed label, Tab closes without forcing a selection. Popups use
the browser top layer and recompute viewport placement on scroll/resize.

## Context menus

`openContextMenu(document, point, items, { title, returnFocus })` in
[context-menu.ts](../../frontend/src/ui/context-menu.ts) opens one menu at a
time in the top layer. Items are plain data: label, optional icon and trailing
detail, `checked` for toggles (`menuitemcheckbox`), `disabled` (a string becomes
the reason tooltip), `separator`, `danger`, a `run` callback, or `children` for
a submenu (a function is evaluated when it opens; `searchable` adds a filter
field). The caller keeps all authority in `run`.

Keyboard: arrows move (disabled rows are skipped), Right/Enter/Space open a
submenu, Left/Escape close one level, Escape at the top closes and returns
focus, Tab closes, and a letter jumps to the next matching row. Hover opens
submenus only after the pointer moves, so a menu opened by keyboard under a
resting pointer stays put. The user's own wheel or touch scrolling outside the
menu, resize and window blur close it. `bindLongPress` opens the same menu
after a 550 ms touch hold and suppresses the following click. Menus are host UI
for now; lending them to add-ons would be a contract change. The Markdown
writer's own right-click menu (Link to…, formatting) is host code inside the
writer, so add-ons get it with `ui.markdown-editor`.

## Theme contract

[`styles/tokens.css`](../../frontend/src/styles/tokens.css) is the only place
that names colours and scale values. Classic sets them on `:root`; Moonlit
overrides the palette, and derived colours (dividers, overlays, sunken
surfaces) are recomputed from it, so every surface follows the theme. The
scales are:

| Scale | Tokens |
| --- | --- |
| Type | `--text-xs` (12px, the minimum) through `--text-4xl`, plus `--text-display` for decorative glyphs |
| Space | `--space-1` (0.25rem) through `--space-8` (3rem); gaps always use it, padding and margins where a step fits |
| Motion | `--duration-fast`, `--duration-base`, `--duration-slow`, `--ease-out` |
| Stacking | Values up to 10 order siblings inside one component; page layers (`--z-sticky`, `--z-float` for non-modal windows and popovers, `--z-toast`, `--z-drawer`, map, menu and `--z-fullscreen` layers) are named |

`npm run check:source` runs `scripts/check-styles.mts`: colour literals outside
the token file (theme-neutral black and white shades excepted; Mind Palace
waits for its design), literal font sizes, unnamed z-index layers, literal
transition durations and `var()` names nothing defines all fail. The token
names are published in
[`design-tokens.json`](../../contracts/addons/v3/design-tokens.json), and the
same check keeps that list equal to the tokens, and add-ons run the shared
rules in [`style-check.mts`](../../contracts/addons/v3/style-check.mts) over
their own sources (host tokens by name, no redefinitions or fallbacks, colours
named once as their own properties). A `[data-theme-sample]`
element gets its own copy of a theme, which is how Settings previews both.

### Interface consistency

Settings → Appearance shows the DM, for each active add-on with styles, how
much it adds on top of the shared controls. It reads the add-on stylesheets
the page has loaded (`link[data-codex-addon]`), so it needs no package access,
and counts style rules, the add-on's own class names, rules whose selector
targets a native `button`, `input`, `textarea` or `select` or a host `ui`
primitive (`.ui-*`, `[data-ui…]`) outside `:not()` and that set more than its
placement, and padding, margin and gap declarations written as lengths instead
of `--space-*` tokens. Placement is what feature styles may set: display,
position, margins, size, flex and grid placement, alignment and gaps. Each
add-on expands to the list of those selectors and declarations, the place to
start unifying.
`frontend/src/app/style-coverage.ts` holds the rules; tokens are not counted
because the style check already enforces them.

[Control CSS](../../frontend/src/ui/controls.css) supplies defaults from those
tokens. A skin overrides these public variables at its container:

| Tokens | Meaning |
| --- | --- |
| `--ui-surface`, `--ui-field` | Notice/popup and editable-control backgrounds |
| `--ui-text`, `--ui-muted` | Main and secondary text |
| `--ui-border`, `--ui-focus` | Visible boundaries and focus indicator |
| `--ui-accent`, `--ui-on-accent`, `--ui-danger` | Selected/primary action, its foreground, and error/destructive emphasis |
| `--ui-font`, `--ui-font-size`, `--ui-radius`, `--ui-gap`, `--ui-target` | UI font and control text size, corners, composition spacing and minimum control height |

The control defaults sit in the `ui-controls` cascade layer (below unlayered
styles; element resets sit lower still, in `base`). Any ordinary host or add-on
class therefore overrides a default without extra specificity, so domain styles
such as inline-edit values, record actions and the writer toolbar keep their
own look on enhanced controls. Fine pointers get compact 2.25rem controls;
coarse pointers keep 2.75rem touch targets.

`data-ui-form` on a form or its container separates picking from typing: a
single select or combobox is raised and free text (text, number and multiline
fields) is sunken. The record form uses it, and add-on forms that follow the
record form use it instead of their own field backgrounds. It sits outside the
cascade layer so it wins over a feature's generic field rules.

`data-ui-tone="paper"` is a supported reading-surface variant. The dark/default
variant inherits Classic/Moonlit. Typography and spacing use relative units.
Interface text is never smaller than `--text-xs` (12px at default size); only
map and graph labels that scale with their canvas zoom go below it.
Theme changes affect CSS without replacing controls or authored values. Do not
target generated popup/input class names or depend on their DOM structure.
Domain styles may set layout widths, spacing and specialized illustrations.

Reduced-motion preferences disable transitions, including during text-size and
skin changes. Do not set a tiny positive transition duration on every element:
[the default transition property is `all`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/transition-property),
so doing so introduces font and layout transitions on otherwise static controls.
The browser regression changes text size and a declared transform in one frame
and requires their final values without an active transition.

## Consumers and boundaries

- **Host:** collection search/filter/sort, campaign search, common record fields
  (multi-value references and attitudes use chips in the full editor, in place
  on record pages and in the map's location panel), and existing modal focus
  helpers use the same implementation.
- **DM Tools:** planner forms, long parent/target lists, actions, tabs, dialog
  containment and notices; Import Center fields/actions/notices. Canvas geometry,
  dirty guards, transactions and Markdown remain DM-owned.
- **Compendium:** search and facet composition, long facet lists and common
  loading/error/empty presentation; source navigation and long-form reading stay local.
- **Character Sheets:** shared fields, searchable choices, actions, tabs,
  dialog containment and pending/conflict feedback; automatic saving, Compact/
  Classic layouts, optional rules and worker authorization remain unchanged.
- **Engine:** headless; no UI dependency.

Add-ons borrow the live host implementation, not a compiled private copy.
Their manifests prevent activation on hosts lacking the capability.

## Validation and limits

[Shared-control browser tests](../../frontend/test/browser/ui-controls.browser.mts)
cover selection/query separation, disabled groups, required focus, reset, IME,
duplicate names, inert text, bounded options, loading, theme changes, forced
colors, text enlargement, narrow touch viewports, contrast, tabs, modal nesting,
live field replacement, touch label targets, abort and SDK session disposal. [SDK authority tests](../../frontend/test/browser-sdk.test.ts)
cover capability/mode/stale-session rejection.
[Host editor tests](../../frontend/test/browser/editors.browser.mts) retain draft,
conflict, localization and collection workflows.

The installed Compendium, Character Sheets and DM suites exercise rebuilt ZIPs
through upload, review and activation, including saved selection, automatic
saving, navigation, provider absence, disposal/replacement, Czech and phone flows.
The installed Compendium suite also compares host/add-on control colors and
text sizing in both skins and languages at 200% text size on a phone viewport,
then checks keyboard selection, clear behavior, focus and retained filters.
These are automated Chromium checks. Spoken screen readers (NVDA/VoiceOver),
physical touch and browser/OS zoom combinations have not been tested by hand.

## Add-on update confirmation

The add-on update confirmation uses the same `UIControlsController`, labelled
native `dialog`, skin tokens and action styles as other host/add-on dialogs.
Its scope, backup link and consequences precede the healing/removal choices;
initial focus goes to the heading, avoiding a destructive default. The native
top layer makes the parent review inert, shared Tab containment stays within the
innermost dialog, and Exit/Escape returns through the existing review owner.
This follows the [WAI modal-dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)
and [WCAG data-error prevention guidance](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html).
An uncertain response preserves the exact confirmation for checking its result;
it never silently substitutes another action or fresh data snapshot. English
desktop and Czech phone acceptance cover nesting, focus, backup, stale data,
5xx/lost replies, cancellation, unavailable healing and confirmed removal.

## Reflow verification

Profile and collection acceptance reduces the actual CSS viewport to 720 px
(desktop 1440 px at 200% page zoom) and 320 px (the standard reflow boundary).
It repeats the locale/theme/device matrix with bundled and unavailable web fonts.
CSS `zoom: 2` is not a substitute: it magnifies elements without selecting the
same responsive breakpoints, and an inline setting can be lost on navigation.
The test asserts the viewport width after navigation and reports overflowing
elements on failure. This follows the [W3C reflow viewport guidance](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html);
[CSS zoom](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/zoom)
remains an element magnification property. Actual browser zoom and assistive
technology still belong to manual acceptance.

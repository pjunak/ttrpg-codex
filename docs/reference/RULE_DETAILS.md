# Shared rule details

`ui.rule-details` is the public capability for contextual rule explanations.
Consumers can render `codex-addon-rule-details` with a typed `details`
property and optional `compact` attribute, or instead
`await context.ui.showRuleDetails(details)`. The promise settles when the panel
closes or its generation is disposed.

The closed `RuleDetails` contract accepts a label, structured reference or wiki
reference, summary, saved sources and a structured explanation. Requests are
bounded to 60,000 bytes. Explanations contain the result, units, bounds and contribution
terms, including suppressed terms, source references and DM grant IDs. The host
formats these facts; it does not calculate rules or execute formula strings.
Arbitrary navigation URLs are not accepted.

Source resolution uses the current viewer, approved source policy and activation
generation. A saved source hash and summary remain evidence for the displayed
revision. A currently installed replacement is identified separately. Missing,
disabled, restricted and ambiguous sources have explicit outcomes; the host does
not guess a matching name or route. Saved evidence does not grant access to a
disabled book.

## Preview cards

A reference without its own `summary` or explanation shows the resolving wiki
provider's [preview card](../../examples/addons/API_V3.md#preview-cards) when
the provider declares one: title and kind, badges, fact tiles, score cells,
label/value lines, a level list and Markdown rules text, with a minor fact such
as a price in the bottom corner; the sourcebook is left to the full entry.
References in facts and text open their own card over it. Saved sources do not
change this; the card shows the current entry. The card is requested on first
hover, focus or open and cached for the view. Without a card
the panel shows the resolve description. Once the reference resolves, the
panel's title links to the full entry. An article shows the same card in place
with [`![[Label|kind:id]]`](EDITOR_BROWSING.md#campaign-links-and-article-outlines).

## Interaction

The trigger is not underlined: its text takes a gold tint of the surrounding
text, so it keeps that text's emphasis, and it gains a soft gold highlight while
hovered or open. Consumers can adjust it locally through `::part(trigger)`.

Mouse hover offers a preview after a 300 ms dwell, so crossing a trigger or
refreshing nearby results does not immediately cover neighboring controls.
Pointer departure, activation, dismissal and disposal cancel pending previews.
Keyboard focus remains immediate. Click, tap, Enter or Space pins a named non-modal
dialog, with a visible close action and its title linking to the full entry. Escape
closes it and restores the initiating control when appropriate. Moving onto the
panel keeps it open; a reference inside it opens its own panel on top, which
Escape closes first. Position and height follow the available viewport on
scroll, resize and content updates.
Disposal closes the panel and cancels generation-owned work. Chrome UI messages
use English/Czech catalogs; source-authored prose retains its source language.

This follows the [WCAG hover/focus requirements](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html),
the [APG distinction between tooltips and interactive dialogs](https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/)
and the [native Popover API](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using).
The APG describes a short hover delay; 300 ms is this application's interaction
choice, not a WCAG timing requirement. The panel remains an interactive dialog.

## F18 surface inventory

| Surface | Shared behavior |
| --- | --- |
| Sheet statistics, skills, saves, senses, resources, weapons and casters | Saved calculation terms and source evidence |
| Build options, choices and spells | Eligible catalog records and source details |
| Equipment and DM grants | Item/feat source, grant attribution and effective limits |
| Rest, spell-copy and change reviews | Same source and calculation presentation |
| History comparison and restoration | Explanation from the selected saved revision |
| Compendium list | Intentional navigation link with a separate adjacent details button |
| Compendium metadata and bestiary statistics | Labeled facts with current record context |
| Explicit compendium and host Markdown rule references | Contextual details before full-entry navigation |
| Other participating add-ons | Public component or SDK capability |
| Printed sheets | Saved source notes and optional provenance appendix |

Ordinary unannotated prose is not automatically linked. Content authors must
provide explicit structured/wiki references for embedded rule terms. This is a
content coverage boundary, not permission to infer references from names.

Installed tests cover both browser modes, keyboard opening/closing and focus
return, dirty-draft preservation, generation cleanup, source policy, saved
evidence, Czech text and a 390-pixel viewport. Physical touch and human screen
reader acceptance remain manual checks.

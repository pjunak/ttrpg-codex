# Markdown recovery and collection browsing

Campaign browsing and Markdown recovery share the host's editor descriptors,
role projections, localization, design tokens and record mutation path.

## Core URLs

Each list, article, party, settings, timeline (`/timeline`), map (`/map/...`)
and Mind Palace view (`/graph/...`) has exactly one route. Unknown or malformed
paths reach the not-found view. Leaving an open editor passes the normal
dirty/saving guard first. IDs are decoded once, preserving encoded slashes,
percent signs.

`/create/<collection-page>` opens the record form. Anonymous visitors can sign
in and continue at that destination; Cancel returns to its collection and
creates no record. The record route `/characters/new` addresses a record whose
key is `new`. Route unit tests and real-host record-workflow tests cover
malformed paths, Back, sign-in, cancellation and retained dirty values.

## Campaign links and article outlines

Markdown articles can link to visible campaign records:

| Syntax | Result |
| --- | --- |
| `[[Lantern Watch]]` | Resolve a visible record by name |
| `[[Lantern Watch|factions]]` | Search only the faction collection |
| `[[The Watch|factions:watch]]` | Link to the exact faction key `watch` with a custom label |

Name lookup follows campaign order and prefers the current article's visibility
when several records in a collection match. Use the explicit collection/key
form when identity matters. Resolution uses the viewer's current dataset;
unavailable targets remain visibly unresolved.

Article headings build a contents outline. Outline controls scroll within the
article without replacing its route. Markdown is rendered through typed,
sanitized presentation: unsafe links are inert and arbitrary HTML is shown as
text. Supported semantic formatting remains bounded.

Explicit rule references such as `[[Shield|spell:shield]]` use the participating
provider's public reference contract and [shared rule details](RULE_DETAILS.md).
A source's display name is not a reliable record identity.

An exclamation mark in front, `![[Goblin Boss|monster:goblin-boss]]`, shows the
whole entry in the article instead of a link: its preview card, with the title
leading to the full entry. It always takes a line of its own. A reader for whom
the reference does not resolve, such as a player and a hidden homebrew
creature, sees nothing there.

The writer finds link targets for you. Select words and choose **Link to…** in
the small toolbar above them, right-click (Shift+right-click keeps the
browser's menu), press Ctrl+K, or type `[[`. One search lists matching
campaign records and add-on references; the chosen target keeps the selected
words, for example `[[the old watch|factions:watch]]`. "Link as typed" writes
a name-only link. Clicking a link in the writer offers Change link… and
Unlink, and for a rule reference **Show the whole entry** or **Show as a
link**. Add-on prose uses the same writer with add-on references only
([`ui.markdown-editor`](../../examples/addons/API_V3.md#markdown-writer-for-integrated-add-ons)).

## Connected article context

Scalar and multi-record facts, relationship endpoints, additional location roles,
rank members and companion owners are semantic links with separate edit actions.
Targets resolve against the current authorized campaign snapshot. Unknown or
deleted targets show an unavailable label without a guessed URL or retained
identity.

Location articles derive bounded ancestor navigation, direct sublocations,
connected places, present characters and event mentions. Cycles terminate with
an explicit hierarchy notice. Character articles add event mentions and owned
companions. Faction rosters include every matching member, including missing,
unassigned or unmatched rank/chain assignments, alongside faction-owned companions.

These are read projections,
not copied lists, new ownership or additional authorization rules. Existing
visibility filtering remains authoritative.

Live context refresh does not replace opening editor snapshots or inline drafts.
Projection tests cover missing targets, cycles, complete membership and
grouping. Real-host desktop/phone tests cover player/DM visibility,
connected navigation, ownership, relationships, English/Czech and an unrelated
live update while a name draft remains open.

## Contextual creation and direct editing

Location articles offer **Character here**, **Event here** and **Sub-location**;
faction articles offer **New faction member**. These typed creation routes carry
an exact source key through sign-in. The current form preselects the canonical
location, locations list, parent or faction field and inherits the source's
opening public/DM visibility. Fields remain editable. Event presets begin at
session 1, which can be changed before saving.

Creation retains the opening campaign snapshot. Save rechecks source availability
and uses the ordinary field/reference validation and transaction path. A deleted
or newly unavailable source blocks saving while retaining the draft. Cancel
creates no placeholder; it returns to the source when available or the source
collection otherwise. A confirmed save returns to the source and its derived
context shows the created record. Creation does not add a separate data store or
copy source text into the new entry.

Collection rows and party/companion cards share an accessible pencil link in
the top-right corner through the [shared card-action pattern](UI_FOUNDATIONS.md#entity-card-actions).
The shared record form supports all record collections, keeps the starting
collection's filter/sort URL or party/overview destination, and returns there
after Save or Cancel. Cancelling also clears the abandoned form’s save warning.
An opening-revision conflict keeps the form and its draft. The same localized
guidance applies whether live refresh detects the change before Save or the
server rejects the transaction afterward: copy any needed notes, cancel and
reopen to review the current record. A delayed campaign refresh never permits
overwriting the remotely saved record or silently rebasing the draft.
Direct edit links select the host profile even when an
add-on article was previously selected. Anonymous edit bookmarks retain their
destination through sign-in. Return destinations are a finite set of internal
overview/party/timeline/collection routes; external and nested edit destinations
are rejected. Dirty and pending-save navigation guards remain shared.

Route/preset tests cover exact encoded keys, visibility defaults, missing sources
and bounded return destinations. Real-host tests cover every preset, sign-in,
Save/Cancel/Back, source deletion, private factions, keyboard card editing, stale
edits, preserved collection views, desktop/phone and translated actions.

## The notebook

Every entry page ends with its questions. A mystery's page also has theories,
clues and related mysteries ([ADR-0012](../decisions/0012-players-notebook.md)).
Notes are added and changed in one line (`codex-note-line`): Enter saves,
Shift+Enter starts a new line, Escape gives up, and a line that could not be
saved stays with the reason beneath it. Each note has a small ⋯ menu, which a
right-click on the note also opens.

A question belongs to one entry; an answer closes it and moves it below the
open ones. **Turn into a mystery** creates a mystery named by the question,
with the entry as its first clue, and removes the question. A theory is open,
accepted or ruled out. A clue is a text, a link to an entry, or both; it sits
under one theory or under the whole mystery, and counts for the theory until
its menu says **Counts against the theory**. A mystery is solved when a theory
is accepted, which the cards, the page and the Solved filter all read.

**Use as clue** in any entry's menu adds that entry to a mystery or one of its
theories. An entry used so lists the mysteries under **Clue in mysteries**. The
Mysteries page ends with the open questions of every entry the reader may see,
with an accent-insensitive search once there are more than eight.

`campaign-notebook.ts` holds the rules. A note is applied to the latest version
of its record and retried when someone else saved first, so two people can
write on the same mystery. Notes hold at most 10,000 characters.

## Entry history

**More → History** in an entry's menu lists its versions, newest first: when,
whether a player or the DM saved it, and which fields changed, with the text
before and after. **Restore** puts an earlier version back as a new one.
**Recently deleted** under every collection lists deleted entries that can be
restored. Players see neither what the DM deleted nor versions that were hidden
from them. Changes from before this feature have no author.

## Record context menus

Right-clicking any link to a record (cards, related chips, wiki links, search
results, the questions list) or a record page's header opens a menu for that
record. The keyboard menu key and Shift+F10 open it on the focused link, and a
touch long-press does the same. Shift+right-click and text fields keep the
browser's own menu.

Cards and page headers show the same menu behind a round ⋯ button
(`record-menu-button.ts`). Readers get Open, Open in new tab, Copy link and Copy
wiki link (`[[Name]]`). **Open** is left out where a click already opens the
entry. Editors get:

| Row | Contents |
| --- | --- |
| Edit | The full form |
| Ask a question | One line, saved on the entry |
| Use as clue | A mystery, then the mystery or one of its theories, or a new mystery |
| Set | Character: status, faction, rank, current location, attitudes. Location: contained in, attitudes. Event: priority, leads to |
| Link | Character: relationship, events. Location: connections, events, new character, event or sub-location here. Faction: members, new member. Event: characters, locations. Mystery: related mysteries |
| More | Open in new tab, copy, show or place on map, History |
| Reveal or Hide, Obsidian | For the DM |

**Rank** follows the faction's rank chains. **Relationship** is a submenu of relationship types and then targets; a checked
target removes that relationship and the others are kept.

Views add their own actions after the record's:

| Where | Everyone | Editors |
| --- | --- | --- |
| Location pin on a map | Zoom to, local map | Move marker (click the new spot), remove from map |
| Event pin on a map | | Move or place the marker, remove its own marker |
| Empty map space | Zoom in, whole map | New location here, place an unplaced location here, place an event without a marker here |
| Timeline card | | Move to session, move earlier or later, new event in this session |
| Timeline session column | Show all or fewer events | New event in this session |
| Faction rank heading | | Members with this rank (assign or unassign), move the rank up or down its chain |

Map placements open the usual marker panel to save. Timeline moves save at
once, or join the open draft while the timeline is being edited. A view adds
actions by answering the `codex-context-menu-request` event the app dispatches
at the element under the pointer (`app/context-menu-request.ts`).

Long lists are searchable submenus; current values show as check marks or a
trailing detail. Writes go through the in-place patch path (one field, current
revision, conflicts reported) and confirm with a short notice. While another
edit is open or saving, write actions are disabled with the reason.

## Compact reading and save feedback

Record and character pages share one page bar. Breadcrumbs on the left lead to
the collection (or the timeline for events, or the page a record was opened
from) and, for places, through the places containing them; on a phone only the
nearest one stays, as a back link. The actions sit in the top-right corner of
the screen: save feedback, who sees the entry (for the DM), **Edit** on record
pages and the entry's ⋯ menu. A character edits in place, so its full form is
**Edit** in that menu; the pencil beside **Overview** opens the text. Menus float
below the bar, so it never pushes the article down. A character's portrait and a
faction's emblem carry their own pencil, whose panel opens under the masthead. Record, collection, search and settings pages share one centred
frame.

Missing artwork uses a compact identity mark in article mastheads. Character
cards keep their 3:4 portrait area whether or not an image loads. Other records
with artwork use an image card; records that never had artwork are compact
tiles with their emblem beside the text (locations use their map-marker icon,
factions their colour and member count). Character cards and mastheads show
status and the character's faction (the party included) as a chip: its picture
or icon and name on the dark surface tinted with the faction's colour, so the
name stays readable whatever colour is chosen. A faction's form has a colour
picker beside the hex code, an icon chosen from a grid and a live
preview of its chip, and a picture upload; colour and icon are edited only
there.

Facts edit in place on record pages, the character profile and the dashboard,
all with one inline field. A value reads as text and shows a pencil on hover or
focus; activating it turns it into a control with the same typography. Enter or
✓ saves and Escape or ✕ restores the saved value. Each field also saves in one
of three ways: when focus leaves it (record and profile facts), after a short pause while typing (a character's current
circumstances, where Escape saves instead), or only when
asked (the campaign name and tagline, with labelled Save and Cancel; Cancel
asks before discarding a change). Choices save when picked, and lists of twelve
or more become a searchable combobox. Multi-value references (connections,
event characters and locations) and attitudes use the shared chip picker.
Linked values keep their link with a separate pencil. Missing facts are grouped
under **Add details and connections**. Long text and structured fields still
open the full editor. On a character the panels for the portrait (also opened by
the portrait's own pencil), visibility, rank, attitudes, relationships and
location roles open beside what they edit, not below the article.

The page showing a field keeps its draft, so the draft survives the field
moving or the page re-rendering. A draft keeps
the record it started from and saves one value at a time: text typed while a
save runs is saved after it. A rejected save keeps the field open with Retry,
or after a conflict with **Keep my draft** (continue over the current value)
and **Use current value**, and it does not save again until one is chosen.
Writes run one at a time, so other open fields stay editable while one saves.
Closing a field returns focus to its value. The dashboard opens one of the
name and tagline at a time, because both save as one record.

The character collection intentionally defaults to **All characters**. Explicit
**NPCs** and **Party members** controls use the same saved filter state as the
other facets. Unrevealed character membership is not used by either restricted
roster filter; those entries remain available under All characters. Source
records and the dedicated Party page are unchanged.

Search, sort, direction, grouping and the **Filters** menu share one toolbar
line, and every change applies immediately while keeping focus and open record
drafts.

A new entry's form asks for its name, title and description (and visibility for
the DM); everything else is under **More details**, which is open when the form
was filled from an Obsidian note.

Host forms label unsaved changes, pending saves and failures near Save/Cancel;
a failed save shows its message beside the editor that asked, and the app-wide
alert is left to session and live-update problems. A confirmed record
transaction shows a campaign-save confirmation at its return destination. The
full editor's fields are disabled while any write runs. An edit
sends only the fields that differ from what the form opened with, so untouched
values the controls cannot show exactly (tags containing commas, multi-line
list items, older over-long text) are kept, and a value that cannot be saved
is named in the error. It clears on subsequent editing or navigation. Profile feedback
prioritizes any pending write, failed write or unsaved text over an older success
message. Local Markdown recovery continues to describe a device copy separately.
Cancelling a failed field, panel or wiki edit clears its abandoned error state;
a cancelled wiki conflict does not block a fresh edit from saving.

Every host editor saves through one write path: it asks with `saveCampaign`
and only that editor hears the answer (`ok`, a `message`, and `conflict` when
the saved data changed elsewhere), so one save never closes or resets another
editor's draft. Writes run one at a time in request order. Each is read back
and checked against the server's receipt before it counts as saved; a write
that committed but is not shown yet keeps the draft and asks for a refresh. A
rejected write is answered at once and the campaign refreshes afterwards.

While a write, a sign-in or view change, or an add-on administration request
runs, the app is busy: no other write starts, and open edits cannot be left.
Busy is a set of leases. Each holder releases only its own, and a view that
leaves the page releases its lease with it. Leaving the page also cancels a
view's waits and answers each pending write once; that does not prove a
server rollback: reconnect reads the current records, and writes are never
automatically replayed.

Real-host tests compare sparse/rich articles and collection cards at 390px and
desktop in Classic/Moonlit and English/Czech, with valid uploaded artwork,
keyboard disclosures, retained views, focus, and reflow at 720 and 320 CSS pixels
with both bundled and unavailable web fonts. The editor suite runs every editor
against the real app and host, each test with its own campaign, and reads the
stored record back after a save. The save-feedback cases cover delayed writes,
stale failure, retained drafts and Cancel.

## The record form

Every collection's full form is one page with the same shell, like the
Homebrew editor: a head with the title, status chips (unsaved changes, hidden
or visible) and a section bar that jumps to each section; the fields in
sections (for a location: Basics, Where it is, On the map, Story);
and a side column with the record's portrait or picture and a **Settings**
panel holding visibility and tags. On narrow pages the side column follows the
sections. Ctrl+S (Cmd+S) saves, and Save and Cancel stay at the bottom of the
screen. `record-form-layout.ts` places each collection's fields; a field it
does not place joins the first section.

Fields follow one convention, which the head's legend repeats: lists to pick
from are raised (from twelve choices they become a searchable combobox), free
text is sunken, and two to five short choices (visibility, a character's
status or gender, an event's priority) are joined buttons. Free-text fields
that collections filter by (a location's kind and region, a species, a deity's
domain) suggest the values other records already use. Fields a choice reveals
sit in an indented "↳ Because …" group: a character's rank appears once the
chosen faction has ranks, a party member's attitudes give way to a note, and a
location's warning about map placement appears once its parent changes.
Relationship and location-role rows follow the same convention: their lists
become searchable from twelve choices, and a relationship's visibility is a
pair of joined buttons.

## Local Markdown recovery

Every host record Markdown field, including the character profile wiki and
new-entry forms, keeps a recovery copy in this browser's IndexedDB. The editor
writes after a 250 ms pause and checkpoints at least once per second while
typing continues, subject to browser scheduling and storage availability. It
also attempts a flush on hiding the page or unmounting the editor. A successful
local transaction produces the visible “Recovery copy saved on this device”
message; this is separate from saving the record to the campaign.

On reopening an editor, available drafts are offered for review rather than
automatically inserted. Each copy shows its timestamp and compares the original
saved text, saved text at the current editor's opening, and recovered text.
Changed opening revisions or text produce an explicit warning. “Use this
draft” changes only that Markdown field; it does not save the record. If the
editor already contains different unsaved text, that text must first be stored
as a separate copy. Recovery refuses to replace it if this protective write
fails. The normal campaign save still uses the editor's opening revision, so
later concurrent writes fail visibly and retain the draft.

Copies are scoped by site origin, session role, collection, record key, and
field; an unsaved entry uses a distinct null record key. Independent editor
writers have independent random IDs. A tab never overwrites another tab's
draft. After a confirmed campaign save, cleanup removes only the matching own
copy and reviewed recovery snapshots. Deletion compares the stored snapshot
within a transaction, so newer text from another tab survives. Explicit
confirmed Cancel removes the current editor's recovery copies; ordinary
navigation retains them. Unrelated candidate copies remain available. A stored
copy this version cannot read is skipped and left in place, so it never hides
the others.

The collection's collapsed **Local Markdown drafts** list provides another
recovery route. It can download copies for deleted or unavailable entries and
new entries that were never saved. It does not recreate records. Users can
review and explicitly delete individual copies. No time-based expiry or
automatic deletion of other authored drafts is used to make room.

Storage failures remain visible and offer a Markdown download of the text
still in the editor. Oversized recovery text cannot be inserted into a field
with a smaller limit, but remains downloadable. Only authenticated editing
roles receive these controls; switching role closes the old editor and scopes
the new draft list to the new role. Browser storage is not an authorization
boundary against someone with access to the same browser profile or trusted
code running on the same origin. Signing out retains local copies for the
next session of that role.

### Preservation limits

Browser recovery protects Markdown text, not an entire unsaved form or add-on
editor state. A new entry's other fields must be filled again. Copies stay in
this browser profile and origin; they are neither synchronized between devices
nor included in campaign backups. A cleared profile, site-data removal, storage
eviction, or failed write can lose local drafts. An abrupt crash may lose text
typed since the last completed checkpoint. Unload flushing alone cannot ensure
durability. Campaign Save and independent backups remain the durable campaign
record; Markdown download supplies a separate recovery file.

The current host serves one campaign per origin and has no stable campaign
instance identifier. Replacing the campaign at the same origin can therefore
offer an older local copy for the same record key. The explicit text comparison
and separate campaign Save are required; copies must never be auto-applied.
No existing campaign data is changed by installing these features. Old browser
draft formats are not read or deleted.

## Shared collection views

All nine core record collections use one browsing component. The default is
all accessible entries, name ascending, with no filters; characters are grouped
by faction and locations by kind until a view is saved, as in the original
codex. One toolbar line holds the search field, sort and direction, grouping
and a **Filters** menu where users pick a category and add or remove its values
in a searchable chip field. Collections with a natural quick choice (character roster,
location attitudes, priorities, pantheon alignment) show it as one-click chips
above the toolbar. Every change applies immediately and preserves keyboard focus
and an open new-entry form. **Clear filters** removes query and filters while
keeping the chosen sort and grouping. Grouped tile collections flow their groups
into columns; the group of entries without a value comes last.

- Search matches every entered word against declared record fields, including
  full Markdown text and resolved reference labels. It shares accent folding
  with campaign search and never indexes arbitrary unknown raw fields.
- Values within the same category are OR-combined; different categories and
  search words are AND-combined. Choice counts respect the other pending
  categories and search, allowing another value within the same category.
- Sorts use locale-aware natural ordering, numeric comparison for numeric
  fields, stable name/key tie-breaks, and missing values last in either
  direction. Factions can also sort by their visible member count.
- Grouping uses the same meaningful facet definitions as filters. Entries with
  multiple values can appear in multiple groups; the main result count counts
  each entry once. The interface explains this behavior.
- Empty collections and zero-result views have distinct messages. Result
  counts announce changes without moving focus. Controls and feedback have
  English/Czech text and responsive desktop/phone layouts.

Editor field definitions supply enum, reference, tag, attitude, ownership, and
boolean facets automatically. A small `browse` descriptor flag enables useful
text/numeric categories such as species or location region. Enum/reference
choices reuse the editor's canonical options and translated labels. All values,
reference names, counts, and results come from the latest role-projected
dataset, even when a separate open editor retains an older save snapshot.

The applied view is encoded in the collection page's query for bookmarking and
return navigation. Applying replaces the current history entry rather than
creating an entry per filter adjustment. Per-role, per-collection localStorage
preferences restore the last view when navigating from an article or sidebar;
an explicit bookmarked view takes precedence. A role switch loads that role's
preferences. Storage failure leaves the view usable and suggests bookmarking
the address. Missing definitions are handled without mutating campaign data;
unavailable filter values can be removed. Input lengths and filter counts are
bounded. These preferences do not change campaign policy or record ordering.

## Reusable owners

| Responsibility | Owner |
| --- | --- |
| Validated draft snapshots and transactional IndexedDB operations | `frontend/src/core/markdown-drafts.ts` |
| Write scheduling, tab identity, recovery, save/discard coordination | `frontend/src/app/markdown-draft-controller.ts` |
| Shared Markdown recovery controls | `frontend/src/app/codex-markdown-editor.ts` |
| Collection-level draft discovery, including unavailable entries | `frontend/src/app/codex-local-drafts.ts` |
| Field definitions and canonical choices | `frontend/src/app/campaign-record-editor.ts` |
| Inline fields, their commit modes and the drafts their page keeps | `frontend/src/app/codex-inline-field.ts`, `inline-draft.ts`, `record-inline-field.ts` |
| The full record form: opening snapshot, dirty state, saving lock | `frontend/src/app/codex-record-form.ts` |
| Which section or Settings panel holds each field | `frontend/src/app/record-form-layout.ts` |
| A record page's picture and visibility panels | `frontend/src/app/codex-record-panel.ts` |
| Editor write requests and their answers | `frontend/src/app/campaign-writes.ts` |
| Write order, read-back checks and per-kind messages | `frontend/src/app/campaign-write-controller.ts`, `campaign-write-handlers.ts` |
| Busy leases; admin view request lifetimes | `frontend/src/app/busy-lease.ts`, `admin-request-controller.ts` |
| Leaving open edits: address changes, unload, sign-out | `frontend/src/app/navigation-guard.ts` |
| Query, facet counts, sorting and grouping | `frontend/src/app/collection-model.ts` |
| View parsing, serialization and browser preferences | `frontend/src/app/collection-view.ts` |
| Shared controls and existing record-row rendering | `frontend/src/app/codex-collection-browser.ts` |

The record page opens the record form for a create or edit and acknowledges
only completed campaign saves. The character profile uses the same Markdown component/controller.
Collection models cache against immutable dataset identity and locale; a live
refresh or locale change rebuilds the derived data. The native-select rendering
helper is shared by browsing and recovery controls. Add-ons retain their own
versioned editor and content contracts; host internals are not a public SDK.

## UX research and decisions

Primary sources reviewed September 11, 2026:

- [W3C: enable undo and preserve work](https://www.w3.org/WAI/WCAG2/supplemental/patterns/o4p02-back-undo/)
  supports recoverable editing. Here recovery is offered for review and existing
  unsaved text is preserved before switching copies.
- [W3C: status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)
  supports announcing result updates without forcing focus changes. Normal
  draft keystrokes do not generate repeated live-region announcements; failures
  and deliberate recovery actions have distinct feedback.
- [Scottish Government: search filters](https://designsystem.gov.scot/patterns/search-results/search-filters)
  informs labeled filter categories, removable selections, clearing filters and
  explicit application. This application uses Apply on desktop and phone for a
  consistent interaction and predictable results while choosing several facets.
- [Department for Education: filter component](https://design.education.gov.uk/design-system/components/filter)
  informs placing controls above full-width result content rather than adding
  another permanent sidebar to the campaign shell.
- [MDN: Web Storage](https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API),
  [IndexedDB transactions](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB),
  and [browser storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
  inform asynchronous text storage, small synchronous view preferences,
  transactional cleanup, regular checkpoints, and honest recovery limits.

These are applied design choices, not a claim of formal WCAG conformance or
usability validation with campaign users.

## Verification

`markdown-drafts.test.ts` covers scoping and bounds, write/save ordering,
continuous-typing checkpoints, reverting text, separate-tab retention,
protective recovery writes and explicit discard. `collection-model.test.ts`
covers full-text/accent matching, reference labels, OR/AND composition, groups,
numeric ordering, visibility, locale changes, URL parsing, and facet counts.

The editor Chromium suite exercises reload recovery, two independent tabs,
changed saved text, concurrent save rejection, failed storage and save requests,
new-entry and role boundaries, recovery of deleted-entry text, retained open
forms, bookmarks/breadcrumbs, keyboard focus and Czech phone layouts. The
existing mobile drawer test selects a named character so alphabetical browsing
does not change the identity whose navigation guard it tests. Broader host
checks cover the unchanged editor, session, and server contracts.

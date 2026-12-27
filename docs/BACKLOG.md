# Backlog

The only task list for the host, the five first-party add-ons and the Android
companion. Reference docs describe what exists. This file says what to do
next. Delete an entry when it is done (Git keeps the history) and update the
reference it changes.

Development work only. Campaign content (characters, homebrew imports, session
prep) and installing or updating add-ons on the sites are the owner's and are
never tracked here or in `docs/plans/`.

**Entry format.** A bold title, the affected repositories in backticks, then
what and why in one or two sentences. Add **Done when** if the finish line is
not obvious. Move an entry between sections instead of duplicating it.

| Section | Meaning |
| --- | --- |
| [Next](#next) | Agreed development work, ready to start |
| [Quality pass](#quality-pass) | Agreed fixes and cleanup from the full review, worked stage by stage |
| [Undecided](#undecided) | The owner is still deciding; do not start |
| [Later](#later) | Worth doing when the area is next touched |
| [Ideas](#ideas) | Only with a concrete need |
| [Watch for](#watch-for) | Failures seen once; reopen with a fresh log |

## Next

- **Split the rules into an open and a private add-on** `addon-dnd-5.5e-srd`,
  `addon-dnd-2024-compendium`, `addon-dnd-engine`, `ttrpg-codex` — The open
  Compendium (SRD 5.2.1 and the browser) is built and keeps the add-on ID
  `dnd-2024-compendium`, so it must not replace the private one on a site yet.
  In this order: (1) turn the private repository into a content-only add-on
  with its own ID, holding just what the SRD lacks; it needs a way to put SRD
  spells on the Artificer's list and, if wanted, the books' names for spells
  and items; (2) browse open rules, books and Homebrew in one Compendium list;
  (3) switch the installed smoke test to the new pair, since seven of its cases
  look for Player's Handbook records; (4) rehearse the change on a copy of a
  site and compare every saved character; (5) compare the data with a pinned
  release of Foundry's D&D system and list differences for review.
  **Done when** a site runs both add-ons with unchanged characters.
- **Shorter record menu, also as a button** `ttrpg-codex` — A character's
  right-click menu has up to 15 rows. Group it by context into Edit, Reveal or
  Hide, **Set** (status, faction, rank, location, attitudes), **Link**
  (relationship, event, mystery), **Obsidian** and **Copy**, and drop **Open**
  where a click already opens the entry (keep Open in new tab, which replaces
  the browser's own). A visible "⋮" button on cards and headers opens the same
  menu, so nothing is reachable by right-click alone. Mind Palace uses the
  shared menu instead of its own.
- **Reveal several entries at once** `ttrpg-codex` — The DM's hidden counts
  open a list of the hidden entries, where several can be ticked and revealed
  in one save. Use Hidden/Visible everywhere instead of "DM only"/"Public".
- **What happened starts visible** `ttrpg-codex`, `ttrpg-companion` — New
  timeline events start visible, unlike other new entries, and "Last session"
  ignores hidden events on the website and phone.
- **Remove private location notes** `ttrpg-codex` — The last hidden field on a
  visible entry contradicts
  [ADR-0010](decisions/0010-one-record-revealed-whole.md). Delete it once no
  site holds a value; until then a leftover value would become public.
- **Safer recovery** `ttrpg-codex` — Copy the database before a migration, and
  count manual recovery points apart from automatic ones, which push them out
  today.
- **Entry history** `ttrpg-codex` — Players may edit and delete every visible
  entry, but no earlier version is kept. Record whether a player or the DM made
  each change, when, and which fields; show it on the entry and restore an
  earlier version or a deleted entry. Hidden entries stay out of the players'
  history. Before the players' notebook.
- **Record menu for add-ons** `ttrpg-codex`, add-ons — Lend the shared menu
  through the SDK, then use it in Character Sheets, the Compendium and
  Homebrew. After the rules split, which changes the Compendium list.
- **Create many entries at once** `ttrpg-codex`, `addon-dnd-homebrew` — Move
  bulk creation from DM Tools into the host: tick several vault notes in the
  note tree, or choose a campaign bundle file, check one review table and
  create everything hidden in one transaction. Reuse the bundle importer
  ([ADR-0001](decisions/0001-campaign-bundle-imports.md)). The site remembers
  which note each entry came from, so nobody pastes twenty `site` lines.
- **Retire DM Tools** `addon-dm-tools`, `ttrpg-codex` — After the entry above:
  the planner, map panel and overview are replaced by the vault. Remove them
  from the host's tests and docs and archive the repository.
- **Homebrew monsters and a Creatures page** `addon-dnd-homebrew`,
  `ttrpg-codex` — Follow the SRD's shape: one entry per creature with one or
  more complete stat blocks (Goblins: Minion, Warrior, Boss). Every variant is
  a full block; a new one can start as a copy. Entries start as hidden drafts,
  are revealed whole and can be shown inside any article. The host's page
  holds the readable lore of creatures and peoples and may point to a stat
  block. The Compendium shows the SRD's groups the same way; its records lack
  the group today. After the rules split.
- **Source-text book spot-check** `addon-dnd-2024-compendium` — Needs the
  printed PHB. Check glamour Mantle of Majesty's "…cast Command as a Bonus
  Action without expending a spell slot." (the stray comma became a full stop;
  confirm nothing was cut), the lightly/moderately-armored Shields swap, Shield
  Master's Strength-only increase, Weapon Master's removed Martial-proficiency
  grant, and the soulknife Rend Mind "use you[r]" and ritual-caster
  "spelicasting" typos. Five rules tables (`dmg-guide-awarding-magic-items`,
  `dmg-guide-mobs` twice, `dmg-guide-traps`, `phb-guide-exploration`) have
  group headings spanning columns that Markdown cannot show; rebuild them from
  the book.
- **Compendium translation overlay size** `addon-dnd-2024-compendium` —
  `data/i18n/` overlays load and apply in the browse UI, and rules-data
  consumers can query `kind: "i18n"`. One overlay is one record, capped at
  2 MiB, while all English `text` is about 3.1 MB, so a full translation does
  not fit; allow several records per language (or raise the cap for them).
  `excerpt` is not translatable yet. Language packs already store `content`
  overlays but apply nothing; lend a pack's content to its add-on so the
  Compendium can ship translations as packs.
- **Character sheet refinement** `addon-dnd-character-sheets` — Compact has
  per-tab context bars, pips and floating windows; the owner keeps refining it.
- **Companion map on a device** `ttrpg-companion` — On an emulator against
  Tiamat's public view, tiles, pins and labels, dragging, the zoom buttons,
  event paths, opening a pin, "Show on map", a location's own map and offline
  viewing all work, and a tap where markers overlap opens the nearest one.
  Left: pinch zoom and TalkBack still need a real phone.
- **Companion character sheet on a phone** `ttrpg-companion`,
  `addon-dnd-character-sheets` — The native sheet draws the play view of
  `dnd5e.character` ([ADR-0009](decisions/0009-sheet-commands-and-views.md)),
  fetches whole rules text by reference and sends every change as a play
  command; it passed an emulator check against a throwaway host. It is offered
  only on a site with host 2.2.0 and Character Sheets 6.7.0 or newer; coins
  and item counts need 6.8.0. Install that on the site, check the sheet on a
  phone, then delete this entry. Verify both Back actions with a pending save,
  a rules policy change while the sheet stays open, revoked access, and the
  link to the web Builder for an unfinished character.
- **Names for what a character is trained with** `addon-dnd-character-sheets`,
  `ttrpg-companion` — The play view lists armor, weapon and tool training as
  IDs, so the companion reads names from them ("Calligraphers supplies"). Send
  the rules data's names in the view.
- **Builder saves only the build part** `addon-dnd-character-sheets` — Every
  play edit has a command now (Character Sheets 6.8.0, `dnd5e.character`
  4.3.0), and the website's save session sends commands whenever they make the
  whole edit. A document is still saved, with the play state in it, for: an
  edit that touches build and play within one save, hit points and prepared
  spells of an unfinished character (the Engine's commands need a finished
  one), a value still being typed (a level of 0, half a coin), a character
  without a saved sheet and one under changed rules. Decide each of those,
  split a mixed edit into its commands and a build-only document, then have a
  `build` save carry and replace only `inputs.build` and delete the browser's
  merge of play state and the worker's checks that a document left
  command-only values alone.
- **Compact draws the play view** `addon-dnd-character-sheets` — Move Compact
  to the view panel by panel, so hit points, combat, equipment and spells have
  one source of rows and commands. Classic implements them separately today
  (Compact parses free-text hit point changes, Classic sends play commands);
  the owner decides whether Classic follows or is retired once Compact is done.
- **Sacred Weapon target** `addon-dnd-2024-compendium`, `addon-dnd-engine` -
  The bonus excludes unarmed strikes but still applies to every melee weapon.
  Let the player choose one eligible held weapon when activating it.
- **Origin languages** `addon-dnd-2024-compendium`, `addon-dnd-engine` — The
  languages chosen at character creation (Common plus two standard ones) are
  in no record and the Builder offers no choice for them, so a sheet lists only
  languages a feature grants (Thieves' Cant, Druidic) and every test character's
  list is empty. Needs a source field the Engine reads and a Builder choice.

## Quality pass

Agreed fixes and cleanup from a full review of all five repositories. Work the
stages in the order listed; entries within a stage are independent, and the
last three stages can be reordered. Each fix adds a regression test.
File-level findings are in the local, git-ignored `docs/plans/quality-pass.md`.

### Contracts, SDK and shared tooling

- **SDK as its own module** `ttrpg-codex` and add-ons — The SDK imports host
  internals, so add-ons require the whole host module and keep copies of the
  strict JSON decoder. Publish a small SDK module that exports the decoder and
  ID validators, tag host versions so add-ons pin tags and reference the
  publish action by tag instead of commit SHA, and delete the copies.
- **Shared add-on tooling** `ttrpg-codex` and add-ons — Every add-on copies
  `codex-sdk.mts`, the host `.d.ts` files, `tools/check.go`, a package builder
  and its workflows. Provide them from the host (a sync/check command next to
  `codex-addon-inspect`, one package builder, a reusable CI workflow) and drop
  the copies.
- **One source per contract** `ttrpg-codex`, `addon-dm-tools` — The Go
  manifest struct drops fields the schema accepts; the protocol schema allows a
  null `id` that the peer rejects; DM Tools writes each planning contract three
  times; the frontend reads responses three ways with copied validators.
  Generate the copies or add drift tests (every schema property has a struct
  field), and read every response through one validated reader.

### Host backend structure

- **Package manager lock scope** `ttrpg-codex` — Staging holds the manager
  lock for the whole upload, activation holds it while workers start and stop,
  and the add-on data write lock spans service publication, so slow operations
  stall add-on pages. Stage uploads before locking and narrow both locks.
- **Clearer host packages** `ttrpg-codex` — The HTTP layer reaches the package
  manager through unchecked runtime interface tests and a very large config;
  the mutation planner, package manager and add-on data service each mix
  several jobs; the two stores implement the same revision and tombstone
  protocol twice; storage imports add-on packages; small validators are copied
  across packages. Use one explicit admin interface, split those files, share
  the store protocol, add a layer-direction test and delete test-only code.

### UI styling and structure

- **Split the remaining large UI files** `ttrpg-codex`, `addon-dm-tools` —
  Split `campaign-record-editor.ts` (field descriptors, parsing, relationship
  planning), the article and collection views out of `codex-record-page.ts`,
  `codex-map.ts` (one panel state, layers, search), the vocabulary editor out
  of `codex-settings.ts`, and DM Tools' `planner-element.ts` (canvas, forms,
  commands, draft session).

## Undecided

> **The owner is still figuring out what to do with these.** Leave their UI and
> data model as they are: no redesigns, migrations or "quick fixes" until a
> decision is recorded here or as an [ADR](decisions/). Bug fixes that keep
> current behaviour are fine.

- **Knowledge and investigation model** `ttrpg-codex` — Mystery clues (many
  are bare event keys) and characters' *open questions* / *what is known* (also
  shown in Mind Palace and the unanswered-questions list). The owner wants a
  notebook for the players' own content, apart from the vault. Current
  behaviour, the proposal and the questions to answer are in the
  [design note](design/knowledge-and-investigation.md).
- **Previous add-on build after updates** `ttrpg-codex` — Cleanup removes the
  old build and its recovery data right after an update, so only a full backup
  can undo damage done by the new version. Decide whether to keep one previous
  build one update longer.

## Later

- **Spell duration wording** `addon-dnd-2024-compendium` — Durations are
  worded unevenly: Bless reads "Concentration, up to 1 minute-" with a stray
  dash, others "Concentration up to 10 minutes" without the comma. Clean the
  data when the spells are next touched.
- **Language pack gaps** `ttrpg-codex` — Packs translate browser catalogs
  only: pack-translated manifest texts (names, labels) do not reach the add-on
  manager, and add-ons uploaded as ZIPs without a GitHub link get no packs.
  First-party add-ons publish packs only once they need a third language
  ([how](../examples/addons/AUTHORING.md#language-packs)).
- **Theme Mind Palace** `ttrpg-codex` — Mind Palace keeps Classic colours in
  `relationship-graph.css` (exempt from the style check) and in
  `campaign-graph*.ts`, so Moonlit shows it brown. Move them to tokens once its
  design is decided.
- **Finish typing the rules paths** `addon-dnd-engine`,
  `addon-dnd-character-sheets` — Rules-engine 6 returns typed results, but the
  Engine's internal decisions map still reads records field by field, its
  magic-item `grants` allowlist checks field names as strings, and many Sheets
  panels read through generic `object()` helpers. Type them when the area is
  next touched.
- **Align owned-feature filters** `addon-dnd-2024-compendium`,
  `addon-dnd-engine` — The Compendium's owned-feature filter and the Engine's
  ownership rules can disagree; make them match.
- **Collapse add-on confirmation flows when next touched** `ttrpg-codex` —
  Activation, disable, uninstall, cleanup, schema and update reviews each have
  their own review type and SHA-256 confirmation token. Do not add another;
  when one of them changes, move it to a shared plan-and-confirm helper that
  checks expected state revisions. Disable is reversible and could confirm with
  a plain dialog plus the target's state revision.
- **Recovery size limit in Settings** `ttrpg-codex` — An automatic recovery
  point over 64 MiB is skipped with only a server-log warning, and a manual
  point or restore over the limit answers a generic "could not complete the
  recovery request". Show the skip in Settings and give `ErrTooLarge` its own
  message.
- **Saved snapshot as the play view** `addon-dnd-character-sheets` — Last step
  of [ADR-0009](decisions/0009-sheet-commands-and-views.md): store the play
  view instead of the Engine's `Sheet`, so print and reading without rules keep
  working and an Engine output change is no longer a stored-format change.
  Needs a stored-format upgrade; do it after Compact and print draw the view.
- **Builder commands** `addon-dnd-character-sheets` — Planned in ADR-0009, not
  started: turn Builder controls into commands one at a time on the play
  commands' envelope. Start when a second client should build or level up, or
  when character history is wanted; do not rewrite the Builder in one go.
- **Base forms for the named magic weapons and armor** `addon-dnd-2024-compendium`
  — The DMG's +1/+2/+3 weapon, armor and shield declare `baseItem`; the named
  ones (Flame Tongue, Sun Blade, Elven Chain, Dwarven Plate and the rest) do
  not, so even with DM adjudication they get no attack row or armor AC. Declare
  their base, and a bonus only where the item is otherwise complete.
  Ammunition, +1, +2, or +3 waits for ammunition attacks.
- **Markdown reference links for add-ons** `ttrpg-codex` — The Compendium ships
  its own Markdown renderer because the host's Markdown component shows add-on
  references only as rule-detail popovers, never as in-place links. Lend a
  reference-resolver hook through the SDK.

## Ideas

Only start one of these for a concrete need, and design the review UI and docs
with it.

- **Cloud backup add-on** — Workers have no network access and cannot read
  backup archives; both would be new, reviewed host capabilities.
- **Value-transforming add-on data migrations** `ttrpg-codex` — Updates can
  keep compatible data or reset it with a backup download, and worker add-ons
  upgrade old formats themselves on read ([how](reference/ADDON_DATA.md#reviewed-compatible-schema-upgrades)).
  The reserved worker methods `addon/migration.plan` and `addon/migration.apply`
  are not implemented; add them only for an add-on without a worker that must
  change its format.
- **More add-on surfaces** `ttrpg-codex` — Record renderers, custom graph node
  kinds, `kind` enum injection, HTTP endpoints, WASI workers, standalone
  `context.imports/events/settings/navigation/log` SDK handles and native
  self-binding during worker start-up. Each needs its runtime, review UI and
  docs.
- **Editor extensions** `ttrpg-codex` — Arbitrary add-on editor fields or
  combined core/add-on saves (panels save independently today).
- **Operations** `ttrpg-codex` — A restart button in the web UI, per-session
  revocation and a session list, request/correlation
  IDs and security-event diagnostics (never recording credentials or tokens),
  add-on resource limits or signatures, add-on data indexes for measured load.
- **Rules data** `addon-dnd-2024-compendium`, `addon-dnd-engine`,
  `addon-dnd-character-sheets` — Narrative combat effects, renown/facilities/Circle Magic automation. Add
  source data, Engine support and Sheets UI together for a mechanic someone
  needs ([gaps](../../addon-dnd-2024-compendium/data/GAPS.md)).

## Watch for

These failed once and have not recurred:

- The Timeline page and a phone Settings load timing out at start-up (September).
- The planner canvas timing out before its first action (September).
- The rules service briefly reporting rules unavailable (September).
- The shared-controls and editors browser fixtures timing out at start-up in a
  full `npm run check` (October).
- Local Windows runs of the installed smoke test: Compendium uploads timing out
  and `net::ERR_NO_BUFFER_SPACE` while other heavy gates run, and a fixture
  upload once answering 500 "the add-on lifecycle request failed" (October).
  CI on Linux passed; capture the host log if it recurs.

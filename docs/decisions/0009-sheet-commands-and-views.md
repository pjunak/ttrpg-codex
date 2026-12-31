# ADR-0009: Character sheets take commands and answer views

**Status:** Accepted

**Date:** 2026-12-02

**Decider:** Project maintainer

## Context

The Character Sheets add-on delivers its functionality as browser code, and the
Android companion ([ADR-0008](0008-android-companion-app.md)) cannot run it. So
every sheet feature is read and drawn again from the same service answer, which
was shaped for calculation and storage, not for display.

What is true today:

- `dnd5e.character` answers with its stored document (`state`: the authored
  inputs, the saved sheet, explanations and evidence) and the Engine's fresh
  evaluation (the same parts again, plus Builder guidance). In a recorded
  answer the authored inputs are 2.4 KB of 348 KB; the explanations alone are
  108 KB and travel twice.
- Four presentations work out for themselves which rows exist, how they link
  and what can be changed: Classic, Compact, print and the companion. Classic
  and Compact do hit points, combat, equipment and spells separately.
- Rows have no stable identity. Explanations are keyed by position
  (`weapons.0.attackBonus`) and a limited use is tied to its feature only by
  name.
- There are two ways to write. Casting, damage, rests and hands are commands
  the worker applies. Conditions, Inspiration, resource uses, coins, inventory
  and typed hit points are saved by sending the whole character back, with the
  browser merging concurrent edits and the worker checking that the document
  did not change what only commands may change.
- Every save, commands included, is refused when the revision moved, so a DM on
  the website and a player on a phone collide at the table.
- The stored state embeds the Engine's `Sheet` type, so a change to the
  Engine's output is a stored-format change in Character Sheets.
- Rules text reaches a client three ways: the browser's catalog, the bounded
  summary in the saved evidence (800 characters, sized for the host's
  rule-detail popover) and the Engine's `get-record`.

The Rules Engine (stateless, typed, computes from detached inputs) and the
rules data (immutable records with an identity and a content hash) are sound
and stay as they are.

## Decision

Character Sheets keeps only what the player authored, takes changes as small
named commands and answers with views shaped for their purpose.

1. **Play view.** `dnd5e.character` gains a play view beside the existing
   answer. It is a list of entries (an attack, an item, a spell, a limited use,
   a feature switch, a condition, a feature, a feat, an ability, a skill, and
   the values a glance shows). Every entry has a stable `id`, a `kind`, its
   name, its typed values, the temporary-effect marks on them, the IDs of the
   entries it belongs with (a limited use and its feature, an attack and its
   item), the reference of its rules record with the content hash, and the
   commands it accepts now with the reason when one is refused. It carries no
   explanations, Builder guidance or rules text. An explanation is asked for
   by entry.
2. **The companion draws the play view.** It decides layout, not meaning, and
   derives no rows, links or availability from a calculation. The website's
   sheet and print keep drawing the calculation: the website receives it whole
   anyway, with the explanations and Builder guidance the view leaves out. It
   has one layout; Classic, which built every row a second time, is retired.
3. **Rules text by reference.** A client fetches a record through
   `dnd5e.rules-engine` `get-record` and keeps it by its hash. The evidence
   summary stays the popover excerpt it was made to be.
4. **Commands for all authored play state.** Conditions, Inspiration, resource
   uses, coins, inventory (quantity, place, container, notes, attunement),
   containers, quick-use pins, prepared spells and body placement become
   commands like the existing play commands. The worker applies a command to
   the latest saved state. Only the rules or the caller's rights refuse it; a
   moved revision does not. An `operationId` still makes a repeated command
   safe.
5. **The Builder keeps its document.** Only the website builds, and it already
   saves every change at once. A Builder save is limited to the `build` part of
   the inputs, so it can no longer overwrite play state. Import, and adopting
   changed rules for a character that needs repairs first, stay reviewed
   document operations.
6. **Wording.** View texts carry their English text with the catalog key and
   arguments, as `messageText` does. Translation stays in each client.
7. **Builder commands are planned, not built.** When a second client should
   build or level up, or character history is wanted, Builder controls become
   commands one at a time on the same command envelope. They are not rewritten
   in one go.

The order, each step releasable on its own:

1. The play view beside `load`; nothing stored changes.
2. The companion draws the view and fetches whole rules text by reference.
3. Commands for authored play state; the companion stops editing raw inputs.
4. Builder saves limited to `build`; the browser's play-state merge goes.
5. The website's Classic layout is retired.

## Consequences

- `dnd5e.character` grows by a view and by commands (minor versions). The
  companion's pinned schemas and recordings follow each release; Character
  Sheets is released before the companion that needs it.
- The companion's hand-written readers of the sheet, evidence and spell options
  and its edits of raw `inputs` are replaced by the view and commands.
- `CLIENT_API.md` documents that clients use `dnd5e.rules-engine` for records.
- A sheet answer for play becomes a fraction of today's size, because
  explanations, guidance and evidence no longer travel with it.
- Phone and website stop colliding in play. The browser still merges two
  concurrent Builder edits of the same character.
- Character Sheets' failure-semantics document shrinks as whole-document play
  saves go.
- The stored state still embeds the Engine's `Sheet`, so a change to the
  Engine's output stays a stored-format change in Character Sheets.
- A new sheet feature is built for the website from the calculation and for
  the companion from the view.
- Add-on features still reach the companion one contract at a time; nothing
  here lets a third-party add-on appear in the app without an app release.

## Alternatives considered

- **The website sheet and the saved snapshot use the play view too:** planned
  at first. With Classic gone nothing on the website is built twice, and the
  view would have to grow explanations by entry for a rewrite nobody sees.
- **Keep the answer and fix seams one at a time:** every new sheet feature is
  still built once per presentation.
- **A generic view contract in the host for every add-on:** the only option
  that lets third-party add-ons reach the app, but it designs for add-ons that
  do not exist yet. The entry shape of the play view (identity, kind, links,
  record, commands) is kept uniform so it can grow into one.
- **Add-on web pages inside the app, or no native app:** one presentation, but
  no offline sheet, mouse-built layouts on a phone and the web view the
  companion dropped; ADR-0008 already chose a native app.
- **Builder writes as commands now:** rewrites the website's save session and
  the most rules-heavy flow for one client, and import and rules adoption
  would stay document operations anyway.
- **Keep the command log for history and undo:** possible later once every
  write is a command; replaying a log under changed rules is hard.
- **Raise the 800-character evidence summary:** it is a popover excerpt, saved
  with every sheet; whole text belongs to the rules record.

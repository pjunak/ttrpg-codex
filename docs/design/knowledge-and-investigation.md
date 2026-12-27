# Knowledge and investigation model

**Status:** Undecided. The owner is still figuring out what to do with this
area. Do not redesign its UI or change its stored data until a decision is
recorded as an [ADR](../decisions/) and the work moves to the
[backlog](../BACKLOG.md). Bug fixes that keep current behaviour are fine.

**Last reviewed:** 2026-12-27

This note collects how the area works today, what feels wrong, and the
questions a decision has to answer. Add observations as they come up.

## What exists today

### No knowledge levels

No record has a knowledge level: the owner removed it from characters and
then from locations, because it was rarely used and locations never used it.
Every reader sees the whole of a record visible to them; secrecy uses record
visibility only
([core data](../reference/CORE_DATA.md#revealing-and-hiding-a-record)).

### Facts, questions and clues

- **Characters:** `known` is a list of facts ("What is known"); `unknown` is a
  list of questions with optional answers ("Open questions"). An answer closes a
  question but keeps it. Both edit in place on the profile.
- **Mysteries:** `questions` (question and answer pairs), `solved` (a manual
  override; otherwise solved when every question has an answer), `clues` (a
  string list), and linked `characters` and `locations`.
- **Clues** mean two things at once. The editor treats them as free-text lines,
  many stored clues are event keys such as `kela_priznani`. The mystery page currently shows a clue that matches an event
  key as a link to that event; anything else is shown as text.
- The **unanswered-questions list** on the Mysteries page merges character
  questions and mystery questions, with answer history underneath.

### Mind Palace

`/graph/factions`, `/graph/relationships` and `/graph/mysteries`. The
mystery mode links mysteries to their characters and labels a mystery card with
its first question only
([core data](../reference/CORE_DATA.md)).

## What feels wrong

- Clues mix prose and record references in one list, and event keys only
  become links by coincidence of matching an event key.
- Characters and mysteries each have their own way to hold facts and open
  threads, so the same investigation can live in two shapes.
- Mind Palace shows only the first question of a mystery.
- Mind Palace colours a mystery's priority only when the value is the Czech
  *kritická* or *vysoká*, so other languages get the default colour.
- Mind Palace has its own context menu instead of the shared record menu, with
  a fixed size and no type-ahead or submenus.

## Decided by the owner

- The area is the **players' notebook**: what the party thinks, not what is
  true. It stays apart from the DM's vault, and the DM may add to it.
- Players edit everything they can see, including each other's notes and
  entries the DM created, and create new entries.
- The site does not track which person wrote something, only whether it was a
  player or the DM, what changed and when.
- The parts are mysteries, questions, theories and clues. There is no "plan"
  type, and "case" is not used.
- A question can be pinned to any entry. A clue connects a theory or a mystery
  to something the players consider evidence, with their own text.

## Proposal under discussion

| Part | What it is | Where it lives |
| --- | --- | --- |
| Mystery | Something the party investigates, with its own page and board | On its own |
| Theory | A possible answer to a mystery | In one mystery, or unsorted |
| Clue | Evidence: an entry, a text, or both | In a mystery; for or against any of its theories |
| Question | One unknown with a short answer | Pinned to one or more entries, mysteries included |

- **Any order:** a theory, clue or question may exist first and wait in an
  "Unsorted" list. A question can be turned into a mystery and keeps its links.
- **Clues are written once.** A clue added to a theory also appears in its
  mystery, and each theory of that mystery marks it as for, against or unsure.
  Another theory or a solved mystery can be the evidence too.
- **Solving is the players' decision:** accepting a theory solves the mystery.
  Answering all its questions no longer does. Ruled-out theories stay readable.
- **Mysteries link to each other** with one kind of link, "Related", and an
  optional sentence. There are no parent mysteries. The page also suggests
  mysteries that share people, places or factions.
- **Mind Palace** is the board of one mystery: theories are cards, clues are
  lines from the evidence to a theory with their text on the line (a slip when
  there is no entry), questions are badges on what they are pinned to.
- **Added where the player is:** from the notebook, the record menu, or session
  notes on the phone.
- **Entry history** is needed first. Players can already edit and delete any
  visible entry, but the site keeps only the latest change summary, a session
  ID instead of player or DM, and no earlier version to restore.

## Questions to answer

1. Does the owner agree with the proposal above, and with a mockup of it?
2. Do character facts (`known`) stay a list on the character?
3. How do existing records migrate without losing anything (event-key clues,
   answered questions, unknown fields), and what does the reviewed migration
   look like?

## Code and docs

- `frontend/src/app/campaign-investigation.ts`, `investigation-view.ts`,
  `codex-investigation-queue.ts` — questions, status and the queue
- `frontend/src/app/codex-character-profile.ts` — facts and questions on profiles
- `frontend/src/app/codex-record-page.ts` (`clueLinks`) — clue display
- `frontend/src/app/campaign-graph*.ts`, `codex-campaign-graph.ts` — Mind Palace
- [Core data](../reference/CORE_DATA.md), [editing and browsing](../reference/EDITOR_BROWSING.md)

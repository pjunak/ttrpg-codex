# ADR-0012: The players' notebook

**Status:** Accepted

**Date:** 2026-12-27

**Decider:** Project maintainer

## Context

What the party knew, suspected and wondered about lived in several shapes:
known facts and questions on characters, questions, text clues and a solved
switch on mysteries, and clues that were sometimes event keys. The DM plans in
an Obsidian vault, so this part of the site belongs to the players, who avoid
tools that ask for too much.

## Decision

- The notebook holds what the party thinks, not what is true. It stays apart
  from the DM's vault. Players edit everything they can see, the DM's entries
  included.
- There are four parts. A **question** (`{text, answer}`) sits on any entry. A
  **mystery** is an entry that needs only a name. A **theory**
  (`{id, text, state}`) and a **clue**
  (`{id, text, theory, against, collection, key}`) belong to one mystery.
- A clue belongs to one theory, or to the mystery as a whole, and may point to
  an entry. It counts for its theory unless `against` is set.
- A mystery is solved when it has an accepted theory. Two mysteries
  are related when either names the other in `related`.
- Notes are written as one line where they belong. There is no form and no
  unsorted pile.
- The last 50 versions of a record are kept, each with its time and whether the
  DM or a player wrote it. Anyone who may edit an entry may restore an earlier version.
  Which player wrote something is not recorded.
- A character's known facts are part of its description.

## Consequences

- Migration 0034 converts existing records and recovery points. Fields of
  removed ideas (`priority` and `type` of mysteries) stay in storage unread.
- A clue pointing to a hidden entry is left out of the players' view, like
  every other reference ([ADR-0010](0010-one-record-revealed-whole.md)).
- Clients that read `known`, `unknown` or a mystery's `characters`, `locations`
  and `solved` must read the new fields.

## Alternatives considered

- **Theories and clues as entries of their own.** They could be linked freely,
  but each would need a page, a name and a list, and players would have to file
  them.
- **Marking every clue for each theory.** More exact, and more work than a
  party does between sessions.
- **More choices before writing:** separate plans and cases, a clue that is
  "unsure" or shared by several theories, kinds of links between mysteries, an
  inbox of unsorted notes. Each asks a question before a player may write one
  line; add one only when somebody misses it.
- **Free text only.** Nothing to learn, but no list of open questions and no
  Mind Palace.

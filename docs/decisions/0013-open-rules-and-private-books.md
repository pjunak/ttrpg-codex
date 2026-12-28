# ADR-0013: Open rules and private books are separate add-ons

**Status:** Accepted

**Date:** 2026-12-28

**Decider:** Project maintainer

## Context

The Compendium was one private add-on holding everything the owned D&D 2024
books contain. Most of what a table needs is in the open rules (SRD 5.2.1),
which may be published, so other people could not use the character sheets for a
reason that did not have to exist. The SRD also leaves things out of its own
entries: it renames spells named after characters, gives no creature
descriptions and does not know the Artificer.

## Decision

- `addon-dnd-5.5e-srd` is public and complete on its own: the open rules, the
  ruleset and the Compendium pages. Its add-on ID is `dnd-5-5e-srd` (an ID
  cannot contain a dot). A site with the older Compendium removes that one and
  adds this one; there is no update path between them.
- Record IDs follow the open names. The 218 that carried a closed book's name or
  code (`bigby-s-hand`, `phb-guide-actions`) were renamed, and the characters
  using them are corrected by hand.
- `addon-dnd-2024-books` is private, with the add-on ID `dnd-2024-books`: data
  only, holding just the entries the open rules lack.
- What a book adds to an open entry is a `supplement` record
  ([rules sources](../reference/RULES_SOURCES.md#engine-and-character-preservation)).
  There is still no order in which one source overrides another's record.
- The Compendium shows every rules source in one list, Homebrew included.
- An error in an open entry is corrected in the open rules, never by a
  supplement.

## Consequences

- A site without the books works fully on the open rules.
- The records the two sources share are kept once, so they cannot drift apart.
- The books' tests read both sources, from a pinned version of the open rules.
  Push the open rules first when both change.
- On a site the order is Engine, Compendium, books, then enabling the books.
  Between the last two, entries only the books hold are missing.
- Rehearsed on a copy of a site: before the IDs were renamed, the results of
  every saved character were the same as with the old Compendium.

## Alternatives considered

- **One add-on with a private part.** An add-on is one package, so its public
  version would be a second build to keep apart by hand.
- **The books as a full copy that replaces the open rules.** Two copies of 1,600
  entries, each corrected separately.
- **Letting a later source override an earlier one.** The winner would depend on
  an order nobody sees; a supplement states exactly what it changes.
- **Foundry's D&D system as the data source.** Its records are shaped for its
  own automation; ours would still need the character mechanics written by hand.

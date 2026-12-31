# ADR-0010: One record, hidden or revealed whole

**Status:** Accepted

**Date:** 2026-12-23

**Decider:** Project maintainer

## Context

A record could have two linked versions, one for the DM and one for players.
The two drifted apart, every list had to group them, and no campaign ever used
one. The DM now plans in an Obsidian vault, so the site mostly holds what
players may read, plus entries prepared for a later reveal.

## Decision

- Every person, place, event and thing has one record. It is hidden or visible
  as a whole.
- Players get no trace of a hidden record: relationships, references, map pins,
  article links, pictures, companions and activity that involve it are left out
  or, for a link inside a sentence, reduced to the sentence's own words.
- Revealing is one action. Everything that points to the record appears with it.
- The DM's new entries start hidden; a setting changes that. Party characters
  and players' entries are always visible, and a new timeline event starts
  visible because it records what already happened.
- An entry links to its note in the DM's Obsidian vault through the note's
  `site` property. The site reads the vault only when the DM asks, and never
  writes to it ([ADR-0011](0011-reading-an-obsidian-vault.md)).
- There are no hidden paragraphs, statblocks or values. The DM prepares such a
  part in the vault and pastes it in when it becomes known.

## Consequences

- The version switch, `POST /api/campaign/twins` and the grouping of versions
  are gone. The checked backups of both sites held no linked versions, so
  nothing needed converting.
- A secret name typed as plain words in a public article is still visible; the
  site cannot tell it is a secret.

## Alternatives considered

- **Hidden sections inside a record.** More to build and explain, for parts
  that take a minute to paste.
- **Keeping both versions.** Two texts to maintain for one thing.

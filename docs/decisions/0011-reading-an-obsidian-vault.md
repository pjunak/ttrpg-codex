# ADR-0011: Reading the DM's Obsidian vault

**Status:** Accepted

**Date:** 2026-12-24

**Decider:** Project maintainer

## Context

A DM who plans in Obsidian retyped every person and place to publish it. Notes
mix what players may know with secrets, every vault is organised differently,
and anyone running this project should be able to use their own vault.

## Decision

- The DM connects one vault in Settings and says where it is: a folder on their
  own computer, read by the browser, or a folder on the server
  (`CODEX_VAULT_DIR`), read by the host. Everything after that is the same.
- The site only reads the vault, and only for a signed-in DM.
- The DM says which notes describe characters, locations and other entries, by
  a property or by folder. The site suggests an answer; no vault layout is
  built in, and notes are browsed by the vault's own folders and properties.
- A new entry can start from a note. The DM ticks the parts players may know,
  the usual form opens with those, and the entry is saved hidden. Parts under
  a secret heading start unticked; Obsidian comments are never offered.
- Several notes can become entries in one save, all hidden, after one review.
- After that the entry and the note are separate texts. The site remembers the
  note's path; a `site` line in the note counts before that, because it
  survives a rename.

## Consequences

- The secrets of a note reach the site's database only if the DM ticks them.
  With the server source, whoever can read the server can read the vault.
- A later change to a note does not change its entry.
- Browsers without the folder picker (Firefox, Safari) ask for the folder again
  on each visit.

## Alternatives considered

- **Publishing notes automatically.** One forgotten secret would be public.
- **An Obsidian plugin.** Works on one computer and is a second program to
  maintain; the site would still need the same choices.
- **Writing the `site` property back.** The site would then be able to damage
  the DM's notes, for something it can remember itself.

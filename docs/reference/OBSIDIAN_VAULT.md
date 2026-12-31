# Obsidian vault

A DM who keeps notes in [Obsidian](https://obsidian.md) can connect the vault
to start entries from notes and to read a note beneath its entry. It is
optional, and the site never changes the vault
([ADR-0011](../decisions/0011-reading-an-obsidian-vault.md)). A small vault to
try it with is in [`examples/vault`](../../examples/vault).

## Connect it

Open **Settings → DM preparation** as the DM and choose where the vault is:

- **On this computer.** Choose the folder you open in Obsidian. The browser
  reads it directly and nothing is sent to the site until you save an entry.
  Chrome and Edge remember the folder and may ask to read it again; Firefox and
  Safari ask for it on every visit.
- **On the server.** The host reads a folder beside it, so notes work from any
  device. Set [`CODEX_VAULT_DIR`](../SELF_HOSTING.md#obsidian-vault-on-the-server)
  first.

Then check what the site suggests:

- **Recognise notes by** a property such as `type`, or by folder, and say which
  values or folders are characters, locations, factions, creatures, artifacts,
  deities and history. Notes in a `Templates` folder are never suggested.
- **Headings to leave out**, one per line. A part of a note whose heading
  contains one of them starts unticked, with everything under it.

**Obsidian vault name** is separate: it adds the **Obsidian** button that opens
an entry's note in the app.

## Start an entry from a note

When adding an entry of one of those kinds, choose **Fill from an Obsidian
note**, pick the note and tick what players may know. The form opens with only
that, and the entry starts hidden. Read it once more before you reveal it.
Companions cannot start from a note, because the site cannot hide them.

The notes are listed as a tree you can open and close:

- **Group** nests them by folder or by any property that at least two notes
  share, such as `location`, `faction`, `tags` or one of your own like
  `importance: major`. Places nest in the places they are part of.
- **Filters** take the same groups, whether a note is already on the site, and
  how many other notes link to it. A folder or place includes what is below it.
- **Sort** by **Linked from notes** in descending order puts the people who keep
  coming back first. Only links in properties count, such as a scene's
  `characters`.
- The search looks at names, folders and properties; accents are optional.

The grouping and sorting are remembered in the browser for each kind of entry.

## Create several entries

**Create several entries → From Obsidian notes** on the DM page lists the notes
of every kind that are not on the site yet, with the same groups, filters and
search. Tick up to 200 and check them:

- Each entry shows how many parts of its note will be used. Open it to change
  them; the parts marked secret start unticked, as above.
- Links and places between the ticked notes become links between their entries.
- A note whose name an entry already has starts unticked.

All of them are saved together and start hidden, so they appear in **Hidden
entries** just below. Pictures are not taken; add them on the entry.

| In the note | On the site |
| --- | --- |
| File name | Name |
| Properties such as `role`, `species`, `age`, `status`, `location`, `faction`, `kind`, `part_of`, `region` | The matching field; a linked place or faction must already have an entry |
| A creature's `kind` and `locations`; an artifact's `holder` and `location`; a deity's `domain`, `symbol` and `alignment`; an event's `start`, `end`, `characters` and `locations` | The matching field; a list is offered only when all of it is on the site |
| `tags` | Tags, unticked at first |
| Text under each heading | A part to tick, joined into the description |
| Pictures | Offered as the portrait or faction picture |
| `[[Link]]` to a note with an entry | A link to that entry |
| Any other link | Its words only |
| A secret callout (`> [!secret]`) | Its own part, unticked |
| `%% comments %%`, embeds, Bases, Dataview and similar blocks | Left out |

A hidden person mentioned by name in ordinary words is still readable once the
entry is revealed.

## Link the note and the entry

The site remembers which note an entry was made from. The note opens beneath
the entry for you alone, links to it from other notes become links to the
entry, and the note is marked **Already on the site**. A note you move is found
again by its file name.

For an entry written on the site, **Link this note** beneath it links the note
of the same name. A line such as `site: characters/mara-voss-1a2b3c` in the
note's properties does the same, also after the note is renamed, and counts
before what the site remembers. A note may name several entries as a list.
**Unlink this note** forgets a remembered one.

## Routes

Both need a DM session and answer `403` to anyone else.

| Route | Answer |
| --- | --- |
| `GET /api/vault` | `vault-listing.v1`: `files` with `path`, `size` and a note's raw `properties` |
| `GET /api/vault/file?path=…` | The file's bytes |

Without `CODEX_VAULT_DIR` they answer `404 VAULT_NOT_CONFIGURED`; an unreadable
folder is `503 VAULT_UNAVAILABLE`. Only Markdown files up to 2 MiB and pictures
up to 20 MiB are listed or read, at most 20,000 in all. Hidden folders such as
`.obsidian` and `.trash`, symbolic links and anything outside the folder are
refused.

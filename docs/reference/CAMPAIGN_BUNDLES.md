# Writing campaign bundles

A campaign bundle creates new characters, locations and relationships, and can
carry D&D Homebrew drafts, in one reviewed import. Use it to bring prepared
content into a campaign, whether written by hand or by an agent. The DM reviews
the exact result on the DM page and creates it as a single transaction; nothing
is written before that. For notes already in Obsidian, [create entries from the
notes](OBSIDIAN_VAULT.md#create-several-entries) instead.

The
[schema](../../internal/application/campaignimport/campaign-bundle.schema.json)
is the authority for fields.
[ADR-0001](../decisions/0001-campaign-bundle-imports.md) explains ownership,
review and the authority model.

## What a bundle can and cannot do

A bundle **creates** characters, locations and relationships. It cannot update
or delete core records, or create factions, mysteries, artifacts, events,
settings, media or accounts. To change an existing record, edit it on the site.

Choose the file on the DM page, under **Create several entries → From a
campaign file**. There every new character and location starts hidden, whatever
the file says, except party members, which cannot be hidden.

## Workflow

1. Collect what the bundle must fit: the story brief, the IDs of existing
   records it refers to, and the campaign's own values for statuses, attitudes,
   relationship types and map markers (see [campaign-defined values](#campaign-defined-values)).
2. Write the bundle as one UTF-8 JSON file of at most 2 MiB.
3. Validate it against the schema with a JSON Schema draft 2020-12 validator.
4. On the DM page, choose the file and read what it creates.
5. Create it all, or cancel and revise.

The DM page says what is wrong with a file and where: the place in the file, or
the `ref` of a record with a wrong reference.

## Envelope

~~~json
{
  "format": "ttrpg-codex-campaign-bundle",
  "schemaVersion": 1,
  "generatedAt": 1791744000000,
  "records": {
    "characters": [],
    "locations": [],
    "relationships": []
  },
  "addonImports": []
}
~~~

`generatedAt` is the time the file was written, in epoch milliseconds. Each
array in `records` is optional, and so is `addonImports`. No other fields are
allowed anywhere in the bundle except inside an `addonImports` document, which
its add-on validates.

Every record entry has the same shape:

~~~json
{ "ref": "oren-vale", "operation": "create", "record": { "name": "Oren Vale", "visibility": "public" } }
~~~

- `ref` is a local name, unique across the whole bundle, matching
  `^[a-z][a-z0-9._-]{1,99}$`. Other entries use it to refer to this record.
- `operation` is always `create`.
- `record` holds the record's fields. `visibility` is required on every record.

The host chooses the final IDs during preview. Characters and locations receive random
48-character hexadecimal IDs; a relationship's ID comes from its source,
target and type.

## Records

### Characters

| Field | Meaning |
| --- | --- |
| `name` (required) | Display name, 1–500 characters |
| `visibility` (required) | `public` or `dm` |
| `title`, `species`, `age` | Short free text |
| `description` | Markdown article text |
| `circumstances` | Current circumstances, up to 1,000 characters |
| `location` | Current location: a [reference](#references) to a location |
| `locationRoles` | Other locations: `[{"locationId": reference, "role": "text"}]` |
| `faction` | Key of an existing faction; `party` marks a party member |
| `status`, `gender` | IDs from the campaign's character statuses and genders |
| `attitudes` | Attitudes toward the party: `[{"id": "attitude-id"}]` |
| `questions` | Questions: `[{"text": "question", "answer": ""}]`; an answer closes the question |
| `tags` | Array of strings |

Leave out `portrait`, `rank` and `rankChain`: portraits are uploaded media,
and ranks need the exact IDs of a faction's rank chain.

### Locations

| Field | Meaning |
| --- | --- |
| `name` (required) | Display name, 1–500 characters |
| `visibility` (required) | `public` or `dm` |
| `type`, `region` | Kind of place and region, as free text |
| `description`, `history` | Markdown article text |
| `parentId` | The containing location: a [reference](#references) |
| `connections` | Connected locations: an array of references |
| `pinType` | ID from the campaign's map markers |
| `x`, `y` | Map marker position, as fractions 0–1 of the map image's width and height |
| `size` | Marker size, 14–64 |
| `mapNotes` | Notes shown with the map marker and on the location page |
| `attitudes`, `tags` | As for characters |

Leave out `status`, which the location editor does not use. Put private
material in a DM-visibility record.

### Relationships

| Field | Meaning |
| --- | --- |
| `source` (required) | A character reference |
| `target` (required) | A character reference, or a location reference for location-target types |
| `type` (required) | A relationship type ID from the campaign settings |
| `label` | Short description shown on the relationship |
| `visibility` (required) | `public` or `dm` |

The target is a location when `type` is `mission` or a relationship type whose
settings say it targets locations; otherwise it is a character. Only one
relationship can exist for each source, target and type.

## References

A field that points at another record takes a typed reference, never a plain
string:

~~~json
{ "$ref": "grey-ferry" }
{ "$id": { "collection": "locations", "id": "existing-location-id" } }
~~~

`$ref` names an entry in this bundle. `$id` names an existing record, whose ID
is the last part of its page address, `/<collection>/<id>`. Either form must
name the collection the field expects, and an `$id` record must exist.

| Field | Expected collection |
| --- | --- |
| Character `location`, `locationRoles[].locationId` | `locations` |
| Location `parentId`, `connections[]` | `locations` |
| Relationship `source` | `characters` |
| Relationship `target` | `characters`, or `locations` as described above |

## Visibility

`public` records are visible to players; `dm` records are visible only to the
DM, and players do not see relationships that involve them. Whatever is written
here, new entries start hidden. Party characters must be public. Nothing scans
prose: a secret written into a description is shown to players once the entry
is visible.

## Campaign-defined values

Some fields hold IDs the DM defines in the campaign's settings. Use the
campaign's own IDs; do not invent new ones.

| Field | Settings list |
| --- | --- |
| Character `status` | Character statuses |
| Character `gender` | Genders |
| Location `pinType` | Map markers |
| `attitudes[].id` | Attitudes |
| Relationship `type` | Relationship types |

An empty list in Settings offers a starter set that the DM can add and edit.
Its IDs include `alive`, `dead`, `ally`, `enemy`, `city` and `hostile`, but a
campaign may have changed or replaced them, so read the actual list.

## An add-on's part of the bundle

An `addonImports` entry names an installed add-on, its contributor and a
document in that add-on's own format. Anywhere inside the document, an exact
`{"$ref": "local-name"}` object is replaced by the final ID of that bundle
record. Do not use it for relationships. A bundle may have up to eight entries,
one per add-on.

### Homebrew

With D&D Homebrew installed, add one entry whose document is a `dnd-homebrew`
import file, such as Homebrew's **Export**:

~~~json
{
  "addonId": "dnd-homebrew",
  "contributorId": "dnd-homebrew",
  "document": { "format": "dnd-homebrew", "schemaVersion": 1, "sets": [], "items": [] }
}
~~~

It follows Homebrew's [import rules](../../../addon-dnd-homebrew/docs/FORMAT.md#in-a-campaign-bundle)
and writes drafts; the DM publishes them from Homebrew afterwards.

## Limits

| Limit | Value |
| --- | --- |
| File size | 2 MiB |
| Core records | 128 |
| Total writes, core and add-ons together | 1–256 |
| `addonImports` entries | 8, one per add-on |
| Preview lifetime | 15 minutes, or until the server restarts |

A changed campaign record or add-on document between preview and commit cancels
the commit; choose the file again for a fresh preview. If the reply to the
commit is lost, look at the hidden entries before trying again: the records are
written either all or not at all.

## Example

This bundle creates a landing, a hideout inside it, two characters and a
relationship. `ally` stands for one of the campaign's relationship types.

~~~json
{
  "format": "ttrpg-codex-campaign-bundle",
  "schemaVersion": 1,
  "generatedAt": 1791744000000,
  "records": {
    "locations": [
      {
        "ref": "grey-ferry",
        "operation": "create",
        "record": {
          "name": "Grey Ferry",
          "visibility": "public",
          "region": "Riverlands",
          "description": "A rope ferry and a bell post on the south bank of the river."
        }
      },
      {
        "ref": "smugglers-hollow",
        "operation": "create",
        "record": {
          "name": "Smugglers' hollow",
          "visibility": "dm",
          "parentId": { "$ref": "grey-ferry" },
          "description": "A dry hollow under the landing where the ferryman hides other people's cargo."
        }
      }
    ],
    "characters": [
      {
        "ref": "oren-vale",
        "operation": "create",
        "record": {
          "name": "Oren Vale",
          "visibility": "public",
          "title": "Ferryman",
          "description": "Weathered, patient and careful about what he admits to strangers.",
          "location": { "$ref": "grey-ferry" }
        }
      },
      {
        "ref": "ila-brand",
        "operation": "create",
        "record": {
          "name": "Ila Brand",
          "visibility": "public",
          "title": "Courier",
          "description": "The missing courier. She crossed on Oren's ferry before the bridge failed."
        }
      }
    ],
    "relationships": [
      {
        "ref": "oren-helps-ila",
        "operation": "create",
        "record": {
          "source": { "$ref": "oren-vale" },
          "target": { "$ref": "ila-brand" },
          "type": "ally",
          "label": "Hid her from pursuers",
          "visibility": "dm"
        }
      }
    ]
  }
}
~~~

It creates five records, all hidden until the DM reveals them.

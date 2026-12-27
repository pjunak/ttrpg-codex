# Simpler website and the players' notebook

**Status:** Built, waiting for the owner's hands-on evaluation. The data model
is decided in [ADR-0012](../decisions/0012-players-notebook.md); everything
else here may still change after the evaluation. Delete this note once the
evaluation is done, and keep what is worth keeping in the references.

## Why

The site grew field by field. A new character asked for eighteen things, a
right-click showed up to fifteen rows, and one fact about a person could live
in the description, in "What is known", in a clue or in an answer. The worry
behind this change: players who meet too many buttons, options and ways to take
a note end up ignoring the website.

One rule decided most cases: **a player should be able to write something down
in one line, without first choosing what kind of thing it is.** Where a
feature needed a choice, a better default replaced the choice, and changing it
moved to afterwards.

## What changed

### 1. The players' notebook

| Part | What it is | Where it is written |
| --- | --- | --- |
| Question | One thing nobody knows yet, with a short answer later | On any entry |
| Mystery | Something the party investigates | Its own page; needs only a name |
| Theory | A possible answer | On its mystery |
| Clue | An entry, a text, or both, that says something about a theory or mystery | On a theory or mystery, or **Use as clue** in any entry's menu |

- Every note is one line: write, press Enter, saved. Shift+Enter adds a line,
  Escape gives up, and a note that failed to save stays in the box.
- **Mystery or theory?** A mystery is the question ("Who leads the cult?"), a
  theory is one answer to it ("The mayor"). Theories exist only on a mystery's
  page, so nobody has to choose between the two. A question that turns out to
  be bigger becomes a mystery from its menu; the entry it was asked on becomes
  the first clue.
- **A clue counts for its theory.** Its menu switches it to *against*. There is
  no "unsure".
- **Accepting a theory solves the mystery.** Theories ruled out stay on the
  page, crossed out. A mystery no longer counts as solved because its questions
  have answers.
- **Close mysteries** ("What does the cult want?", "Who leads the cult?") are
  linked as related, from the menu.
- The Mysteries page ends with every open question from every entry.
- Everyone who can see a note can change it, the DM's included.

### 2. History of every entry

Players may change and delete everything they see, which is only safe when a
mistake can be undone. **History** (in the ⋯ menu, under More) lists what
changed, when, and whether a player or the DM did it. It does not say which
player. Any of the last 50 versions can be restored, which is itself one more version.
**Recently deleted** under each list brings entries back. Players see only what
players deleted; a DM's deletion may be deliberate.

### 3. One place for what is known

A character's known facts are now a list at the end of the description. Only
questions stay apart, because they are still open.

### 4. Short form for new entries

Name, title and description, plus visibility for the DM. The rest waits under
**More details**. A form filled from an Obsidian note opens with the details
shown, so the DM can check them. Editing an existing entry still shows
everything.

### 5. One menu, with a button

| Row | Holds |
| --- | --- |
| Edit | The full form |
| Ask a question | One line |
| Use as clue ▸ | Mystery ▸ theory, or a new mystery |
| Set ▸ | Status, faction, rank, location, attitudes and similar |
| Link ▸ | Relationships, events, connections, related mysteries |
| More ▸ | New tab, copy links, map, history |
| DM: Reveal/Hide, Obsidian | Always at the bottom |

The same menu opens by right-click, long press and the round ⋯ button on cards
and page headers. **Open** appears only where a click does not already open the
entry. The pencil on cards is gone; ⋯ → Edit replaces it. On a character's page,
"Edit all fields" is ⋯ → Edit, "Edit wiki" is the pencil beside **Overview**,
and the picture has its own pencil.

### 6. Calmer Mind Palace

Views, search, **Filters** and zoom. Focus, relationship types, factions and
the clear button are inside Filters, which shows how many are active. Cards use
the shared menu plus **Focus neighborhood**. A mystery card shows its accepted
theory, or else its first open question.

### 7. Shorter side menu

Companions are reached from **The party**, Mind Palace from **Mysteries**. Both
pages still exist and can be put back in Settings.

**Existing sites keep their saved menu.** Both live sites have a customised
one, so nothing moves by itself. To get the short menu: Settings → Sidebar,
hide Companions and Mind Palace, and show The party, which both sites hide
today.

### The phone app

The app reads the same notes: questions on any entry, a mystery's theories with
their clues, related mysteries, and on an entry the mysteries it is a clue in.
Writing stays on the website, which works on a phone. The app no longer shows a
mystery's priority.

## What happens to existing data

Migration 0034 converts records and recovery points in place:

| Before | After |
| --- | --- |
| Character's known facts | List at the end of the description |
| Character's open questions | Questions, answers kept |
| Mystery's text clues | Clues of the mystery; one naming an existing event links to it |
| Mystery's characters and locations | Clues linking to them |
| Mystery marked solved | An accepted theory named "Solved" |
| Mystery's priority and type | Kept in storage, no longer shown |

Rehearsed on private copies of both sites: no fact, question, answer or clue
was lost. Clues that were bare keys of events that no longer exist stay as text.

A campaign file downloaded before this change can still be imported, but its
old fields are not converted. Take a fresh backup after updating; until then a
full server backup is the way back.

## What was left out, and why

| Idea | Why not |
| --- | --- |
| Two types: "plan" and "case" | Another choice before writing; a mystery covers both |
| Marking a clue for/against/unsure for each theory | Three choices on every clue; *for* is right most of the time |
| One clue shared by several theories | Needs a picker each time; a second clue takes one line |
| An "Unsorted" list and suggested mysteries | A second place to look and to tidy up |
| Priority and a "solved" switch on mysteries | Nobody kept priorities; solved now follows from the accepted theory |
| Kinds of links between mysteries | "Related" is enough until someone misses more |
| Showing which player wrote a note | Not wanted; player or DM is enough |
| Asking before a player changes someone else's note | History makes it undoable instead |
| Moving the Mind Palace onto one mystery's board | Last step, once players really use mysteries |

## What to try

Do these as a player first, then as the DM.

1. Open a character and ask a question. Was it obvious where?
2. Answer it. Then turn another question into a mystery.
3. On the mystery, add two theories. Use a person or place as a clue for one,
   switch the clue to *against*, accept the other theory.
4. Change someone's description, then find the change in History and undo it.
5. Delete an entry and bring it back.
6. Add a new character on a phone.
7. Right-click entries, and use only the ⋯ buttons on a phone. Which row did you
   look for and not find on the first level?
8. Find a companion and the Mind Palace without the side menu.

Points most likely to need another round:

- Is **Use as clue** three levels deep (mystery, theory, text) too much?
- Is Edit under ⋯ on characters fine, while other entries show an Edit button?
- Do known facts read well as a list under the description?
- Should the DM be told when a player accepts a theory that is wrong?
- Do players find History, or should it be visible on the page?

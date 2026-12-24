# Documentation

Start with the guide for your task. References describe how things work now;
the backlog lists future work; design notes hold open questions. Links to add-on repositories assume they are
checked out next to this one.

## Run a campaign site

| Task | Read |
| --- | --- |
| Install, configure or update the server | [Self-hosting](SELF_HOSTING.md) |
| Install or update add-ons, including from private GitHub repositories | [Add-on installation](SELF_HOSTING.md#add-on-installation) |
| Back up, restore or recover access | [Backups](SELF_HOSTING.md#backups) and [password recovery](SELF_HOSTING.md#password-changes-and-access-recovery) |
| Choose a ruleset, books or service providers | [Rules and sources](reference/RULES_SOURCES.md) |
| Set the site's languages or see what is translated | [Languages](reference/LOCALIZATION.md) |
| Recover Markdown drafts or customize collection views | [Editing and browsing](reference/EDITOR_BROWSING.md) |
| Write characters, locations and plans for import, by hand or with an agent | [Campaign bundles](reference/CAMPAIGN_BUNDLES.md) and DM Tools [content generation](../../addon-dm-tools/docs/AGENT_GENERATION.md) |
| Start entries from an Obsidian vault | [Obsidian vault](reference/OBSIDIAN_VAULT.md) |
| Use quick search, activity and map editing | [Search, activity and maps](reference/SEARCH_ACTIVITY_MAP.md) |
| Build characters, automatic saving and DM grants | [Character sheet workflow](../../addon-dnd-character-sheets/docs/WORKFLOW.md) |

## Develop the host or an add-on

Begin with [Contributing](../CONTRIBUTING.md) and [Architecture](ARCHITECTURE.md).
Add-on authors start with the [authoring guide](../examples/addons/AUTHORING.md),
then the [API reference](../examples/addons/API_V3.md) and the
[machine-readable contracts](../contracts/addons/v3/).

| Area | References |
| --- | --- |
| Records, access and mutations | [Core data](reference/CORE_DATA.md), [authentication](reference/AUTHENTICATION.md) |
| Clients outside the web app (Android companion) | [Client API](reference/CLIENT_API.md) |
| Files and durable storage | [Media](reference/MEDIA.md), [blobs](reference/BLOBS.md), [backups](reference/BACKUP_RESTORE.md) |
| Live updates | [Event stream](reference/EVENT_STREAM.md) |
| Campaign views | [Maps](reference/MAPS.md), [editing and browsing](reference/EDITOR_BROWSING.md), [performance](reference/PERFORMANCE.md) |
| Packages and browser add-ons | [Package lifecycle](reference/PACKAGE_LIFECYCLE.md), [browser add-ons](reference/BROWSER_ADDONS.md), [shared UI](reference/UI_FOUNDATIONS.md) |
| Interface languages and translations | [Languages](reference/LOCALIZATION.md) |
| Add-on data, content and services | [Add-on data](reference/ADDON_DATA.md), [content](reference/CONTENT.md), [service broker](reference/SERVICE_BROKER.md), [rule details](reference/RULE_DETAILS.md) |
| Native workers | [Supervision](reference/WORKER_SUPERVISION.md), [worker broker](reference/WORKER_BROKER.md) |

## Planning, decisions and open questions

| Kind | Where | Lifetime |
| --- | --- | --- |
| Future work for all TTRPG repositories | [BACKLOG.md](BACKLOG.md): owner checks, next, undecided, later, ideas, watch-for | Entry deleted when done |
| Problems the owner has not decided yet | [design/](design/), marked **Undecided** | Until a decision becomes an ADR |
| Accepted design decisions and their reasons | [decisions/](decisions/) ([template](decisions/TEMPLATE.md)) | Kept current; edit or delete when the decision changes |
| A plan for the change in progress | `plans/` (git-ignored) | Deleted when the change lands |

Currently undecided: the
[knowledge and investigation model](design/knowledge-and-investigation.md)
(mystery clues, character facts and open questions, Mind Palace). Leave that
area as it is until the owner decides.

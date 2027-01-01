import { LitElement, html, nothing } from "lit";
import type { MapLocation } from "./campaign-map.js";
import { searchable, searchTokens } from "./campaign-search.js";
import { UiLocalizationController } from "./ui-localization.js";

/** Finds a location on the open map; a choice arrives as `map-location-chosen`. */
export class CodexMapSearch extends LitElement {
  static override properties = {
    locations: { attribute: false },
    query: { state: true },
    active: { state: true },
  };
  declare locations: readonly MapLocation[];
  declare private query: string;
  /** The highlighted result, or -1 while the pointer and arrows have not chosen one. */
  declare private active: number;
  readonly #ui = new UiLocalizationController(this);

  constructor() {
    super();
    this.locations = [];
    this.query = "";
    this.active = -1;
  }

  protected override createRenderRoot() {
    return this;
  }

  clear(): void {
    this.query = "";
    this.active = -1;
  }

  protected override render() {
    const results = this.#results();
    const listed = this.query !== "" && results.length > 0;
    const active = listed && this.active < results.length ? this.active : -1;
    const label = this.#ui.t("map.search");
    return html`<div class="sc-search-wrap"><input class="sc-search" type="search" role="combobox"
      aria-autocomplete="list" aria-expanded=${listed ? "true" : "false"} aria-controls="map-search-results"
      aria-activedescendant=${active >= 0 ? `map-search-result-${active}` : nothing}
      aria-label=${label} placeholder=${label} .value=${this.query}
      @input=${(event: Event) => {
        this.query = (event.target as HTMLInputElement).value;
        this.active = -1;
      }}
      @keydown=${(event: KeyboardEvent) => this.#key(event, results)} />
      ${
        this.query === ""
          ? nothing
          : html`<button type="button" class="sc-search-clear" aria-label=${this.#ui.t("map.clearSearch")}
        title=${this.#ui.t("map.clearSearch")} @click=${this.#restart}>×</button>
      <div class="sc-search-results">${
        results.length === 0
          ? html`<p class="sc-search-empty" role="status">${this.#ui.t("map.noResults")}</p>`
          : html`<div id="map-search-results" role="listbox" aria-label=${label}>${results.map(
              (location, index) => html`<div role="option" id=${`map-search-result-${index}`}
            aria-selected=${index === active ? "true" : "false"} @pointerdown=${(event: PointerEvent) => event.preventDefault()}
            @click=${() => this.#choose(location)}>${location.name}</div>`,
            )}</div>`
      }</div>`
      }
    </div>`;
  }

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("active") && this.active >= 0)
      this.querySelector(`#map-search-result-${this.active}`)?.scrollIntoView({ block: "nearest" });
  }

  #results(): readonly MapLocation[] {
    const tokens = searchTokens(this.query);
    if (tokens.length === 0) return [];
    return this.locations
      .filter((location) =>
        tokens.every((token) => searchable(`${location.name} ${location.title}`).includes(token)),
      )
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name, this.#ui.locale, { numeric: true }) ||
          a.key.localeCompare(b.key),
      );
  }

  /** Arrows move the highlight, Enter takes it (or the only match), Escape clears. */
  #key(event: KeyboardEvent, results: readonly MapLocation[]): void {
    if (event.isComposing) return;
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && results.length > 0) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      this.active =
        this.active < 0 || this.active >= results.length
          ? step > 0
            ? 0
            : results.length - 1
          : (this.active + step + results.length) % results.length;
    } else if (event.key === "Enter") {
      const choice = results[this.active] ?? (results.length === 1 ? results[0] : undefined);
      if (choice === undefined) return;
      event.preventDefault();
      this.#choose(choice);
    } else if (event.key === "Escape" && this.query !== "") {
      event.preventDefault();
      this.#restart();
    }
  }

  readonly #restart = (): void => {
    this.clear();
    this.querySelector<HTMLInputElement>(".sc-search")?.focus();
  };

  #choose(location: MapLocation): void {
    this.dispatchEvent(new CustomEvent<MapLocation>("map-location-chosen", { detail: location }));
  }
}

if (!customElements.get("codex-map-search"))
  customElements.define("codex-map-search", CodexMapSearch);

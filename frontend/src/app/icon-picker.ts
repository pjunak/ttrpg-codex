import { html, nothing, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import {
  createUiIcon,
  storedIconName,
  storedIconToken,
  uiIcon,
  type UiIconName,
} from "../ui/icons/index.js";
import { uiText } from "./ui-localization.js";

/** The icons an entry, the party, a status, a map view or a menu section can carry. */
const pickableIcons: readonly UiIconName[] = Object.freeze([
  "shield",
  "blades",
  "dagger",
  "axe",
  "hammer",
  "bow",
  "gauntlet",
  "bolt",
  "flame",
  "frost",
  "poison",
  "crown",
  "fortress",
  "scales",
  "flag",
  "anvil",
  "chains",
  "anchor",
  "ship",
  "gem",
  "coin",
  "mask",
  "harp",
  "orb",
  "spell",
  "candle",
  "artifacts",
  "history",
  "heart",
  "skull",
  "cross",
  "star",
  "sparkle",
  "sun",
  "moon",
  "tree",
  "rose",
  "feather",
  "mountain",
  "wave",
  "dragon",
  "wolf",
  "bird",
  "horse",
  "snake",
  "spider",
  "monster",
  "companions",
  "characters",
  "party",
  "mysteries",
  "library",
  "world-map",
  "locations",
  "globe",
  "eye",
  "search",
  "clock",
  "target",
  "warning",
]);

export interface IconPickerOptions {
  readonly name: string;
  readonly label: string;
  /** The stored value: `icon:<name>`, or empty for the default. */
  readonly value: string;
  /** What shows while no icon is chosen. */
  readonly fallback?: UiIconName | undefined;
  readonly disabled?: boolean;
  readonly help?: TemplateResult | typeof nothing;
  readonly onChoose?: (value: string) => void;
}

/** One icon chosen from the active style's emblems; the form submits its stored value. */
export function iconPicker({
  name,
  label,
  value,
  fallback,
  disabled = false,
  help = nothing,
  onChoose,
}: IconPickerOptions) {
  const selected = storedIconName(value);
  const shown = (icon: UiIconName | undefined) => (icon ? uiIcon(icon) : "–");
  const choice = (icon: UiIconName | undefined) => {
    const title = icon?.replaceAll("-", " ") ?? uiText("Default icon");
    return html`<label class="icon-field-choice" title=${title}>
      <input type="radio" name=${name} value=${icon ? storedIconToken(icon) : ""} aria-label=${title}
        .checked=${icon === selected} />
      <span aria-hidden="true">${shown(icon ?? fallback)}</span>
    </label>`;
  };
  const icons =
    selected === undefined || pickableIcons.includes(selected)
      ? pickableIcons
      : [selected, ...pickableIcons];
  // A new callback each render, so a re-render with a new value resyncs the preview.
  return html`<fieldset class="icon-field" ?disabled=${disabled}
      @change=${(event: Event) => {
        const input = event.target as HTMLInputElement;
        syncPreview(event.currentTarget as Element, fallback);
        onChoose?.(input.value);
      }}
      ${ref((field) => syncPreview(field, fallback))}>
      <legend>${label}</legend>
      <details class="icon-field-choices">
        <summary aria-label=${`${label}: ${uiText("Choose an icon")}`}>
          <span class="icon-field-preview" aria-hidden="true"></span> ${uiText("Choose an icon")}</summary>
        <div class="icon-field-grid">${choice(undefined)}${icons.map(choice)}</div>
      </details>
      ${help}
    </fieldset>`;
}

/**
 * Shows the chosen icon in the closed picker. The preview's children are set
 * only here, never by Lit: a form reads its controls when it is saved and does
 * not re-render on every choice.
 */
function syncPreview(field: Element | undefined, fallback: UiIconName | undefined): void {
  const preview = field?.querySelector(".icon-field-preview");
  if (!field || !preview) return;
  const chosen = field.querySelector<HTMLInputElement>("input:checked")?.value;
  const icon = storedIconName(chosen) ?? fallback;
  if (icon) preview.replaceChildren(createUiIcon(preview.ownerDocument, icon));
  else preview.textContent = "–";
}

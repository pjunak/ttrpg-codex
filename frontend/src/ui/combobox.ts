import {
  highlightRow,
  labelWords,
  optionDetails,
  optionRow,
  placePopup,
  trackPopup,
} from "./popup.js";
import { createUiIcon } from "./icons/index.js";
import { folded, messages, onFormReset, setAttribute, type ControlHandle } from "./messages.js";

let sequence = 0;

/** Enhance a native single select: its value, form association and events remain authoritative. */
export function enhanceCombobox(select: HTMLSelectElement): ControlHandle {
  const document = select.ownerDocument,
    window = document.defaultView!,
    scope = new AbortController(),
    signal = scope.signal;
  const id = `codex-options-${++sequence}`,
    wrapper = document.createElement("div"),
    input = document.createElement("input"),
    toggle = document.createElement("button");
  const popup = document.createElement("div"),
    list = document.createElement("div"),
    status = document.createElement("p"),
    error = document.createElement("small"),
    details = optionDetails(document, () => messages(select).details);
  const labels = [...(select.labels ?? [])].map((label) => ({
    label,
    forValue: label.getAttribute("for"),
  }));
  const hidden = select.hidden,
    tabIndex = select.getAttribute("tabindex"),
    ariaHidden = select.getAttribute("aria-hidden");
  wrapper.className = "ui-combobox";
  wrapper.dataset["uiGenerated"] = "";
  input.className = "ui-control";
  input.id = `${id}-input`;
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.dataset["uiGenerated"] = "";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", id);
  input.setAttribute("aria-expanded", "false");
  toggle.className = "ui-button ui-combo-toggle";
  toggle.type = "button";
  toggle.tabIndex = -1;
  const syncToggleIcon = (): void => {
    toggle.replaceChildren(createUiIcon(document, "chevron-down", { className: "ui-icon-sm" }));
  };
  syncToggleIcon();
  popup.className = "ui-popup";
  popup.popover = "manual";
  popup.hidden = true;
  popup.dataset["uiGenerated"] = "";
  list.id = id;
  list.setAttribute("role", "listbox");
  status.className = "ui-help";
  status.setAttribute("role", "status");
  status.setAttribute("aria-atomic", "true");
  error.id = `${id}-error`;
  error.className = "ui-error";
  error.hidden = true;
  error.setAttribute("role", "alert");
  popup.append(list, status, details.element);
  wrapper.append(input, toggle, error, popup);
  select.after(wrapper);
  // Keep the real select successful for FormData/required/reset; invalid focus is redirected below.
  select.hidden = true;
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  for (const { label } of labels) label.htmlFor = input.id;
  let open = false,
    disposed = false,
    composing = false,
    query = "",
    active = -1,
    shown: HTMLOptionElement[] = [],
    openScope: AbortController | undefined;
  const blocked = (): boolean =>
    select.matches(":disabled") ||
    ["loading", "error"].includes(select.dataset["uiOptionsState"] ?? "");
  // An empty first option is the "nothing chosen" state: it reads as the field's
  // placeholder and is listed only as a way back from a chosen, optional value.
  const placeholder = (): HTMLOptionElement | undefined => {
    const first = select.options[0];
    return first?.value === "" && first.parentElement === select ? first : undefined;
  };
  const selectedLabel = (): string => {
    const selected = select.selectedOptions[0];
    return selected === undefined || selected === placeholder() ? "" : selected.label;
  };
  const position = (): void => {
    if (!open) return;
    const rect = input.getBoundingClientRect();
    placePopup(window, rect, popup, {
      width: rect.width + toggle.offsetWidth,
      maxHeight: details.element.hidden ? 360 : 460,
    });
  };
  const close = (): void => {
    open = false;
    active = -1;
    query = "";
    openScope?.abort();
    openScope = undefined;
    if (popup.matches(":popover-open")) popup.hidePopover();
    popup.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    input.value = selectedLabel();
  };
  const highlight = (index: number): void => {
    active = index;
    highlightRow(list, input, index);
    const selected = select.selectedOptions[0];
    details.update(shown, shown[index] ?? (selected === placeholder() ? undefined : selected));
  };
  const disabledOption = (option: HTMLOptionElement): boolean =>
    option.disabled ||
    (option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled);
  const choose = (option: HTMLOptionElement): void => {
    if (blocked() || disabledOption(option) || !select.contains(option)) return;
    const changed = select.selectedIndex !== option.index;
    select.selectedIndex = option.index;
    error.hidden = true;
    close();
    refresh();
    input.focus({ preventScroll: true });
    if (changed) {
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };
  const render = (): void => {
    const previous = shown[active],
      state = select.dataset["uiOptionsState"],
      empty = placeholder(),
      all = [...select.options].filter(
        (option) =>
          !option.hidden &&
          !option.closest("optgroup[hidden]") &&
          (option !== empty || (!select.required && !option.selected)) &&
          folded(`${option.label} ${option.dataset["uiKeywords"] ?? ""}`).includes(folded(query)),
      );
    const labelCounts = new Map<string, number>();
    for (const option of select.options)
      labelCounts.set(option.label, (labelCounts.get(option.label) ?? 0) + 1);
    shown = blocked() ? [] : all.slice(0, 100);
    list.replaceChildren();
    shown.forEach((option, index) => {
      const row = optionRow(
        document,
        `${id}-${option.index}`,
        option,
        (labelCounts.get(option.label) ?? 0) > 1 ? option.value : "",
      );
      row.classList.toggle("ui-option-clear", option === empty);
      row.classList.toggle("ui-option-current", option.selected && option !== empty);
      row.setAttribute("aria-disabled", String(disabledOption(option)));
      row.addEventListener("click", () => choose(option));
      row.addEventListener("pointermove", () => {
        if (!disabledOption(option) && active !== index) highlight(index);
      });
      list.append(row);
    });
    status.textContent =
      state === "loading"
        ? messages(select).loading
        : state === "error"
          ? (select.dataset["uiOptionsMessage"] ?? messages(select).empty)
          : !shown.length
            ? messages(select).empty
            : all.length > 100
              ? messages(select).narrow
              : "";
    status.hidden = !status.textContent;
    highlight(previous && !disabledOption(previous) ? shown.indexOf(previous) : -1);
    position();
  };
  const show = (filter = ""): void => {
    if (select.matches(":disabled") || disposed) return;
    query = filter;
    if (!open) {
      open = true;
      popup.hidden = false;
      popup.showPopover();
      input.setAttribute("aria-expanded", "true");
      openScope = new AbortController();
      trackPopup(wrapper, position, close, openScope.signal);
    }
    render();
  };
  const refresh = (): void => {
    if (disposed) return;
    syncToggleIcon();
    input.disabled = toggle.disabled = select.matches(":disabled");
    toggle.setAttribute("aria-label", messages(select).show);
    setAttribute(input, "placeholder", placeholder()?.label ?? null);
    const labelText = labels.map(({ label }) => labelWords(label)).join(" ");
    setAttribute(input, "aria-label", select.getAttribute("aria-label") ?? (labelText || null));
    setAttribute(input, "aria-labelledby", select.getAttribute("aria-labelledby"));
    setAttribute(list, "aria-label", input.getAttribute("aria-label"));
    setAttribute(list, "aria-labelledby", input.getAttribute("aria-labelledby"));
    setAttribute(
      input,
      "aria-describedby",
      [select.getAttribute("aria-describedby"), !error.hidden ? error.id : ""]
        .filter(Boolean)
        .join(" ") || null,
    );
    setAttribute(input, "aria-required", select.required ? "true" : null);
    setAttribute(
      input,
      "aria-invalid",
      !error.hidden ? "true" : select.getAttribute("aria-invalid"),
    );
    setAttribute(
      input,
      "aria-busy",
      select.dataset["uiOptionsState"] === "loading" ? "true" : null,
    );
    if (input.disabled && open) close();
    if (!open) input.value = selectedLabel();
    else render();
  };
  input.addEventListener(
    "input",
    (event) => {
      event.stopPropagation();
      if (!composing && !(event as InputEvent).isComposing) show(input.value);
    },
    { signal },
  );
  input.addEventListener("change", (event) => event.stopPropagation(), { signal });
  input.addEventListener(
    "compositionstart",
    () => {
      composing = true;
    },
    { signal },
  );
  input.addEventListener(
    "compositionend",
    () => {
      composing = false;
      show(input.value);
    },
    { signal },
  );
  input.addEventListener(
    "click",
    () => {
      if (!open) {
        show();
        input.select();
      }
    },
    { signal },
  );
  toggle.addEventListener("pointerdown", (event) => event.preventDefault(), { signal });
  toggle.addEventListener(
    "click",
    () => {
      if (open) close();
      else show();
      input.focus();
    },
    { signal },
  );
  input.addEventListener(
    "keydown",
    (event) => {
      if (event.isComposing || composing || event.keyCode === 229) return;
      if (event.key === "Escape" && open) {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key === "Tab") {
        close();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (event.altKey && event.key === "ArrowUp") {
          close();
          return;
        }
        if (!open) show();
        const step = event.key === "ArrowDown" ? 1 : -1;
        let next = active < 0 ? (step > 0 ? 0 : shown.length - 1) : active + step;
        while (next >= 0 && next < shown.length && disabledOption(shown[next]!)) next += step;
        if (next >= 0 && next < shown.length) highlight(next);
      } else if (event.key === "Enter" && open) {
        event.preventDefault();
        event.stopPropagation();
        const option = shown[active];
        if (option) choose(option);
      }
    },
    { signal },
  );
  wrapper.addEventListener(
    "focusout",
    (event) => {
      if (!wrapper.contains(event.relatedTarget as Node | null)) close();
    },
    { signal },
  );
  select.addEventListener(
    "change",
    () => {
      error.hidden = true;
      close();
      refresh();
    },
    { signal },
  );
  select.addEventListener(
    "invalid",
    (event) => {
      event.preventDefault();
      error.textContent = select.validationMessage || messages(select).required;
      error.hidden = select.closest("[data-ui-field]") !== null;
      refresh();
      input.focus();
    },
    { signal },
  );
  onFormReset(select.form, signal, () => {
    error.hidden = true;
    close();
    refresh();
  });
  refresh();
  return {
    refresh,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      close();
      scope.abort();
      wrapper.remove();
      select.hidden = hidden;
      setAttribute(select, "tabindex", tabIndex);
      setAttribute(select, "aria-hidden", ariaHidden);
      for (const { label, forValue } of labels)
        if (label.htmlFor === input.id) setAttribute(label, "for", forValue);
    },
  };
}

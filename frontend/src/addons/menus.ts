import { contextMenuRequestEvent, isContextMenuRequest } from "../app/context-menu-request.js";
import type { ContextMenuItem } from "../ui/context-menu.js";
import type { UiIconName } from "../ui/icons/index.js";

/** The add-on half of a menu row; the host draws it and owns its behavior. */
export interface AddonMenuItem {
  readonly label: string;
  readonly icon?: UiIconName;
  readonly detail?: string;
  readonly disabled?: boolean | string;
  readonly checked?: boolean;
  readonly danger?: boolean;
  readonly separator?: boolean;
  readonly run?: () => void;
  readonly children?: readonly AddonMenuItem[];
  readonly searchable?: boolean;
}

export interface AddonMenu {
  readonly title: string;
  readonly items: readonly AddonMenuItem[];
}

/**
 * Answers the app's context-menu requests inside `root` until `signal` aborts.
 * A nested provider that already answered keeps its menu.
 */
export function provideMenu(
  root: HTMLElement,
  find: (target: Element) => AddonMenu | undefined,
  signal: AbortSignal,
): void {
  root.addEventListener(
    contextMenuRequestEvent,
    (event) => {
      if (!isContextMenuRequest(event) || event.detail.items.length > 0) return;
      const menu = find(event.target as Element);
      if (menu === undefined) return;
      event.detail.items.push(...menu.items.map((item) => hostItem(item, signal)));
      event.detail.title = menu.title;
    },
    { signal },
  );
}

/** A menu left open while its add-on stops must not call into the stopped add-on. */
function hostItem(item: AddonMenuItem, signal: AbortSignal): ContextMenuItem {
  const { run, children, ...look } = item;
  return {
    ...look,
    ...(run === undefined
      ? {}
      : {
          run: () => {
            if (!signal.aborted) run();
          },
        }),
    ...(children === undefined
      ? {}
      : { children: children.map((child) => hostItem(child, signal)) }),
  };
}

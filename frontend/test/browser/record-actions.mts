import type { Locator, Page } from "playwright";

/** A menu entry by its label alone; a row's detail text is part of its accessible name. */
export function menuEntry(page: Page, label: string): Locator {
  return page
    .getByRole("menuitem")
    .filter({ has: page.locator(".ui-menu-label").getByText(label, { exact: true }) });
}

/** Runs an entry of the page's own "⋮" menu; `group` is the menu it sits in, such as Set. */
export async function recordAction(page: Page, label: string, group?: string): Promise<void> {
  await page.locator(".record-toolbar [data-record-menu]").click();
  if (group !== undefined) await menuEntry(page, group).click();
  await menuEntry(page, label).click();
}

/** Opens the full form from the page's menu, or from a card's with its address. */
export async function editEntry(page: Page, card?: string): Promise<void> {
  if (card === undefined) return recordAction(page, "Edit");
  await page.locator(`.ui-card-action[data-record-menu="${card}"]`).first().click();
  await menuEntry(page, "Edit").click();
}

/** Opens a character's text for editing. */
export async function editWiki(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Edit Overview", exact: true }).click();
}

/** Reveals or hides the open record through its audience button. */
export async function changeAudience(page: Page, label: string): Promise<void> {
  await page.locator(".record-audience").click();
  await menuEntry(page, label).click();
}

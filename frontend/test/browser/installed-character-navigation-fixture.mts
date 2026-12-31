import type { Locator } from "playwright";

export async function characterTab(sheet: Locator, tab: string): Promise<void> {
  const dialog = sheet.locator("dialog[open]");
  // A picker may return to Backpack before closing the parent dialog.
  for (let depth = 0; depth < 3 && (await dialog.count()); depth++)
    await dialog.locator(":scope > button, .character-window-close").last().click();
  await sheet.locator("#dnd-tab-" + tab).click();
}

export async function inventoryView(sheet: Locator): Promise<void> {
  await sheet.locator("#dnd-tab-tools").waitFor();
  await sheet
    .page()
    .waitForFunction(
      () => !document.querySelector(".addon-dnd-character")?.hasAttribute("aria-busy"),
    );
  await characterTab(sheet, "equipment");
  await sheet.locator('[data-focus-key="storage/open"]').click();
  const groups = sheet.locator('[data-details-key="pack/containers"]');
  if (
    (await groups.count()) &&
    !(await groups.evaluate((node) => (node as HTMLDetailsElement).open))
  )
    await groups.locator(":scope > summary").click();
}

export async function equipmentView(sheet: Locator): Promise<void> {
  await sheet.locator("#dnd-tab-tools").waitFor();
  await sheet
    .page()
    .waitForFunction(
      () => !document.querySelector(".addon-dnd-character")?.hasAttribute("aria-busy"),
    );
  await characterTab(sheet, "equipment");
  const controls = sheet.locator('[data-details-key="equipment/controls"]');
  if (
    (await controls.count()) &&
    !(await controls.evaluate((node) => (node as HTMLDetailsElement).open))
  )
    await controls.locator(":scope > summary").click();
}

// Damage is typed into the HP field.
export async function applyDamage(sheet: Locator, amount: number): Promise<void> {
  await characterTab(sheet, "sheet");
  const hp = sheet.locator('[data-focus-key="vitals/current-hp"]');
  await hp.fill("-" + amount);
  await hp.press("Enter");
}

// Rests open a window that lists what returns; finishing applies it.
export async function takeRest(sheet: Locator, name: string): Promise<void> {
  await sheet.getByRole("button", { name, exact: true }).click();
  const finish = sheet.locator('dialog[open] [data-focus-key="rest/finish"]');
  if (await finish.count()) await finish.click();
}

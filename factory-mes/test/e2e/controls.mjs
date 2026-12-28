import assert from "node:assert/strict";

export async function expand(trigger) {
  await trigger.click();
  // Select content is portalled outside the form, including inside dialogs.
  const menu = trigger.page().getByRole("listbox");
  await menu.getByRole("option").first().waitFor({ state: "attached" });
  await menu.waitFor();
  return menu;
}

export async function choose(trigger, name) {
  const menu = await expand(trigger);
  await menu.getByRole("option", { name, exact: true }).click();
  await menu.waitFor({ state: "hidden" });
  assert.equal((await trigger.innerText()).trim(), name);
}

export async function toggle(control, checked = true) {
  const target = String(checked);
  if ((await control.getAttribute("aria-checked")) !== target)
    await control.click();
  assert.equal(await control.getAttribute("aria-checked"), target);
}

export async function confirmRelease(p) {
  const dialog = p.getByRole("alertdialog");
  await dialog.getByText(/下发/).first().waitFor();
  await dialog.getByRole("button", { name: "确认", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
}

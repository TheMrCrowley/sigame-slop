async function acceptIfAsked(page) {
  const confirm = page.locator(".actionDialog[open] button[type=submit]");
  if (await confirm.isVisible()) await confirm.click();
}
module.exports = { acceptIfAsked };

const { acceptIfAsked } = require("./dialogs.cjs");
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const path = require("node:path");
const env = {
  ...process.env,
  PORT: "34671",
  QUIZ_DATA: "data/library-" + process.pid,
  QUIZ_LIBRARY: path.resolve("tests"),
  QUIZ_LIBRARY_LAN: "0",
};
const server = spawn(process.execPath, ["dist/server.cjs"], {
  env,
  stdio: ["ignore", "pipe", "inherit"],
});
let b, h;
(async () => {
  await once(server.stdout, "data");
  b = await chromium.launch({ channel: "chrome" });
  h = await b.newPage({ viewport: { width: 1366, height: 768 } });
  h.setDefaultTimeout(7500);

  const errors = [];
  h.on("pageerror", (e) => errors.push(e.message));
  const click = (a) =>
    h
      .locator("[data-a=" + a + "]")
      .first()
      .click();
  await h.goto("http://localhost:" + env.PORT);
  await click("create");
  await h.waitForSelector("#local");
  const code = new URL(h.url()).searchParams.get("room");
  assert(
    !(
      await fetch("http://localhost:" + env.PORT + "/library?c=" + code, {
        headers: { "X-Key": "guest" },
      })
    ).ok,
  );
  await h.fill("#local", "Тест");
  await click("add");
  await click("library");
  await h.waitForSelector(".libDialog [role=status]", { state: "hidden" });
  const total = await h.locator(".libGrid article").count();
  assert(total > 0);
  await h.getByLabel("Сортировка").selectOption("count");
  await h.getByRole("button", { name: "Список", exact: true }).click();
  await h.getByRole("button", { name: "Плитки", exact: true }).click();
  console.log(
    "Loaded",
    total,
    "covers",
    await h.locator(".libCover img").count(),
  );
  if (process.env.CAPTURE) await h.screenshot({ path: "catalogue.png" });
  await h.getByRole("button", { name: "Случайный" }).click();
  await h.getByRole("button", { name: "К списку" }).click();
  await h.locator(".libStar").first().click();
  await h.getByText("Избранные", { exact: true }).click();
  assert.equal(await h.locator(".libGrid article").count(), 1);
  await h.locator(".libSearch input").fill("never find this title");
  assert.equal(await h.locator(".libGrid article").count(), 0);
  await h.locator(".libSearch input").fill("");
  await click("libraryPreview");
  await h.keyboard.press("Escape");
  assert(await h.locator(".libOpen:focus").count());
  await click("libraryPreview");
  await click("libraryCheck");
  await h.waitForSelector(".libDialog [role=status]", {
    state: "hidden",
    timeout: 60000,
  });
  console.log(await h.locator(".libReport").innerText());
  assert.match(await h.locator(".libReport").innerText(), /Медиа проверены/);
  await click("libraryPick");
  await h.waitForSelector(".preview");
  const test = h.locator("[data-a=checkPack]");
  if (await test.count()) {
    await test.click();
    await h
      .locator(".packCheck [role=status]")
      .filter({ hasText: "Медиа проверены" })
      .waitFor();
  }
  await click("start");
  await h.waitForSelector(".board");
  await click("reset");
  await acceptIfAsked(h);
  await h.waitForSelector("#local");
  await click("library");
  await h.waitForSelector(".libDialog [role=status]", { state: "hidden" });
  await h.getByText("Сыгранные", { exact: true }).click();
  assert.equal(await h.locator(".libGrid article").count(), 1);
  assert.deepEqual(errors, []);
  console.log("Library OK");
})()
  .catch(async (e) => {
    console.error(e);
    if (h) console.error((await h.innerText("body")).slice(-1000));
    process.exitCode = 1;
  })
  .finally(async () => {
    await b?.close();
    server.kill();
  });

const { acceptIfAsked } = require("./dialogs.cjs");
const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
const { spawn } = require("node:child_process"),
  { once } = require("node:events");
const base = "http://localhost:34663",
  env = {
    ...process.env,
    PORT: "34663",
    QUIZ_DATA: "data/rejoin-" + process.pid,
    QUIZ_LIBRARY: require("node:path").resolve("tests"),
  };
let b, server;
async function start() {
  server = spawn(process.execPath, ["dist/server.cjs"], {
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(server.stdout, "data");
}
async function stop() {
  const exited = once(server, "exit");
  server.kill();
  await exited;
  server = null;
}
async function page(ctx) {
  const p = await ctx.newPage();
  p.setDefaultTimeout(7500);
  p.on("dialog", (d) => d.accept());
  p.on("pageerror", (e) => console.error(e));
  return p;
}
async function resume(ctx) {
  const p = await page(ctx);
  await p.goto(base);
  await p.click(".recent summary");
  await p.click("[data-a=resumeSeat]");
  return p;
}
(async () => {
  await start();
  b = await chromium.launch({ channel: "chrome" });
  const host = await b.newContext(),
    player = await b.newContext({ viewport: { width: 375, height: 720 } });
  let h = await page(host),
    p = await page(player);
  const act = (page, action) => page.click("[data-a=" + action + "]");
  await h.goto(base);
  await act(h, "create");
  await h.waitForSelector("#local");
  const url = h.url(),
    code = new URL(url).searchParams.get("room");
  await p.goto(url);
  assert(
    await p
      .locator("[data-a=join]")
      .evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <= innerHeight &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
  );
  await p.fill("#name", "Аня");
  await act(p, "join");
  await p.waitForSelector("[data-a=ready]");
  assert.equal(
    (
      await p.request.get(base + "/library?c=" + code, {
        headers: { "X-Key": "guest" },
      })
    ).ok(),
    false,
  );
  const seatKey = () =>
    p.evaluate((c) => sessionStorage.getItem("room:" + c), code);
  const original = await seatKey();
  assert.ok(original);
  async function reenter(selector) {
    await p.close();
    p = await page(player);
    await p.goto(url);
    await p.waitForSelector(".entryResume");
    assert.equal(await p.locator("[data-a=join]").count(), 0);
    await act(p, "anotherName");
    await p.fill("#name", " Аня ");
    await act(p, "join");
    await p.waitForSelector(selector);
    assert.equal(await seatKey(), original);
  }
  await reenter("[data-a=ready]");
  const other = await b.newContext();
  const stranger = await page(other);
  await stranger.goto(url);
  await stranger.fill("#name", "Аня");
  await act(stranger, "join");
  await stranger.getByText("Введите уникальное имя").waitFor();
  assert.equal(
    await stranger.evaluate((c) => sessionStorage.getItem("room:" + c), code),
    null,
  );
  await other.close();
  await h.setInputFiles("#file", "tests/legacy.siq");
  await h.waitForSelector(".preview");
  await act(h, "start");
  await p.waitForSelector("[data-a=choose]");
  await reenter("[data-a=choose]");
  await act(h, "more");
  await act(h, "sessions");
  await h.fill(".sessionTools input", "Перед выбором");
  await act(h, "saveGame");
  await h.waitForSelector(".savedGame");
  await h.keyboard.press("Escape");
  await p.close();
  await h.close();
  await stop();
  await start();
  h = await resume(host);
  p = await resume(player);
  await p.waitForSelector("[data-a=choose]");
  await h.waitForSelector(".board");
  assert.equal(h.url(), url);
  await h.waitForFunction(
    () => !document.body.innerText.includes("Подключите пакет заново"),
  );
  await act(p, "choose");
  await p.waitForSelector("#front img");
  assert(
    await p
      .locator("#front img")
      .first()
      .evaluate(async (el) => {
        await el.decode();
        return el.naturalWidth > 0;
      }),
  );
  await act(h, "reveal");
  await acceptIfAsked(h);
  await h.waitForSelector("[data-a=next]");
  await act(h, "next");
  await h.waitForSelector(".board");
  await act(h, "undo");
  await h.waitForSelector("[data-a=next]");
  await act(h, "undo");
  await h.waitForSelector("[data-a=reveal]");
  await act(h, "reset");
  await acceptIfAsked(h);
  await h.waitForSelector("#local");
  await act(h, "more");
  await act(h, "sessions");
  await act(h, "loadGame");
  await acceptIfAsked(h);
  await h.waitForSelector(".pauseBanner");
  await act(h, "pause");
  await p.waitForSelector("[data-a=choose]");
  await act(p, "choose");
  await p.waitForSelector("#front img");
  await act(h, "more");
  await act(h, "sessions");
  await act(h, "deleteGame");
  await acceptIfAsked(h);
  await h.waitForSelector(".savedGame", { state: "detached" });
  console.log(
    "Manual save/restore, two-step undo, reopened host and player tabs, room, source archive, media and guest access OK",
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await b?.close();
    if (server) await stop();
  });

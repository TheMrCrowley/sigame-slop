const { acceptIfAsked } = require("./dialogs.cjs");
const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  decode = require("jsqr"),
  { spawn } = require("node:child_process"),
  { once } = require("node:events");
const base = "http://localhost:34334",
  dir = "data/test-screen-" + process.pid;
let server, b;
async function start() {
  server = spawn(process.execPath, ["dist/server.cjs"], {
    env: { ...process.env, PORT: "34334", QUIZ_DATA: dir },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(server.stdout, "data");
}
async function stop() {
  const exited = once(server, "exit");
  server.kill();
  await exited;
}
async function scan(page) {
  const [w, data] = await page
    .locator("#qr")
    .evaluate((c) => [
      c.width,
      Array.from(c.getContext("2d").getImageData(0, 0, c.width, c.height).data),
    ]);
  return decode(Uint8ClampedArray.from(data), w, w).data;
}
(async () => {
  await start();
  b = await chromium.launch({ channel: "chrome" });
  const ctx = await b.newContext(),
    h = await ctx.newPage(),
    tv = await ctx.newPage(),
    w = await b.newPage({ viewport: { width: 375, height: 720 } });
  for (const p of [h, tv, w]) {
    p.setDefaultTimeout(7500);
    p.on("pageerror", console.error);
  }
  const click = (p, a) => p.click("[data-a=" + a + "]");
  await h.goto(base);
  await h.waitForSelector(".entry");
  // Exercise the real asset route and CSP for the winter illustration.
  await h.evaluate(async () => {
    const background = getComputedStyle(
      document.body,
      "::before",
    ).backgroundImage;
    const image = new Image();
    image.src = background.match(/^url\("(.+)"\)$/)[1];
    await image.decode();
  });
  await click(h, "create");
  await h.waitForSelector("#local");
  await tv.goto(h.url() + "&screen");
  const url = await scan(h);
  assert.equal(await scan(tv), url);
  await tv.click("#fullscreen");
  await tv.waitForSelector(".tv-idle");
  assert.equal(await tv.isVisible("header"), false);
  await w.goto(h.url());
  await click(w, "watch");
  await w.getByText("Режим наблюдателя").waitFor();
  await h.fill("#local", "Денис");
  await click(h, "add");
  await tv.waitForSelector(".roster div");
  await click(h, "demo");
  await h.click("[data-a=advancedRules]");
  await h.click("#ruleTab1");
  await h.fill("#delay", "0");
  await click(h, "doneRules");
  if (process.env.CAPTURE)
    await h.screenshot({ path: "host.png", fullPage: true });
  await click(h, "start");
  await tv.waitForSelector(".board");
  await tv.waitForSelector(".themeRoll span");
  await click(h, "skipIntro");
  await tv.waitForSelector(".introCard", { state: "detached", timeout: 1800 });
  assert(await tv.evaluate(() => document.fullscreenElement !== null));
  assert.equal(await tv.locator("#qr").count(), 0);

  for (const reducedMotion of ["reduce", "no-preference"]) {
    await h.emulateMedia({ reducedMotion });
    await tv.emulateMedia({ reducedMotion });
    await tv.evaluate(() => document.body.classList.toggle("tv"));
    await click(h, "advance");
    await h.waitForSelector(".actionDialog[open]");
    assert(
      await tv.evaluate(
        () => document.fullscreenElement === document.documentElement,
      ),
    );
    for (const page of [h, tv])
      assert(
        await page.evaluate(
          () => document.documentElement.scrollHeight <= innerHeight + 1,
        ),
      );
    await h.keyboard.press("Escape");
    await h.waitForSelector(".actionDialog", { state: "detached" });
    await h.waitForSelector(".board");
    await h.click("#theme");
  }
  await h.click(".identity");
  await click(h, "score");
  await h.fill(".actionDialog input", "50");
  await h.keyboard.press("Enter");
  await h.locator(".identity").getByText("50", { exact: true }).waitFor();
  assert(await tv.evaluate(() => !!document.fullscreenElement));
  await click(h, "undo");
  await h.locator(".identity").getByText("0", { exact: true }).waitFor();
  await tv.mouse.move(110, 120);
  await tv.click("#fullscreen");
  await tv.waitForSelector("header");
  await click(h, "pick");
  await w.waitForSelector("#front");
  assert.equal(await w.locator("[data-a=buzz]").count(), 0);
  assert(!(await w.content()).includes("Меркурий"));
  await h.bringToFront();
  await h.waitForSelector("[data-a=buzz]");
  await h.keyboard.press("1");
  await h.waitForSelector("[data-a=yes]");
  await stop();
  await h.waitForSelector("aside");
  await start();
  await h.waitForSelector("aside", { state: "hidden", timeout: 15000 });
  await click(h, "yes");
  await w.getByText("Меркурий").waitFor();
  h.once("dialog", (d) => d.accept());
  await h.reload();
  await click(h, "next");
  await h.waitForSelector(".board");
  assert.equal(await h.locator(".identity b").innerText(), "100");

  await tv.bringToFront();
  await tv.click("#fullscreen");
  await tv.waitForFunction(() => !!document.fullscreenElement);
  await click(h, "advance");
  await h.click(".actionDialog button[type=submit]");
  await h.getByText("Открытия").waitFor();
  assert(await tv.evaluate(() => !!document.fullscreenElement));
  await tv.mouse.move(120, 110);
  await tv.click("#fullscreen");
  await tv.waitForSelector("header");
  await click(h, "advance");
  await acceptIfAsked(h);
  await h.waitForSelector(".endBoard");
  await click(h, "reset");
  await acceptIfAsked(h);
  await h.setInputFiles("#file", "tests/media.siq");
  await h.getByText("Клипы").waitFor();
  await click(h, "start");
  await click(h, "pick");
  await tv.waitForFunction(() => {
    const a = document.querySelector("audio");
    return a && !a.paused && a.currentTime > 0;
  });
  await tv.waitForFunction(() => {
    const v = document.querySelector(".liveFile video");
    return v && !v.paused && v.currentTime > 0;
  });
  assert(await tv.evaluate(() => document.querySelector("audio").paused));
  await click(h, "reset");
  await acceptIfAsked(h);
  await h.waitForSelector("#local");
  await tv.setViewportSize({ width: 1280, height: 720 });
  await tv.waitForSelector("header");
  await w.setViewportSize({ width: 320, height: 640 });
  for (let i = 1; i < 16; i++) {
    const name = "Александра Сергеевна " + i;
    await h.fill("#local", name);
    await click(h, "add");
    await h.getByTitle(name, { exact: true }).waitFor();
  }
  for (const page of [tv, w]) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator(".roster div").nth(15).waitFor();
    for (const blue of [false, true]) {
      await page.evaluate(
        (value) => document.body.classList.toggle("tv", value),
        blue,
      );
      assert(
        await page.evaluate(
          () =>
            document.documentElement.scrollHeight <= innerHeight + 1 &&
            document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      const names = await page.locator(".roster div").allTextContents();
      assert.equal(new Set(names.map((n) => n.split(" ")[0])).size, 16);
    }
  }
  console.log("QR, screen, observer, reconnect, score, WAV and WebM OK");
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await b?.close();
    server?.kill();
  });

const { chromium } = require("playwright"),
  assert = require("node:assert");
const server = require("child_process").spawn(
  process.execPath,
  ["dist/server.cjs"],
  {
    env: {
      ...process.env,
      PORT: "34442",
      QUIZ_DATA: "data/test-" + process.pid,
    },
  },
);
(async () => {
  let b, h, p, t;
  try {
    await require("node:events").once(server.stdout, "data");
    b = await chromium.launch({ channel: "chrome" });
    h = await b.newPage();
    p = await b.newPage({ viewport: { width: 375, height: 720 } });
    t = await b.newPage();
    for (const page of [h, p, t]) {
      page.setDefaultTimeout(7500);
      page.on("pageerror", console.error);
    }
    server.stderr.on("data", (x) => console.log(x.toString()));
    const click = (page, a) => page.click("[data-a=" + a + "]");
    await h.goto("http://localhost:34442");
    await click(h, "create");
    await h.waitForSelector("#local");
    for (const [page, name] of [
      [p, "Оля"],
      [t, "Ира"],
    ]) {
      await page.goto(h.url());
      await page.fill("#name", name);
      await click(page, "join");
      await h.getByText(new RegExp(name)).first().waitFor();
    }
    const w = await b.newPage({ viewport: { width: 375, height: 720 } });
    w.setDefaultTimeout(7500);
    await w.goto(h.url());
    await click(w, "watch");
    await w.click(".cast");
    await w.waitForSelector("#qr");
    await w.waitForSelector(".tv-idle");
    assert(!(await w.isVisible("nav")));
    await w.mouse.move(110, 120);
    await w.click("#fullscreen");
    await w.waitForFunction(() => !document.fullscreenElement);
    await w.waitForSelector("nav");
    await p.click('[aria-label="Настройки"]');
    await p.click("#theme");
    await p.getByText(/Режим пульта/).click();
    await p.click('[aria-label="Закрыть"]');
    await p.waitForSelector("body.tv");
    await click(h, "demo");
    await h.click("[data-a=advancedRules]");
    await h.click("#ruleTab1");
    await h.fill("#delay", "0");
    await h.click("[data-a=doneRules]");
    await click(h, "start");
    await click(p, "choose");
    await p.waitForSelector(".handset .pad.ready");
    assert(!(await p.isVisible("#front")));
    await w.getByText("История").click();
    await w
      .locator(".feed")
      .getByText(/Орбита/)
      .waitFor();
    await p.click(".remoteSwitch");
    await p.waitForSelector("#front");
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.click(".remoteSwitch");
    await p.waitForSelector(".handset .pad.ready");
    await click(p, "buzz");
    await p.waitForSelector(".pad.own");
    await click(h, "yes");
    await p.waitForSelector(".outcome");
    await w.getByText(/Вопросы · 1/).click();
    await w.locator(".feed summary").click();
    await w.locator(".feed").getByText("Меркурий").waitFor();
    await w.getByText("Ход игры").click();
    await w.locator(".leaderTrack meter").waitFor();
    await w.getByText("Рейтинг").click();
    await w.waitForSelector(".ranking");
    await w.click(".cast");
    await w.waitForSelector(".solution");
    assert.equal(await w.locator("#front").count(), 0);
    await w.getByText("Меркурий").waitFor();
    assert(!(await w.isVisible("nav")));
    console.log("Audience OK");
  } catch (e) {
    console.error(e);
    for (const page of [h, p, t])
      if (page) console.log(await page.innerText("body"));
    process.exitCode = 1;
  } finally {
    await b?.close();
    server.kill();
  }
})();

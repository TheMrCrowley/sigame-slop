const { acceptIfAsked } = require("./dialogs.cjs");
const { chromium } = require("playwright");
const { spawn } = require("node:child_process"),
  { once } = require("node:events");
const assert = require("node:assert/strict");
const server = spawn(process.execPath, ["dist/server.cjs"], {
  env: { ...process.env, PORT: "34336", QUIZ_DATA: "data/host-" + process.pid },
  stdio: ["ignore", "pipe", "inherit"],
});
let h, b;
(async () => {
  await once(server.stdout, "data");
  b = await chromium.launch({ channel: "chrome" });
  h = await b.newPage({ viewport: { width: 1366, height: 768 } });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }),
    tv = await b.newPage();
  const errors = [];
  for (const page of [h, p, tv]) {
    page.setDefaultTimeout(5500);
    page.on("pageerror", (e) => errors.push(e.message));
  }
  const click = (a, page = h) => page.click("[data-a=" + a + "]");
  await h.goto("http://localhost:34336");
  await click("create");
  await h.waitForSelector("#local");
  await p.goto(h.url());
  await p.fill("#name", "Антон");
  await click("join", p);
  await click("ready", p);
  await h.getByText("Готов", { exact: false }).first().waitFor();
  await tv.goto(h.url() + "&screen");
  await h.fill("#local", "Денис");
  await click("add");
  await h.getByText("Денис").waitFor();
  await click("demo");
  await h.click("[data-a=advancedRules]");
  await h.click("#ruleTab1");
  assert.equal(await h.inputValue("#readingSpeed"), "0");
  await h.selectOption("#readingSpeed", "15");
  await h.click("#ruleTab0");
  await h.check("#manual");
  await h.check("#late");
  await h.click("#ruleTab1");
  await h.fill("#time", "999");
  await h.click("#ruleTab2");
  await click("doneRules");
  await h.waitForSelector("#time:focus");
  await h.fill("#time", "45");
  await h.press("#time", "Enter");
  await click("advancedRules");
  assert(await h.isChecked("#manual"));
  await h.click("#ruleTab1");
  assert.equal(await h.inputValue("#time"), "45");
  assert.equal(await h.inputValue("#readingSpeed"), "15");
  assert(await h.isDisabled("#readingSpeed"));
  await h.keyboard.press("Escape");
  if (process.env.CAPTURE)
    await h.screenshot({ path: "lobby.png", fullPage: true });
  await click("more");
  await h.keyboard.press("Escape");
  assert(await h.locator("[data-a=more]:focus").count());
  await click("start");
  const settings = h.locator('[title="Правила игры"]');
  await settings.click();
  for (const name of ["Правила", "Таймеры", "Медиа"]) {
    await h.getByRole("tab", { name, exact: true }).click();
    assert(
      await h
        .locator(".rulePanel:visible")
        .evaluate(
          (el) =>
            el.scrollHeight <= el.clientHeight &&
            el.scrollWidth <= el.clientWidth,
        ),
    );
  }
  await h.keyboard.press("ArrowLeft");
  await h.fill("#time", "999");
  await h.click("#ruleTab0");
  await click("rules");
  await h.waitForSelector("#time:focus");
  await h.fill("#time", "44");
  await h.click("#ruleTab2");
  await click("rules");
  await h.waitForSelector(".ruleDrawer", { state: "hidden" });
  await settings.click();
  await h.click(".ruleReset");
  await h.keyboard.press("Escape");
  await settings.click();
  await h.click("#ruleTab1");
  assert.equal(await h.inputValue("#time"), "44");
  await h.keyboard.press("Escape");
  await click("choose", p);
  await h.waitForSelector("[data-a=release]");
  assert(await p.locator(".buzz").isDisabled());
  await click("release");
  await click("buzz", p);
  await h.waitForSelector("[data-a=yes]");
  if (process.env.CAPTURE)
    await h.screenshot({ path: "desk.png", fullPage: true });
  await h.keyboard.press("Space");
  await p.waitForSelector(".pauseBanner");
  await h.waitForSelector(".pauseBanner");
  await h.keyboard.press("Space");
  await h.waitForSelector("[data-a=yes]");
  await h.waitForSelector(".pauseBanner", { state: "hidden" });
  await h.keyboard.press("Enter");
  await h.waitForSelector("[data-a=next]");
  await h.keyboard.press("Control+z");
  await h.waitForSelector("[data-a=yes]");
  assert.equal(await h.locator(".identity b").first().innerText(), "0");
  await h.keyboard.press("Backspace");
  await h.waitForSelector("[data-a=buzz]");
  await h.keyboard.press("2");
  await h.waitForSelector("[data-a=yes]");
  await click("yes");
  await click("next");
  await h.waitForSelector(".spent");

  await h.click(".spent");
  await acceptIfAsked(h);
  await h.waitForSelector("[data-a=release]");
  await click("release");
  await h.waitForSelector("[data-a=buzz]:enabled");
  await h.keyboard.press("2");
  await click("yes");
  await click("next");
  await click("advance");
  await acceptIfAsked(h);
  await h.getByText("Открытия").waitFor();
  await click("advance");
  await acceptIfAsked(h);
  await h.waitForSelector(".endBoard");
  await click("reset");
  await acceptIfAsked(h);
  await h.setInputFiles("#file", "tests/media.siq");
  await h.getByText("Клипы").first().waitFor();
  await h.click("[data-a=advancedRules]");
  await h.uncheck("#manual");
  await h.click("#ruleTab2");
  await h.uncheck("#autoMedia");
  await h.click("#ruleTab1");
  await h.fill("#delay", "0");
  await click("doneRules");
  await click("start");
  await click("pick");
  await tv.waitForSelector("audio", { state: "attached" });
  await click("mute");
  await tv.waitForFunction(() => document.querySelector("audio").muted);
  await click("playback");
  await tv.waitForFunction(() => !document.querySelector("audio").paused);
  await h.bringToFront();
  await h.waitForSelector("[data-a=playback] svg.lucide-pause");
  await h.keyboard.press("1");
  await h.waitForSelector("[data-a=no]");
  await tv.waitForFunction(() => document.querySelector("audio").paused);
  await click("no");
  await tv.waitForFunction(() => !document.querySelector("audio").paused);
  assert.deepEqual(errors, []);
  console.log(
    "Host: readiness, timers, shortcuts, undo, replay, remote media OK",
  );
})()
  .catch(async (e) => {
    console.error(e);
    if (h) console.log(await h.innerText("body"));
    process.exitCode = 1;
  })
  .finally(async () => {
    await b?.close();
    server.kill();
  });

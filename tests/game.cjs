const { acceptIfAsked } = require("./dialogs.cjs");
const { chromium } = require("playwright"),
  assert = require("node:assert");
const server = require("child_process").spawn(
  process.execPath,
  ["dist/server.cjs"],
  {
    env: {
      ...process.env,
      PORT: "34329",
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
    await h.goto("http://localhost:34329");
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
    await click(h, "demo");
    await h.click("[data-a=advancedRules]");
    await h.click("#ruleTab1");
    await h.fill("#delay", "2");
    await h.fill("#time", "5");
    await h.click("[data-a=doneRules]");
    await click(h, "start");
    await click(p, "choose");
    await click(p, "buzz");
    await p.locator("#signal").filter({ hasText: "Фальстарт" }).waitFor();
    await t.locator("#signal").filter({ hasText: "Можно" }).waitFor();
    await click(t, "buzz");
    await click(h, "no");
    await t.getByText(/Вы уже отвечали/).waitFor();
    await click(p, "buzz");
    await click(h, "resume");
    await h.waitForSelector("#signal");
    await p.waitForTimeout(500);
    await click(p, "buzz");
    await click(h, "yes");
    await click(p, "next");
    await click(p, "choose");
    await t.locator("#signal").filter({ hasText: "Можно" }).waitFor();
    await click(t, "buzz");
    await click(h, "yes");
    await click(t, "next");
    await t.waitForSelector("[data-a=choose]");
    console.log(await t.innerText(".scores"));
    await t.locator("[data-a=choose]").nth(1).click();
    await h.waitForSelector("#signal");
    await h.waitForSelector("[data-a=next]", { timeout: 10000 });
    console.log("timeout OK");

    await h.waitForTimeout(300);
    await click(h, "next");
    const observer = await b.newPage({ viewport: { width: 375, height: 720 } });
    observer.setDefaultTimeout(7500);
    await observer.goto(h.url());
    await click(observer, "watch");
    await observer
      .locator(".choosing")
      .filter({ hasText: "Вопрос выбирает Ира" })
      .waitFor();
    await t.waitForSelector(".choosing.mine");
    await t.locator("[data-a=choose]").last().click();
    const bar = observer.getByRole("progressbar", { name: "До сигнала" });
    await bar.waitFor();
    await observer.waitForSelector(".readingFill");
    await observer.waitForFunction(() => {
      const fill = document.querySelector(".readingFill");
      if (!fill) return false;
      const style = getComputedStyle(fill);
      const position = parseFloat(style.backgroundPositionX);
      return style.backgroundClip === "text" && position > 0 && position < 100;
    });
    assert.equal(await observer.locator("[data-a=decline]").count(), 0);
    await bar.waitFor({ state: "detached" });
    await Promise.all([click(t, "decline"), click(p, "decline")]);
    await observer.getByText("Ньютон", { exact: true }).waitFor();
    await observer.close();
    await click(h, "next");
    await click(h, "advance");
    await acceptIfAsked(h);
    await h.getByText("Открытия").waitFor();
    await click(h, "pick");
    await h.locator(".stakes button").first().click();
    assert.equal(await h.inputValue("#entry0"), "25");
    await h.fill("#entry0", "20");
    await click(h, "wager");
    await h.waitForTimeout(300);
    await h.fill("#entry1", "20");
    await h.locator("[data-a=wager]").nth(1).click();
    await h.waitForTimeout(300);
    await click(h, "begin");
    await click(h, "reveal");
    await acceptIfAsked(h);
    await click(h, "right");
    await h.waitForTimeout(300);
    await click(h, "right");
    await h.waitForTimeout(300);
    await click(h, "next");
    await h.waitForSelector(".endBoard");
    for (const page of [h, p, t]) {
      await page.waitForSelector(".rostrum");
      const leaders = await page
        .locator('.rostrum [data-rank="1"]')
        .evaluateAll((nodes) =>
          nodes.map((el) => [
            el.offsetHeight,
            el.offsetTop,
            getComputedStyle(el).backgroundColor,
          ]),
        );
      assert.equal(leaders.length, 2);
      assert.deepEqual(leaders[0], leaders[1]);
    }
    for (const width of [1280, 1366]) {
      await h.setViewportSize({ width, height: width === 1280 ? 720 : 768 });
      const reset = h.locator(".endBoard [data-a=reset]");
      await h.waitForTimeout(200);
      assert(
        await reset.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          for (let p = el.parentElement; p; p = p.parentElement) {
            const box = p.getBoundingClientRect();
            if (
              getComputedStyle(p).overflowY !== "visible" &&
              (rect.bottom > box.bottom + 1 || rect.top < box.top - 1)
            )
              return false;
          }
          return (
            rect.bottom <= innerHeight + 1 &&
            rect.top >= 0 &&
            el.contains(
              document.elementFromPoint(
                rect.x + rect.width / 2,
                rect.y + rect.height / 2,
              ),
            )
          );
        }),
        "Новая игра видна без прокрутки",
      );
    }
    await h.getByRole("button", { name: "Номинации" }).click();
    await h.waitForSelector(".awards");
    await h.getByRole("button", { name: "Статистика" }).click();
    const download = h.waitForEvent("download");
    await h.click(".saveScores");
    assert.match((await download).suggestedFilename(), /\.csv$/);
    await click(h, "reset");
    await acceptIfAsked(h);
    await h.setInputFiles("#file", "tests/legacy.siq");
    await h.getByText("Legacy").waitFor();
    await click(h, "start");
    await click(p, "choose");
    await t.waitForSelector("img");
    console.log("media OK");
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

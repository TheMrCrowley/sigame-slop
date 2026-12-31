const { acceptIfAsked } = require("./dialogs.cjs");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");

const port = "34582";
const server = spawn(process.execPath, ["dist/server.cjs"], {
  env: {
    ...process.env,
    PORT: port,
    QUIZ_DATA: "data/rehearsal-" + process.pid,
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const action = (page, name) => page.locator("[data-a=" + name + "]");

async function checkPoint(tv, x, y) {
  await tv.waitForSelector(".pointFrame .pointPin");
  for (const [width, height] of [
    [1280, 720],
    [960, 620],
    [1600, 900],
  ]) {
    await tv.setViewportSize({ width, height });
    for (const full of [false, true]) {
      if (full) await tv.click("#fullscreen");
      await tv.waitForFunction(
        (enabled) => !!document.fullscreenElement === enabled,
        full,
      );
      const error = await tv.locator(".pointFrame").evaluate(
        async (frame, [x, y]) => {
          const img = frame.querySelector("img");
          await img.decode();
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          const image = img.getBoundingClientRect(),
            pin = frame.querySelector(".pointPin").getBoundingClientRect();
          return [
            pin.left + pin.width / 2 - image.left - x * image.width,
            pin.top + pin.height / 2 - image.top - y * image.height,
          ];
        },
        [x, y],
      );
      assert(
        error.every((value) => Math.abs(value) <= 1),
        "Смещение метки " + error,
      );
      if (full) await tv.evaluate(() => document.exitFullscreen());
    }
  }
}

async function rehearse(browser, blue) {
  const page = async (width, height) => {
    const tab = await browser.newPage({
      viewport: { width, height },
      reducedMotion: "reduce",
    });
    tab.setDefaultTimeout(7500);
    await tab.addInitScript((flag) => {
      localStorage.tv = flag ? "1" : "0";
    }, blue);
    return tab;
  };
  const h = await page(1366, 768),
    tv = await page(1280, 720),
    p = await page(375, 720),
    other = await page(320, 640),
    viewer = await page(375, 720);

  const click = (name) => action(h, name).first().click();
  await h.goto("http://localhost:" + port);
  await click("create");
  await h.waitForSelector("#local");
  await tv.goto(h.url() + "&screen");
  await tv.waitForSelector("#qr");
  await viewer.goto(h.url());
  await action(viewer, "watch").click();
  for (const [tab, name] of [
    [p, "Аня"],
    [other, "Борис"],
  ]) {
    await tab.goto(h.url());
    await tab.fill("#name", name);
    await action(tab, "join").click();
    await h.getByText(name).first().waitFor();
  }
  await h.setInputFiles("#file", "demo/rehearsal.siq");
  await h.waitForSelector(".preview");
  await click("start");
  await click("advance");
  await acceptIfAsked(h);
  for (const [price, mustPass, theme] of [
    [200, true, "Геометрия"],
    [300, false, "Время"],
  ]) {
    await h.getByRole("button", { name: "Назначение · " + price }).click();
    const hint = mustPass
      ? "Передайте вопрос другому игроку"
      : "Можно оставить себе или передать";
    for (const tab of [h, p, other, viewer, tv]) {
      await tab.getByText(hint, { exact: true }).waitFor();
    }
    assert.equal(
      await h.locator("#target option").first().isDisabled(),
      mustPass,
    );
    assert.equal(await h.inputValue("#target"), mustPass ? "1" : "0");
    const heading = tv.locator(".airTop b");
    const cost = mustPass ? "300" : "600";
    assert.equal(
      (await heading.innerText()).trim(),
      mustPass ? "Назначение" : "Назначение · 600",
    );
    await click("assign");
    await heading.filter({ hasText: theme + " · " + cost }).waitFor();
    await click(mustPass ? "no" : "yes");
    await click("next");
  }
  for (const price of [100, 300]) {
    await h.getByRole("button", { name: "Для всех · " + price }).click();
    const point = price === 300;
    if (point) {
      await tv.waitForSelector(".stillImage img");
      assert.equal(await tv.locator(".pointPin").count(), 0);
    }
    const replies = point
      ? ["51.00%, 50.00%", "49.00%, 50.00%"]
      : ["Пятьдесят шесть", "Сорок два"];
    for (const [i, tab] of [p, other].entries()) {
      if (point)
        await tab
          .locator(".pinTarget")
          .press(i === 0 ? "ArrowRight" : "ArrowLeft");
      else await tab.fill("#entry" + i, replies[i]);
      await action(tab, "write").click();
      await h.waitForFunction(
        ([index, value]) =>
          document.querySelector("#entry" + index)?.value === value,
        [i, replies[i]],
      );
    }
    await click("reveal");
    await acceptIfAsked(h);
    for (const tab of [p, other, viewer]) {
      await tab.locator(".sealedBet").nth(1).waitFor();
      for (const [i, owner] of [p, other].entries()) {
        const row = await tab.locator(".sealedBet").nth(i).innerText();
        assert(row.includes("Ожидает оценки"));
        assert.equal(row.includes(replies[i]), tab === owner);
        assert(
          (await h.locator(".finalVerdict").nth(i).innerText()).includes(
            replies[i],
          ),
        );
      }
    }
    if (point) await checkPoint(tv, 0.5, 0.5);
    await click("right");
    await viewer
      .locator(".finalVerdict")
      .filter({ hasText: replies[0] })
      .waitFor();
    assert(!(await viewer.innerText("body")).includes(replies[1]));
    await click("wrong");
    await viewer
      .locator(".finalVerdict")
      .filter({ hasText: replies[1] })
      .waitFor();
    await click("next");
  }
  await click("advance");
  await acceptIfAsked(h);
  await h.getByRole("button", { name: "Точка · 100" }).click();
  await p.fill("#entry0", "50");
  await action(p, "wager").click();
  await h.waitForFunction(
    () => document.querySelector("#entry0")?.value === "50",
  );
  await click("begin");
  await p.waitForSelector(".pinTarget");
  await click("reveal");
  await acceptIfAsked(h);
  await checkPoint(tv, 0.75, 0.25);
  await Promise.all([h, p, other, tv, viewer].map((tab) => tab.close()));
}

(async () => {
  await once(server.stdout, "data");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const blue of [false, true]) await rehearse(browser, blue);
    console.log(
      "Rehearsal: secret assignment, private replies, point alignment OK",
    );
  } finally {
    await browser.close();
  }
})()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => server.kill());

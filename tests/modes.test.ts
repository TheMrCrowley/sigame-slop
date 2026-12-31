import { test, expect } from "vitest";
import { demo } from "../src/pack";
import { room } from "../server/room";
import { command, due } from "../server/director";
import { state } from "../server/game";
import type { Question } from "../src/model";
function play(options: Partial<Question>) {
  const r = room(),
    pack = demo();
  Object.assign(pack.rounds[0].items[0], options);
  for (const name of ["Ира", "Ян"]) command(r, r.host, "add", name);
  command(r, r.host, "start", {
    ...pack,
    rules: { ...r.rules, autoNext: true, revealTogether: true },
  });
  command(r, r.host, "pick", { i: 0, links: {} });
  return r;
}
test.each(["point", "all"] as const)(
  "Общий ответ %s без ставки и без утечки",
  (collective) => {
    const r = play({ kind: "Для всех", collective, seconds: 15 }),
      [a, b] = r.players;
    expect(r.until - r.readyAt).toBe(15000);
    expect(() => command(r, a.token, "buzz", 0)).toThrow();
    command(r, a.token, "write", { value: "50%, 50%" });
    expect(state(r, b.token).players[0].reply).toBeUndefined();
    expect(state(r, r.host).players[0].reply).toBe("50%, 50%");
    command(r, r.host, "reveal", null);
    expect(due(r)).toBe(0);
    expect(state(r, b.token).players[0].reply).toBeUndefined();
    command(r, r.host, "mark", { i: 0, ok: true });
    expect(state(r, b.token).players[0].reply).toBe("50%, 50%");
    expect(() => command(r, r.host, "next", null)).toThrow();
    command(r, r.host, "mark", { i: 1, ok: false });
    expect(r.players.map((v) => v.score)).toEqual([100, -100]);
    command(r, r.host, "next", null);
    expect(r.stage).toBe("board");
    expect(state(r, "guest").players[0].reply).toBeUndefined();
  },
);
test.each(["point", "all"] as const)(
  "До оценки %s виден только автору и ведущему",
  (collective) => {
    const r = play({ kind: "Для всех", collective });
    const [a, b] = r.players;
    const [first, second] =
      collective === "point" ? ["51%, 50%", "49%, 50%"] : ["56", "42"];
    command(r, a.token, "write", { value: first });
    command(r, b.token, "write", { value: second });
    command(r, r.host, "reveal", null);
    const replies = (key: string) => state(r, key).players.map((v) => v.reply);
    expect(replies(a.token)).toEqual([first, undefined]);
    expect(replies(b.token)).toEqual([undefined, second]);
    expect(replies(r.host)).toEqual([first, second]);
    expect(replies("guest")).toEqual([undefined, undefined]);
    command(r, r.host, "mark", { i: 0, ok: true });
    expect(replies("guest")).toEqual([first, undefined]);
    expect(replies(b.token)).toEqual([first, second]);
    command(r, r.host, "undo", null);
    expect(replies("guest")).toEqual([undefined, undefined]);
    expect(replies(a.token)).toEqual([first, undefined]);
  },
);
test.each(["point", "all"] as const)(
  "В финале %s применяется ставка",
  (collective) => {
    const r = room(),
      pack = demo();
    const round = pack.rounds[1];
    Object.assign(round.items[0], { collective, kind: "Общий", price: 100 });
    for (const name of ["Ира", "Ян", "Юля"]) command(r, r.host, "add", name);
    command(r, r.host, "start", {
      ...pack,
      rounds: [round],
      rules: { ...r.rules, penalty: false },
    });
    const [a, b, c] = r.players;
    for (const i of [0, 1]) command(r, r.host, "score", { i, value: 500 });
    command(r, r.host, "pick", { i: 0, links: {} });
    expect(() => command(r, c.token, "wager", { value: 1 })).toThrow();
    command(r, a.token, "wager", { value: 50 });
    command(r, b.token, "wager", { value: 500 });
    command(r, r.host, "begin", null);
    const view = state(r, a.token);
    expect(view.question?.answerMode).toBe(collective);
    expect(view.question?.collective).toBeUndefined();
    expect(view.players.map((v) => v.ready)).toEqual([true, true, false]);
    expect(() => command(r, c.token, "write", { value: "A" })).toThrow();
    command(r, a.token, "write", { value: "50%, 50%" });
    command(r, r.host, "reveal", null);
    expect(state(r, c.token).players[0].reply).toBeUndefined();
    expect(() => command(r, r.host, "mark", { i: 2, ok: true })).toThrow();
    command(r, r.host, "mark", { i: 0, ok: true });
    expect(state(r, c.token).players[0].reply).toBe("50%, 50%");
    expect(() => command(r, r.host, "next", null)).toThrow();
    command(r, r.host, "mark", { i: 1, ok: false });
    command(r, r.host, "next", null);
    expect(r.stage).toBe("end");
    expect(r.players.map((v) => v.score)).toEqual([550, 0, 0]);
  },
);
test.each([true, false])("Без риска, вердикт %s", (ok) => {
  const r = play({ kind: "Без риска", noRisk: true });
  expect(r.turn).toBe(0);
  command(r, r.host, "judge", ok);
  expect(r.players[0].score).toBe(ok ? 200 : 0);
});
test.each([true, false])("Передача секрета обязательна · %s", (exclude) => {
  const r = play({
    kind: "Секрет",
    secret: {
      publicPrice: false,
      exclude,
      min: 100,
      max: 300,
      step: 100,
      theme: "Кино",
    },
  });
  for (const key of [r.players[0].token, r.players[1].token, "guest"]) {
    const view = state(r, key);
    expect(view.question?.mustPassSecret).toBe(exclude);
    expect(view.question?.secret).toBeUndefined();
    expect(view.question?.theme).not.toBe("Кино");
    expect(view.cost).toBe(0);
  }
  if (exclude) {
    expect(() => command(r, r.host, "assign", { i: 0, value: 100 })).toThrow();
    command(r, r.host, "remove", 1);
    expect(state(r, "guest").question?.mustPassSecret).toBe(false);
  }
  command(r, r.host, "assign", { i: 0, value: 100 });
  expect(r.turn).toBe(0);
  expect(state(r, "guest").question?.theme).toBe("Кино");
});
test.each([true, false])("Секрет, цена открыта %s", (publicPrice) => {
  const r = play({
    kind: "Секрет",
    secret: {
      publicPrice,
      exclude: true,
      min: 200,
      max: 800,
      step: 200,
      theme: "Кино",
    },
  });
  expect(state(r, "guest").cost).toBe(publicPrice ? 800 : 0);
  expect(state(r, "guest").question?.theme).not.toBe("Кино");
  for (const [i, value] of [
    [0, 400],
    [1, 300],
  ])
    expect(() => command(r, r.host, "assign", { i, value })).toThrow();
  command(r, r.host, "assign", { i: 1, value: 400 });
  expect(state(r, "guest").question?.theme).toBe("Кино");
  expect(r.cost).toBe(400);
});

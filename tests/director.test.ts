import { test, expect, vi, afterEach } from "vitest";
import {
  command,
  due,
  expire,
  finishMedia,
  mediaDue,
} from "../server/director";
import { state } from "../server/game";
import { room, reconcileSeats } from "../server/room";
import { demo } from "../src/pack";
import type { Rules } from "../src/model";

afterEach(() => vi.useRealTimers());
function setup(options: Partial<Rules> = {}) {
  vi.useFakeTimers();
  vi.setSystemTime(100000);
  const r = room(),
    host = r.host;
  const a = command(r, "guest", "join", "Антон")!.token;
  const b = command(r, "guest", "join", "Борис")!.token;
  const pack = demo();
  Object.assign(pack.rounds[0].items[0], {
    comment: "private",
    sources: ["memo"],
    answers: ["test"],
  });
  command(r, host, "start", {
    ...pack,
    rules: { ...r.rules, respond: 7, delay: 0, choice: 15, ...options },
  });
  return { r, host, a, b };
}
test.each(["Без риска", "Секрет", "Ставка"])("Таймер ответа · %s", (kind) => {
  for (const seconds of [17, undefined]) {
    const { r, host, a } = setup({ respond: 5 });
    const noRisk = kind === "Без риска";
    Object.assign(r.rounds[0].items[0], { kind, noRisk, seconds });
    command(r, a, "choose", 0);
    if (!noRisk) command(r, host, "assign", { i: 1, value: 100 });
    const duration = seconds ? 17000 : 5000;
    expect(r.deadline).toBe(Date.now() + duration);
    for (const action of ["repeat", "restart"] as const) {
      vi.advanceTimersByTime(2000);
      command(r, host, action, null);
      expect(r.duration).toBe(duration);
      expect(r.deadline).toBe(Date.now() + duration);
      expect(r.turn).toBe(noRisk ? 0 : 1);
    }
    command(r, host, "extend", null);
    expect(r.deadline).toBe(Date.now() + duration + 5000);
  }
});
test.each([520, 4500])(
  "Остаток %i мс после ошибки и снятия нажатия",
  (left) => {
    for (const forced of [false, true]) {
      for (const wrong of [false, true]) {
        const { r, host, a } = setup();
        command(r, a, "choose", 0);
        vi.advanceTimersByTime(r.until - Date.now() - left);
        if (forced) command(r, host, "force", 0);
        else command(r, a, "buzz", 0);
        vi.advanceTimersByTime(6000);
        if (wrong) command(r, host, "judge", false);
        else command(r, host, "resume", null);
        expect(r.players[0].miss).toBe(wrong);
        expect(r.duration).toBe(left);
        expect(due(r) - Date.now()).toBe(left);
        vi.advanceTimersByTime(left - 1);
        expect(expire(r)).toBe(false);
        vi.advanceTimersByTime(1);
        expect(expire(r)).toBe(true);
        expect(r.stage).toBe("answer");
      }
    }
  },
);
test("Назначение до сигнала не добавляет задержку к времени игры", () => {
  const { r, host, a } = setup({ delay: 3 });
  command(r, a, "choose", 0);
  command(r, host, "force", 1);
  command(r, host, "resume", null);
  expect(due(r) - Date.now()).toBe(30000);
});
test("Пауза замораживает нажатия и переносит сроки", () => {
  const { r, host, a } = setup({ delay: 3 });
  command(r, a, "choose", 0);
  command(r, a, "buzz", 0);
  const end = due(r);
  command(r, host, "pause", null);
  vi.advanceTimersByTime(8000);
  expect(() => command(r, a, "buzz", 0)).toThrow();
  expect(due(r)).toBe(0);
  command(r, host, "pause", null);
  expect(due(r)).toBe(end + 8000);
  expect(r.players[0].lock).toBe(113000);
  command(r, host, "extend", null);
  expect(due(r)).toBe(end + 13000);
});
test("Отмена восстанавливает счёт, отвечающего и таймер", () => {
  const { r, host, a } = setup();
  command(r, a, "choose", 0);
  command(r, a, "buzz", 0);
  vi.advanceTimersByTime(3000);
  command(r, host, "dispute", true);
  expect(r.players[0].score).toBe(100);
  vi.advanceTimersByTime(7000);
  command(r, host, "undo", null);
  expect(r.turn).toBe(0);
  expect(r.players[0].score).toBe(0);
  expect(r.deadline! - Date.now()).toBe(4000);
  command(r, host, "judge", false);
  expect(r.stage).toBe("play");
});
test("Закрытые кнопки, ручной сигнал и права ведущего", () => {
  const { r, host, a, b } = setup({ manual: true });
  command(r, a, "choose", 0);
  expect(state(r, b).question?.sources).toBeUndefined();
  expect(state(r, b).events).toBeUndefined();
  expect(state(r, host).question?.comment).toBe("private");
  expect(() => command(r, a, "buzz", 0)).toThrow();
  expect(() => command(r, b, "release", null)).toThrow();
  command(r, host, "release", null);
  command(r, b, "buzz", 1);
  expect(r.turn).toBe(1);
});
test("Переход по таймеру к следующему раунду", () => {
  const { r, a } = setup({ autoNext: true, display: 3, autoRound: true });
  r.rounds[0].items.length = 1;
  command(r, a, "choose", 0);
  vi.advanceTimersByTime(30000);
  expect(expire(r)).toBe(true);
  expect(r.stage).toBe("answer");
  vi.advanceTimersByTime(3000);
  expire(r);
  expect(r.round).toBe(1);
  expect(r.stage).toBe("board");
});
test("Смена роли и вход после старта", () => {
  const { r, host, a, b } = setup({ late: true });
  command(r, "guest", "join", "Саша");
  expect(r.players).toHaveLength(3);
  command(r, a, "choose", 1);
  command(r, host, "demote", 1);
  expect(state(r, b).removed).toBe("watch");
  expect(() => command(r, b, "buzz", 0)).toThrow();
  command(r, host, "kick", 1);
  expect(r.players).toHaveLength(1);
});
test.each([true, false])("Выбор только по ходу, медиа %s", (media) => {
  const { r, host, a, b } = setup();
  Object.assign(r.rules, { freePick: true });
  const q = r.rounds[0].items[0];
  Object.assign(q, { kind: "Без риска", noRisk: true });
  if (media) q.front = [{ ref: "pic", type: "image" }];
  expect(() => command(r, b, "choose", 0)).toThrow();
  expect(r.pending).toBeNull();
  command(r, host, "pass", 1);
  expect(() => command(r, a, "choose", 0)).toThrow();
  command(r, b, "choose", 0);
  if (media) {
    expect(r.pending).toBe(0);
    command(r, host, "pick", { i: 0, links: { pic: "url" } });
  }
  expect(r.pickedBy).toBe("Борис");
  expect(r.turn).toBe(1);
  command(r, host, "judge", false);
  command(r, host, "next", null);
  expect(r.chooser).toBe(1);
  Object.assign(r.rounds[0].items[1], {
    kind: "Секрет",
    secret: { exclude: true, min: 100, max: 100 },
  });
  command(r, host, "pick", { i: 1, links: {} });
  expect(() => command(r, host, "assign", { i: 1, value: 100 })).toThrow();
  command(r, host, "assign", { i: 0, value: 100 });
  expect(r.turn).toBe(0);
});
test("Выбор первого игрока сохраняется после перестановки", () => {
  const r = room();
  command(r, r.host, "add", "Оля");
  command(r, r.host, "add", "Ира");
  command(r, r.host, "pass", 1);
  command(r, r.host, "move", { from: 1, to: 0 });
  command(r, r.host, "start", { ...demo(), rules: r.rules });
  expect(r.players[r.chooser].name).toBe("Ира");
});
test("Повторный розыгрыш с сохранением прежних очков", () => {
  const { r, a, host } = setup();
  command(r, a, "choose", 0);
  command(r, host, "force", 0);
  command(r, host, "judge", true);
  command(r, host, "next", null);
  command(r, host, "reopen", 0);
  command(r, host, "pick", { i: 0, links: {} });
  expect(r.players[0].score).toBe(100);
  expect(r.stage).toBe("play");
});

test("Публичная история, статистика и отмена решения", () => {
  const { r, host, a, b } = setup({ delay: 2 });
  command(r, a, "choose", 0);
  command(r, b, "buzz", 1);
  expect(state(r, "guest").players[1].stats?.early).toBe(1);
  expect(JSON.stringify(state(r, "guest").feed)).not.toMatch(
    /private|memo|test/,
  );
  vi.advanceTimersByTime(2500);
  command(r, a, "buzz", 0);
  command(r, host, "judge", true);
  expect(state(r, a).players[0]).toMatchObject({
    delta: 100,
    verdict: true,
    stats: { right: 1, best: 1, fastest: 500, gain: 100, bestRound: 100 },
  });
  command(r, host, "undo", null);
  expect(state(r, a).players[0].stats?.right).toBe(0);
  expect(state(r, b).feed?.some((e) => e.text.includes("верно"))).toBe(false);
});

test("Медиа · пауза, отмотка, отдельный ответ и очередь до автоперехода", () => {
  const { r, host, a, b } = setup({
    autoMedia: true,
    autoNext: true,
    display: 2,
    rewind: 2,
  });
  const q = r.rounds[0].items[0];
  q.front = [{ url: "q", type: "audio" }];
  q.back = [
    { s: "Клип" },
    { url: "a", type: "video" },
    { url: "b", type: "audio" },
  ];
  command(r, host, "pick", { i: 0, links: {} });
  vi.advanceTimersByTime(5100);
  command(r, a, "buzz", 0);
  expect(r.playback).toMatchObject({ playing: false, position: 5.1 });
  command(r, host, "judge", false);
  expect(r.playback?.position).toBeCloseTo(3.1);
  expect(r.playback?.playing).toBe(true);
  command(r, b, "buzz", 1);
  command(r, host, "judge", true);
  expect(r.playback).toMatchObject({ index: 2, playing: true, position: 0 });
  r.playback!.length = 5;
  vi.advanceTimersByTime(5000);
  expect(due(r)).toBe(0);
  expect(finishMedia(r)).toBe(true);
  expect(r.playback?.index).toBe(3);
  r.playback!.length = 1;
  vi.advanceTimersByTime(1000);
  expect(finishMedia(r)).toBe(true);
  expect(mediaDue(r)).toBe(0);
  expect(expire(r)).toBe(true);
});
test("Ручной запуск и отключение паузы", () => {
  const { r, host, a } = setup({
    autoMedia: false,
    autoAnswer: false,
    pauseBuzz: false,
  });
  const q = r.rounds[0].items[0];
  q.front = [{ url: "q", type: "audio" }];
  q.back = [{ url: "a", type: "video" }];
  command(r, host, "pick", { i: 0, links: {} });
  expect(r.playback?.playing).toBe(false);
  command(r, host, "media", {
    index: 0,
    playing: true,
    volume: 0.5,
    position: 0,
  });
  command(r, a, "buzz", 0);
  expect(r.playback?.playing).toBe(true);
  command(r, host, "judge", true);
  expect(r.playback).toMatchObject({ playing: false, index: 1 });
});

test("Возврат ведущего в лобби с паузы сохраняет игроков и останавливает таймеры", () => {
  const { r, host, a, b } = setup();
  command(r, a, "choose", 0);
  command(r, a, "buzz", 0);
  expect(() => command(r, b, "reset", null)).toThrow();
  command(r, host, "judge", false);
  command(r, host, "pause", null);
  command(r, host, "reset", null);
  expect(r).toMatchObject({
    stage: "lobby",
    q: null,
    turn: null,
    pending: null,
    paused: 0,
    until: 0,
    final: false,
  });
  expect(r.players.map((v) => v.token)).toEqual([a, b]);
  expect(r.players.every((v) => !v.score && !v.miss && !v.lock)).toBe(true);
  expect(due(r)).toBe(0);
  expect(r.playback).toBeUndefined();
  expect(r.undo).toBeUndefined();
  command(r, host, "start", { ...demo(), rules: r.rules });
  command(r, a, "choose", 0);
  expect(r.stage).toBe("play");
});

test("На табло нумеруются принятые нажатия до смены вопроса", () => {
  const { r, a, b, host } = setup();
  command(r, a, "choose", 0);
  command(r, b, "buzz", 1);
  command(r, host, "resume", null);
  expect(state(r, "guest").players[1].buzzOrder).toBeUndefined();
  command(r, b, "buzz", 1);
  command(r, host, "judge", false);
  command(r, a, "buzz", 0);
  expect(state(r, "guest").players.map((p) => p.buzzOrder)).toEqual([2, 1]);
  command(r, host, "judge", true);
  command(r, host, "next", null);
  expect(state(r, "guest").players.every((p) => !p.buzzOrder)).toBe(true);
});

test("Номера мест сохраняются при смене порядка и не совпадают после восстановления", () => {
  const r = room();
  for (const name of ["Оля", "Ира", "Пётр"]) command(r, r.host, "add", name);
  command(r, r.host, "move", { from: 0, to: 2 });
  expect(state(r, r.host).players.map((v) => v.seat)).toEqual([2, 3, 1]);
  delete r.players[0].seat;
  r.players[2].seat = 3;
  reconcileSeats(r.players);
  expect(state(r, r.host).players.map((v) => v.seat)).toEqual([1, 3, 2]);
});

test("Пас без штрафа, защита от повторного ответа и переход к решению", () => {
  const { r, a, b, host } = setup({ autoNext: true, display: 5 });
  command(r, a, "choose", 0);
  expect(() => command(r, "guest", "decline", 0)).toThrow();
  command(r, a, "decline", 1);
  expect(state(r, a).players[0].passed).toBe(true);
  expect(r.stage).toBe("play");
  expect(() => command(r, a, "buzz", 0)).toThrow();
  expect(() => command(r, a, "decline", 0)).toThrow();
  command(r, b, "decline", 0);
  expect(r.stage).toBe("answer");
  expect(r.chooser).toBe(0);
  expect(r.players.map((v) => v.score)).toEqual([0, 0]);
  expect(r.deadline).toBe(Date.now() + 5000);
  command(r, host, "undo", null);
  expect(r.stage).toBe("play");
  expect(r.players[0].passed).toBe(true);
  command(r, b, "buzz", 1);
  command(r, host, "judge", false);
  expect(r.stage).toBe("answer");
  command(r, host, "next", null);
  command(r, a, "choose", 1);
  expect(r.players.some((v) => v.passed)).toBe(false);
});

test("Отсчёт, пауза, повтор и пас с пульта", () => {
  const { r, a, b, host } = setup({ delay: 3 });
  command(r, a, "choose", 0);
  expect(() => command(r, a, "decline", 0)).toThrow();
  command(r, host, "extend", null);
  expect(state(r, b).readingDuration).toBe(8000);
  command(r, host, "release", null);
  command(r, host, "pause", null);
  expect(() => command(r, a, "decline", 0)).toThrow();
  command(r, host, "pause", null);
  command(r, host, "decline", 0);
  command(r, host, "repeat", null);
  expect(r.players[0].passed).toBeFalsy();
  vi.advanceTimersByTime(3000);
  command(r, b, "buzz", 1);
  expect(() => command(r, a, "decline", 0)).toThrow();
  command(r, host, "judge", false);
  expect(() => command(r, b, "decline", 1)).toThrow();
  command(r, a, "decline", 0);
  expect(r.stage).toBe("answer");
});

test("Пас недоступен для письменного вопроса и при ручном ожидании", () => {
  const { r, a, host } = setup({ manual: true });
  command(r, a, "choose", 0);
  expect(() => command(r, a, "decline", 0)).toThrow();
  command(r, host, "release", null);
  command(r, a, "decline", 0);
  command(r, host, "kick", 1);
  expect(r.stage).toBe("answer");
  command(r, host, "next", null);
  Object.assign(r.rounds[0].items[1], {
    collective: "all",
    kind: "Письменный",
  });
  command(r, a, "choose", 1);
  expect(() => command(r, a, "decline", 0)).toThrow();
});

test("Скорость чтения задаёт общий сигнал по длине текста, без медиа и вариантов", () => {
  const { r, host, a } = setup({ readingSpeed: 10, delay: 1 });
  r.rounds[0].items[0].front = [
    { s: "Первая строка" },
    { ref: "picture", type: "image" },
    { s: "И вторая" },
    { choice: "A", s: "Вариант ответа" },
  ];
  command(r, host, "pick", { i: 0, links: {} });
  expect(r.readyAt - Date.now()).toBe(2100);
  expect(state(r, a).readingDuration).toBe(2100);
  command(r, host, "rules", { ...r.rules, readingSpeed: 20 });
  expect(r.readyAt - Date.now()).toBe(2100);
  command(r, host, "restart", null);
  expect(r.readyAt - Date.now()).toBe(1050);
  command(r, host, "extend", null);
  expect(r.readingDuration).toBe(6050);
  command(r, host, "repeat", null);
  expect(r.readingDuration).toBe(1050);
  vi.advanceTimersByTime(1050);
  command(r, a, "buzz", 0);
  expect(r.turn).toBe(0);
});

test("Скорость чтения ограничена, при отсутствии текста остаётся обычная задержка", () => {
  const { r, a, host } = setup({ readingSpeed: 15, delay: 2 });
  expect(() =>
    command(r, host, "rules", { ...r.rules, readingSpeed: -10 }),
  ).toThrow();
  r.rounds[0].items[0].front = [{ s: "я".repeat(900) }];
  command(r, a, "choose", 0);
  expect(r.readingDuration).toBe(30000);
  r.q!.front = [{ ref: "photo", type: "image" }];
  command(r, host, "repeat", null);
  expect(r.readingDuration).toBe(2000);
  command(r, host, "rules", { ...r.rules, manual: true });
  command(r, host, "repeat", null);
  expect(r.waiting).toBe(true);
  expect(r.readyAt).toBe(0);
});

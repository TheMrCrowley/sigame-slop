import { test, expect, vi, afterEach } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import { demo } from "../src/pack";
import type { Action } from "../src/model";
import { storage } from "../server/storage";
import { room } from "../server/room";
import { state } from "../server/game";
import { due, expire } from "../server/director";

const code = "C0FFEE";
function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(100000);
  const dir = mkdtempSync(join(tmpdir(), "impulse-recovery-"));
  let db = storage(dir),
    r = room();
  db.save(code, r);
  const host = r.host;
  function apply(a: Action, x: unknown = null, k = host) {
    const result = db.control(code, r, k, a, x);
    r.rev++;
    r.last = Date.now();
    db.save(code, r);
    return result;
  }
  const a = apply("join", "Оля", "guest")!.token,
    b = apply("join", "Ира", "guest")!.token;
  const pack = demo();
  pack.rounds[0].items[0].front = [{ ref: "Audio/a", type: "audio" }];
  pack.rounds[0].items[1].front = [{ ref: "Audio/b", type: "audio" }];
  apply("start", {
    ...pack,
    rules: { ...r.rules, delay: 0, late: true, autoNext: true, display: 4 },
  });
  function pick(i: number, key: string) {
    if (r.discardMedia) {
      db.archiveMedia(code, r);
      r.discardMedia = false;
    }
    const buf = Buffer.from(key),
      type = "audio/ogg";
    db.file(code, key, type, buf);
    r.media.set(key, { buf, type });
    apply("pick", { i, links: { ["Audio/" + key]: key } });
  }
  return {
    get r() {
      return r;
    },
    host,
    a,
    b,
    apply,
    pick,
    restart() {
      db.close();
      db = storage(dir);
      r = db.rooms.get(code)!;
    },
    close() {
      db.close();
    },
  };
}
afterEach(() => vi.useRealTimers());
test("Отмена нескольких действий через новый вопрос восстанавливает прежнее медиа после перезапуска сервера", () => {
  const g = setup();
  try {
    g.pick(0, "a");
    g.apply("buzz", 0, g.a);
    g.apply("judge", true);
    g.apply("next");
    g.pick(1, "b");
    expect(g.r.media.has("a")).toBe(false);
    g.restart();
    expect(g.r.media.has("a")).toBe(false);
    const id = g.r.questionId;
    g.apply("undo");
    expect(g.r.stage).toBe("board");
    expect(g.r.rounds[0].items[1].used).toBeFalsy();
    g.apply("undo");
    expect(g.r.stage).toBe("answer");
    expect(g.r.questionId).not.toBe(id);
    expect(g.r.media.get("a")?.buf.toString()).toBe("a");
    expect(g.r.media.has("b")).toBe(false);
    g.apply("undo");
    expect(g.r.turn).toBe(0);
    expect(g.r.players[0].score).toBe(0);
    g.apply("undo");
    expect(g.r.turn).toBeNull();
    expect(g.r.playback?.playing).toBe(true);
    expect(state(g.r, g.b).undoLabels).toBeUndefined();
  } finally {
    g.close();
  }
});
test("Ручная запись сохраняет таймер, медиа и права, переживает сброс и истечение времени хранения комнаты", () => {
  const g = setup();
  try {
    g.pick(0, "a");
    vi.advanceTimersByTime(4500);
    const left = due(g.r) - Date.now();
    g.apply("saveGame", "Перед финалом");
    const id = g.r.saves![0].id;
    for (const a of ["loadGame", "saveGame", "deleteGame"] as const)
      expect(() => g.apply(a, id, g.a)).toThrow();
    expect(state(g.r, g.a).saves).toBeUndefined();
    g.apply("reset");
    vi.advanceTimersByTime(10_000_000);
    g.restart();
    expect(g.r.media.size).toBe(0);
    expect(g.r.saves![0].name).toBe("Перед финалом");
    g.apply("loadGame", id);
    expect(g.r.stage).toBe("play");
    expect(g.r.paused).toBe(Date.now());
    expect(g.r.undo).toBeUndefined();
    expect(state(g.r, g.a).players[0].me).toBe(true);
    expect(g.r.media.get("a")?.buf.toString()).toBe("a");
    vi.advanceTimersByTime(32000);
    g.apply("pause");
    expect(due(g.r) - Date.now()).toBe(left);
    expect(Date.now() - g.r.playback!.at).toBe(4500);
    g.apply("deleteGame", id);
    expect(() => g.apply("loadGame", id)).toThrow();
    g.restart();
    expect(g.r.saves).toEqual([]);
  } finally {
    g.close();
  }
});
test("Загрузка не возвращает доступ исключённого игрока и не отключает вновь вошедшего", () => {
  const g = setup();
  try {
    g.apply("saveGame", "Старт");
    const key = g.r.saves![0].id;
    g.apply("kick", 0);
    const next = g.apply("join", "Оля", "guest")!.token;
    g.apply("loadGame", key);
    expect(g.r.removed?.[g.a]).toBe("kick");
    expect(g.r.players[0].local).toBe(true);
    expect(g.r.players.some((p) => p.token === g.a)).toBe(false);
    expect(g.r.players.some((p) => p.token === next)).toBe(true);
    expect(new Set(g.r.players.map((p) => p.name)).size).toBe(3);
  } finally {
    g.close();
  }
});
test("История ограничена, автоматический переход после отмены не срабатывает мгновенно", () => {
  const g = setup();
  try {
    for (let i = 0; i < 24; i++) g.apply("score", { i: 0, value: i });
    expect(state(g.r, g.host).undoLabels).toHaveLength(20);
    g.pick(0, "a");
    vi.advanceTimersByTime(31000);
    expect(expire(g.r)).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(expire(g.r)).toBe(true);
    g.apply("undo");
    expect(g.r.stage).toBe("answer");
    expect(expire(g.r)).toBe(false);
    g.apply("undo");
    expect(g.r.stage).toBe("play");
    expect(expire(g.r)).toBe(false);
  } finally {
    g.close();
  }
});

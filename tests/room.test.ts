import { test, expect } from "vitest";
import { state, update } from "../server/game";
import { room } from "../server/room";
import { demo } from "../src/pack";
import { storage } from "../server/storage";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function setup(delay = 0) {
  const r = room(),
    host = r.host;
  const first = update(r, "guest", "join", "Оля")!.token;
  const second = update(r, "guest", "join", "Ира")!.token;
  update(r, host, "start", {
    ...demo(),
    rules: { ...r.rules, delay, lockSeconds: 4 },
  });
  return { r, host, first, second };
}
test("Права выбора, видимость ответа и повторный шанс", () => {
  const { r, host, first, second } = setup();
  expect(() => update(r, second, "choose", 0)).toThrow();
  update(r, first, "choose", 0);
  expect(state(r, "guest").question!.back).toEqual([]);
  expect(state(r, host).question!.back[0].s).toBe("Меркурий");
  expect(() => update(r, "guest", "buzz", 0)).toThrow();
  update(r, first, "buzz", 0);
  expect(() => update(r, second, "buzz", 1)).toThrow();
  update(r, host, "judge", false);
  expect(() => update(r, first, "buzz", 0)).toThrow();
  update(r, second, "buzz", 0);
  update(r, host, "judge", true);
  expect(r.players.map((p) => p.score)).toEqual([-100, 100]);
  update(r, second, "next", null);
  expect(r.chooser).toBe(1);
});
test("Длительность блокировки независима от задержки", () => {
  const { r, first } = setup(2);
  update(r, first, "choose", 0);
  update(r, first, "buzz", 0);
  expect(r.players[0].lock).toBe(r.readyAt + 4000);
  expect(r.players[1].lock).toBe(0);
});
test.each([2, 5])("Назначение спецвопроса %s", (i) => {
  const { r, host } = setup();
  update(r, host, "pick", { links: {}, i });
  expect(r.stage).toBe("special");
  update(r, host, "assign", { i: 1, value: 450 });
  update(r, host, "judge", true);
  expect(r.players[1].score).toBe(450);
});
test("Ставки и ответы скрыты до оценки каждого игрока", () => {
  const { r, host, first, second } = setup();
  r.players.forEach((p) => (p.score = 500));
  update(r, host, "advance", null);
  update(r, host, "pick", { links: {}, i: 0 });
  for (const k of [first, second]) update(r, k, "wager", { value: 100 });
  update(r, host, "begin", null);
  update(r, first, "write", { value: "Гелий" });
  expect(state(r, second).players[0].reply).toBeUndefined();
  expect(state(r, "guest").players[0].bet).toBeUndefined();
  update(r, host, "reveal", null);
  expect(state(r, "guest").players[0].reply).toBeUndefined();
  expect(state(r, host).players[0].reply).toBe("Гелий");
  expect(state(r, first).players[0].bet).toBe(100);
  update(r, host, "mark", { i: 0, ok: true });
  expect(state(r, "guest").players[0].reply).toBe("Гелий");
  expect(state(r, "guest").players[1].bet).toBeUndefined();
  expect(state(r, "guest").players[0].bet).toBe(100);
  r.rules.revealTogether = true;
  expect(state(r, "guest").players[1].bet).toBe(100);
});
test("SQLite восстанавливает состояние и медиа, удаляет истёкшие комнаты", () => {
  const dir = mkdtempSync(join(tmpdir(), "impulse-"));
  const { r, first } = setup();
  update(r, first, "choose", 0);
  const db = storage(dir);
  db.save("ABC", r);
  db.file("ABC", "img", "image/png", Buffer.from([1, 2]));
  db.close();
  const restored = storage(dir),
    cached = restored.rooms.get("ABC")!;
  expect(cached.host).toEqual(r.host);
  expect(cached.media.get("img")?.buf).toEqual(Buffer.from([1, 2]));
  expect(state(cached, first).players[0].me).toBe(true);
  cached.last = 0;
  restored.save("ABC", cached);
  restored.close();
  const empty = storage(dir);
  expect(empty.rooms.size).toBe(0);
  empty.close();
});

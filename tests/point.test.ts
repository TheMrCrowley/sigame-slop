import { test, expect } from "vitest";
import { readPoint, demo } from "../src/pack";
import { room } from "../server/room";
import { update, state } from "../server/game";
test("Координаты открываются только с ответом, заметка остаётся у ведущего", () => {
  const r = room(),
    pack = demo(),
    point = readPoint("0.93,0.89,1.79");
  expect(point).toEqual({ x: 0.93, y: 0.89, ratio: 1.79 });
  expect(readPoint("2,0,1")).toBeUndefined();
  Object.assign(pack.rounds[0].items[0], { point, hostNote: "В углу" });
  update(r, r.host, "add", "Игрок");
  update(r, r.host, "start", { ...pack, rules: r.rules });
  update(r, r.host, "pick", { i: 0, links: {} });
  expect(state(r, r.host).question?.point).toEqual(point);
  expect(state(r, "guest").question?.point).toBeUndefined();
  update(r, r.host, "reveal", null);
  expect(state(r, "guest").question?.point).toEqual(point);
  expect(state(r, "guest").question?.hostNote).toBeUndefined();
});

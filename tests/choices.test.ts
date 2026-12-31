import { expect, test } from "vitest";
import { demo, resolveChoices } from "../src/pack";
import { room } from "../server/room";
import { state, update } from "../server/game";
test("Открываются все варианты, ключ видит только ведущий", () => {
  const r = room(),
    pack = demo(),
    q = pack.rounds[0].items[0];
  q.back = [];
  q.answers = resolveChoices(
    q.front,
    q.back,
    ["B"],
    [
      { choice: "A", type: "text", s: "Марс" },
      { choice: "B", type: "text", s: "Меркурий" },
    ],
  );
  expect(q.answers).toEqual(["B · Меркурий"]);
  q.back.push({ s: q.answers[0] });
  update(r, r.host, "add", "Оля");
  update(r, r.host, "start", { ...pack, rules: r.rules });
  update(r, r.host, "pick", { i: 0, links: {} });
  expect(
    state(r, "guest")
      .question?.front.slice(-2)
      .map((p) => p.choice),
  ).toEqual(["A", "B"]);
  expect(state(r, "guest").question?.answers).toBeUndefined();
  expect(state(r, "guest").question?.back).toEqual([]);
  expect(state(r, r.host).question?.answers).toEqual(q.answers);
  update(r, r.host, "reveal", null);
  expect(state(r, "guest").question?.back[0].s).toBe("B · Меркурий");
});
test("Картинка правильного варианта переносится в ответ, одиночная буква без вариантов сохраняется", () => {
  const back = [{ s: "Комментарий" }];
  expect(
    resolveChoices(
      [],
      back,
      ["C"],
      [{ choice: "C", type: "image", s: "3.jpg" }],
    ),
  ).toEqual(["Вариант C"]);
  expect(back).toEqual([{ s: "Комментарий" }, { type: "image", s: "3.jpg" }]);
  expect(resolveChoices([], [], ["Я"], [])).toEqual(["Я"]);
});

import { test, expect } from "vitest";
import { mediaLookup } from "../src/pack";
import { uploadMedia } from "../src/media";
test("Поиск по пробелам не подменяет точное имя и исключает неоднозначность", () => {
  const find = mediaLookup(
    new Map([
      ["video/ сбербанк.mp4", 1],
      ["video/ test", 2],
      ["video/test ", 3],
      ["video/x", 4],
      ["video/ x", 5],
    ]),
  );
  expect(find("video/сбербанк.mp4", "сбербанк.mp4")).toBe(1);
  expect(find("video/test", "test")).toBeUndefined();
  expect(find("video/x", "x")).toBe(4);
});
test("Формат по заголовку, включая WebP под именем JPG и MP3 с обложкой", async () => {
  const media = new Map(
    [
      ["wildberries.jpg", "RIFF1234WEBPVP8 "],
      ["a.opus", "OggS"],
      ["cover.mp3", "ID3....PNG"],
    ].map(([k, v]) => [k, async () => new Blob([v])] as const),
  );
  const types: string[] = [];
  await uploadMedia(
    {
      front: [...media.keys()].map((ref) => ({ ref })),
      back: [],
      theme: "",
      price: 100,
      kind: "",
    },
    media,
    async (b) => {
      types.push(b.type);
      return { key: "ok" };
    },
    (msg) => {
      throw Error(msg);
    },
  );
  expect(types).toEqual(["image/webp", "audio/ogg", "audio/mpeg"]);
});

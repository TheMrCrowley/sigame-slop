import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";
import { readConfig } from "../server/config";
import { listPacks } from "../server/library";

const roots: string[] = [];
function setup(contents?: string) {
  const root = mkdtempSync(join(tmpdir(), "impulse-config-"));
  roots.push(root);
  if (contents) writeFileSync(join(root, ".env"), contents);
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

test("без .env сохраняются прежние каталоги, порт и локальный доступ", () => {
  const root = setup();
  expect(readConfig(root, {})).toEqual({
    port: 3210,
    libraryDir: resolve(root, "../паки"),
    dataDir: join(root, "data"),
    libraryLan: false,
  });
});

test("пути файла считаются от .env, пути окружения от рабочей папки", () => {
  const root = setup(
    'PORT=35670\r\nQUIZ_LIBRARY="Мои паки #2"\r\nQUIZ_DATA=база',
  );
  const file = readConfig(root, {});
  expect(file.port).toBe(35670);
  expect(file.libraryDir).toBe(join(root, "Мои паки #2"));
  expect(file.dataDir).toBe(join(root, "база"));
  const env = readConfig(root, { PORT: "35671", QUIZ_DATA: "old" });
  expect(env.port).toBe(35671);
  expect(env.dataDir).toBe(resolve("old"));
  expect(env.libraryDir).toBe(file.libraryDir);
});

test("абсолютный путь библиотеки и ошибка доступа не раскрывают каталог", async () => {
  const root = setup();
  const path = join(root, "private.txt");
  const { libraryDir } = readConfig(root, { QUIZ_LIBRARY: path });
  expect(libraryDir).toBe(path);
  expect(await listPacks(libraryDir)).toEqual([]);
  writeFileSync(path, "");
  await expect(listPacks(libraryDir)).rejects.toThrow(
    /^Нет доступа к папке библиотеки$/,
  );
});

test("некорректные порт и режим доступа отклоняются", () => {
  const root = setup("QUIZ_LIBRARY_LAN=yes");
  expect(() => readConfig(root, {})).toThrow("QUIZ_LIBRARY_LAN");
  for (const PORT of ["0", "65536", "1.5", "1e3", "abc"])
    expect(() => readConfig(root, { PORT })).toThrow("PORT");
  expect(readConfig(root, { QUIZ_LIBRARY_LAN: "0" }).libraryLan).toBe(false);
});

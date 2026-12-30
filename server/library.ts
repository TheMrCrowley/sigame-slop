import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { opendir, open, lstat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { check } from "./room";

const root = () =>
  process.env.QUIZ_LIBRARY || join(__dirname, "..", "..", "паки");
export type LibraryEntry = {
  id: string;
  name: string;
  size: number;
  revision: string;
};

export async function listPacks(base = root()): Promise<LibraryEntry[]> {
  const files: LibraryEntry[] = [];
  async function walk(parts: string[]) {
    const dir = await opendir(join(base, ...parts));
    for await (const entry of dir) {
      if (entry.isSymbolicLink() || entry.name.startsWith(".")) continue;
      const path = [...parts, entry.name];
      if (entry.isDirectory()) {
        await walk(path);
        continue;
      }
      if (!entry.isFile() || !/[.]siq$/i.test(entry.name)) continue;
      const stat = await lstat(join(base, ...path)).catch(() => undefined);
      if (!stat?.isFile()) continue;
      const name = path.join("/");
      files.push({
        id: createHash("sha256").update(name).digest("hex"),
        name,
        size: stat.size,
        revision: stat.size + "-" + stat.mtimeMs,
      });
    }
  }
  try {
    const dir = await lstat(base);
    check(dir.isDirectory());
    await walk([]);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw Error("Нет доступа к папке «паки»", { cause: e });
  }
  return files.sort((a, b) =>
    a.name.localeCompare(b.name, "ru", { numeric: true }),
  );
}

// Called by the host-only route. Client-supplied paths are never used as file names.
export async function serveLibrary(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) {
  check(req.method === "GET");
  const params = url.searchParams;
  const catalog = await listPacks();
  if (!params.has("id")) {
    res.setHeader("Content-Type", "application/json;charset=utf-8");
    res.end(JSON.stringify(catalog));
    return;
  }
  const item = catalog.find((entry) => entry.id === params.get("id"));
  check(
    item && params.get("revision") === item.revision,
    "Файл изменён или удалён. Обновите библиотеку",
  );
  const start = Number(params.get("start") ?? 0),
    length = Number(params.get("length") ?? item.size);
  check(
    Number.isSafeInteger(start) &&
      Number.isSafeInteger(length) &&
      start >= 0 &&
      length > 0 &&
      start + length <= item.size,
    "Повреждённый архив",
  );
  const file = await open(join(root(), item.name), "r").catch(() => {
    throw Error("Пакет недоступен");
  });
  try {
    const info = await file.stat();
    check(
      info.isFile() && info.size + "-" + info.mtimeMs === item.revision,
      "Пакет изменён. Обновите библиотеку",
    );
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", length);
    await pipeline(
      file.createReadStream({
        start,
        end: start + length - 1,
        autoClose: false,
      }),
      res,
    );
  } finally {
    await file.close();
  }
}

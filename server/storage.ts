import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { id, check, reconcileSeats, type Room } from "./room";
import { capture, command, recover } from "./director";
import type { Action, SaveInfo } from "../src/model";

export function storage(dir: string) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "quiz.sqlite"));
  db.exec(`PRAGMA journal_mode=WAL;
 PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, snapshot TEXT, seen INTEGER);
 CREATE TABLE IF NOT EXISTS files(room TEXT REFERENCES rooms(code) ON DELETE CASCADE, id TEXT PRIMARY KEY, mime TEXT, body BLOB);
 CREATE INDEX IF NOT EXISTS byRoom ON files(room);
 CREATE TABLE IF NOT EXISTS saved_games(
 room TEXT REFERENCES rooms(code) ON DELETE CASCADE, slot TEXT, info TEXT NOT NULL, snapshot TEXT NOT NULL, files TEXT NOT NULL,
 PRIMARY KEY(room,slot));`);
  const write = db.prepare(
    "INSERT INTO rooms VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET snapshot=excluded.snapshot,seen=excluded.seen",
  );
  const remove = db.prepare("DELETE FROM rooms WHERE code=?");
  const insert = db.prepare("INSERT INTO files VALUES(?,?,?,?)");
  const touch = db.prepare("UPDATE rooms SET seen=? WHERE code=?");
  const loadFile = db.prepare(
    "SELECT mime,body FROM files WHERE room=? AND id=?",
  );
  const keys = db.prepare("SELECT id FROM files WHERE room=?");
  const forget = db.prepare("DELETE FROM files WHERE room=? AND id=?");
  const list = db.prepare(
    "SELECT info,files FROM saved_games WHERE room=? ORDER BY rowid DESC",
  );
  const put = db.prepare("INSERT INTO saved_games VALUES(?,?,?,?,?)");
  const get = db.prepare(
    "SELECT snapshot,files FROM saved_games WHERE room=? AND slot=?",
  );
  const dropSave = db.prepare(
    "DELETE FROM saved_games WHERE room=? AND slot=?",
  );
  const rooms = new Map<string, Room>();
  function loadMedia(code: string, ids: string[], existing?: Room["media"]) {
    const files: Room["media"] = new Map();
    for (const key of ids) {
      const live = existing?.get(key);
      if (live) {
        files.set(key, live);
        continue;
      }
      const row = loadFile.get(code, key);
      check(row, "Медиафайл сохранения недоступен");
      files.set(key, {
        type: String(row.mime),
        buf: Buffer.from(row.body as Uint8Array),
      });
    }
    return files;
  }
  db.prepare(
    "DELETE FROM rooms WHERE seen<? AND NOT EXISTS (SELECT 1 FROM saved_games WHERE room=rooms.code)",
  ).run(Date.now() - 7200000);
  for (const row of db.prepare("SELECT * FROM rooms").all()) {
    const code = String(row.code);
    const { activeMedia, ...r }: Room & { activeMedia?: string[] } = JSON.parse(
      String(row.snapshot),
    );
    r.last = Number(row.seen);
    r.saves = list.all(code).map((s) => JSON.parse(String(s.info)) as SaveInfo);
    r.media = loadMedia(
      code,
      activeMedia ?? keys.all(code).map((f) => String(f.id)),
    );
    reconcileSeats(r.players);
    rooms.set(code, r);
  }
  function save(c: string, r: Room) {
    const { media, saves, ...data } = r;
    // Keep historical files in SQLite only. The HTTP media endpoint must never
    // serve an inactive question just because it has a save or an undo entry.
    const live = [...media.keys()];
    const keep = new Set(live);
    for (const step of [r.undo, ...(r.undoStack ?? [])])
      for (const key of step?.files ?? []) keep.add(key);
    for (const entry of list.all(c))
      for (const key of JSON.parse(String(entry.files))) keep.add(key);
    write.run(
      c,
      JSON.stringify({
        ...data,
        activeMedia: keep.size > live.length ? live : undefined,
      }),
      r.last,
    );
    for (const f of keys.all(c))
      if (!keep.has(String(f.id))) forget.run(c, f.id);
  }
  return {
    rooms,
    save,
    archiveMedia(c: string, r: Room) {
      r.media.clear();
      save(c, r);
    },
    control(c: string, r: Room, k: string, a: Action, x: unknown) {
      if (a === "undo") {
        check(k === r.host && r.undo, "Нечего отменять");
        const media = r.undo.files
          ? loadMedia(c, r.undo.files, r.media)
          : r.media;
        const result = command(r, k, a, x);
        r.media = media;
        return result;
      }
      if (a !== "saveGame" && a !== "loadGame" && a !== "deleteGame")
        return command(r, k, a, x);
      check(k === r.host);
      const saves = (r.saves ??= []);
      if (a === "saveGame") {
        check(
          r.stage !== "lobby" && r.pending === null,
          "Дождитесь загрузки вопроса",
        );
        check(saves.length < 10, "Удалите одно из десяти сохранений");
        const state = capture(r, true);
        const info: SaveInfo = {
          id: id(),
          name:
            String(x ?? "")
              .trim()
              .slice(0, 60) || r.name,
          pack: r.name,
          round: r.rounds[r.round]?.name ?? "Итоги",
          at: state.at,
          stage: r.stage,
        };
        put.run(
          c,
          info.id,
          JSON.stringify(info),
          state.snapshot,
          JSON.stringify(state.files),
        );
        saves.unshift(info);
        return;
      }
      const info = saves.find((v) => v.id === x);
      check(info, "Сохранение не найдено");
      if (a === "deleteGame") {
        dropSave.run(c, info.id);
        r.saves = saves.filter((v) => v !== info);
        return;
      }
      const row = get.get(c, info.id);
      check(row, "Сохранение не найдено");
      const media = loadMedia(c, JSON.parse(String(row.files)), r.media);
      recover(
        r,
        { label: info.name, at: info.at, snapshot: String(row.snapshot) },
        true,
      );
      r.media = media;
    },
    file(c: string, key: string, type: string, buf: Buffer) {
      insert.run(c, key, type, buf);
    },
    touch(c: string, r: Room) {
      r.last = Date.now();
      touch.run(r.last, c);
    },
    drop(c: string) {
      remove.run(c);
      rooms.delete(c);
    },
    close() {
      db.close();
    },
  };
}

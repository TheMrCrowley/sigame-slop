import { serveLibrary } from "./library";
import { readConfig } from "./config";
import http, { type IncomingMessage } from "node:http";
import fs from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { Server } from "socket.io";
import { room, id, check, type Room } from "./room";
import { state, lan } from "./game";
import { due, expire, record, mediaDue, finishMedia } from "./director";
import { storage } from "./storage";

const { port, dataDir, libraryDir, libraryLan } = readConfig(
  join(__dirname, ".."),
);
const db = storage(dataDir);
const { rooms } = db;
const timers = new Map<string, NodeJS.Timeout>();
function publish(code: string, r: Room) {
  db.save(code, r);
  for (const key of io.sockets.adapter.rooms.get("room:" + code) ?? []) {
    const peer = io.sockets.sockets.get(key);
    if (peer) sendView(peer, r);
  }
  schedule(code, r);
}
function schedule(code: string, r: Room) {
  clearTimeout(timers.get(code));
  timers.delete(code);
  const at = due(r),
    media = mediaDue(r);
  if (
    media &&
    (!at || media <= at) &&
    !(r.readyAt > Date.now() && r.readyAt < media && at)
  ) {
    timers.set(
      code,
      setTimeout(
        () => {
          if (finishMedia(r)) publish(code, r);
          else schedule(code, r);
        },
        Math.max(0, media - Date.now()),
      ),
    );
    return;
  }
  if (!at) return;
  if (r.readyAt > Date.now() && r.stage === "play") {
    timers.set(
      code,
      setTimeout(() => {
        if (Date.now() < r.readyAt) return schedule(code, r);
        record(r, "Можно отвечать");
        publish(code, r);
      }, r.readyAt - Date.now()),
    );
    return;
  }
  timers.set(
    code,
    setTimeout(
      () => {
        if (!expire(r)) return schedule(code, r);
        r.rev++;
        publish(code, r);
      },
      Math.max(0, at - Date.now()),
    ),
  );
}
async function body(req: IncomingMessage, max: number) {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const b of req) {
    n += b.length;
    check(n <= max, "Слишком большой файл");
    parts.push(b);
  }
  return Buffer.concat(parts);
}
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'",
  );
  const send = (o: unknown) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(o));
  };
  try {
    const u = new URL(req.url || "/", "http://localhost"),
      path = u.pathname;
    if (path === "/" || /^\/assets\/[\w.-]+\.(js|css|svg)$/.test(path)) {
      res.setHeader(
        "Content-Type",
        (path === "/"
          ? "text/html"
          : path.endsWith(".js")
            ? "text/javascript"
            : path.endsWith(".svg")
              ? "image/svg+xml"
              : "text/css") + ";charset=utf-8",
      );
      res.end(
        fs.readFileSync(
          join(__dirname, "public", path === "/" ? "index.html" : path),
        ),
      );
      return;
    }
    const k = req.headers["x-key"],
      code = u.searchParams.get("c") || "",
      r = rooms.get(code);
    if (path === "/library") {
      check(
        req.method === "GET" && r && r.host === k,
        "Доступно только ведущему",
      );
      const addr = req.socket.remoteAddress?.replace(/^::ffff:/, "") || "";
      check(
        libraryLan ||
          addr === "::1" ||
          addr === "127.0.0.1" ||
          lan.includes(addr),
        "Откройте библиотеку на компьютере с сервером или выберите файл вручную",
      );
      return await serveLibrary(req, res, u, libraryDir);
    }
    if (path === "/invite") {
      check(req.method === "GET" && r, "Комната не найдена");
      return send({
        players: r.players.length,
        pack: r.name || "",
        status:
          r.stage === "lobby"
            ? "Подготовка"
            : r.stage === "end"
              ? "Игра завершена"
              : r.rules?.late
                ? "Игра идёт"
                : "Игра идёт · вход закрыт",
      });
    }
    if (path === "/resume") {
      check(
        req.method === "GET" &&
          r &&
          typeof k === "string" &&
          (r.host === k || r.players.some((p) => p.token === k)),
        "Место больше недоступно",
      );
      return send({
        ok: true,
        playerName: r.players.find((p) => p.token === k)?.name,
      });
    }
    if (path === "/media") {
      const m = r?.media.get(u.searchParams.get("id") || "");
      check(m);
      res.setHeader("Content-Type", m.type);
      res.setHeader("Accept-Ranges", "bytes");
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
      if (range) {
        const n = m.buf.length,
          s = +range[1],
          e = Math.min(n - 1, range[2] ? +range[2] : n - 1);
        check(s <= e);
        res.writeHead(206, {
          "Content-Range": "bytes " + s + "-" + e + "/" + n,
          "Content-Length": e - s + 1,
        });
        res.end(m.buf.subarray(s, e + 1));
        return;
      }
      res.end(m.buf);
      return;
    }
    check(typeof k === "string" && k && req.method === "POST");
    if (path === "/create") {
      check(rooms.size < 50, "Слишком много комнат");
      let c;
      do {
        c = randomBytes(3).toString("hex").toUpperCase();
      } while (rooms.has(c));
      const fresh = room();
      db.save(c, fresh);
      rooms.set(c, fresh);
      return send({ code: c, token: fresh.host });
    }
    check(r, "Комната не найдена");
    if (path === "/upload") {
      check(r.host === k && r.stage === "board");
      const type = req.headers["content-type"];
      check(
        type &&
          /^(audio|video|image)\/(png|jpeg|gif|webp|mpeg|ogg|mp4|webm|wav|flac|avif)$/.test(
            type,
          ),
      );
      if (r.discardMedia) {
        db.archiveMedia(code, r);
        r.discardMedia = false;
      }
      const buf = await body(req, 128 * 1024 * 1024),
        key = id();
      check(
        [...r.media.values()].reduce((s, m) => s + m.buf.length, buf.length) <=
          300 * 1024 * 1024,
      );
      check(r.stage === "board" && rooms.get(code) === r);
      db.file(code, key, type, buf);
      r.media.set(key, { buf, type });
      return send({ key });
    }
    check(path === "/act");
    const { a, x, v, questionId } = JSON.parse(
      (await body(req, k === r.host ? 12000000 : 4096)).toString(),
    );
    if (["buzz", "decline", "write", "wager"].includes(a))
      check(questionId === r.questionId);
    if (a === "media") check(questionId === r.questionId);
    if (
      !(a === "decline" && k !== r.host) &&
      !["join", "buzz", "write", "wager", "media", "ready"].includes(a)
    )
      check(v === r.rev, "Состояние изменилось, повторите действие");
    check(k !== "guest" || a === "join", "Наблюдатели не участвуют в игре");
    if (a === "skipIntro") {
      check(k === r.host && r.stage === "board");
      io.to("room:" + code).emit("skipIntro");
      return send({});
    }
    const out = db.control(code, r, k, a, x);
    if (a !== "media" && a !== "ready") r.rev++;
    r.last = Date.now();
    publish(code, r);
    send(out || {});
  } catch (e) {
    if (!res.headersSent) {
      res.statusCode = 400;
      send({ error: e instanceof Error ? e.message : "Ошибка сервера" });
    } else res.end();
  }
});
const io = new Server(server, {
  serveClient: false,
  allowRequest(req, cb) {
    const origin = req.headers.origin;
    try {
      cb(null, !origin || new URL(origin).host === req.headers.host);
    } catch {
      cb(null, false);
    }
  },
});
io.use((socket, next) => {
  const { code, token } = socket.handshake.auth;
  if (!rooms.has(code) || typeof token !== "string")
    return next(new Error("Комната не найдена"));
  socket.data = { code, token };
  next();
});
function sendView(peer: import("socket.io").Socket, r: Room) {
  const token = peer.data.token;
  if (r.removed?.[token] === "kick") {
    peer.emit("removed");
    return;
  }
  const view = state(r, token);
  if (view.host || peer.data.screen || peer.data.watch) {
    const others = [
      ...(io.sockets.adapter.rooms.get("room:" + peer.data.code) ?? []),
    ]
      .map((id) => io.sockets.sockets.get(id)?.data)
      .filter(Boolean);
    const connected = r.players.map(
      (v) => v.local || others.some((o) => o.token === v.token),
    );
    if (!view.host)
      peer.emit("presence", { connected, observers: [], screens: 0 });
    else
      peer.emit("presence", {
        connected: r.players.map(
          (v) => v.local || others.some((o) => o.token === v.token),
        ),
        observers: others
          .filter((o) => o.watch || r.removed?.[o.token] === "watch")
          .map((o) => o.name || "Гость"),
        audibleScreens: others.filter((o) => o.screen && o.audible).length,
        screens: others.filter((o) => o.screen).length,
      });
  }
  if (
    view.stage === "lobby" &&
    ["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(peer.handshake.address)
  )
    view.lan = lan;
  peer.emit("state", view);
}
function presence(code: string, r: Room) {
  for (const id of io.sockets.adapter.rooms.get("room:" + code) ?? []) {
    const peer = io.sockets.sockets.get(id);
    if (
      peer &&
      (peer.data.token === r.host || peer.data.screen || peer.data.watch)
    )
      sendView(peer, r);
  }
}
io.on("connection", (socket) => {
  const { code, token } = socket.data,
    r = rooms.get(code)!;
  Object.assign(socket.data, {
    watch: !!socket.handshake.auth.watch,
    screen: !!socket.handshake.auth.screen,
    name: String(socket.handshake.auth.name || "").slice(0, 24),
  });
  socket.on("duration", (d) => {
    const m = r.playback;
    if (
      token !== r.host ||
      !m ||
      m.length ||
      !d ||
      d.id !== r.questionId ||
      d.index !== m.index ||
      !(d.length > 0 && d.length <= 86400 && Number.isFinite(d.length))
    )
      return;
    m.length = d.length;
    publish(code, r);
  });
  socket.on("soundReady", (on) => {
    if (socket.data.screen && socket.data.audible !== (on === true)) {
      socket.data.audible = on === true;
      presence(code, r);
    }
  });
  socket.on("display", (on) => {
    if (socket.data.watch || r.removed?.[token] === "watch") {
      socket.data.screen = !!on;
      presence(code, r);
    }
  });
  socket.on("projection", (d) => {
    if (
      !socket.data.screen ||
      !d ||
      d.id !== r.questionId ||
      d.index !== r.playback?.index ||
      ![
        "Загрузка",
        "Играет",
        "Пауза",
        "Завершено",
        "Ошибка",
        "Звук заблокирован",
        "Без звука",
        "Показ",
      ].includes(d.status)
    )
      return;
    for (const id of io.sockets.adapter.rooms.get("room:" + code) ?? []) {
      const peer = io.sockets.sockets.get(id);
      if (peer?.data.token === r.host)
        peer.emit("projection", {
          key: socket.id,
          id: d.id,
          index: d.index,
          status: d.status,
          time: Math.max(0, Math.min(86400, Number(d.time) || 0)),
        });
    }
  });
  socket.on("latency", (ack) => {
    if (typeof ack === "function") ack();
  });
  void socket.join("room:" + code);
  if (token === r.host) db.touch(code, r);
  sendView(socket, r);
  presence(code, r);
  socket.on("disconnect", () => presence(code, r));
});
for (const [c, r] of rooms) schedule(c, r);
setInterval(() => {
  for (const [code, r] of rooms) {
    const group = "room:" + code;
    if (
      [...(io.sockets.adapter.rooms.get(group) ?? [])].some(
        (key) => io.sockets.sockets.get(key)?.data.token === r.host,
      )
    )
      db.touch(code, r);
    else if (!r.saves?.length && Date.now() - r.last > 7200000) {
      clearTimeout(timers.get(code));
      timers.delete(code);
      db.drop(code);
      io.in(group).disconnectSockets();
    }
  }
}, 60000);
server.listen(port, "0.0.0.0", () => {
  const url = "http://localhost:" + port;
  console.log(
    url,
    ...state(room(), "").lan.map((ip) => "http://" + ip + ":" + port),
  );
  if (process.argv.includes("--open") && process.platform === "win32")
    execFile("rundll32.exe", ["url.dll,FileProtocolHandler", url]);
});

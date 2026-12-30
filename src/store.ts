import {
  resume as resumeSeat,
  remember,
  forget,
  recent,
  source,
  cache,
} from "./recent";
import { create } from "zustand";
import { io } from "socket.io-client";

import { uploadMedia } from "./media";
import type { Action, Pack, View } from "./model";

const params = new URLSearchParams(location.search);
let channel: ReturnType<typeof io> | undefined;
export function notifyTV(event: "duration" | "projection", data: unknown) {
  if (channel?.connected) channel.emit(event, data);
}
type Feedback = {
  key: string;
  id: string;
  index: number;
  status: string;
  time: number;
  stamp: number;
};
export let screen = params.has("screen");
export function displayMode(on: boolean) {
  screen = on;
  channel?.emit("display", on);
  if (on && !audio && window.AudioContext) sound();
  set({ display: on });
  reportSound();
}
export const watch = !screen && params.has("watch");
export const code = params.get("room")?.toUpperCase() || "";
const token =
  screen || watch
    ? "guest"
    : sessionStorage.getItem("room:" + code) ||
      sessionStorage.getItem(code) ||
      "guest";
export const inRoom = !!code && (screen || watch || token !== "guest");
type Store = {
  reports?: Record<string, Feedback>;
  audible?: boolean;
  display?: boolean;
  ping?: number;
  presence?: {
    connected: boolean[];
    observers: string[];
    screens: number;
    audibleScreens?: number;
  };
  view?: View;
  offset: number;
  online: boolean;
  error: string;
  pack?: Pack;
  media: Map<string, () => Promise<Blob>>;
  loading: boolean;
};
export const useGame = create<Store>(() => ({
  offset: 0,
  online: false,
  error: "",
  media: new Map(),
  loading: false,
}));
const { setState: set, getState: get } = useGame;
let toast: number;
export function report(e: unknown) {
  clearTimeout(toast);
  set({ error: e instanceof Error ? e.message : String(e) });
  toast = window.setTimeout(() => set({ error: "" }), 5000);
}
export let audio: AudioContext | undefined;
export function beep(hz: number) {
  if (!audio || !get().audible || (screen && get().view?.quiet)) return;
  const style = screen ? get().view?.rules?.cueStyle : "classic";
  if (style === "off") return;
  const o = audio.createOscillator(),
    g = audio.createGain();
  const duration = style === "soft" ? 0.16 : style === "arcade" ? 0.12 : 0.25;
  o.type = style === "arcade" ? "triangle" : "sine";
  o.frequency.value = style === "soft" ? hz * 0.72 : hz;
  if (style === "arcade")
    o.frequency.exponentialRampToValueAtTime(
      hz * (hz < 500 ? 0.52 : 1.55),
      audio.currentTime + duration,
    );

  o.connect(g).connect(audio.destination);
  g.gain.value =
    0.16 * (screen ? (get().view?.rules?.cueLevel ?? 50) / 100 : 0.5);
  if (!g.gain.value) return;
  if (style === "soft") g.gain.value *= 0.55;
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
  o.start();
  o.stop(audio.currentTime + duration + 0.01);
}
function reportSound() {
  if (screen)
    channel?.emit("soundReady", !!get().audible && audio?.state === "running");
}
export function sound() {
  if (get().audible) {
    set({ audible: false });
    reportSound();
    return false;
  }
  if (!audio) {
    audio = new AudioContext();
    audio.addEventListener("statechange", reportSound);
  }
  void audio.resume().then(reportSound, reportSound);
  set({ audible: true });
  beep(700);
  return true;
}
export function connect() {
  if (!inRoom) return;
  const socket = io({
    auth: {
      code,
      token,
      watch,
      screen,
      name: sessionStorage.getItem("viewer:" + code),
    },
    transports: ["websocket", "polling"],
    tryAllTransports: true,
  });
  channel = socket;
  socket.on("connect", () => {
    if (watch || get().display) socket.emit("display", screen);
    reportSound();
  });
  socket.on("projection", (d: Feedback) =>
    set({
      reports: {
        ...Object.fromEntries(
          Object.entries(get().reports || {}).filter(
            ([, v]) => Date.now() - v.stamp < 5000,
          ),
        ),
        [d.key]: { ...d, stamp: Date.now() },
      },
    }),
  );
  const ping = () => {
    if (!socket.connected) return;
    const start = performance.now();
    socket
      .timeout(4000)
      .emit("latency", (err: unknown) =>
        set({ ping: err ? undefined : Math.round(performance.now() - start) }),
      );
  };
  socket.on("connect", ping);
  const timer = setInterval(ping, 10000);
  const renew = setInterval(() => saveSeat(true), 300000);
  socket.on("presence", (presence) => set({ presence }));
  socket.on("skipIntro", () => window.dispatchEvent(new Event("skipIntro")));
  socket.on("removed", () => {
    const seat = recent().find((s) => s.key === token);
    if (seat) forget(seat);
    sessionStorage.removeItem("room:" + code);
    socket.disconnect();
    location.replace("/");
  });
  socket.on("state", (view: View) => {
    const old = get().view;
    const verdict =
      screen &&
      old?.turn != null &&
      old.stage === "play" &&
      view.stage !== "board" &&
      view.turn !== old.turn
        ? view.players[old.turn]?.verdict
        : undefined;
    if (verdict !== undefined) beep(verdict ? 1180 : 290);
    else if (view.turn != null && view.turn !== old?.turn) beep(880);
    else if (
      view.stage === "play" &&
      !view.waiting &&
      view.turn === null &&
      view.readyAt <= view.now &&
      (old?.waiting || old?.turn != null || old?.stage !== "play")
    )
      beep(960);
    else if (view.stage !== old?.stage) beep(540);
    const selected = get().pack;
    const mismatch =
      view.host &&
      view.stage !== "lobby" &&
      selected &&
      (view.name !== selected.name ||
        (!!view.sourceKey && selected.sourceKey !== view.sourceKey));
    set({
      view,
      offset: view.now - Date.now(),
      online: true,
      ...(mismatch ? { media: new Map(), pack: undefined } : {}),
    });
    if (
      view.host &&
      (!old || old.name !== view.name || old.sourceKey !== view.sourceKey) &&
      !get().pack &&
      !get().loading
    )
      void restoreSource(view);
    saveSeat();
  });
  socket.on("disconnect", () => set({ online: false }));
  socket.on("connect_error", (e) => report(e.message));
  return () => {
    clearInterval(timer);
    clearInterval(renew);
    socket.disconnect();
  };
}
let previous = "";
function saveSeat(refresh = false) {
  const v = get().view;
  if (!v || !get().online || screen || watch || token === "guest") return;
  const me = v.players.find((p) => p.me);
  if (!v.host && !me) return;
  const label = v.host ? "Ведущий" : me!.name;
  const pinned = !!v.host && !!v.saves?.length;
  if (!refresh && previous === label + pinned) return;
  previous = label + pinned;
  remember({ code, key: token, label, at: Date.now(), pinned });
}
export async function libraryFetch(
  params: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<Response> {
  const res = await fetch(
    "/library?" + new URLSearchParams({ ...params, c: code }),
    { headers: { "X-Key": token }, signal },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw Error(body.error || "Библиотека недоступна");
  }
  return res;
}
let generation = 0;
async function restoreSource(view: View) {
  const id = ++generation;
  try {
    const saved = await source(token, view.sourceKey || view.name);
    if (!saved || generation !== id) return;
    const { readPack, demo } = await import("./pack");
    const result = saved.file
      ? await readPack(saved.file)
      : { pack: demo(), media: new Map() };
    result.pack.sourceKey = saved.name;
    const v = get().view;
    if (
      id === generation &&
      v?.host &&
      (!v.name || v.name === result.pack.name)
    )
      set(result);
  } catch {
    if (view.needsMedia)
      report("Для воспроизведения повторно выберите исходный пакет.");
  }
}
async function post<T>(
  path: string,
  data: unknown,
  c = code,
  k = token,
): Promise<T> {
  const res = await fetch("/" + path + "?c=" + encodeURIComponent(c), {
    method: "POST",
    headers: { "X-Key": k },
    body: data instanceof Blob ? data : JSON.stringify(data),
  });
  const out = await res.json();
  if (!res.ok) throw Error(out.error || "Ошибка сервера");
  return out;
}
export async function enter(
  role: "create" | "join" | "watch",
  room: string,
  name: string,
) {
  try {
    const c = room.trim().toUpperCase();
    if (role !== "create" && !/^[A-F0-9]{6}$/.test(c))
      throw Error("Введите код из шести символов");
    if (role === "watch") {
      sessionStorage.setItem("viewer:" + c, name.trim());
      location.assign("/?room=" + c + "&watch");
      return;
    }
    if (role === "join" && name.trim()) {
      for (const seat of recent()) {
        if (
          seat.code === c &&
          seat.label === name.trim() &&
          (await resumeSeat(seat, name.trim()))
        )
          return;
      }
    }
    const data = await post<{ code?: string; token: string }>(
      role === "create" ? "create" : "act",
      { a: role, x: name },
      c,
      "guest",
    );
    const target = data.code || c;
    sessionStorage.setItem("room:" + target, data.token);
    location.assign("/?room=" + target);
  } catch (e) {
    report(e);
  }
}
export async function prepare(file?: File) {
  const id = ++generation;
  set({ loading: true });
  try {
    const { readPack, demo } = await import("./pack");
    const result = file
      ? await readPack(file)
      : { pack: demo(), media: new Map() };
    const v = get().view;
    if (v?.stage !== "lobby" && v?.name !== result.pack.name)
      throw Error("Выберите исходный пакет");
    if (id !== generation) return false;
    result.pack.sourceKey =
      v?.stage !== "lobby" && v?.sourceKey
        ? v.sourceKey
        : file
          ? JSON.stringify([
              result.pack.name,
              file.name,
              file.size,
              file.lastModified,
            ])
          : result.pack.name;
    set(result);
    if (v?.host)
      void cache(token, "write", result.pack.sourceKey, file).catch(() =>
        report(
          "Пакет открыт. Браузер не смог сохранить его для восстановления.",
        ),
      );
    return true;
  } catch (e) {
    report(e);
    return false;
  } finally {
    if (generation === id) set({ loading: false });
  }
}
let picking = false;
export async function act(a: Action, x?: unknown) {
  const { view: v, online, pack, media } = get();
  if (!v || !online || watch || screen || v.removed) return false;
  if (a === "pick" && picking) return false;
  try {
    if (a === "pick") {
      picking = true;
      const i = Number(x);
      const links = await uploadMedia(
        pack?.rounds[v.roundIndex]?.items[i],
        media,
        (b) => post("upload", b),
        report,
      );
      x = { i, links };
    }
    await post("act", { a, x, v: v.rev, questionId: v.questionId });
    return true;
  } catch (e) {
    report(e);
    return false;
  } finally {
    if (a === "pick") picking = false;
  }
}

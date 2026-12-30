import { useEffectEvent, useEffect, useState } from "react";
import { Play, Pause, RotateCcw, Expand, Volume2 } from "lucide-react";
import { act, screen, useGame, notifyTV, audio, code } from "./store";
import "./host.css";
import type { Playback, View } from "./model";

function position(m: Playback, now: number) {
  return m.position + (m.playing ? Math.max(0, now - m.at) / 1000 : 0);
}
function mediaElements() {
  return [
    ...document.querySelectorAll<HTMLMediaElement>(".stage video,.stage audio"),
  ];
}
const meters = new WeakMap<HTMLMediaElement, AnalyserNode>();
function drawWave(el: HTMLMediaElement) {
  const canvas = document.querySelector<HTMLCanvasElement>(".wave"),
    ctx = canvas?.getContext("2d");
  if (!ctx || !canvas || !audio || audio.state !== "running") return;
  let meter = meters.get(el);
  if (!meter) {
    meter = audio.createAnalyser();
    meter.fftSize = 256;
    audio
      .createMediaElementSource(el)
      .connect(meter)
      .connect(audio.destination);
    meters.set(el, meter);
  }
  const values = new Uint8Array(meter.frequencyBinCount);
  let frame = 0;
  function draw() {
    meter!.getByteFrequencyData(values);
    ctx!.clearRect(0, 0, 840, 112);
    ctx!.fillStyle = getComputedStyle(document.body).getPropertyValue("--tone");
    for (let i = 0; i < 70; i++) {
      const height = 4 + values[Math.abs(35 - i) * 2] * 0.4;
      ctx!.fillRect(i * 12, 56 - height / 2, 8, height);
    }
    frame = requestAnimationFrame(draw);
  }
  draw();
  return () => cancelAnimationFrame(frame);
}
export function Projection({ s }: { s: View }) {
  const [warning, set] = useState(""),
    [retry, again] = useState(0),
    m = s.playback;
  const readPlayback = useEffectEvent(() => m);
  useEffect(() => {
    const m = readPlayback();
    set("");
    if (!screen || !m) return;
    if (m.index < 0) {
      for (const el of mediaElements()) el.pause();
      return;
    }
    const holder = document.querySelector<HTMLElement>(
      "[data-slot='" + m.index + "']",
    );
    const target = holder?.querySelector<HTMLMediaElement | HTMLImageElement>(
      "video,audio,img",
    );
    for (const el of mediaElements()) if (el !== target) el.pause();
    if (!target) return;
    let disposed = false,
      status = "Загрузка";
    const send = () =>
      notifyTV("projection", {
        id: s.questionId,
        index: m.index,
        status,
        time: target instanceof HTMLMediaElement ? target.currentTime : 0,
      });
    const report = (value: string) => {
      if (!disposed) {
        status = value;
        send();
      }
    };
    const timer = setInterval(send, 1500);
    const events = new AbortController(),
      options = { signal: events.signal };
    const fail = () => {
      if (!disposed) {
        report("Ошибка");
        set("Не удалось открыть файл");
      }
    };
    target.addEventListener("error", fail, options);
    let stop: (() => void) | undefined;
    if (target instanceof HTMLMediaElement) {
      target.muted = !!s.quiet;
      target.volume = m.volume;
      target.addEventListener(
        "playing",
        () => {
          report(target.muted || !target.volume ? "Без звука" : "Играет");
          set("");
        },
        options,
      );
      target.addEventListener("waiting", () => report("Загрузка"), options);
      target.addEventListener("ended", () => report("Завершено"), options);
      target.addEventListener(
        "pause",
        () => report(target.ended ? "Завершено" : "Пауза"),
        options,
      );
      const sync = () => {
        if (disposed) return;
        const pos = position(
          m,
          s.paused || Date.now() + useGame.getState().offset,
        );
        if (Math.abs(target.currentTime - pos) > 0.18) target.currentTime = pos;
        if (s.paused || !m.playing) {
          target.pause();
          report(m.length && pos >= m.length ? "Завершено" : "Пауза");
        } else {
          void target
            .play()
            .then(() => {
              if (!disposed)
                report(target.muted || !target.volume ? "Без звука" : "Играет");
            })
            .catch((e) => {
              if (disposed || e.name === "AbortError") return;
              if (e.name === "NotAllowedError") {
                set("Звук заблокирован");
                report("Звук заблокирован");
              } else fail();
            });
        }
      };
      if (target.error) fail();
      else if (target.readyState >= 1) sync();
      else
        target.addEventListener("loadedmetadata", sync, {
          ...options,
          once: true,
        });
      stop = drawWave(target);
    } else if (target.complete) {
      if (target.naturalWidth) report("Показ");
      else fail();
    } else target.addEventListener("load", () => report("Показ"), options);
    send();
    return () => {
      disposed = true;
      events.abort();
      clearInterval(timer);
      stop?.();
    };
  }, [
    s.stage,
    s.questionId,
    s.paused,
    s.quiet,
    m?.index,
    m?.at,
    m?.position,
    m?.playing,
    m?.length,
    m?.volume,
    m?.both,
    retry,
  ]);
  useEffect(() => {
    const target = document.querySelector<HTMLElement>(
      "[data-slot='" + m?.index + "'] :is(img,video)",
    );
    if (!target) return;
    target.classList.toggle("projected", !!m?.zoom);
    if (m?.zoom && target.tagName === "IMG" && !target.closest(".pointFrame"))
      target.style.objectPosition =
        50 + (m.panX || 0) + "% " + (50 + (m.panY || 0)) + "%";
    return () => {
      target.classList.remove("projected");
      target.style.objectPosition = "";
    };
  }, [s.stage, m?.both, m?.index, m?.zoom, m?.panX, m?.panY]);
  return warning ? (
    <button
      className="unlock airWarning"
      onClick={() => {
        const el = document.querySelector<HTMLMediaElement>(
          ".liveFile audio,.liveFile video",
        );
        if (el?.error) el.load();
        void audio?.resume();
        again((x) => x + 1);
      }}
    >
      {warning} · Повторить
    </button>
  ) : null;
}
export function Remote({ s, now }: { s: View; now: number }) {
  const parts = [
    ...(s.question?.front || []),
    ...(s.stage === "answer" ? s.question?.back || [] : []),
  ];
  const reports = useGame((x) => x.reports);
  const current = s.playback;
  const stopFailedProbe = useEffectEvent(() => {
    if (current?.playing) void act("media", { ...current, playing: false });
  });
  const online = useGame((x) => x.online);
  const file = parts[current?.index ?? -1];
  const index = current?.index;
  useEffect(() => {
    if (index == null || current?.length || !file?.url || file.type === "image")
      return;
    const probe = document.createElement(
      file.type === "video" ? "video" : "audio",
    );
    probe.preload = "metadata";
    const ready = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0)
        notifyTV("duration", {
          id: s.questionId,
          index,
          length: probe.duration,
        });
    };
    probe.onerror = () => {
      stopFailedProbe();
    };
    probe.onloadedmetadata = ready;
    probe.ondurationchange = ready;
    probe.src = "/media?c=" + code + "&id=" + encodeURIComponent(file.url);
    return () => {
      probe.onerror = null;
      probe.onloadedmetadata = null;
      probe.ondurationchange = null;
      probe.removeAttribute("src");
      probe.load();
    };
  }, [s.questionId, file?.url, file?.type, index, current?.length, online]);
  const available = parts.map((v, i) => ({ v, i })).filter(({ v }) => v.url);
  if (!available.length || !["play", "answer"].includes(s.stage)) return null;
  const m = s.playback ?? {
    playing: false,
    index: available[0].i,
    position: 0,
    volume: 0.8,
    at: now,
    zoom: false,
  };
  const i = parts[m.index]?.url ? m.index : available[0].i;
  const image = parts[i].type === "image";
  const element = [
    ...document.querySelectorAll<HTMLMediaElement>(".desk audio,.desk video"),
  ].find((e) => e.src.endsWith("id=" + parts[i].url));
  const length = m.length || element?.duration || 0;
  const pos = position(m, now),
    ended = length > 0 && pos >= length;
  const send = (patch: Partial<Playback>) =>
    act("media", { ...m, index: i, position: pos, ...patch });
  const jump = (index: number) =>
    send({ index, playing: false, position: 0, zoom: false, panX: 0, panY: 0 });
  const feedback = Object.values(reports || {}).filter(
    (d) =>
      d.id === s.questionId &&
      d.index === m.index &&
      Date.now() - d.stamp < 4500,
  );
  const track = available.findIndex((a) => a.i === i);
  return (
    <div className="remote">
      <div className="feedback">
        {feedback.map((d, k) => (
          <span key={d.key}>
            Экран {k + 1} · {d.status} {Math.floor(d.time)} с{" "}
          </span>
        ))}
        {!feedback.length && "Нет подтверждения с табло"}
      </div>
      {s.stage === "answer" && (
        <>
          <button onClick={() => send({ both: !m.both, index: m.index })}>
            {m.both ? "Раздельно" : "Показать вместе"}
          </button>
          {["Вопрос", "Ответ"].map((name, k) => {
            const a = available.find(
              (a) => Number(a.i >= (s.question?.front.length || 0)) === k,
            );
            return a || k === 1 ? (
              <button
                key={name}
                onClick={() =>
                  send({
                    index: a?.i ?? -1,
                    playing: false,
                    position: 0,
                    zoom: false,
                    both: false,
                  })
                }
              >
                {name}
              </button>
            ) : null;
          })}
        </>
      )}
      <button
        title="Предыдущий файл"
        disabled={track <= 0}
        onClick={() => jump(available[track - 1].i)}
      >
        ←
      </button>
      <button
        title="Следующий файл"
        disabled={track >= available.length - 1}
        onClick={() => jump(available[track + 1].i)}
      >
        →
      </button>
      <button
        onClick={() => send({ playing: false, position: 0, zoom: false })}
      >
        Стоп
      </button>
      {image && m.zoom && (
        <>
          {[
            [-20, 0, "←"],
            [20, 0, "→"],
            [0, -20, "↑"],
            [0, 20, "↓"],
          ].map(([x, y, label]) => (
            <button
              key={label}
              onClick={() =>
                send({
                  panX: (m.panX || 0) + Number(x),
                  panY: (m.panY || 0) + Number(y),
                })
              }
            >
              {label}
            </button>
          ))}
        </>
      )}

      <strong>Табло</strong>
      <select
        aria-label="Файл на табло"
        value={i}
        onChange={(e) =>
          send({
            index: +e.target.value,
            position: 0,
            playing: false,
            zoom: false,
          })
        }
      >
        {available.map(({ v, i }) => (
          <option key={i} value={i}>
            {i >= (s.question?.front.length || 0) ? "Ответ · " : "Вопрос · "}
            {v.type === "image"
              ? "Изображение"
              : v.type === "video"
                ? "Видео"
                : "Аудио"}{" "}
            · {i + 1}
          </option>
        ))}
      </select>
      {!image && (
        <>
          <button
            data-a="playback"
            title="Пуск или пауза"
            onClick={() =>
              send({ playing: ended || !m.playing, position: ended ? 0 : pos })
            }
          >
            {m.playing && !ended ? <Pause /> : <Play />}
          </button>
          <button
            title="С начала"
            onClick={() => send({ position: 0, playing: true })}
          >
            <RotateCcw />
          </button>
          <button onClick={() => send({ position: Math.max(0, pos - 5) })}>
            −5
          </button>
          <input
            aria-label="Перемотка"
            type="range"
            min={0}
            max={Number.isFinite(length) && length ? length : Math.max(60, pos)}
            step=".1"
            value={pos}
            onChange={(e) => send({ position: +e.target.value })}
          />
          <span>{Math.floor(Math.min(pos, length || pos))} с</span>
          <button
            onClick={() =>
              send({ position: Math.min(length || Infinity, pos + 5) })
            }
          >
            +5
          </button>
          <Volume2 />
          <input
            aria-label="Громкость"
            type="range"
            min="0"
            max="1"
            step=".05"
            value={m.volume}
            onChange={(e) => send({ volume: +e.target.value })}
          />
        </>
      )}
      {(image || parts[i].type === "video") && (
        <button
          className={m.zoom ? "chosen" : ""}
          title={m.zoom ? "Вернуть обычный размер" : "Увеличить на табло"}
          onClick={() => send({ zoom: !m.zoom, panX: 0, panY: 0 })}
        >
          <Expand />
        </button>
      )}
    </div>
  );
}

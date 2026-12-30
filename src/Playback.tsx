import { useEffectEvent, useEffect, useState, useRef } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Expand,
  Volume2,
  Square,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { act, screen, useGame, notifyTV, audio, code } from "./store";
import "./host.css";
import "./mediaDesk.css";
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
    const send = () => {
      target.dispatchEvent(
        new CustomEvent("projectionstatus", { detail: status }),
      );
      notifyTV("projection", {
        id: s.questionId,
        index: m.index,
        status,
        time: target instanceof HTMLMediaElement ? target.currentTime : 0,
      });
    };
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
      target.preload = "auto";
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
      if (
        !matchMedia("(prefers-reduced-motion: reduce)").matches &&
        m.playing &&
        !s.paused
      )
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
  const busy = useRef(false),
    [pending, setPending] = useState(false);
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
  const track = available.findIndex((a) => a.i === m.index);
  const image = parts[i].type === "image";
  const length = m.length || 0;
  const pos = Math.min(position(m, now), length || Infinity),
    ended = length > 0 && pos >= length;
  const send = async (patch: Partial<Playback>) => {
    if (busy.current || !online || s.paused) return;
    busy.current = true;
    setPending(true);
    try {
      await act("media", { ...m, index: i, position: pos, ...patch });
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  const jump = (index: number, both = m.both) =>
    send({
      index,
      playing: false,
      position: 0,
      zoom: false,
      panX: 0,
      panY: 0,
      both,
    });
  const feedback = Object.values(reports || {}).filter(
    (d) =>
      d.id === s.questionId &&
      d.index === m.index &&
      Date.now() - d.stamp < 4500,
  );
  const firstAnswer = s.question?.front.length || 0;
  return (
    <fieldset
      className="remote airDesk"
      disabled={pending || !online || !!s.paused}
      aria-label="Управление медиа на табло"
      aria-busy={pending}
    >
      <div className="airQueue">
        <strong>В эфире</strong>
        {available.length > 1 && (
          <button
            title="Предыдущий файл"
            aria-label="Предыдущий файл"
            disabled={track <= 0}
            onClick={() => jump(available[track - 1].i)}
          >
            <SkipBack />
          </button>
        )}
        <select
          aria-label="Файл на табло"
          value={m.index}
          onChange={(e) => jump(+e.target.value)}
        >
          {track < 0 && (
            <option value="-1" disabled>
              Ответ без медиа
            </option>
          )}
          {available.map(({ v, i }, k) => (
            <option key={i} value={i}>
              {k + 1}/{available.length} ·{" "}
              {i >= firstAnswer ? "Ответ" : "Вопрос"} ·{" "}
              {v.type === "image"
                ? "Фото"
                : v.type === "video"
                  ? "Видео"
                  : "Аудио"}
            </option>
          ))}
        </select>
        {available.length > 1 && (
          <button
            title="Следующий файл"
            aria-label="Следующий файл"
            disabled={track >= available.length - 1}
            onClick={() => jump(available[track + 1].i)}
          >
            <SkipForward />
          </button>
        )}
        {s.stage === "answer" && (
          <>
            {["Вопрос", "Ответ"].map((name, k) => {
              const item = available.find(
                (a) => Number(a.i >= firstAnswer) === k,
              );
              return item || k === 1 ? (
                <button key={name} onClick={() => jump(item?.i ?? -1, false)}>
                  {name}
                </button>
              ) : null;
            })}
            <button
              aria-pressed={!!m.both}
              onClick={() => send({ both: !m.both, index: m.index })}
            >
              {m.both ? "Раздельно" : "Показать вместе"}
            </button>
          </>
        )}
      </div>
      {track >= 0 && (
        <div className="airTransport">
          {!image && (
            <>
              <button
                data-a="playback"
                title="Пуск или пауза"
                aria-label={
                  m.playing && !ended ? "Пауза на табло" : "Запустить на табло"
                }
                onClick={() =>
                  send({
                    playing: ended || !m.playing,
                    position: ended ? 0 : pos,
                  })
                }
              >
                {m.playing && !ended ? <Pause /> : <Play />}
              </button>
              <button
                title="С начала"
                aria-label="С начала"
                onClick={() => send({ position: 0, playing: true })}
              >
                <RotateCcw />
              </button>
              <button
                title="Стоп"
                aria-label="Стоп"
                onClick={() =>
                  send({ playing: false, position: 0, zoom: false })
                }
              >
                <Square />
              </button>
              <button
                aria-label="Назад на 5 секунд"
                onClick={() => send({ position: Math.max(0, pos - 5) })}
              >
                −5
              </button>
              <Scrub
                key={i}
                label="Перемотка"
                max={length || Math.max(60, pos)}
                step={0.1}
                value={pos}
                commit={(position) => send({ position })}
              />
              <button
                aria-label="Вперёд на 5 секунд"
                onClick={() =>
                  send({ position: Math.min(length || Infinity, pos + 5) })
                }
              >
                +5
              </button>
              <output>
                {formatTime(pos)} / {length ? formatTime(length) : "–:––"}
              </output>
              <span className="airVolume">
                <Volume2 aria-hidden="true" />
                <Scrub
                  label="Громкость"
                  max={1}
                  step={0.05}
                  value={m.volume}
                  commit={(volume) => send({ volume })}
                />
              </span>
            </>
          )}
          {(image || parts[i].type === "video") && (
            <button
              className={m.zoom ? "chosen" : ""}
              title={m.zoom ? "Вернуть обычный размер" : "Увеличить на табло"}
              aria-pressed={m.zoom}
              onClick={() => send({ zoom: !m.zoom, panX: 0, panY: 0 })}
            >
              <Expand />
              {image && (m.zoom ? "Обычный размер" : "Увеличить")}
            </button>
          )}
          {image &&
            m.zoom &&
            (
              [
                [-20, 0, "←"],
                [20, 0, "→"],
                [0, -20, "↑"],
                [0, 20, "↓"],
              ] as const
            ).map(([x, y, label]) => (
              <button
                key={label}
                onClick={() =>
                  send({ panX: (m.panX || 0) + x, panY: (m.panY || 0) + y })
                }
              >
                {label}
              </button>
            ))}
        </div>
      )}
      <div className="feedback">
        {pending && "Отправка…"}
        {!online
          ? "Нет связи с сервером"
          : track < 0
            ? "На табло ответ без медиа"
            : feedback.length
              ? feedback.map((d, k) => (
                  <span key={d.key}>
                    Экран {k + 1} ·{" "}
                    {d.status === "Пауза" &&
                    !m.playing &&
                    !m.position &&
                    !s.paused &&
                    s.turn == null
                      ? "Готово к запуску"
                      : d.status}
                    {!image && " · " + formatTime(d.time)}
                  </span>
                ))
              : "Нет подтверждения с табло"}
      </div>
    </fieldset>
  );
}

function formatTime(seconds: number) {
  return (
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0")
  );
}

function Scrub({
  label,
  max,
  step,
  value,
  commit,
}: {
  label: string;
  max: number;
  step: number;
  value: number;
  commit: (value: number) => Promise<void>;
}) {
  const [draft, setDraft] = useState<number>();
  const dragging = useRef(false);
  return (
    <input
      type="range"
      min={0}
      max={max}
      step={step}
      value={draft ?? value}
      aria-label={label}
      aria-valuetext={
        max === 1 && step === 0.05
          ? Math.round((draft ?? value) * 100) + "%"
          : formatTime(draft ?? value)
      }
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onLostPointerCapture={(e) => {
        if (!dragging.current) return;
        dragging.current = false;
        if (draft != null) void commit(+e.currentTarget.value);
        setDraft(undefined);
      }}
      onPointerCancel={() => {
        dragging.current = false;
        setDraft(undefined);
      }}
      onChange={(e) => {
        if (dragging.current) setDraft(+e.target.value);
        else void commit(+e.target.value);
      }}
    />
  );
}

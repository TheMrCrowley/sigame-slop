import { canPass } from "./QuestionCue";
import { useEffect, useRef, useState } from "react";
import {
  Tv,
  SlidersHorizontal,
  Radio,
  Trophy,
  History,
  X,
  Maximize,
  Minimize,
  Gamepad2,
  Mic,
  BellRing,
  LockKeyhole,
  Hourglass,
  Check,
  ArrowLeft,
  ChevronRight,
  BookOpen,
} from "lucide-react";
import { motion, MotionConfig } from "motion/react";
import { act, code, displayMode, report, sound, useGame } from "./store";
import { Results } from "./Results";
import type { View, Part } from "./model";
import "./audience.css";
type Props = { s: View };
function usePreference(key: string, initial = false) {
  const [on, set] = useState(
    localStorage[key] === undefined ? initial : localStorage[key] === "1",
  );
  return [
    on,
    () => {
      localStorage[key] = on ? "0" : "1";
      set(!on);
    },
  ] as const;
}
export function KeepAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined,
      done = false;
    async function acquire() {
      if (
        document.hidden ||
        !navigator.wakeLock ||
        localStorage.awake === "0" ||
        (lock && !lock.released)
      )
        return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (done || localStorage.awake === "0") await next.release();
        else lock = next;
      } catch {
        // Wake lock is optional and may be denied by the browser.
      }
    }
    function change() {
      if (localStorage.awake === "0") void lock?.release();
      else void acquire();
    }
    change();
    document.addEventListener("visibilitychange", change);
    window.addEventListener("awake", change);
    return () => {
      done = true;
      void lock?.release();
      document.removeEventListener("visibilitychange", change);
      window.removeEventListener("awake", change);
    };
  }, []);
  return null;
}
function rank(s: View, score: number) {
  return 1 + s.players.filter((v) => v.score > score).length;
}
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
export function Standings({ s, end = false }: Props & { end?: boolean }) {
  if (end) return <Results s={s} />;
  const sorted = [...s.players].sort((a, b) => b.score - a.score);
  return (
    <section className="ranking">
      <h2>Рейтинг</h2>
      <p className="rankNote">За игру · верно / ошибки / фальстарты</p>
      {sorted.map((v) => (
        <motion.div
          layout="position"
          key={v.name}
          className={v.me ? "mine" : ""}
        >
          <span>{rank(s, v.score)}</span>
          <strong>
            №{v.seat} · {v.name}
            {v.me ? " · вы" : ""}
          </strong>
          <small>
            {v.stats?.right || 0} / {v.stats?.wrong || 0} /{" "}
            {v.stats?.early || 0}
          </small>
          <b>
            {v.delta !== undefined && (
              <em className={v.delta < 0 ? "bad" : ""}>{signed(v.delta)}</em>
            )}
            {v.score}
          </b>
        </motion.div>
      ))}
    </section>
  );
}

// Store only information disclosed to this tab before the final. The public feed
// rolls back with undo/load and bounds the lifetime of the linked answers.
type Review = {
  scores?: { name: string; score: number; seat?: number }[];
  image?: string;
  anchor: string;
  id: string;
  round: number;
  title: string;
  front: string;
  back: string;
  right: number;
  wrong: number;
};
const entryKey = (e: { at: number; text: string }) => e.at + "|" + e.text;
function describe(parts: Part[]) {
  return parts
    .map((part) =>
      part.ref
        ? part.type === "image"
          ? "[Изображение]"
          : part.type === "video"
            ? "[Видео]"
            : "[Аудио]"
        : part.s,
    )
    .map((text, i) => (parts[i].choice ? parts[i].choice + " · " + text : text))
    .filter(Boolean)
    .join("\n");
}
const reviewKey = "public-reviews:" + code;
function restoredReviews(s: View): Review[] {
  if (s.stage === "lobby") return [];
  try {
    const entries: Review[] = JSON.parse(
      sessionStorage.getItem(reviewKey) ?? "[]",
    );
    const keys = new Set(s.feed?.map(entryKey));
    return entries.filter((item) => keys.has(item.anchor));
  } catch {
    return [];
  }
}
function useReviews(s: View) {
  const [items, setItems] = useState<Review[]>(() => restoredReviews(s));
  useEffect(() => {
    try {
      if (items.length)
        sessionStorage.setItem(reviewKey, JSON.stringify(items));
      else sessionStorage.removeItem(reviewKey);
    } catch {
      // Keep the live feed usable when storage is disabled.
    }
  }, [items]);
  const image =
    !s.final && s.stage === "answer"
      ? [...(s.question?.front ?? []), ...(s.question?.back ?? [])].find(
          (p) => p.type === "image" && p.url,
        )?.url
      : undefined;
  useEffect(() => {
    if (!image) return;
    const preview = new Image();
    preview.onload = () => {
      const canvas = document.createElement("canvas");
      const ratio = Math.min(1, 640 / Math.max(preview.width, preview.height));
      canvas.width = Math.max(1, Math.round(preview.width * ratio));
      canvas.height = Math.max(1, Math.round(preview.height * ratio));
      canvas
        .getContext("2d")
        ?.drawImage(preview, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", 0.76);
      setItems((list) =>
        list.map((item, i) =>
          item.id === s.questionId
            ? { ...item, image: url }
            : i >= 8
              ? { ...item, image: undefined }
              : item,
        ),
      );
    };
    preview.src = "/media?c=" + code + "&id=" + encodeURIComponent(image);
    return () => {
      preview.onload = null;
    };
  }, [image, s.questionId]);
  useEffect(() => {
    setItems((prev) => {
      if (s.stage === "lobby" || !s.feed?.length)
        return prev.length ? [] : prev;
      const keys = new Set(s.feed.map(entryKey));
      const current = prev.filter((item) => keys.has(item.anchor));
      if (
        s.stage === "answer" &&
        !s.final &&
        s.question &&
        s.questionId &&
        !current.some((item) => item.id === s.questionId)
      ) {
        return [
          {
            scores: s.players
              .map(({ name, score, seat }) => ({ name, score, seat }))
              .sort((a, b) => b.score - a.score),
            anchor: entryKey(s.feed[0]),
            id: s.questionId,
            round: s.roundIndex,
            title: s.question.theme + " · " + s.cost,
            front: describe(s.question.front),
            back:
              describe(s.question.back) ||
              (s.question.point
                ? "Ответ отмечен на изображении"
                : "Нет текстового ответа"),
            right: s.players.filter((v) => v.verdict === true).length,
            wrong: s.players.filter((v) => v.verdict === false).length,
          },
          ...current,
        ];
      }
      return current.length === prev.length ? prev : current;
    });
  }, [s]);
  return items;
}

function SpectatorFeed({ s, items }: Props & { items: Review[] }) {
  const [reviews, show] = useState(false);
  const [chart, setChart] = useState(false);
  const round = items.filter((item) => item.round === s.roundIndex);
  return (
    <section className="feed">
      <div className="feedSwitch">
        <button
          aria-pressed={!reviews && !chart}
          onClick={() => {
            setChart(false);
            show(false);
          }}
        >
          События
        </button>
        <button
          aria-pressed={reviews && !chart}
          onClick={() => {
            setChart(false);
            show(true);
          }}
        >
          <BookOpen /> Вопросы · {items.length}
        </button>
        <button aria-pressed={chart} onClick={() => setChart(true)}>
          Ход игры
        </button>
      </div>
      {chart ? (
        <div className="leaderTrack">
          <h3>Лидеры после каждого вопроса</h3>
          {!items.length && (
            <p>График появится после первого раскрытого ответа.</p>
          )}
          {items.map((item) => {
            const best = item.scores?.[0]?.score ?? 0;
            return (
              <article key={item.id}>
                <small>{item.title}</small>
                <strong>
                  {item.scores
                    ?.filter((v) => v.score === best)
                    .map((v) => v.name)
                    .join(" · ")}{" "}
                  · {best}
                </strong>
                <meter
                  min={0}
                  max={Math.max(
                    1,
                    ...items.map((r) => Math.abs(r.scores?.[0]?.score ?? 0)),
                  )}
                  value={Math.abs(best)}
                />
              </article>
            );
          })}
        </div>
      ) : !reviews ? (
        <>
          {!s.feed?.length && <p>Здесь появятся события игры</p>}
          {s.feed?.map((e) => (
            <div key={entryKey(e)}>
              <small>{new Date(e.at).toLocaleTimeString("ru")}</small>
              {e.text}
            </div>
          ))}
        </>
      ) : (
        <>
          <p className="rankNote">
            Раунд {s.roundIndex + 1} · по раскрытым вопросам в этой вкладке
          </p>
          <div className="roundStats">
            <span>
              Вопросов <b>{round.length}</b>
            </span>
            <span>
              Верно <b>{round.reduce((n, r) => n + r.right, 0)}</b>
            </span>
            <span>
              Ошибок <b>{round.reduce((n, r) => n + r.wrong, 0)}</b>
            </span>
          </div>
          {!items.length && <p>Здесь появятся сыгранные вопросы до финала.</p>}
          {items.map((item) => (
            <details key={item.id}>
              <summary>
                <ChevronRight />
                <span>
                  {item.title}
                  <small>Раунд {item.round + 1}</small>
                </span>
              </summary>
              <p>{item.front}</p>
              {item.image && (
                <img
                  className="reviewImage"
                  alt={item.title}
                  src={item.image}
                />
              )}
              <strong>{item.back}</strong>
            </details>
          ))}
        </>
      )}
    </section>
  );
}
export function Audience({
  s,
  children,
}: Props & { children: React.ReactNode }) {
  const { online, ping, audible } = useGame(),
    me = s.players.find((v) => v.me);
  const reviews = useReviews(s);
  const [tab, go] = useState(0),
    [remote, toggle] = usePreference("remote"),
    [large, size] = usePreference("bigText"),
    [reduce, motionOff] = usePreference("lessMotion"),
    [awake, stay] = usePreference("awake", true),
    [vibe, vibrate] = usePreference("haptic", true),
    [tv, theme] = usePreference("tv"),
    [full, setFull] = useState(!!document.fullscreenElement);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    document.body.classList.toggle("tv", tv);
  }, [tv]);
  useEffect(() => {
    const update = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const ended = s.stage === "end",
    inLobby = s.stage === "lobby",
    isPlayer = !!me;
  useEffect(() => {
    go(0);
    window.scrollTo(0, 0);
  }, [ended, inLobby]);
  useEffect(() => {
    if (isPlayer && ["play", "bets", "special", "answer"].includes(s.stage))
      go(0);
  }, [s.stage, isPlayer]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, s.stage]);
  const live =
    !!me && !s.final && !s.question?.collective && s.stage === "play";
  return (
    <MotionConfig reducedMotion={reduce ? "always" : "user"}>
      <div
        className={[
          "audience",
          remote && live ? "handset" : "",
          large ? "larger" : "",
          reduce ? "still" : "",
          live ? "playing" : "",
          !me ? "spectator" : "",
        ].join(" ")}
      >
        <div className="compact">
          <button
            aria-label={
              me
                ? tab
                  ? "К игре"
                  : "Открыть рейтинг"
                : "Настройки наблюдателя"
            }
            className="identity"
            onClick={() => (me ? go(tab ? 0 : 1) : dialog.current?.showModal())}
          >
            <i className={online ? "connected" : ""} />
            <strong>
              {me ? (
                "№" + me.seat + " · " + me.name
              ) : (
                <>
                  <span className="observerLabel">Режим наблюдателя</span>
                  <span className="shortLabel">Зритель</span>
                </>
              )}
            </strong>
            {me && (
              <b>
                {me.score} · #{rank(s, me.score)}
                {me.delta !== undefined && (
                  <em
                    key={s.questionId + ":" + me.delta}
                    className={me.delta < 0 ? "bad" : ""}
                    aria-live="polite"
                  >
                    {signed(me.delta)}
                  </em>
                )}
              </b>
            )}
          </button>
          {me && live && !tab && (
            <button
              className="remoteSwitch"
              aria-label={remote ? "Показать вопрос" : "Только кнопка"}
              title={remote ? "Показать вопрос" : "Только кнопка"}
              aria-pressed={remote}
              onClick={toggle}
            >
              <Gamepad2 />
              {remote && <span>Вопрос</span>}
            </button>
          )}
          {!me && (
            <button
              className="cast"
              onClick={() => {
                displayMode(true);
                if (!document.fullscreenElement)
                  void document.documentElement
                    .requestFullscreen?.()
                    .catch(() => report("Табло открыто в окне"));
              }}
            >
              <Tv /> На телевизор
            </button>
          )}
          <button
            aria-label="Настройки"
            onClick={() => dialog.current?.showModal()}
          >
            <SlidersHorizontal />
          </button>
        </div>
        <dialog ref={dialog} className="options">
          <div className="row">
            <h3>Настройки</h3>
            <button
              aria-label="Закрыть"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          <p>
            {s.name} · {code}
          </p>
          <small>
            {online
              ? "В сети" + (ping != null ? " · " + ping + " мс" : "")
              : "Нет связи"}
          </small>
          {me && (
            <button aria-pressed={remote} onClick={toggle}>
              <Gamepad2 /> Режим пульта ·{" "}
              {remote ? "только кнопка" : "с вопросом"}
            </button>
          )}
          <button id="theme" onClick={theme}>
            Тема · {tv ? "Эфир" : "Студия"}
          </button>
          <button id="sound" onClick={() => sound()}>
            Звук · {audible ? "вкл" : "выкл"}
          </button>
          {!me && (
            <small>
              {s.quiet
                ? "Ведущий отключил звук на табло"
                : "При включении звука прозвучит сигнал"}
            </small>
          )}
          {me && (
            <button disabled={!navigator.vibrate} onClick={vibrate}>
              Вибрация ·{" "}
              {!navigator.vibrate ? "недоступна" : vibe ? "вкл" : "выкл"}
            </button>
          )}
          <button onClick={size}>
            Текст · {large ? "крупный" : "обычный"}
          </button>
          <button onClick={motionOff}>
            Анимация · {reduce ? "минимум" : "обычная"}
          </button>
          <button
            disabled={!navigator.wakeLock}
            onClick={() => {
              stay();
              window.dispatchEvent(new Event("awake"));
            }}
          >
            Не гасить экран ·{" "}
            {!navigator.wakeLock ? "недоступно" : awake ? "вкл" : "выкл"}
          </button>
          <button
            onClick={async () => {
              dialog.current?.close();
              try {
                if (full) await document.exitFullscreen();
                else await document.documentElement.requestFullscreen();
              } catch {
                report("Полный экран недоступен");
              }
            }}
          >
            {full ? <Minimize /> : <Maximize />}
            {full ? "Свернуть" : "На весь экран"}
          </button>
          <a href="/">Выйти</a>
        </dialog>
        {me && tab !== 0 ? (
          <button className="backToGame" onClick={() => go(0)}>
            <ArrowLeft /> К игре
          </button>
        ) : null}
        <div className="gameViewport" data-stage={s.stage} hidden={tab !== 0}>
          {children}
        </div>
        {tab === 1 && <Standings s={s} end={s.stage === "end"} />}
        {tab === 2 && <SpectatorFeed s={s} items={reviews} />}
        {(!me || tab !== 0) && (
          <nav aria-label="Разделы наблюдателя">
            {[Radio, Trophy, History].map((Icon, i) => (
              <button key={i} aria-pressed={tab === i} onClick={() => go(i)}>
                <Icon />
                {["Игра", "Рейтинг", "История"][i]}
              </button>
            ))}
          </nav>
        )}
      </div>
    </MotionConfig>
  );
}
export function Pad({ s, now }: Props & { now: number }) {
  const me = s.players.find((v) => v.me)!,
    online = useGame((x) => x.online),
    [busy, set] = useState(false);
  const sending = useRef(false);
  const mine = s.turn !== null && s.players[s.turn].me;
  const lock = (me.lock || 0) - now,
    before = s.readyAt - now,
    sec = (ms: number) => Math.ceil(ms / 1000) + " с";
  const [mode, title] = !online
    ? ["off", "Нет связи"]
    : s.paused
      ? ["off", "Пауза"]
      : mine
        ? ["own", "Вы отвечаете!"]
        : s.turn !== null
          ? ["off", "Отвечает " + s.players[s.turn].name]
          : me.passed
            ? ["off", "Вы пасовали"]
            : me.miss
              ? ["off", "Вы уже отвечали"]
              : s.waiting
                ? ["off", "Кнопки откроет ведущий"]
                : now >= s.until
                  ? ["off", "Время вышло"]
                  : lock > 0
                    ? ["lock", "Фальстарт · " + sec(lock)]
                    : busy
                      ? ["sent", "Отправлено…"]
                      : before > 0
                        ? ["wait", "Ждите сигнала · " + sec(before)]
                        : ["ready", "Ответить!"];
  useEffect(() => {
    if (localStorage.haptic !== "0" && (mode === "own" || mode === "lock"))
      navigator.vibrate?.(mode === "own" ? 70 : [45, 65, 45]);
  }, [mode]);
  const Icon =
    mode === "ready"
      ? BellRing
      : mode === "own"
        ? Mic
        : mode === "lock"
          ? LockKeyhole
          : mode === "sent"
            ? Check
            : mode === "wait"
              ? Hourglass
              : null;
  const enabled = mode === "ready" || mode === "wait";
  async function press(action: "buzz" | "decline" = "buzz") {
    if (
      sending.current ||
      (action === "buzz" ? !enabled : !canPass(s, me, now))
    )
      return;
    sending.current = true;
    set(true);
    try {
      await act(action, s.players.indexOf(me));
    } finally {
      sending.current = false;
      set(false);
    }
  }
  const elapsed = mode === "lock" ? lock : before;
  const duration =
    mode === "lock"
      ? (s.rules?.lockSeconds ?? 2) * 1000 +
        (s.readingDuration ?? (s.rules?.delay ?? 0) * 1000)
      : (s.readingDuration ?? (s.rules?.delay ?? 0) * 1000);
  return (
    <div className={"pad " + mode}>
      <div id="signal" role="status">
        {mode === "ready"
          ? "Можно отвечать!"
          : mode === "own"
            ? "Отвечайте вслух"
            : mode === "wait"
              ? "Раннее нажатие — фальстарт"
              : mode === "lock"
                ? "Фальстарт · кнопка заблокирована"
                : mode === "sent"
                  ? "Ждём подтверждения"
                  : me.miss || me.passed
                    ? "Ход у соперников"
                    : s.turn !== null
                      ? "Дождитесь решения ведущего"
                      : "Кнопка недоступна"}
      </div>
      <div className="answerActions">
        <button
          className="buzz"
          data-a="buzz"
          disabled={!enabled}
          onPointerDown={(e) => {
            if (e.isPrimary && e.button === 0) void press();
          }}
          onClick={(e) => {
            if (!e.detail) void press();
          }}
        >
          {Icon && <Icon aria-hidden="true" />}
          <span>{title}</span>
          {(mode === "lock" || mode === "wait") && (
            <i
              aria-hidden="true"
              style={{
                width:
                  Math.min(100, (elapsed * 100) / Math.max(duration, 1)) + "%",
              }}
            />
          )}
        </button>
        {s.turn === null && !s.question?.kind && !me.miss && !me.passed && (
          <button
            className="decline"
            data-a="decline"
            disabled={!online || busy || !canPass(s, me, now)}
            onClick={() => void press("decline")}
          >
            Пас
          </button>
        )}
      </div>
    </div>
  );
}
export function Outcome({ s }: Props) {
  const v = s.players.find((v) => v.me);
  if (!v || v.verdict === undefined) return null;
  return (
    <div className={"outcome " + (v.verdict ? "" : "bad")} role="status">
      <strong>
        {v.verdict ? "Верно" : "Ошибка"} · {signed(v.delta || 0)}
      </strong>
      <div>
        {v.score} очков · {rank(s, v.score)} место
      </div>
    </div>
  );
}

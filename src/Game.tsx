import {
  QuestionText,
  SignalBar,
  readingCue,
  signalRemaining,
} from "./QuestionCue";
import { AskButton } from "./AskButton";
import { shortName } from "./shortName";
import { useEffect, useState } from "react";
import { Standings, Pad, Outcome } from "./Audience";
import { screen } from "./store";
import { motion } from "motion/react";

import type { Part, View } from "./model";
import { act, beep, code, useGame } from "./store";
import { FileInput } from "./Lobby";
import { Button } from "./ui/button";

type Props = { s: View };
export function Board({ s }: Props) {
  const rows: { theme: string; indices: number[] }[] = [];
  const turn = s.players[s.chooser],
    final = s.board?.[0]?.final,
    mine = turn?.me && !final;
  const media = useGame((x) => x.media);
  const [picked, pick] = useState<number | null>(null);
  const [layout, change] = useState<"auto" | "grid" | "tiles">("auto");
  const [narrow, set] = useState(
    () => window.innerWidth < 680 || window.innerHeight < 520,
  );
  useEffect(() => {
    const update = () =>
      set(window.innerWidth < 680 || window.innerHeight < 520);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  useEffect(() => {
    pick(null);
    change("auto");
  }, [s.roundIndex]);

  useEffect(() => {
    if (
      s.host &&
      s.pending != null &&
      (media.size || !s.needsMedia) &&
      !s.paused
    )
      void act("pick", s.pending);
  }, [s.host, s.paused, s.pending, media, s.needsMedia]);
  if (s.pending != null)
    return (
      <div className="panel">
        Загрузка вопроса · {s.board?.[s.pending].theme}
        {s.host && (
          <button data-a="pick" onClick={() => act("pick", s.pending)}>
            {media.size ? "Повторить загрузку" : "Открыть без медиа"}
          </button>
        )}
      </div>
    );
  s.board?.forEach((q, i) => {
    if (rows.at(-1)?.theme !== q.theme)
      rows.push({ theme: q.theme, indices: [] });
    rows.at(-1)!.indices.push(i);
  });
  const adaptable = !screen && !s.host && !final;
  const tiles =
    adaptable &&
    (layout === "tiles" ||
      (layout === "auto" &&
        narrow &&
        (rows.length > 4 || rows.some((r) => r.indices.length > 5))));
  return (
    <>
      {(!screen || final) && (
        <div className="boardHint">
          <b role="status" className={mine ? "choosing mine" : "choosing"}>
            {s.board?.every((q) => q.used)
              ? "Раунд завершён"
              : final
                ? "Тему финала выбирает ведущий"
                : mine
                  ? tiles && picked === null
                    ? "Ваш ход — выберите тему"
                    : "Ваш ход — выберите вопрос"
                  : "Вопрос выбирает " + (turn?.name || "ведущий")}
          </b>
          {adaptable && (
            <button
              className="layoutButton"
              onClick={() => {
                if (tiles && picked !== null) pick(null);
                else {
                  change(tiles ? "grid" : "tiles");
                  pick(null);
                }
              }}
            >
              {tiles ? (picked === null ? "Сетка" : "← Темы") : "Темы"}
            </button>
          )}
        </div>
      )}
      {tiles && picked === null ? (
        <div className="themeTiles">
          {rows.map((row, k) => {
            const left = row.indices.filter((i) => !s.board![i].used).length;
            return (
              <button key={k} disabled={!left} onClick={() => pick(k)}>
                <span>{row.theme}</span>
                <small>
                  {left} из {row.indices.length}
                </small>
              </button>
            );
          })}
        </div>
      ) : (
        <div className={"board" + (tiles ? " costTiles" : "")}>
          {rows.map((row, k) =>
            tiles && picked !== k ? null : (
              <div className="line" key={k}>
                <strong>{row.theme}</strong>
                {row.indices.map((i) => {
                  const q = s.board![i],
                    action = s.host ? "pick" : "choose";
                  return (
                    <AskButton
                      key={i}
                      aria-label={
                        q.theme + " · " + q.price + (q.used ? " · сыграно" : "")
                      }
                      disabled={q.used && !s.host}
                      className={q.used ? "spent" : ""}
                      title={q.used && s.host ? "Сыграть повторно" : undefined}
                      aria-disabled={!mine && !s.host}
                      tabIndex={mine || s.host ? 0 : -1}
                      data-a={!q.used && (mine || s.host) ? action : undefined}
                      question={
                        q.used && s.host
                          ? "Повторить вопрос? Предыдущие очки сохранятся."
                          : undefined
                      }
                      onAccept={() => {
                        if (q.used && s.host) void act("reopen", i);
                        else if (mine || s.host) void act(action, i);
                      }}
                    >
                      {q.used
                        ? s.host
                          ? q.price
                          : "·"
                        : q.final
                          ? "Финал"
                          : q.price}
                    </AskButton>
                  );
                })}
              </div>
            ),
          )}
        </div>
      )}
      {s.host && (
        <AskButton
          data-a="advance"
          question={
            s.board?.some((q) => !q.used)
              ? "Пропустить оставшиеся вопросы?"
              : undefined
          }
          onAccept={() => {
            void act("advance");
          }}
        >
          Завершить раунд →
        </AskButton>
      )}
    </>
  );
}
function Zoom({ src, marked }: { src: string; marked?: boolean }) {
  const [zoom, set] = useState(false);
  useEffect(() => {
    if (!zoom) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") set(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [zoom]);
  return (
    <img
      role="button"
      tabIndex={0}
      aria-pressed={zoom}
      className={zoom ? "enlarged" : "zoomable"}
      onClick={() => set(!zoom)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          set(!zoom);
        }
      }}
      src={src}
      alt={marked ? "Правильное место на изображении" : "Иллюстрация к вопросу"}
    />
  );
}
export function Choices({ items, base = 0 }: { items: Part[]; base?: number }) {
  const options = items.flatMap((part, i) =>
    part.choice ? [{ part, index: base + i }] : [],
  );
  if (!options.length) return null;
  return (
    <div className="choiceGrid" role="list" aria-label="Варианты ответа">
      {options.map(({ part, index }) => (
        <div role="listitem" key={index} data-slot={index}>
          <b>{part.choice}</b>
          <Parts items={[{ ...part, choice: undefined }]} />
        </div>
      ))}
    </div>
  );
}
export function Parts({
  items,
  cue,
  point,
}: {
  items: Part[];
  cue?: ReturnType<typeof readingCue>;
  point?: import("./model").PointAnswer;
}) {
  return (
    <>
      {items.map((v, i) => {
        if (v.choice) return null;
        if (!v.ref)
          return (
            <div key={i}>
              <QuestionText part={v} cue={cue} />
            </div>
          );
        if (!v.url) return <small key={i}>Медиафайл недоступен</small>;
        const src = "/media?c=" + code + "&id=" + encodeURIComponent(v.url);
        if (
          v.type === "image" &&
          point &&
          i === items.findIndex((p) => p.type === "image")
        )
          return (
            <span key={i} className="pointFrame">
              <Zoom src={src} marked />
              <span
                className="pointPin"
                aria-label="Правильная точка"
                style={{ left: point.x * 100 + "%", top: point.y * 100 + "%" }}
              />
            </span>
          );
        if (v.type === "image") return <Zoom key={i} src={src} />;
        if (v.type === "video")
          return <video playsInline key={i} controls={!screen} src={src} />;
        return <audio key={i} controls={!screen} src={src} />;
      })}
      {items.some((v) => v.choice) && <Choices items={items} />}
    </>
  );
}
export function Special({ s }: Props) {
  const secret = s.question?.secret;
  const exclude = s.question?.mustPassSecret;
  const fixed = !!secret?.max && secret.min === secret.max;
  return (
    <>
      <h3>
        {s.question?.kind === "Секрет"
          ? s.players.length === 1
            ? "Вопрос единственному игроку"
            : exclude
              ? "Передайте вопрос другому игроку"
              : "Можно оставить себе или передать"
          : "Назовите ставки вслух"}
      </h3>
      {s.host && (
        <form
          className="group"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            void act("assign", {
              i: Number(d.get("target")),
              value: Number(d.get("cost")),
            });
          }}
        >
          {secret && (
            <small>
              {secret.publicPrice ? "Цена открыта" : "Цена скрыта до передачи"}
              {secret.max
                ? " · " +
                  (fixed
                    ? secret.max
                    : secret.min +
                      "–" +
                      secret.max +
                      (secret.step ? " · шаг " + secret.step : ""))
                : ""}
            </small>
          )}
          <select
            defaultValue={exclude && s.chooser === 0 ? 1 : 0}
            id="target"
            name="target"
            aria-label="Отвечающий"
          >
            {s.players.map((v, i) => (
              <option disabled={exclude && i === s.chooser} key={i} value={i}>
                {v.name}
              </option>
            ))}
          </select>
          <input
            id="cost"
            name="cost"
            type="number"
            aria-label="Стоимость"
            defaultValue={s.cost}
            readOnly={fixed}
            min={secret?.min || 1}
            max={secret?.max || undefined}
            required
          />
          <button className="hot" data-a="assign">
            Назначить
          </button>
        </form>
      )}
    </>
  );
}
type FinalProps = Props & { now: number };
export function parsePin(value?: string) {
  const match = /^(\d+(?:\.\d+)?)%,\s*(\d+(?:\.\d+)?)%$/.exec(value || "");
  if (!match || +match[1] > 100 || +match[2] > 100) return;
  return { x: +match[1] / 100, y: +match[2] / 100 };
}
function describeReply(s: View, reply?: string) {
  const point = s.question?.point,
    pin = parsePin(reply);
  if (!point || !pin) return reply?.trim();
  const hit =
    Math.hypot((pin.x - point.x) * point.ratio, pin.y - point.y) <=
    (s.question?.deviation ?? 0.05);
  return reply + (hit ? " · Попадание" : " · Мимо");
}
function FinalEntry({ s, now, i }: FinalProps & { i: number }) {
  const player = s.players[i];
  const bet = s.stage === "bets";
  const accepted = bet ? player.bet : player.reply;
  const [draft, setDraft] = useState<string>();
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  const online = useGame((store) => store.online);
  const text = draft ?? String(accepted ?? "");
  const map =
    !bet && !s.host && s.question?.answerMode === "point"
      ? s.question.front.find((v) => v.type === "image")?.url
      : undefined;
  const pin = parsePin(text);
  const choices =
    !bet && !s.host && s.question?.answerMode === "all"
      ? [
          ...new Set(
            s.question.front.flatMap((v) => (v.choice ? [v.choice] : [])),
          ),
        ]
      : [];
  const pending = state === "pending";
  const unchanged = accepted != null && text === String(accepted);
  const value = bet ? Number(text) : text.trim();
  const valid =
    typeof value === "number"
      ? Number.isInteger(value) && value >= 1 && value <= player.score
      : map
        ? !!pin
        : !!value;
  const locked = pending || !online || !!s.paused || (!bet && now >= s.until);
  const disabled = locked || unchanged || !valid;
  const invalid = !!text && !valid;
  const message = !online
    ? "Нет связи"
    : pending
      ? "Отправляем…"
      : state === "failed"
        ? "Не отправлено. Повторите попытку"
        : invalid
          ? bet
            ? "Введите целое число от 1 до " + player.score
            : "Введите ответ"
          : accepted != null
            ? bet
              ? "Ставка принята · " + accepted
              : "Ответ принят"
            : "";
  const change = (next: string) => {
    setDraft(next);
    setState("idle");
  };
  async function submit() {
    if (disabled) return;
    setState("pending");
    const ok = await act(bet ? "wager" : "write", { i, value });
    setState(ok ? "idle" : "failed");
  }
  return (
    <form
      className={"finalEntry " + (bet ? "betEntry" : "replyEntry")}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label htmlFor={"entry" + i}>
        {s.host ? player.name : bet ? "Ваша ставка" : "Ваш ответ"}
        {bet && <span>из {player.score}</span>}
      </label>
      {!!choices.length && (
        <div className="stakes" role="group" aria-label="Выбрать вариант">
          {choices.map((choice) => (
            <button
              type="button"
              key={choice}
              disabled={locked}
              aria-pressed={text === choice}
              onClick={() => change(choice)}
            >
              {choice}
            </button>
          ))}
        </div>
      )}
      {map && (
        <div className="pinPicker">
          <span>Отметьте место на картинке или используйте стрелки</span>
          <button
            type="button"
            className="pinTarget"
            aria-label="Выбрать точку"
            disabled={locked}
            onClick={(e) => {
              const rect = e.currentTarget
                .querySelector("img")!
                .getBoundingClientRect();
              if (!rect.width || !rect.height) return;
              if (!e.detail) {
                if (!pin) change("50%, 50%");
                return;
              }
              change(
                (((e.clientX - rect.left) * 100) / rect.width).toFixed(2) +
                  "%, " +
                  (((e.clientY - rect.top) * 100) / rect.height).toFixed(2) +
                  "%",
              );
            }}
            onKeyDown={(e) => {
              if (
                !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
                  e.key,
                )
              )
                return;
              e.preventDefault();
              e.stopPropagation();
              const move = (v: number) =>
                Math.min(100, Math.max(0, v)).toFixed(2) + "%";
              change(
                move(
                  (pin?.x ?? 0.5) * 100 +
                    Number(e.key === "ArrowRight") -
                    Number(e.key === "ArrowLeft"),
                ) +
                  ", " +
                  move(
                    (pin?.y ?? 0.5) * 100 +
                      Number(e.key === "ArrowDown") -
                      Number(e.key === "ArrowUp"),
                  ),
              );
            }}
          >
            <span className="pinImage">
              <img
                draggable={false}
                src={"/media?c=" + code + "&id=" + encodeURIComponent(map)}
                alt="Картинка для ответа"
              />
              {pin && (
                <span
                  className="pointPin"
                  style={{ left: pin.x * 100 + "%", top: pin.y * 100 + "%" }}
                />
              )}
            </span>
          </button>
        </div>
      )}
      <input
        id={"entry" + i}
        aria-label={(bet ? "Ставка · " : "Ответ · ") + player.name}
        aria-describedby={"receipt" + i}
        aria-invalid={invalid}
        name="entry"
        type={bet ? "number" : "text"}
        inputMode={bet ? "numeric" : "text"}
        autoComplete="off"
        placeholder={bet ? "1 – " + player.score : "Ваш ответ"}
        min={bet ? 1 : undefined}
        max={bet ? player.score : undefined}
        maxLength={bet ? undefined : 300}
        required
        value={text}
        readOnly={pending || !!map}
        onChange={(event) => change(event.currentTarget.value)}
      />
      {bet && (
        <div className="stakes" role="group" aria-label="Доля счёта">
          {[25, 50, 75, 100].map((share) => {
            const amount = Math.max(
              1,
              Math.floor((player.score * share) / 100),
            );
            return (
              <button
                key={share}
                type="button"
                disabled={locked}
                title={"Ставка " + amount}
                onClick={() => change(String(amount))}
              >
                {share === 100 ? "Все" : share + "%"}
              </button>
            );
          })}
        </div>
      )}
      <button
        className={s.host ? "sendEntry" : "sendEntry hot"}
        data-a={bet ? "wager" : "write"}
        disabled={disabled}
      >
        {pending
          ? "Отправляем…"
          : unchanged
            ? "Принято"
            : accepted != null
              ? "Изменить"
              : bet
                ? "Поставить"
                : "Ответить"}
      </button>
      <small
        role="status"
        id={"receipt" + i}
        className={invalid || state === "failed" || !online ? "entryError" : ""}
      >
        {message}
      </small>
    </form>
  );
}

function Decision({ i, oral }: { i: number; oral: boolean }) {
  const [busy, setBusy] = useState(false);
  async function mark(ok: boolean) {
    if (busy) return;
    setBusy(true);
    await act("mark", { i, ok });
    setBusy(false);
  }
  return (
    <>
      <button
        disabled={busy}
        className={oral ? "" : "hot"}
        data-a="right"
        onClick={() => void mark(true)}
      >
        {oral ? "Зачесть устный ответ" : "Верно"}
      </button>
      <button
        disabled={busy}
        className="bad"
        data-a="wrong"
        onClick={() => void mark(false)}
      >
        {oral ? "Не зачесть" : "Ошибка"}
      </button>
    </>
  );
}

export function Final({ s, now }: FinalProps) {
  if (s.stage === "answer") {
    return (
      <>
        {s.players.map((v, i) =>
          !v.ready ? null : !s.host &&
            !v.result &&
            (s.question?.collective || !s.rules?.revealTogether) ? (
            <div className="sealedBet" key={i}>
              {v.name} · Ожидает оценки
              {s.question?.collective && v.me && v.reply && (
                <strong className="ownReply">Ваш ответ · {v.reply}</strong>
              )}
            </div>
          ) : (
            <div className="row finalVerdict" key={i + "-" + v.result}>
              <strong>{v.name}</strong>
              <span>
                {describeReply(s, v.reply) ||
                  (v.result === 1 ? "Устный ответ" : "Нет письменного ответа")}
              </span>
              <b>
                {s.question?.collective ? (
                  v.result ? (
                    ((v.delta ?? 0) > 0 ? "+" : "") + v.delta
                  ) : (
                    ""
                  )
                ) : (
                  <>
                    {v.result ? (v.result > 0 ? "+" : "−") : "Ставка "}
                    {v.bet}
                  </>
                )}
              </b>
              {v.result
                ? v.result > 0
                  ? " ✓"
                  : " ×"
                : s.host && <Decision i={i} oral={!v.reply?.trim()} />}
            </div>
          ),
        )}
      </>
    );
  }
  if (s.final && !s.host && s.players.some((v) => v.me && v.score <= 0))
    return (
      <p className="outOfFinal">
        Для участия в финале нужен положительный счёт
      </p>
    );
  return (
    <>
      {s.players.map((v, i) =>
        (s.question?.collective || v.score > 0) && (s.host || v.me) ? (
          <FinalEntry
            key={s.questionId + "-" + s.stage + "-" + i}
            s={s}
            now={now}
            i={i}
          />
        ) : null,
      )}
      {s.host && s.stage === "bets" && (
        <button className="hot" data-a="begin" onClick={() => act("begin")}>
          Открыть вопрос
        </button>
      )}
    </>
  );
}
function Buzzers({ s, now }: Props & { now: number }) {
  const me = s.players.find((v) => v.me),
    before = s.readyAt - now,
    locked = (me?.lock || 0) - now;
  const signal = s.waiting
    ? "Кнопки откроет ведущий"
    : locked > 0
      ? "Фальстарт · блокировка ещё " + Math.ceil(locked / 1000) + " с"
      : before > 0
        ? (me || s.host || screen
            ? "Не нажимайте · до сигнала "
            : "До сигнала ") +
          Math.ceil(before / 1000) +
          " с"
        : me?.miss
          ? ""
          : now < s.until
            ? me || s.host || screen
              ? "Можно отвечать!"
              : "Кнопки открыты"
            : "";
  return (
    <>
      <div
        id="signal"
        role="status"
        className={before > 0 || locked > 0 ? "bad" : ""}
      >
        {signal}
        <SignalBar remaining={signalRemaining(s, now)} />
      </div>
      {me?.miss && <p>Вы уже отвечали. Теперь очередь остальных.</p>}
      <div className="group">
        {s.players.map((v, i) =>
          v.miss || v.passed || (!s.host && !v.me) ? null : (
            <button
              data-a="buzz"
              data-i={i}
              key={i}
              disabled={s.waiting || (v.lock || 0) > now || now >= s.until}
              className={
                (s.host ? "" : "buzz hot ") + (before > 0 ? "early" : "")
              }
              onClick={() => act("buzz", i)}
            >
              {s.host ? (i < 9 ? i + 1 + " · " : "") + v.name : "Ответить!"}
            </button>
          ),
        )}
      </div>
    </>
  );
}
function Question({ s, now }: Props & { now: number }) {
  const end = s.turn != null ? s.deadline : s.until,
    left = (end || 0) - now,
    percent = Math.min(100, Math.max(0, (100 * left) / (s.duration || 1)));
  const q = s.question!,
    play = s.stage === "play",
    open = s.stage === "answer";
  return (
    <>
      <motion.div
        className="panel stage"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <div className="eyebrow">
          {q.theme}&#x3000;
          {s.final ? "Финал" : q.kind + (s.cost ? " · " + s.cost : "")}
        </div>
        {!screen && !s.host && s.pickedBy && (
          <small className="picked">Выбор · {s.pickedBy}</small>
        )}
        {play && !!end && !s.waiting && now >= s.readyAt && (
          <div className="countdown">
            <span
              style={{
                width: percent + "%",
                background:
                  left <= 3000
                    ? "#ff846e"
                    : percent < 45
                      ? "#ffd265"
                      : "#74f4c2",
              }}
            />
          </div>
        )}
        <time>
          {play && s.turn !== null && s.deadline
            ? Math.max(0, Math.ceil((s.deadline - now) / 1000)) + " с"
            : s.until > 0 && now >= s.readyAt
              ? now >= s.until
                ? "Время вышло"
                : Math.ceil((s.until - now) / 1000) + " с"
              : null}
        </time>
        {open && !q.point && s.rules?.hideQuestion !== false ? (
          <details className="questionReview">
            <summary>Показать вопрос</summary>
            <div id="front">
              <Parts items={q.front} />
            </div>
          </details>
        ) : (
          <div id="front">
            <Parts
              items={
                play &&
                q.answerMode === "point" &&
                s.players.some((v) => v.me && (!s.final || v.ready))
                  ? q.front.filter(
                      (v) =>
                        v !== q.front.find((p) => p.type === "image" && p.url),
                    )
                  : q.front
              }
              cue={readingCue(s, signalRemaining(s, now))}
              point={open ? q.point : undefined}
            />
          </div>
        )}
        {s.stage === "special" && <Special s={s} />}
        {s.stage === "bets" && <h3>Сделайте тайные ставки</h3>}
        {play &&
          s.turn != null &&
          (s.final || !s.players.some((v) => v.me)) && (
            <b>Отвечает {s.players[s.turn].name}</b>
          )}
        {open && (
          <>
            <p>
              {q.point
                ? "Правильное место отмечено на картинке"
                : "Правильный ответ"}
            </p>
            <Parts items={q.back} />
          </>
        )}
      </motion.div>
      {(s.final || q.collective) && <Final s={s} now={now} />}
      {play &&
        !s.final &&
        !q.collective &&
        (s.host || screen ? (
          s.turn === null && <Buzzers s={s} now={now} />
        ) : s.players.some((v) => v.me) ? (
          <Pad s={s} now={now} />
        ) : (
          s.turn === null && <Buzzers s={s} now={now} />
        ))}
      {open && <Outcome s={s} />}

      {open &&
        !q.collective &&
        (s.host || (!s.final && s.players[s.chooser]?.me)) && (
          <button className="hot" data-a="next" onClick={() => act("next")}>
            {s.final ? "Итоги" : "К табло"}
          </button>
        )}
    </>
  );
}
function Scores({ s, now }: Props & { now: number }) {
  return (
    <div className="scores" data-many={s.players.length > 6 || undefined}>
      {s.players.map((v, i) => (
        <div
          data-essential={v.me || i === (s.turn ?? s.chooser) || undefined}
          className={
            s.turn === i ||
            (s.stage === "board" && !s.board?.[0]?.final && s.chooser === i)
              ? "active"
              : v.miss || v.passed
                ? "muted"
                : ""
          }
          key={i}
        >
          <span title={v.name}>
            №{v.seat} · {s.players.length > 6 ? shortName(v.name) : v.name}
          </span>
          {v.me ? " · вы" : ""}
          <b>
            {v.score}{" "}
            {v.delta !== undefined && (
              <small className="delta">
                ({v.delta > 0 ? "+" : ""}
                {v.delta})
              </small>
            )}
          </b>
          <small data-status={i}>
            {s.stage === "play" &&
              (v.passed
                ? "Пас"
                : v.miss
                  ? "Ошибка"
                  : (v.lock || 0) > now
                    ? "Фальстарт · " + Math.ceil((v.lock! - now) / 1000) + " с"
                    : "")}
          </small>
          {s.stage === "board" &&
            s.host &&
            !s.board?.[0]?.final &&
            s.pending == null &&
            i !== s.chooser && (
              <button data-a="pass" onClick={() => act("pass", i)}>
                Передать ход
              </button>
            )}
          {s.final
            ? v.written
              ? "Ответ принят"
              : v.ready
                ? "Ставка принята"
                : ""
            : s.host && (
                <AskButton
                  data-a="score"
                  question={"Новый счёт"}
                  initial={String(v.score)}
                  onAccept={(n) => {
                    void act("score", { i, value: Number(n) });
                  }}
                >
                  ±
                </AskButton>
              )}
        </div>
      ))}
    </div>
  );
}
export function Game({ s }: Props) {
  const offset = useGame((x) => x.offset),
    media = useGame((x) => x.media);
  const [, tick] = useState(0),
    now = s.paused || Date.now() + offset;
  useEffect(() => {
    if (s.paused || s.stage !== "play" || (!s.until && !s.deadline)) return;
    const interval = setInterval(() => tick((v) => v + 1), 90);
    const cue = (at: number, hz: number) =>
      at > Date.now() + offset
        ? setTimeout(() => beep(hz), at - Date.now() - offset)
        : undefined;
    const ready = cue(s.readyAt, 960),
      end = cue(s.until, 240);
    return () => {
      clearInterval(interval);
      clearTimeout(ready);
      clearTimeout(end);
    };
  }, [s.stage, s.paused, s.readyAt, s.until, s.deadline, offset]);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        e.repeat ||
        document.querySelector("dialog[open],.audience [hidden] .pad") ||
        s.paused ||
        /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName) ||
        s.stage !== "play"
      )
        return;
      if (s.host && /^[1-9]$/.test(e.key))
        document
          .querySelector<HTMLButtonElement>(
            '[data-a=buzz][data-i="' + (+e.key - 1) + '"]',
          )
          ?.click();
      if (
        !s.host &&
        e.code === "Space" &&
        !(e.target as HTMLElement).closest("button:not(.buzz)")
      ) {
        e.preventDefault();
        document.querySelector<HTMLButtonElement>(".buzz")?.click();
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [s.stage, s.host, s.paused]);
  if (s.stage === "end" && !s.host) return <Standings s={s} end />;
  if (s.stage === "end")
    return (
      <>
        <h2>Итоги игры</h2>
        {[...s.players]
          .sort((a, b) => b.score - a.score)
          .map((v) => (
            <div key={v.name} className="panel row">
              <h2>{v.name}</h2>
              <b>{v.score}</b>
            </div>
          ))}
        {s.host && (
          <Button className="hot" data-a="reset" onClick={() => act("reset")}>
            Новая игра
          </Button>
        )}
      </>
    );
  return (
    <>
      <h2 className="roundTitle">{s.round}</h2>
      {!!s.paused && <div className="pauseBanner">Игра приостановлена</div>}
      {s.host && s.needsMedia && !media.size && (
        <label>
          Подключите пакет заново для медиа <FileInput />
        </label>
      )}
      {s.stage === "board" ? <Board s={s} /> : <Question s={s} now={now} />}
      <Scores s={s} now={now} />
    </>
  );
}

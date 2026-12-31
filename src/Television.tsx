import { SignalBar, readingCue, signalRemaining } from "./QuestionCue";
import { shortName } from "./shortName";
import { useEffect, useState, useRef, useLayoutEffect } from "react";
import { SlidersHorizontal, X, Trophy, Medal, Gift, Gavel } from "lucide-react";
import { Board, Final, Parts, Special, Choices } from "./Game";
import { Standings } from "./Audience";
import { useGame } from "./store";
import type { View, Part } from "./model";
import "./television.css";
export function clock(n: number) {
  return Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
}
function Content({
  items,
  base,
  s,
  cue,
}: {
  items: Part[];
  base: number;
  s: View;
  cue?: ReturnType<typeof readingCue>;
}) {
  const m = s.playback;
  return (
    <>
      <div
        className="broadcastParts"
        data-density={
          items.some((v) => v.url)
            ? "media"
            : items.reduce((n, v) => n + (v.s?.length || 0), 0) > 140
              ? "long"
              : "short"
        }
      >
        {items.map((v, i) => {
          if (v.choice) return null;
          const selected = base + i === m?.index;
          return (
            <div
              key={i}
              data-slot={base + i}
              className={
                v.type === "image"
                  ? "stillImage"
                  : v.url
                    ? selected
                      ? "liveFile"
                      : "standby"
                    : "copy"
              }
            >
              <Parts
                items={[v]}
                cue={cue}
                point={
                  base === 0 &&
                  s.stage === "answer" &&
                  i === items.findIndex((v) => v.type === "image")
                    ? s.question?.point
                    : undefined
                }
              />
            </div>
          );
        })}
      </div>
      <Choices items={items} base={base} />
    </>
  );
}
function resize(node: HTMLElement) {
  node.style.zoom = "1";
  for (let i = 0; i < 4; i++) {
    const ratio = Math.min(
      node.clientHeight / Math.max(1, node.scrollHeight),
      node.clientWidth / Math.max(1, node.scrollWidth),
    );
    if (ratio >= 1) break;
    const next = Math.max(0.36, Number(node.style.zoom) * ratio * 0.985);
    if (next === Number(node.style.zoom)) break;
    node.style.zoom = String(next);
  }
}
function ScreenOptions({
  margin,
  setMargin,
  focus,
  setFocus,
  style,
  setStyle,
}: {
  style: string;
  setStyle: (style: string) => void;
  margin: number;
  setMargin: (x: number) => void;
  focus: boolean;
  setFocus: (x: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="screenCog"
        aria-label="Настроить табло"
        title="Настроить табло"
        onClick={() => ref.current?.showModal()}
      >
        <SlidersHorizontal />
      </button>
      <dialog className="options screenOptions" ref={ref}>
        <div className="row">
          <h3>Отображение табло</h3>
          <button aria-label="Закрыть" onClick={() => ref.current?.close()}>
            <X />
          </button>
        </div>
        <label>
          Отступы от краёв · {margin}%
          <input
            type="range"
            min="0"
            max="9"
            step="1"
            value={margin}
            onChange={(e) => {
              setMargin(+e.target.value);
              localStorage.screenMargin = e.target.value;
            }}
          />
        </label>
        <button
          aria-pressed={focus}
          onClick={() => {
            localStorage.screenFocus = focus ? "0" : "1";
            setFocus(!focus);
          }}
        >
          Скрывать счёт во время вопроса · {focus ? "да" : "нет"}
        </button>
        <label>
          Заставки и события
          <select
            value={style}
            onChange={(e) => {
              localStorage.showStyle = e.target.value;
              setStyle(e.target.value);
            }}
          >
            <option value="show">Все события</option>
            <option value="short">Короткие заставки</option>
            <option value="off">Без заставок</option>
          </select>
        </label>
        <small>Только для этого экрана</small>
      </dialog>
    </>
  );
}
export function Television({ s }: { s: View }) {
  const [style, setStyle] = useState(localStorage.showStyle || "show");
  const effects =
    style !== "off" &&
    s.rules?.effects !== false &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const duration = style === "short" ? 1100 : 3200;
  const [margin, setMargin] = useState(
      Math.max(0, Math.min(9, Number(localStorage.screenMargin ?? 2) || 0)),
    ),
    [focus, setFocus] = useState(localStorage.screenFocus === "1");
  const { offset, presence } = useGame(),
    [, tick] = useState(0),
    [intro, setIntro] = useState(false),
    last = useRef(s.roundIndex);
  const cells = useRef(new Map<string, string>());
  const [origin, setOrigin] = useState("center");
  const [fileStatus, setFileStatus] = useState("Загрузка");
  useEffect(() => {
    const skip = () => setIntro(false);
    window.addEventListener("skipIntro", skip);
    return () => window.removeEventListener("skipIntro", skip);
  }, []);
  useLayoutEffect(() => {
    if (s.stage === "board") {
      const board = document.querySelector(".broadcast .board");
      if (!board) return;
      const box = board.getBoundingClientRect();
      cells.current.clear();
      board.querySelectorAll("button[aria-label]").forEach((b) => {
        const r = b.getBoundingClientRect();
        cells.current.set(
          b.getAttribute("aria-label")!,
          ((r.left + r.width / 2 - box.left) / box.width) * 100 +
            "% " +
            ((r.top + r.height / 2 - box.top) / box.height) * 100 +
            "%",
        );
      });
    } else if (s.question?.theme != null)
      setOrigin(
        cells.current.get(s.question.theme + " · " + s.cost) ?? "center",
      );
  }, [s.stage, s.roundIndex, s.pending, s.question?.theme, s.cost]);
  useLayoutEffect(() => {
    const files = document.querySelectorAll<HTMLMediaElement>(
      ".broadcast :is(.liveFile,.standby) :is(audio,video)",
    );
    for (const file of files)
      file.preload = file.closest(".liveFile") ? "auto" : "metadata";
    const active = document.querySelector<HTMLMediaElement>(
      ".broadcast .liveFile :is(audio,video)",
    );
    if (!active) return;
    setFileStatus("Загрузка");
    const update = (event: Event) =>
      setFileStatus((event as CustomEvent<string>).detail);
    active.addEventListener("projectionstatus", update);
    return () => active.removeEventListener("projectionstatus", update);
  }, [s.questionId, s.playback?.index, s.playback?.both, s.stage]);
  const now = s.paused || Date.now() + offset,
    q = s.question,
    m = s.playback,
    answer = s.stage === "answer",
    play = s.stage === "play",
    active = q && m ? [...q.front, ...q.back][m.index] : null;
  const showFront =
    !answer ||
    q?.point ||
    m?.both ||
    !!(m && m.index >= 0 && q && m.index < q.front.length);
  const showBack = answer && (!showFront || m?.both || q?.point);
  const end = s.turn !== null ? s.deadline : s.until,
    left = end ? Math.max(0, end - now) : 0,
    sec = Math.ceil(left / 1000);
  const pos = m
    ? Math.min(
        m.length || Infinity,
        m.position + (m.playing ? Math.max(0, now - m.at) / 1000 : 0),
      )
    : 0;
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 120);
    return () => clearInterval(t);
  }, []);
  const freshBoard = !s.board?.some((v) => v.used);
  useEffect(() => {
    if (!effects || s.stage !== "board") {
      setIntro(false);
      return;
    }
    if (last.current !== s.roundIndex || freshBoard) {
      last.current = s.roundIndex;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      setIntro(true);
      const t = setTimeout(() => setIntro(false), duration);
      return () => clearTimeout(t);
    }
  }, [s.stage, s.roundIndex, freshBoard, effects, duration]);
  const resultCount = s.final ? s.players.filter((p) => p.result).length : 0,
    readyForTimer = !!end && now >= s.readyAt;
  const scores =
    !(focus && play) &&
    (active?.type !== "video" || s.rules?.videoScores !== false);
  useEffect(() => {
    const body = document.querySelector<HTMLElement>(".broadcastBody");
    if (!body) return;
    const fit = () => resize(body);
    const t = setTimeout(fit, 180);
    const observer = new ResizeObserver(fit);
    observer.observe(body.parentElement!);
    const bar = body.parentElement?.querySelector(".airScores");
    if (bar) observer.observe(bar);
    window.addEventListener("resize", fit);
    body.addEventListener("load", fit, true);
    return () => {
      observer.disconnect();
      clearTimeout(t);
      window.removeEventListener("resize", fit);
      body.removeEventListener("load", fit, true);
    };
  }, [
    s.stage,
    s.questionId,
    m?.index,
    m?.both,
    s.players.length,
    resultCount,
    s.rules?.revealTogether,
    s.turn,
    s.roundIndex,
    margin,
    scores,
    readyForTimer,
  ]);
  const signal =
    s.turn !== null
      ? "Отвечает №" + s.players[s.turn].seat + " · " + s.players[s.turn].name
      : s.waiting
        ? "Ждём сигнала ведущего"
        : now < s.readyAt
          ? "До сигнала · " + Math.ceil((s.readyAt - now) / 1000)
          : q?.collective
            ? (q.collective === "point" ? "Укажите точку" : "Ответьте все") +
              " · " +
              s.players.filter((v) => v.written).length +
              "/" +
              s.players.length
            : s.final
              ? "Запишите ответ"
              : left
                ? "Можно отвечать!"
                : "Время вышло";
  const winner = s.players.find((v) => v.verdict);
  const high = Math.max(...s.players.map((v) => v.score));
  const chooser = s.players[s.chooser];
  const leaders = s.players.filter((v) => v.score === high);
  const leader = leaders.length === 1 ? leaders[0]?.name : undefined;
  const lastLeader = useRef(leader);
  const [change, announce] = useState("");
  const allUsed = !!s.board?.length && s.board.every((item) => item.used);
  useEffect(() => {
    const changed = leader !== lastLeader.current;
    lastLeader.current = leader;
    if (
      !effects ||
      style !== "show" ||
      !changed ||
      !leader ||
      s.stage !== "answer"
    ) {
      announce("");
      return;
    }
    announce("Впереди · " + leader);
    const timer = setTimeout(() => announce(""), 2200);
    return () => clearTimeout(timer);
  }, [leader, effects, style, s.stage]);
  const event = s.feed?.[0];
  const [selection, select] = useState(""),
    previous = useRef(s.stage);
  useEffect(() => {
    const from = previous.current;
    previous.current = s.stage;
    if (
      !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      from === "board" &&
      q?.theme != null &&
      effects
    ) {
      select(
        (q.kind ? q.kind + " · " : "") +
          q.theme +
          " · " +
          (s.final ? "Финал" : s.cost || "Секрет"),
      );
      const t = setTimeout(() => select(""), 650);
      return () => clearTimeout(t);
    }
    select("");
  }, [s.stage, q?.theme, q?.kind, effects, s.final, s.cost]);

  return (
    <section
      style={
        {
          "--overscan": margin + "%",
          "--padHeight": margin + "dvh",
          "--padWidth": margin + "vw",
        } as React.CSSProperties
      }
      className={
        "broadcast " +
        (!effects ? "still " : "") +
        (s.final ? "lastRound " : "") +
        (s.stage === "board" ? "gridRound" : "")
      }
    >
      <ScreenOptions
        margin={margin}
        setMargin={setMargin}
        focus={focus}
        setFocus={setFocus}
        style={style}
        setStyle={setStyle}
      />
      <div className="airTop">
        <strong aria-live="polite">{change || s.round}</strong>
        {q && (
          <b>
            {q.theme} {s.final || !s.cost ? "" : " · " + s.cost}
          </b>
        )}
        <span
          role="status"
          className={
            s.stage === "board" &&
            !allUsed &&
            !s.board?.[0]?.final &&
            s.pending == null
              ? "choosing"
              : undefined
          }
        >
          {answer
            ? showBack
              ? "Правильный ответ"
              : "Повтор вопроса"
            : s.stage === "board"
              ? allUsed
                ? "Раунд завершён"
                : s.board?.[0]?.final
                  ? "Выбор темы финала"
                  : s.pending != null
                    ? "Загрузка вопроса"
                    : chooser
                      ? "Вопрос выбирает №" +
                        chooser.seat +
                        " · " +
                        chooser.name
                      : "Выбор вопроса"
              : s.stage === "end"
                ? "Итоги"
                : s.stage === "bets"
                  ? "Ставки · " +
                    s.players.filter((v) => v.ready).length +
                    " из " +
                    s.players.filter((v) => v.score > 0).length
                  : q?.kind || "Вопрос"}
        </span>
      </div>
      <div className="broadcastBody">
        {s.stage === "end" ? (
          <Standings s={s} end />
        ) : s.stage === "board" ? (
          <Board s={s} />
        ) : (
          q && (
            <>
              {play && !!end && !s.waiting && now >= s.readyAt && (
                <div className={"airTime " + (sec <= 5 ? "urgent" : "")}>
                  <div>
                    <i
                      style={{
                        width:
                          Math.min(100, (left * 100) / (s.duration || 1)) + "%",
                      }}
                    />
                  </div>
                  {sec} с
                </div>
              )}
              <div
                className={
                  "stage airStage " +
                  (answer ? "solution " : "") +
                  (m?.both ? "compare" : "")
                }
                style={{ transformOrigin: origin }}
                key={s.stage + "-" + s.roundIndex}
              >
                {showBack && (
                  <strong className="answerHeading">
                    {winner && !s.final && !q.collective
                      ? winner.name +
                        " · " +
                        ((winner.delta || 0) > 0 ? "+" : "") +
                        winner.delta
                      : "Правильный ответ"}
                  </strong>
                )}
                {showFront && (
                  <div id="front">
                    <Content
                      items={q.front}
                      base={0}
                      s={s}
                      cue={
                        effects
                          ? readingCue(s, signalRemaining(s, now))
                          : undefined
                      }
                    />
                  </div>
                )}
                {showBack && (
                  <Content items={q.back} base={q.front.length} s={s} />
                )}
                {answer && q.point && (
                  <small>Правильное место отмечено на картинке</small>
                )}
                {s.stage === "special" && (
                  <div className="specialCard">
                    {q.kind === "Секрет" ? <Gift /> : <Gavel />}
                    <b>{q.kind === "Секрет" ? "Кот в мешке" : "Аукцион"}</b>
                    <Special s={s} />
                  </div>
                )}
                {s.stage === "bets" && (
                  <div className="specialCard">
                    <Trophy />
                    <b>Финал</b>
                    <h3>Сделайте тайные ставки</h3>
                  </div>
                )}
                {active?.url && active.type !== "image" && (
                  <div
                    className="airTrack"
                    data-kind={active.type}
                    data-state={fileStatus}
                  >
                    {active.type !== "video" && (
                      <canvas
                        className="wave"
                        width="840"
                        height="112"
                        aria-hidden="true"
                      />
                    )}
                    <div className="trackLine">
                      <strong role="status">
                        {fileStatus === "Пауза" &&
                        !s.paused &&
                        pos === 0 &&
                        s.turn == null
                          ? "Ожидаем запуска"
                          : fileStatus === "Загрузка"
                            ? "Загрузка…"
                            : fileStatus}
                      </strong>
                      <span>
                        {clock(pos)} / {m?.length ? clock(m.length) : "–:––"}
                      </span>
                    </div>
                    <progress
                      aria-label="Воспроизведение"
                      value={pos}
                      max={m?.length || Math.max(pos, 1)}
                    />
                  </div>
                )}
              </div>
              {s.final && <Final s={s} now={now} />}
              {play && (
                <div
                  className={
                    "airSignal " +
                    (s.turn !== null
                      ? "speaker"
                      : signal === "Можно отвечать!"
                        ? "go"
                        : "")
                  }
                >
                  {signal}
                  <SignalBar remaining={signalRemaining(s, now)} />
                </div>
              )}
            </>
          )
        )}
      </div>
      {scores && s.stage !== "end" && (
        <div
          className="airScores"
          style={{
            gridTemplateColumns:
              "repeat(" + Math.min(8, s.players.length) + ",1fr)",
          }}
        >
          {s.players.map((v, i) => (
            <div
              key={v.name}
              className={
                s.turn === i || (s.stage === "board" && s.chooser === i)
                  ? "lit"
                  : v.delta != null
                    ? v.delta < 0
                      ? "lost"
                      : "won"
                    : ""
              }
              style={{
                borderLeftColor: "hsl(" + (v.seat ?? i) * 137.5 + " 80% 68%)",
              }}
            >
              <span>
                {high > 0 && v.score === high ? "★ " : ""}
                {v.buzzOrder && (
                  <em className="buzzOrder" title="Порядок принятых нажатий">
                    {v.buzzOrder}
                  </em>
                )}
                <span title={v.name}>
                  {play && v.passed && "Пас · "}№{v.seat}{" "}
                  {s.players.length > 6 ? shortName(v.name, 7) : v.name}
                </span>
              </span>
              <b key={v.score}>{v.score}</b>
              <small>
                {presence?.connected[i] === false
                  ? "Нет связи"
                  : play && (v.lock || 0) > now
                    ? "Фальстарт " + Math.ceil((v.lock! - now) / 1000) + " с"
                    : v.delta != null
                      ? (v.delta > 0 ? "+" : "") + v.delta
                      : q?.collective
                        ? v.written
                          ? "Ответ принят"
                          : ""
                        : s.final
                          ? v.written
                            ? "Ответ принят"
                            : v.ready
                              ? "Ставка принята"
                              : ""
                          : v.miss
                            ? "Ошибка"
                            : ""}
              </small>
            </div>
          ))}
        </div>
      )}
      {effects && selection && <div className="selection">{selection}</div>}
      {intro && s.stage === "board" && effects && (
        <div className="roundCard introCard">
          <div>
            {s.board?.[0]?.final ? <Trophy /> : <Medal />}
            <small>
              {s.board?.[0]?.final ? "Финал" : "Раунд " + (s.roundIndex + 1)}
            </small>
            <strong>{s.roundIndex === 0 ? s.name : s.round}</strong>
            {s.roundIndex === 0 && <b>{s.round}</b>}
            {chooser && !s.board?.[0]?.final && (
              <p>
                Первый ход · №{chooser.seat} {chooser.name}
              </p>
            )}
            <div className="themeRoll">
              {[...new Set(s.board?.map((v) => v.theme))].map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
            {s.board?.[0]?.final && (
              <p>
                {s.players
                  .filter((v) => v.score > 0)
                  .map((v) => v.name)
                  .join(" · ")}
              </p>
            )}
          </div>
        </div>
      )}
      {play && event && now - event.at < 1100 && /ошибка/.test(event.text) && (
        <div className="notice">{event.text}</div>
      )}
      {!!s.paused && (
        <div className="roundCard pauseBanner">Игра приостановлена</div>
      )}
    </section>
  );
}

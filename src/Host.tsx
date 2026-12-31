import { readingCue, signalRemaining } from "./QuestionCue";
import { AskButton } from "./AskButton";
import { shortName } from "./shortName";
import { useEffect, useRef, useState } from "react";
import {
  Maximize,
  Minimize2,
  VolumeX,
  Volume2,
  Users,
  PanelRight,
  Pause,
  Play,
  Undo2,
  RotateCcw,
  Check,
  X,
  Timer,
  History,
  SkipForward,
  Keyboard,
  LockKeyhole,
  SquareArrowOutUpRight,
} from "lucide-react";
import { act, beep, code, report, useGame } from "./store";
import {
  Players,
  SettingsButton,
  RulesForm as LobbySettings,
} from "./Controls";
import { Remote } from "./Playback";
import { Invite, FileInput } from "./Lobby";
import { Board, Final, Special, Parts } from "./Game";
import type { View } from "./model";
import "./host.css";
import "./workspace.css";
import "./deskPolish.css";
import { Results } from "./Results";
import { SessionTools } from "./SessionTools";
import { createPortal } from "react-dom";

function HostParts({ items, point, cue }: React.ComponentProps<typeof Parts>) {
  const local = items.filter((p) => p.url && p.type !== "image");
  if (!local.length) return <Parts items={items} point={point} cue={cue} />;
  return (
    <>
      <Parts
        items={items.filter((p) => !local.includes(p))}
        point={point}
        cue={cue}
      />
      <details
        className="localPreview"
        key={local.map((p) => p.url).join("/")}
        onToggle={(e) => {
          if (!e.currentTarget.open)
            e.currentTarget
              .querySelectorAll<HTMLMediaElement>("audio,video")
              .forEach((el) => el.pause());
        }}
      >
        <summary>Предпросмотр на этом устройстве · {local.length}</summary>
        <Parts items={local} />
      </details>
    </>
  );
}

type Props = { s: View; now: number };
function Clock({ s, now }: Props) {
  const reading =
    s.stage === "play" && !s.waiting && s.readyAt > now && s.turn == null;
  const clock = reading
    ? s.readyAt
    : s.stage === "play" && s.turn === null
      ? s.until
      : s.deadline;
  const seconds = clock ? Math.max(0, Math.ceil((clock - now) / 1000)) : 0;
  const duration = reading
    ? (s.readingDuration ?? (s.rules?.delay || 0) * 1000)
    : s.duration || 1;
  const title = s.paused
    ? "Пауза"
    : s.waiting
      ? "Ручной старт"
      : reading
        ? "До сигнала"
        : s.stage === "board"
          ? "Выбор вопроса"
          : s.stage === "bets" || s.stage === "special"
            ? "Ставка"
            : s.stage === "answer"
              ? "До табло"
              : s.turn != null
                ? "На ответ"
                : s.final || s.question?.collective
                  ? "Обдумывание"
                  : "На нажатие";
  useEffect(() => {
    const serverNow = Date.now() + useGame.getState().offset;
    if (!clock || s.paused || clock <= serverNow) return;
    const timer = setTimeout(
      () => beep(reading ? 960 : 250),
      clock - serverNow,
    );
    return () => clearTimeout(timer);
  }, [clock, s.paused, reading]);
  return (
    <div
      className={"clock " + (seconds < 4 && clock && !s.paused ? "urgent" : "")}
    >
      <div className="row">
        <span id="signal">
          <Timer /> {title}{" "}
          <b>{clock ? (seconds ? seconds + " с" : "Время вышло") : "—"}</b>
        </span>
        <div className="group">
          {(s.waiting || reading) && (
            <button
              data-a="release"
              className="hot"
              onClick={() => act("release")}
            >
              Открыть кнопки
            </button>
          )}
          {!s.waiting && (
            <>
              <button data-a="extend" onClick={() => act("extend")}>
                +5 с
              </button>
              <button
                title="Перезапустить таймер"
                onClick={() => act("restart")}
              >
                <RotateCcw />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="track">
        <div
          style={{
            width:
              Math.max(
                0,
                Math.min(100, (100 * ((clock || 0) - now)) / duration),
              ) + "%",
          }}
        />
      </div>
    </div>
  );
}
function Reference({ s }: { s: View }) {
  const q = s.question!;
  return (
    <div className="reference">
      <div className="eyebrow">
        <LockKeyhole /> Только ведущему
      </div>
      <h3>Правильный ответ</h3>
      {q.point && (
        <strong>
          Точка на картинке · {Math.round(q.point.x * 100)}% слева,{" "}
          {Math.round(q.point.y * 100)}% сверху
        </strong>
      )}
      {q.hostNote && (
        <div>
          <small>Подсказка ведущему</small>
          {q.hostNote}
        </div>
      )}
      {q.answers?.length ? (
        <>
          <strong>{q.answers[0]}</strong>
          {q.answers.length > 1 && (
            <p>Также принимается · {q.answers.slice(1).join(" / ")}</p>
          )}
          <HostParts
            items={q.back.filter(
              (v) => v.ref || !q.answers?.includes(v.s || ""),
            )}
          />
        </>
      ) : (
        <HostParts items={q.back} />
      )}
      {q.comment && (
        <div>
          <small>Комментарий автора</small>
          {q.comment}
        </div>
      )}
      {!!q.sources?.length && (
        <div>
          <small>Источники</small>
          {q.sources.join(" · ")}
        </div>
      )}
    </div>
  );
}
function Decisions({ s, now, locate }: Props & { locate: () => void }) {
  if (s.stage === "board") return null;
  const live = s.stage === "play",
    responding = live && !s.final && s.turn != null;
  return (
    <div className="decisions" data-judging={responding || undefined}>
      {responding ? (
        <>
          <strong>
            <button
              className="locatePlayer"
              title="Перейти к отвечающему"
              onClick={locate}
            >
              Отвечает №{s.players[s.turn!].seat} · {s.players[s.turn!].name}
            </button>
            {!!s.deadline && (
              <time>
                {s.deadline > now
                  ? Math.ceil((s.deadline - now) / 1000) + " с"
                  : "Время вышло"}
              </time>
            )}
          </strong>
          <button
            key="judgeYes"
            data-a="yes"
            aria-keyshortcuts="Enter"
            className="yes"
            onClick={() => act("judge", true)}
          >
            <Check /> Верно +{s.cost} <kbd>Enter</kbd>
          </button>
          <button
            key="judgeNo"
            data-a="no"
            aria-keyshortcuts="Backspace"
            className="no"
            onClick={() => act("judge", false)}
          >
            <X /> Ошибка{" "}
            {s.rules?.penalty && !s.question?.noRisk ? "−" + s.cost : "0"}{" "}
            <kbd>Backspace</kbd>
          </button>
          <button
            onClick={() => act("dispute", true)}
            title="Засчитать и отметить спор в журнале"
          >
            Принять спорный
          </button>
          {!s.question?.kind && (
            <button data-a="resume" onClick={() => act("resume")}>
              Снять нажатие
            </button>
          )}
        </>
      ) : live ? (
        <>
          <strong>
            {s.final
              ? "Идёт финал"
              : s.question?.collective
                ? "Ответили " +
                  s.players.filter((v) => v.written).length +
                  " из " +
                  s.players.length
                : s.waiting || now < s.readyAt
                  ? "Чтение вопроса"
                  : "Ждём нажатия"}
          </strong>
          <AskButton
            data-a="reveal"
            question={
              !s.waiting && now >= s.until
                ? undefined
                : "Открыть ответ на всех экранах?"
            }
            onAccept={() => {
              void act("reveal");
            }}
          >
            Открыть ответ <SkipForward />
          </AskButton>
        </>
      ) : s.stage === "answer" ? (
        <>
          <strong>Ответ на табло</strong>
          <button
            className="hot"
            data-a="next"
            disabled={
              (s.final || !!s.question?.collective) &&
              s.players.some((v) => v.ready && !v.result)
            }
            onClick={() => act("next")}
          >
            {s.final ? "Итоги" : "К табло"} →
          </button>
        </>
      ) : null}
      {live && !s.final && (
        <button
          data-a="repeat"
          title="Повторить вопрос (R)"
          onClick={() => act("repeat")}
        >
          <RotateCcw /> Повторить
        </button>
      )}
    </div>
  );
}
function useShortcuts(s: View) {
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    const key = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        document.querySelector("dialog[open]") ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)
      )
        return;
      const click = (a: string) =>
        document
          .querySelector<HTMLButtonElement>("[data-a=" + a + "]")
          ?.click();
      if (e.ctrlKey && e.code === "KeyZ") {
        e.preventDefault();
        click("undo");
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        click("pause");
        return;
      }
      if (e.code === "KeyM") {
        void act("mute");
        return;
      }
      if (e.code === "KeyF") {
        void (
          document.fullscreenElement
            ? document.exitFullscreen()
            : document.documentElement.requestFullscreen()
        ).catch(report);
        return;
      }
      if (s.paused) return;
      if (
        (e.key === "Enter" || e.key === "Backspace") &&
        s.stage === "play" &&
        s.turn !== null
      ) {
        e.preventDefault();
        click(e.key === "Enter" ? "yes" : "no");
        return;
      }
      if (e.code === "KeyR") click("repeat");
      if (e.key === "ArrowRight") {
        e.preventDefault();
        for (const a of [
          "release",
          "assign",
          "begin",
          "next",
          "reveal",
          "advance",
        ])
          if (document.querySelector("[data-a=" + a + "]")) {
            click(a);
            break;
          }
      }
      if (
        /^[1-9]$/.test(e.key) &&
        s.stage === "play" &&
        !s.final &&
        !s.question?.collective &&
        !s.question?.noRisk &&
        s.players[+e.key - 1]
      )
        void act("force", +e.key - 1);
    };
    window.addEventListener("keydown", key);
    if (s.stage !== "lobby" && s.stage !== "end")
      window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeunload", warn);
    };
  }, [s]);
}
function DeskTools({
  s,
  compact,
  toggle,
}: {
  s: View;
  compact: boolean;
  toggle: () => void;
}) {
  const more = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const [history, show] = useState(false);
  const [header, setHeader] = useState<HTMLElement | null>(null);
  useEffect(() => setHeader(document.querySelector("header")), []);
  function open(journal: boolean) {
    show(journal);
    panel.current?.showModal();
  }
  return (
    <>
      {header &&
        createPortal(
          <div className="deskTools">
            <button
              data-a="more"
              aria-haspopup="dialog"
              onClick={() => more.current?.showModal()}
            >
              Ещё
            </button>
            {createPortal(
              <dialog
                className="commandSheet"
                aria-label="Ещё"
                ref={more}
                onClick={(e) => {
                  if (e.target === e.currentTarget) more.current?.close();
                }}
              >
                <div
                  className="commandList"
                  onClickCapture={(e) => {
                    if (
                      (e.target as Element).closest("button") &&
                      more.current?.contains(e.target as Node)
                    )
                      more.current.close();
                  }}
                >
                  <div className="row">
                    <h3>Команды</h3>
                    <button
                      aria-label="Закрыть"
                      onClick={() => more.current?.close()}
                    >
                      ×
                    </button>
                  </div>
                  {s.stage !== "lobby" && s.stage !== "end" && (
                    <button
                      title="Компактный режим"
                      aria-label="Компактный режим"
                      aria-pressed={compact}
                      onClick={toggle}
                    >
                      <Minimize2 /> Компактный режим
                    </button>
                  )}
                  <SessionTools s={s} />
                  {s.stage !== "lobby" && (
                    <button
                      onClick={() => open(true)}
                      aria-label="История игры"
                      title="История игры"
                    >
                      <History /> <span>История</span>
                    </button>
                  )}
                  <button
                    title="Горячие клавиши"
                    aria-label="Горячие клавиши"
                    onClick={() => open(false)}
                  >
                    <Keyboard /> Горячие клавиши
                  </button>
                </div>
              </dialog>,
              document.body,
            )}{" "}
            <button
              title="Полный экран (F)"
              aria-label="Полный экран"
              onClick={async () => {
                try {
                  if (document.fullscreenElement)
                    await document.exitFullscreen();
                  else await document.documentElement.requestFullscreen();
                } catch {
                  report("Полный экран недоступен");
                }
              }}
            >
              <Maximize />
            </button>
          </div>,
          header,
        )}
      <dialog
        aria-label={history ? "История игры" : "Горячие клавиши"}
        className="deskInfo deskDrawer"
        ref={panel}
      >
        <div className="row">
          <h3>{history ? "Действия в игре" : "Горячие клавиши"}</h3>
          <button aria-label="Закрыть" onClick={() => panel.current?.close()}>
            ×
          </button>
        </div>
        {history ? (
          <Log s={s} />
        ) : (
          <div className="keyList">
            {[
              ["Enter", "Верно"],
              ["Backspace", "Ошибка"],
              ["Пробел", "Пауза и продолжение"],
              ["Ctrl + Z", "Отменить действие"],
              ["→", "Следующий шаг"],
              ["R", "Повторить вопрос"],
              ["1–9", "Назначить отвечающего"],
              ["M", "Звук табло"],
              ["F", "Полный экран"],
            ].map(([key, title]) => (
              <div key={key}>
                <kbd>{key}</kbd>
                {title}
              </div>
            ))}
          </div>
        )}
      </dialog>
    </>
  );
}
export function Host({ s }: { s: View }) {
  const [mobileTab, tab] = useState("game"),
    [hidePlayers, fold] = useState(false),
    [hideAnswer, collapse] = useState(false);
  const [compact, density] = useState(localStorage.deskCompact === "1");
  const [intro, showIntro] = useState(false);
  const freshRound =
    s.stage === "board" &&
    s.rules?.effects !== false &&
    !!s.board?.length &&
    !s.board.some((q) => q.used);
  useEffect(() => {
    showIntro(freshRound);
    if (!freshRound) return;
    const t = setTimeout(() => showIntro(false), 3200);
    return () => clearTimeout(t);
  }, [freshRound, s.roundIndex]);
  const reports = useGame((x) => x.reports);
  const blocked = Object.values(reports || {}).find(
    (d) =>
      d.id === s.questionId &&
      d.index === s.playback?.index &&
      Date.now() - d.stamp < 4500 &&
      ["Ошибка", "Звук заблокирован"].includes(d.status),
  );
  const [width, resize] = useState(Number(localStorage.railWidth) || 24);
  useEffect(() => tab("game"), [s.stage]);

  const [, tick] = useState(0),
    offset = useGame((x) => x.offset),
    media = useGame((x) => x.media);
  const now = s.paused || Date.now() + offset;
  useShortcuts(s);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 200);
    return () => clearInterval(t);
  }, []);
  const q = s.question,
    lobby = s.stage === "lobby",
    end = s.stage === "end";
  return (
    <div
      data-compact={(!lobby && !end && compact) || undefined}
      className={"desk " + (lobby ? "setup" : end ? "results" : "inGame")}
    >
      <DeskTools
        s={s}
        compact={compact}
        toggle={() => {
          localStorage.deskCompact = compact ? "0" : "1";
          density(!compact);
        }}
      />
      <div className="deskbar">
        <div>
          <div className="eyebrow">Пульт ведущего · {code}</div>
          <h2 title={s.round}>
            {lobby ? "Подготовка игры" : end ? "Итоги игры" : s.round}
          </h2>
          {!lobby && !end && (
            <small>
              Раунд {s.roundIndex + 1} / {s.roundCount}&#x3000;·&#x3000;Сыграно{" "}
              {s.count} / {s.total}
            </small>
          )}
        </div>
        <div className="group">
          <a
            className="link"
            title="Открыть табло"
            target="_blank"
            rel="noopener"
            href={"/?room=" + code + "&screen"}
          >
            <SquareArrowOutUpRight /> Табло
          </a>
          {!lobby && (
            <button
              disabled={!s.undo}
              title={s.undo || "Нет действий для отмены"}
              data-a="undo"
              aria-label="Отменить действие"
              onClick={() => act("undo")}
            >
              <Undo2 /> Отменить
            </button>
          )}
          {!lobby && !end && (
            <>
              <button
                aria-label={s.quiet ? "Включить звук табло" : "Заглушить табло"}
                aria-pressed={!!s.quiet}
                data-a="mute"
                title="Звук на табло (M)"
                onClick={() => act("mute")}
              >
                {s.quiet ? <VolumeX /> : <Volume2 />}{" "}
                <span>
                  {s.quiet ? "Включить звук табло" : "Заглушить табло"}
                </span>
              </button>
              <SettingsButton s={s} />
              <AskButton
                data-a="reset"
                title="Остановить игру и вернуться в комнату"
                question={
                  "Вернуться в лобби? Счёт и прогресс игры сбросятся. Игроки и код комнаты сохранятся."
                }
                onAccept={() => {
                  void act("reset");
                }}
              >
                В лобби
              </AskButton>
              <button
                data-a="pause"
                className="hot"
                onClick={() => act("pause")}
              >
                {s.paused ? (
                  <>
                    <Play /> Продолжить
                  </>
                ) : (
                  <>
                    <Pause /> Пауза
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
      {lobby ? (
        <div className="prep">
          <div className="stack">
            <div className="box">
              <h3>Код комнаты · {code}</h3>
              <Invite s={s} />
            </div>
            <div className="box">
              <Players s={s} now={now} />
            </div>
          </div>
          <div className="box">
            <LobbySettings s={s} />
          </div>
        </div>
      ) : end ? (
        <div className="box stack endBoard">
          <div className="endScroll">
            <Results s={s} />
          </div>
          <button data-a="reset" className="hot" onClick={() => act("reset")}>
            Новая игра
          </button>
        </div>
      ) : (
        <>
          <div className="compactTabs">
            <button
              className={mobileTab === "game" ? "chosen" : ""}
              onClick={() => tab("game")}
            >
              Игра
            </button>
            <button
              className={mobileTab === "players" ? "chosen" : ""}
              onClick={() => tab("players")}
            >
              Игроки
            </button>
            {q && (
              <button
                className={mobileTab === "answer" ? "chosen" : ""}
                onClick={() => tab("answer")}
              >
                Ответ
              </button>
            )}
          </div>
          <div
            className="consoleGrid"
            data-tab={mobileTab}
            data-players={!hidePlayers}
            data-answer={!!q && !hideAnswer}
            style={{ "--players": width + "%" } as React.CSSProperties}
          >
            <div className="stack">
              {!!s.paused && (
                <div className="pauseBanner">
                  Игра на паузе · таймеры остановлены
                </div>
              )}
              {s.needsMedia && !media.size && (
                <label>
                  Подключите пакет заново для медиа
                  <FileInput />
                </label>
              )}
              <div
                data-responding={
                  (s.stage === "play" && s.turn != null) || undefined
                }
                className="box central"
                inert={!!s.paused}
              >
                <div className="clockBand">
                  <button
                    className="collapsePane"
                    title="Панель игроков"
                    aria-label="Панель игроков"
                    aria-pressed={!hidePlayers}
                    onClick={() => fold(!hidePlayers)}
                  >
                    <Users />
                  </button>
                  <Clock s={s} now={now} />
                  {q && (
                    <button
                      className="collapsePane"
                      title="Правильный ответ"
                      aria-label="Панель ответа"
                      aria-pressed={!hideAnswer}
                      onClick={() => collapse(!hideAnswer)}
                    >
                      <PanelRight />
                    </button>
                  )}
                </div>
                {s.stage === "board" ? (
                  <>
                    <Board s={s} />
                    {intro && freshRound && (
                      <button
                        className="skipIntro"
                        data-a="skipIntro"
                        onClick={() => {
                          showIntro(false);
                          void act("skipIntro");
                        }}
                      >
                        Пропустить заставку <SkipForward />
                      </button>
                    )}
                  </>
                ) : (
                  q && (
                    <>
                      <div className="row questionTitle">
                        <strong>{q.theme}</strong>
                        <b>
                          {s.final
                            ? "Финал"
                            : (q.kind ? q.kind + " · " : "") + s.cost}
                        </b>
                      </div>
                      {s.stage === "special" && <Special s={s} />}
                      {s.stage === "bets" && (
                        <p>Принимаем ставки. Вопрос пока виден только вам.</p>
                      )}
                      <div id="front" key={s.questionId}>
                        <HostParts
                          items={q.front}
                          point={q.point}
                          cue={readingCue(s, signalRemaining(s, now))}
                        />
                      </div>
                      {blocked && (
                        <div role="status" className="screenIssue">
                          {blocked.status === "Ошибка"
                            ? "Табло не открыло медиа. Проверьте файл или выберите другой."
                            : "Для звука нажмите кнопку разблокировки на табло."}
                        </div>
                      )}
                      <Remote s={s} now={now} />
                      {(s.final || q.collective) && <Final s={s} now={now} />}
                      {!s.final &&
                        !q.collective &&
                        s.stage === "play" &&
                        s.turn === null && (
                          <div className="group localKeys">
                            {s.players.map(
                              (v, i) =>
                                !v.miss &&
                                !v.passed && (
                                  <button
                                    key={i}
                                    title={v.name}
                                    data-a="buzz"
                                    disabled={s.waiting || (v.lock || 0) > now}
                                    onClick={() => act("buzz", i)}
                                  >
                                    {i + 1} · {shortName(v.name, 7)}
                                  </button>
                                ),
                            )}
                          </div>
                        )}
                    </>
                  )
                )}
              </div>
            </div>
            {q && <Reference s={s} />}
            <div className="rail stack">
              <div
                title="Изменить ширину панели"
                className="grip"
                role="separator"
                aria-label="Ширина панели игроков"
                aria-orientation="vertical"
                aria-valuenow={width}
                aria-valuemin={20}
                aria-valuemax={34}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.stopPropagation();
                    e.preventDefault();
                    const w = Math.min(
                      34,
                      Math.max(20, width + (e.key === "ArrowLeft" ? -1 : 1)),
                    );
                    resize(w);
                    localStorage.railWidth = w;
                  }
                }}
                onPointerDown={(e) =>
                  e.currentTarget.setPointerCapture(e.pointerId)
                }
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    const box = e.currentTarget
                      .closest(".consoleGrid")!
                      .getBoundingClientRect();
                    const w = Math.min(
                      34,
                      Math.max(
                        20,
                        Math.round(((e.clientX - box.left) * 100) / box.width),
                      ),
                    );
                    resize(w);
                    localStorage.railWidth = w;
                  }
                }}
              />

              <div className="box">
                <Players s={s} now={now} />
              </div>
            </div>
          </div>
          {!s.paused && (
            <Decisions
              s={s}
              now={now}
              locate={() => {
                fold(false);
                if (matchMedia("(max-width:950px)").matches) tab("players");
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLButtonElement>(
                      ".rail [data-responding] .identity",
                    )
                    ?.focus(),
                );
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

function Log({ s }: { s: View }) {
  return (
    <div className="box journal">
      <h3>
        <History /> История
      </h3>
      <div>
        {s.events?.map((e, i) => (
          <div key={i}>
            <time>
              {new Date(e.at).toLocaleTimeString("ru-RU") +
                "." +
                String(e.at % 1000).padStart(3, "0")}
            </time>
            {e.text}
          </div>
        ))}
      </div>
    </div>
  );
}

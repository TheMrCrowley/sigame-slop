import { shortName } from "./shortName";
import { useState, useRef } from "react";
import {
  Check,
  GripVertical,
  Settings2,
  Users,
  ChevronDown,
  Play,
  Eye,
  Monitor,
} from "lucide-react";
import { act, prepare, report, useGame, code } from "./store";
import type { View, Rules } from "./model";
import { FileInput } from "./Lobby";
import { Library, recordPlayed, PackCheck } from "./Library";
export const standard: Rules = {
  time: 30,
  final: 60,
  delay: 3,
  penalty: true,
  lockSeconds: 2,
  respond: 5,
  choice: 15,
  stake: 20,
  display: 5,
  autoNext: false,
  autoMedia: true,
  autoAnswer: true,
  pauseBuzz: true,
  continueWrong: true,
  rewind: 2,
  hideQuestion: true,
  sequence: true,
  waitMedia: true,
  mediaLevel: 80,
  cueLevel: 50,
  cueStyle: "classic",
  effects: true,
  videoScores: true,
  autoRound: false,
  manual: false,
  freePick: false,
  late: false,
};
const presets: Record<string, Rules> = {
  Классический: standard,
  Быстрый: {
    ...standard,
    delay: 1,
    respond: 4,
    time: 12,
    choice: 8,
    stake: 10,
    display: 3,
    autoNext: true,
    autoRound: true,
    final: 30,
  },
  "Для компании": {
    ...standard,
    delay: 0,
    lockSeconds: 0,
    penalty: false,
    choice: 0,
    respond: 10,
    freePick: true,
    late: true,
  },
};
const timers = [
  ["delay", "До сигнала", 0, 30],
  ["lockSeconds", "Фальстарт", 0, 30],
  ["time", "На нажатие", 5, 300],
  ["respond", "На ответ", 0, 300],
  ["choice", "Выбор вопроса", 0, 300],
  ["stake", "На ставку", 0, 300],
  ["final", "На финал", 5, 300],
  ["display", "Показ ответа", 1, 300],
] as const;
const switches = [
  ["penalty", "Вычитать очки за ошибку"],
  ["manual", "Открывать кнопки вручную"],
  ["autoNext", "Возвращаться к табло автоматически"],
  ["autoRound", "Завершать разыгранный раунд"],

  ["freePick", "Разрешить выбор всем игрокам"],
  ["late", "Разрешить вход по коду во время игры"],
] as const;
const mediaOptions = [
  ["autoMedia", "Запускать медиа вопроса"],
  ["autoAnswer", "Запускать медиа ответа"],
  ["pauseBuzz", "Пауза при нажатии"],
  ["continueWrong", "Продолжать после ошибки"],
  ["hideQuestion", "Скрывать вопрос при ответе"],
  ["sequence", "Воспроизводить файлы по очереди"],
  ["waitMedia", "Ждать конца медиа перед автопереходом"],
  ["revealTogether", "Раскрывать все ставки и ответы финала сразу"],
  ["effects", "Анимации табло"],
  ["videoScores", "Счёт во время видео"],
] as const;
function saved(): Rules {
  try {
    return {
      ...standard,
      ...JSON.parse(localStorage.getItem("host-rules") || "{}"),
    };
  } catch {
    return standard;
  }
}
export function RulesForm({ s, close }: { s: View; close?: () => void }) {
  const pack = useGame((x) => x.pack),
    loading = useGame((x) => x.loading);
  const [rules, set] = useState<Rules>(() =>
    close ? { ...standard, ...s.rules } : saved(),
  );
  const drawer = useRef<HTMLDialogElement>(null);
  const presence = useGame((x) => x.presence);
  const screens = presence?.screens ?? 0,
    audible = presence?.audibleScreens ?? 0;
  const connected = s.players.filter(
    (p, i) => p.local || presence?.connected[i],
  ).length;
  const ready = s.players.filter(
    (p, i) => p.local || (p.confirmed && presence?.connected[i]),
  ).length;
  const [advanced, toggleAdvanced] = useState(false);
  const [omitted, omit] = useState<{ pack: typeof pack; topics: string[] }>({
    pack,
    topics: [],
  });
  const skipped = omitted.pack === pack ? omitted.topics : [];
  const [pending, setPending] = useState(false);
  function change(r: Rules) {
    set(r);
    if (!close) localStorage.setItem("host-rules", JSON.stringify(r));
  }
  const timerFields = (extra: boolean) => (
    <>
      <div className="timers">
        {timers
          .filter(
            ([key]) =>
              close ||
              extra !==
                ["time", "delay", "respond", "lockSeconds"].includes(key),
          )
          .map(([id, title, min, max]) => (
            <label key={id}>
              {title}
              <input
                id={id}
                type="number"
                min={min}
                max={max}
                required
                value={rules[id] ?? ""}
                onChange={(e) =>
                  change({
                    ...rules,
                    [id]: e.target.value === "" ? undefined : +e.target.value,
                  })
                }
              />
            </label>
          ))}
      </div>
      {!extra && (
        <small>
          0 отключает отсчёт. Блокировка за фальстарт начинается с сигнала.
          Время на ответ, выбор и ставку — подсказка ведущему.
        </small>
      )}
    </>
  );
  const toggles = (extra: boolean) => (
    <div className="toggles">
      {switches
        .filter(
          ([key]) =>
            extra !== ["manual", "late", "penalty", "freePick"].includes(key),
        )
        .map(([key, title]) => (
          <label key={key}>
            <input
              id={key}
              type="checkbox"
              checked={!!rules[key]}
              onChange={(e) => change({ ...rules, [key]: e.target.checked })}
            />
            {title}
          </label>
        ))}
    </div>
  );
  const fields = (extra: boolean) => (
    <>
      {timerFields(extra)}
      {toggles(extra)}
    </>
  );
  const media = (
    <>
      {" "}
      <div className="toggles">
        {mediaOptions.map(([key, title]) => (
          <label key={key}>
            <input
              id={key}
              type="checkbox"
              checked={!!rules[key]}
              onChange={(e) => change({ ...rules, [key]: e.target.checked })}
            />
            {title}
          </label>
        ))}
      </div>
      <label>
        После ошибки{" "}
        <select
          value={rules.rewind}
          onChange={(e) => change({ ...rules, rewind: +e.target.value })}
        >
          <option value="0">С места паузы</option>
          <option value="2">Назад на 2 с</option>
          <option value="5">Назад на 5 с</option>
          <option value="-1">С начала</option>
        </select>
      </label>
      <label>
        Сигналы табло
        <select
          aria-label="Сигналы табло"
          value={rules.cueStyle || "classic"}
          onChange={(e) =>
            change({
              ...rules,
              cueStyle: e.target.value as Rules["cueStyle"],
            })
          }
        >
          <option value="classic">Классические</option>
          <option value="soft">Мягкие</option>
          <option value="arcade">Аркадные</option>
          <option value="off">Без сигналов</option>
        </select>
      </label>
      {(["mediaLevel", "cueLevel"] as const).map((key) => (
        <label key={key}>
          {key === "mediaLevel" ? "Медиа" : "Сигналы"} · {rules[key]}%{" "}
          <input
            type="range"
            min="0"
            max="100"
            value={rules[key]}
            onChange={(e) => change({ ...rules, [key]: +e.target.value })}
          />
        </label>
      ))}
    </>
  );
  const presetButtons = (
    <div className="presets">
      {Object.entries(presets).map(([name, value]) => (
        <button
          type="button"
          key={name}
          className={
            Object.entries(value).every(
              ([k, v]) => rules[k as keyof Rules] === v,
            )
              ? "chosen"
              : ""
          }
          onClick={() => change(value)}
        >
          {name}
        </button>
      ))}
    </div>
  );
  const [tab, selectTab] = useState(0);
  const tabs = ["Правила", "Таймеры", "Медиа"] as const;
  return (
    <form
      noValidate={!!close}
      onInvalidCapture={(e) => {
        if (!close) setTimeout(() => toggleAdvanced(true), 0);
        if (drawer.current?.contains(e.target as Node) && !drawer.current.open)
          drawer.current.showModal();
      }}

      className={close ? "settings ruleForm" : "settings stack"}
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending) return;
        if (close) {
          const invalid =
            e.currentTarget.querySelector<HTMLInputElement>("input:invalid");
          if (invalid) {
            selectTab(1);
            requestAnimationFrame(() => invalid.reportValidity());
            return;
          }
        }
        if (!close && (!pack || !s.players.length))
          return report("Выберите пакет и добавьте игроков");
        const rounds = skipped.length
          ? pack?.rounds.map((r, i) => ({
              ...r,
              items: r.items.map((q) =>
                skipped.includes(i + ":" + q.theme) ? { ...q, used: true } : q,
              ),
            }))
          : pack?.rounds;
        if (!close && rounds?.some((r) => r.items.every((q) => q.used)))
          return report("Оставьте хотя бы одну тему в каждом раунде");
        setPending(true);
        try {
          if (
            await act(
              close ? "rules" : "start",
              close ? rules : { ...pack, rounds, rules },
            )
          ) {
            if (!close && pack) recordPlayed(pack);
            localStorage.setItem("host-rules", JSON.stringify(rules));
            close?.();
          }
        } finally {
          setPending(false);
        }
      }}
    >
      {!close && (
        <>
          <div className="row">
            <h3>Пакет вопросов</h3>
            <Library />
            <button type="button" data-a="demo" onClick={() => prepare()}>
              Демопакет
            </button>
          </div>
          <FileInput />
          {loading
            ? "Загрузка…"
            : pack && (
                <details className="preview">
                  <summary>
                    <b>{pack.name}</b> · {pack.rounds.length} р. ·{" "}
                    {pack.rounds.reduce((n, r) => n + r.items.length, 0)}{" "}
                    вопросов
                  </summary>
                  {pack.rounds.map((r, i) => (
                    <details key={i}>
                      <summary>
                        {r.name} · {new Set(r.items.map((q) => q.theme)).size}{" "}
                        тем
                      </summary>
                      <details className="skipThemes">
                        <summary>Пропустить темы</summary>
                        {Array.from(new Set(r.items.map((q) => q.theme))).map(
                          (theme) => {
                            const id = i + ":" + theme;
                            return (
                              <label key={theme}>
                                <input
                                  type="checkbox"
                                  checked={skipped.includes(id)}
                                  onChange={(e) =>
                                    omit({
                                      pack,
                                      topics: e.target.checked
                                        ? [...skipped, id]
                                        : skipped.filter((v) => v !== id),
                                    })
                                  }
                                />
                                {theme}
                              </label>
                            );
                          },
                        )}
                      </details>
                      {r.items.map((q, j) => (
                        <details key={j}>
                          <summary>
                            {q.theme} · {q.price}
                          </summary>
                          {q.front.map((v) => v.s || v.type).join(" ")}
                          <b>
                            {" "}
                            /{" "}
                            {q.point
                              ? q.hostNote || "Точка на изображении"
                              : q.back.map((v) => v.s || v.type).join(", ")}
                          </b>
                        </details>
                      ))}
                    </details>
                  ))}
                </details>
              )}
          {pack && !loading && <PackCheck key={pack.sourceKey} pack={pack} />}
          {!!skipped.length && (
            <small>
              Пропускаем тем · {skipped.length}{" "}
              <button type="button" onClick={() => omit({ pack, topics: [] })}>
                Вернуть все
              </button>
            </small>
          )}
        </>
      )}
      {close ? (
        <>
          <div className="ruleTabs" role="tablist" aria-label="Раздел правил">
            {tabs.map((name, i) => (
              <button
                type="button"
                key={name}
                role="tab"
                id={"ruleTab" + i}
                aria-selected={tab === i}
                aria-controls={"rulesPanel" + i}
                tabIndex={tab === i ? 0 : -1}
                onClick={() => selectTab(i)}
                onKeyDown={(e) => {
                  const next = (
                    {
                      ArrowRight: (i + 1) % tabs.length,
                      ArrowLeft: (i + tabs.length - 1) % tabs.length,
                      Home: 0,
                      End: tabs.length - 1,
                    } as Record<string, number>
                  )[e.key];
                  if (next === undefined) return;
                  e.preventDefault();
                  e.stopPropagation();
                  selectTab(next);
                  document.getElementById("ruleTab" + next)?.focus();
                }}
              >
                {name}
              </button>
            ))}
          </div>
          {[
            <>
              <h3>Набор правил</h3>
              {presetButtons}
              <h3>Участники и ответы</h3>
              {toggles(false)}
            </>,
            <>
              <h3>Время в секундах</h3>
              {timerFields(false)}
              <h3>Автопереходы</h3>
              {toggles(true)}
              <small>
                Новые интервалы применятся со следующего этапа или после
                перезапуска таймера.
              </small>
            </>,
            <>
              <h3>Мультимедиа и табло</h3>
              {media}
            </>,
          ].map((content, i) => (
            <div
              key={tabs[i]}
              role="tabpanel"
              className="rulePanel"
              id={"rulesPanel" + i}
              aria-labelledby={"ruleTab" + i}
              hidden={tab !== i}
            >
              {content}
            </div>
          ))}
        </>
      ) : (
        <>
          <div className="row">
            <h3>Правила</h3>
            <button
              type="button"
              aria-expanded={advanced}
              aria-controls="advancedRules"
              data-a="advancedRules"
              onClick={() => toggleAdvanced(!advanced)}
            >
              <Settings2 />
              {advanced ? "Свернуть настройки" : "Настроить правила"}
            </button>
          </div>
          {presetButtons}
          <div id="advancedRules" hidden={!advanced}>
            <div className="stack">
              {fields(false)}
              <button
                type="button"
                className="extraRules"
                onClick={() => drawer.current?.showModal()}
              >
                <Settings2 /> Таймеры раунда и автопереходы
              </button>
              <dialog
                ref={drawer}
                className="deskDrawer"
                aria-label="Дополнительные правила"
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    e.target instanceof HTMLInputElement
                  ) {
                    e.preventDefault();
                    drawer.current?.close();
                  }
                }}
              >
                <div className="row">
                  <h2>Параметры раунда</h2>
                  <button type="button" onClick={() => drawer.current?.close()}>
                    Готово
                  </button>
                </div>
                <div className="stack">
                  <small>Время в секундах. Параметры сохраняются сразу.</small>
                  {fields(true)}
                </div>
              </dialog>
              <details className="mediaOptions">
                <summary>Мультимедиа и табло</summary>
                {media}{" "}
              </details>
            </div>
          </div>
          {!close && (
            <div className="roomReadiness preflight" role="status">
              <strong>Перед стартом</strong>
              <span>
                {s.players.length
                  ? "На связи · " + connected + " из " + s.players.length
                  : "Добавьте игроков"}
              </span>
              <span>
                Готовы {ready} из {s.players.length}
              </span>
              <span>
                {screens ? "Табло · " + screens : "Табло не подключено"}
              </span>
              <span>
                {screens
                  ? audible
                    ? "Сигналы включены · " + audible + " из " + screens
                    : "Включите звук на табло"
                  : "Можно играть на одном экране"}
              </span>
              <small>
                {!pack || !s.players.length
                  ? "Для старта нужны пакет и игроки"
                  : "Остальные проверки не мешают начать игру"}
              </small>
            </div>
          )}
        </>
      )}
      {close && (
        <button
          title="Вернуть стандартные настройки всех вкладок"
          className="ruleReset"
          type="button"
          disabled={pending}
          onClick={() => change(standard)}
        >
          По умолчанию
        </button>
      )}
      <button
        type="submit"
        className="hot launch"
        disabled={loading || pending}
        data-a={close ? "rules" : "start"}
      >
        {close ? <Check /> : <Play />} {close ? "Сохранить" : "Начать игру"}
      </button>
    </form>
  );
}
export function SettingsButton({ s }: { s: View }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, set] = useState(false);
  return (
    <>
      <button
        title="Правила игры"
        onClick={() => {
          set(true);
          ref.current?.showModal();
        }}
      >
        <Settings2 /> Правила
      </button>
      <dialog
        className="deskDrawer ruleDrawer"
        aria-label="Настройки игры"
        ref={ref}
        onClose={() => set(false)}
      >
        <div className="row">
          <h2>Настройки игры</h2>
          <button aria-label="Закрыть" onClick={() => ref.current?.close()}>
            ×
          </button>
        </div>
        {open && <RulesForm s={s} close={() => ref.current?.close()} />}
      </dialog>
    </>
  );
}
export function Audience() {
  const presence = useGame((x) => x.presence);
  return (
    <details className="audience">
      <summary>
        <Eye /> Наблюдатели · {presence?.observers.length || 0}&#x3000;
        <Monitor /> Табло · {presence?.screens || 0}
      </summary>
      {presence?.observers.map((v, i) => (
        <div key={i}>{v === "Гость" ? "Гость " + (i + 1) : v}</div>
      ))}
      {!presence?.observers.length && (
        <small>Нет подключённых наблюдателей</small>
      )}
    </details>
  );
}
export function AddPlayer() {
  const [name, set] = useState("");
  return (
    <form
      className="group"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("add", name)) set("");
      }}
    >
      <input
        id="local"
        value={name}
        onChange={(e) => set(e.target.value)}
        placeholder="Имя за общим ПК"
        maxLength={24}
        required
      />
      <button data-a="add">Добавить</button>
    </form>
  );
}
export function Players({ s, now }: { s: View; now: number }) {
  const online = useGame((x) => x.presence?.connected),
    lobby = s.stage === "lobby";
  const [menu, select] = useState<number | null>(null);
  const drag = useRef(-1);
  return (
    <div className="people">
      <div className="row">
        <h3>
          <Users /> Игроки
        </h3>
        <small>{s.players.length} / 16</small>
      </div>
      {lobby && (
        <small>
          Перетащите для смены порядка. Нажмите на имя, чтобы выбрать первого
          игрока.
        </small>
      )}
      {s.players.map((v, i) => {
        const offline = !v.local && !online?.[i],
          locked = (v.lock || 0) > now,
          active = s.turn === i && s.stage === "play";
        const status = offline
          ? "Нет связи"
          : lobby
            ? v.confirmed || v.local
              ? "Готов"
              : "В лобби"
            : s.paused
              ? "Пауза"
              : s.stage === "answer"
                ? v.verdict !== undefined
                  ? v.verdict
                    ? "Верно"
                    : "Ошибка"
                  : v.result
                    ? v.result > 0
                      ? "Верно"
                      : "Ошибка"
                    : "Завершено"
                : active
                  ? "Отвечает"
                  : s.final
                    ? v.written
                      ? "Ответ принят"
                      : v.ready
                        ? "Ставка принята"
                        : v.score <= 0
                          ? "Вне финала"
                          : "Ожидание"
                    : v.miss
                      ? "Ошибка"
                      : locked
                        ? "Фальстарт · " +
                          Math.ceil((v.lock! - now) / 1000) +
                          " с"
                        : s.stage === "board"
                          ? s.chooser === i
                            ? "Выбирает"
                            : "Ожидание"
                          : s.turn === null &&
                              !s.waiting &&
                              s.stage === "play" &&
                              now >= s.readyAt
                            ? "Может отвечать"
                            : "Ожидание";
        const tone =
          offline || v.miss
            ? "gray"
            : active
              ? "gold"
              : locked
                ? "red"
                : s.chooser === i && (lobby || s.stage === "board")
                  ? "blue"
                  : status === "Готов" || status === "Может отвечать"
                    ? "green"
                    : "gray";
        return (
          <div
            key={v.name}
            className={"person " + tone}
            data-responding={active || undefined}
            draggable={lobby}
            onDragStart={() => (drag.current = i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (lobby && drag.current >= 0)
                void act("move", { from: drag.current, to: i });
              drag.current = -1;
            }}
          >
            <button
              title={v.name + " · " + status}
              className="identity"
              aria-expanded={menu === i}
              onClick={() => select(menu === i ? null : i)}
            >
              <span
                className="badge"
                title={lobby ? "Изменить порядок" : "Клавиша " + (i + 1)}
              >
                {lobby ? <GripVertical /> : i + 1}
              </span>
              <span>
                <strong title={v.name}>
                  {(lobby || v.seat !== i + 1) && "№" + v.seat + " · "}
                  {s.players.length >= 10 ? shortName(v.name, 10) : v.name}
                </strong>
                <small>
                  {status}
                  {lobby && s.chooser === i ? " · Первый ход" : ""}
                  {v.local ? " · ПК" : ""}
                </small>
              </span>
              <span className="scoreReadout">
                <b>{!lobby && v.score}</b>
                {!lobby &&
                  (s.stage === "answer" || s.stage === "play") &&
                  v.delta !== undefined && (
                    <span
                      key={v.delta}
                      className={v.delta < 0 ? "scoreLoss" : "scoreGain"}
                    >
                      {v.delta > 0 ? "+" : ""}
                      {v.delta}
                    </span>
                  )}
              </span>
              <ChevronDown />
            </button>
            {menu === i && (
              <div className="personMenu" onClick={() => select(null)}>
                {(lobby || s.stage === "board") && (
                  <button data-a="pass" onClick={() => act("pass", i)}>
                    {lobby ? "Первый ход" : "Передать ход"}
                  </button>
                )}
                {lobby && i > 0 && (
                  <button onClick={() => act("move", { from: i, to: i - 1 })}>
                    Выше
                  </button>
                )}
                {lobby && i < s.players.length - 1 && (
                  <button onClick={() => act("move", { from: i, to: i + 1 })}>
                    Ниже
                  </button>
                )}
                {!lobby && !s.final && (
                  <button
                    data-a="score"
                    onClick={() => {
                      const n = prompt("Новый счёт", String(v.score));
                      if (n !== null)
                        void act("score", { i, value: Number(n) });
                    }}
                  >
                    Счёт ±
                  </button>
                )}
                {s.stage === "play" &&
                  !s.final &&
                  !s.question?.collective &&
                  !s.question?.noRisk && (
                    <button onClick={() => act("force", i)}>
                      Назначить отвечающим
                    </button>
                  )}
                <button
                  onClick={() => {
                    const name = prompt("Новое имя", v.name);
                    if (name) void act("rename", { i, name });
                  }}
                >
                  Переименовать
                </button>
                {!s.final && !v.local && (
                  <button
                    onClick={() => {
                      if (confirm("Перевести в наблюдатели?"))
                        void act("demote", i);
                    }}
                  >
                    В наблюдатели
                  </button>
                )}
                {!s.final && (
                  <button
                    className="bad"
                    data-a="remove"
                    onClick={() => {
                      if (confirm("Исключить " + v.name + "?"))
                        void act("kick", i);
                    }}
                  >
                    Исключить
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {lobby && <AddPlayer />}
      {!lobby && s.rules?.late && (
        <details>
          <summary>Добавить игрока · {code}</summary>
          <AddPlayer />
        </details>
      )}
      <Audience />
    </div>
  );
}

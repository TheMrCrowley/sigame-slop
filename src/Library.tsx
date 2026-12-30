import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  LibraryBig,
  List,
  LayoutGrid,
  RefreshCw,
  Search,
  Shuffle,
  Star,
  X,
  ChevronLeft,
  Check,
  ScanLine,
  Image as ImageIcon,
} from "lucide-react";
import type { LibraryEntry } from "../server/library";
import { libraryFetch, prepare, useGame } from "./store";
import { inspectPack, readPack } from "./pack";
import type { Pack, Part } from "./model";
import { uploadMedia } from "./media";
import "./library.css";

type Summary = Awaited<ReturnType<typeof inspectPack>>;
type Card = {
  entry: LibraryEntry;
  meta?: Summary;
  cover?: string;
  error?: string;
  missing?: string[];
  result?: string[];
  checkedAt?: number;
};
type Played = { name: string; id?: string; at: number };
const mediaStatus = new WeakMap<Pack, string>();
export function getMediaStatus(pack: Pack) {
  return mediaStatus.get(pack) || "Медиа не проверены";
}
const questions = (card: Card) =>
  card.meta?.pack.rounds.reduce((n, r) => n + r.items.length, 0) || 0;
const selected = new WeakMap<Pack, string>();
function load<T>(key: string): T[] {
  try {
    const value = JSON.parse(localStorage.getItem("siq:" + key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
function save<T>(key: string, list: T[]) {
  try {
    localStorage.setItem("siq:" + key, JSON.stringify(list));
  } catch {
    // Keep the list in memory when browser storage is unavailable.
  }
}
export function recordPlayed(pack: Pack) {
  save(
    "plays",
    [
      { name: pack.name, id: selected.get(pack), at: Date.now() },
      ...load<Played>("plays"),
    ].slice(0, 500),
  );
}
const asText = (e: unknown) =>
  e instanceof Error ? e.message : "Не удалось открыть библиотеку";
function references(pack: Pack) {
  const map = new Map<string, Part>();
  for (const round of pack.rounds)
    for (const q of round.items)
      for (const p of [...q.front, ...q.back]) {
        if (typeof p.ref === "string") map.set(p.ref, p);
      }
  return map;
}
function params(e: LibraryEntry) {
  return { id: e.id, revision: e.revision };
}
async function inspect(
  entry: LibraryEntry,
  signal: AbortSignal,
): Promise<Card> {
  try {
    const meta = await inspectPack({
      ...entry,
      read: async (start, length) =>
        (
          await libraryFetch(
            { ...params(entry), start: String(start), length: String(length) },
            signal,
          )
        ).blob(),
    });
    const missing = Array.from(references(meta.pack).keys()).filter(
      (ref) => !meta.media.has(ref),
    );
    const cover = await meta.cover?.().catch(() => undefined);
    signal.throwIfAborted();
    return { entry, meta, missing, cover: cover && URL.createObjectURL(cover) };
  } catch (e) {
    return { entry, error: asText(e) };
  }
}
async function probe(blob: Blob, signal: AbortSignal) {
  const url = URL.createObjectURL(blob);
  const el = blob.type.startsWith("image/")
    ? new Image()
    : document.createElement(
        blob.type.startsWith("video/") ? "video" : "audio",
      );
  try {
    await new Promise<void>((resolve, reject) => {
      const finish = (ok: boolean) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        if (ok) resolve();
        else reject(Error("Ошибка декодирования"));
      };
      const stop = () => finish(false);
      const timer = setTimeout(stop, 7000);
      signal.addEventListener("abort", stop, { once: true });
      el.onerror = stop;
      if (el instanceof HTMLImageElement)
        el.onload = () => finish(el.naturalWidth > 0);
      else {
        el.preload = "auto";
        el.onloadeddata = () =>
          finish(!(el instanceof HTMLVideoElement) || el.videoWidth > 0);
      }
      el.src = url;
    });
  } finally {
    el.onerror = null;
    el.removeAttribute("src");
    if (el instanceof HTMLMediaElement) el.load();
    URL.revokeObjectURL(url);
  }
}
async function verify(
  file: File,
  signal: AbortSignal,
  progress: (value: string) => void,
) {
  const { pack, media } = await readPack(file);
  return verifyMedia(pack, media, signal, progress);
}
async function verifyMedia(
  pack: Pack,
  media: Map<string, () => Promise<Blob>>,
  signal: AbortSignal,
  progress: (value: string) => void,
) {
  const parts = Array.from(references(pack).values()),
    bad: string[] = [];
  let done = 0;
  for (let i = 0; i < parts.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      parts.slice(i, i + 4).map(async (p) => {
        await uploadMedia(
          { front: [p], back: [], theme: "", price: 0, kind: "" },
          media,
          async (b) => {
            if (b.size > 128 * 1024 * 1024) throw Error();
            await probe(b, signal);
            return { key: "ok" };
          },
          () => bad.push(String(p.ref)),
        );
        if (!signal.aborted)
          progress("Проверено " + ++done + " из " + parts.length);
      }),
    );
  }
  return bad;
}
export function PackCheck({ pack }: { pack: Pack }) {
  const media = useGame((s) => s.media);
  const [status, setStatus] = useState(() => getMediaStatus(pack));
  const [bad, setBad] = useState<string[]>([]);
  const task = useRef<AbortController | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => () => task.current?.abort(), []);
  if (!references(pack).size) return <small>Без медиавложений</small>;
  async function check() {
    if (task.current) {
      task.current.abort();
      return;
    }
    const ctrl = new AbortController();
    task.current = ctrl;
    setChecking(true);
    setStatus("Проверка…");
    setBad([]);
    try {
      const files = await verifyMedia(pack, media, ctrl.signal, setStatus);
      ctrl.signal.throwIfAborted();
      const result = files.length
        ? "Не открылись · " + files.length
        : "Медиа проверены · " + new Date().toLocaleTimeString("ru-RU");
      mediaStatus.set(pack, result);
      setStatus(result);
      setBad(files);
    } catch {
      setStatus(
        ctrl.signal.aborted
          ? getMediaStatus(pack)
          : "Не удалось проверить медиа",
      );
    } finally {
      task.current = null;
      setChecking(false);
    }
  }
  return (
    <div className="packCheck">
      <button type="button" data-a="checkPack" onClick={check}>
        <ScanLine />
        {checking ? "Остановить" : "Проверить медиа"}
      </button>
      <small role="status">{status}</small>
      {bad.length > 0 && (
        <details>
          <summary>Показать файлы</summary>
          {bad.map((name) => (
            <p key={name}>{name}</p>
          ))}
        </details>
      )}
    </div>
  );
}
function duration(pack: Pack) {
  return pack.rounds.reduce(
    (sum, r) => sum + (r.final ? Math.min(r.items.length, 1) : r.items.length),
    0,
  );
}
function Overview({ pack }: { pack: Pack }) {
  const items = pack.rounds.flatMap((r) => r.items);
  const media = items.filter((q) =>
    [...q.front, ...q.back].some((p) => p.ref || p.url),
  ).length;
  const n = duration(pack);
  return (
    <p className="estimate">
      Вопросы с медиа · {media} из {items.length} <br />
      Ориентир · {Math.ceil((n * 30) / 60)}–{Math.ceil((n * 60) / 60)} мин{" "}
      <small>(30–60 с на вопрос без перерывов)</small>
    </p>
  );
}
function stats(pack: Pack) {
  const themes = pack.rounds.reduce(
    (n, r) => n + new Set(r.items.map((q) => q.theme)).size,
    0,
  );
  const total = pack.rounds.reduce((n, r) => n + r.items.length, 0);
  return (
    <div className="libNumbers">
      <span>
        Раунды <b>{pack.rounds.length}</b>
      </span>
      <span>
        Темы <b>{themes}</b>
      </span>
      <span>
        Вопросы <b>{total}</b>
      </span>
    </div>
  );
}
function Cover({ item }: { item: Card }) {
  const [failed, set] = useState(false);
  return (
    <div className="libCover">
      {item.cover && !failed ? (
        <img src={item.cover} alt="" onError={() => set(true)} />
      ) : (
        <ImageIcon />
      )}
    </div>
  );
}
function Catalogue({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [compact, toggle] = useState(
    () => load<boolean>("compact")[0] ?? false,
  );
  const [minutes, setMinutes] = useState(0),
    [rounds, setRounds] = useState(0),
    [media, setMedia] = useState(""),
    [blind, setBlind] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const [sort, order] = useState("name");
  const [cards, update] = useState<Card[]>([]),
    [query, search] = useState(""),
    [tab, filter] = useState(0),
    [refresh, scan] = useState(0),
    [busy, status] = useState("Сканирование…"),
    [error, fail] = useState(""),
    [detail, setDetail] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const scrollY = useRef(0);
  function show(id: string) {
    if (!detail && id) {
      scrollY.current = listRef.current?.scrollTop || 0;
      opener.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
    setDetail(id);
  }
  useLayoutEffect(() => {
    if (!detail && listRef.current) {
      listRef.current.scrollTop = scrollY.current;
      opener.current?.focus({ preventScroll: true });
      opener.current = null;
    }
    if (detail)
      dialog.current
        ?.querySelector<HTMLButtonElement>("[data-a=libraryPick]")
        ?.focus({ preventScroll: true });
  }, [detail]);
  const [stars, setStars] = useState(() => load<string>("stars")),
    [history] = useState(() => load<Played>("plays"));
  const task = useRef<AbortController | null>(null);
  const files = useRef<{ id: string; file: File } | null>(null);
  const [working, work] = useState(false);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => {
      task.current?.abort();
      modal.close();
    };
  }, []);
  useEffect(() => {
    const ctrl = new AbortController(),
      urls: string[] = [];
    const signal = ctrl.signal;
    files.current = null;
    update([]);
    status("Сканирование…");
    fail("");
    void (async () => {
      try {
        const list: LibraryEntry[] = await (
          await libraryFetch({}, signal)
        ).json();
        if (signal.aborted) return;
        let n = 0;
        for (let i = 0; i < list.length; i += 3) {
          status("Чтение пакетов · " + n + " / " + list.length);
          await Promise.all(
            list.slice(i, i + 3).map(async (e) => {
              const item = await inspect(e, signal);
              if (signal.aborted) {
                if (item.cover) URL.revokeObjectURL(item.cover);
                return;
              }
              if (item.cover) urls.push(item.cover);
              n++;
              update((old) => [...old, item]);
            }),
          );
          if (signal.aborted) return;
        }
      } catch (e) {
        if (!signal.aborted) fail(asText(e));
      } finally {
        if (!signal.aborted) status("");
      }
    })();
    return () => {
      ctrl.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [refresh]);
  function plays(c: Card) {
    return history.filter((p) =>
      p.id ? p.id === c.entry.id : p.name === c.meta?.pack.name,
    );
  }
  const needle = query.trim().toLocaleLowerCase("ru");
  const visible = cards
    .filter((c) => {
      if (
        (tab === 1 && !stars.includes(c.entry.id)) ||
        (tab === 2 && !plays(c).length) ||
        (tab === 3 && plays(c).length)
      )
        return false;
      const pack = c.meta?.pack;
      if (minutes && (!pack || duration(pack) > minutes)) return false;
      if (rounds && pack?.rounds.length !== rounds) return false;
      if (
        media &&
        (!pack ||
          !pack.rounds.some((r) =>
            r.items.some((q) =>
              [...q.front, ...q.back].some(
                (p) =>
                  p.type === media || (media === "audio" && p.type === "voice"),
              ),
            ),
          ))
      )
        return false;
      if (!needle) return true;
      const m = c.meta;
      return [
        c.entry.name,
        m?.pack.name,
        m?.author,
        m?.description,
        ...(m?.tags || []),
        ...(m?.pack.rounds.flatMap((r) => [
          r.name,
          ...r.items.map((q) => q.theme),
        ]) || []),
      ].some((t) => t?.toLocaleLowerCase("ru").includes(needle));
    })
    .sort((a, b) =>
      tab === 2 || sort === "played"
        ? (plays(b)[0]?.at || 0) - (plays(a)[0]?.at || 0)
        : sort === "date"
          ? Number(b.entry.revision.split("-")[1]) -
            Number(a.entry.revision.split("-")[1])
          : sort === "count"
            ? questions(b) - questions(a)
            : (a.meta?.pack.name || a.entry.name).localeCompare(
                b.meta?.pack.name || b.entry.name,
                "ru",
                { numeric: true },
              ),
    );
  const valid = visible.filter((c) => c.meta);
  const current = cards.find((c) => c.entry.id === detail);
  async function run(item: Card, test = false) {
    if (working || !item.meta) return;
    const ctrl = new AbortController();
    task.current = ctrl;
    const signal = ctrl.signal;
    work(true);
    fail("");
    status("Загрузка пакета…");
    try {
      const e = item.entry;
      if (files.current?.id !== e.id) {
        const blob = await (await libraryFetch(params(e), signal)).blob();
        signal.throwIfAborted();
        if (blob.size !== e.size) throw Error("Файл загружен не полностью");
        files.current = {
          id: e.id,
          file: new File([blob], e.name.split("/").pop()!, {
            type: "application/octet-stream",
            lastModified: Number(e.revision.split("-")[1]),
          }),
        };
      }
      const file = files.current.file;
      if (test) {
        const result = await verify(file, signal, status);
        signal.throwIfAborted();
        update((old) =>
          old.map((c) =>
            c === item ? { ...c, result, checkedAt: Date.now() } : c,
          ),
        );
      } else {
        status("Подготовка игры…");
        const ok = await prepare(file);
        if (!ok) throw Error(useGame.getState().error || "Пакет не загружен");
        const pack = useGame.getState().pack;
        if (pack) {
          selected.set(pack, e.id);
          if (item.missing?.length || item.result?.length)
            mediaStatus.set(pack, "Проблемы с медиа");
          else if (item.result)
            mediaStatus.set(
              pack,
              "Медиа проверены · " +
                new Date(item.checkedAt!).toLocaleString("ru-RU"),
            );
        }
        close();
      }
    } catch (e) {
      if (!signal.aborted) fail(asText(e));
    } finally {
      work(false);
      status("");
    }
  }
  function favorite(id: string) {
    const yes = stars.includes(id);
    return (
      <button
        className="libStar"
        aria-pressed={yes}
        aria-label={yes ? "Убрать из избранного" : "В избранное"}
        onClick={() => {
          const next = yes ? stars.filter((x) => x !== id) : [...stars, id];
          setStars(next);
          save("stars", next);
        }}
      >
        <Star fill={yes ? "currentColor" : "none"} />
      </button>
    );
  }
  function choose(c: Card) {
    return (
      <button
        className="hot"
        disabled={working || !c.meta}
        data-a="libraryPick"
        onClick={() => run(c)}
      >
        Выбрать
      </button>
    );
  }
  return (
    <dialog
      ref={dialog}
      className={"libDialog" + (current ? " showing" : "")}
      aria-label="Библиотека пакетов"
      onCancel={(e) => {
        e.preventDefault();
        if (current && !working) {
          show("");
          fail("");
        } else close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="libBar">
        {current && (
          <button
            aria-label="К списку"
            disabled={working}
            onClick={() => {
              show("");
              fail("");
            }}
          >
            <ChevronLeft />
          </button>
        )}
        <h2>{current ? "Обзор пакета" : "Библиотека"}</h2>
        {!current && (
          <button
            disabled={working}
            title="Обновить список"
            aria-label="Обновить список"
            onClick={() => scan(refresh + 1)}
          >
            <RefreshCw />
          </button>
        )}
        <button aria-label="Закрыть библиотеку" onClick={close}>
          <X />
        </button>
      </div>
      <>
        <div className="libBar libTools" inert={working}>
          <label className="libSearch">
            <Search />
            <input
              autoFocus
              type="search"
              aria-label="Поиск по библиотеке"
              placeholder="Название, тема или автор"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                scrollY.current = 0;
                show("");
              }}
            />
          </label>
          <button
            disabled={!valid.length || !!busy}
            onClick={() =>
              show(valid[Math.floor(Math.random() * valid.length)].entry.id)
            }
          >
            <Shuffle /> Случайный
          </button>
        </div>
        <div className="libFilters" inert={working}>
          {["Все", "Избранные", "Сыгранные", "Новые"].map((label, i) => (
            <button
              key={i}
              aria-pressed={i === tab}
              onClick={() => {
                filter(i);
                scrollY.current = 0;
                show("");
              }}
            >
              {label}
            </button>
          ))}
          <select
            aria-label="Сортировка"
            value={tab === 2 ? "played" : sort}
            disabled={tab === 2}
            onChange={(e) => order(e.target.value)}
          >
            <option value="name">По названию</option>
            <option value="date">По дате файла</option>
            <option value="count">По числу вопросов</option>
            <option value="played">По дате игры</option>
          </select>
          <button
            type="button"
            aria-label={compact ? "Плитки" : "Список"}
            title={compact ? "Плитки" : "Список"}
            onClick={() => {
              toggle(!compact);
              save("compact", [!compact]);
            }}
          >
            {compact ? <LayoutGrid /> : <List />}
          </button>
          <select
            aria-label="Продолжительность по минуте на вопрос"
            value={minutes}
            onChange={(e) => {
              setMinutes(+e.target.value);
              show("");
            }}
          >
            <option value={0}>Любое время</option>
            {[30, 60, 90, 120, 180].map((n) => (
              <option value={n} key={n}>
                До {n} мин
              </option>
            ))}
          </select>
          <select
            aria-label="Количество раундов"
            value={rounds}
            onChange={(e) => {
              setRounds(+e.target.value);
              show("");
            }}
          >
            <option value={0}>Все раунды</option>
            {[
              ...new Set(
                cards.flatMap((c) =>
                  c.meta ? [c.meta.pack.rounds.length] : [],
                ),
              ),
            ]
              .sort((a, b) => a - b)
              .map((n) => (
                <option value={n} key={n}>
                  Раундов · {n}
                </option>
              ))}
          </select>
          <select
            aria-label="Тип медиа"
            value={media}
            onChange={(e) => {
              setMedia(e.target.value);
              show("");
            }}
          >
            <option value="">Все медиа</option>
            <option value="image">Фото</option>
            <option value="audio">Аудио</option>
            <option value="video">Видео</option>
          </select>
          <small>
            {visible.length} / {cards.length}
          </small>
        </div>
      </>
      {busy && <div role="status">{busy}</div>}
      {error && <div role="alert">{error}</div>}
      <div className="libBody">
        <div className="libScroll" ref={listRef}>
          <div className={"libGrid" + (compact ? " libList" : "")}>
            {!busy && !error && !visible.length && (
              <p>
                {cards.length
                  ? "Подходящих пакетов нет. Измените поиск или фильтр."
                  : "Положите файлы .siq в папку «паки» рядом с папкой client и обновите список."}
              </p>
            )}
            {visible.map((c) => (
              <article key={c.entry.id} data-selected={c === current}>
                <button
                  className="libOpen"
                  data-a="libraryPreview"
                  aria-expanded={c === current}
                  disabled={!c.meta || working}
                  onClick={() => show(c.entry.id)}
                >
                  <Cover item={c} />
                  <strong>{c.meta?.pack.name || c.entry.name}</strong>
                  <small>
                    {[c.meta?.author, c.meta?.date].filter(Boolean).join(" · ")}
                  </small>
                </button>
                {c.meta && !compact && stats(c.meta.pack)}
                {c.error && <p>{c.error}</p>}
                {tab === 2 && (
                  <small>
                    Последний запуск ·{" "}
                    {new Date(plays(c)[0].at).toLocaleDateString("ru-RU")}
                  </small>
                )}
                {c.meta && (
                  <div className="libBar">
                    {favorite(c.entry.id)}
                    <small>
                      {plays(c).length ? "Уже играли" : "Новый"}
                      {compact && " · " + questions(c) + " вопр."}
                    </small>
                    {(!!c.result?.length || !!c.missing?.length) && (
                      <small className="libBad">Проблемы с медиа</small>
                    )}
                    {c.result?.length === 0 && <small>Медиа проверены</small>}
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
        {current?.meta && (
          <div className="libScroll libDrawer" key={detail}>
            <div className="libDetails">
              <div className="libBar libActions">
                {favorite(current.entry.id)}
                {choose(current)}
                <button
                  disabled={!!busy}
                  data-a="libraryCheck"
                  onClick={() => run(current, true)}
                >
                  <ScanLine /> Проверить медиа
                </button>
              </div>
              <div className="libProfile">
                <Cover item={current} />
                <div>
                  <h3>{current.meta.pack.name}</h3>
                  <p>
                    {[current.meta.author, current.meta.date]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <small>
                    {current.entry.name} ·{" "}
                    {(current.entry.size / 1048576).toFixed(1)} МБ
                  </small>
                  {stats(current.meta.pack)}
                  <Overview pack={current.meta.pack} />
                </div>
              </div>
              {current.meta.description && <p>{current.meta.description}</p>}
              <small>{current.meta.tags.join(" · ")}</small>
              {current.checkedAt && (
                <small>
                  Проверено ·{" "}
                  {new Date(current.checkedAt).toLocaleString("ru-RU")}
                </small>
              )}
              <div className="libReport">
                {current.result ? (
                  current.result.length ? (
                    <>
                      <b>Не открылись · {current.result.length}</b>
                      {current.result.map((x) => (
                        <div key={x}>{x}</div>
                      ))}
                    </>
                  ) : (
                    <b>
                      <Check /> Медиа проверены · {current.meta.media.size}
                    </b>
                  )
                ) : current.missing?.length ? (
                  <>
                    <b>Не найдены · {current.missing.length}</b>
                    {current.missing.map((x) => (
                      <div key={x}>{x}</div>
                    ))}
                  </>
                ) : (
                  <span>Всего вложений · {current.meta.media.size}</span>
                )}
              </div>
              {!!plays(current).length && (
                <details>
                  <summary>История запусков · {plays(current).length}</summary>
                  {plays(current).map((p) => (
                    <div key={p.at}>
                      {new Date(p.at).toLocaleString("ru-RU")}
                    </div>
                  ))}
                </details>
              )}
              <label className="hideTopics">
                <input
                  type="checkbox"
                  checked={blind}
                  onChange={(e) => setBlind(e.target.checked)}
                />{" "}
                Скрыть темы и ответы
              </label>
              {!blind &&
                current.meta.pack.rounds.map((r, i) => (
                  <details key={i}>
                    <summary>
                      {r.name} · {r.items.length}
                    </summary>
                    {r.items.map((q, k) => (
                      <details key={k}>
                        <summary>
                          {q.theme} · {q.price}
                        </summary>
                        <p>{q.front.map((p) => p.s || p.ref).join(" ")}</p>
                        <b>
                          {q.point
                            ? "Точка на изображении"
                            : q.back.map((p) => p.s || p.ref).join(" ")}
                        </b>
                      </details>
                    ))}
                  </details>
                ))}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
export function Library() {
  const [open, set] = useState(false);
  const loading = useGame((x) => x.loading);
  return (
    <>
      <button
        type="button"
        disabled={loading}
        data-a="library"
        onClick={() => set(true)}
      >
        <LibraryBig /> Библиотека
      </button>
      {open &&
        createPortal(<Catalogue close={() => set(false)} />, document.body)}
    </>
  );
}

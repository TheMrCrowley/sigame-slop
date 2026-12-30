import { shortName } from "./shortName";
import { useEffect, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { ArrowRight, Eye } from "lucide-react";
import { Button } from "./ui/button";
import { recent, forget, resume } from "./recent";
import { act, code, enter, prepare, screen, report, useGame } from "./store";
import type { View } from "./model";

import "./entry.css";
import "./preflight.css";
export function Home() {
  const [seats, refresh] = useState(recent);
  const [room, setRoom] = useState(code);
  const invitation = !!code && /^[A-F0-9]{6}$/.test(code);
  const players = seats.filter((s) => s.label !== "Ведущий" && !s.pinned);
  const returning = players.find((s) => s.code === room);
  const [name, setName] = useState(returning?.label || players[0]?.label || "");
  const [other, setOther] = useState(false);
  const resumeSeat = !other && returning;
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState("");
  const [roomState, show] = useState<{
    code: string;
    players?: number;
    status?: string;
    pack?: string;
    error?: string;
  }>();
  const error = useGame((s) => s.error);
  const valid = /^[A-F0-9]{6}$/.test(room);
  const info = roomState?.code === room ? roomState : undefined;
  useEffect(() => {
    if (!valid) return;
    const ctrl = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const res = await fetch("/invite?c=" + room, { signal: ctrl.signal });
          const data = await res.json();
          if (!ctrl.signal.aborted)
            show({
              code: room,
              ...(res.ok
                ? {
                    players: data.players,
                    status: data.status,
                    pack: data.pack,
                  }
                : { error: data.error || "Комната не найдена" }),
            });
        } catch {
          if (!ctrl.signal.aborted)
            show({
              code: room,
              error: "Не удалось проверить комнату. Проверьте подключение.",
            });
        }
      },
      invitation ? 0 : 160,
    );
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [room, valid, invitation]);
  async function connect(role: "join" | "watch") {
    if (busy) return;
    if (role === "join" && resumeSeat) {
      setBusy(true);
      try {
        await resume(resumeSeat);
      } catch (e) {
        report(e);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!valid) {
      setInvalid("Введите код из шести символов");
      document.getElementById("code")?.focus();
      return;
    }
    if (role === "join" && !name.trim()) {
      setInvalid("Введите имя игрока");
      document.getElementById("name")?.focus();
      return;
    }
    setInvalid("");
    setBusy(true);
    try {
      if (info?.players === undefined) {
        const res = await fetch("/invite?c=" + room);
        const data = await res.json();
        if (!res.ok) {
          show({ code: room, error: data.error || "Комната не найдена" });
          return;
        }
        show({
          code: room,
          players: data.players,
          status: data.status,
          pack: data.pack,
        });
      }
      await enter(role, room, name);
    } catch {
      setInvalid("Не удалось подключиться. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={"entry " + (invitation ? "invited" : "")}>
      {!invitation && (
        <div className="entryIntro">
          <h1>
            Кто нажмёт <span>первым?</span>
          </h1>
          <p>Домашняя викторина для компании до 16 человек.</p>
          <Button data-a="create" onClick={() => enter("create", "", "")}>
            Создать комнату <ArrowRight />
          </Button>
        </div>
      )}
      <form
        className="panel stack entryForm"
        onSubmit={(e) => {
          e.preventDefault();
          void connect("join");
        }}
      >
        {invitation ? (
          <div className="entryTitle">
            <h2>
              Комната <b>{code}</b>
            </h2>
          </div>
        ) : (
          <>
            <h2>Войти в комнату</h2>
            <label>
              Код комнаты
              <input
                id="code"
                autoComplete="off"
                placeholder="Например, 7A58BC"
                autoCapitalize="characters"
                maxLength={6}
                value={room}
                onChange={(e) => {
                  setOther(false);
                  setRoom(e.target.value.trim().toUpperCase());
                  setInvalid("");
                }}
              />
            </label>
          </>
        )}
        {valid && (
          <small role="status">
            {info?.error ||
              (info?.players === undefined ? (
                "Проверяем комнату…"
              ) : (
                <>
                  {info.status} · Игроков {info.players} / 16
                  {info.pack && (
                    <strong className="invitePack">{info.pack}</strong>
                  )}
                </>
              ))}
          </small>
        )}
        {resumeSeat ? (
          <button
            type="submit"
            disabled={busy}
            className="entryResume hot"
            data-a="resumeSeat"
          >
            Вернуться как {returning.label}
            <ArrowRight />
          </button>
        ) : (
          <label>
            Ваше имя
            <input
              id="name"
              autoComplete="nickname"
              autoFocus={other || (invitation && !returning)}
              maxLength={24}
              placeholder="Для зрителя необязательно"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setInvalid("");
              }}
            />
          </label>
        )}
        {(invalid || error) && <small role="alert">{invalid || error}</small>}
        <div className="entryRoles">
          <>
            {resumeSeat ? (
              <Button
                type="button"
                data-a="anotherName"
                disabled={busy}
                onClick={() => {
                  setName("");
                  setOther(true);
                }}
              >
                Другое имя
              </Button>
            ) : (
              <Button
                type="submit"
                data-a="join"
                disabled={busy}
                className="hot"
              >
                Войти в игру
              </Button>
            )}
          </>
          <Button
            data-a="watch"
            type="button"
            disabled={busy}
            onClick={() => connect("watch")}
          >
            <Eye />
            Наблюдать
          </Button>
        </div>
        {invitation && <a href="/">Войти в другую комнату</a>}
      </form>
      {!invitation && seats.length > 0 && (
        <details className="panel recent">
          <summary>Вернуться в комнату · {seats.length}</summary>
          <small>
            Доступ сохранён в этом браузере. На общем устройстве удалите его
            после игры.
          </small>
          {seats.map((v) => (
            <div key={v.key} className="row">
              <button
                data-a="resumeSeat"
                onClick={() => resume(v).catch(report)}
              >
                {v.code} · {v.label} {v.pinned ? "· сохранения" : ""}
              </button>
              <button
                onClick={() => {
                  if (
                    confirm(
                      "Забыть вход в комнату " +
                        v.code +
                        " на этом устройстве? Для ведущего это может закрыть доступ к сохранениям.",
                    )
                  ) {
                    forget(v);
                    refresh(recent());
                    if (v.label === name) setName("");
                  }
                }}
              >
                Забыть
              </button>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
export function Invite({ s }: { s: View }) {
  const key = "invite:" + code;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const origins = local
    ? s.lan
        .map(
          (ip) => "http://" + ip + (location.port ? ":" + location.port : ""),
        )
        .sort(
          (a, b) =>
            Number(b.startsWith("http://192.168.")) -
            Number(a.startsWith("http://192.168.")),
        )
    : [location.origin];
  const [origin, select] = useState(() => {
    const prior = localStorage.getItem(key);
    return prior && (screen || origins.includes(prior)) ? prior : origins[0];
  });
  const canvas = useRef<HTMLCanvasElement>(null);
  const url = origin + "/?room=" + code;
  useEffect(() => {
    if (!screen && origin) localStorage.setItem(key, origin);
    function change(e: StorageEvent) {
      if (screen && e.key === key && e.newValue) select(e.newValue);
    }
    window.addEventListener("storage", change);
    return () => window.removeEventListener("storage", change);
  }, [origin, key]);
  useEffect(() => {
    if (!canvas.current || !origin) return;
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    const c = canvas.current,
      n = qr.getModuleCount();
    c.width = c.height = (n + 8) * 10;
    const g = c.getContext("2d")!;
    g.fillStyle = "white";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "black";
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (qr.isDark(y, x)) g.fillRect((x + 4) * 10, (y + 4) * 10, 10, 10);
  }, [url, origin]);
  if (!origin)
    return <p>Проверьте сеть и откройте лобби ведущего в этом браузере.</p>;
  return (
    <div className={screen ? "panel scan" : "invite"}>
      {screen && <h2>Сканируйте камерой телефона</h2>}
      <canvas id="qr" ref={canvas} aria-label="QR-код для входа в комнату" />
      <div className="stack">
        {!screen && (
          <>
            <strong>Войти с телефона</strong>
            <small>
              {local
                ? "Подключитесь к той же сети Wi-Fi и наведите камеру на код."
                : "Наведите камеру на код."}
            </small>
            {origins.length > 1 && (
              <select
                id="network"
                aria-label="Адрес подключения"
                value={origin}
                onChange={(e) => select(e.target.value)}
              >
                {origins.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            )}
          </>
        )}
        <small id="joinUrl">{url}</small>
      </div>
    </div>
  );
}
export function FileInput() {
  return (
    <input
      type="file"
      id="file"
      accept=".siq,.zip"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) void prepare(f);
        e.target.value = "";
      }}
    />
  );
}

export function Lobby({ s }: { s: View }) {
  const me = s.players.find((v) => v.me);
  return (
    <div className="split shared">
      {screen && <Invite s={s} />}
      <div className="panel stack">
        <span className="eyebrow">Код комнаты</span>
        <h1>{code}</h1>
        <h3>Игроки · {s.players.length}/16</h3>
        <div className="roster">
          {s.players.map((v) => (
            <div key={v.name} title={v.name}>
              №{v.seat} · {s.players.length > 6 ? shortName(v.name, 8) : v.name}{" "}
              {v.confirmed || v.local ? "✓" : ""}
            </div>
          ))}
        </div>
        {me && (
          <button className="hot" data-a="ready" onClick={() => act("ready")}>
            {me.confirmed ? "Готов ✓" : "Я готов"}
          </button>
        )}
        <p>Ждём начала игры…</p>
      </div>
    </div>
  );
}

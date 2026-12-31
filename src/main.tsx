import { lazy, Suspense } from "react";
const Host = lazy(() => import("./Host").then((m) => ({ default: m.Host })));
import { Projection } from "./Playback";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import {
  Maximize,
  Minimize,
  Palette,
  Volume2,
  VolumeX,
  TreePine,
} from "lucide-react";
import { MotionConfig } from "motion/react";
import { Lobby, Home } from "./Lobby";
const Television = lazy(() =>
  import("./Television").then((m) => ({ default: m.Television })),
);
import { Game } from "./Game";
import { connect, useGame, report, screen, inRoom, code, sound } from "./store";
import "./style.css";
import "./foundation.css";
import "./winter/winter.css";
import { Audience, KeepAwake } from "./Audience";
import { displayMode } from "./store";

function Fullscreen() {
  const casting = !!useGame((x) => x.display);
  const [full, setFull] = useState(false);
  useEffect(() => {
    let timer: number;
    function wake() {
      document.body.classList.remove("tv-idle");
      clearTimeout(timer);
      if (casting || document.fullscreenElement === document.documentElement)
        timer = window.setTimeout(
          () => document.body.classList.add("tv-idle"),
          2300,
        );
    }
    function update() {
      const on = document.fullscreenElement === document.documentElement;
      setFull(on);
      document.body.classList.toggle("tv-full", on || casting);
      if (on || casting) window.scrollTo(0, 0);
      wake();
    }
    update();
    const events = ["pointermove", "pointerdown", "keydown"];
    events.forEach((name) => document.addEventListener(name, wake));
    document.addEventListener("fullscreenchange", update);
    return () => {
      document.body.classList.remove("tv-full", "tv-idle");
      clearTimeout(timer);
      events.forEach((name) => document.removeEventListener(name, wake));
      document.removeEventListener("fullscreenchange", update);
    };
  }, [casting]);
  const button = (
    <button
      id="fullscreen"
      aria-pressed={full}
      onClick={async () => {
        try {
          if (!full && !useGame.getState().audible && window.AudioContext)
            sound();
          if (full) await document.exitFullscreen();
          else
            await document.documentElement.requestFullscreen({
              navigationUI: "hide",
            });
        } catch {
          report("Попробуйте F11 для полного экрана.");
        }
      }}
    >
      {full ? (
        <>
          <Minimize /> Выйти из полного экрана
        </>
      ) : (
        <>
          <Maximize /> Звук и полный экран
        </>
      )}
    </button>
  );
  if (casting)
    return createPortal(
      <button
        id="fullscreen"
        onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen();
          displayMode(false);
        }}
      >
        <Minimize /> К наблюдению
      </button>,
      document.body,
    );
  return full ? createPortal(button, document.body) : button;
}
function Header() {
  const [tv, setTv] = useState(localStorage.tv === "1");
  useEffect(() => {
    document.body.classList.toggle("tv", tv);
    localStorage.tv = tv ? "1" : "0";
  }, [tv]);
  const audible = useGame((x) => x.audible);
  return (
    <header>
      <a className="inline-flex items-center gap-2" href="/">
        <TreePine />
        ИМПУЛЬС
      </a>
      <div className="flex flex-wrap gap-2">
        <button id="theme" onClick={() => setTv(!tv)}>
          <Palette /> {tv ? "Эфир" : "Студия"}
        </button>
        <button
          id="sound"
          title="Звук на этом устройстве"
          aria-label="Звук на этом устройстве"
          aria-pressed={audible}
          onClick={() => sound()}
        >
          {audible ? <Volume2 /> : <VolumeX />} Звук {audible ? "вкл" : "выкл"}
        </button>
        {screen && <Fullscreen />}
      </div>
    </header>
  );
}
function App() {
  const { view: s, error, online } = useGame();
  useEffect(connect, []);
  const audience = s && !s.host && !screen;
  return (
    <MotionConfig reducedMotion="user">
      {s && !s.host && <KeepAwake />}
      {!audience && <Header />}
      <main>
        {!inRoom ? (
          <Home />
        ) : !s ? (
          <div className="stack">
            <p>{error || "Подключение…"}</p>
            <a href="/">На главную</a>
          </div>
        ) : s.host ? (
          <Suspense fallback={<p>Загрузка пульта…</p>}>
            <Host s={s} />
          </Suspense>
        ) : audience ? (
          <Audience s={s}>
            {s.stage === "lobby" ? (
              <Lobby s={s} />
            ) : (
              <div inert={!!s.paused}>
                <Game s={s} />
              </div>
            )}
          </Audience>
        ) : (
          <>
            {s.stage === "lobby" && (
              <div className="row">
                <p className="eyebrow">
                  {s.name || "Комната"}&#x3000;/&#x3000;{code}
                </p>
              </div>
            )}
            {s.stage === "lobby" ? (
              <Lobby s={s} />
            ) : (
              <>
                <Suspense fallback={<p>Загрузка табло…</p>}>
                  <Television s={s} />
                  <Projection s={s} />
                </Suspense>
              </>
            )}
          </>
        )}
      </main>
      {inRoom && (error || (s && !online)) && (
        <aside role="alert">
          {error || "Соединение прервано. Переподключение…"}
        </aside>
      )}
    </MotionConfig>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

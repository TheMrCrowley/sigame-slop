import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Save, X, Trash2, Undo2 } from "lucide-react";
import type { View } from "./model";
import { act, code, useGame } from "./store";
import "./sessionTools.css";

const stages = {
  lobby: "Лобби",
  board: "Табло",
  special: "Спецвопрос",
  bets: "Ставки",
  play: "Вопрос",
  answer: "Ответ",
  end: "Итоги",
};

export function SessionTools({ s }: { s: View }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [message, notify] = useState("");
  const error = useGame((x) => x.error);
  const saves = s.saves || [];
  async function execute(
    action: "saveGame" | "loadGame" | "deleteGame" | "undo",
    value?: string,
  ) {
    if (busy) return;
    setBusy(true);
    notify("");
    try {
      if (!(await act(action, value))) return;
      if (action === "loadGame") dialog.current?.close();
      else if (action === "saveGame") {
        notify("Игра сохранена");
        setName("");
      } else
        notify(action === "undo" ? "Действие отменено" : "Сохранение удалено");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        title="Сохранения и история отмены"
        aria-label="Сохранения"
        data-a="sessions"
        onClick={() => {
          notify("");
          dialog.current?.showModal();
        }}
      >
        <Save />
        <span>Сохранения</span>
      </button>
      {createPortal(
        <dialog
          className="sessionTools"
          ref={dialog}
          aria-labelledby="saveTitle"
        >
          <div className="row">
            <div>
              <small>
                Комната {code} · {saves.length} из 10
              </small>
              <h2 id="saveTitle">Сохранения</h2>
            </div>
            <button
              aria-label="Закрыть сохранения"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          <p>
            Записи хранятся на компьютере ведущего до удаления. После загрузки
            игра продолжится с паузы.
          </p>
          {s.stage !== "lobby" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void execute("saveGame", name.trim() || s.name);
              }}
            >
              <input
                aria-label="Название сохранения"
                placeholder={s.name || "Название"}
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
                maxLength={60}
              />
              <button
                className="hot"
                data-a="saveGame"
                disabled={busy || saves.length >= 10 || s.pending !== null}
              >
                Сохранить
              </button>
            </form>
          )}
          <div role="status">{error || message}</div>
          {!saves.length && (
            <p>
              {s.stage === "lobby"
                ? "Начните игру, чтобы сохранить партию."
                : "Здесь появятся сохранённые партии."}
            </p>
          )}
          {saves.map((v) => (
            <div className="savedGame" key={v.id}>
              <div>
                <strong>{v.name}</strong>
                <small>
                  {v.pack !== v.name ? v.pack + " · " : ""}
                  {v.round} · {stages[v.stage]}
                </small>
                <small>{new Date(v.at).toLocaleString("ru-RU")}</small>
              </div>
              <button
                data-a="loadGame"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Загрузить «" +
                        v.name +
                        "»? Текущий прогресс и история отмены будут заменены. Отсутствующих игроков заменят локальные участники.",
                    )
                  )
                    void execute("loadGame", v.id);
                }}
              >
                Загрузить
              </button>
              <button
                data-a="deleteGame"
                title="Удалить сохранение"
                aria-label={"Удалить " + v.name}
                disabled={busy}
                onClick={() => {
                  if (confirm("Навсегда удалить сохранение «" + v.name + "»?"))
                    void execute("deleteGame", v.id);
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          {!!s.undoLabels?.length && (
            <details>
              <summary>История отмены · {s.undoLabels.length}</summary>
              <p>
                Действия отменяются с последнего. В игре можно нажать Ctrl+Z.
              </p>
              <button disabled={busy} onClick={() => execute("undo")}>
                <Undo2 /> Отменить · {s.undoLabels[0]}
              </button>
              <ol>
                {s.undoLabels.slice(1).map((label, i) => (
                  <li key={i}>{label}</li>
                ))}
              </ol>
            </details>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}

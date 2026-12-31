import { useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";

type Props = Omit<ComponentProps<"button">, "onClick"> & {
  question?: string;
  initial?: string;
  onAccept: (value: string) => void;
};

export function AskButton({ question, initial, onAccept, ...button }: Props) {
  const [message, setMessage] = useState("");
  return (
    <>
      <button
        type="button"
        {...button}
        onClick={(event) => {
          if (question) {
            event.stopPropagation();
            setMessage(question);
          } else onAccept("");
        }}
      />
      {message &&
        createPortal(
          <dialog
            className="commandSheet actionDialog"
            aria-label={message}
            ref={openDialog}
            onClick={(event) => event.stopPropagation()}
            onClose={() => setMessage("")}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <form
              className="commandList"
              method="dialog"
              onSubmit={(event) => {
                event.preventDefault();
                const value = new FormData(event.currentTarget).get("value");
                event.currentTarget.closest("dialog")?.close();
                if (!button.disabled) onAccept(String(value ?? ""));
              }}
            >
              <strong>{message}</strong>
              {initial !== undefined && (
                <input
                  name="value"
                  aria-label={message}
                  defaultValue={initial}
                  onFocus={(event) => event.currentTarget.select()}
                />
              )}
              <div className="row">
                <button
                  type="button"
                  onClick={(event) =>
                    event.currentTarget.closest("dialog")?.close()
                  }
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="hot"
                  disabled={button.disabled}
                >
                  {initial === undefined ? "Подтвердить" : "Сохранить"}
                </button>
              </div>
            </form>
          </dialog>,
          document.body,
        )}
    </>
  );
}

function openDialog(dialog: HTMLDialogElement | null) {
  if (dialog && !dialog.open) dialog.showModal();
}

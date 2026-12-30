import type { View } from "./model";
import { useState } from "react";
import { Trophy, Download } from "lucide-react";
import { screen } from "./store";
import "./results.css";

const categories = {
  best: "Серия верных ответов",
  fastest: "Самое быстрое нажатие",
  risk: "Самая крупная ставка финала",
  comeback: "Сокращение отрыва",
  bestRound: "Лучший результат за раунд",
  gain: "Крупнейший выигрыш",
};
type Category = keyof typeof categories;
const fields = Object.keys(categories) as Category[];
type Players = View["players"];

function standings(players: Players) {
  const all = [...players].sort((a, b) => b.score - a.score);
  return all.map((v) => ({
    ...v,
    rank: 1 + all.findIndex((other) => other.score === v.score),
  }));
}

function exportScores(players: Players) {
  const rows = [
    [
      "Место",
      "Игрок",
      "Счёт",
      "Верно",
      "Ошибки",
      "Фальстарты",
      ...fields.map((k) => categories[k] + (k === "fastest" ? " (мс)" : "")),
    ],
    ...standings(players).map((v) => [
      v.rank,
      v.name,
      v.score,
      v.stats?.right ?? 0,
      v.stats?.wrong ?? 0,
      v.stats?.early ?? 0,
      ...fields.map((k) => v.stats?.[k] ?? ""),
    ]),
  ];
  const csv = rows
    .map((row) =>
      row
        .map((cell) => {
          if (typeof cell === "number") return String(cell);
          // A nickname is text even when it starts with a spreadsheet operator.
          const text = /^\s*[=@+-]/.test(cell) ? "'" + cell : cell;
          return '"' + text.replaceAll('"', '""') + '"';
        })
        .join(";"),
    )
    .join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
  );
  link.download = "Импульс-" + new Date().toISOString().slice(0, 10) + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function Awards({ players }: { players: Players }) {
  const awards = fields.flatMap((k) => {
    const values = players.flatMap((v) =>
      v.stats?.[k] === undefined ? [] : [v.stats[k]],
    );
    if (!values.length) return [];
    const value = k === "fastest" ? Math.min(...values) : Math.max(...values);
    if ((k === "best" && value < 2) || (k !== "fastest" && value <= 0))
      return [];
    const names = players
      .filter((p) => p.stats?.[k] === value)
      .map((v) => v.name);
    return [
      <div key={k}>
        <small>{categories[k]}</small>
        <b>
          {value}
          {k === "fastest" ? " мс" : ""}
        </b>
        {names.length > 3 && !screen ? (
          <details>
            <summary>Разделили награду · {names.length}</summary>
            {names.join(", ")}
          </details>
        ) : (
          <span>{names.join(", ")}</span>
        )}
      </div>,
    ];
  });
  return awards.length ? (
    <div className="awards">{awards}</div>
  ) : (
    <p>Пока нет результатов для номинаций</p>
  );
}

function Accuracy({ players }: { players: Players }) {
  return (
    <section className="accuracy">
      <h3>Точность ответов</h3>
      {players.map((p) => {
        const right = p.stats?.right ?? 0,
          wrong = p.stats?.wrong ?? 0,
          total = right + wrong;
        const percent = total ? Math.round((right * 100) / total) : 0;
        return (
          <div key={p.name}>
            <strong>{p.name}</strong>
            <span>{total ? right + " из " + total : "Нет ответов"}</span>
            <b>{total ? percent + "%" : "—"}</b>
            <div aria-hidden="true">
              <div style={{ width: percent + "%" }} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function Results({ s }: { s: View }) {
  const [page, setPage] = useState(0);
  const all = standings(s.players);
  const shared = all.filter((p) => p.rank === 1).length > 1;
  const leaders = all.filter((p) => p.rank <= 3);
  const showTable = page === 0 || screen;
  return (
    <section
      className={"finish " + (s.rules?.effects === false ? "quietFinish" : "")}
      aria-label="Итоги игры"
    >
      {!screen && (
        <div className="resultTabs" role="group" aria-label="Разделы итогов">
          {["Итоги", "Номинации", "Статистика"].map((label, index) => (
            <button
              key={label}
              aria-pressed={page === index}
              onClick={() => setPage(index)}
            >
              {label}
            </button>
          ))}
          <button
            className="saveScores"
            title="Сохранить результаты в CSV"
            aria-label="Сохранить результаты в CSV"
            onClick={() => exportScores(s.players)}
          >
            <Download aria-hidden="true" size={18} />
            <span>Сохранить CSV</span>
          </button>
        </div>
      )}
      {showTable && (
        <>
          <div className="victory">
            <Trophy aria-hidden="true" />
            <h2>{shared ? "Первое место разделили" : "Победитель"}</h2>
          </div>
          <div className={"rostrum" + (leaders.length > 4 ? " crowded" : "")}>
            {leaders.map((v) => (
              <div key={v.name} data-rank={v.rank}>
                <small>{v.rank} место</small>
                <strong title={v.name}>{v.name}</strong>
                <b>{v.score}</b>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="finishGrid" key={page}>
        {showTable && (
          <div className="finishList">
            <div className="finishRow legend">
              <span>№</span>
              <span>Игрок</span>
              <span>Верно</span>
              <span>Ошибки</span>
              <span title="Фальстарты">Фальст.</span>
              <span>Счёт</span>
            </div>
            {all.map((v) => (
              <div
                className={"finishRow " + (v.me ? "myScore" : "")}
                key={v.name}
              >
                <span>{v.rank}</span>
                <strong>
                  {v.name}
                  {v.me ? " · вы" : ""}
                </strong>
                <span>{v.stats?.right ?? 0}</span>
                <span>{v.stats?.wrong ?? 0}</span>
                <span>{v.stats?.early ?? 0}</span>
                <b>{v.score}</b>
              </div>
            ))}
          </div>
        )}
        {(page === 1 || screen) && <Awards players={all} />}
        {page === 2 && !screen && <Accuracy players={all} />}
      </div>
    </section>
  );
}

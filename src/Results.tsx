import type { View } from "./model";
import { Trophy } from "lucide-react";
import "./results.css";

export function Results({ s }: { s: View }) {
  const all = [...s.players].sort((a, b) => b.score - a.score);
  const rank = (score: number) => 1 + all.findIndex((p) => p.score === score);
  const winners = all.filter((p) => rank(p.score) === 1);
  const leaders = all.filter((p) => rank(p.score) <= 3);
  const awards = (
    ["best", "fastest", "gain", "risk", "comeback", "bestRound"] as const
  ).flatMap((k) => {
    const values = all.flatMap((p) =>
      p.stats?.[k] === undefined ? [] : [p.stats[k]!],
    );
    if (!values.length) return [];
    const value = k === "fastest" ? Math.min(...values) : Math.max(...values);
    if ((k === "best" && value < 2) || (k !== "fastest" && !value)) return [];
    const names = all.filter((p) => p.stats?.[k] === value).map((p) => p.name);
    if (names.length > 3 || (k === "bestRound" && value <= 0)) return [];
    return [
      <div key={k}>
        <small>
          {
            {
              best: "Серия верных ответов",
              fastest: "Самое быстрое нажатие",
              risk: "Самая крупная ставка финала",
              comeback: "Сокращение отрыва",
              bestRound: "Лучший результат за раунд",
              gain: "Крупнейший выигрыш",
            }[k]
          }
        </small>
        <b>
          {names.join(", ")} · {value}
          {k === "fastest" ? " мс" : ""}
        </b>
      </div>,
    ];
  });
  return (
    <section
      className={"finish " + (s.rules?.effects === false ? "quietFinish" : "")}
      aria-label="Итоги игры"
    >
      <div className="victory">
        <Trophy aria-hidden="true" />
        <h2>{winners.length > 1 ? "Первое место разделили" : "Победитель"}</h2>
      </div>
      {leaders.length <= 4 ? (
        <div className="rostrum">
          {leaders.map((v) => (
            <div key={v.name} data-rank={rank(v.score)}>
              <small>{rank(v.score)} место</small>
              <strong>{v.name}</strong>
              <b>{v.score}</b>
            </div>
          ))}
        </div>
      ) : (
        <h3>{winners.map((v) => v.name).join(" · ")}</h3>
      )}
      <div className="finishGrid">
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
              <span>{rank(v.score)}</span>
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
        {awards.length > 0 && <div className="awards">{awards}</div>}
      </div>
    </section>
  );
}

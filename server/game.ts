import { textLength } from "../src/reading";
import type { Pack, Rules, Part, View } from "../src/model";
import { id, check, type Room } from "./room";
import os from "node:os";
export const lan = Object.values(os.networkInterfaces())
  .flat()
  .filter((a) => a && !a.internal && a.family === "IPv4")
  .map((a) => a!.address);
export type Command =
  | ["join" | "add", string]
  | ["choose" | "buzz" | "decline" | "pass" | "remove", number]
  | ["score" | "assign", { i: number; value: number }]
  | ["wager", { i?: number; value: number }]
  | ["write", { i?: number; value: string }]
  | ["mark", { i: number; ok: boolean }]
  | ["start", Pack & { rules: Rules }]
  | ["pick", { i: number; links: Record<string, string> }]
  | ["judge", boolean]
  | [
      "advance" | "begin" | "resume" | "reveal" | "next" | "reset",
      null | undefined,
    ];
function mustPassSecret(r: Room) {
  return r.players.length > 1 && !!r.q?.secret?.exclude;
}
export function readingTime(r: Room) {
  if (r.final || r.q?.kind || r.rules.manual) return 0;
  const speed = r.rules.readingSpeed;
  if (speed && r.q) {
    const length = r.q.front.reduce((sum, part) => sum + textLength(part), 0);
    if (length) return Math.min(30000, Math.ceil((length * 1000) / speed));
  }
  return r.rules.delay * 1000;
}

export function startQuestionClock(r: Room, now: number) {
  r.readingDuration = readingTime(r);
  r.readyAt = now + r.readingDuration;
  r.until = r.readyAt + questionTime(r);
}

export function questionTime(r: Room) {
  return 1000 * (r.q?.seconds || (r.final ? r.rules.final : r.rules.time));
}
export function update(
  r: Room,
  token: string,
  ...[a, x]: Command
): { token: string } | void {
  const host = token === r.host,
    p = r.players,
    me = p.findIndex((v) => v.token === token),
    stage = r.stage,
    collective = !r.final && r.q?.collective;
  const player = (i: number) => {
    check(Number.isInteger(i) && p[i]);
    return p[i];
  };
  const start = () => {
    r.stage = "play";
    startQuestionClock(r, Date.now());
  };
  const reveal = () => {
    r.stage = "answer";
    r.until = 0;
  };
  const resumeBuzzers = () => {
    r.questionId = id();
    r.turn = null;
    r.readyAt = Date.now();
    r.until = r.readyAt + r.left;
  };
  if (a === "join" || a === "add") {
    check(
      (stage === "lobby" ||
        (r.rules.late && !r.final && !r.q?.collective && stage !== "end")) &&
        p.length < 16,
      "Вход закрыт",
    );
    check(a === "join" || host);
    const name = String(x).trim().slice(0, 24);
    check(name && !p.some((v) => v.name === name), "Введите уникальное имя");
    const key = id();
    const seat = 1 + Math.max(0, ...p.map((v, i) => v.seat ?? i + 1));
    p.push({ name, seat, score: 0, token: key, local: a === "add" });
    return { token: key };
  }
  if (a === "choose") {
    check(
      stage === "board" && me === r.chooser && me >= 0 && r.pending == null,
    );
    const t = r.rounds[r.round],
      q = t.items[x];
    check(!t.final && Number.isInteger(x) && q && !q.used);
    if ([...q.front, ...q.back].some((v) => v.ref)) {
      r.pending = x;
      return;
    }
    return update(r, r.host, "pick", { i: x, links: {} });
  }
  if (a === "buzz" || a === "decline") {
    const i = host ? x : me,
      now = Date.now();
    check(
      stage === "play" &&
        !r.final &&
        !r.q?.collective &&
        r.turn === null &&
        !r.waiting &&
        now < r.until &&
        !player(i).miss,
    );
    const v = player(i);
    check(!v.passed);
    if (a === "decline") {
      check(!r.q?.kind && now >= r.readyAt);
      v.passed = true;
      if (p.every((v) => v.miss || v.passed)) reveal();
      return;
    }
    check((v.lock ?? 0) <= now, "Фальстарт. Дождитесь разблокировки");
    if (now < r.readyAt) {
      v.lock = r.readyAt + r.rules.lockSeconds * 1000;
      return;
    }
    r.left = r.until - now;
    r.until = 0;
    r.turn = i;
    return;
  }
  if (a === "wager" || a === "write") {
    const v = player(host ? (x.i ?? -1) : me);
    check(r.final ? v.score > 0 : a === "write" && collective);
    if (a === "wager") {
      check(
        stage === "bets" &&
          Number.isInteger(x.value) &&
          x.value > 0 &&
          x.value <= v.score,
        "Проверьте размер ставки",
      );
      v.bet = x.value;
    } else {
      check(stage === "play" && Date.now() < r.until);
      const answer = String(x.value).trim().slice(0, 300);
      check(answer);
      v.reply = answer;
    }
    return;
  }
  check(
    host ||
      (a === "next" &&
        stage === "answer" &&
        !r.final &&
        me >= 0 &&
        me === r.chooser),
  );
  switch (a) {
    case "pass":
      check(stage === "board" && r.pending == null);
      player(x);
      r.chooser = x;
      break;
    case "remove":
      check(stage === "lobby");
      player(x);
      p.splice(x, 1);
      break;
    case "score":
      check(Number.isInteger(x.value) && Math.abs(x.value) <= 1e7 && !r.final);
      player(x.i).score = x.value;
      break;
    case "start":
      check(
        stage === "lobby" &&
          p.length &&
          Array.isArray(x.rounds) &&
          x.rounds.length,
      );
      for (const n of [x.rules.time, x.rules.final])
        check(Number.isInteger(n) && n >= 5 && n <= 300);
      check(
        x.rounds.every(
          (t) =>
            t.items?.length &&
            t.items.every(
              (q) =>
                typeof q.theme === "string" &&
                [q.front, q.back].every(
                  (parts) =>
                    Array.isArray(parts) &&
                    parts.every(
                      (v) =>
                        v &&
                        typeof v === "object" &&
                        (v.choice == null || typeof v.choice === "string") &&
                        (!v.s || typeof v.s === "string"),
                    ),
                ) &&
                Number.isFinite(+q.price),
            ),
        ),
      );
      x.rules.delay ??= 3;
      x.rules.lockSeconds ??= 2;
      check(
        Number.isInteger(x.rules.lockSeconds) &&
          x.rules.lockSeconds >= 0 &&
          x.rules.lockSeconds <= 30,
        "Блокировка после фальстарта — от 0 до 30 целых секунд",
      );
      check(
        Number.isInteger(x.rules.delay) &&
          x.rules.delay >= 0 &&
          x.rules.delay <= 30,
        "Задержка от 0 до 30 секунд",
      );
      Object.assign(r, {
        chooser: 0,
        pending: null,
        rounds: x.rounds,
        rules: x.rules,
        sourceKey: x.sourceKey,
        name: x.name,
        round: 0,
        stage: "board",
      });
      break;
    case "advance":
      check(stage === "board" && r.pending == null);
      if (++r.round >= r.rounds.length) r.stage = "end";
      break;
    case "pick": {
      check(stage === "board");
      check(r.pending == null || r.pending === x.i);
      r.pending = null;
      const links = x.links;
      const t = r.rounds[r.round],
        q = t.items[x.i];
      check(Number.isInteger(x.i) && q && !q.used);
      const final = !!t.final;
      check(
        !final || p.some((v) => v.score > 0),
        "Для финала нужен положительный счёт",
      );
      for (const v of p) {
        v.miss = false;
        delete v.passed;
        v.lock = 0;
        delete v.bet;
        delete v.reply;
        delete v.result;
      }
      Object.assign(r, {
        questionId: id(),
        q,
        final,
        turn: null,
        cost: +q.price,
        until: 0,
      });
      q.used = true;
      for (const part of [...q.front, ...q.back])
        if (part.ref) part.url = links[String(part.ref)];
      if (q.secret) {
        const prices = t.items
          .map((item) => Number(item.price))
          .filter((n) => n > 0);
        const secret = q.secret;
        if (!secret.max && prices.length) {
          secret.min = Math.min(...prices);
          secret.max = Math.max(...prices);
          secret.step = secret.min;
        }
        r.cost = secret.max || r.cost;
      }
      if (final) r.stage = "bets";
      else if (q.collective) start();
      else if (q.noRisk) {
        r.turn = r.chooser;
        r.cost *= 2;
        start();
      } else if (q.kind) r.stage = "special";
      else start();
      break;
    }
    case "assign":
      check(
        stage === "special" &&
          Number.isInteger(x.value) &&
          x.value > 0 &&
          x.value <= 1e7,
      );
      player(x.i);
      if (r.q?.secret) {
        const { min, max, step } = r.q.secret;
        check(
          !mustPassSecret(r) || x.i !== r.chooser,
          "Передайте другому игроку",
        );
        check(
          !max ||
            (x.value >= min &&
              x.value <= max &&
              (!step ||
                x.value === min ||
                x.value === max ||
                (x.value - (min === 1 ? 0 : min)) % step === 0)),
          "Недопустимая цена",
        );
      }
      r.cost = x.value;
      r.turn = x.i;
      start();
      break;
    case "begin":
      check(stage === "bets" && p.every((v) => v.score <= 0 || v.bet));
      start();
      break;
    case "judge": {
      check(stage === "play" && !r.final && r.turn !== null);
      const v = player(r.turn);
      if (x) {
        v.score += r.cost;
        r.chooser = r.turn;
      } else {
        v.miss = true;
        if (r.rules.penalty && !r.q?.noRisk) v.score -= r.cost;
      }
      if (x || r.q?.kind || p.every((v) => v.miss || v.passed)) reveal();
      else resumeBuzzers();
      break;
    }
    case "resume":
      check(stage === "play" && !r.final && !r.q?.kind && r.turn !== null);
      resumeBuzzers();
      break;
    case "reveal":
      check(stage === "play" && (r.final || r.turn === null || r.q?.kind));
      reveal();
      break;
    case "mark": {
      const v = player(x.i);
      check(
        stage === "answer" && ((r.final && v.bet) || collective) && !v.result,
      );
      v.result = x.ok ? 1 : -1;
      if (collective) {
        if (x.ok || r.rules.penalty) v.score += v.result * r.cost;
      } else v.score += v.result * v.bet!;
      break;
    }
    case "next":
      check(
        stage === "answer" &&
          (!collective || p.every((v) => v.result)) &&
          (!r.final || p.every((v) => !v.bet || v.result)),
      );
      for (const v of p) {
        v.miss = false;
        delete v.passed;
        v.lock = 0;
      }
      if (collective)
        for (const v of p) {
          delete v.reply;
          delete v.result;
        }
      r.stage = r.final ? "end" : "board";
      r.q = null;
      r.turn = null;
      r.final = false;
      // Keep current media available for undo until the board changes.
      break;
    case "reset":
      check(stage !== "lobby");
      Object.assign(r, {
        q: null,
        pending: null,
        turn: null,
        questionId: undefined,
        paused: 0,
        waiting: false,
        deadline: 0,
        duration: 0,
        readyAt: 0,
        until: 0,
        left: 0,
        cost: 0,
        final: false,
        quiet: false,
        chooser: 0,
      });
      r.rounds = [];
      r.stage = "lobby";
      r.name = "";
      r.sourceKey = undefined;
      for (const v of p)
        Object.assign(v, {
          score: 0,
          lock: 0,
          miss: false,
          passed: false,
          bet: null,
          result: null,
          reply: null,
        });
      break;
    default:
      check(false);
  }
}
export function state(r: Room, k: string): View {
  const host = k === r.host,
    t = r.rounds?.[r.round],
    open = r.stage === "answer",
    q = r.q,
    collective = r.final ? undefined : q?.collective;
  const safe = (parts: Part[]) =>
    parts.map((v) =>
      v.ref ? { ref: true, url: v.url, type: v.type, choice: v.choice } : v,
    );
  return {
    feed: host ? undefined : r.feed,
    pickedBy: r.pickedBy,
    paused: r.paused,
    waiting: r.waiting,
    deadline: r.deadline,
    duration: r.duration,
    playback: r.playback,
    quiet: r.quiet,
    removed: r.removed?.[k],
    rules: r.rules,
    ...(host
      ? {
          events: r.events,
          undo: r.undo?.label,
          undoLabels: r.undo
            ? [
                r.undo.label,
                ...(r.undoStack || []).map((u) => u.label).reverse(),
              ]
            : [],
          sourceKey: r.sourceKey,
          saves: r.saves || [],
          count: t?.items.filter((i) => i.used).length,
          total: t?.items.length,
          roundCount: r.rounds.length,
        }
      : {}),
    chooser: r.chooser,
    pending: r.pending,
    readyAt: r.readyAt,
    readingDuration: r.readingDuration,
    questionId: r.questionId,
    rev: r.rev,
    host,
    lan: host ? lan : [],
    stage: r.stage,
    name: r.name,
    round: t?.name,
    final: r.final,
    turn: r.turn,
    until: r.until,
    now: Date.now(),
    cost:
      !host && r.stage === "special" && q?.secret && !q.secret.publicPrice
        ? 0
        : r.cost,
    roundIndex: r.round,
    needsMedia: t?.items.some((q) =>
      [...q.front, ...q.back].some((a) => a.ref),
    ),
    board:
      r.stage === "board"
        ? t.items.map(({ theme, price, used }) => ({
            theme,
            price,
            used,
            final: t.final,
          }))
        : null,
    question: q && {
      ...(host
        ? {
            hostNote: q.hostNote,
            answers: q.answers,
            comment: q.comment,
            sources: q.sources,
          }
        : {}),
      ...(host || open ? { point: q.point } : {}),
      collective,
      answerMode: q.collective,
      noRisk: q.noRisk,
      mustPassSecret: r.stage === "special" ? mustPassSecret(r) : undefined,
      ...(host ? { secret: q.secret, deviation: q.deviation } : {}),
      theme:
        (host || r.stage !== "special" ? q.secret?.theme : undefined) ||
        q.theme,
      kind: q.kind,
      front: host || ["play", "answer"].includes(r.stage) ? safe(q.front) : [],
      back:
        host || open
          ? [
              ...safe(q.back),
              ...(!host && q.comment
                ? [{ s: "Комментарий — " + q.comment }]
                : []),
            ]
          : [],
    },
    players: r.players.map(
      (
        {
          token,
          seat,
          stats,
          delta,
          verdict,
          buzzOrder,
          name,
          confirmed,
          local,
          score,
          miss,
          passed,
          lock,
          bet,
          reply,
          result,
        },
        i,
      ) => ({
        seat: seat ?? i + 1,
        stats,
        delta,
        verdict,
        buzzOrder,
        name,
        confirmed,
        local,
        score,
        miss,
        passed,
        lock,
        result,
        me: k === token,
        ready: !!bet || !!collective,
        written: !!reply,
        ...(host ||
        (open &&
          ((!r.final && !q?.collective) ||
            result ||
            (r.final && r.rules.revealTogether))) ||
        token === k
          ? { bet, reply }
          : {}),
      }),
    ),
  };
}

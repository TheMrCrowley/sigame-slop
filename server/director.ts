import { readingSpeeds } from "../src/reading";
import type { Action, Rules, Playback } from "../src/model";
import {
  type Command,
  update,
  questionTime,
  readingTime,
  startQuestionClock,
} from "./game";
import { id, check, reconcileSeats, type Room, type UndoStep } from "./room";

export function record(r: Room, text: string) {
  r.events = [{ at: Date.now(), text }, ...(r.events || [])].slice(0, 150);
}
function publish(r: Room, text: string) {
  r.feed = [{ at: Date.now(), text }, ...(r.feed || [])].slice(0, 150);
}
function validate(rules: Rules) {
  if (rules.readingSpeed !== undefined && rules.readingSpeed !== 0)
    check(
      readingSpeeds.includes(rules.readingSpeed),
      "Недопустимая скорость чтения",
    );
  for (const n of [rules.mediaLevel, rules.cueLevel])
    if (n !== undefined) check(Number.isFinite(n) && n >= 0 && n <= 100);
  if (rules.rewind !== undefined) check([-1, 0, 2, 5].includes(rules.rewind));
  for (const n of [rules.respond, rules.choice, rules.stake, rules.display])
    if (n !== undefined)
      check(
        Number.isInteger(n) && n >= 0 && n <= 300,
        "Таймер должен быть от 0 до 300 секунд",
      );
  for (const n of [rules.time, rules.final])
    check(Number.isInteger(n) && n >= 5 && n <= 300);
  for (const n of [rules.delay, rules.lockSeconds])
    check(Number.isInteger(n) && n >= 0 && n <= 30);
}
function shift(r: Room, ms: number) {
  if (r.until) r.until += ms;
  if (r.readyAt) r.readyAt += ms;
  if (r.deadline) r.deadline += ms;
  for (const p of r.players) if (p.lock) p.lock += ms;
  if (r.playback) r.playback.at += ms;
}
// Undo shares the current pack. Only played flags, the current question and
// its media links change while that pack is active.
export function capture(r: Room, manual = false) {
  const {
    media,
    undo,
    undoStack,
    events,
    rev,
    last,
    saves,
    rounds,
    host,
    ...rest
  } = r;
  const files = [
    ...new Set(
      [...(r.q?.front ?? []), ...(r.q?.back ?? [])].flatMap((p) =>
        p.url && media.has(p.url) ? [p.url] : [],
      ),
    ),
  ];
  const snapshot = JSON.stringify(
    manual
      ? { ...rest, rounds, events }
      : { ...rest, used: rounds.map((t) => t.items.map((q) => !!q.used)) },
  );
  return { at: Date.now(), snapshot, files };
}
function remember(r: Room, step: UndoStep) {
  const stack = (r.undoStack ??= []);
  if (r.undo) stack.push(r.undo);
  r.undo = step;
  let size = step.snapshot.length;
  for (let i = stack.length - 1; i >= 0; i--) {
    size += stack[i].snapshot.length;
    if (size > 8_000_000 || stack.length - i >= 20) {
      stack.splice(0, i + 1);
      break;
    }
  }
}
export function recover(r: Room, step: UndoStep, manual = false) {
  const { used, host, removed, ...restored } = JSON.parse(step.snapshot);
  const now = Date.now();
  if (manual) {
    // Never bring a removed credential back. Lost seats can be played locally.
    const current = new Map(r.players.map((v) => [v.token, v]));
    const players: Room["players"] = restored.players;
    for (const p of players) {
      if (!current.delete(p.token)) {
        p.token = id();
        p.local = true;
      }
    }
    check(
      players.length + current.size <= 16,
      "Вместе с новыми игроками будет больше 16 участников",
    );
    for (const v of current.values())
      players.push({
        name: v.name,
        seat: v.seat,
        local: v.local,
        token: v.token,
        score: 0,
      });
    const names = new Set<string>();
    for (const v of players) {
      let name = v.name,
        n = 2;
      while (names.has(name)) name = v.name.slice(0, 20) + " " + n++;
      names.add(name);
      v.name = name;
    }
    r.undo = undefined;
    r.undoStack = [];
  } else if (used) {
    r.rounds.forEach((t, i) =>
      t.items.forEach((q, j) => {
        q.used = used[i][j];
      }),
    );
  }
  Object.assign(
    r,
    {
      sourceKey: undefined,
      feed: [],
      pickedBy: undefined,
      discardMedia: false,
      paused: 0,
      waiting: false,
      deadline: 0,
      playback: undefined,
      quiet: false,
      duration: 0,
      questionId: undefined,
    },
    restored,
  );
  reconcileSeats(r.players);
  shift(r, now - step.at);
  if (r.paused) r.paused += now - step.at;
  if (manual && r.stage !== "end" && r.stage !== "lobby" && !r.paused)
    r.paused = now;
  // A pending upload is transient. Restoring it would immediately reopen the question.
  r.pending = null;
  r.questionId = id();
  if (r.stage === "board") r.discardMedia = true;
  if (!manual) {
    // A timed-out question must remain visible long enough to act after undo.
    if (
      r.stage === "play" &&
      r.turn === null &&
      !r.waiting &&
      r.until &&
      r.until <= now
    ) {
      r.until = now + Math.max(3000, r.duration || 0);
      r.readyAt = now;
    }
    if (
      r.stage === "answer" &&
      r.rules.autoNext &&
      r.deadline &&
      r.deadline <= now
    )
      r.deadline = now + (r.rules.display || 5) * 1000;
  }
  const label = manual ? "Загружено · " + step.label : "Отмена · " + step.label;
  publish(r, manual ? "Ведущий восстановил игру" : "Ведущий отменил действие");
  record(r, label);
}
function stopMedia(r: Room) {
  const m = r.playback;
  if (!m?.playing) return;
  m.position += Math.max(0, Date.now() - m.at) / 1000;
  m.playing = false;
  m.resume = true;
}
function resumeMedia(r: Room, wrong = false) {
  const m = r.playback;
  if (m?.resume) {
    if (wrong && r.rules.continueWrong === false) {
      m.resume = false;
      return;
    }
    const back = wrong ? (r.rules.rewind ?? 2) : 0;
    m.position = back < 0 ? 0 : Math.max(0, m.position - back);
    m.at = Date.now();
    m.resume = false;
    m.playing = true;
  }
}
function responseSeconds(r: Room) {
  return r.q?.kind && r.q.seconds ? r.q.seconds : r.rules.respond;
}
function setTimer(r: Room, seconds = 0) {
  r.duration = seconds * 1000;
  r.deadline = seconds ? Date.now() + r.duration : 0;
}
function onBoard(r: Room) {
  r.readyAt = 0;
  r.until = 0;
  r.playback = undefined;
  r.waiting = false;
  const t = r.rounds[r.round];
  if (t && r.rules.autoRound && t.items.every((q) => q.used)) {
    update(r, r.host, "advance", null);
    record(r, "Раунд завершён");
  }
  setTimer(
    r,
    r.stage === "board" && !r.rounds[r.round]?.final ? r.rules.choice : 0,
  );
}
function openMedia(r: Room, answer: boolean) {
  const q = r.q!,
    parts = answer ? q.back : q.front,
    offset = answer ? q.front.length : 0;
  const i = parts.findIndex((p) => p.url && p.type !== "image"),
    first = parts.findIndex((p) => p.url);
  r.playback = {
    at: Date.now(),
    position: 0,
    index: first < 0 ? -1 : offset + (i >= 0 ? i : first),
    playing:
      i >= 0 &&
      (answer ? r.rules.autoAnswer !== false : r.rules.autoMedia !== false),
    volume: r.playback?.volume ?? (r.rules.mediaLevel ?? 80) / 100,
    zoom: false,
    both: answer && r.rules.hideQuestion === false,
  };
}
export function mediaDue(r: Room) {
  const m = r.playback;
  return r.q && !r.paused && m?.playing && m.length
    ? m.at + Math.max(0, Math.ceil((m.length - m.position) * 1000))
    : 0;
}
export function finishMedia(r: Room) {
  const m = r.playback,
    q = r.q;
  if (!m || !q || !mediaDue(r) || mediaDue(r) > Date.now()) return false;
  const parts = m.index < q.front.length ? q.front : [...q.front, ...q.back];
  const next = parts.findIndex(
    (v, i) => i > m.index && v.url && v.type !== "image",
  );
  if (next >= 0 && r.rules.sequence !== false)
    Object.assign(m, {
      index: next,
      position: 0,
      at: Date.now(),
      length: undefined,
      zoom: false,
    });
  else Object.assign(m, { playing: false, position: m.length, resume: false });
  return true;
}
function openQuestion(r: Room) {
  r.waiting = !!r.rules.manual && !r.final && !r.q?.kind;
  if (r.waiting) {
    r.readyAt = 0;
    r.until = 0;
  }
  openMedia(r, false);
  setTimer(r);
  r.duration = questionTime(r);
}
function timer(r: Room, extend = false) {
  const now = Date.now(),
    plus = 5000;
  if (r.stage === "play" && r.turn === null && !r.waiting) {
    if (extend) {
      if (r.readyAt > now) {
        r.readyAt += plus;
        r.readingDuration = (r.readingDuration ?? r.rules.delay * 1000) + plus;
        for (const p of r.players) if (p.lock && p.lock > now) p.lock += plus;
      }
      r.until = Math.max(now, r.until) + plus;
      r.duration = (r.duration || 0) + plus;
    } else {
      if (r.readyAt > now) {
        r.readingDuration = readingTime(r);
        const next = now + r.readingDuration;
        for (const p of r.players)
          if (p.lock && p.lock > now) p.lock += next - r.readyAt;
        r.readyAt = next;
      }
      r.duration = questionTime(r);
      r.until = Math.max(r.readyAt, now) + r.duration;
    }
  } else if (extend) {
    r.deadline = Math.max(now, r.deadline || 0) + plus;
    r.duration = (r.duration || 0) + plus;
  } else
    setTimer(
      r,
      r.stage === "board"
        ? r.rules.choice
        : r.stage === "answer"
          ? r.rules.display
          : r.stage === "play"
            ? responseSeconds(r)
            : r.rules.stake,
    );
}
export function due(r: Room) {
  if (r.paused || r.waiting) return 0;
  if (r.stage === "answer" && !r.final && !r.q?.collective && r.rules.autoNext)
    return r.rules.waitMedia !== false && r.playback?.playing
      ? 0
      : r.deadline || 0;
  if (r.stage === "play" && !r.final && !r.q?.kind && r.turn === null)
    return r.until;
  return 0;
}
export function expire(r: Room) {
  if (!due(r) || due(r) > Date.now()) return false;
  command(r, r.host, r.stage === "answer" ? "next" : "reveal", null, true);
  return true;
}
type DirectorCommand =
  | Command
  | ["media", Playback]
  | ["rules", Rules]
  | ["move", { from: number; to: number }]
  | ["rename", { i: number; name: string }]
  | ["demote" | "kick" | "force" | "reopen", number]
  | [
      (
        | "undo"
        | "mute"
        | "ready"
        | "pause"
        | "extend"
        | "restart"
        | "release"
        | "repeat"
        | "dispute"
      ),
      unknown,
    ];

export function command(
  r: Room,
  k: string,
  action: Action,
  payload: unknown,
  automatic = false,
) {
  const [a, x] = [action, payload] as DirectorCommand;
  const host = k === r.host,
    p = r.players,
    me = p.findIndex((v) => v.token === k);
  const now = Date.now(),
    old = r.stage,
    turn = r.turn,
    who = host ? "Ведущий" : p[me]?.name;
  const at = (i: number) => {
    check(Number.isInteger(i) && p[i]);
    return p[i];
  };
  check(!r.removed?.[k], "Доступ к действиям закрыт");
  if (a === "ready") {
    check(me >= 0 && old === "lobby");
    p[me].confirmed = !p[me].confirmed;
    return;
  }
  if (a === "mute") {
    check(host);
    r.quiet = !r.quiet;
    return;
  }
  if (a === "pause") {
    check(host && old !== "lobby" && old !== "end");
    if (r.paused) {
      shift(r, now - r.paused);
      r.paused = 0;
      record(r, "Игра продолжена");
    } else {
      r.paused = now;
      record(r, "Пауза");
    }
    publish(r, r.paused ? "Пауза" : "Игра продолжена");
    return;
  }
  if (a === "undo") {
    check(host && r.undo, "Нечего отменять");
    recover(r, r.undo);
    r.undo = r.undoStack?.pop();
    return;
  }
  check(
    !r.paused || (host && ["rules", "rename", "score", "reset"].includes(a)),
    "Игра приостановлена",
  );
  if (a === "media") {
    check(host && r.q && ["play", "answer"].includes(old));
    const parts = [...r.q.front, ...(old === "answer" ? r.q.back : [])];
    check(
      Number.isInteger(x.index) &&
        (parts[x.index]?.url ||
          (old === "answer" && x.index === -1 && !x.playing)) &&
        Number.isFinite(x.position) &&
        x.position >= 0 &&
        Number.isFinite(x.volume) &&
        x.volume >= 0 &&
        x.volume <= 1,
    );
    r.playback = {
      index: x.index,
      playing: !!x.playing && parts[x.index]?.type !== "image",
      at: now,
      position: x.position,
      volume: x.volume,
      zoom: !!x.zoom,
      both: !!x.both,
      panX: Math.min(50, Math.max(-50, Number(x.panX) || 0)),
      panY: Math.min(50, Math.max(-50, Number(x.panY) || 0)),
      length: r.playback?.index === x.index ? r.playback?.length : undefined,
    };
    return;
  }
  if (a === "rules") {
    check(host);
    validate(x);
    if (r.playback && x.mediaLevel !== r.rules.mediaLevel)
      r.playback.volume = (x.mediaLevel ?? 80) / 100;
    r.rules = x;
    if (old === "answer" && !r.final) {
      setTimer(r, r.rules.autoNext ? r.rules.display : 0);
      if (r.paused && r.deadline) r.deadline -= now - r.paused;
    }
    record(r, "Правила обновлены");
    return;
  }
  const before =
    old !== "lobby" &&
    ![
      "join",
      "add",
      "reset",
      "start",
      "move",
      "remove",
      "kick",
      "demote",
    ].includes(a)
      ? capture(r)
      : undefined;
  let label = "",
    out: { token: string } | void = undefined;
  if (a === "extend" || a === "restart") {
    check(host && !r.waiting && old !== "lobby" && old !== "end");
    timer(r, a === "extend");
    label = a === "extend" ? "Таймер +5 с" : "Таймер перезапущен";
  } else if (a === "release") {
    check(
      host &&
        old === "play" &&
        r.turn === null &&
        !r.final &&
        (r.waiting || r.readyAt > now),
    );
    r.waiting = false;
    r.readyAt = now;
    r.until = now + questionTime(r);
    for (const v of p)
      if (v.lock && v.lock > now) v.lock = now + r.rules.lockSeconds * 1000;
    label = "Можно отвечать";
  } else if (a === "move") {
    check(host && old === "lobby");
    const first = p[r.chooser];
    at(x.to);
    const v = at(x.from);
    p.splice(x.from, 1);
    p.splice(x.to, 0, v);
    r.chooser = p.indexOf(first);
  } else if (a === "rename") {
    check(host);
    const v = at(x.i),
      name = String(x.name).trim().slice(0, 24);
    check(
      name && !p.some((o) => o !== v && o.name === name),
      "Имя занято или пустое",
    );
    label = v.name + " → " + name;
    v.name = name;
  } else if (a === "demote" || a === "kick" || a === "remove") {
    check(
      host && !r.final && r.turn !== x && (p.length > 1 || old === "lobby"),
      "Сначала завершите ответ или финал",
    );
    const v = at(x),
      first = p[r.chooser],
      speaker = r.turn === null ? null : p[r.turn];
    r.removed ??= {};
    r.removed[v.token] = a === "demote" ? "watch" : "kick";
    p.splice(x, 1);
    r.chooser = Math.max(0, p.indexOf(first));
    if (speaker) r.turn = p.indexOf(speaker);
    else if (
      old === "play" &&
      !r.q?.kind &&
      !r.q?.collective &&
      p.every((v) => v.miss || v.passed)
    )
      update(r, r.host, "reveal", null);
    label = v.name + (a === "demote" ? " теперь наблюдает" : " исключён");
  } else if (a === "pass" && old === "lobby") {
    check(host);
    label = "Первый ход · " + at(x).name;
    r.chooser = x;
  } else if (a === "force") {
    check(
      host && old === "play" && !r.final && !r.q?.collective && !r.q?.noRisk,
    );
    const v = at(x);
    if (r.turn === null)
      r.left = r.waiting
        ? questionTime(r)
        : Math.max(0, r.until - Math.max(now, r.readyAt));
    r.turn = x;
    r.waiting = false;
    r.until = 0;
    r.readyAt = 0;
    v.miss = false;
    delete v.passed;
    v.lock = 0;
    setTimer(r, responseSeconds(r));
    if (r.rules.pauseBuzz !== false) stopMedia(r);
    label = "Назначен · " + v.name;
  } else if (a === "repeat") {
    check(
      host &&
        r.q &&
        old !== "bets" &&
        old !== "special" &&
        !r.final &&
        old === "play",
    );
    for (const v of p) {
      v.miss = false;
      delete v.passed;
      delete v.buzzOrder;
      v.lock = 0;
    }
    if (r.q.collective) for (const v of p) delete v.reply;
    if (!r.q.kind) r.turn = null;
    r.questionId = id();
    startQuestionClock(r, now);
    openQuestion(r);
    if (r.q.kind && !r.q.collective) {
      r.until = 0;
      setTimer(r, responseSeconds(r));
    }
    label = "Повтор вопроса";
  } else if (a === "reopen") {
    check(
      host &&
        old === "board" &&
        r.pending == null &&
        Number.isInteger(x) &&
        r.rounds[r.round]?.items[x]?.used,
    );
    const q = r.rounds[r.round].items[x];
    q.used = false;
    r.pending = x;
    label = "Повтор · " + q.theme + " " + q.price;
  } else {
    if (a === "start") validate(x.rules);
    const first = r.chooser;
    if (a === "dispute")
      check(host && turn !== null && !r.final && old === "play");
    const name = p[turn ?? -1]?.name;
    const previous = p[turn ?? -1]?.score;
    const beforeScore = a === "score" ? p[x.i]?.score : undefined;
    const request = [
      a === "dispute" ? "judge" : a,
      a === "dispute" ? true : x,
    ] as Parameters<typeof update> extends [Room, string, ...infer A]
      ? A
      : never;
    const reaction =
      a === "buzz" && r.readyAt > 0 ? Date.now() - r.readyAt : -1;
    const oldScore = a === "mark" ? p[x.i]?.score : previous;
    out = update(r, k, ...request);
    if (a === "start" || a === "reset") {
      r.feed = [];
      for (const v of p) v.stats = { right: 0, wrong: 0, early: 0 };
    }
    if (a === "judge" || a === "dispute" || a === "mark") {
      const v = p[a === "mark" ? x.i : turn!];
      v.verdict = a === "mark" ? !!x.ok : a === "dispute" || !!x;
      v.delta = (v.delta || 0) + v.score - oldScore;
      (v.stats ??= { right: 0, wrong: 0, early: 0 })[
        v.verdict ? "right" : "wrong"
      ]++;
      const stats = v.stats!;
      stats.streak = v.verdict ? (stats.streak ?? 0) + 1 : 0;
      stats.best = Math.max(stats.best ?? 0, stats.streak);
      if (a === "mark" && r.final) stats.risk = v.bet;
      if (stats.roundId !== r.round) {
        stats.previousBest = stats.bestRound;
        stats.roundId = r.round;
        stats.roundPoints = 0;
      }
      stats.roundPoints = (stats.roundPoints ?? 0) + v.score - oldScore;
      stats.bestRound = Math.max(stats.previousBest ?? 0, stats.roundPoints);
      const high = Math.max(...p.map((u) => u.score));
      for (const player of p) {
        if (!player.stats) continue;
        const gap = high - player.score;
        player.stats.deficit = Math.max(gap, player.stats.deficit ?? 0);
        player.stats.comeback = Math.max(
          player.stats.comeback ?? 0,
          player.stats.deficit - gap,
        );
      }
      stats.gain = Math.max(stats.gain ?? 0, v.score - oldScore);
    }
    if (a === "buzz" && r.turn === null)
      (p[host ? x : me].stats ??= { right: 0, wrong: 0, early: 0 }).early++;
    if (r.stage === "board" || a === "reset" || (old === "board" && r.q)) {
      for (const v of p) {
        delete v.delta;
        delete v.buzzOrder;
        delete v.verdict;
      }
      r.pickedBy = undefined;
    }
    if (a === "start") {
      r.discardMedia = false;
      r.chooser = p[first] ? first : 0;
      r.events = [];
      label = "Старт · " + r.name;
    }
    if (a === "join" || a === "add") label = p.at(-1)!.name + " в игре";
    if (a === "reset") {
      r.discardMedia = false;
      r.media.clear();
      r.chooser = 0;
      r.events = [];
      r.playback = undefined;
      for (const v of p) v.confirmed = false;
    }
    if (a === "decline") label = p[host ? x : me].name + " · пас";
    if (a === "pass") label = "Ход · " + p[r.chooser].name;
    if (a === "score")
      label = p[x.i].name + " · " + beforeScore + " → " + x.value;
    if (a === "buzz") {
      const v = p[host ? x : me];
      label = v.name + (r.turn === null ? " · фальстарт" : " нажал кнопку");
      if (r.turn !== null) {
        if (v.stats && reaction >= 0 && !p.some((u) => u.miss))
          v.stats.fastest = Math.min(v.stats.fastest ?? Infinity, reaction);
        v.buzzOrder = 1 + Math.max(0, ...p.map((u) => u.buzzOrder || 0));
        setTimer(r, responseSeconds(r));
        if (r.rules.pauseBuzz !== false) stopMedia(r);
      }
    }
    if (a === "judge" || a === "dispute") {
      const delta = p[turn!].score - previous;
      label =
        name +
        (a === "dispute"
          ? " · спорный ответ принят"
          : x
            ? " · верно"
            : " · ошибка") +
        " (" +
        (delta > 0 ? "+" : "") +
        delta +
        ")";
    }
    if (a === "resume") {
      if (turn !== null) delete p[turn].buzzOrder;
      label = "Нажатие отменено";
    }
    if (a === "reveal") label = automatic ? "Время истекло" : "Ответ открыт";
    if (a === "mark")
      label =
        p[x.i].name + (x.ok ? " · верно" : " · ошибка") + " · " + p[x.i].score;
    if (a === "wager" || a === "write")
      label =
        p[host ? x.i! : me].name +
        (a === "wager" ? " сделал ставку" : " отправил ответ");
    if (a === "assign") label = p[x.i].name + " · " + r.cost;
    if (a === "begin") label = "Старт финала";
    if (a === "advance")
      label =
        r.stage === "end"
          ? "Игра завершена"
          : "Раунд · " + r.rounds[r.round].name;
    if (a === "next") r.discardMedia = true;
    if (a === "next")
      label = r.stage === "end" ? "Игра завершена" : "Возврат к табло";
    if (old === "board" && r.q && r.stage !== "board") {
      r.pickedBy = a === "choose" ? who : p[first]?.name;
      label =
        (a === "choose" ? who : p[first]?.name) +
        " · " +
        r.q.theme +
        (r.q.secret && !r.q.secret.publicPrice ? " · Секрет" : " " + r.cost);
      r.waiting = false;
      if (r.stage === "play") {
        openQuestion(r);
        if (r.q.noRisk) {
          r.until = 0;
          setTimer(r, responseSeconds(r));
        }
      } else {
        r.readyAt = 0;
        setTimer(r, r.rules.stake);
      }
    }
    if (r.stage === "play" && (a === "begin" || a === "assign")) {
      openQuestion(r);
      if (a === "assign") {
        r.until = 0;
        setTimer(r, responseSeconds(r));
      }
    }
    if (r.stage === "play" && (a === "resume" || a === "judge")) {
      setTimer(r);
      r.duration = r.left;
      resumeMedia(r, a === "judge");
    }
    if (r.stage === "board" && ["next", "advance", "start", "pass"].includes(a))
      onBoard(r);
    if (r.stage === "end" || r.stage === "lobby") {
      r.playback = undefined;
      setTimer(r);
    }
  }
  if (old !== "answer" && r.stage === "answer") {
    openMedia(r, true);
    r.waiting = false;
    r.readyAt = 0;
    setTimer(
      r,
      !r.final && !r.q?.collective && r.rules.autoNext
        ? r.rules.display || 5
        : 0,
    );
  }
  if (
    label &&
    [
      "force",
      "repeat",
      "release",
      "start",
      "join",
      "add",
      "pass",
      "decline",
      "score",
      "buzz",
      "judge",
      "dispute",
      "resume",
      "reveal",
      "mark",
      "wager",
      "write",
      "assign",
      "begin",
      "advance",
      "next",
      "choose",
      "pick",
    ].includes(a)
  )
    publish(r, label);
  if (label) record(r, label);
  if (before && label) remember(r, { ...before, label });
  else if (
    [
      "join",
      "add",
      "reset",
      "start",
      "move",
      "remove",
      "kick",
      "demote",
    ].includes(a)
  ) {
    r.undo = undefined;
    r.undoStack = [];
  }
  return out;
}

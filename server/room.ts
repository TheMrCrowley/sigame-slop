import type { Player, Pack, Stage, Rules, Question } from "../src/model";
import { randomBytes } from "node:crypto";
export const id = () => randomBytes(18).toString("hex");
export function check(ok: unknown, msg = "Действие недоступно"): asserts ok {
  if (!ok) throw Error(msg);
}
export type UndoStep = {
  at: number;
  label: string;
  snapshot: string;
  files?: string[];
};
export interface Room extends Pack {
  saves?: import("../src/model").SaveInfo[];
  undoStack?: UndoStep[];
  discardMedia?: boolean;
  paused?: number;
  waiting?: boolean;
  deadline?: number;
  duration?: number;
  feed?: import("../src/model").Entry[];
  pickedBy?: string;
  events?: import("../src/model").Entry[];
  playback?: import("../src/model").Playback;
  undo?: UndoStep;
  removed?: Record<string, string>;
  quiet?: boolean;
  host: string;
  players: (Player & { token: string })[];
  stage: Stage;
  rev: number;
  last: number;
  rules: Rules;
  round: number;
  chooser: number;
  pending: number | null;
  questionId?: string;
  q: Question | null;
  final: boolean;
  turn: number | null;
  cost: number;
  until: number;
  readyAt: number;
  readingDuration?: number;
  left: number;
  media: Map<string, { buf: Buffer; type: string }>;
}
export function room(): Room {
  return {
    host: id(),
    players: [],
    stage: "lobby",
    rev: 1,
    last: Date.now(),
    media: new Map(),
    name: "",
    rounds: [],
    rules: { time: 30, final: 60, delay: 3, lockSeconds: 2, penalty: true },
    round: 0,
    chooser: 0,
    pending: null,
    q: null,
    final: false,
    turn: null,
    cost: 0,
    until: 0,
    readyAt: 0,
    left: 0,
  };
}

// Old snapshots have no seat numbers. A manual restore may also merge two
// rosters that independently reused the same number.
export function reconcileSeats(players: Room["players"]) {
  const taken = new Set<number>();
  for (const player of players) {
    if (player.seat && !taken.has(player.seat)) taken.add(player.seat);
    else delete player.seat;
  }
  let next = 1;
  for (const player of players) {
    if (player.seat) continue;
    while (taken.has(next)) next++;
    player.seat = next++;
  }
}

export type Part = {
  choice?: string;
  s?: string;
  type?: string;
  ref?: string | boolean;
  url?: string;
};
export type PointAnswer = { x: number; y: number; ratio: number };
export type Question = {
  point?: PointAnswer;
  collective?: "all" | "point";
  noRisk?: boolean;
  seconds?: number;
  deviation?: number;
  secret?: {
    exclude: boolean;
    publicPrice: boolean;
    theme?: string;
    min: number;
    max: number;
    step: number;
  };
  hostNote?: string;
  answers?: string[];
  comment?: string;
  sources?: string[];
  theme: string;
  kind: string;
  price: string | number;
  front: Part[];
  back: Part[];
  used?: boolean;
};
export type Round = { name: string; final?: boolean; items: Question[] };
export type Pack = { sourceKey?: string; name: string; rounds: Round[] };
export type Rules = {
  time: number;
  final: number;
  delay: number;
  readingSpeed?: number;
  lockSeconds: number;
  penalty: boolean;
  respond?: number;
  choice?: number;
  stake?: number;
  display?: number;
  manual?: boolean;
  autoNext?: boolean;
  autoRound?: boolean;
  autoMedia?: boolean;
  autoAnswer?: boolean;
  pauseBuzz?: boolean;
  continueWrong?: boolean;
  rewind?: number;
  hideQuestion?: boolean;
  sequence?: boolean;
  waitMedia?: boolean;
  mediaLevel?: number;
  cueLevel?: number;
  cueStyle?: "classic" | "soft" | "arcade" | "off";
  revealTogether?: boolean;
  effects?: boolean;
  videoScores?: boolean;
  late?: boolean;
};
export type Stage =
  "lobby" | "board" | "play" | "answer" | "special" | "bets" | "end";
export type Player = {
  buzzOrder?: number;
  stats?: {
    streak?: number;
    best?: number;
    fastest?: number;
    gain?: number;
    risk?: number;
    deficit?: number;
    comeback?: number;
    roundId?: number;
    roundPoints?: number;
    bestRound?: number;
    previousBest?: number;
    right: number;
    wrong: number;
    early: number;
  };
  delta?: number;
  verdict?: boolean;
  name: string;
  seat?: number;
  local: boolean;
  confirmed?: boolean;
  score: number;
  miss?: boolean;
  passed?: boolean;
  lock?: number;
  bet?: number;
  reply?: string;
  result?: number;
};
export type Playback = {
  index: number;
  playing: boolean;
  position: number;
  at: number;
  volume: number;
  zoom: boolean;
  resume?: boolean;
  length?: number;
  both?: boolean;
  panX?: number;
  panY?: number;
};
export type Entry = { at: number; text: string };
export type SaveInfo = {
  id: string;
  name: string;
  pack: string;
  at: number;
  round: string;
  stage: Stage;
};
export type View = {
  sourceKey?: string;
  saves?: SaveInfo[];
  undoLabels?: string[];
  rules?: Rules;
  paused?: number;
  waiting?: boolean;
  deadline?: number;
  duration?: number;
  playback?: Playback;
  feed?: Entry[];
  pickedBy?: string;
  events?: Entry[];
  undo?: string;
  count?: number;
  total?: number;
  roundCount?: number;
  removed?: string;
  quiet?: boolean;
  players: (Player & { me: boolean; ready: boolean; written: boolean })[];
  chooser: number;
  pending: number | null;
  questionId?: string;
  stage: Stage;
  now: number;
  rev: number;
  host: boolean;
  lan: string[];
  name: string;
  round?: string;
  roundIndex: number;
  needsMedia?: boolean;
  readyAt: number;
  readingDuration?: number;
  until: number;
  turn: number | null;
  final: boolean;
  cost: number;
  board:
    (Pick<Question, "theme" | "price" | "used"> & { final?: boolean })[] | null;
  question:
    | (Omit<Question, "price"> & {
        /** Input format survives final scoring rules. */
        answerMode?: Question["collective"];
        mustPassSecret?: boolean;
      })
    | null;
};
export type Action =
  | "skipIntro"
  | "join"
  | "add"
  | "choose"
  | "buzz"
  | "decline"
  | "wager"
  | "write"
  | "pass"
  | "remove"
  | "score"
  | "start"
  | "advance"
  | "pick"
  | "assign"
  | "begin"
  | "judge"
  | "resume"
  | "reveal"
  | "mark"
  | "next"
  | "reset"
  | "pause"
  | "extend"
  | "restart"
  | "release"
  | "undo"
  | "saveGame"
  | "loadGame"
  | "deleteGame"
  | "repeat"
  | "force"
  | "rename"
  | "demote"
  | "kick"
  | "move"
  | "ready"
  | "rules"
  | "media"
  | "dispute"
  | "mute"
  | "reopen";

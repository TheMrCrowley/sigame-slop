import type { Part, Player, View } from "./model";

export function canPass(s: View, player: Player, now: number) {
  return (
    s.stage === "play" &&
    !s.final &&
    !s.question?.kind &&
    !s.question?.collective &&
    s.turn === null &&
    !player.miss &&
    !player.passed &&
    !s.paused &&
    !s.waiting &&
    now >= s.readyAt &&
    now < s.until
  );
}

// Use the same server clock as the buzzers, including pause and reconnect.
export function signalRemaining(s: View, now: number) {
  if (s.stage !== "play" || s.waiting || s.turn !== null || now >= s.readyAt)
    return 0;
  const duration = s.readingDuration ?? (s.rules?.delay ?? 0) * 1000;
  return Math.min(1, (s.readyAt - now) / Math.max(1, duration));
}

export function readingCue(s: View, remaining: number) {
  if (
    !remaining ||
    s.rules?.effects === false ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const text =
    s.question?.front.filter((p) => p.s && !p.ref && !p.choice) ?? [];
  const length = text.reduce((sum, p) => sum + p.s!.length, 0);
  let index = Math.floor((1 - remaining) * length);
  for (const part of text) {
    const value = part.s!;
    if (index < value.length) {
      while (index > 0 && /\s/.test(value[index])) index--;
      let end = index;
      while (index > 0 && !/\s/.test(value[index - 1])) index--;
      while (end < value.length && !/\s/.test(value[end])) end++;
      return { part, start: index, end };
    }
    index -= value.length;
  }
}

export function QuestionText({
  part,
  cue,
}: {
  part: Part;
  cue?: ReturnType<typeof readingCue>;
}) {
  if (cue?.part !== part || !part.s) return part.s;
  return (
    <>
      {part.s.slice(0, cue.start)}
      <span className="readingWord">{part.s.slice(cue.start, cue.end)}</span>
      {part.s.slice(cue.end)}
    </>
  );
}

export function SignalBar({ remaining }: { remaining: number }) {
  if (!remaining) return null;
  return (
    <div
      className="signalBar"
      role="progressbar"
      aria-label="До сигнала"
      aria-valuenow={Math.round(remaining * 100)}
    >
      <div style={{ transform: "scaleX(" + remaining + ")" }} />
    </div>
  );
}

import { useLayoutEffect, useRef } from "react";
import { textLength } from "./reading";
import { useGame } from "./store";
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
  const duration = s.readingDuration ?? (s.rules?.delay ?? 0) * 1000;
  const parts = s.question?.front ?? [];
  const lengths = parts.map(textLength);
  const total = lengths.reduce((sum, n) => sum + n, 0);
  if (!total || !duration) return;
  const timings = new Map<
    Part,
    { start: number; duration: number; paused?: number }
  >();
  let index = 0;
  parts.forEach((part, i) => {
    const length = lengths[i];
    if (!length) return;
    timings.set(part, {
      start: s.readyAt - duration + (duration * index) / total,
      duration: (duration * length) / total,
      paused: s.paused,
    });
    index += length;
  });
  return timings;
}

export function QuestionText({
  part,
  cue,
}: {
  part: Part;
  cue?: ReturnType<typeof readingCue>;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const { start, duration, paused } = cue?.get(part) ?? {};
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || start === undefined || !duration) return;
    const fill = node.animate(
      [{ backgroundPositionX: "100%" }, { backgroundPositionX: "0%" }],
      { duration, fill: "both", easing: "linear" },
    );
    // A delay keeps subsequent text blocks unfilled until their turn.
    const now = paused || Date.now() + useGame.getState().offset;
    fill.currentTime = now - start;
    if (paused) fill.pause();
    return () => fill.cancel();
  }, [start, duration, paused]);
  if (!duration) return part.s;
  return (
    <span className="readingFill" ref={ref}>
      {part.s}
    </span>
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

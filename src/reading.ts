import type { Part } from "./model";

export const readingSpeeds = [10, 15, 20, 25, 30];

export function textLength(part: Part) {
  return part.ref || part.choice ? 0 : Array.from(part.s?.trim() || "").length;
}

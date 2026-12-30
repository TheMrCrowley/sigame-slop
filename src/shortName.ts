export function shortName(name: string, limit = 9) {
  const chars = Array.from(name);
  if (chars.length <= limit) return name;
  return (
    chars
      .slice(0, limit - 4)
      .join("")
      .trimEnd() +
    "…" +
    chars.slice(-3).join("").trimStart()
  );
}

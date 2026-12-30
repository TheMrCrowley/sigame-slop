// The original room token is required to resume. Never put it in a link.
export type Seat = {
  code: string;
  key: string;
  label: string;
  at: number;
  pinned: boolean;
};
const storageKey = "impulse.recent.v1";
export function recent(): Seat[] {
  try {
    return (
      JSON.parse(localStorage.getItem(storageKey) || "[]") as Seat[]
    ).filter((s) => s.pinned || Date.now() - s.at < 7200000);
  } catch {
    return [];
  }
}
function persist(seats: Seat[]) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(seats));
  } catch {
    // Joining still works without persistent browser storage.
  }
}
export function remember(seat: Seat) {
  const keep = recent().filter((s) => s.key !== seat.key);
  persist([
    seat,
    ...keep.filter((s) => s.pinned),
    ...keep.filter((s) => !s.pinned).slice(0, 7),
  ]);
}
export function forget(seat: Seat) {
  persist(recent().filter((s) => s.key !== seat.key));
  if (sessionStorage.getItem("room:" + seat.code) === seat.key)
    sessionStorage.removeItem("room:" + seat.code);
  void cache(seat.key, "remove").catch(() => {});
}
export async function resume(seat: Seat, expectedName?: string) {
  const res = await fetch("/resume?c=" + encodeURIComponent(seat.code), {
    headers: { "X-Key": seat.key },
  });
  if (expectedName !== undefined) {
    if (res.status === 400) return false;
    if (!res.ok) throw Error("Не удалось проверить место игрока");
    if ((await res.json()).playerName !== expectedName) return false;
  }
  if (!res.ok) throw Error("Комната закрыта или место больше недоступно.");
  sessionStorage.setItem("room:" + seat.code, seat.key);
  location.assign("/?room=" + seat.code);
  return true;
}
// Store the original archive, never decompressed media. Quota errors must
// not prevent a game. Cleanup is scoped to the current browser profile.
export async function cache(
  key: string,
  mode: "read" | "write" | "remove",
  name = "",
  file?: File | null,
) {
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open("impulse.sources", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("packs");
    req.onerror = () => fail(req.error);
    req.onsuccess = () => ok(req.result);
  });
  try {
    return await new Promise<{ name: string; file: File | null } | undefined>(
      (ok, fail) => {
        const tx = db.transaction(
          "packs",
          mode === "read" ? "readonly" : "readwrite",
        );
        const store = tx.objectStore("packs");
        let result: { name: string; file: File | null } | undefined;
        tx.oncomplete = () => ok(result);
        tx.onabort = () => fail(tx.error);
        if (mode === "read") {
          const req = store.get([key, name]);
          req.onsuccess = () => {
            result = req.result;
          };
        } else {
          const allowed = new Set(
            recent()
              .filter((v) => v.key !== key || mode !== "remove")
              .map((v) => v.key),
          );
          allowed.add(mode === "write" ? key : "");
          const req = store.openKeyCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) return;
            if (!allowed.has((cursor.key as string[])[0]))
              store.delete(cursor.key);
            cursor.continue();
          };
          if (mode === "write") {
            store.put({ name, file: file || null }, [key, name]);
            store.put({ name, file: null }, [key, ""]);
          }
        }
      },
    );
  } finally {
    db.close();
  }
}
export async function source(key: string, name: string) {
  if (!name) name = (await cache(key, "read"))?.name || "";
  return name ? cache(key, "read", name) : undefined;
}

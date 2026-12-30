import type { Question } from "./model";
async function identify(blob: Blob, fallback: string | undefined) {
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const h = String.fromCharCode(...bytes);
  if (h.startsWith("RIFF") && h.slice(8, 12) === "WEBP") return "image/webp";
  if (h.startsWith("RIFF") && h.slice(8, 12) === "WAVE") return "audio/wav";
  if (h.startsWith("OggS")) return "audio/ogg";
  if (h.startsWith("ID3")) return "audio/mpeg";
  if (h.startsWith("fLaC")) return "audio/flac";
  if (h.startsWith("GIF87a") || h.startsWith("GIF89a")) return "image/gif";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return "image/jpeg";
  if (bytes[0] === 137 && h.slice(1, 4) === "PNG") return "image/png";
  if (["ftypavif", "ftypavis"].includes(h.slice(4, 12))) return "image/avif";
  return fallback;
}
export async function uploadMedia(
  q: Question | undefined,
  media: Map<string, () => Promise<Blob>>,
  upload: (b: Blob) => Promise<{ key: string }>,
  error: (msg: string) => void,
) {
  const links = Object.create(null);
  for (const v of [...(q?.front || []), ...(q?.back || [])]) {
    if (typeof v.ref !== "string" || links[v.ref]) continue;
    const load = media.get(v.ref);
    if (!load) {
      error("Файл не найден в пакете: " + v.ref);
      continue;
    }
    const ext = v.ref.trim().toLowerCase().split(".").pop()!,
      fallback = (
        {
          jpg: "image/jpeg",
          jpeg: "image/jpeg",
          png: "image/png",
          gif: "image/gif",
          webp: "image/webp",
          avif: "image/avif",
          mp3: "audio/mpeg",
          wav: "audio/wav",
          ogg: "audio/ogg",
          opus: "audio/ogg",
          flac: "audio/flac",
          m4a: "audio/mp4",
          mp4: "video/mp4",
          webm: "video/webm",
        } as Record<string, string>
      )[ext];
    try {
      const b = await load();
      const type = await identify(
        b,
        typeof fallback === "string" ? fallback : undefined,
      );
      if (!type) {
        error("Неизвестный формат: " + v.ref);
        continue;
      }
      links[v.ref] = (await upload(b.slice(0, b.size, type))).key;
    } catch {
      error("Не удалось передать медиа. Вопрос открыт без файла.");
    }
  }
  return links;
}

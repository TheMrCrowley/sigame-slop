import type { Part, Pack } from "./model";
const dec = new TextDecoder();
function key(s: string) {
  try {
    s = decodeURIComponent(s);
  } catch {
    // A literal percent sign is valid in a ZIP entry name.
  }
  return s.normalize().toLowerCase().replaceAll("\\", "/");
}
export function mediaLookup<T>(files: Map<string, T>) {
  const clean = (name: string) =>
    name
      .split("/")
      .map((segment) => segment.trim())
      .join("/");
  const aliases = new Map<string, T | undefined>();
  for (const [name, file] of files) {
    const alias = clean(name);
    aliases.set(alias, aliases.has(alias) ? undefined : file);
  }
  return (path: string, short: string) =>
    files.get(path) ??
    files.get(short) ??
    aliases.get(clean(path)) ??
    aliases.get(clean(short));
}
export type PackSource = {
  name: string;
  size: number;
  read: (start: number, length: number) => Promise<Blob>;
};
async function archive(f: PackSource) {
  async function slice(start: number, length: number) {
    if (start < 0 || length < 0 || start + length > f.size)
      throw Error("Повреждённый архив SIQ");
    if (!length) return new Blob();
    return f.read(start, length);
  }
  async function read(start: number, n: number) {
    return new DataView(await (await slice(start, n)).arrayBuffer());
  }
  const tail = await read(Math.max(0, f.size - 65557), Math.min(f.size, 65557));
  let i = tail.byteLength - 22;
  while (i >= 0 && tail.getUint32(i, true) !== 0x06054b50) i--;
  if (i < 0)
    throw Error(
      "Не удалось прочитать ZIP. Проверьте, полностью ли скачан пакет.",
    );
  const size = tail.getUint32(i + 12, true);
  if (size > 32000000) throw Error("Слишком большой каталог ZIP или ZIP64.");
  const dir = await read(tail.getUint32(i + 16, true), size),
    files = new Map<string, () => Promise<Blob>>();
  for (let p = 0; p < size;) {
    if (dir.getUint32(p, true) !== 0x02014b50)
      throw Error("Повреждён каталог ZIP.");
    const u = (n: number) => dir.getUint16(p + n, true),
      v = (n: number) => dir.getUint32(p + n, true);
    const name = dec.decode(new Uint8Array(dir.buffer, p + 46, u(28)));
    const offset = v(42),
      length = v(20),
      method = u(10),
      raw = v(24);
    files.set(key(name), async () => {
      const h = await read(offset, 30),
        start = offset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const blob = await slice(start, length);
      if (method === 0) return blob;
      if (method !== 8 || raw > 536870912)
        throw Error("Неподдерживаемое сжатие или размер файла.");
      return new Response(
        blob.stream().pipeThrough(new DecompressionStream("deflate-raw")),
      ).blob();
    });
    p += 46 + u(28) + u(30) + u(32);
  }
  return files;
}
const attr = (e: Element, k: string) => e.getAttribute(k) || "",
  val = (e: Element) => (e.textContent || "").trim();
export function resolveChoices(
  front: Part[],
  back: Part[],
  answers: string[],
  options: Part[],
) {
  front.push(...options);
  return answers.map((key) => {
    const selected = options.filter((p) => p.choice === key);
    if (!selected.length) return key;
    const text = selected
      .filter((p) => p.type === "text")
      .map((p) => p.s)
      .join(" ");
    for (const item of selected) {
      if (
        item.type === "text" ||
        back.some((p) => p.type === item.type && p.s === item.s)
      )
        continue;
      back.push({ type: item.type, s: item.s });
    }
    return text ? key + " · " + text : "Вариант " + key;
  });
}

function parse(xml: string) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror"))
    throw Error("Ошибка разметки content.xml");
  const rounds = [...doc.querySelectorAll("round")]
    .map((r, i) => ({
      final: attr(r, "type") === "final",
      name: attr(r, "name") || "Раунд " + (i + 1),
      items: [...r.querySelectorAll("theme")].flatMap((t) =>
        [...t.querySelectorAll("question")].map((q, j) => {
          const front: Part[] = [],
            back: Part[] = [];
          let target = front;
          for (const a of q.querySelectorAll(
            "scenario atom, params param item",
          )) {
            const type = attr(a, "type") || "text",
              s = val(a);
            if (type === "marker") {
              target = back;
              continue;
            }
            const param = a.closest("param");
            if (param) {
              const role = attr(param, "name");
              if (!["question", "answer"].includes(role)) continue;
              target = role === "answer" ? back : front;
            }
            if (s) target.push({ type, s });
          }
          const keys = [...q.querySelectorAll("right answer")].map(val);
          const role = q
            .querySelector('param[name="answerType"]')
            ?.textContent?.trim();
          const options: Part[] = [];
          if (role === "select") {
            for (const option of q.querySelectorAll(
              'param[name="answerOptions"] > param',
            )) {
              const choice = attr(option, "name").trim();
              for (const item of option.querySelectorAll("item")) {
                const s = val(item);
                if (choice && s)
                  options.push({
                    choice,
                    s,
                    type: attr(item, "type") || "text",
                  });
              }
            }
          }
          const answers = resolveChoices(front, back, keys, options);
          const point =
            role === "point" && front.some((v) => v.type === "image")
              ? readPoint(answers[0])
              : undefined;
          if (point) answers.shift();
          for (const s of answers)
            if (!back.some((x) => x.s === s)) back.push({ s });
          const note = q.querySelector("info comments");
          const sources = Array.from(
            q.querySelectorAll("info sources source"),
          ).map(val);
          const type =
            attr(q, "type") ||
            q.querySelector("type")?.getAttribute("name") ||
            "";
          const kind = /auction|stake/i.test(type)
            ? "Ставка"
            : /cat|secret/i.test(type)
              ? "Секрет"
              : "";
          const param = (name: string) =>
            q
              .querySelector('params > param[name="' + name + '"]')
              ?.textContent?.trim();
          const seconds = Number(param("answerDuration"));
          const range = q.querySelector('param[name="price"] numberSet');
          const max = Number(range?.getAttribute("maximum"));
          const wrong = Array.from(q.querySelectorAll("wrong answer"))
            .map(val)
            .filter(Boolean);
          return {
            collective: point
              ? ("point" as const)
              : type === "forAll"
                ? ("all" as const)
                : undefined,
            noRisk: type === "noRisk",
            seconds: seconds > 0 && seconds <= 3600 ? seconds : undefined,
            deviation: point
              ? Number(param("answerDeviation")) || 0.05
              : undefined,
            secret: type.startsWith("secret")
              ? {
                  exclude: param("selectionMode") !== "any",
                  publicPrice: type === "secretPublicPrice",
                  theme: param("theme") || undefined,
                  min: Number(range?.getAttribute("minimum")) || 0,
                  max,
                  step: Number(range?.getAttribute("step")) || 0,
                }
              : undefined,
            kind: point
              ? "Точка"
              : type === "forAll"
                ? "Для всех"
                : type === "noRisk"
                  ? "Без риска"
                  : kind,
            answers,
            point,
            hostNote:
              [
                q.querySelector("info showmanComments")?.textContent?.trim(),
                wrong.length ? "Не засчитывать — " + wrong.join(" / ") : "",
              ]
                .filter(Boolean)
                .join(" · ") || undefined,
            comment: note ? val(note) : undefined,
            sources,
            theme: attr(t, "name") || "Без темы",
            price: attr(q, "price") || String(j + 1),
            front,
            back,
          };
        }),
      ),
    }))
    .filter((r) => r.items.length);
  if (!rounds.length) throw Error("В пакете не найдено вопросов.");
  const pkg = doc.documentElement;
  const pack: Pack = { name: attr(pkg, "name"), rounds };
  const info = [...pkg.children].find((e) => e.localName === "info");
  return {
    pack,
    logo: attr(pkg, "logo").replace(/^@/, ""),
    author:
      [...(info?.querySelectorAll("authors author") || [])]
        .map(val)
        .join(", ") || attr(pkg, "publisher"),
    description: info?.querySelector("comments")?.textContent?.trim() || "",
    date: attr(pkg, "date"),
    tags: [...pkg.querySelectorAll("tags tag")].map(val),
  };
}
export function demo(): Pack {
  const data = [
    [
      "Орбита",
      "Какая планета ближе всех к Солнцу?",
      "Меркурий",
      "Как называется крупнейший спутник Сатурна?",
      "Титан",
      "На какой планете находится вулкан Олимп?",
      "Марс",
    ],
    [
      "Вокруг света",
      "Столица Норвегии",
      "Осло",
      "По какой реке проходит граница Буды и Пешта?",
      "Дунай",
      "Какой океан омывает Мадагаскар?",
      "Индийский",
    ],
    [
      "Наука",
      "Сколько граней у куба?",
      "6",
      "Символ какого элемента — Ag?",
      "Серебро",
      "Единица измерения силы в СИ",
      "Ньютон",
    ],
  ];
  const q = (
    theme: string,
    f: string,
    b: string,
    price: number,
    kind = "",
  ) => ({ theme, front: [{ s: f }], back: [{ s: b }], price, kind });
  return {
    name: "Быстрый старт",
    rounds: [
      {
        name: "Первый раунд",
        items: data.flatMap(([t, ...a], i) =>
          [0, 2, 4].map((j, k) =>
            q(
              t,
              a[j],
              a[j + 1],
              100 * (k + 1),
              k === 2 ? ["Ставка", "Секрет", ""][i] : "",
            ),
          ),
        ),
      },
      {
        name: "Финал",
        final: true,
        items: [
          q(
            "Открытия",
            "Какой химический элемент открыли на Солнце раньше, чем на Земле?",
            "Гелий",
            0,
          ),
        ],
      },
    ],
  };
}
export async function readPack(f: File) {
  const { pack, media } = await inspectPack({
    name: f.name,
    size: f.size,
    read: async (start, n) => f.slice(start, start + n),
  });
  return { pack, media };
}
export async function inspectPack(f: PackSource) {
  const map = await archive(f),
    get = map.get("content.xml");
  if (!get) throw Error("Нет content.xml");
  const bytes = await (await get()).arrayBuffer();
  const meta = parse(
    new TextDecoder(
      new Uint8Array(bytes)[0] === 255 ? "utf-16le" : "utf-8",
    ).decode(bytes),
  );
  const d = meta.pack;
  d.name = d.name || f.name;
  const lookup = mediaLookup(map);
  const refs = new Map<string, () => Promise<Blob>>();
  for (const r of d.rounds)
    for (const q of r.items)
      for (const part of [...q.front, ...q.back]) {
        const folder = new Map([
          ["voice", "Audio"],
          ["audio", "Audio"],
          ["video", "Video"],
          ["image", "Images"],
        ]).get(part.type || "");
        if (!folder) continue;
        const n = (part.s || "").replace(/^@/, ""),
          ref = key(folder + "/" + n);
        const file = lookup(ref, key(n));
        if (file) refs.set(ref, file);
        part.ref = ref;
        part.s = "";
      }
  const cover = meta.logo
    ? lookup(key("Images/" + meta.logo), key(meta.logo))
    : undefined;
  return { ...meta, media: refs, cover };
}

export function readPoint(raw?: string) {
  const fields = raw?.split(",").map((s) => s.trim());
  if (fields?.length !== 3 || fields.some((s) => !s)) return;
  const [x, y, ratio] = fields.map(Number);
  if (
    [x, y, ratio].every(Number.isFinite) &&
    x >= 0 &&
    x <= 1 &&
    y >= 0 &&
    y <= 1 &&
    ratio > 0
  )
    return { x, y, ratio };
}

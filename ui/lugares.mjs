import base from "./municipios.json" with { type: "json" };
const plain = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const states = new Map(
  base.estados.map(([uf, name, lat, lon]) => [uf, { uf, name, lat, lon }]),
);
const cities = new Map();
for (const [city, uf, lat, lon, capital] of base.cidades) {
  const key = plain(city);
  if (!cities.has(key)) cities.set(key, []);
  cities.get(key).push({ city, uf, lat, lon, capital: !!capital });
}
// Single-word names are often neighbourhoods too. Without a state, accept only
// capitals, unique compound names and cities with well-known logistics hubs.
const hubs = new Set(
  "cajamar guarulhos barueri osasco campinas contagem betim gravatai extrema itajai araucaria jundiai louveira sorocaba uberlandia londrina joinville".split(
    " ",
  ),
);
const UF = [...states.keys()].join("|");
const stateNames = [...states.values()]
  .map((s) => [plain(s.name), s.uf])
  .sort((a, b) => b[0].length - a[0].length);

function longest(words, uf, fromEnd) {
  for (let n = Math.min(7, words.length); n; n--) {
    const name = (fromEnd ? words.slice(-n) : words.slice(0, n)).join(" ");
    const city = cities.get(name)?.find((c) => c.uf === uf);
    if (city) return city;
  }
}
const words = (s) => plain(s).split(" ").filter(Boolean);

// Resolve a city and state named in a tracking event. Runs offline.
export function findPlace(text) {
  if (!text) return null;
  let state;
  const re = new RegExp("(^|[^\\p{L}])(" + UF + ")(?=\\d|[^\\p{L}]|$)", "gu");
  for (const m of text.matchAll(re)) {
    const at = m.index + m[1].length;
    const city =
      longest(words(text.slice(0, at)), m[2], true) ||
      longest(words(text.slice(at + 2).replace(/^\d+/, "")), m[2], false);
    if (city) return city;
    if (/[-/_([,]/.test(m[1])) state ||= m[2];
  }
  const all = words(text);
  const flat = " " + all.join(" ") + " ";
  for (const [name, uf] of stateNames) {
    // "para" is a preposition. "Pará" is a state.
    if (uf === "PA" && !/pará/i.test(text)) continue;
    const at = flat.lastIndexOf(" " + name + " ");
    if (at < 0) continue;
    const city = longest(words(flat.slice(0, at)), uf, true);
    if (city) return city;
    if (/\bestado d[eo]a? $/.test(flat.slice(0, at + 1)) || !cities.has(name))
      state ||= uf;
  }
  for (let n = Math.min(6, all.length); n; n--)
    for (let i = 0; i + n <= all.length; i++) {
      const name = all.slice(i, i + n).join(" ");
      const found = cities.get(name);
      if (!found) continue;
      const only = found.find((c) => c.capital) || (found[1] ? null : found[0]);
      if (only && (only.capital || n > 1 || hubs.has(name))) {
        const start = new RegExp(
          "(?:^|[^\\p{L}])" + only.city.replace(/[^\p{L}]+/gu, ".+?"),
          "iu",
        ).exec(text);
        // "Palmas" is a city. "palmas" is not.
        const first = start?.[0].match(/\p{L}/u)?.[0];
        if (!first || first === first.toUpperCase()) return only;
      }
    }
  if (!state) return null;
  const s = states.get(state);
  return { city: "", uf: s.uf, lat: s.lat, lon: s.lon };
}

const kinds = [
  [
    /centro (?:de )?(?:distribui|triagem)|\bcd\b|\bsoc\b/,
    "Centro de distribuição",
  ],
  [/centro logistico|centro internacional/, "Centro logístico"],
  [/unidade de tratamento/, "Unidade de tratamento"],
  [/unidade de distribui/, "Unidade de distribuição"],
  [/\bhub\b/, "Hub de entrega"],
  [/agencia/, "Agência"],
];
const pack = ({ city, uf, lat, lon }) => ({ city, uf, lat, lon });

export function readEvent({ text, at = 0 }) {
  const line = text.replace(
    /(?:saiu|em rota|pronto|disponível|sair) para (?:a |o )?(?:entrega|retirada|coleta)/gi,
    " ",
  );
  const cut = line.search(/(?:^|\s)(?:para|com destino|rumo a|destino:)\s/i);
  const from = findPlace(cut < 0 ? line : line.slice(0, cut));
  const to = cut < 0 ? null : findPlace(line.slice(cut));
  if (!from && !to) return null;
  const head = plain(cut < 0 ? line : line.slice(0, cut)).replaceAll("_", " ");
  return {
    ...(from && pack(from)),
    at,
    kind: from ? kinds.find(([re]) => re.test(head))?.[1] || "" : "",
    moving: /\bsaiu\b|transito|transfer|encaminhad|a caminho/.test(plain(text)),
    to: to && pack(to),
  };
}

const same = (a, b) => a && b && a.city === b.city && a.uf === b.uf;
export const placeName = (p) =>
  !p ? "" : p.city ? p.city + ", " + p.uf : states.get(p.uf)?.name || p.uf;
export const lastPlace = (p) => p?.trail?.at(-1) || null;

// Events arrive from newest to oldest. The saved trail runs oldest to newest.
export function setTrail(p, events, now = Date.now()) {
  const trail = [];
  let heading = null;
  for (const raw of [...events].reverse()) {
    const e = readEvent(raw);
    if (!e) continue;
    if (!e.uf) {
      heading = e.to;
      if (trail.length) Object.assign(trail.at(-1), { to: e.to, moving: true });
      continue;
    }
    heading = null;
    const last = trail.at(-1);
    if (same(last, e)) {
      const kind = e.kind || last.kind;
      Object.assign(last, e, { kind, at: e.at || last.at });
    } else trail.push(e);
  }
  const old = p.trail || [];
  if (!trail.length) {
    const last = old.at(-1);
    if (!heading || !last || same(last.to, heading)) return false;
    Object.assign(last, { to: heading, moving: true });
    return true;
  }
  let next = trail;
  const newest = trail.at(-1);
  // Some pages show only the latest event, so keep the earlier places.
  if (old.some((o) => !trail.some((x) => same(o, x)))) {
    const last = old.at(-1);
    if (newest.at && last.at && newest.at < last.at) return false;
    next = same(last, newest)
      ? [...old.slice(0, -1), { ...last, ...newest, at: newest.at || last.at }]
      : [...old, newest];
  }
  next = next.slice(-12);
  for (const x of next) x.at ||= old.find((o) => same(o, x))?.at || now;
  const changed = JSON.stringify(next) !== JSON.stringify(old);
  p.trail = next;
  return changed;
}

export const stores = {
  ml: "Mercado Livre",
  am: "Amazon",
  sh: "Shopee",
  web: "Outros sites",
};
export const pending = (p) =>
  p.status === "Entrega concluída" && p.pending === true;
export const finished = (p) =>
  !pending(p) && ["Entrega concluída", "Cancelada"].includes(p.status);
export const closed = (p) => finished(p) || pending(p);
// Alert steps, in delivery order. Ranked steps only move forward.
export const steps = {
  prep: { label: "Pedido em preparação", rank: 1 },
  transit: { label: "Pedido enviado", rank: 2 },
  today: { label: "Chega hoje" },
  out: { label: "Saiu para entrega", rank: 3 },
  near: { label: "Entrega perto de você", rank: 4 },
  pickup: { label: "Pronto para retirada", rank: 5 },
  delivered: { label: "Pacote entregue", rank: 6 },
  late: { label: "Entrega atrasada" },
  attempt: { label: "Tentativa de entrega sem sucesso" },
  canceled: { label: "Pedido cancelado" },
};
const stepByStatus = {
  "Pedido realizado": "prep",
  "Em produção": "prep",
  "Em preparação": "prep",
  "Aguardando envio": "prep",
  Enviado: "transit",
  "Em trânsito": "transit",
  "Entrega prevista para hoje": "today",
  "Saiu para entrega": "out",
  "Pronta para retirada": "pickup",
  "Entrega concluída": "delivered",
  "Entrega atrasada": "late",
  "Tentativa de entrega sem sucesso": "attempt",
  Cancelada: "canceled",
};
export const stepOf = (status) =>
  status.startsWith("Está perto") ? "near" : stepByStatus[status] || "";
const rank = (status) => steps[stepOf(status)]?.rank || 0;
export const reached = (p) =>
  Math.max(0, ...Object.keys(p.steps || {}).map((k) => steps[k]?.rank || 0));
const sameDay = (a, b) =>
  new Date(a).toDateString() === new Date(b).toDateString();

// Record a step on the parcel. Returns true only the first time it is reached.
export function markStep(p, key, now) {
  const done = (p.steps ||= {});
  const lastRoute = Math.max(done.out || 0, done.near || 0);
  // A failed attempt allows one new delivery round on a later day.
  if (["out", "near"].includes(key)) {
    if (done.attempt > lastRoute && !sameDay(done.attempt, now)) {
      delete done.out;
      delete done.near;
    }
  } else if (
    key === "attempt" &&
    done.attempt < lastRoute &&
    !sameDay(done.attempt, now)
  )
    delete done.attempt;
  if (done[key]) return false;
  const top = reached(p);
  if (steps[key].rank ? top > steps[key].rank : key === "today" && top >= 3)
    return false;
  done[key] = now;
  return true;
}

// Steps belong to the parcel, so the store and the carrier share one alert.
function announce(db, p, status, now, known) {
  const key = stepOf(status);
  const root = owner(db, p.id) || p;
  const seen = !!root.steps;
  const moving = reached(root) > 0;
  if (!key) {
    if (status.startsWith("Entrega prevista")) root.steps ||= {};
    return { alert: false };
  }
  const news = markStep(root, key, now);
  const fresh = root.fresh;
  if (steps[key].rank) delete root.fresh;
  // The first reading of an existing order is a starting point, not news.
  const relevant =
    key === "delivered"
      ? pending(p)
      : key === "canceled"
        ? known && seen
        : ["out", "near", "pickup"].includes(key) ||
          fresh ||
          (steps[key].rank ? moving : seen);
  return {
    step: key,
    alert: Boolean(
      news && relevant && db.alerts && !(db.muted || []).includes(key),
    ),
  };
}
export function confirmDelivery(p, now = Date.now()) {
  if (!p || finished(p)) return;
  p.status = "Entrega concluída";
  p.pending = false;
  p.archived = false;
  p.confirmedAt = now;
  p.updated = now;
  p.error = "";
  p.eta = "";
  p.probe = false;
  markStep(p, "delivered", now);
  p.events.unshift({
    status: "Recebimento confirmado por você",
    eta: "",
    at: now,
  });
}
export function expireRoute(p, now = Date.now()) {
  if (!route(p) || now - p.updated < (near(p) ? 180000 : 900000)) return false;
  p.status = "Aguardando atualização";
  p.eta = "";
  p.error = "";
  return true;
}
export function reconcile(db, now = Date.now()) {
  db.items = db.items.filter(
    (p) =>
      p.manual ||
      p.alias ||
      p.store !== "sh" ||
      !/^download[_-]qr[_-]code$/i.test(p.title),
  );
  for (const p of db.items.flatMap(feeds)) {
    // Earlier imports treated a digital order with no shipping status as a parcel.
    if (
      p.store === "am" &&
      !p.manual &&
      !p.alias &&
      p.status === "Aguardando atualização" &&
      p.events.every((e) => e.status === "Aguardando atualização")
    ) {
      p.probe = true;
    }
    p.error = "";
    expireRoute(p, now);
    if (closed(p)) p.eta = "";
  }
  // Older versions did not store steps. Rebuild them so an update stays silent.
  for (const p of db.items) {
    if (p.steps) continue;
    const past = feeds(p)
      .flatMap((x) => [
        ...(x.events || []),
        { status: x.status, at: x.updated || now },
      ])
      .sort((a, b) => a.at - b.at);
    for (const e of past) {
      const key = stepOf(e.status || "");
      if (key) markStep(p, key, e.at || now);
      else if (e.status?.startsWith("Entrega prevista")) p.steps ||= {};
    }
  }
  if (!db.cleaned) {
    db.items.flatMap(feeds).forEach(cleanEvents);
    db.cleaned = true;
  }
  db.muted ||= [];
  db.seen ||= Object.fromEntries(
    db.items.filter((p) => !p.manual).map((p) => [p.store, true]),
  );
}
export const near = (p) => p.status.startsWith("Está perto");
export const route = (p) => near(p) || p.status === "Saiu para entrega";
export const codeFor = (url) =>
  new URL(url).searchParams.get("packId") ||
  url.match(
    /(?:my[-_]purchases\/|purchase\/order\/|orderId=|orderNumber=|order_id=|compras\/)([\w-]{6,})/i,
  )?.[1] ||
  "";
export const initial = () => ({
  items: [],
  radius: 1000,
  alerts: true,
  paused: [],
  muted: [],
  seen: {},
});
export function urlOK(url, store) {
  try {
    const u = new URL(url),
      dom = {
        ml: "mercadolivre.com.br",
        am: "amazon.com.br",
        sh: "shopee.com.br",
      }[store];
    if (store === "web")
      return (
        url.length <= 2048 &&
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.port &&
        u.hostname.includes(".") &&
        !/(?:\.(?:local|localhost|internal|lan)|\.\d+)\.?$/i.test(u.hostname) &&
        !/(?:^|[/?#&.=])(password|signin|login|sessionid|oauth|signout|logout|access_token|refresh_token|id_token)(?:[/?#&.=]|$)/i.test(
          url,
        )
      );
    return (
      u.protocol === "https:" &&
      (u.hostname === dom || u.hostname.endsWith("." + dom)) &&
      !u.username &&
      !u.password &&
      !u.port &&
      !/password|oauth|sessionid|login|signout|logout|signin|token/i.test(
        url,
      ) &&
      /purchase|order|tracking|tracker|shipment|compra|pedido|ship-track|progress|envio|rastre|shipping|pacote|delivery/i.test(
        u.pathname,
      )
    );
  } catch {
    return false;
  }
}
export const feeds = (p) => (p.carrier ? [p, p.carrier] : [p]);
export const owner = (db, id) =>
  id && db.items.find((p) => p.id === id || p.carrier?.id === id);
export function trackingKey(url) {
  if (!urlOK(url, "web")) return "";
  const u = new URL(url);
  const code =
    u.hostname === "app.loggi.com" &&
    u.pathname.match(/^\/rastreador\/([\w-]{5,})\/?$/i);
  if (code) return "loggi:" + code[1].toUpperCase();
  for (const key of [...u.searchParams.keys()])
    if (/^utm_/i.test(key)) u.searchParams.delete(key);
  return u.href;
}

// Keep a separate polling id and event history for each site.
export function attachCarrier(db, p, url) {
  if (
    !db.items.includes(p) ||
    p.archived ||
    closed(p) ||
    p.carrier ||
    !urlOK(url, "web") ||
    !p.url ||
    new URL(p.url).hostname === new URL(url).hostname
  )
    return;
  const key = trackingKey(url);
  let c = db.items
    .flatMap(feeds)
    .find((x) => x.store === "web" && trackingKey(x.url) === key);
  if (c && (!db.items.includes(c) || c.archived || c.carrier || finished(c)))
    return;
  if (!c) c = add(db, "web", url, "");
  db.items.splice(db.items.indexOf(c), 1);
  p.alias ||= c.alias;
  if (c.steps) p.steps = { ...c.steps, ...p.steps };
  p.carrier = c;
  return c;
}

export function removeFeed(db, p, id) {
  if (!db.items.includes(p)) return;
  const c = p.carrier;
  if (!c) {
    if (id === p.id) p.archived = true;
    return;
  }
  if (id !== p.id && id !== c.id) return;
  delete p.carrier;
  c.alias = p.alias || c.alias || p.title;
  if (p.steps) c.steps = { ...p.steps };
  db.items.push(c);
  const removed = id === p.id ? p : c;
  removed.archived = true;
  return removed === p ? c : p;
}

const newestTrail = (p, c) =>
  (c.trail?.at(-1)?.at || 0) >= (p.trail?.at(-1)?.at || 0)
    ? c.trail || p.trail
    : p.trail;
export function summary(p, history = false) {
  const c = p?.carrier;
  if (!c) return p;
  const primary =
    closed(p) ||
    (route(p) && !closed(c) && !route(c)) ||
    ((c.error || !c.updated) && !closed(c))
      ? p
      : c;
  return {
    ...p,
    status: primary.status,
    pending: primary.pending,
    updated: primary.updated,
    trail: newestTrail(p, c),
    eta: closed(primary) ? "" : primary.eta || p.eta || c.eta,
    events: history
      ? feeds(p)
          .flatMap((x) =>
            x.events.map((e) => ({ ...e, site: new URL(x.url).hostname })),
          )
          .sort((a, b) => b.at - a.at)
      : (p.events[0]?.at || 0) >= (c.events[0]?.at || 0)
        ? p.events
        : c.events,
  };
}

export function add(db, store, url, alias) {
  const code = store === "web" ? "" : codeFor(url);
  let p = db.items
    .flatMap(feeds)
    .find(
      (x) =>
        x.store === store &&
        (x.url === url ||
          (store === "web" && trackingKey(x.url) === trackingKey(url)) ||
          (code && x.code === code && (!x.url || store === "ml"))),
    );
  if (!p) {
    p = {
      id: crypto.randomUUID(),
      store,
      code,
      title:
        "Pacote · " +
        (store === "web"
          ? new URL(url).hostname.replace(/^www\./, "")
          : stores[store]),
      status: "Aguardando consulta",
      events: [],
      updated: 0,
    };
    db.items.unshift(p);
  }
  p.url = url;
  p.archived = false;
  p.manual = true;
  const root = owner(db, p.id);
  root.archived = false;
  if (alias) root.alias = alias;
  return p;
}
const shiftedEta = (p, prev, eta) => eta && prev && prev !== eta && !p.probe;
// A page that alternates between two texts must not fill the history.
function logEvent(p, status, now) {
  for (const e of p.events) {
    if (now - e.at > 86400000 || stepOf(e.status) === "attempt") break;
    if (e.status === status && (e.eta || "") === (p.eta || "")) return;
  }
  p.events.unshift({ status, eta: p.eta || "", at: now });
  p.events = p.events.slice(0, 35);
}
function cleanEvents(p) {
  const seen = new Set();
  p.events = (p.events || [])
    .slice()
    .reverse()
    .filter((e) => {
      const key = [e.status, e.eta || "", new Date(e.at).toDateString()].join();
      return !seen.has(key) && seen.add(key);
    })
    .reverse();
}
export function update(db, store, item, id, now = Date.now()) {
  let { title, code, url, status, eta } = item;
  url = urlOK(url, store) ? url : "";
  if (!status || (!url && !code && !title)) return;
  if (store === "sh" && status.startsWith("Está perto")) return;
  let p = id
    ? db.items.flatMap(feeds).find((x) => x.id === id && x.store === store)
    : db.items.find(
        (x) =>
          x.store === store &&
          ((url && x.url === url) ||
            (code &&
              code === x.code &&
              (store === "ml" ||
                store === "sh" ||
                !title ||
                x.title === title ||
                (store === "am" && title.startsWith(x.title + " + ")) ||
                x.manual)) ||
            (!code && !url && title === x.title)),
      );
  if (id && (!p || (code && p.code && p.code !== code))) return;
  const known = !!p && !p.probe;
  if (p && (p.archived || closed(p))) {
    if (
      title &&
      (!p.title ||
        (store === "am" && title.startsWith(p.title + " + ")) ||
        p.title === "Imagem do produto" ||
        p.title.startsWith("Pacote ·"))
    )
      p.title = title;
    return;
  }
  // The historical row supplies a refreshed link, not proof of receipt.
  if (p && status === "Verificando histórico") {
    const changed = url && url !== p.url;
    if (url) p.url = url;
    if (route(p) || p.status === "Entrega prevista para hoje") {
      p.status = "Aguardando atualização";
      p.eta = "";
    }
    return {
      p,
      alert: false,
      recheck: changed || (!p.probe && !p.detail),
      historical: true,
    };
  }
  if (!p) {
    p = {
      id: crypto.randomUUID(),
      store,
      title: title || "Pacote · " + stores[store],
      url,
      code,
      events: [],
      status: "",
      updated: 0,
      probe: status === "Verificando histórico",
    };
    // After the first import, a new order in the list is worth announcing.
    if (!id && code && !p.probe && db.seen?.[store]) p.fresh = true;
    db.items.push(p);
  }
  if (status !== "Verificando histórico" && status !== "Aguardando atualização")
    p.probe = false;
  if (
    !id &&
    p.detail &&
    now - p.detail < 900000 &&
    rank(status) < rank(p.status) &&
    !["late", "attempt", "canceled"].includes(stepOf(status))
  )
    // The order page is more precise than the list. Keep its status.
    return { p, ...announce(db, p, status, now, known) };
  const old = p.status,
    prev = p.eta;
  if (!p.code && code) p.code = code;
  if (
    title &&
    (!id || p.title.startsWith("Pacote ·") || p.title === "Imagem do produto")
  )
    p.title = title;
  if (url && !id && !p.manual) p.url = url;
  if (finished({ status })) {
    eta = "";
    p.eta = "";
    p.pending = status === "Entrega concluída" && known;
  } else if (eta) p.eta = eta;
  if (
    !eta &&
    prev &&
    new Date(p.updated).toDateString() !== new Date(now).toDateString()
  )
    p.eta = "";
  p.updated = now;
  p.error = "";
  if (id) p.detail = now;
  const measured =
    store !== "sh" &&
    Number.isFinite(item.meters) &&
    ["Em trânsito", "Saiu para entrega", "Entrega prevista para hoje"].includes(
      status,
    );
  if (measured && item.meters <= db.radius) status = "Está perto";
  // A forecast such as "Chegará hoje" is not a step back from the current step.
  if (
    (stepOf(status) === "today" || status === "Entrega prevista") &&
    rank(old) >= 1 &&
    rank(old) <= 3
  ) {
    const notice = announce(db, p, status, now, known);
    if (shiftedEta(p, prev, eta)) logEvent(p, old, now);
    return { p, ...notice };
  }
  p.status = status;
  const changed = status !== old,
    shift = eta && prev && prev !== eta;
  if ((changed || shift) && !p.probe) logEvent(p, status, now);
  return { p, ...announce(db, p, status, now, known) };
}
export function nextTask(db, s, now) {
  if (s.busy || s.connecting || db.paused.includes(s.id) || now < s.retry)
    return null;
  if (s.id !== "web" && s.list <= now) return { id: "", url: "" };
  return (
    db.items
      .filter((p) => !p.archived && !closed(summary(p)))
      .flatMap(feeds)
      .filter(
        (p) =>
          p.store === s.id &&
          !p.archived &&
          !closed(p) &&
          p.url &&
          (s.due[p.id] || 0) <= now,
      )
      .sort(
        (a, b) =>
          Number(!!a.probe) - Number(!!b.probe) ||
          (s.due[a.id] || 0) - (s.due[b.id] || 0),
      )[0] || null
  );
}

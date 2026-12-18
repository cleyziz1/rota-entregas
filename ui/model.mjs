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
  for (const p of db.items) {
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
export function add(db, store, url, alias) {
  const code = store === "web" ? "" : codeFor(url);
  let p = db.items.find(
    (x) =>
      x.store === store &&
      (x.url === url ||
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
  if (alias) p.alias = alias;
  return p;
}
export function update(db, store, item, id, now = Date.now()) {
  let { title, code, url, status, eta } = item;
  url = urlOK(url, store) ? url : "";
  if (!status || (!url && !code && !title)) return;
  if (store === "sh" && status.startsWith("Está perto")) return;
  let p = id
    ? db.items.find((x) => x.id === id && x.store === store)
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
    db.items.push(p);
  }
  if (status !== "Verificando histórico" && status !== "Aguardando atualização")
    p.probe = false;
  if (
    !id &&
    p.detail &&
    now - p.detail < 900000 &&
    ["Em trânsito", "Entrega prevista para hoje"].includes(status) &&
    route(p)
  )
    return;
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
  p.status = status;
  const changed = status !== old,
    shift = eta && prev && prev !== eta;
  if ((changed || shift) && !p.probe)
    p.events.unshift({ status, eta: p.eta, at: now });
  p.events = p.events.slice(0, 35);
  const returning =
    old.startsWith("Está perto") &&
    ["Em trânsito", "Saiu para entrega", "Entrega prevista para hoje"].includes(
      status,
    );
  const repeat =
    near(p) &&
    p.lastNear &&
    now - p.lastNear < 600000 &&
    !status.includes("iminente");
  const alert = Boolean(
    db.alerts &&
    (changed || shift) &&
    (pending(p) ||
      (old &&
        old !== "Aguardando consulta" &&
        old !== "Verificando histórico") ||
      route(p) ||
      status.includes("retirada")) &&
    !repeat &&
    !returning,
  );
  if (alert && near(p)) p.lastNear = now;
  return { p, alert };
}
export function nextTask(db, s, now) {
  if (s.busy || s.connecting || db.paused.includes(s.id) || now < s.retry)
    return null;
  if (s.id !== "web" && s.list <= now) return { id: "", url: "" };
  return (
    db.items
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

import {
  createElement,
  Package,
  PackageCheck,
  Truck,
  MapPin,
  ArrowUpRight,
  Plus,
  Search,
  RefreshCw,
  Boxes,
  Archive,
  Settings2,
  History,
  Bell,
  BellOff,
  ChevronRight,
  ChevronLeft,
  Check,
  CheckCheck,
  Link2,
  Store,
  Clock3,
  Radio,
  LocateFixed,
  X,
  Ellipsis,
  ArrowLeft,
  PenLine,
  EyeOff,
  Power,
  RotateCcw,
  Pause,
  Play,
  Map as MapIcon,
  Navigation,
  AlertCircle,
  CalendarDays,
  ShieldCheck,
  ExternalLink,
  SlidersHorizontal,
  ClipboardPaste,
  Info,
  Monitor,
  Unplug,
  ShoppingBag,
  Route,
} from "lucide";
import L from "leaflet";
import {
  stores,
  initial,
  urlOK,
  update,
  add,
  nextTask,
  finished,
  pending,
  closed,
  reconcile,
  confirmDelivery,
  expireRoute,
  near,
  route,
} from "./model.mjs";
const $ = (s) => document.querySelector(s),
  bridge = window.chrome?.webview;
const icons = {
  Package,
  PackageCheck,
  Truck,
  MapPin,
  ArrowUpRight,
  Plus,
  Search,
  RefreshCw,
  Boxes,
  Archive,
  Settings2,
  History,
  Bell,
  BellOff,
  ChevronRight,
  ChevronLeft,
  Check,
  CheckCheck,
  Link2,
  Store,
  Clock3,
  Radio,
  LocateFixed,
  X,
  Ellipsis,
  ArrowLeft,
  PenLine,
  EyeOff,
  Power,
  RotateCcw,
  Pause,
  Play,
  MapIcon,
  Navigation,
  AlertCircle,
  CalendarDays,
  ShieldCheck,
  ExternalLink,
  SlidersHorizontal,
  ClipboardPaste,
  Info,
  Monitor,
  Unplug,
  ShoppingBag,
  Route,
};
const I = (key, size = 19) =>
  createElement(icons[key], { width: size, height: size, "stroke-width": 1.85 })
    .outerHTML;
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const send = (action, params = {}) =>
  bridge?.postMessage({ action, ...params });
const fmt = (t, opts) => new Date(t).toLocaleString("pt-BR", opts);
const hour = (t) => fmt(t, { hour: "2-digit", minute: "2-digit" });
const date = (t) =>
  fmt(t, { day: "2-digit", month: "short" }).replaceAll(".", "");
const elapsed = (t) =>
  !t
    ? "Sem leitura"
    : Date.now() - t < 60000
      ? "Agora"
      : Date.now() - t < 3600000
        ? Math.floor((Date.now() - t) / 60000) + " min atrás"
        : date(t) + " · " + hour(t);
let db = initial(),
  canSave = true;
try {
  db = JSON.parse(localStorage.getItem("rota-v2")) || db;
} catch {
  canSave = false;
}

reconcile(db);
const save = () => {
  try {
    if (canSave) localStorage.setItem("rota-v2", JSON.stringify(db));
    else toast("Não foi possível ler o histórico local.");
  } catch {
    toast("Não foi possível gravar o histórico.");
  }
};
const sources = Object.keys(stores).map((id) => ({
  id,
  busy: false,
  state: "waiting",
  list: 0,
  due: {},
  retry: 0,
  check: 0,
}));
const source = (id) => sources.find((s) => s.id === id),
  geo = new Map();
let page = "active",
  filter = "",
  selected = "",
  query = "",
  map,
  mapKey = "",
  started = false,
  toastTimer,
  expanded = false,
  motion = 0,
  markers = [],
  line,
  pan = false;
function toast(t) {
  const el = $("#toast");
  el.textContent = t;
  el.className = "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ""), 3500);
}
const current = () => db.items.find((p) => p.id === selected);
const siteName = (p) =>
  p.store === "web"
    ? new URL(p.url).hostname.replace(/^www\./, "")
    : stores[p.store];
const paused = (id) => db.paused.includes(id);
function poll() {
  let expired = false;
  for (const p of db.items)
    if (expireRoute(p)) {
      geo.delete(p.id);
      expired = true;
    }
  if (expired) {
    save();
    if (!document.hidden) render();
  }
  for (const [id, g] of geo)
    if (Date.now() - g.at >= 120000) {
      geo.delete(id);
      if (selected === id) render();
    }
  let room = 2 - sources.filter((s) => s.busy).length;
  for (const s of sources) {
    if (!room) break;
    const job = nextTask(db, s, Date.now());
    if (!job) continue;
    room--;
    s.busy = true;
    s.start = Date.now();
    send("sync", { store: s.id, id: job.id, url: job.url });
  }
  connectionUI();
}
function ask(p) {
  if (!p || (closed(p) && !pending(p)) || $("#modal").open) return;
  const target = 'data-id="' + p.id + '"';
  modal(
    "Você recebeu este pacote?",
    '<div class="receipt">' +
      logo(p.store) +
      "<div><small>" +
      esc(siteName(p)) +
      "</small><strong>" +
      esc(p.alias || p.title) +
      '</strong></div></div><p>Ao confirmar, o pacote vai para Finalizadas somente no Rota. Nada será enviado à loja.</p><div class="actions">' +
      button("confirm", "Sim, recebi", "Check", "dark", target) +
      button("later", "Ainda não", null, "outline", target) +
      "</div>",
  );
}
function promptNext() {
  if (document.hidden || $("#modal").open) return;
  const p = db.items.find((p) => pending(p) && !p.archived && !p.asked);
  if (p) {
    p.asked = true;
    save();
    ask(p);
  }
}
function connections() {
  return (
    '<div class="config">' +
    sources
      .map(
        (s) =>
          '<div class="card storebox"><div class="line">' +
          logo(s.id) +
          '<div class="text"><h2>' +
          stores[s.id] +
          '</h2><small data-status="' +
          s.id +
          '"></small></div>' +
          tool(
            "pause",
            paused(s.id) ? "Retomar" : "Pausar",
            paused(s.id) ? "Play" : "Pause",
            'data-id="' + s.id + '"',
          ) +
          "</div><p>" +
          (s.id === "web"
            ? "Cole a página inicial da loja ou um link direto da transportadora. Abra um pedido e escolha “Usar esta página” para acompanhá-lo."
            : explain(s)) +
          '</p><div class="actions">' +
          (s.id === "web"
            ? button("add", "Adicionar site", "Link2", "dark")
            : button(
                "login",
                s.state === "ok" ? "Ver pedidos" : "Conectar conta",
                "ExternalLink",
                "dark",
                'data-id="' + s.id + '"',
              )) +
          (paused(s.id)
            ? ""
            : button(
                "sync",
                "Atualizar",
                "RefreshCw",
                "outline",
                'data-id="' + s.id + '"',
              )) +
          "</div></div>",
      )
      .join("") +
    "<p>O login ocorre em uma janela separada da loja. Após entrar, use “Voltar e sincronizar”. Se a loja recusar o acesso, o painel preserva o histórico local.</p></div>"
  );
}
function explain(s) {
  if (paused(s.id)) return "As consultas automáticas estão pausadas.";
  return {
    ok:
      "Última leitura às " +
      hour(s.check) +
      ". " +
      (s.id === "sh"
        ? "A Shopee fornece apenas atualizações de status."
        : "A localização depende dos dados compartilhados pela loja."),
    login: "Entre na sua conta para importar as entregas.",
    unknown:
      "A loja abriu, mas não foi possível identificar os pacotes. Tente adicionar o link de uma entrega.",
    error:
      "Não foi possível abrir os pedidos. Verifique sua conexão e tente novamente.",
    blank:
      "A loja devolveu uma página vazia. Abra a conta e selecione Meus pedidos.",
    waiting: "Verificando os pedidos deste computador.",
  }[s.state];
}
function settings() {
  const row = (icon, title, desc, control) =>
    '<div class="option">' +
    I(icon, 22) +
    '<div class="text"><strong>' +
    title +
    "</strong><p>" +
    desc +
    "</p></div>" +
    control +
    "</div>";
  return (
    '<div class="config card">' +
    row(
      "Bell",
      "Notificações no Windows",
      "Mudanças de status, previsão e proximidade.",
      button(
        "alerts",
        db.alerts ? "Ativadas" : "Desativadas",
        db.alerts ? "Bell" : "BellOff",
        "outline",
      ),
    ) +
    row(
      "LocateFixed",
      "Distância de aviso",
      "Usada quando o mapa permite estimar a distância em linha reta. Avisos de até 3 paradas ou 15 minutos também contam.",
      '<select id="radius" aria-label="Distância de aviso">' +
        [500, 1000, 2000]
          .map(
            (n) =>
              '<option value="' +
              n +
              '" ' +
              (n === db.radius ? "selected" : "") +
              ">" +
              (n >= 1000 ? n / 1000 + " km" : "500 m") +
              "</option>",
          )
          .join("") +
        "</select>",
    ) +
    row(
      "Radio",
      "Testar aviso",
      "Mostra uma notificação de exemplo no seu PC.",
      button("test", "Testar", "Bell", "outline"),
    ) +
    row(
      "ShieldCheck",
      "Dados neste PC",
      "Histórico e links são salvos localmente. A posição fica na memória por até dois minutos. O mapa interativo carrega imagens do OpenStreetMap.",
      "",
    ) +
    row(
      "Monitor",
      "Rodar em segundo plano",
      "Fechar a janela mantém o Rota na bandeja do Windows.",
      button("hide", "Ocultar", "EyeOff", "outline"),
    ) +
    row(
      "Power",
      "Encerrar o Rota",
      "Interrompe todas as consultas até abrir o app novamente.",
      button("exit", "Sair", "Power", "outline"),
    ) +
    "</div>"
  );
}
function render() {
  const b = $("#body"),
    focus = document.activeElement?.id === "search",
    pos = focus ? $("#search").selectionStart : 0;
  const scroll = $("main").scrollTop,
    rows = $(".rows")?.scrollTop || 0;
  sidebar();
  top();
  const retained = map?.getContainer();
  b.innerHTML =
    page === "stores"
      ? connections()
      : page === "settings"
        ? settings()
        : '<div class="grid">' + list() + detail(current()) + "</div>";
  connectionUI();
  if ($(".rows")) $(".rows").scrollTop = rows;
  if (focus && $("#search")) {
    $("#search").focus();
    $("#search").setSelectionRange(pos, pos);
  }
  $("main").scrollTop = scroll;
  if (retained && $("#map") && mapKey === selected)
    $("#map").replaceWith(retained);
  else if (map) {
    map.remove();
    map = null;
    pan = false;
    expanded = false;
  }
  drawMap(current());
  promptNext();
}
function modal(title, content) {
  const m = $("#modal");
  m.innerHTML =
    '<div class="line"><h2>' +
    title +
    "</h2>" +
    tool("close", "Fechar", "X") +
    "</div>" +
    content;
  if (!m.open) m.showModal();
}
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    query = e.target.value;
    render();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "radius") {
    db.radius = +e.target.value;
    save();
    toast("Distância atualizada");
  }
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "new") {
    send("validate", { url: $("#url").value.trim() });
    return;
  }
  if (current()) {
    current().alias = $("#name").value.trim();
    save();
    render();
  }
  $("#modal").close();
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const { a, id } = b.dataset,
    p = current(),
    s = source(id);
  switch (a) {
    case "received":
      ask(p);
      return;
    case "later":
      $("#modal").close();
      toast("O pacote continua em Entregas até você confirmar.");
      promptNext();
      return;
    case "confirm": {
      const target = db.items.find((item) => item.id === id);
      if (!target) return;
      confirmDelivery(target);
      geo.delete(id);
      send("stopMap", { store: target.store, id });
      $("#modal").close();
      toast("Recebimento confirmado. Pacote em Finalizadas.");
      break;
    }
    case "expand":
      expanded = !expanded;
      $(".visual").classList.toggle("big", expanded);
      map?.invalidateSize();
      return;
    case "center":
      pan = false;
      drawMap(current());
      return;
    case "nav":
      page = id;
      filter = "";
      query = "";
      selected = "";
      $("main").scrollTop = 0;
      break;
    case "filter":
      filter = id;
      break;
    case "select":
      selected = id;
      break;
    case "refresh":
      refresh();
      toast("Verificando as lojas ativas");
      return;
    case "sync":
      refresh(id);
      toast("Verificando " + stores[id]);
      return;
    case "pause":
      if (paused(id)) {
        db.paused = db.paused.filter((i) => i !== id);
        refresh(id);
      } else {
        db.paused.push(id);
        send("pause", { store: id });
      }
      break;
    case "login":
    case "official": {
      const store = id || p.store;
      if (store === "web" && source(store).connecting) {
        toast("Termine a conexão aberta primeiro.");
        return;
      }
      source(store).connecting = true;
      db.paused = db.paused.filter((i) => i !== store);
      send("login", {
        store,
        id: p?.id || "",
        url: a === "official" ? p.url || "" : "",
      });
      break;
    }
    case "shop":
      page = "stores";
      setTimeout(
        () =>
          document
            .querySelector('[data-status="' + id + '"]')
            .closest(".storebox")
            ?.scrollIntoView({ behavior: "smooth", block: "center" }),
        0,
      );
      break;
    case "close":
      $("#modal").close();
      return;
    case "alerts":
      db.alerts = !db.alerts;
      toast(db.alerts ? "Avisos ativados" : "Avisos silenciados");
      break;
    case "archive":
      p.archived = !p.archived;
      if (p.archived) {
        geo.delete(p.id);
        send("stopMap", { store: p.store, id: p.id });
      }
      toast(p.archived ? "Pacote arquivado" : "Pacote restaurado");
      if (!p.archived) refresh(p.store);
      break;
    case "test":
      send("notify", {
        message: "Tudo pronto para receber seus avisos de entrega.",
      });
      toast("Teste enviado ao Windows");
      return;
    case "hide":
    case "exit":
      send(a);
      return;
    case "edit":
      modal(
        "Renomear pacote",
        '<form><label>Nome do pacote<input id="name" maxlength="85" value="' +
          esc(p.alias || p.title) +
          '"></label><button class="primary">Salvar nome</button></form>',
      );
      return;
    case "add":
      modal(
        "Adicionar entrega",
        '<p>Cole o link HTTPS do pedido ou da transportadora. Com a página inicial, entre na conta, abra um pedido e clique em “Usar esta página”.</p><form id="new"><label>Site ou link de rastreio<input type="url" id="url" maxlength="2048" required placeholder="https://…" autofocus></label><label>Apelido (opcional)<input id="name" maxlength="85" placeholder="Ex. Fone de ouvido"></label><p id="feedback" role="alert"></p><button class="primary">' +
          I("Plus", 17) +
          "Acompanhar pacote</button></form>",
      );
      return;
  }
  save();
  render();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && expanded) $('[data-a="expand"]')?.click();
});

function refresh(id) {
  for (const s of sources.filter((s) => !id || s.id === id)) {
    s.list = 0;
    s.retry = 0;
    s.due = {};
    s.fail = 0;
  }
  poll();
}
function receive({ data: m }) {
  const s = source(m.store),
    now = Date.now();
  if (m.type === "start" && !started) {
    started = true;
    poll();
    return;
  }
  if (m.type === "tick") {
    poll();
    return;
  }
  if (m.type === "shown") {
    render();
    poll();
    return;
  }
  if (m.type === "refresh") {
    refresh();
    return;
  }
  if (m.type === "closed") {
    s.alias = "";
    s.connecting = false;
    refresh(m.store);
    render();
    return;
  }
  if (m.type === "capture" && s?.id === "web" && urlOK(m.url, "web")) {
    const existing = db.items.find((p) => p.store === "web" && p.id === m.id);
    const duplicate = db.items.find(
      (p) => p.store === "web" && p.url === m.url,
    );
    const p = duplicate || existing || add(db, "web", m.url, s.alias);
    if (p.url !== m.url && p.title.startsWith("Pacote ·"))
      p.title = "Pacote · " + new URL(m.url).hostname;
    p.url = m.url;
    p.archived = false;
    selected = p.id;
    page = finished(p) ? "done" : "active";
    filter = query = "";
    receive({ data: { ...m, type: "view", state: "ok" } });
    toast("Página de rastreio salva");
    return;
  }
  if (m.type === "validated") {
    if (!$("#modal").open || !$("#url")) return;
    if (
      !s ||
      !urlOK(m.url, s.id) ||
      (s.id !== "web" &&
        /\/(purchase|purchases\/list|order-history|your-orders|compras)\/?$/.test(
          new URL(m.url).pathname,
        ))
    ) {
      $("#feedback").textContent =
        "Cole um endereço HTTPS público da loja ou transportadora, sem dados de login.";
      return;
    }
    const target = new URL(m.url);
    if (
      s.id === "web" &&
      ["/", "/sales/order/history/", "/sales/order/history"].includes(
        target.pathname,
      ) &&
      !target.search &&
      !target.hash
    ) {
      if (s.connecting) {
        $("#feedback").textContent = "Termine a conexão aberta primeiro.";
        return;
      }
      s.alias = $("#name").value.trim();
      s.connecting = true;
      db.paused = db.paused.filter((id) => id !== s.id);
      $("#modal").close();
      const official = [
        "www.oficialfarma.com.br",
        "oficialfarma.com.br",
      ].includes(target.hostname);
      send("login", {
        store: "web",
        url: official
          ? "https://www.oficialfarma.com.br/sales/order/history/"
          : target.href,
      });
      save();
      render();
      return;
    }
    const p = add(db, s.id, m.url, $("#name").value.trim());
    selected = p.id;
    page = finished(p) ? "done" : "active";
    filter = "";
    query = "";
    db.paused = db.paused.filter((id) => id !== s.id);
    s.retry = 0;
    s.list = now + 120000;
    s.due[p.id] = 0;
    save();
    $("#modal").close();
    render();
    poll();
    toast("Pacote adicionado");
    return;
  }
  const openView = m.type === "view";
  if (openView && s && !paused(s.id)) {
    const item = m.result.items[0];
    const tracked =
      !m.result.list &&
      item &&
      db.items.find(
        (p) =>
          p.store === s.id &&
          ((item.code && p.code === item.code) || p.url === item.url),
      );
    m = { ...m, id: tracked?.id || "", state: "ok" };
  }
  const liveUpdate = m.type === "live";
  if ((!liveUpdate && !openView && m.type !== "result") || !s) return;
  if (!liveUpdate && !openView) s.busy = false;
  if (paused(s.id) || (s.connecting && !openView && !liveUpdate)) return;
  if (m.state === "busy") {
    s.retry = now + 5000;
    return;
  }
  const detail = m.id && db.items.find((p) => p.id === m.id);
  if (liveUpdate && (!detail || detail.archived || closed(detail))) return;
  const previous = detail && detail.events[0];
  if (detail && m.result?.list && m.state === "ok") {
    // Old tracking links sometimes redirect to the current order list.
    for (const item of m.result.items) {
      if (
        item.code === detail.code &&
        item.url &&
        urlOK(item.url, m.store) &&
        detail.url !== item.url
      ) {
        detail.url = item.url;
        s.due[m.id] = now + 1000;
      }
    }
    s.state = "ok";
    s.check = now;
    detail.error = "";
    if (!(s.due[m.id] > now)) s.due[m.id] = now + 90000;
    save();
    if (!document.hidden) render();
    poll();
    return;
  }
  if (
    m.state === "ok" &&
    (!m.id || (!m.result.list && m.result.items.length === 1))
  ) {
    s.check = now;
    s.state = "ok";
    s.fail = 0;
    s.retry = 0;
    if (!m.id) s.list = now + 90000;
    for (const item of m.result.items) {
      const result = update(db, m.store, item, m.id, now);
      if (!result) continue;
      const { p, alert } = result;
      if (result.historical) {
        geo.delete(p.id);
        send("stopMap", { store: p.store, id: p.id });
      }
      if (result.recheck) s.due[p.id] = 0;
      if (m.id && s.id !== "sh" && !closed(p))
        geo.set(p.id, {
          at: now,
          driver: item.driver,
          neutral: item.neutral,
          home: item.home,
          meters: item.meters,
          image: liveUpdate ? geo.get(p.id)?.image : m.image,
        });
      if (closed(p)) {
        geo.delete(p.id);
        send("stopMap", { store: p.store, id: p.id });
      }
      if (alert)
        send("notify", {
          store: p.store,
          message:
            (p.alias || p.title).slice(0, 72) +
            " • " +
            (pending(p)
              ? "Loja informou entrega. Confirme no Rota."
              : p.status) +
            (item.meters != null && near(p) ? " · distância estimada" : "") +
            (p.eta ? " · " + p.eta : ""),
        });
    }
    if (detail && !liveUpdate)
      s.due[m.id] =
        now +
        (route(detail) || geo.get(m.id)?.image || geo.get(m.id)?.driver
          ? geo.get(m.id)?.driver
            ? 75000
            : 30000
          : detail.probe
            ? 3600000
            : 120000);
  } else {
    const reason = m.state === "ok" ? "unknown" : m.state;
    if (detail) {
      detail.error = s.id === "web" ? reason : "";
      if (s.id === "web") s.state = reason;
      s.due[m.id] = now + (detail.probe ? 3600000 : 90000);
    }
    if (detail && reason === "login") s.list = now;
    if (!detail) {
      s.fail = (s.fail || 0) + 1;
      if (s.fail >= 2 || !s.check) s.state = reason;
      s.retry =
        now +
        (reason === "login"
          ? s.fail === 1
            ? 15000
            : 300000
          : Math.min(300000, 30000 * 2 ** (s.fail - 1)));
      s.list = s.retry;
    }
  }
  if (liveUpdate && detail && previous === detail.events[0]) {
    if (document.hidden || page !== "active" || selected !== detail.id) return;
    if (geo.get(m.id)?.driver && map && mapKey === m.id && $("#map")) {
      drawMap(detail);
      $(".info h3").textContent = distanceText(geo.get(m.id).meters);
      $(".map-label").lastChild.textContent = "Mapa estimado · " + hour(now);
      connectionUI();
      return;
    }
    if (!geo.get(m.id)?.driver && !map) return;
  }
  save();
  if (!document.hidden) render();
  poll();
}
bridge?.addEventListener("message", receive);
const statusLabels = {
  waiting: "Aguardando",
  login: "Entrar na conta",
  error: "Falha de conexão",
  blank: "Página vazia",
  unknown: "Aguardando leitura",
  ok: "Conectada",
};
const statusOf = (s) =>
  paused(s.id)
    ? "Pausada"
    : s.connecting
      ? "Login aberto"
      : s.busy && s.state !== "ok"
        ? "Sincronizando…"
        : statusLabels[s.state];
const logo = (id) =>
  '<span class="shop ' +
  id +
  '">' +
  (id === "web"
    ? I("Link2", 20)
    : id === "am"
      ? '<b>a</b><svg viewBox="0 0 25 7"><path d="M1 1Q12 9 23 1" fill="none" stroke="#ffa62b" stroke-width="2"/></svg>'
      : id === "sh"
        ? I("ShoppingBag", 20)
        : '<svg viewBox="0 0 38 30"><ellipse cx="19" cy="15" rx="17" ry="11" stroke="#282d53" fill="white" stroke-width="1.6"/><path d="M3 11L13 12 20 9 27 12 35 11M5 18l6-3 10 7 10-6 3 1M14 12q-6 5 2 4l4-2 8 5M10 18l3-2m0 5 3-3m0 4 2-2" fill="none" stroke="#282d53" stroke-width="1.5"/></svg>') +
  "</span>";
const button = (action, title, icon, cls = "", more = "") =>
  '<button class="' +
  cls +
  '" data-a="' +
  action +
  '" ' +
  more +
  ">" +
  (icon ? I(icon, 17) : "") +
  title +
  "</button>";
const tool = (action, label, icon, more = "") =>
  button(
    action,
    "",
    icon,
    "square",
    'aria-label="' + label + '" title="' + label + '" ' + more,
  );
const counts = (p) =>
  p.probe
    ? "checking"
    : p.archived
      ? "archive"
      : finished(p)
        ? "done"
        : "active";
const names = {
  active: "Minhas entregas",
  done: "Finalizadas",
  archive: "Arquivo",
  settings: "Preferências",
  stores: "Conexões",
};
const num = (k) => db.items.filter((p) => counts(p) === k).length;
const nav = (k, title, ic) =>
  button(
    "nav",
    title +
      (["active", "done", "archive"].includes(k)
        ? "<em>" + num(k) + "</em>"
        : ""),
    ic,
    "nav " + (k === page ? "on" : ""),
    'data-id="' + k + '"',
  );
function connectionUI() {
  for (const s of sources) {
    document.querySelectorAll('[data-status="' + s.id + '"]').forEach((el) => {
      const t = statusOf(s);
      if (el.textContent !== t) el.textContent = t;
      el.className = paused(s.id) ? "off" : s.busy ? "loading" : s.state;
    });
  }
  const b = $('[data-a="refresh"]');
  if (b)
    b.classList.toggle(
      "spin",
      sources.some((s) => s.busy),
    );
}
function sidebar() {
  $("#side").innerHTML =
    '<div class="brand"><img src="logo.svg" alt="">Rota</div><div class="section">PAINEL</div>' +
    nav("active", "Entregas", "Package") +
    nav("done", "Finalizadas", "PackageCheck") +
    nav("archive", "Arquivo", "Archive") +
    '<div class="section">LOJAS</div>' +
    sources
      .map(
        (s) =>
          '<button class="source" data-a="shop" data-id="' +
          s.id +
          '">' +
          logo(s.id) +
          "<div>" +
          stores[s.id] +
          '<small data-status="' +
          s.id +
          '"></small></div>' +
          I("ChevronRight", 14) +
          "</button>",
      )
      .join("") +
    '<div class="foot">' +
    nav("stores", "Conexões", "Link2") +
    nav("settings", "Preferências", "Settings2") +
    "</div>";
}
function top() {
  const t = Math.max(...sources.map((s) => s.check));
  $("#top").innerHTML =
    "<div><h1>" +
    names[page] +
    "</h1><p>" +
    (page === "settings"
      ? "Personalize o monitoramento no seu computador."
      : page === "stores"
        ? "Gerencie as sessões das suas lojas."
        : t
          ? "Última sincronização às " + hour(t)
          : "Acompanhe seus pacotes em um só lugar.") +
    '</p></div><div class="tools">' +
    tool("refresh", "Sincronizar agora", "RefreshCw") +
    tool(
      "alerts",
      db.alerts ? "Silenciar avisos" : "Ativar avisos",
      db.alerts ? "Bell" : "BellOff",
    ) +
    button("add", "Adicionar", "Plus", "primary") +
    "</div>";
}
const badge = (p) =>
  '<span class="badge ' +
  (finished(p)
    ? "done"
    : route(p)
      ? "hot"
      : p.error || p.status.includes("atrasada")
        ? "bad"
        : "") +
  '">' +
  esc(pending(p) ? "Confirmar recebimento" : p.status.split(" • ")[0]) +
  "</span>";
function list() {
  const arr = db.items
    .filter(
      (p) =>
        counts(p) === page &&
        (!filter || p.store === filter) &&
        [p.alias, p.title, p.code, siteName(p), p.status]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(pending(b)) - Number(pending(a)) ||
        Number(near(b)) - Number(near(a)) ||
        Number(route(b)) - Number(route(a)) ||
        (b.events[0]?.at || 0) - (a.events[0]?.at || 0),
    );
  if (!arr.some((p) => p.id === selected)) selected = arr[0]?.id || "";
  const tabs = ["", ...Object.keys(stores)]
    .map((id) =>
      button(
        "filter",
        stores[id] || "Todas",
        null,
        id === filter ? "tab active" : "tab",
        'data-id="' + id + '"',
      ),
    )
    .join("");
  return (
    '<div class="list"><div class="line"><strong>Pacotes <em>' +
    arr.length +
    '</em></strong></div><label class="search">' +
    I("Search", 17) +
    '<input id="search" type="search" placeholder="Buscar pacote ou pedido" value="' +
    esc(query) +
    '"></label><div class="tabs">' +
    tabs +
    '</div><div class="rows">' +
    (arr
      .map(
        (p) =>
          '<button data-a="select" data-id="' +
          p.id +
          '" class="row ' +
          (p.id === selected ? "selected" : "") +
          '"><div class="line">' +
          logo(p.store) +
          '<div class="text"><small>' +
          esc(siteName(p)) +
          (p.code ? " · …" + esc(p.code.slice(-5)) : "") +
          "</small><strong>" +
          esc(p.alias || p.title) +
          "</strong></div>" +
          I("ChevronRight", 16) +
          '</div><div class="line">' +
          badge(p) +
          "<small>" +
          elapsed(p.updated) +
          "</small></div></button>",
      )
      .join("") ||
      '<div class="none">' +
        I("Boxes", 30) +
        "<strong>" +
        (query || filter
          ? "Nenhum resultado"
          : page === "active"
            ? "Sem pacotes ativos"
            : "Nenhum pacote aqui") +
        "</strong><p>" +
        (query || filter
          ? "Experimente outro filtro."
          : page === "active"
            ? "Conecte uma loja ou cole o link do rastreio."
            : "Os pacotes aparecem aqui quando " +
              (page === "done"
                ? "você confirma o recebimento ou a loja informa um cancelamento."
                : "você os arquiva.")) +
        "</p></div>") +
    "</div></div>"
  );
}
function empty() {
  return (
    '<div class="empty card"><img class="city" src="cidade.svg" alt=""><div class="intro"><span class="kicker">' +
    I("Route", 16) +
    " RASTREAMENTO</span><h2>" +
    (page === "active"
      ? "Tudo pronto para a próxima entrega."
      : "Seu histórico de entregas") +
    '</h2><p>O Rota acompanha as atualizações das lojas e avisa quando uma entrega se aproxima, se houver dados de localização.</p><div class="actions">' +
    button("nav", "Ver conexões", "Link2", "dark", 'data-id="stores"') +
    button("add", "Colar link", "ClipboardPaste", "outline") +
    "</div></div></div>"
  );
}
function distanceText(meters) {
  return (
    "Cerca de " +
    (meters >= 1000
      ? (meters / 1000).toFixed(1).replace(".", ",") + " km"
      : Math.max(50, Math.round(meters / 50) * 50) + " m") +
    " em linha reta"
  );
}
function detail(p) {
  if (!p) return empty();
  const g = live(p),
    s = source(p.store);
  const geoLabel = g?.driver
    ? "Mapa estimado"
    : g?.image
      ? "Mapa da loja"
      : p.store === "sh"
        ? "Somente status"
        : finished(p)
          ? "Rastreio encerrado"
          : "Sem localização";
  const warning = closed(p)
    ? ""
    : paused(p.store)
      ? "Monitoramento pausado"
      : p.store === "web"
        ? p.error === "login"
          ? "Entre no site para consultar o pedido."
          : p.error === "error"
            ? "Não foi possível abrir o link."
            : p.error
              ? "Status não identificado. Abra o rastreio de um pacote e clique em “Usar esta página”."
              : ""
        : ["login", "error"].includes(s.state)
          ? statusOf(s)
          : "";
  return (
    '<article class="card detail"><div class="line head">' +
    logo(p.store) +
    '<div class="text"><small>' +
    esc(siteName(p)) +
    (p.code ? " · Pacote " + esc(p.code) : "") +
    '</small><h2 title="' +
    esc(p.title) +
    '">' +
    esc(p.alias || p.title) +
    "</h2></div>" +
    tool("edit", "Renomear pacote", "PenLine") +
    tool(
      "archive",
      p.archived ? "Restaurar" : "Arquivar",
      p.archived ? "RotateCcw" : "Archive",
    ) +
    "</div>" +
    (warning
      ? '<div class="warning">' +
        I("AlertCircle", 16) +
        esc(warning) +
        (p.store === "web" && !paused(p.store)
          ? button("official", "Abrir site", null, "link")
          : button(
              "shop",
              "Ver conexão",
              null,
              "link",
              'data-id="' + s.id + '"',
            )) +
        "</div>"
      : "") +
    (pending(p)
      ? '<div class="received"><div>' +
        I("PackageCheck", 30) +
        "<h3>A loja informou a entrega</h3><p>Confirme o recebimento para mover este pacote para Finalizadas.</p></div>" +
        button("received", "Confirmar recebimento", "Check", "dark") +
        "</div>"
      : finished(p)
        ? ""
        : '<div class="visual">' +
          (g?.driver
            ? '<div id="map"></div>'
            : g?.image
              ? '<img class="crop" src="' +
                g.image +
                '" alt="Mapa disponibilizado pela loja">'
              : '<img src="cidade.svg" class="city" alt="">') +
          '<span class="map-label">' +
          I(g?.driver || g?.image ? "MapPin" : "Info", 15) +
          geoLabel +
          (g?.image || g?.driver ? " · " + hour(g.at) : "") +
          "</span></div>") +
    '<div class="info"><div class="line">' +
    badge(p) +
    "<small>" +
    elapsed(p.updated) +
    "</small></div><h3>" +
    esc(
      g?.meters != null
        ? distanceText(g.meters)
        : pending(p)
          ? "Aguardando sua confirmação"
          : p.status.split(" • ")[1] || p.eta || p.status,
    ) +
    "</h3>" +
    (g?.driver
      ? "<p>" +
        esc(p.eta || "") +
        " · Distância estimada entre os marcadores da loja.</p>"
      : "") +
    (!g?.driver &&
    !g?.image &&
    g?.meters == null &&
    !closed(p) &&
    p.store !== "sh"
      ? "<p>A loja ainda não compartilhou uma posição identificável para este pacote.</p>"
      : "") +
    (!closed(p) && !p.archived
      ? button(
          "received",
          "Já recebi este pacote",
          "PackageCheck",
          "outline manual",
        )
      : "") +
    '<div class="steps">' +
    ["Em preparação", "Em trânsito", "Na rua", "Entregue"]
      .map(
        (a, i) =>
          '<div class="' +
          (i <= stage(p) ? "reached" : "") +
          '">' +
          I(["Package", "Truck", "MapPin", "PackageCheck"][i], 16) +
          a +
          "</div>",
      )
      .join("") +
    "</div>" +
    '<div class="line historyHead"><strong>Histórico</strong>' +
    button(
      "official",
      p.store === "web" ? "Abrir site" : p.url ? "Ver na loja" : "Meus pedidos",
      "ArrowUpRight",
      "link",
    ) +
    "</div>" +
    (p.events
      .map(
        (e) =>
          '<div class="event"><i></i><div class="text"><strong>' +
          esc(e.status) +
          "</strong>" +
          (e.eta && e.eta !== e.status
            ? "<small>" + esc(e.eta) + "</small>"
            : "") +
          "</div><small>" +
          date(e.at) +
          " · " +
          hour(e.at) +
          "</small></div>",
      )
      .join("") || "<p>Aguardando a primeira leitura da loja.</p>") +
    "</div></article>"
  );
}
function stage(p) {
  return p.status === "Entrega concluída"
    ? 3
    : route(p) || p.status === "Pronta para retirada"
      ? 2
      : ["Em trânsito", "Enviado"].includes(p.status)
        ? 1
        : [
              "Em preparação",
              "Aguardando envio",
              "Pedido realizado",
              "Em produção",
            ].includes(p.status)
          ? 0
          : -1;
}
function live(p) {
  if (closed(p)) return null;
  const g = geo.get(p.id);
  return !paused(p.store) &&
    !p.archived &&
    !p.error &&
    Date.now() - g?.at < 125000
    ? g
    : null;
}
function drawMap(p) {
  if (!$("#map") && !$(".crop")) {
    expanded = false;
    return;
  }
  const visual = $(".visual");
  visual.classList.toggle("big", expanded);
  if (!visual.querySelector(".map-tools"))
    visual.insertAdjacentHTML(
      "beforeend",
      '<div class="map-tools">' +
        ($("#map") ? tool("center", "Centralizar", "LocateFixed") : "") +
        tool("expand", "Ampliar ou reduzir mapa", "MapIcon") +
        "</div>",
    );
  if (!$("#map")) return;
  const g = live(p);
  const pts = [g.home, g.driver];
  if (map) {
    map.invalidateSize({ pan: false });
    const view = map;
    const start = markers.map((m) => m.getLatLng());
    const changed = pts.some(
      ([lat, lng], i) => lat !== start[i].lat || lng !== start[i].lng,
    );
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? 0
      : 620;
    if (changed) {
      const then = performance.now();
      cancelAnimationFrame(motion);
      const animate = (time) => {
        if (view !== map) return;
        const t = duration
          ? Math.min(1, Math.max(0, (time - then) / duration))
          : 1;
        const k = t * t * (3 - 2 * t);
        const frame = pts.map(([lat, lng], i) => [
          start[i].lat + (lat - start[i].lat) * k,
          start[i].lng + (lng - start[i].lng) * k,
        ]);
        markers.forEach((m, i) => m.setLatLng(frame[i]));
        line.setLatLngs(frame);
        if (t < 1) motion = requestAnimationFrame(animate);
      };
      motion = requestAnimationFrame(animate);
    }
    if (
      !pan &&
      (!changed || pts.some((x) => !map.getBounds().pad(-0.12).contains(x)))
    )
      map.fitBounds(pts, { padding: [44, 44], maxZoom: 17, animate: changed });
    return;
  }
  mapKey = p.id;
  map = L.map("map", { attributionControl: false, scrollWheelZoom: false });
  map.on("dragstart", () => (pan = true));
  map.getContainer().addEventListener("click", (e) => {
    if (e.target.closest(".leaflet-control-zoom")) pan = true;
  });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
  }).addTo(map);
  L.control
    .attribution({ prefix: false })
    .addAttribution(
      '<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>',
    )
    .addTo(map);
  line = L.polyline(pts, {
    color: "#6257b7",
    weight: 3,
    dashArray: "5 8",
    interactive: false,
  }).addTo(map);
  markers = pts.map((xy, i) =>
    L.marker(xy, {
      icon: L.divIcon({
        className: "point p" + i,
        html: I(g.neutral ? "MapPin" : i ? "Truck" : "MapPin", 20),
        iconSize: [36, 36],
      }),
    })
      .bindTooltip(
        g.neutral ? "Ponto da loja" : i ? "Pacote (estimativa)" : "Destino",
      )
      .addTo(map),
  );
  map.fitBounds(pts, { padding: [44, 44], maxZoom: 17, animate: false });
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    render();
    poll();
  }
});
render();
send("ready");

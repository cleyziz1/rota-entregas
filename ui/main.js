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
  feeds,
  owner,
  summary,
  attachCarrier,
  removeFeed,
  trackingKey,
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
  steps,
  reached,
} from "./model.mjs";
import { setTrail, lastPlace, placeName } from "./lugares.mjs";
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
  dots,
  trailDrawn = "",
  pan = false,
  version = "",
  newVersion = "";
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
  for (const p of db.items.flatMap(feeds))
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
      if (selected === owner(db, id)?.id) render();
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
  const p = db.items.find(
    (p) => pending(summary(p)) && !p.archived && !p.asked,
  );
  if (p) {
    p.asked = true;
    save();
    ask(summary(p));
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
      "Um aviso por etapa de cada pacote, sem repetir.",
      button(
        "alerts",
        db.alerts ? "Ativadas" : "Desativadas",
        db.alerts ? "Bell" : "BellOff",
        "outline",
      ),
    ) +
    row(
      "SlidersHorizontal",
      "Etapas que avisam",
      "Clique para ligar ou desligar cada etapa.",
      '<div class="alertSteps">' +
        Object.entries(steps)
          .map(([key, step]) => {
            const on = !db.muted.includes(key);
            return button(
              "mute",
              step.label,
              on ? "Check" : "BellOff",
              on ? "tab active" : "tab",
              'data-id="' + key + '" aria-pressed="' + on + '"',
            );
          })
          .join("") +
        "</div>",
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
      "RefreshCw",
      "Atualização do Rota",
      (version ? "Versão " + esc(version) + ". " : "") +
        "O Rota baixa e instala versões novas sozinho quando está na bandeja.",
      newVersion
        ? button("applyUpdate", "Atualizar agora", "RefreshCw", "dark")
        : button("checkUpdate", "Verificar", "RefreshCw", "outline"),
    ) +
    row(
      "ShieldCheck",
      "Dados neste PC",
      "Histórico, links e cidades por onde o pacote passou são salvos localmente. A posição exata fica na memória por até dois minutos. O mapa interativo carrega imagens do OpenStreetMap.",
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
  if (retained && $("#map") && mapKey === mapId(current()))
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
      ask(summary(p));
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
      for (const x of feeds(target)) {
        geo.delete(x.id);
        send("stopMap", { store: x.store, id: x.id });
      }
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
    case "remove-feed": {
      const x = feeds(p).find((x) => x.id === id);
      if (!x) return;
      modal(
        "Remover este site?",
        "<p>O Rota vai parar de consultar <strong>" +
          esc(siteName(x)) +
          "</strong> e mover esse registro para o Arquivo. " +
          (p.carrier ? "O outro site continuará no pacote. " : "") +
          'Você pode restaurá-lo depois. O pedido na loja não muda.</p><div class="actions">' +
          button("close", "Cancelar", null, "outline") +
          button("detach", "Remover", "X", "dark", 'data-id="' + id + '"') +
          "</div>",
      );
      return;
    }
    case "detach": {
      const root = owner(db, id);
      if (!root) return;
      const x = feeds(root).find((x) => x.id === id);
      const remaining = removeFeed(db, root, id);
      geo.delete(id);
      send("stopMap", { store: x.store, id });
      selected = remaining?.id || "";
      $("#modal").close();
      toast("Site removido do acompanhamento");
      break;
    }
    case "login":
    case "official": {
      const x =
        a === "official" ? feeds(p).find((x) => x.id === id) || p : null;
      const store = x?.store || id;
      if (store === "web" && source(store).connecting) {
        toast("Termine a conexão aberta primeiro.");
        return;
      }
      source(store).connecting = true;
      db.paused = db.paused.filter((i) => i !== store);
      send("login", {
        store,
        id: x?.id || "",
        url: x?.url || "",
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
    case "checkUpdate":
      send(a);
      toast("Procurando atualização");
      return;
    case "applyUpdate":
      save();
      send(a);
      toast("Atualizando o Rota…");
      return;
    case "mute":
      db.muted = db.muted.includes(id)
        ? db.muted.filter((key) => key !== id)
        : [...db.muted, id];
      break;
    case "archive":
      p.archived = !p.archived;
      if (p.archived)
        for (const x of feeds(p)) {
          geo.delete(x.id);
          send("stopMap", { store: x.store, id: x.id });
        }
      toast(p.archived ? "Pacote arquivado" : "Pacote restaurado");
      if (!p.archived) {
        refresh(p.store);
        if (p.carrier || p.store === "web") refresh("web");
      }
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
function notifyStep(parcel, p, step, item) {
  const name = (parcel.alias || parcel.title).slice(0, 70);
  const extra =
    step === "delivered"
      ? "Recebeu? Confirme no Rota."
      : step === "near"
        ? p.status.split(" • ")[1] ||
          (item.meters != null ? distanceText(item.meters) : "")
        : ["canceled", "attempt"].includes(step)
          ? ""
          : item.eta || p.eta || "";
  send("notify", {
    store: p.store,
    id: parcel.id,
    title: steps[step].label,
    message: name + " · " + siteName(p) + (extra ? "\n" + extra : ""),
  });
}
function receive({ data: m }) {
  const s = source(m.store),
    now = Date.now();
  if (m.type === "update") {
    newVersion = m.version || "";
    if (m.state === "current") toast("Você já usa a versão mais recente.");
    if (m.state === "error") toast("Não foi possível verificar agora.");
    if (m.state === "failed")
      toast("Não foi possível trocar os arquivos do Rota.");
    if (!document.hidden) render();
    return;
  }
  if (m.type === "start" && !started) {
    version = m.version || "";
    newVersion = m.update || "";
    started = true;
    poll();
    return;
  }
  if (m.type === "tick") {
    poll();
    return;
  }
  if (m.type === "shown") {
    const target = m.id && db.items.find((p) => p.id === m.id);
    if (target) {
      const view = counts(summary(target));
      page = names[view] ? view : "active";
      selected = target.id;
      filter = query = "";
    }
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
    const existing = db.items
      .flatMap(feeds)
      .find((p) => p.store === "web" && p.id === m.id);
    const duplicate = db.items
      .flatMap(feeds)
      .find(
        (p) => p.store === "web" && trackingKey(p.url) === trackingKey(m.url),
      );
    const p = duplicate || existing || add(db, "web", m.url, s.alias);
    if (p.url !== m.url && p.title.startsWith("Pacote ·"))
      p.title = "Pacote · " + new URL(m.url).hostname;
    p.url = m.url;
    p.archived = false;
    const root = owner(db, p.id);
    selected = root.id;
    page = finished(summary(root)) ? "done" : "active";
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
    const root = owner(db, p.id);
    selected = root.id;
    page = finished(summary(root)) ? "done" : "active";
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
      db.items
        .flatMap(feeds)
        .find(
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
  const root = m.id && owner(db, m.id);
  const detail = root && feeds(root).find((p) => p.id === m.id);
  if (
    m.id &&
    (!detail || root.archived || (root.carrier && closed(summary(root))))
  ) {
    if (!liveUpdate && !openView) poll();
    return;
  }
  if (liveUpdate && (!detail || detail.archived || closed(detail))) return;
  const previous = detail && detail.events[0];
  let moved = false;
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
      const parcel = owner(db, p.id);
      if (item.carrier && !m.result.list && p === parcel) {
        const carrier = attachCarrier(db, p, item.carrier);
        if (carrier) {
          source("web").due[carrier.id] = 0;
          if (selected === carrier.id) selected = p.id;
        }
      }
      if (!m.result.list && item.trail?.length && setTrail(p, item.trail, now))
        moved = true;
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
      if (closed(p))
        for (const x of feeds(parcel)) {
          geo.delete(x.id);
          send("stopMap", { store: x.store, id: x.id });
        }
      if (alert) {
        save();
        notifyStep(parcel, p, result.step, item);
      }
    }
    if (m.result.list) (db.seen ||= {})[s.id] = true;
    if (detail && !liveUpdate)
      s.due[m.id] =
        now +
        (route(detail) || geo.get(m.id)?.image || geo.get(m.id)?.driver
          ? geo.get(m.id)?.driver
            ? 75000
            : 30000
          : detail.probe
            ? 3600000
            : detail.trail?.length
              ? 60000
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
  if (
    liveUpdate &&
    !moved &&
    detail &&
    !root.carrier &&
    previous === detail.events[0]
  ) {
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
const num = (k) => db.items.filter((p) => counts(summary(p)) === k).length;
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
    (newVersion
      ? button(
          "applyUpdate",
          "Atualizar para " + esc(newVersion),
          "RefreshCw",
          "dark",
        )
      : "") +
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
    .map((p) => summary(p))
    .filter(
      (p) =>
        counts(p) === page &&
        (!filter || p.store === filter) &&
        [
          p.alias,
          p.title,
          p.code,
          siteName(p),
          p.status,
          p.carrier && siteName(p.carrier),
          p.carrier?.status,
        ]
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
          (p.carrier ? " + " + esc(siteName(p.carrier)) : "") +
          (p.code ? " · …" + esc(p.code.slice(-5)) : "") +
          "</small><strong>" +
          esc(p.alias || p.title) +
          "</strong></div>" +
          I("ChevronRight", 16) +
          '</div><div class="line">' +
          badge(p) +
          "<small>" +
          (!closed(p) && lastPlace(p)
            ? esc(placeName(lastPlace(p)))
            : elapsed(p.updated)) +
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
function feedRows(root) {
  if (root.archived || (!root.carrier && root.store !== "web")) return "";
  return (
    '<div class="feeds">' +
    feeds(root)
      .map((x) => {
        const role = root.carrier
          ? x === root
            ? "Loja"
            : "Transportadora"
          : "Site";
        const name = esc(siteName(x));
        const id = 'data-id="' + x.id + '"';
        const message =
          x.error === "login"
            ? "Entre no site"
            : x.error
              ? "Falha na leitura"
              : paused(x.store)
                ? "Pausado"
                : elapsed(x.updated);
        return (
          '<div class="line feed">' +
          I(x === root ? "Store" : "Truck", 18) +
          '<div class="text"><small>' +
          role +
          " · " +
          name +
          "</small><strong>" +
          esc(x.status) +
          "</strong></div>" +
          "<small>" +
          esc(message) +
          "</small>" +
          tool(
            "official",
            "Abrir " + role.toLowerCase() + " · " + name,
            "ExternalLink",
            id,
          ) +
          tool("remove-feed", "Remover " + name, "X", id) +
          "</div>"
        );
      })
      .join("") +
    "</div>"
  );
}
function detail(root) {
  if (!root) return empty();
  const p = summary(root, true);
  const g = live(p),
    s = source(p.store);
  const done = p.steps || {};
  const times = [
    done.prep,
    done.transit,
    done.pickup || done.out || done.near,
    done.delivered,
  ];
  const place = !closed(p) && lastPlace(p);
  const geoLabel = g?.driver
    ? "Mapa estimado"
    : g?.image
      ? "Mapa da loja"
      : place
        ? placeName(place)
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
    feedRows(root) +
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
              : place
                ? '<div id="map"></div>'
                : '<img src="cidade.svg" class="city" alt="">') +
          '<span class="map-label">' +
          I(g?.driver || g?.image || place ? "MapPin" : "Info", 15) +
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
    !place &&
    p.store !== "sh"
      ? "<p>A loja ainda não compartilhou uma posição identificável para este pacote.</p>"
      : "") +
    (place ? whereabouts(place) : "") +
    (!closed(p) && !p.archived
      ? button(
          "received",
          "Já recebi este pacote",
          "PackageCheck",
          "outline manual",
        )
      : "") +
    '<div class="steps">' +
    [
      "Em preparação",
      "Em trânsito",
      p.steps?.pickup ? "Retirada" : "Na rua",
      "Entregue",
    ]
      .map(
        (a, i) =>
          '<div class="' +
          (i <= stage(p) ? "reached" : "") +
          '">' +
          I(["Package", "Truck", "MapPin", "PackageCheck"][i], 16) +
          a +
          (times[i] ? "<small>" + date(times[i]) + "</small>" : "") +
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
          (e.site ? " · " + esc(e.site) : "") +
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
// Temporary readings such as "Aguardando atualização" keep the reached step.
function stage(p) {
  return Math.max(stageOf(p), [-1, 0, 1, 2, 2, 2, 3][reached(p)]);
}
function stageOf(p) {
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
function whereabouts(place) {
  return (
    '<div class="where">' +
    I("Truck", 22) +
    '<div class="text"><small>' +
    esc(place.moving ? "Saiu de" : place.kind || "Último local informado") +
    "</small><strong>" +
    esc(placeName(place)) +
    (place.to ? " → " + esc(placeName(place.to)) : "") +
    "</strong><small>" +
    (place.moving && place.kind ? esc(place.kind) + " · " : "") +
    "Registro de " +
    date(place.at) +
    " · " +
    hour(place.at) +
    "</small></div></div>"
  );
}
const mapId = (p) => {
  if (!p) return "";
  const g = live(summary(p));
  return g?.driver ? p.id : p.id + ":trail";
};
function live(p) {
  if (closed(p)) return null;
  const extra =
    p.carrier &&
    !p.carrier.error &&
    !paused(p.carrier.store) &&
    geo.get(p.carrier.id);
  const g =
    extra && (extra.driver || extra.image || extra.meters != null)
      ? extra
      : geo.get(p.id);
  return !paused(p.store) &&
    !p.archived &&
    !p.error &&
    Date.now() - g?.at < 125000
    ? g
    : null;
}
function createMap() {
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
}
const truckIcon = () =>
  L.divIcon({
    className: "truck",
    iconSize: [58, 40],
    iconAnchor: [29, 34],
    html: '<svg viewBox="0 0 58 40" aria-hidden="true"><ellipse cx="29" cy="36" rx="25" ry="3" fill="#20183b" opacity=".22"/><path d="M4 9a4 4 0 0 1 4-4h28v25H4z" fill="#ff6a3d"/><path d="M36 12h9a4 4 0 0 1 3.300 1.700l5 7.300a4 4 0 0 1 .7 2.300V30H36z" fill="#ea522a"/><path d="M40 15h5l4.500 7H40z" fill="#fff"/><path d="M13 12h14M10 18h12M13 24h10" stroke="#fff" stroke-width="2.400" stroke-linecap="round" opacity=".85"/><g fill="#302755" stroke="#fff" stroke-width="2"><circle cx="15" cy="31" r="5"/><circle cx="43" cy="31" r="5"/></g></svg>',
  });
// Cities come from the store's tracking events, not from GPS.
function drawTrail(p) {
  const trail = p.trail,
    place = trail.at(-1),
    spots = trail.map((x) => [x.lat, x.lon]),
    here = spots.at(-1);
  const label = esc(placeName(place));
  const fit = (animate) => {
    const pts = place.to ? [...spots, [place.to.lat, place.to.lon]] : spots;
    if (new Set(pts.map(String)).size > 1)
      map.fitBounds(pts, { padding: [58, 58], maxZoom: 9, animate });
    else map.setView(here, place.city ? 8 : 6, { animate });
  };
  const signature = JSON.stringify([spots, place.to]);
  if (map && trailDrawn === signature) {
    map.invalidateSize({ pan: false });
    if (!pan) fit(false);
    return;
  }
  const from = map && markers[0]?.getLatLng();
  if (!map) {
    createMap();
    mapKey = mapId(current());
    markers = [];
    dots = L.layerGroup().addTo(map);
  }
  trailDrawn = signature;
  dots.clearLayers();
  L.polyline(spots, { color: "#6257b7", weight: 3, interactive: false }).addTo(
    dots,
  );
  if (place.to)
    L.polyline([here, [place.to.lat, place.to.lon]], {
      color: "#6257b7",
      weight: 3,
      dashArray: "5 8",
      interactive: false,
    }).addTo(dots);
  for (const x of [...trail.slice(0, -1), ...(place.to ? [place.to] : [])])
    L.circleMarker([x.lat, x.lon], {
      radius: 6,
      color: "#fff",
      weight: 2,
      fillColor: x === place.to ? "#ea522a" : "#6257b7",
      fillOpacity: 1,
    })
      .bindTooltip(
        esc(placeName(x)) + (x.at ? " · " + date(x.at) : " · próximo local"),
      )
      .addTo(dots);
  if (!markers.length)
    markers = [
      L.marker(here, { icon: truckIcon(), zIndexOffset: 900 }).addTo(map),
    ];
  markers[0].unbindTooltip().bindTooltip(label, {
    permanent: true,
    direction: "top",
    offset: [0, -32],
    className: "placeTip",
  });
  if (!pan) fit(false);
  if (!from || (from.lat === here[0] && from.lng === here[1])) return;
  const view = map,
    then = performance.now(),
    still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  cancelAnimationFrame(motion);
  const step = (time) => {
    if (view !== map) return;
    const t = still ? 1 : Math.min(1, Math.max(0, (time - then) / 1800));
    const k = t * t * (3 - 2 * t);
    markers[0].setLatLng([
      from.lat + (here[0] - from.lat) * k,
      from.lng + (here[1] - from.lng) * k,
    ]);
    if (t < 1) motion = requestAnimationFrame(step);
  };
  motion = requestAnimationFrame(step);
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
  const g = live(summary(p));
  if (!g?.driver) {
    drawTrail(summary(p));
    return;
  }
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
  createMap();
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

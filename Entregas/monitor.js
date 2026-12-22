/* Only visible purchase content. Never consume cookies, hidden state or page APIs. */
function normal(s) {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
function detectar(texto, shopee = false) {
  const t = normal(texto);
  if (
    /^(?:recebido por\s*:|entregamos (?:em|no|na|a voce)\b|foi entregue\b|entrega (?:concluida|efetuada|finalizada)\b|seu pacote foi entregue|o pacote foi recebido pelo destinatario|pedido concluido\b)/.test(
      t,
    )
  )
    return "Entrega concluída";
  if (
    /\b(?:pedido|pacote|produto|compra|envio) (?:foi )?cancelad[oa]|^cancelad[oa]\b/.test(
      t,
    )
  )
    return "Cancelada";
  if (
    /(?:nao (?:foi |conseguimos )?entreg(?:ue|ar)|tentativa de entrega (?:sem sucesso|malsucedida)|nao foi possivel entregar|entrega nao realizada)/.test(
      t,
    )
  )
    return "Tentativa de entrega sem sucesso";
  if (
    /^(?:entregue|recebido)(?:$|[ !.,])|\b(?:pedido|pacote|produto|envio) (?:foi )?entregue\b|entregue (?:hoje|em \d)|sua compra chegou|entrega realizada|entregamos sua compra|ja entregamos|^chegou (?:hoje|ontem|em )/.test(
      t,
    )
  )
    return "Entrega concluída";
  if (
    /pront[oa] para (?:a )?retirada|disponivel para (?:retirada|retirar)|ja pode retirar/.test(
      t,
    )
  )
    return "Pronta para retirada";
  if (!shopee) {
    const n = t.match(
      /\b(\d{1,2}) (?:paradas?|entregas? antes (?:da sua|de voce))/,
    );
    if (n && +n[1] <= 3)
      return "Está perto • " + n[1] + (+n[1] === 1 ? " parada" : " paradas");
    const m = t.match(
      /(?:chega(?:ra)?|chegando|entrega prevista|a caminho) em (?:ate |menos de )?(\d{1,3}) min/,
    );
    if (m && +m[1] <= 15) return "Está perto • previsão de " + m[1] + " min";
    const d = t.match(
      /(?:entregador|motorista|pacote|pedido|esta a) [^.!?]{0,35}?\b(\d+(?:[.,]\d+)?) (km|quilometros?|m|metros?) (?:de distancia|de voce|da sua casa|do seu endereco)/,
    );
    if (
      d &&
      Number(d[1].replace(",", ".")) * (d[2][0] === "m" ? 1 : 1000) <= 1000
    )
      return "Está perto • " + d[1] + " " + d[2];
    if (
      /voce e (?:a |o )?proxim[oa]|sua (?:entrega|parada) e a proxima|(?:entregador|motorista|pedido|pacote|compra) (?:ja )?esta (?:bem |muito )?(?:perto|proximo de voce|chegando agora)|sua entrega esta proxima|estamos chegando|ja estamos perto|chega em poucos minutos/.test(
        t,
      )
    )
      return "Está perto • chegada iminente";
  }
  if (
    /comecamos o percurso|estamos fazendo outras entregas antes da sua|saiu (?:para|pra) (?:a )?entrega|em rota de entrega|a caminho do seu endereco|saiu do centro de distribuicao e esta a caminho/.test(
      t,
    )
  )
    return "Saiu para entrega";
  if (/atrasad[ao]|entrega atrasou|houve um atraso/.test(t))
    return "Entrega atrasada";
  if (/chega(?:ra)? hoje|entrega prevista para hoje/.test(t))
    return "Entrega prevista para hoje";
  if (
    /em transito|(?:esta )?a caminho|pedido foi enviado|^enviado|em transporte|em transferencia|chegou ao centro/.test(
      t,
    )
  )
    return "Em trânsito";
  if (
    /preparando (?:o |seu )?(?:envio|pedido|pacote)|em preparacao|em processamento|aguardando envio/.test(
      t,
    )
  )
    return "Em preparação";
  if (
    /chega(?:ra)? (?:entre|amanha|no dia|dia|\d|na |de )|entrega prevista|previsao de entrega|data estimada/.test(
      t,
    )
  )
    return "Entrega prevista";
  return "";
}
function distancia(a, b) {
  const rad = Math.PI / 180;
  return Math.round(
    12742000 *
      Math.asin(
        Math.min(
          1,
          Math.sqrt(
            Math.sin(((a[0] - b[0]) * rad) / 2) ** 2 +
              Math.cos(a[0] * rad) *
                Math.cos(b[0] * rad) *
                Math.sin(((a[1] - b[1]) * rad) / 2) ** 2,
          ),
        ),
      ),
  );
}
function projetar(center, z, dx, dy) {
  const k = 256 * 2 ** z,
    rad = Math.PI / 180;
  const m = Math.asinh(Math.tan(center[0] * rad)) - (2 * Math.PI * dy) / k;
  return [Math.atan(Math.sinh(m)) / rad, center[1] + (360 * dx) / k];
}
function mapaML(root) {
  const link = root.querySelector('a[href*="maps.google.com/maps?"]');
  if (!link) return {};
  const q = new URL(link.href).searchParams;
  const center = (q.get("ll") || "").split(",").map(Number),
    z = Number(q.get("z"));
  if (
    center.length !== 2 ||
    !center.every(Number.isFinite) ||
    Math.abs(center[0]) > 85 ||
    Math.abs(center[1]) > 180 ||
    z < 10 ||
    z > 22
  )
    return {};
  const box = root.getBoundingClientRect();
  const pts = [];
  for (const el of root.querySelectorAll(
    '[aria-label="Marcador no mapa"],[title="Marcador no mapa"],[aria-label="Map marker"]',
  )) {
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.width > 125 || r.height < 8 || r.height > 125)
      continue;
    const x = r.left + r.width / 2 - box.left - box.width / 2,
      y = r.top + r.height / 2 - box.top - box.height / 2;
    if (
      Math.abs(x) > box.width / 2 ||
      Math.abs(y) > box.height / 2 ||
      pts.some((p) => Math.hypot(x - p.x, y - p.y) < 4)
    )
      continue;
    const product =
      !!el.querySelector('img[src*="mlstatic.com"],[style*="mlstatic.com"]') ||
      el.matches('img[src*="mlstatic.com"]');
    pts.push({ x, y, product });
  }
  if (pts.length !== 2) return {};
  const [a, b] = pts.sort((a, b) => Number(b.product) - Number(a.product));
  const driver = projetar(center, z, a.x, a.y),
    home = projetar(center, z, b.x, b.y);
  const meters = distancia(driver, home);
  if (!Number.isFinite(meters) || meters > 80000) return {};
  return {
    driver,
    home,
    meters,
    neutral: a.product === b.product,
    estimated: true,
  };
}
function localizar(root) {
  const pontos = [...root.querySelectorAll("[aria-label],[title],img[alt]")]
    .map((e) => {
      const rect = e.getBoundingClientRect();
      return {
        nome: normal(e.getAttribute("aria-label") || e.title || e.alt),
        x: rect.left + rect.width / 2,
        y: rect.bottom,
        w: rect.width,
        h: rect.height,
        e,
      };
    })
    .filter((p) => p.w > 0 && p.w < 110 && p.h > 0 && p.h < 110);
  const origem = pontos.filter((p) =>
    /^(entregador|motorista|veiculo|localizacao do entregador|driver|courier|delivery driver)$/.test(
      p.nome,
    ),
  );
  const destino = pontos.filter((p) =>
    /^(destino|sua casa|endereco de entrega|local de entrega|destination|delivery address|sua localizacao)$/.test(
      p.nome,
    ),
  );
  if (origem.length !== 1 || destino.length !== 1) return {};
  function coord(p) {
    const lat =
        p.e.getAttribute("data-lat") ?? p.e.getAttribute("data-latitude"),
      lon = p.e.getAttribute("data-lng") ?? p.e.getAttribute("data-longitude");
    if (
      lat?.trim() &&
      lon?.trim() &&
      Math.abs(+lat) <= 90 &&
      Math.abs(+lon) <= 180
    )
      return [+lat, +lon];
    // Project labelled marker anchors from standard, north-up XYZ raster tiles.
    const tiles = root.querySelectorAll("img.leaflet-tile-loaded");
    for (const tile of tiles) {
      const m = tile.src?.match(
        /\/(\d{1,2})\/(\d+)\/(\d+)(?:@2x)?\.(?:png|jpg|webp)(?:\?|$)/,
      );
      if (!m || +m[1] < 9 || +m[1] > 22) continue;
      const r = tile.getBoundingClientRect(),
        k = 2 ** m[1];
      if (
        !r.width ||
        Math.abs(r.width - r.height) > 1 ||
        p.x < r.left ||
        p.x > r.right ||
        p.y < r.top ||
        p.y > r.bottom
      )
        continue;
      const x = (+m[2] + (p.x - r.left) / r.width) / k,
        y = (+m[3] + (p.y - r.top) / r.height) / k;
      if (x >= 0 && x <= 1 && y >= 0 && y <= 1)
        return [
          (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
          x * 360 - 180,
        ];
    }
  }
  const a = origem[0],
    b = destino[0],
    driver = coord(a),
    home = coord(b);
  if (driver && home) return { driver, home, meters: distancia(driver, home) };
  const escala = root.querySelector(
    ".leaflet-control-scale-line,.mapboxgl-ctrl-scale,.maplibregl-ctrl-scale",
  );
  const largura = escala?.getBoundingClientRect().width;
  const v = escala?.innerText.trim().match(/^(\d+(?:[.,]\d+)?)\s*(km|m)$/i);
  if (!v || !largura) return {};
  return {
    meters: Math.round(
      (Math.hypot(a.x - b.x, a.y - b.y) *
        Number(v[1].replace(",", ".")) *
        (v[2].toLowerCase() === "km" ? 1000 : 1)) /
        largura,
    ),
  };
}
function metrosNoMapa(root) {
  return localizar(root).meters ?? null;
}
// A progress bar can show "Entregue" long before the package arrives.
function statusAtual(header, lines, shop) {
  const proof = lines.some((line) =>
    /^(?:recebido por\s*:|entregamos (?:em|no|na|a voce)\b|(?:seu |o )?(?:pedido|pacote|produto|envio) foi entregue\b|entregue (?:hoje|ontem|em \d|dia \d)|entrega (?:concluida|efetuada|realizada)\b|sua compra chegou\b)/.test(
      normal(line),
    ),
  );
  if (proof) return "Entrega concluída";
  if (
    shop &&
    lines.some((line) => normal(line) === "finalizado") &&
    !lines.some((line) => /cancelad|reembolso|devolu/.test(normal(line)))
  )
    return "Entrega concluída";
  if (header) return detectar(header, shop);
  const route = lines.find((t) => detectar(t, shop) === "Saiu para entrega");
  if (route) return "Saiu para entrega";
  return detectar(
    lines.find((t) => detectar(t, shop)),
    shop,
  );
}
function shopeeTitle(el, visible) {
  const names = [];
  for (const img of el.querySelectorAll('img[alt="Imagem do produto" i]')) {
    if (!visible(img)) continue;
    for (let p = img.parentElement; p && el.contains(p); p = p.parentElement) {
      const name = p.innerText
        ?.split(/\n/)
        .map((t) => t.trim())
        .find(
          (t) =>
            t.length > 4 &&
            !/^(?:ir para|seção |imagem do produto|variaç|x\s*\d|r\$|total do pedido|ver detalhes|finalizado|pedido entregue|comprar novamente|entregue|avaliar|chat|ver loja)/i.test(
              t,
            ),
        );
      if (name) {
        names.push(name);
        break;
      }
    }
  }
  return [...new Set(names)].join(" + ");
}
function evento(text) {
  const t = normal(text).replace(
    /^(?:status|situacao|ultima atualizacao)(?: atual| do pedido| da entrega)?\s*[:–-]?\s*/,
    "",
  );
  if (
    !t ||
    /[?]|sera entregue|ainda nao|quando |como |caso |se (?:o|a) |previsao de chegada em dias|nao recebi/.test(
      t,
    )
  )
    return "";
  if (
    /nao entregue|destinatario ausente|delivery attempt|delivery failed|insucesso na entrega/.test(
      t,
    )
  )
    return "Tentativa de entrega sem sucesso";
  if (
    /pronto para (?:ser coletado|coleta)|^aguardando coleta$|etiqueta .*criada/.test(
      t,
    )
  )
    return "Aguardando envio";
  if (
    /entregue (?:a|para) (?:a |o )?transportadora|recebido (?:na|no|em|pela|pelo) |coletad[oa]|postad[oa]|encaminhad[oa]|em deslocamento|despachad[oa]|pedido enviado|in transit|shipped|picked up/.test(
      t,
    )
  )
    return "Em trânsito";
  if (
    /saiu para (?:a )?entrega|em rota (?:para|de) entrega|em processo de entrega|out for delivery/.test(
      t,
    )
  )
    return "Saiu para entrega";
  if (
    /objeto entregue|entregue ao destinatario|^delivered\b|entrega realizada com sucesso/.test(
      t,
    )
  )
    return "Entrega concluída";
  if (
    /em separacao|pedido recebido|pagamento (?:aprovado|confirmado)|pedido aprovado|em producao|em manipulacao|faturad[oa]|nota fiscal emitida|processing|preparing shipment/.test(
      t,
    )
  )
    return "Em preparação";
  if (/^recebido$/.test(t)) return "";
  return detectar(t);
}

// Both pages include future delivery steps as ordinary visible text.
function statusOficial(el, lines, vis) {
  const mapStep = (value) => {
    const t = normal(value);
    if (t === "enviado") return "Enviado";
    if (t === "pedido realizado") return "Pedido realizado";
    if (t === "em producao") return "Em produção";
    return evento(t);
  };
  const steps = [...el.querySelectorAll("li")]
    .filter(vis)
    .map((e) => normal(e.innerText))
    .map((t) =>
      t.match(
        /^(pedido realizado|pagamento aprovado|em producao|enviado|saiu para entrega|entregue)\s*\d{1,2}\s+[a-z]{3}\.?\s*·\s*\d{1,2}:\d{2}$/,
      ),
    )
    .filter(Boolean);
  const summary = normal(lines.join(" ")).split(
    /codigo de rastreio|acompanhe seu pedido/,
  )[0];
  const current = summary.match(
    /\b(cancelado|entregue|saiu para entrega|enviado|em producao|pagamento aprovado|pedido realizado)$/,
  );
  if (current) return mapStep(current[1]);
  if (steps.length) return mapStep(steps.at(-1)[1]);
  return "";
}

function statusLoggi(el, vis) {
  const titles = [...el.querySelectorAll("h1,h2,h3,[role=heading]")].filter(
    vis,
  );
  for (const title of titles) {
    const t = normal(title.innerText);
    if (
      /^aguardando (envio|coleta)|etiqueta .*criada|pronto para ser coletado/.test(
        t,
      )
    )
      return "Aguardando envio";
    if (/^em preparacao/.test(t)) return "Em preparação";
    if (/^em rota$|a caminho do destino final/.test(t))
      return "Saiu para entrega";
    if (/^pacote em movimentacao|^em movimentacao/.test(t))
      return "Em trânsito";
    const status = evento(t);
    if (status && !status.startsWith("Entrega prevista")) return status;
  }
  return "";
}

function previsaoWeb(lines) {
  const i = lines.findIndex((t) =>
    /^(previsao de entrega|entrega (prevista|estimada)|data estimada)/.test(
      normal(t),
    ),
  );
  if (i < 0) return "";
  const label = lines[i];
  if (
    /^(previsao de entrega|entrega (prevista|estimada)|data estimada)\s*:?$/.test(
      normal(label),
    )
  ) {
    const next = lines[i + 1] || "";
    return /^(?:ate )?(?:hoje|amanha|(?:[a-z]{3}\.?,? )?\d{1,2}(?:\/\d{1,2}(?:\/\d{2,4})?|\s+de\s+[a-z]+))$/i.test(
      normal(next),
    )
      ? label + " " + next
      : "";
  }
  return label.length < 100 ? label : "";
}

// Prefer the current step over future milestones and dated history over DOM order.
function statusWeb(el, lines, vis) {
  if (
    /(^|\.)oficialfarma\.com\.br$/.test(location.hostname) &&
    /^\/sales\/order\/view\b/.test(location.pathname)
  )
    return statusOficial(el, lines, vis);
  if (location.hostname === "app.loggi.com") return statusLoggi(el, vis);
  const fields = [
    ...el.querySelectorAll(
      '[aria-current="step"],.order-status,.shipment-status,.tracking-status,[data-testid="status"],.status-atual,.current-status',
    ),
  ]
    .filter(vis)
    .map((e) => e.innerText.trim())
    .filter((t) => t && t.length < 100);
  if (fields.length > 1 && new Set(fields).size > 1) return "";
  for (const [i, line] of lines.entries()) {
    const m = normal(line).match(
      /^(?:status|situacao|ultima atualizacao)(?: atual| do pedido| da entrega)?\s*(?::|–|-|$)\s*(.*)$/,
    );
    if (m) fields.push(m[1] || lines[i + 1]);
  }
  for (const field of fields) {
    if (!field) continue;
    const status = evento(field);
    if (status) return status;
  }
  const dated = [],
    plain = [];
  let date;
  for (const line of lines) {
    if (/previs|estimad/i.test(line)) continue;
    const part = line.match(
      /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b(?:\s*(?:às|[-–,])?\s*(\d{1,2}):(\d{2}))?/i,
    );
    if (part) {
      const [, d, m, y, h = 0, min = 0] = part;
      date = Date.UTC(y.length === 2 ? 2000 + +y : +y, m - 1, +d, +h, +min);
    }
    const status = evento(
      part ? line.replace(part[0], "").replace(/^[\s–:-]+/, "") : line,
    );
    if (!status) continue;
    if (date != null) {
      dated.push({ date, status });
      date = null;
    } else plain.push(status);
  }
  if (dated.length) return dated.sort((a, b) => b.date - a.date)[0].status;
  if (new Set(plain).size === 1) return plain[0];
  if (plain.length) return "";
  const raw = fields.find(
    (t) =>
      /^[\p{L}][\p{L} -]{2,55}$/u.test(t) &&
      !/^(status|situacao|ver detalhes|rastrear|acompanhar|carregando)$/i.test(
        normal(t),
      ),
  );
  if (raw) return "Status do site · " + raw;
  return (
    lines.map((t) => evento(t)).find((s) => s.startsWith("Entrega prevista")) ||
    ""
  );
}
// Only follow an unambiguous, visible tracking link on the order itself.
function carrierLink(el, vis) {
  const links = new Set();
  for (const a of el.querySelectorAll("a[href]")) {
    if (
      !vis(a) ||
      a.closest("nav,header,footer") ||
      a.protocol !== "https:" ||
      !a.hostname ||
      a.hostname === location.hostname ||
      a.username ||
      a.password ||
      a.port
    )
      continue;
    const label = normal(
      [a.innerText, a.title, a.getAttribute("aria-label")].join(" "),
    );
    const url = new URL(a.href);
    const loggi =
      a.hostname === "app.loggi.com" &&
      /^\/rastreador\/[\w-]{5,}\/?$/i.test(url.pathname);
    if (
      !loggi &&
      !/rastre|acompanh(?:e|ar) (?:sua |seu |a |o )?(?:entrega|envio|pacote|pedido)|track (?:package|shipment|order)/.test(
        label,
      ) &&
      !/\/(?:rastre(?:io|ar|ador|amento)|tracking|track)(?:[/?#]|$)/i.test(
        url.pathname + url.search + url.hash,
      )
    )
      continue;
    if (
      !loggi &&
      !/\d{3}|[a-z0-9_-]{12,}/i.test(
        (url.pathname.split("/").filter(Boolean).at(-1) || "") +
          url.search +
          url.hash,
      )
    )
      continue;
    if (
      /\/(?:delete|cancel|unsubscribe|remove|logout|confirm)(?:[/?#]|$)/i.test(
        a.href,
      )
    )
      continue;
    links.add(a.href);
  }
  return links.size === 1 ? [...links][0] : "";
}
// Tracking events that name a place, newest first. Address blocks are skipped.
function trajeto(text) {
  const months = "jan fev mar abr mai jun jul ago set out nov dez".split(" ");
  const when = (line) => {
    const time = line.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    const h = time ? +time[1] : 0,
      min = time ? +time[2] : 0;
    let m = line.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/);
    if (m)
      return +new Date(
        m[3].length === 2 ? 2000 + +m[3] : +m[3],
        m[2] - 1,
        +m[1],
        h,
        min,
      );
    m = normal(line).match(
      /\b(\d{1,2})(?: de)? (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?(?:,? (?:de )?(\d{4}))?/,
    );
    if (!m) return 0;
    const d = new Date(
      +(m[3] || new Date().getFullYear()),
      months.indexOf(m[2]),
      +m[1],
      h,
      min,
    );
    if (!m[3] && d - Date.now() > 86400000) d.setFullYear(d.getFullYear() - 1);
    return +d;
  };
  const event =
    /centro (?:de |log|inter)|distribuic|triagem|unidade|\bhub\b|\bsoc\b|agencia|\bchegou\b|\bsaiu\b|transito|transfer|coletad|postad|encaminhad|recebid[oa] (?:em|no|na|pel)|a caminho|em rota/;
  const skip =
    /\b\d{5}-?\d{3}\b|endereco|\b(?:rua|avenida|av|travessa|rodovia|bairro|apto|cep|complemento|cnpj)\b|previs|estimad|\bsera\b|devolu|\?/;
  const place =
    /(?:^|[^A-Za-zÀ-ú])(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)(?![A-Za-zÀ-ú])|(?:em|de|do|da|no|na|para|hub|-|,|:)\s+[A-ZÀ-Ú]/;
  const rows = text
    .split(/\n/)
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((line) => {
      const t = normal(line);
      return {
        line,
        at: when(line),
        event:
          line.length < 220 &&
          event.test(t) &&
          !skip.test(t) &&
          place.test(line),
      };
    });
  const first = rows.findIndex((r) => r.event);
  if (first < 0) return [];
  const before = rows
    .slice(Math.max(0, first - 3), first)
    .some((r) => r.at && !r.event && r.line.length < 45);
  const out = [];
  let date = 0;
  for (const [i, r] of rows.entries()) {
    if (r.at && !r.event && r.line.length < 45) date = r.at;
    if (!r.event) continue;
    const next = rows.slice(i + 1, i + 4).find((x) => x.at || x.event);
    const at = r.at || (before ? date : next && !next.event ? next.at : 0);
    out.push({ text: r.line, at });
  }
  const dated = out.filter((e) => e.at);
  if (dated.length > 1 && dated[0].at < dated.at(-1).at) out.reverse();
  if (dated.length === out.length) out.sort((a, b) => b.at - a.at);
  return out.slice(0, 30);
}
function ler(web = false) {
  const host = location.hostname,
    path = location.pathname;
  const shop = !web && host.endsWith("shopee.com.br"),
    ml = !web && host.endsWith("mercadolivre.com.br");
  const vis = (e) =>
    e &&
    e.getClientRects().length &&
    getComputedStyle(e).visibility !== "hidden";
  const body = document.body,
    text = body?.innerText || "";
  const login =
    /login|signin|auth\.|verification|captcha/i.test(host + path) ||
    [
      ...document.querySelectorAll(
        "input[type=password],input[autocomplete=username],iframe[src*=captcha]",
      ),
    ].some(vis) ||
    /verifique sua identidade|faça login para continuar|digite seu e-mail ou telefone|entre na sua conta para continuar|confirme que você é humano/i.test(
      text,
    );
  if (login || text.trim().length < (web ? 1 : 12))
    return { state: login ? "login" : "blank", items: [] };
  const list =
    !web &&
    (!!document.querySelector("#mis-compras-title") ||
      /\/(?:compras|purchases\/list|order-history|your-orders|purchase|order-history\/ref=[^/]*)\/?$/.test(
        path,
      ));
  const valid =
    /(?:purchase|order|track|shipment|compra|pedido|progress|envio|rastre|shipping|pacote|delivery|your-account\/ship)/i;
  if (
    web &&
    (/\/sales\/order\/history\/?$/.test(path) ||
      document.querySelectorAll(
        ".order-card,tr[id^=my-orders-table],#my-orders-table tbody tr",
      ).length > 1)
  )
    return { state: "unknown", items: [] };
  if (!web && !valid.test(path)) return { state: "other", items: [] };
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim().slice(0, 125);
  const items = [];
  const cards = new Set();
  if (
    list &&
    ml &&
    document.querySelector("[id^=list-row-] a[href*=my-purchases]")
  ) {
    for (const e of document.querySelectorAll("[id^=list-row-]"))
      if (vis(e) && e.querySelector("a[href*=my-purchases]")) cards.add(e);
  } else if (list) {
    const candidates = [
      ...document.querySelectorAll(
        '.andes-card,.order-card,.order,[data-testid="order-card"],.purchase-list-item,[class*="purchase-card"],[class*="order-container"],[class*="purchase-item"],.purchase-list__purchase',
      ),
    ].filter(
      (e) => vis(e) && e.innerText.length > 8 && e.innerText.length < 4000,
    );
    for (const e of candidates)
      if (!candidates.some((o) => o !== e && o.contains(e))) cards.add(e);
    for (const e of document.querySelectorAll(
      "a[href*='purchase/'],a[href*='my_purchases/'],a[href*='order-details'],a[href*='progress-tracker'],a[href*='purchase/order/'],a[href*='/tracking/'],a[href*='shiptrack'],img[alt]",
    )) {
      if (
        !vis(e) ||
        e.closest("header,footer,nav") ||
        /qr.code|download_|avatar|logo/i.test(e.alt || "") ||
        [...cards].some((c) => c.contains(e))
      )
        continue;
      let p = e.parentElement;
      for (let i = 0; i < 9 && p && p !== body; i++, p = p.parentElement) {
        if (p.innerText.length > 2400 || p.matches("main,#app,#main")) break;
        if (
          p.querySelector("img") &&
          p.innerText.length > 20 &&
          detectar(p.innerText, shop) &&
          ![...cards].some((c) => p.contains(c))
        ) {
          cards.add(p);
          break;
        }
      }
    }
  } else cards.add(document.querySelector("main") || body);
  for (const el of cards) {
    let lines = el.innerText.split(/\n/).map(clean).filter(Boolean);
    const links = [...el.querySelectorAll("a[href]")].filter(
      (a) =>
        (vis(a) &&
          valid.test(a.pathname) &&
          a.protocol === "https:" &&
          a.hostname === host) ||
        (vis(a) &&
          a.hostname === "myaccount.mercadolivre.com.br" &&
          valid.test(a.pathname)),
    );
    const link =
      links.find((a) =>
        /track|shipment|progress|\/status|rastre|acompanhar/i.test(
          a.pathname + " " + a.innerText,
        ),
      ) ||
      links.find((a) =>
        /my[-_]purchases\/\d+|purchase\/order|order-details|compras\/\d+/.test(
          a.href,
        ),
      ) ||
      links[0];
    const url = list ? link?.href : location.href;
    const header = [
      ...el.querySelectorAll(
        'h1,h2,h3,.a-color-success,.shipment-status,[class*="status-title"],[class*="shipping-status"],[data-testid="status"]',
      ),
    ]
      .filter(vis)
      .map((e) => clean(e.innerText))
      .find((t) => detectar(t, shop));
    const relevant = lines.filter(
      (t) =>
        !/(?:quando|se (?:o|a)|caso|nao recebi|não recebi|devolu[çc]|como funciona|garantia|pedidos anteriores|ainda não|será entregue)/i.test(
          t,
        ),
    );
    let status = web
      ? statusWeb(el, relevant, vis)
      : statusAtual(header, relevant, shop);
    if (
      !list &&
      /comecamos o percurso|estamos fazendo outras entregas antes da sua/.test(
        normal(text),
      ) &&
      !/concluída|Cancelada/.test(status)
    )
      status = "Saiu para entrega";
    const eta = web
      ? previsaoWeb(relevant)
      : relevant
          .map((t) => t.replace(/^.*?(?=Chegará )/i, ""))
          .find(
            (t) =>
              /^(?:chega(?:rá)? |entrega (?:prevista|estimada)|prev(isão|isto) (?:de|para)|receba (?:entre|até)|data estimada)/i.test(
                t,
              ) && t.length < 100,
          ) || "";
    const photo = [...el.querySelectorAll("img[alt]")].find(
      (e) =>
        vis(e) &&
        e.alt.length > 7 &&
        !/qr.code|download_|logo|perfil|avatar|icon|bandeira|mercado livre|amazon prime|shopee|entregador|rastreio/i.test(
          e.alt,
        ),
    );
    const amazonNames =
      !ml && !shop && list
        ? [
            ...new Set(
              [...el.querySelectorAll('a[href*="/dp/"],.yohtmlc-product-title')]
                .filter(vis)
                .map((a) => clean(a.innerText))
                .filter((t) => t.length > 3),
            ),
          ].join(" + ")
        : "";
    const title = clean(
      amazonNames ||
        (shop && shopeeTitle(el, vis)) ||
        el.querySelector(
          '[class*="item-title"],[class*="product-title"],[class*="product-name"],.yohtmlc-product-title,a[href*="/dp/"]',
        )?.innerText ||
        (photo?.alt !== "Imagem do produto" && photo?.alt) ||
        el.querySelector("img[title]")?.title ||
        "",
    );
    const code =
      new URL(url || location.href).searchParams.get("packId") ||
      (url || "").match(
        /(?:my[-_]purchases\/|purchase\/order\/|orderId=|orderID=|orderNumber=|order_id=|compras\/)([\w-]{6,})/i,
      )?.[1] ||
      el.innerText.match(
        /(?:pedido|compra)\s*(?:n[º°.]*)?\s*#?\s*((?=[A-Z0-9-]*\d)[A-Z0-9-]{8,})\b/i,
      )?.[1] ||
      "";
    const map =
      !shop &&
      !list &&
      [
        ...el.querySelectorAll(
          '.leaflet-container,.mapboxgl-map,.maplibregl-map,.gm-style,[role="region"][aria-label*="map" i],[data-testid="map"]',
        ),
      ].find(vis);
    let geo = map ? localizar(map) : {};
    if (
      map &&
      ml &&
      !geo.driver &&
      /comecamos o percurso|outras entregas antes|entregador|saiu para entrega|a caminho do seu endereco/.test(
        normal(text),
      )
    ) {
      const projected = mapaML(map);
      if (projected.driver) geo = projected;
    }
    if (
      !web &&
      !shop &&
      !list &&
      !/concluída|Cancelada|Tentativa/.test(status)
    ) {
      const near = relevant
        .map((t) => detectar(t, false))
        .find((t) => t.startsWith("Está perto"));
      if (near) status = near;
    }
    const carrier = !list ? carrierLink(el, vis) : "";
    if (web && !status && carrier) status = "Rastreio disponível";
    if (!status && map && (!web || geo.driver)) status = "Em trânsito";
    const historical = Boolean(
      ml &&
      list &&
      url &&
      code &&
      /comprado em|comprar novamente/i.test(el.innerText),
    );
    if (!status && historical) status = "Verificando histórico";
    if (
      !status &&
      list &&
      code &&
      url &&
      /order-details|purchase\/order|progress-tracker|ship-track/.test(url)
    )
      status = shop
        ? "Aguardando atualização"
        : /ship-track|progress-tracker/.test(url)
          ? "Verificando histórico"
          : "";
    if (
      !status ||
      (!url && !code && !title) ||
      (shop && list && !code && !title && !url?.includes("/purchase/order/"))
    )
      continue;
    const box = map?.getBoundingClientRect?.();
    items.push({
      carrier,
      title: web ? "" : title,
      code: web ? "" : code,
      url: url || "",
      status,
      historical,
      trail: list ? [] : trajeto(el.innerText),
      eta: eta.split(/palavra.chave|código|senha|endereço/i)[0].trim(),
      ...geo,
      box:
        box &&
        box.width > 140 &&
        box.height > 110 &&
        box.top >= 0 &&
        box.bottom <= innerHeight &&
        box.left >= 0 &&
        box.right <= innerWidth
          ? {
              x: box.left / innerWidth,
              y: box.top / innerHeight,
              w: box.width / innerWidth,
              h: box.height / innerHeight,
            }
          : null,
    });
  }
  const empty =
    /nenhum pedido|não há (?:pedidos|compras)|ainda não (?:comprou|fez)|nenhuma compra|você não tem compras|sem pedidos/i.test(
      text,
    );
  return {
    state:
      items.length || (!web && empty) || (list && cards.size)
        ? "ok"
        : "unknown",
    list,
    items,
  };
}
if (typeof document === "undefined")
  module.exports = {
    statusWeb,
    statusAtual,
    shopeeTitle,
    detectar,
    metrosNoMapa,
    localizar,
    distancia,
    ler,
    trajeto,
    projetar,
    mapaML,
  };

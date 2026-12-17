import test from "node:test";
import assert from "node:assert/strict";
import {
  initial,
  add,
  update,
  nextTask,
  codeFor,
  urlOK,
  reconcile,
  expireRoute,
  pending,
  finished,
  confirmDelivery,
} from "../ui/model.mjs";
import detector from "../Entregas/monitor.js";
import { Window } from "happy-dom";
import fs from "node:fs";
import { buildSync } from "esbuild";
const url =
  "https://myaccount.mercadolivre.com.br/post-purchase/my-purchases/99999123/status?packId=";
const pack = (id = "900001") => ({
  title: "Pacote",
  status: "Entrega prevista para hoje",
  url: url + id,
  code: id,
  eta: "Chegará hoje antes das 21h",
});
test("lojas e URLs válidas", () => {
  assert.equal(urlOK(url + 12, "ml"), true);
  assert.equal(
    urlOK("https://shopee.com.br/user/purchase/order/23456", "sh"),
    true,
  );
  assert.equal(
    urlOK(
      "https://www.amazon.com.br/gp/your-account/ship-track?orderId=123456789",
      "am",
    ),
    true,
  );
  for (const bad of [
    "http://mercadolivre.com.br/compras",
    "https://mercadolivre.com.br.fake.example/compras",
    "https://login:info@mercadolivre.com.br/compras",
    "https://www.amazon.com.br/gp/your-account/order-history",
    "https://mercadolivre.com.br/compras?token=1",
  ])
    assert.equal(urlOK(bad, "ml"), false);
});
test("compras sem remessa não entram na fila de entregas ativas", () => {
  const db = initial();
  const p = {
    ...pack(),
    store: "am",
    status: "Aguardando atualização",
    events: [{ status: "Aguardando atualização" }],
  };
  db.items.push(p);
  reconcile(db);
  assert.equal(p.probe, true);
  update(db, "am", {
    ...p,
    status: "Saiu para entrega",
    url: "https://www.amazon.com.br/gp/your-account/ship-track?orderId=900001",
  });
  assert.equal(p.probe, false);
});
test("identifica os nomes de produtos no lugar do texto genérico da imagem", () => {
  const el = {
    contains: () => true,
    querySelectorAll: () =>
      ["Capa azul", "Cabo USB"].map((name) => ({
        parentElement: {
          innerText: "Ir para Detalhes do Produto\n" + name + "\nx1",
        },
      })),
  };
  assert.equal(
    detector.shopeeTitle(el, () => true),
    "Capa azul + Cabo USB",
  );
});
test("dois pacotes de uma compra, sem duplicatas", () => {
  const db = initial();
  for (const code of ["900001", "900002", "900002"]) {
    assert.equal(codeFor(url + code), code);
    update(db, "ml", pack(code));
  }
  assert.equal(db.items.length, 2);
  add(db, "ml", url + "900001#track", "Favorito");
  assert.equal(db.items.length, 2);
  assert.equal(db.items[0].alias, "Favorito");
  assert.equal(update(db, "ml", pack("900002"), db.items[0].id), undefined);
});
test("link atualizado pelo histórico, entrega pendente e resposta definitiva", () => {
  const db = initial(),
    { p } = update(db, "ml", pack());
  update(
    db,
    "ml",
    { ...pack(), status: "Saiu para entrega", meters: 430 },
    p.id,
  );
  const row = {
    ...pack(),
    status: "Verificando histórico",
    url: p.url + "&orderId=456789",
  };
  const result = update(db, "ml", row);
  assert.equal(result.recheck, true);
  assert.equal(p.url, row.url);
  assert.equal(p.status, "Aguardando atualização");
  assert.equal(p.eta, "");
  const delivered = { ...row, status: "Entrega concluída" };
  assert.equal(update(db, "ml", delivered, p.id).alert, true);
  assert.ok(pending(p));
  assert.equal(finished(p), false);
  assert.equal(update(db, "ml", delivered, p.id), undefined);
  assert.equal(update(db, "ml", pack()), undefined);
  assert.equal(p.eta, "");
  assert.equal(
    nextTask(db, { id: "ml", list: 1000, due: {}, retry: 0 }, 5),
    null,
  );
  confirmDelivery(p);
  assert.ok(finished(p));
  assert.ok(!pending(p));
  const restored = JSON.parse(JSON.stringify(db));
  reconcile(restored);
  update(restored, "ml", pack());
  assert.ok(finished(restored.items[0]));
  assert.equal(restored.items.length, 1);
});
test("histórico antigo não pede confirmação nem envia avisos", () => {
  const db = initial(),
    { p } = update(db, "ml", { ...pack(), status: "Verificando histórico" });
  assert.ok(p.probe);
  const result = update(
    db,
    "ml",
    { ...pack(), status: "Entrega concluída" },
    p.id,
  );
  assert.equal(result.alert, false);
  assert.ok(finished(p));
  assert.equal(p.probe, false);
});
test("proximidade antiga expira e imagens da interface não viram pedidos", () => {
  const db = initial(),
    { p } = update(db, "ml", { ...pack(), status: "Está perto" }, "", 1000);
  assert.equal(expireRoute(p, 3500), false);
  db.items.push({
    store: "sh",
    title: "download_qr_code",
    status: "Em trânsito",
  });
  p.error = "unknown";
  reconcile(db, 200000);
  assert.equal(db.items.length, 1);
  assert.equal(p.error, "");
  assert.equal(p.status, "Aguardando atualização");
  assert.equal(p.eta, "");
});
test("comprovante supera os passos antigos, sem confundir a etapa futura", () => {
  assert.equal(
    detector.statusAtual(
      "Saiu para entrega",
      ["Preparando", "Entregue", "Entregamos em teste", "Recebido por: teste"],
      false,
    ),
    "Entrega concluída",
  );
  assert.equal(
    detector.statusAtual("", ["Saiu para entrega", "Entregue"], false),
    "Saiu para entrega",
  );
  assert.equal(
    detector.statusAtual(
      "Em trânsito",
      ["Pedido entregue. Recebido por: teste", "FINALIZADO"],
      true,
    ),
    "Entrega concluída",
  );
  assert.equal(
    detector.detectar("Não foi possível entregar"),
    "Tentativa de entrega sem sucesso",
  );
});
test("rota, limite, oscilação, conclusão e histórico", () => {
  const db = initial(),
    { p } = update(db, "ml", pack());
  const read = (meters, status = "Saiu para entrega") =>
    update(db, "ml", { ...pack(), status, meters }, p.id);
  assert.equal(read(1200).alert, true);
  assert.equal(read(990).alert, true);
  assert.equal(read(900).alert, false);
  assert.equal(read(1010).alert, false);
  assert.equal(read(800).alert, false);
  assert.equal(read(50, "Entrega concluída").alert, true);
  assert.equal(read(1000), undefined);
  assert.equal(p.status, "Entrega concluída");
  assert.equal(p.events.length, 6);
});
test("distância configurável e alerta ausente na Shopee", () => {
  const db = initial();
  db.radius = 500;
  const { p } = update(db, "ml", pack());
  update(
    db,
    "ml",
    { ...pack(), status: "Saiu para entrega", meters: 700 },
    p.id,
  );
  assert.equal(p.status, "Saiu para entrega");
  update(
    db,
    "ml",
    { ...pack(), status: "Saiu para entrega", meters: 485 },
    p.id,
  );
  assert.equal(p.status, "Está perto");
  assert.equal(
    update(db, "sh", { ...pack(), status: "Saiu para entrega", meters: 12 }).p
      .status,
    "Saiu para entrega",
  );
  assert.equal(
    detector.detectar("Começamos o percurso! Chegará hoje antes das 21h"),
    "Saiu para entrega",
  );
});
test("agendamento respeita pausa, arquivo e prazo da próxima consulta", () => {
  const db = initial(),
    { p } = update(db, "ml", pack());
  const s = { id: "ml", list: 200, due: { [p.id]: 100 }, retry: 0 };
  assert.equal(nextTask(db, s, 50), null);
  assert.equal(nextTask(db, s, 110), p);
  p.archived = true;
  assert.equal(nextTask(db, s, 110), null);
  assert.equal(nextTask(db, s, 210).id, "");
  db.paused.push("ml");
  assert.equal(nextTask(db, s, 210), null);
});
test("projeção de Mercator e mapa incompleto", () => {
  const center = [0, 0],
    x = detector.projetar(center, 15, 100, 0);
  assert.ok(Math.abs(detector.distancia(center, x) - 477) < 2);
  assert.deepEqual(detector.projetar(center, 15, 0, 0), center);
  const pt = (left) => ({
    getBoundingClientRect: () => ({ left, top: 250, width: 24, height: 24 }),
    matches: () => false,
    querySelector: () => null,
  });
  const map = {
    querySelector: () => ({ href: "https://maps.google.com/maps?ll=0,0&z=15" }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 500 }),
    querySelectorAll: () => [pt(150), pt(350)],
  };
  assert.ok(Math.abs(detector.mapaML(map).meters - 954) < 3);
  assert.equal(detector.mapaML(map).neutral, true);
  map.querySelectorAll = () => [pt(150)];
  assert.deepEqual(detector.mapaML(map), {});
});
test("painel local, notificações e controles", async () => {
  const w = new Window({
    url: "https://rota.local/index.html",
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableCSSFileLoading: true,
      disableJavaScriptFileLoading: true,
    },
  });
  const messages = [];
  try {
    const d = w.document;
    d.body.innerHTML = fs
      .readFileSync("ui/index.html", "utf8")
      .split("<body>")[1];
    let receive;
    w.chrome = {
      webview: {
        postMessage: (m) => messages.push(m),
        addEventListener: (_, cb) => (receive = cb),
      },
    };
    w.eval(
      buildSync({ entryPoints: ["ui/main.js"], write: false, bundle: true })
        .outputFiles[0].text,
    );
    assert.equal(messages[0].action, "ready");
    receive({ data: { type: "start" } });
    assert.equal(messages.filter((x) => x.action === "sync").length, 2);
    receive({
      data: {
        type: "result",
        store: "ml",
        state: "ok",
        id: "",
        result: { list: true, items: [pack(), pack("900002")] },
      },
    });
    assert.equal(d.querySelectorAll(".row").length, 2);
    const id = d.querySelector(".row").dataset.id;
    const msg = {
      data: {
        type: "result",
        store: "ml",
        state: "ok",
        id,
        result: {
          list: false,
          items: [
            {
              ...pack(),
              status: "Saiu para entrega",
              meters: 530,
              driver: [-10, -45],
              home: [-10.005, -45],
            },
          ],
        },
      },
    };
    receive(msg);
    receive(msg);
    assert.equal(messages.filter((x) => x.action === "notify").length, 1);
    assert.equal(d.querySelectorAll(".point").length, 2);
    const current = d.querySelector("#map");
    receive(msg);
    assert.equal(d.querySelector("#map"), current);
    const click = (action) =>
      d.querySelector('[data-a="' + action + '"]').click();
    click("expand");
    assert.ok(d.querySelector(".visual.big"));
    click("expand");
    click("archive");
    assert.equal(d.querySelectorAll(".row").length, 1);
    click("add");
    assert.ok(d.querySelector("dialog").open);
    click("close");
    d.querySelector('[data-id="settings"]').click();
    assert.ok(d.querySelector("#radius"));
    assert.equal(w.localStorage.getItem("rota-v2").includes("driver"), false);
    d.querySelector('[data-id="active"]').click();
    const active = d.querySelector(".row").dataset.id;
    receive({
      data: { type: "result", store: "ml", state: "unknown", id: active },
    });
    assert.equal(
      d.querySelector('[data-status="ml"]').textContent,
      "Conectada",
    );
    assert.equal(d.querySelector(".warning"), null);
    const done = {
      data: {
        type: "result",
        store: "ml",
        id: active,
        state: "ok",
        result: {
          list: false,
          items: [{ ...pack("900002"), status: "Entrega concluída" }],
        },
      },
    };
    receive(done);
    assert.ok(d.querySelector("dialog").open);
    click("later");
    receive(done);
    assert.equal(d.querySelector("dialog").open, false);
    assert.equal(d.querySelectorAll(".row").length, 1);
    click("received");
    click("confirm");
    assert.equal(d.querySelectorAll(".row").length, 0);
    d.querySelector('[data-id="done"]').click();
    assert.equal(d.querySelectorAll(".row").length, 1);
    assert.match(d.body.textContent, /Recebimento confirmado por você/);
  } finally {
    await w.happyDOM.abort();
    w.close();
  }
});

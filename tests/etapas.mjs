import test from "node:test";
import assert from "node:assert/strict";
import {
  initial,
  update,
  add,
  attachCarrier,
  reconcile,
  expireRoute,
  removeFeed,
} from "../ui/model.mjs";
const url =
  "https://www.amazon.com.br/gp/your-account/order-details?orderID=123456789";
const day = 86400000;
function parcel(db = initial(), code = "123456789") {
  let now = new Date(2026, 11, 14, 8).getTime();
  const read = (status, { id, after = 60000, ...extra } = {}) => {
    now += after;
    const item = {
      title: "Fone " + code,
      code,
      url: url.replace("123456789", code),
      status,
      ...extra,
    };
    const r = update(db, "am", item, id, now);
    return r?.alert ? r.step : "";
  };
  return {
    db,
    read,
    item: () => db.items.find((p) => p.code === code),
    now: () => now,
  };
}

test("cada etapa avisa uma vez, na ordem", () => {
  const { read } = parcel();
  const got = [];
  for (const s of [
    "Em preparação",
    "Aguardando envio",
    "Enviado",
    "Em trânsito",
    "Entrega prevista para hoje",
    "Saiu para entrega",
    "Está perto • 3 paradas",
    "Está perto • 2 paradas",
    "Está perto • chegada iminente",
    "Saiu para entrega",
    "Entrega concluída",
  ])
    for (let i = 0; i < 3; i++) got.push(read(s));
  assert.deepEqual(got.filter(Boolean), [
    "transit",
    "today",
    "out",
    "near",
    "delivered",
  ]);
});

test("lista e detalhe discordando não geram avisos nem trocam o status", () => {
  const { read, item } = parcel();
  read("Em trânsito", { eta: "Chegará amanhã" });
  const { id } = item();
  let alerts = 0;
  for (let i = 0; i < 40; i++) {
    if (read("Entrega prevista", { eta: "Chegará amanhã" })) alerts++;
    if (read("Em trânsito", { id, eta: "Chegará entre 14h e 18h" })) alerts++;
    assert.equal(item().status, "Em trânsito");
  }
  assert.equal(alerts, 0);
  assert.equal(read("Entrega prevista para hoje"), "today");
  assert.equal(item().status, "Em trânsito");
  assert.equal(read("Entrega prevista para hoje"), "");
});

test("leitura que expira e volta não avisa de novo", () => {
  const { read, item, now } = parcel();
  read("Em trânsito");
  const { id } = item();
  assert.equal(read("Saiu para entrega", { id }), "out");
  for (let i = 0; i < 5; i++) {
    assert.ok(expireRoute(item(), now() + 1000000));
    assert.equal(read("Saiu para entrega", { id, after: 1000000 }), "");
  }
  assert.equal(
    item().events.filter((e) => e.status === "Saiu para entrega").length,
    1,
  );
});

test("nova rota em outro dia após tentativa sem sucesso", () => {
  const { read } = parcel();
  read("Em trânsito");
  assert.equal(read("Saiu para entrega"), "out");
  assert.equal(read("Tentativa de entrega sem sucesso"), "attempt");
  assert.equal(read("Saiu para entrega"), "");
  assert.equal(read("Tentativa de entrega sem sucesso"), "");
  assert.equal(read("Saiu para entrega", { after: day }), "out");
  assert.equal(read("Tentativa de entrega sem sucesso"), "attempt");
  assert.equal(read("Tentativa de entrega sem sucesso"), "");
});

test("loja e transportadora geram um único aviso", () => {
  const db = initial();
  const loja = add(db, "web", "https://loja.example/pedido/1", "Pedido");
  const link = "https://entregas.example/track/ABC123";
  const read = (p, status) =>
    update(db, "web", { url: p.url, status }, p.id)?.alert;
  read(loja, "Em preparação");
  const c = attachCarrier(db, loja, link);
  assert.equal(read(c, "Aguardando envio"), false);
  assert.equal(read(loja, "Enviado"), true);
  assert.equal(read(c, "Em trânsito"), false);
  assert.equal(read(c, "Saiu para entrega"), true);
  assert.equal(read(loja, "Saiu para entrega"), false);
  assert.equal(read(c, "Entrega concluída"), true);
  assert.equal(read(loja, "Entrega concluída"), false);
  removeFeed(db, loja, loja.id);
  assert.ok(c.steps.delivered);
});

test("importação inicial é silenciosa e pedido novo avisa", () => {
  const { db, read } = parcel();
  assert.equal(read("Em trânsito"), "");
  db.seen.am = true;
  const novo = parcel(db, "987654321");
  assert.equal(novo.read("Aguardando atualização"), "");
  assert.equal(novo.read("Em preparação"), "prep");
  assert.equal(novo.read("Em preparação"), "");
  assert.equal(parcel(db, "555555555").read("Verificando histórico"), "");
});

test("atualizar de versão não repete etapas já vistas", () => {
  const { db, read, item } = parcel();
  read("Em trânsito");
  read("Saiu para entrega");
  delete item().steps;
  delete db.seen;
  delete db.muted;
  reconcile(db, item().updated + 1000);
  assert.ok(item().steps.out && item().steps.transit && db.seen.am);
  assert.equal(read("Saiu para entrega"), "");
  assert.equal(read("Está perto"), "near");
});

test("etapa desligada fica registrada e não avisa ao religar", () => {
  const { db, read } = parcel();
  read("Em preparação");
  db.muted = ["transit"];
  assert.equal(read("Em trânsito"), "");
  db.muted = [];
  assert.equal(read("Em trânsito"), "");
  db.alerts = false;
  assert.equal(read("Saiu para entrega"), "");
  db.alerts = true;
  assert.equal(read("Saiu para entrega"), "");
  assert.equal(read("Está perto"), "near");
});

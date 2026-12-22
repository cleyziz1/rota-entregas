import test from "node:test";
import assert from "node:assert/strict";
import {
  findPlace,
  readEvent,
  setTrail,
  placeName,
  lastPlace,
} from "../ui/lugares.mjs";
import { initial, update, reconcile } from "../ui/model.mjs";
import detector from "../Entregas/monitor.js";

test("reconhece cidade e estado em formatos diferentes", () => {
  for (const [text, expected] of [
    ["Pedido recebido no centro de distribuição Cajamar - SP", "Cajamar, SP"],
    ["Pedido saiu do centro de distribuição, Franca-SP", "Franca, SP"],
    ["Unidade de Tratamento, CURITIBA - PR", "Curitiba, PR"],
    ["Chegou ao Hub_SP_São Paulo_Lapa", "São Paulo, SP"],
    ["Chegou ao hub Lapa, São Paulo - SP", "São Paulo, SP"],
    ["Chegou ao centro logístico em Várzea Grande/MT", "Várzea Grande, MT"],
    ["Chegou ao centro de triagem de Gravataí", "Gravataí, RS"],
    ["Chegou em Franco da Rocha", "Franco da Rocha, SP"],
    ["Coletado em Cajamar, São Paulo", "Cajamar, SP"],
    ["Chegou ao centro de distribuição de São Paulo", "São Paulo, SP"],
    ["Chegou ao SOC-MG2", "Minas Gerais"],
    ["Chegou ao centro de distribuição no estado de Goiás", "Goiás"],
    ["Pacote chegou em Mogi das Cruzes, SP", "Mogi das Cruzes, SP"],
    ["Chegou em Santa Bárbara d'Oeste - SP", "Santa Bárbara d'Oeste, SP"],
  ])
    assert.equal(placeName(findPlace(text)), expected, text);
  for (const text of [
    "Pedido chegou ao centro de distribuição",
    "Chegou ao hub Lapa",
    "Seu pedido saiu para entrega",
    "Unidade Central de distribuição",
    "Objeto postado",
  ])
    assert.equal(findPlace(text), null, text);
});

test("separa o local atual do próximo destino", () => {
  let e = readEvent({
    text: "Objeto em trânsito de Unidade de Tratamento, CURITIBA - PR para Unidade de Distribuição, LONDRINA - PR",
  });
  assert.equal(placeName(e), "Curitiba, PR");
  assert.equal(placeName(e.to), "Londrina, PR");
  assert.equal(e.kind, "Unidade de tratamento");
  e = readEvent({ text: "Pedido saiu para entrega em Campo Grande-MS" });
  assert.equal(placeName(e), "Campo Grande, MS");
  assert.equal(e.to, null);
});

test("lê datas do histórico e ignora endereço e previsão", () => {
  const events = [
    ["25/12/2026 09:10", "Pedido em trânsito para o hub Lapa, São Paulo - SP"],
    [
      "24/12/2026 22:04",
      "Pedido recebido no centro de distribuição, Guarulhos - SP",
    ],
    ["22/12/2026 18:30", "Pedido coletado no centro de triagem, Gravataí - RS"],
  ];
  const address =
    "Endereço de entrega\nRua do Hub, 10, Centro, Recife - PE\nCEP 50000-000 unidade Recife - PE\n";
  for (const text of [
    events.map((e) => e.join("\n")).join("\n"),
    events.map((e) => e.toReversed().join("\n")).join("\n"),
    events
      .toReversed()
      .map((e) => e.join("\n"))
      .join("\n"),
    events.map((e) => e.join(" ")).join("\n"),
  ]) {
    const p = {};
    assert.equal(setTrail(p, detector.trajeto(address + text), 1), true);
    assert.deepEqual(
      p.trail.map(placeName),
      ["Gravataí, RS", "Guarulhos, SP"],
      text,
    );
    assert.equal(p.trail[1].at, +new Date(2026, 11, 24, 22, 4), text);
    assert.equal(placeName(p.trail[1].to), "São Paulo, SP");
    assert.equal(setTrail(p, detector.trajeto(address + text), 2), false);
  }
  assert.deepEqual(
    detector.trajeto("Previsão de chegada na unidade Recife - PE\nEnviado"),
    [],
  );
});

test("página que mostra só o último evento soma ao trajeto", () => {
  const p = {};
  setTrail(p, [
    { text: "Chegou ao centro de distribuição, Franca - SP", at: 10 },
  ]);
  setTrail(p, [
    { text: "Chegou ao centro de distribuição, Cajamar - SP", at: 20 },
  ]);
  setTrail(p, [
    { text: "Chegou ao centro de distribuição, Cajamar - SP", at: 20 },
  ]);
  assert.deepEqual(p.trail.map(placeName), ["Franca, SP", "Cajamar, SP"]);
  assert.equal(setTrail(p, []), false);
  assert.equal(placeName(lastPlace(p)), "Cajamar, SP");
});

test("mesma página alternando preparação e chega hoje não suja o histórico", () => {
  const db = initial();
  let now = new Date(2026, 11, 22, 9).getTime();
  const url =
    "https://myaccount.mercadolivre.com.br/my_purchases/123456789/status";
  const read = (status, id) =>
    update(
      db,
      "ml",
      { title: "X", code: "123456789", url, status, eta: "Chegará hoje" },
      id,
      (now += 70000),
    );
  const { p } = read("Em preparação");
  let alerts = 0;
  for (let i = 0; i < 20; i++) {
    alerts += read("Entrega prevista para hoje", p.id).alert;
    alerts += read("Em preparação", p.id).alert;
  }
  assert.equal(alerts, 1);
  assert.equal(p.events.length, 1);
  assert.equal(p.status, "Em preparação");
  // Histories recorded by older versions are cleaned once.
  p.events = Array.from({ length: 12 }, (_, i) => ({
    status: i % 2 ? "Entrega prevista para hoje" : "Em preparação",
    eta: "Chegará hoje",
    at: now - i * 60000,
  }));
  delete db.cleaned;
  reconcile(db, now);
  assert.equal(p.events.length, 2);
});

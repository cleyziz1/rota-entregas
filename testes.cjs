const { detectar, metrosNoMapa } = require("./Entregas/monitor.js"),
  assert = require("node:assert/strict");
for (const [t, p] of [
  ["Seu pacote está a 850 m de distância", true],
  ["Seu entregador está a 1,2 km de você", false],
  ["Seu pedido está a 0,9 km de você", true],
  ["Faltam 3 paradas", true],
  ["13 paradas", false],
  ["Chegará em 15 minutos", true],
  ["Chega em 115 minutos", false],
  ["Você é o próximo", true],
  ["Saiu para entrega", false],
  ["Seu pedido foi entregue. Saiu para entrega", false],
  ["Seu pacote está chegando amanhã", false],
]) {
  assert.equal(detectar(t, false).startsWith("Está perto"), p, t);
  assert.equal(detectar(t, true).startsWith("Está perto"), false, t);
}
assert.equal(detectar("Saiu para entrega", true), "Saiu para entrega");
assert.equal(
  detectar("Seu pedido foi entregue. Saiu para entrega", true),
  "Entrega concluída",
);

const ponto = (nome, left) => ({
  getAttribute: () => nome,
  getBoundingClientRect: () => ({ width: 20, height: 20, left, bottom: 10 }),
});
const mapa = {
  querySelectorAll: () => [ponto("Entregador", 10), ponto("Sua casa", 180)],
  querySelector: () => ({
    innerText: "500 m",
    getBoundingClientRect: () => ({ width: 100 }),
  }),
};
assert.equal(metrosNoMapa(mapa), 850);
mapa.querySelector = () => null;
assert.equal(metrosNoMapa(mapa), null);

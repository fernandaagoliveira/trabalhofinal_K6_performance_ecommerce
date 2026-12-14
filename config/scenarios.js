// Configuração dos cenários de carga

export const cenarios = {
  // Cenário 1 — Modelo FECHADO (Closed Model)
  // Executor ramping-vus: controla o número de VUs ativos
  fluxo_compra_fechado: {
    executor: 'ramping-vus',
    exec: 'fluxoCompra',     // função exportada em tests/ecommerce.js
    startVUs: 0,
    stages: [
      { duration: '20s', target: 5 }, // Ramp-up: 0 → 5 VUs
      { duration: '40s', target: 5 }, // Platô:   mantém 5 VUs
      { duration: '20s', target: 0 }, // Ramp-down: 5 → 0 VUs
    ],
    gracefulRampDown: '10s',
  },

  // Cenário 2 — Modelo ABERTO (Open Model)
  // Executor ramping-arrival-rate: controla o throughput (req/s)
  navegacao_catalogo_aberto: {
    executor: 'ramping-arrival-rate',
    exec: 'navegarCatalogo',  // função exportada em tests/ecommerce.js
    startRate: 5,
    timeUnit: '1s',
    preAllocatedVUs: 20,
    maxVUs: 60,
    stages: [
      { duration: '20s', target: 20 }, // Ramp-up: 5 → 20 req/s
      { duration: '40s', target: 20 }, // Platô:   mantém 20 req/s
      { duration: '20s', target: 0  }, // Ramp-down: 20 → 0 req/s
    ],
  },
};

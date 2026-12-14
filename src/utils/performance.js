const { getRequestsPerSecond } = require('../services/requestRateMonitor');
function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function applyProfile(profile) {
  const rate = getRequestsPerSecond();
  let delay = 50, errorChance = 0;

  // GET /products — latência cresce gradualmente com o volume de requisições
  if (profile === 'gradual-latency')
    delay = rate <= 30 ? 50 : rate <= 60 ? 200 : rate <= 100 ? 800 : 2500;

  // GET /search/products — latência salta abruptamente acima de 60 req/s
  if (profile === 'abrupt-latency')
    delay = rate <= 60 ? 50 : 2000;

  // GET /orders — taxa de erros cresce gradualmente com o volume
  if (profile === 'gradual-errors') {
    delay = 50;
    errorChance = rate <= 30 ? 0 : rate <= 60 ? .15 : rate <= 100 ? .30 : .80;
  }

  // POST /orders — 90% de erro acima de 10 req/s
  if (profile === 'abrupt-errors') {
    delay = 50;
    errorChance = rate <= 10 ? 0 : .90;
  }

  await wait(delay);
  if (Math.random() < errorChance) {
    const error = new Error('Falha temporária ao processar a solicitação');
    error.status = 503;
    throw error;
  }
}

module.exports = { applyProfile };

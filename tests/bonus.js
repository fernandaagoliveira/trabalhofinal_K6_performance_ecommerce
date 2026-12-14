import http from 'k6/http';
import { check } from 'k6';

import { BASE_URL } from '../config/env.js';

// Define qual endpoint testar: "products" ou "search" (via variável de ambiente)
const nomeEndpoint = __ENV.ENDPOINT || 'products';

const mapaEndpoints = {
  products: {
    caminho: '/products?page=1&limit=20',
    rotulo: 'listagem_produtos',
  },
  search: {
    caminho: '/search/products?q=Notebook&page=1&limit=20',
    rotulo: 'busca_produtos',
  },
};

const endpointAlvo = mapaEndpoints[nomeEndpoint];

if (!endpointAlvo) {
  throw new Error(
    `ENDPOINT inválido: "${nomeEndpoint}". Use "products" ou "search".`
  );
}

// Sobe até 70 req/s para revelar degradação de latência (SLO: avg < 400ms, erros < 1%)
export const options = {
  scenarios: {
    pressao_endpoint_bonus: {
      executor: 'ramping-arrival-rate',
      exec: 'testarEndpointBonus',
      startRate: 10,
      timeUnit: '1s',
      preAllocatedVUs: 150,
      maxVUs: 200,
      stages: [
        { duration: '20s', target: 70 }, // ramp-up
        { duration: '30s', target: 70 }, // sustain
        { duration: '20s', target: 0  }, // ramp-down
      ],
    },
  },
  thresholds: {
    [`http_req_duration{endpoint:${endpointAlvo.rotulo}}`]: ['avg<400'],
    [`http_req_failed{endpoint:${endpointAlvo.rotulo}}`]:   ['rate<0.01'],
  },
};

export function testarEndpointBonus() {
  const resposta = http.get(`${BASE_URL}${endpointAlvo.caminho}`, {
    tags: { endpoint: endpointAlvo.rotulo },
  });

  check(resposta, {
    [`${nomeEndpoint}: HTTP 200`]: (r) => r.status === 200,
  });
}

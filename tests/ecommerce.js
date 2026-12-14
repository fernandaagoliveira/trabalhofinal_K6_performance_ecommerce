import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { SharedArray } from 'k6/data';

import { BASE_URL } from '../config/env.js';
import { cenarios } from '../config/scenarios.js';
import { criarUsuarioUnico } from '../helpers/dataGenerator.js';
import {
  duracaoCheckout,
  taxaSucessoCheckout,
  totalPedidosCriados,
  vuAtivos,
} from '../helpers/metrics.js';

// Usuários base carregados uma vez e compartilhados entre todas as VUs
const bancoDados = new SharedArray('base-usuarios', function () {
  return JSON.parse(open('../data/users.json'));
});

const cabecalhoJson = { 'Content-Type': 'application/json' };

export const options = {
  scenarios: cenarios,
  thresholds: {
    http_req_duration:     ['p(95)<1500'],
    http_req_failed:       ['rate<0.10'],
    duracao_checkout:      ['p(95)<1000'],
    taxa_sucesso_checkout: ['rate>0.90'],
  },
};

// Roda uma vez antes da carga: pré-cadastra um usuário por VU pra evitar 409
export function setup() {
  const idExecucao = `${Date.now()}_${Math.random().toString(36).slice(2)}`;

  const maxVusCompra = cenarios.fluxo_compra_fechado.stages.reduce(
    (max, stage) => Math.max(max, stage.target),
    cenarios.fluxo_compra_fechado.startVUs
  );
  const totalVUs = maxVusCompra + cenarios.navegacao_catalogo_aberto.maxVUs;

  const usuariosPorVu = [];

  for (let vu = 1; vu <= totalVUs; vu++) {
    const modelo      = bancoDados[(vu - 1) % bancoDados.length];
    const novoUsuario = criarUsuarioUnico(`setup_${idExecucao}_vu_${vu}`, modelo);

    const resposta = http.post(
      `${BASE_URL}/auth/register`,
      JSON.stringify(novoUsuario),
      { headers: cabecalhoJson }
    );

    check(resposta, {
      [`setup: usuário VU ${vu} cadastrado (201)`]: (r) => r.status === 201,
    });

    usuariosPorVu[vu - 1] = novoUsuario;
  }

  console.log(`✅ Setup concluído: ${totalVUs} usuários cadastrados.`);
  return { idExecucao, usuariosPorVu };
}

// Modelo fechado (ramping-vus): simula a jornada completa de compra
export function fluxoCompra(dados) {
  vuAtivos.add(__VU);

  const modelo          = bancoDados[(__VU - 1) % bancoDados.length];
  const usuarioDinamico = criarUsuarioUnico(
    `vu_${dados.idExecucao}_${__VU}_${__ITER}_${Date.now()}`,
    modelo
  );

  let tokenJwt      = '';
  let loginRealizado = false;

  group('01. Autenticação', () => {
    const respostaCadastro = http.post(
      `${BASE_URL}/auth/register`,
      JSON.stringify(usuarioDinamico),
      { headers: cabecalhoJson }
    );
    check(respostaCadastro, { 'cadastro: status 201': (r) => r.status === 201 });

    // Login com usuário pré-cadastrado no setup (token reutilizado nos próximos grupos)
    const usuarioSetup  = dados.usuariosPorVu[__VU - 1];
    const respostaLogin = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify(usuarioSetup),
      { headers: cabecalhoJson }
    );
    loginRealizado = check(respostaLogin, {
      'login: status 200':         (r) => r.status === 200,
      'login: token JWT presente': (r) => r.json('token') !== undefined,
    });

    if (loginRealizado) tokenJwt = respostaLogin.json('token');
  });

  if (!loginRealizado || !tokenJwt) {
    taxaSucessoCheckout.add(false);
    return;
  }

  sleep(1.5);

  const cabecalhoAutenticado = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenJwt}`,
  };

  group('02. Busca e Catálogo', () => {
    // Busca por termo antes de navegar no catálogo
    const termoBusca    = ['Notebook', 'Smartphone', 'Tablet'][__VU % 3];
    const respostaBusca = http.get(
      `${BASE_URL}/search/products?q=${termoBusca}&page=1&limit=10`,
      { headers: cabecalhoAutenticado }
    );
    check(respostaBusca, { 'busca: status 200': (r) => r.status === 200 });

    sleep(0.8);

    const respostaProdutos = http.get(`${BASE_URL}/products?page=1&limit=20`, {
      headers: cabecalhoAutenticado,
    });
    check(respostaProdutos, {
      'produtos: status 200':      (r) => r.status === 200,
      'produtos: lista retornada': (r) => {
        try { return Array.isArray(r.json('items')) || Array.isArray(r.json()); }
        catch { return false; }
      },
    });

    sleep(1);

    const idProduto       = Math.floor(Math.random() * 100) + 1;
    const respostaDetalhe = http.get(`${BASE_URL}/products/${idProduto}`, {
      headers: cabecalhoAutenticado,
    });
    check(respostaDetalhe, { 'produto detalhe: status 200': (r) => r.status === 200 });
  });

  sleep(1.2);

  let pedidoCriadoOk = false;
  group('03. Carrinho e Pedido', () => {
    const idProdutoCarrinho = Math.floor(Math.random() * 5000) + 1;

    const respostaCarrinho = http.post(
      `${BASE_URL}/cart/items`,
      JSON.stringify({ productId: idProdutoCarrinho, quantity: 1 }),
      { headers: cabecalhoAutenticado }
    );
    const itemAdicionado = check(respostaCarrinho, {
      'carrinho: item adicionado (201)': (r) => r.status === 201,
    });
    if (!itemAdicionado) {
      taxaSucessoCheckout.add(false);
      return;
    }

    sleep(0.8);

    const respostaPedido = http.post(`${BASE_URL}/orders`, null, {
      headers: cabecalhoAutenticado,
    });
    pedidoCriadoOk = check(respostaPedido, {
      'pedido: criado com sucesso (201)': (r) => r.status === 201,
    });

    duracaoCheckout.add(respostaPedido.timings.duration);
    taxaSucessoCheckout.add(pedidoCriadoOk);
    if (pedidoCriadoOk) totalPedidosCriados.add(1);
  });

  // Confirma o pedido no histórico — etapa extra de validação
  if (pedidoCriadoOk) {
    sleep(0.5);
    group('04. Confirmação do Pedido', () => {
      const respostaHistorico = http.get(`${BASE_URL}/orders`, {
        headers: cabecalhoAutenticado,
      });
      check(respostaHistorico, {
        'histórico: status 200':          (r) => r.status === 200,
        'histórico: pedido registrado':   (r) => {
          try {
            const lista = r.json();
            return Array.isArray(lista) && lista.length > 0;
          } catch { return false; }
        },
      });
    });
  }

  sleep(1);
}

// Modelo aberto (ramping-arrival-rate): simula tráfego variado no catálogo
export function navegarCatalogo() {
  // Alterna entre listagem e busca para variar o padrão de requisições
  if (__ITER % 2 === 0) {
    const resposta = http.get(`${BASE_URL}/products?page=1&limit=20`);
    check(resposta, { 'catálogo: status 200': (r) => r.status === 200 });
  } else {
    const resposta = http.get(`${BASE_URL}/search/products?q=Notebook&page=1&limit=10`);
    check(resposta, { 'busca pública: status 200': (r) => r.status === 200 });
  }

  sleep(0.5);
}

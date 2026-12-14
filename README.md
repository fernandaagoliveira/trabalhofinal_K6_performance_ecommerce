# Trabalho Final Testes de Performance com k6

Projeto desenvolvido para a disciplina **PGATS — Automação de Testes de Performance**.  
API testada: eCommerce Performance Lab (Express.js, banco em memória).

## Estrutura

```
trabalho_final_K6_performance_ecommerce/
├── config/
│   ├── env.js            # BASE_URL via variável de ambiente
│   └── scenarios.js      # Cenários de carga (modelo fechado e aberto)
├── data/
│   └── users.json        # Base de usuários para o SharedArray
├── helpers/
│   ├── dataGenerator.js  # Geração de usuários únicos por VU/iteração
│   └── metrics.js        # Métricas customizadas (Trend, Rate, Counter)
├── src/                  # API eCommerce (servidor local)
├── tests/
│   ├── ecommerce.js      # Teste principal
│   └── bonus.js          # Teste bônus — endpoints com SLO violado
└── README.md
```

## Como rodar

**Subir a API:**
```bash
PORT=3001 npm start
```

**Teste principal:**
```bash
K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_EXPORT=dashboard_principal.html \
  k6 run -e BASE_URL=http://localhost:3001 tests/ecommerce.js
```

**Testes bônus:**
```bash
K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_EXPORT=evidencia_listagem_produtos.html \
  k6 run -e BASE_URL=http://localhost:3001 -e ENDPOINT=products tests/bonus.js

K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_EXPORT=evidencia_busca_produtos.html \
  k6 run -e BASE_URL=http://localhost:3001 -e ENDPOINT=search tests/bonus.js
```

## Conceitos aplicados

| # | Conceito | Onde |
|---|----------|------|
| 1 | Ramp-up / Ramp-down | `config/scenarios.js` — stages nos dois cenários |
| 2 | Think Time | `tests/ecommerce.js` — `sleep()` entre grupos |
| 3 | Checks | `tests/ecommerce.js` — validações de status e corpo |
| 4 | Thresholds | `tests/ecommerce.js` — SLOs de aprovação/reprovação |
| 5 | Dados Dinâmicos | `helpers/dataGenerator.js` — e-mails únicos por VU |
| 6 | Reuso de Token | `tests/ecommerce.js` — JWT obtido no grupo 01, reusado nos demais |
| 7 | Variáveis de Ambiente | `config/env.js` — `__ENV.BASE_URL` |
| 8 | SharedArray | `tests/ecommerce.js` — `data/users.json` compartilhado entre VUs |
| 9 | setup() | `tests/ecommerce.js` — pré-cadastro de usuários antes da carga |
| 10 | Métricas Customizadas | `helpers/metrics.js` — `duracaoCheckout`, `taxaSucessoCheckout`, `totalPedidosCriados` |
| 11 | Modelo Fechado | `config/scenarios.js` — executor `ramping-vus` |
| 12 | Modelo Aberto | `config/scenarios.js` — executor `ramping-arrival-rate` |
| 13 | Modularização | separação em `config/`, `helpers/`, `data/` e `tests/` |

## Bônus — Endpoints com SLO violado

SLO definido: latência média < 400ms e taxa de erros < 1%.

| Endpoint | Latência Média | Resultado |
|----------|---------------|-----------|
| GET /products | 611ms | ✗ SLO violado |
| GET /search/products | 1.410ms | ✗ SLO violado |

Evidências em <EvidenciasTeste_de_Performance> e nos dashboards HTML gerados.

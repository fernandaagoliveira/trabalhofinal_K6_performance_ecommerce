import { Trend, Rate, Counter, Gauge } from 'k6/metrics';

// Trend com histograma nativo (true) → p50, p90, p95, p99 mais precisos
export const duracaoCheckout      = new Trend('duracao_checkout', true);
export const taxaSucessoCheckout  = new Rate('taxa_sucesso_checkout');
export const totalPedidosCriados  = new Counter('total_pedidos_criados');
// Gauge para monitorar VUs ativos em tempo real durante o teste
export const vuAtivos             = new Gauge('vu_ativos');

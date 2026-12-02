# 006 · Logs JSON, request id, health check, métricas e monitoramento sintético

- **Status:** aceita · **Data:** 2026-12-01

## Decisão

- **Logs estruturados em JSON** (`src/observabilidade/logger.js`): legíveis por máquina e pesquisáveis no painel do Render.
- **Request id** em toda requisição (`X-Request-Id`), devolvido como `codigoErro` nos erros 500.
- **`/api/health`** com versão, commit, uptime e ping do banco; usado pelo Render, pelo `HEALTHCHECK` do Docker e pelo pipeline.
- **`/api/metricas`** (administrador): contadores por classe de status, taxa de erro, latência p50/p95/p99 e últimos erros, em memória.
- **Monitoramento sintético** no GitHub Actions a cada 3 h, que abre e fecha uma issue de incidente.

## Alternativas

- **Prometheus + Grafana / Datadog / New Relic:** mais completos, mas exigem outro serviço ou conta paga. O formato das métricas
  permite trocar depois.

## Consequências

As métricas zeram quando o processo reinicia (aceitável para diagnóstico). Os logs ficam pelo período de retenção do Render.

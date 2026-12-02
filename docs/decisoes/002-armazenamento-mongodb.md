# 002 · Histórico no mesmo MongoDB Atlas, em coleções próprias

- **Status:** aceita · **Data:** 2026-12-01

## Contexto

A plataforma já usa MongoDB Atlas (M0 gratuito). O histórico tem poucos milhares de linhas e os indicadores precisam combiná-lo
com as consultas da plataforma.

## Decisão

Criar as coleções `atendimentos_historico` (registro tratado, com campos derivados) e `lotes_importacao` (auditoria) no mesmo banco,
com índices em `codigo` (único), `dataConsulta` e `especialidade + dataConsulta`. Os indicadores são calculados na API por funções puras.

## Alternativas

- **Data warehouse (BigQuery/Redshift):** custo e complexidade desproporcionais ao volume; mais um serviço para manter.
- **Agregações do MongoDB (`$group`) para todos os indicadores:** mais rápidas em volume grande, porém mais difíceis de testar e de
  reaproveitar no script de validação do pipeline. Ficam como evolução se o volume crescer (já são usadas na telemetria).

## Consequências

Uma única conexão e um único backup. O cálculo em memória atende bem até dezenas de milhares de registros; acima disso, migrar para agregações.

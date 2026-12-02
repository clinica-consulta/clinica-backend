# 001 · Histórico de atendimentos sintético e anonimizado

- **Status:** aceita · **Data:** 2026-12-01

## Contexto

Os indicadores precisam de meses de histórico, mas a plataforma está em uso há pouco tempo e dados reais de pacientes são
dados pessoais sensíveis (LGPD). O guia do Projeto Integrador aceita e recomenda dados sintéticos ou anonimizados.

## Decisão

Gerar o histórico com `scripts/gerar-dados-sinteticos.js`:

- semente fixa (mulberry32): o mesmo arquivo em qualquer máquina, o que torna a análise reproduzível e testável;
- duas fontes com formatos diferentes (sistema legado em CSV com `,` e planilha do Excel com `;`), como numa migração real;
- nenhum dado identificável: só idade, especialidade, convênio, canal, confirmação, status e valor;
- padrões conhecidos inseridos de propósito (antecedência e confirmação afetam as faltas) e cerca de 3% de linhas com erros reais.

Os indicadores também usam as consultas reais da plataforma (`fonte=sistema`), convertidas para o mesmo formato.

## Alternativas

- **Base pública (DATASUS/SIA):** agregada por município e mês, sem o nível de consulta individual que os indicadores exigem.
- **Dataset público de no-show (Kaggle, Brasil 2016):** licença e contexto diferentes; não permitiria demonstrar a ingestão de várias fontes.

## Consequências

Os números ilustram o método, não a realidade de uma clínica; isso está escrito nas limitações do relatório de análise.

# 003 · Rejeitar linhas inválidas com motivo; corrigir só o que é inequívoco

- **Status:** aceita · **Data:** 2026-12-01

## Contexto

Arquivos vindos de planilhas têm erros (datas inexistentes, duplicidades, especialidades fora do catálogo). Corrigir por suposição
esconderia problemas e distorceria os indicadores.

## Decisão

- **Tratar** só o que tem uma única interpretação: espaços, maiúsculas, acentos, `DD/MM/AAAA`, `R$ 1.250,50`, sinônimos de status e canal.
- **Rejeitar** o resto com um código de motivo e o número da linha, gravando tudo no lote da importação.
- **Ausência** em campo opcional (idade, confirmação) vira nulo e entra na métrica de completude, sem rejeitar a linha.
- **Idempotência:** arquivo com o mesmo hash é recusado (409) e identificador já existente é rejeitado (`DUPLICADO_NO_BANCO`).
- **Bloqueio no pipeline:** rejeição acima de 10% faz o CI falhar.

## Consequências

A taxa de rejeição (2,7% nos dados de exemplo) fica visível no painel e no relatório. A clínica corrige a origem e reimporta.

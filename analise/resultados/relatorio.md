# Relatório de análise: histórico de atendimentos

Gerado automaticamente por `analise/analise_atendimentos.py` a partir dos dados tratados pela API
(mesmas regras de validação). Período: 01/06/2026 a 30/11/2026.

## 1. Qualidade dos dados

| Métrica | Valor |
|---|---|
| Linhas lidas | 2855 |
| Registros válidos | 2779 |
| Linhas rejeitadas | 76 (2.7%) |
| Idade ausente | 4.1% (mantida como nula; mediana usada só no modelo) |
| Confirmação ausente | 0.0% |

Motivos de rejeição:

| motivos                      |   linhas |
|:-----------------------------|---------:|
| DUPLICADO_NO_ARQUIVO         |       14 |
| AGENDAMENTO_APOS_CONSULTA    |        9 |
| IDADE_INVALIDA               |        8 |
| CONFIRMACAO_INVALIDA         |        8 |
| CAMPO_OBRIGATORIO            |        7 |
| ESPECIALIDADE_DESCONHECIDA   |        7 |
| DATA_INVALIDA                |        6 |
| STATUS_INCOMPATIVEL_COM_DATA |        6 |
| STATUS_INVALIDO              |        5 |
| VALOR_INVALIDO               |        3 |
| HORA_INVALIDA                |        3 |

![Motivos de rejeição](graficos/qualidade-rejeicoes.png)

## 2. Indicadores gerais

- **Absenteísmo:** 13.0% (meta ≤ 15%). Fórmula: faltas ÷ (realizadas + faltas) × 100.
- **Cancelamento:** 7.7%. Fórmula: canceladas ÷ total × 100.
- **Conferência com a API:** absenteísmo API 13% x Python 13.0% · cancelamento API 7.7% x Python 7.7% → **OK**.

![Série mensal](graficos/serie-mensal.png)

| mes     |   consultas |   absenteismo_% |
|:--------|------------:|----------------:|
| 2026-06 |         369 |            13.7 |
| 2026-07 |         425 |            14.3 |
| 2026-08 |         414 |            11.7 |
| 2026-09 |         486 |            15   |
| 2026-10 |         539 |            12.4 |
| 2026-11 |         546 |            11.2 |

## 3. Onde estão as faltas

### Por especialidade

| especialidade        |   consultas |   faltas |   absenteismo_% |
|:---------------------|------------:|---------:|----------------:|
| Psiquiatria          |         161 |       34 |            21.1 |
| Dermatologia         |         239 |       45 |            18.8 |
| Oftalmologia         |         186 |       33 |            17.7 |
| Endocrinologia       |         138 |       23 |            16.7 |
| Ortopedia            |         200 |       29 |            14.5 |
| Clínica geral        |         570 |       70 |            12.3 |
| Cardiologia          |         277 |       34 |            12.3 |
| Otorrinolaringologia |         107 |       13 |            12.1 |
| Urologia             |          82 |        8 |             9.8 |
| Pediatria            |         275 |       21 |             7.6 |
| Neurologia           |         106 |        8 |             7.5 |
| Ginecologia          |         224 |       15 |             6.7 |

![Por especialidade](graficos/absenteismo-especialidade.png)

**Leitura:** Psiquiatria tem a maior taxa (21.1%). Especialidades acima da meta são candidatas a lembrete reforçado.

### Por antecedência do agendamento

| faixa     |   consultas |   faltas |   absenteismo_% |
|:----------|------------:|---------:|----------------:|
| 0-2 dias  |         753 |       56 |             7.4 |
| 3-7 dias  |         816 |       91 |            11.2 |
| 8-14 dias |         542 |       77 |            14.2 |
| 15+ dias  |         454 |      109 |            24   |

![Por antecedência](graficos/absenteismo-antecedencia.png)

**Leitura:** consultas marcadas com 15 dias ou mais de antecedência faltam 24.0%,
contra 7.4% nas marcadas com até 2 dias. Teste qui-quadrado: χ² = 72.5, p = 1.2e-15
(diferença estatisticamente significativa a 5%).

### Por confirmação de presença

| confirmouPresenca   |   consultas |   faltas |   absenteismo_% |
|:--------------------|------------:|---------:|----------------:|
| Não confirmou       |         948 |      226 |            23.8 |
| Confirmou           |        1617 |      107 |             6.6 |

![Por confirmação](graficos/absenteismo-confirmacao.png)

**Leitura:** teste qui-quadrado χ² = 155.4, p = 1.1e-35. A confirmação está associada a
17.2 pontos percentuais a menos de faltas.
Isso justifica o pedido de confirmação que a plataforma já envia (associação, não prova causal: quem confirma pode ser um paciente mais organizado).

### Por dia da semana, faixa etária e canal

| diaSemana   |   consultas |   faltas |   absenteismo_% |
|:------------|------------:|---------:|----------------:|
| Seg         |         540 |       73 |            13.5 |
| Ter         |         503 |       60 |            11.9 |
| Qua         |         506 |       51 |            10.1 |
| Qui         |         503 |       70 |            13.9 |
| Sex         |         513 |       79 |            15.4 |

![Por dia da semana](graficos/absenteismo-dia-semana.png)

| faixaEtaria   |   consultas |   faltas |   absenteismo_% |
|:--------------|------------:|---------:|----------------:|
| 0-17          |         263 |       20 |             7.6 |
| 18-39         |         695 |      118 |            17   |
| 40-59         |         598 |       96 |            16.1 |
| 60+           |         905 |       85 |             9.4 |

| canal    |   consultas |   faltas |   absenteismo_% |
|:---------|------------:|---------:|----------------:|
| Portal   |        1150 |      140 |            12.2 |
| Recepção |         874 |      116 |            13.3 |
| Telefone |         541 |       77 |            14.2 |

## 4. Modelo de risco de falta (regressão logística)

| Item | Valor |
|---|---|
| Amostras de treino / teste | 1795 / 770 |
| AUC no conjunto de teste | 0.725 |
| Razão de chance: +7 dias de antecedência | 1.4 |
| Razão de chance: confirmou presença | 0.24 |
| Razão de chance: +10 anos de idade | 0.86 |

**Leitura:** AUC de 0.725 indica capacidade razoável de ordenar as consultas por risco.
O uso proposto é priorizar a quem a recepção liga antes da consulta, não negar atendimento.

## 5. Limitações

- Os dados são **sintéticos** (gerados por `scripts/gerar-dados-sinteticos.js` com semente fixa), com padrões inspirados
  em estudos de absenteísmo ambulatorial; os números ilustram o método, não a realidade de uma clínica específica.
- Linhas com erro são **rejeitadas**, não corrigidas por suposição; a taxa de rejeição fica visível acima.
- Idade ausente não é imputada nos indicadores; só no modelo (mediana), para não descartar a consulta.
- Associação não é causalidade: confirmar presença e faltar menos podem ter uma causa comum.

## 6. Recomendações

1. Ligar ou enviar lembrete extra para consultas com mais de 14 dias de antecedência que não foram confirmadas.
2. Acompanhar Psiquiatria de perto: está acima do limite de alerta da API.
3. Oferecer as vagas liberadas por cancelamento para a lista de espera (funcionalidade já existente).

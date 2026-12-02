# Dados e indicadores

Como os dados entram, são tratados, armazenados e viram indicadores. Visão geral do fluxo:

```mermaid
flowchart LR
    A[CSV do sistema legado<br/>separador , · AAAA-MM-DD] --> C
    B[Planilha da recepção<br/>separador ; · DD/MM/AAAA · R$] --> C
    S[Consultas da plataforma<br/>coleção consultas] --> I
    C[Ingestão<br/>POST /api/dados/importacoes<br/>npm run dados:importar] --> V{Validação e<br/>tratamento}
    V -- inválida --> R[(lotes_importacao<br/>rejeições com motivo)]
    V -- válida --> H[(atendimentos_historico)]
    H --> I[Indicadores<br/>GET /api/indicadores]
    I --> P[Painel Indicadores e dados<br/>site]
    H --> X[Exportação CSV] --> Y[Análise em Python<br/>analise/]
    T[Sensores da clínica<br/>simulador] --> TL[POST /api/telemetria] --> TM[(telemetria)] --> P
```

## 1. Fontes de dados

| Fonte | Arquivo / coleção | Formato | Frequência | Volume | Origem registrada |
|---|---|---|---|---|---|
| Sistema anterior da clínica (jun–ago/2026) | `data/sample/historico-sistema-legado.csv` | CSV, separador `,`, datas `AAAA-MM-DD`, valor numérico | Carga única (migração) | 1.242 linhas | coluna `origem` = `sistema-legado` |
| Planilha da recepção (set–nov/2026) | `data/sample/historico-planilha-recepcao.csv` | CSV do Excel, separador `;`, datas `DD/MM/AAAA`, valor `R$ 250,00` | Mensal (exportação da planilha) | 1.613 linhas | coluna `origem` = `planilha-recepcao` |
| Plataforma Gestão de Consultas | coleção `consultas` | Documentos MongoDB | Contínua (cada agendamento) | cresce com o uso | `origem` = `sistema` |
| Sensores da clínica (opcional) | coleção `telemetria` | JSON por HTTP | A cada 10 s (simulador) | ~8.600 leituras/dia | campo `dispositivo` |

**Por que dados sintéticos?** Dados reais de pacientes são dados pessoais sensíveis (LGPD, art. 5º, II). O histórico é gerado por
`scripts/gerar-dados-sinteticos.js` com **semente fixa** (sempre os mesmos arquivos), sem nome, CPF ou contato: só idade, especialidade,
convênio e o resultado da consulta. Os padrões (mais faltas com agendamento antecipado, menos faltas com confirmação) foram
inseridos de propósito para que a análise tenha o que encontrar. Ver [decisão 001](decisoes/001-fonte-de-dados-sinteticos.md).

## 2. Dicionário de dados (CSV de entrada)

| Coluna | Obrigatória | Tipo / formato | Regra de validação | Tratamento |
|---|---|---|---|---|
| `id_registro` | sim | texto `[A-Za-z0-9_.-]`, até 40 | único no arquivo e no banco | — |
| `origem` | não | texto | — | vazio → nome do arquivo |
| `data_agendamento` | sim | `AAAA-MM-DD` ou `DD/MM/AAAA` | data existente; ≤ `data_consulta` | convertida para ISO |
| `data_consulta` | sim | idem | data existente; se futura, só pode estar `Cancelada` | convertida para ISO |
| `hora` | sim | `HH:MM` | entre 06:00 e 22:00 | `8:30` → `08:30` |
| `especialidade` | sim | texto | precisa estar no catálogo da clínica | sem acento/maiúsculas → nome oficial |
| `convenio` | não | texto | — | vazio → `Não informado`; `Particular` marca `particular=true` |
| `canal` | não | Portal, Recepção, Telefone | valor conhecido | `site`/`paciente` → Portal, `balcão` → Recepção, `whatsapp` → Telefone |
| `idade_paciente` | não | inteiro | 0 a 120 | vazio → nulo (dado ausente, não rejeita) |
| `confirmou_presenca` | não | sim/não | sim, s, true, 1 / não, n, false, 0 | → booleano; vazio → nulo |
| `status` | sim | Realizada, Não compareceu, Cancelada | valor conhecido | `falta`, `faltou`, `no-show` → Não compareceu |
| `valor` | não | número | ≥ 0 | `R$ 1.250,50` → 1250.5; vazio → 0 |

**Campos derivados** (calculados no tratamento): `antecedenciaDias` (consulta − agendamento), `diaSemana`, `mes` (`AAAA-MM`),
`turno` (Manhã/Tarde) e `faixaEtaria` (0-17, 18-39, 40-59, 60+).

## 3. Qualidade: o que é rejeitado

Linhas com erro são **rejeitadas com o motivo**, nunca corrigidas por suposição ([decisão 003](decisoes/003-rejeitar-registros-invalidos.md)).
Cada importação gera um **lote** (`lotes_importacao`) com: arquivo, origem, hash SHA-256, linhas lidas/aceitas/rejeitadas, contagem por motivo,
até 500 rejeições com número da linha, duração e quem importou. É a trilha de auditoria dos dados.

| Código | Significado |
|---|---|
| `COLUNAS_INCORRETAS` | Quantidade de colunas diferente do cabeçalho |
| `CAMPO_OBRIGATORIO` | Campo obrigatório vazio |
| `ID_INVALIDO` | Identificador com caracteres inválidos |
| `DATA_INVALIDA` | Data inexistente (ex.: 30/02) ou fora do formato |
| `HORA_INVALIDA` | Horário fora de 06:00–22:00 ou mal formatado |
| `AGENDAMENTO_APOS_CONSULTA` | Agendamento posterior à consulta |
| `STATUS_INVALIDO` | Status desconhecido |
| `STATUS_INCOMPATIVEL_COM_DATA` | Consulta futura marcada como realizada ou falta |
| `ESPECIALIDADE_DESCONHECIDA` | Especialidade fora do catálogo |
| `CANAL_INVALIDO` | Canal desconhecido |
| `IDADE_INVALIDA` | Idade fora de 0–120 |
| `CONFIRMACAO_INVALIDA` | Confirmação diferente de sim/não |
| `VALOR_INVALIDO` | Valor negativo ou não numérico |
| `DUPLICADO_NO_ARQUIVO` | Identificador repetido no mesmo arquivo |
| `DUPLICADO_NO_BANCO` | Identificador já importado por outro arquivo |

**Idempotência:** reenviar o mesmo arquivo (mesmo hash) é recusado com `409`; registros já existentes são rejeitados como `DUPLICADO_NO_BANCO`.
Assim, uma importação repetida nunca duplica dados.

**Resultado com os arquivos de exemplo:** 2.855 linhas lidas, 2.779 aceitas e 76 rejeitadas (2,7%); a idade está ausente em 4,1% dos
registros aceitos. O pipeline falha se a rejeição passar de 10% (`npm run dados:validar`).

## 4. Armazenamento (MongoDB Atlas)

| Coleção | Conteúdo | Chaves e índices |
|---|---|---|
| `atendimentos_historico` | um documento por atendimento importado (campos tratados + derivados) | `codigo` único; `dataConsulta`; `especialidade + dataConsulta`; `lote` |
| `lotes_importacao` | um documento por importação (auditoria e qualidade) | `hashSha256` |
| `consultas` | consultas da plataforma (já existia) | `profissional + data + hora`; `paciente + data` |
| `telemetria` | leituras dos sensores | `dispositivo + medidoEm`; TTL de 30 dias em `recebidoEm` |

Relacionamentos: `atendimentos_historico.lote → lotes_importacao._id`; `lotes_importacao.usuario → usuarios._id`.

Consultas usadas pelos indicadores (em `src/dados/ingestaoService.js`):

```js
// histórico filtrado por período e especialidade (usa o índice especialidade + dataConsulta)
RegistroAtendimento.find({ dataConsulta: { $gte: de, $lte: ate }, especialidade })
// consultas da plataforma no mesmo formato
Consulta.find({ data: { $gte: de, $lte: ate }, especialidade }).populate("paciente", "convenio dataNascimento")
// resumo dos sensores: agregação por dispositivo com mínimo, máximo, média e % dentro da faixa
LeituraSensor.aggregate([{ $match: { medidoEm: { $gte: desde } } }, { $group: { _id: { dispositivo, tipo }, ... } }])
```

## 5. Indicadores

Calculados por `src/dados/indicadores.js` (funções puras, testadas em `tests/dados.test.js`) e servidos em `GET /api/indicadores`
com filtros `de`, `ate`, `especialidade` e `fonte` (`todas`, `historico`, `sistema`). Cada indicador volta com fórmula, numerador,
denominador e interpretação em texto.

| Indicador | Fórmula | Fonte | Interpretação | Valor (dados de exemplo) |
|---|---|---|---|---|
| **Taxa de absenteísmo** | faltas ÷ (realizadas + faltas) × 100 | status das consultas encerradas | % de pacientes que não vieram. Meta ≤ 15%; acima de 20% numa especialidade gera alerta | 13,0% |
| **Taxa de cancelamento** | canceladas ÷ total × 100 | status | Cancelamento libera vaga (lista de espera); falta não | 7,7% |
| **Antecedência média** | média(data consulta − data agendamento) | datas | Quanto antes se marca; correlaciona com faltas | 9,2 dias |
| **Efeito da confirmação** | absenteísmo sem confirmação − absenteísmo com confirmação | `confirmou_presenca` + status | Quantos pontos percentuais de falta a confirmação evita | 17,2 p.p. |
| **Receita perdida com faltas** | Σ valor das consultas particulares com falta | `valor`, `convenio`, status | Impacto financeiro das faltas | R$ 27.660,00 |
| **Conformidade da geladeira** (opcional) | leituras dentro de 2–8 °C ÷ leituras × 100 | telemetria | % do tempo em que as vacinas estiveram na temperatura segura | depende do simulador |

Quebras disponíveis: por especialidade, mês, dia da semana e faixa de antecedência. **Alertas:** especialidades com absenteísmo
acima de 20% e pelo menos 20 consultas encerradas (nos dados de exemplo: Psiquiatria, 21,1%).

## 6. Análise exploratória (Python)

`analise/analise_atendimentos.py` lê os dados tratados (mesmas regras da API), gera gráficos, testa estatisticamente as hipóteses
e ajusta um modelo de risco de falta. O relatório completo fica em [`analise/resultados/relatorio.md`](../analise/resultados/relatorio.md)
e é regenerado a cada execução do pipeline (artefato `analise-de-dados`).

Principais achados:

- Faltas sobem com a antecedência: **7,4%** (0–2 dias) → **24,0%** (15+ dias). Qui-quadrado p < 0,001.
- Quem confirma presença falta bem menos (razão de chance 0,24). Qui-quadrado p < 0,001.
- Regressão logística com antecedência, idade, confirmação, convênio, dia, canal e especialidade: **AUC 0,725** em dados de teste.
- **Conferência cruzada:** o absenteísmo e o cancelamento recalculados em pandas precisam bater com os da API; se não baterem, o pipeline falha.

```bash
npm run dados:analise-preparar                 # gera analise/dados/ a partir dos CSV
pip install -r analise/requirements.txt
python analise/analise_atendimentos.py         # gera analise/resultados/
# sem Python instalado:
docker run --rm -v "$PWD/analise:/analise" -w /analise python:3.12-slim sh -c "pip install -q -r requirements.txt && python analise_atendimentos.py"
```

## 7. Telemetria dos sensores (extensão opcional de automação)

Uma clínica guarda vacinas e medicamentos termolábeis que precisam ficar entre **2 °C e 8 °C**. A extensão simula um gateway que lê
sensores e envia lotes de leituras à API ([decisão 008](decisoes/008-automacao-telemetria.md)).

| Item | Definição |
|---|---|
| Endpoint | `POST /api/telemetria` (uma leitura ou lista de até 100) |
| Autenticação | cabeçalho `X-Dispositivo-Token` = variável `DISPOSITIVO_TOKEN` (comparação em tempo constante) |
| Mensagem | `{ "dispositivo": "geladeira-vacinas-01", "tipo": "temperatura_geladeira", "valor": 5.2, "medidoEm": "2026-12-01T10:00:00Z" }` |
| Tipos e faixas | `temperatura_geladeira` 2–8 °C · `temperatura_ambiente` 18–26 °C · `umidade` 30–70% · `ocupacao_sala_espera` 0–30 pessoas |
| Validação | tipo conhecido, valor dentro da faixa física do sensor, horário não futuro; lote inválido é recusado inteiro |
| Alerta | leitura fora da faixa gera aviso para administrador e recepção (no máximo 1 a cada 15 min por sensor) e log `telemetria_fora_do_limite` |
| Consulta | `GET /api/telemetria/resumo?horas=24` (mín., máx., média, última leitura e % de conformidade por sensor) |
| Simulador | `npm run sensores:simular` ou `docker compose --profile sensores up -d simulador` |
| Segurança | dados 100% sintéticos; nenhum equipamento real é acionado; o endpoint só grava leituras, não comanda nada |

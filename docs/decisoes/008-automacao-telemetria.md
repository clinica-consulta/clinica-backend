# 008 · Telemetria por API HTTP com token (extensão opcional de automação)

- **Status:** aceita · **Data:** 2026-12-01

## Contexto

Clínicas guardam vacinas e medicamentos que precisam ficar entre 2 °C e 8 °C, e a lotação da sala de espera afeta o atendimento.
O guia do PI permite uma extensão de automação, desde que segura e integrada ao fluxo principal.

## Decisão

- Nível **intermediário (API de dispositivo)**: um gateway envia lotes de leituras para `POST /api/telemetria`, autenticado por `X-Dispositivo-Token`.
- Sensores **simulados** (`scripts/simulador-sensores.js`), incluindo a abertura da porta da geladeira, que leva a temperatura acima de 8 °C.
- Leituras fora da faixa geram **aviso para a equipe** no próprio sistema e um log; o resumo mostra a **conformidade** (% das leituras na faixa segura).
- As leituras expiram em 30 dias (índice TTL).

## Alternativas

- **MQTT (broker Mosquitto/HiveMQ):** padrão de IoT, mas exigiria um broker sempre ligado e um assinante na API; o plano grátis do Render
  dorme e perderia mensagens. O contrato da mensagem é o mesmo, então um gateway MQTT → HTTP pode ser adicionado depois.
- **Integração com equipamento real:** fora do escopo e sem autorização; o guia proíbe conectar equipamento crítico.

## Consequências

A extensão não altera o fluxo principal: sem `DISPOSITIVO_TOKEN`, o endpoint responde 503 e o resto da API funciona normalmente.

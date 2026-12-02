# Registros de decisão (ADR)

Cada arquivo registra uma escolha técnica: o contexto, a decisão, as alternativas descartadas e as consequências.

| Nº | Decisão | Tema |
|---|---|---|
| [001](001-fonte-de-dados-sinteticos.md) | Histórico de atendimentos sintético e anonimizado, com semente fixa | Dados |
| [002](002-armazenamento-mongodb.md) | Guardar o histórico no mesmo MongoDB Atlas, em coleções próprias | Dados / Nuvem |
| [003](003-rejeitar-registros-invalidos.md) | Rejeitar linhas inválidas com motivo, nunca corrigir por suposição | Dados |
| [004](004-nuvem-paas-render-atlas-vercel.md) | PaaS gratuito (Render + Atlas + Vercel) e imagem Docker portátil | Nuvem |
| [005](005-pipeline-github-actions.md) | Pipeline no GitHub Actions com bloqueios de qualidade | DevOps |
| [006](006-observabilidade.md) | Logs JSON, request id, health check, métricas e monitoramento sintético | DevOps |
| [007](007-seguranca.md) | Segredos fora do código e verificações automáticas de segurança | Segurança |
| [008](008-automacao-telemetria.md) | Telemetria por API HTTP com token (extensão opcional) | Automação |

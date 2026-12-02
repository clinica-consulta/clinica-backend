# Operação: executar, implantar, observar e recuperar

Guia para iniciar, testar e desligar o ambiente, acompanhar a versão no ar, investigar uma falha e voltar para a versão anterior.

## 1. Ambientes

| Ambiente | Onde | Como sobe | Banco |
|---|---|---|---|
| Desenvolvimento | máquina do aluno | `npm run dev` | MongoDB local |
| Local reproduzível | Docker na máquina | `docker compose up -d --build` | container `mongo:7` |
| Integração contínua | GitHub Actions | a cada push/PR (`.github/workflows/ci.yml`) | serviço `mongo:7` do job |
| Produção / demonstração | Render (API) + Vercel (site) | push na `main` | MongoDB Atlas |

URLs de demonstração:

- API: <https://clinica-senai-api.onrender.com> · health check: <https://clinica-senai-api.onrender.com/api/health>
- Site: <https://gestao-consultas.vercel.app>
- Imagens: <https://github.com/clinica-consulta/clinica-backend/pkgs/container/clinica-backend>

> O plano grátis do Render **dorme após 15 minutos sem acesso**: a primeira requisição pode levar até 1 minuto. Antes da apresentação,
> abra o `/api/health` para acordar o serviço.

## 2. Iniciar, testar e desligar

### Com Docker (recomendado para demonstrar)

```bash
docker compose up -d --build                         # banco + API em http://localhost:3000
curl http://localhost:3000/api/health                # {"status":"ok","versao":"1.16.0","commit":...}
docker compose --profile dados run --rm importador   # importa os CSV de data/sample
docker compose --profile sensores up -d simulador    # liga os sensores simulados (opcional)
docker compose logs -f api                           # logs estruturados
docker compose down                                  # desliga (dados ficam no volume)
docker compose down -v                               # desliga e apaga os dados
```

Acesso local: administrador `marco@senai.org.br` com a senha de `ADMIN_SENHA` (padrão local `admin123`).

### Sem Docker

```bash
npm install
npm run setup          # cria .env e o banco local
npm run dev            # API em http://localhost:3000
npm test               # 100+ testes (usa o banco gestao-consultas-teste)
npm run lint           # análise estática
npm run dados:validar  # valida os CSV sem gravar
npm run dados:importar # importa os CSV no banco do .env
```

### Na nuvem

- **Iniciar/atualizar:** merge na `main` (via pull request do Git Flow). O Render faz o build (`npm ci --omit=dev`) e só troca a versão
  quando o novo processo responde ao health check `/api/health`. O job **Implantação no Render** do pipeline espera e confere se o
  commit no ar é o commit do merge.
- **Testar:** `curl https://clinica-senai-api.onrender.com/api/health` e o painel do site.
- **Desligar:** no Render, *Settings → Suspend Web Service* (a URL deixa de responder e não há custo). *Resume* religa.
  No Atlas, o cluster M0 gratuito pode ficar ligado; para apagar os dados de demonstração use *Browse Collections → Drop*.
- **Variáveis:** ficam no painel do Render (Environment), nunca no código. Lista em `render.yaml` e `.env.example`.
  Segredos (`JWT_SECRET`, `DISPOSITIVO_TOKEN`) são gerados pelo próprio Render.

## 3. Versão identificável

Cada versão é identificada de quatro formas que precisam bater:

| Onde | Exemplo |
|---|---|
| `package.json` | `"version": "1.16.0"` |
| Tag e release no GitHub | `v1.16.0` (criada no fim do `release/1.16.0` do Git Flow) |
| Imagem Docker | `ghcr.io/clinica-consulta/clinica-backend:1.16.0` e `:sha-<commit>` |
| Health check em produção | `GET /api/health` → `{"versao":"1.16.0","commit":"<sha completo>"}` |

O workflow `release.yml` recusa publicar se a tag não for igual à versão do `package.json`.

## 4. Observabilidade

| Recurso | Onde | Para que serve |
|---|---|---|
| **Logs estruturados (JSON)** | painel *Logs* do Render, `docker compose logs api` | uma linha por requisição com `requestId`, método, caminho, status, duração e usuário; eventos como `importacao_concluida`, `telemetria_fora_do_limite`, `erro_nao_tratado` |
| **Request id** | cabeçalho `X-Request-Id` de toda resposta; campo `codigoErro` nos erros 500 | ligar a reclamação do usuário à linha exata do log |
| **Health check** | `GET /api/health` (público) | status, versão, commit, uptime e latência do banco; 503 se o banco cair |
| **Métricas** | `GET /api/metricas` (administrador) | total de requisições por classe (2xx/4xx/5xx), taxa de erro 5xx, latência p50/p95/p99, memória, ranking de rotas e os últimos 20 erros |
| **Monitoramento sintético** | workflow `monitoramento.yml` (a cada 3 h) | consulta API e site; se falhar, **abre a issue "Incidente: produção fora do ar"** (a equipe recebe e-mail) e fecha quando normaliza |
| **Alertas de negócio** | `alertas` em `/api/indicadores`; avisos de telemetria | especialidade com faltas acima de 20%; geladeira fora de 2–8 °C |

Exemplo de linha de log:

```json
{"horario":"2026-12-02T02:13:08.876Z","nivel":"info","mensagem":"importacao_concluida","lote":"6b0f7eb4...","arquivo":"historico-sistema-legado.csv","linhasLidas":1242,"aceitas":1209,"rejeitadas":33,"duracaoMs":233}
```

## 5. Diagnóstico de uma falha (roteiro)

1. **Está no ar?** `curl -i https://clinica-senai-api.onrender.com/api/health`
   - sem resposta / 502: serviço dormindo ou travado → aguarde 1 min; se continuar, veja *Events* no Render (build ou start falhou?).
   - `503` com `"banco":{"estado":"desconectado"}`: problema no MongoDB Atlas → confira o cluster, a senha em `MONGODB_URI` e a lista de IPs liberados (*Network Access*).
2. **Qual versão está no ar?** campos `versao` e `commit` do health check. Compare com a última execução do pipeline.
3. **O que o usuário viu?** Erros 500 devolvem `codigoErro`. Procure esse valor nos logs do Render (busca por texto): a linha
   `erro_nao_tratado` traz a mensagem e as primeiras linhas da pilha.
4. **Está piorando?** `GET /api/metricas` como administrador: `taxaErro5xx`, `latenciaMs.p95` e `ultimosErros`.
5. **Foi a última mudança?** Se o problema começou junto com um deploy, **volte a versão** (seção 6) e investigue com calma no ambiente local
   (`docker compose up` com a mesma tag de imagem).

**Exercício para a apresentação:** importar um CSV com cabeçalho errado pelo painel (ou `curl`) gera `400`, o lote aparece como `Falhou`
com o motivo e o log mostra `importacao_falhou` com o mesmo `requestId` da resposta.

## 6. Recuperação: voltar para a versão anterior

| Situação | Como voltar | Tempo |
|---|---|---|
| Deploy novo quebrou a produção | Render → *Events* → no deploy anterior, **Rollback** (reaproveita o build já pronto) | ~1 min |
| Precisa corrigir o código | `git revert <commit>` numa branch `hotfix/`, PR para a `main`; o pipeline testa e o Render publica | ~10 min |
| Render indisponível | rodar a imagem da versão anterior em qualquer host com Docker: `docker run -p 3000:3000 -e MONGODB_URI=... -e JWT_SECRET=... ghcr.io/clinica-consulta/clinica-backend:1.15.0` | ~5 min |
| Dados importados errados | apagar só o lote: `db.atendimentos_historico.deleteMany({ lote: ObjectId("<id>") })` e `db.lotes_importacao.deleteOne({ _id: ObjectId("<id>") })`; corrigir o CSV e reimportar | ~2 min |
| Banco corrompido | Atlas → *Backup* (snapshots) ou recriar com `npm run setup` + `npm run dados:importar` (dados de demonstração são reproduzíveis) | ~10 min |

Depois de qualquer recuperação: confirmar `versao`/`commit` em `/api/health`, rodar o workflow **Monitoramento** manualmente
(*Actions → Monitoramento → Run workflow*) e registrar o ocorrido na issue do incidente.

## 7. Custos

| Serviço | Plano | Custo | Limitação |
|---|---|---|---|
| Render (API) | Free | R$ 0 | dorme após 15 min; 750 h/mês |
| MongoDB Atlas | M0 | R$ 0 | 512 MB de armazenamento |
| Vercel (site) | Hobby | R$ 0 | uso não comercial |
| GitHub Actions + GHCR | repositório público | R$ 0 | — |

Para uso real, o primeiro passo seria o plano pago do Render (sem hibernação, ~US$ 7/mês) e backups automáticos do Atlas (M10).

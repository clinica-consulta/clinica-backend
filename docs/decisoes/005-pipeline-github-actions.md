# 005 · Pipeline no GitHub Actions com bloqueios de qualidade

- **Status:** aceita · **Data:** 2026-12-01

## Decisão

O workflow `ci.yml` roda em todo push e pull request, com jobs paralelos e um job final que depende de todos:

1. **Lint e dependências:** ESLint e `npm audit --omit=dev --audit-level=high`.
2. **Segredos:** gitleaks em todo o histórico.
3. **Testes:** unitários e de integração com MongoDB de verdade (serviço do job) e relatório de cobertura.
4. **Dados:** validação de esquema e qualidade dos CSV (bloqueia acima de 10% de rejeição) e análise em Python com conferência cruzada dos indicadores.
5. **Imagem:** build Docker e smoke test (sobe banco + API e confere `status`, `versao` e `commit` no `/api/health`). Na `main`, publica no GHCR.
6. **Implantação:** na `main`, espera o Render publicar e confere que o commit no ar é o do merge.

Também existem `codeql.yml` (análise de segurança), `release.yml` (imagem com o número da versão na tag), `monitoramento.yml`
(verificação periódica da produção) e o Dependabot.

## Alternativas

- **Deploy disparado só pelo pipeline (deploy hook):** suportado (`RENDER_DEPLOY_HOOK_URL`), mas exige desligar o deploy automático
  no Render; mantido como opção.
- **Jenkins/GitLab CI:** exigiriam servidor próprio ou migração do repositório.

## Consequências

Com a proteção da `main` exigindo os checks, qualquer job vermelho impede o merge. A verificação de implantação transforma
"subiu?" em evidência objetiva no próprio pipeline.

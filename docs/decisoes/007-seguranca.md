# 007 · Segredos fora do código e verificações automáticas de segurança

- **Status:** aceita · **Data:** 2026-12-01

| Risco | Controle | Verificação |
|---|---|---|
| Senha ou token no repositório | `.env` no `.gitignore`; segredos só no painel do Render; `.env.example` sem valores | gitleaks no pipeline (todo o histórico) |
| Dependência vulnerável | atualização de `mongoose`, `nodemailer` e `csv-parse`; Dependabot semanal | `npm audit --audit-level=high` bloqueia o pipeline |
| Falha no próprio código | ESLint; revisão por pull request | CodeQL `security-extended` |
| Acesso indevido | JWT com expiração; perfis (paciente, recepção, profissional, administrador); importação e métricas só para administrador | testes de permissão por perfil |
| Entrada maliciosa | validação de cada campo do CSV e da telemetria; limite de 5 MB por arquivo e 100 leituras por requisição | testes de validação |
| Dispositivo falso | token do dispositivo comparado em tempo constante | testes 401 |
| Dados pessoais | histórico anonimizado (sem nome, CPF ou contato); sensores sem dados pessoais | revisão manual |
| Contêiner | imagem `alpine`, só dependências de produção, usuário sem root | Dockerfile |

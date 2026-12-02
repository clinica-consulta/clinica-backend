# 004 · PaaS gratuito (Render + Atlas + Vercel) e imagem Docker portátil

- **Status:** aceita · **Data:** 2026-12-01

## Contexto

O projeto precisa de um ambiente de demonstração acessível pela internet, com custo zero para a equipe e sem administração de servidores.

## Decisão

| Camada | Serviço | Motivo |
|---|---|---|
| API | Render (Web Service, plano Free) | deploy a cada push, health check, rollback em um clique, variáveis de ambiente e logs no painel |
| Banco | MongoDB Atlas M0 | gerenciado, com backups e acesso restrito por usuário e IP |
| Site | Vercel | build e CDN para o front-end TanStack/Vite |
| Imagem | GitHub Container Registry | a mesma imagem testada no pipeline roda em qualquer nuvem com Docker |

A configuração da API está versionada em `render.yaml` (infraestrutura como código) e o ambiente completo em `docker-compose.yml`.

## Alternativas

- **AWS (ECS/EC2 + DocumentDB):** mais controle, mas cobra fora do free tier e exige rede, IAM e balanceador. Desproporcional para a demonstração.
- **Uma VM com Docker Compose:** barata, mas a equipe teria que cuidar de sistema operacional, TLS e atualizações.

## Consequências

- O plano grátis hiberna após 15 min sem acesso (primeira requisição lenta). Mitigação: abrir o health check antes da apresentação.
- Portabilidade garantida pela imagem Docker: trocar de provedor não exige mudar o código.

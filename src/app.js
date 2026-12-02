require("./config/mongoose");

const express = require("express");
const cors = require("cors");

const rotas = require("./routes");
const { rotaNaoEncontrada, tratarErros } = require("./middlewares/erros");
const { middlewareRequisicoes } = require("./observabilidade/metricas");
const { versaoAtual } = require("./observabilidade/versao");

const app = express();

app.disable("x-powered-by");
// Render, Vercel e Docker ficam atrás de um proxy: confia no primeiro salto para ler o IP real (limite por IP).
app.set("trust proxy", 1);
// Request id, log estruturado e métricas de cada requisição.
app.use(middlewareRequisicoes);

const origens = (process.env.CORS_ORIGIN || "")
    .split(",")
    .map((origem) => origem.trim())
    .filter(Boolean);

app.use(cors(origens.length ? { origin: origens } : {}));
// O webhook do Stripe precisa do corpo cru para conferir a assinatura, então vem antes do express.json().
app.post("/api/pagamentos/webhook", express.raw({ type: "application/json" }), require("./routes/pagamentoRoutes").webhook);
app.use(express.json({ limit: "6mb" }));

app.get("/", (_req, res) => {
    res.json({ mensagem: "API Gestão de Consultas funcionando!", documentacao: "/api", saude: "/api/health", ...versaoAtual() });
});

app.use("/api", rotas);

app.use(rotaNaoEncontrada);
app.use(tratarErros);

module.exports = app;

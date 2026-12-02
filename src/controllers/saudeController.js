const mongoose = require("mongoose");
const { versaoAtual } = require("../observabilidade/versao");
const { resumoMetricas } = require("../observabilidade/metricas");

const ESTADOS_BANCO = { 0: "desconectado", 1: "conectado", 2: "conectando", 3: "desconectando" };

// Health check usado pela nuvem (Render), pelo HEALTHCHECK do Docker e pelo pipeline:
// responde 200 com a versão em execução quando a API e o banco estão de pé, e 503 se o banco cair.
const health = async (_req, res) => {
    const estado = ESTADOS_BANCO[mongoose.connection.readyState] || "desconhecido";
    let latenciaMs = null;
    if (estado === "conectado") {
        const inicio = Date.now();
        try {
            await mongoose.connection.db.admin().ping();
            latenciaMs = Date.now() - inicio;
        } catch {
            latenciaMs = null;
        }
    }
    const saudavel = estado === "conectado" && latenciaMs !== null;
    res.status(saudavel ? 200 : 503).json({
        status: saudavel ? "ok" : "degradado",
        ...versaoAtual(),
        uptimeSegundos: Math.round(process.uptime()),
        banco: { estado, latenciaMs },
        horario: new Date().toISOString()
    });
};

const metricas = (_req, res) => {
    res.json({ ...versaoAtual(), ...resumoMetricas() });
};

module.exports = { health, metricas };

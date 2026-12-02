const { rateLimit } = require("express-rate-limit");

// Limite de requisições por IP nas rotas de dados, indicadores e telemetria: protege o banco contra
// abuso (consultas pesadas em sequência ou um dispositivo enviando sem parar). Nos testes o limite é desligado.
const criarLimite = ({ porMinuto, mensagem }) =>
    rateLimit({
        windowMs: 60 * 1000,
        limit: porMinuto,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        skip: () => process.env.NODE_ENV === "test",
        handler: (_req, res) => res.status(429).json({ mensagem })
    });

const limiteDados = criarLimite({
    porMinuto: Number(process.env.LIMITE_DADOS_POR_MINUTO) || 120,
    mensagem: "Muitas requisições de dados. Aguarde um minuto e tente de novo."
});

const limiteTelemetria = criarLimite({
    porMinuto: Number(process.env.LIMITE_TELEMETRIA_POR_MINUTO) || 120,
    mensagem: "Dispositivo enviando rápido demais. Agrupe as leituras em lotes."
});

module.exports = { limiteDados, limiteTelemetria };

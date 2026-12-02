const crypto = require("node:crypto");
const logger = require("./logger");

// Métricas em memória do processo da API: requisições, erros e tempo de resposta.
// Reiniciam junto com o serviço; servem para diagnóstico e para a demonstração do health check.

const iniciadoEm = new Date();
const AMOSTRAS = 1000;

const estado = {
    total: 0,
    porClasse: { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 },
    porRota: new Map(),
    duracoes: []
};

const percentil = (lista, p) => {
    if (!lista.length) return 0;
    const ordenada = [...lista].sort((a, b) => a - b);
    const indice = Math.min(ordenada.length - 1, Math.ceil((p / 100) * ordenada.length) - 1);
    return Math.round(ordenada[Math.max(0, indice)] * 10) / 10;
};

// Rota com o padrão (ex.: /api/consultas/:id), para não abrir uma linha por identificador.
const nomeDaRota = (req) => (req.route ? `${req.method} ${req.baseUrl}${req.route.path}` : `${req.method} (sem rota)`);

const registrarRequisicao = (req, status, duracaoMs) => {
    estado.total += 1;
    const classe = `${String(status)[0]}xx`;
    if (estado.porClasse[classe] !== undefined) estado.porClasse[classe] += 1;

    const rota = nomeDaRota(req);
    const atual = estado.porRota.get(rota) || { requisicoes: 0, erros: 0, duracaoTotalMs: 0 };
    atual.requisicoes += 1;
    if (status >= 500) atual.erros += 1;
    atual.duracaoTotalMs += duracaoMs;
    estado.porRota.set(rota, atual);

    estado.duracoes.push(duracaoMs);
    if (estado.duracoes.length > AMOSTRAS) estado.duracoes.shift();
};

// Gera (ou reaproveita) o X-Request-Id, devolve no cabeçalho e registra cada requisição no log.
const middlewareRequisicoes = (req, res, next) => {
    const recebido = String(req.headers["x-request-id"] || "");
    req.id = /^[\w-]{8,64}$/.test(recebido) ? recebido : crypto.randomUUID();
    res.setHeader("X-Request-Id", req.id);

    const inicio = process.hrtime.bigint();
    res.on("finish", () => {
        const duracaoMs = Number(process.hrtime.bigint() - inicio) / 1e6;
        registrarRequisicao(req, res.statusCode, duracaoMs);
        const nivel = res.statusCode >= 500 ? "erro" : res.statusCode >= 400 ? "aviso" : "info";
        // O health check é chamado o tempo todo pela nuvem; só aparece no log se falhar.
        if (req.originalUrl.startsWith("/api/health") && res.statusCode < 400) return;
        logger[nivel]("requisicao", {
            requestId: req.id,
            metodo: req.method,
            caminho: req.originalUrl.split("?")[0],
            status: res.statusCode,
            duracaoMs: Math.round(duracaoMs * 10) / 10,
            usuario: req.usuario ? String(req.usuario._id) : undefined
        });
    });
    next();
};

const resumoMetricas = () => {
    const rotas = [...estado.porRota.entries()]
        .map(([rota, dados]) => ({
            rota,
            requisicoes: dados.requisicoes,
            erros: dados.erros,
            duracaoMediaMs: Math.round((dados.duracaoTotalMs / dados.requisicoes) * 10) / 10
        }))
        .sort((a, b) => b.requisicoes - a.requisicoes);

    return {
        iniciadoEm: iniciadoEm.toISOString(),
        uptimeSegundos: Math.round(process.uptime()),
        requisicoes: {
            total: estado.total,
            porClasse: { ...estado.porClasse },
            taxaErro5xx: estado.total ? Math.round((estado.porClasse["5xx"] / estado.total) * 10000) / 100 : 0
        },
        latenciaMs: {
            p50: percentil(estado.duracoes, 50),
            p95: percentil(estado.duracoes, 95),
            p99: percentil(estado.duracoes, 99),
            amostras: estado.duracoes.length
        },
        memoriaMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
        rotas,
        ultimosErros: logger.ultimosErros()
    };
};

module.exports = { middlewareRequisicoes, resumoMetricas, percentil };

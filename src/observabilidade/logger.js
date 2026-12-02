// Logs estruturados em JSON (uma linha por evento), lidos no painel de logs do Render
// ou com `docker compose logs`. Cada linha tem horário, nível, mensagem e o contexto do evento.
// Nos testes os logs ficam desligados, a não ser que LOG_LEVEL seja definido.

const NIVEIS = { debug: 10, info: 20, aviso: 30, erro: 40, silencioso: 100 };

const nivelMinimo = () => {
    const padrao = process.env.NODE_ENV === "test" ? "silencioso" : "info";
    return NIVEIS[process.env.LOG_LEVEL || padrao] ?? NIVEIS.info;
};

// Últimos erros em memória, exibidos em /api/metricas para diagnóstico rápido.
const ultimosErros = [];
const LIMITE_ERROS = 20;

const registrar = (nivel, mensagem, contexto = {}) => {
    const evento = { horario: new Date().toISOString(), nivel, mensagem, ...contexto };
    if (nivel === "erro") {
        ultimosErros.unshift(evento);
        ultimosErros.length = Math.min(ultimosErros.length, LIMITE_ERROS);
    }
    if (NIVEIS[nivel] < nivelMinimo()) return;
    const linha = JSON.stringify(evento);
    if (nivel === "erro") console.error(linha);
    else console.log(linha);
};

const logger = {
    debug: (mensagem, contexto) => registrar("debug", mensagem, contexto),
    info: (mensagem, contexto) => registrar("info", mensagem, contexto),
    aviso: (mensagem, contexto) => registrar("aviso", mensagem, contexto),
    erro: (mensagem, contexto) => registrar("erro", mensagem, contexto),
    ultimosErros: () => [...ultimosErros]
};

module.exports = logger;

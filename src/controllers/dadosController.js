const LoteImportacao = require("../models/LoteImportacao");
const RegistroAtendimento = require("../models/RegistroAtendimento");
const AppError = require("../utils/AppError");
const { importarCsv, carregarRegistros } = require("../dados/ingestaoService");
const { calcularIndicadores } = require("../dados/indicadores");
const { MOTIVOS } = require("../dados/validacao");

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const FONTES = ["todas", "historico", "sistema"];

// POST /api/dados/importacoes — corpo em text/csv (arquivo cru) ou JSON { arquivo, origem, conteudo }.
const importar = async (req, res) => {
    const json = req.is("application/json");
    const conteudo = json ? req.body?.conteudo : req.body;
    if (typeof conteudo !== "string" || !conteudo.trim()) {
        throw new AppError("Envie o CSV no corpo (Content-Type: text/csv) ou em JSON no campo conteudo", 400);
    }
    const arquivo = String((json ? req.body.arquivo : req.query.arquivo) || "upload.csv").slice(0, 120);
    const origem = String((json ? req.body.origem : req.query.origem) || "").slice(0, 120) || undefined;

    const lote = await importarCsv({ conteudo, arquivo, origem, usuario: req.usuario._id, requestId: req.id });
    res.status(201).json(lote);
};

const listarImportacoes = async (_req, res) => {
    const lotes = await LoteImportacao.find().select("-rejeicoes").sort({ createdAt: -1 }).limit(50);
    res.json(lotes);
};

const obterImportacao = async (req, res) => {
    const lote = await LoteImportacao.findById(req.params.id);
    if (!lote) throw new AppError("Importação não encontrada", 404);
    res.json({ ...lote.toJSON(), descricaoMotivos: MOTIVOS });
};

// Relatório de qualidade: taxa de rejeição por motivo e completude dos campos opcionais.
const qualidade = async (_req, res) => {
    const [lotes, total, comIdade, comConfirmacao, comConvenio, comCanal] = await Promise.all([
        LoteImportacao.find({ status: "Concluído" }).select("-rejeicoes"),
        RegistroAtendimento.countDocuments(),
        RegistroAtendimento.countDocuments({ idadePaciente: { $ne: null } }),
        RegistroAtendimento.countDocuments({ confirmouPresenca: { $ne: null } }),
        RegistroAtendimento.countDocuments({ convenio: { $ne: "Não informado" } }),
        RegistroAtendimento.countDocuments({ canal: { $ne: "Não informado" } })
    ]);

    const linhasLidas = lotes.reduce((soma, lote) => soma + lote.linhasLidas, 0);
    const rejeitadas = lotes.reduce((soma, lote) => soma + lote.rejeitadas, 0);
    const porMotivo = {};
    for (const lote of lotes) {
        for (const [motivo, quantidade] of lote.porMotivo) porMotivo[motivo] = (porMotivo[motivo] || 0) + quantidade;
    }
    const pct = (parte) => (total ? Math.round((parte / total) * 1000) / 10 : null);

    res.json({
        lotes: lotes.length,
        linhasLidas,
        aceitas: lotes.reduce((soma, lote) => soma + lote.aceitas, 0),
        rejeitadas,
        taxaRejeicao: linhasLidas ? Math.round((rejeitadas / linhasLidas) * 1000) / 10 : null,
        porMotivo: Object.entries(porMotivo)
            .map(([motivo, quantidade]) => ({ motivo, descricao: MOTIVOS[motivo] || motivo, quantidade }))
            .sort((a, b) => b.quantidade - a.quantidade),
        registrosArmazenados: total,
        completude: {
            idadePaciente: pct(comIdade),
            confirmouPresenca: pct(comConfirmacao),
            convenio: pct(comConvenio),
            canal: pct(comCanal)
        },
        ultimaImportacao: lotes.sort((a, b) => b.createdAt - a.createdAt)[0] || null
    });
};

// Cada filtro precisa ser texto simples: ?especialidade[$ne]=x chegaria como objeto e viraria operador do MongoDB.
const lerFiltros = (query) => {
    for (const campo of ["de", "ate", "especialidade", "fonte"]) {
        if (query[campo] !== undefined && typeof query[campo] !== "string") throw new AppError(`Filtro ${campo} inválido`, 400);
    }
    const { de, ate } = query;
    const especialidade = query.especialidade?.trim().slice(0, 80);
    const fonte = query.fonte || "todas";
    if ((de && !DATA.test(de)) || (ate && !DATA.test(ate))) throw new AppError("Use as datas no formato AAAA-MM-DD", 400);
    if (de && ate && de > ate) throw new AppError("A data inicial deve ser anterior à final", 400);
    if (!FONTES.includes(fonte)) throw new AppError(`Fonte inválida. Use: ${FONTES.join(", ")}`, 400);
    return { de, ate, especialidade: especialidade || undefined, fonte };
};

// GET /api/indicadores?de=AAAA-MM-DD&ate=AAAA-MM-DD&especialidade=Cardiologia&fonte=todas|historico|sistema
const indicadores = async (req, res) => {
    const filtros = lerFiltros(req.query);
    const registros = await carregarRegistros(filtros);
    res.json({ filtros, ...calcularIndicadores(registros) });
};

// GET /api/dados/atendimentos.csv — exporta os dados tratados para análise externa (Python, planilha).
const exportarCsv = async (req, res) => {
    const filtros = lerFiltros(req.query);
    const registros = await carregarRegistros(filtros);
    const colunas = ["codigo", "origem", "dataAgendamento", "dataConsulta", "hora", "especialidade", "convenio", "particular", "canal", "idadePaciente", "faixaEtaria", "confirmouPresenca", "status", "valor", "antecedenciaDias", "diaSemana", "mes", "turno"];
    const escapar = (valor) => {
        const texto = valor === null || valor === undefined ? "" : String(valor);
        return /[",\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
    };
    const linhas = [colunas.join(","), ...registros.map((r) => colunas.map((c) => escapar(r[c])).join(","))];
    res.type("text/csv").attachment("atendimentos-tratados.csv").send(`${linhas.join("\n")}\n`);
};

module.exports = { importar, listarImportacoes, obterImportacao, qualidade, indicadores, exportarCsv };

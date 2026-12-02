const crypto = require("node:crypto");
const { parse } = require("csv-parse/sync");

const RegistroAtendimento = require("../models/RegistroAtendimento");
const LoteImportacao = require("../models/LoteImportacao");
const Especialidade = require("../models/Especialidade");
const Consulta = require("../models/Consulta");
const { ESPECIALIDADES } = require("../seed/catalogo");
const AppError = require("../utils/AppError");
const logger = require("../observabilidade/logger");
const { dataISO } = require("../utils/datas");
const { COLUNAS, validarCabecalho, validarLinha, mapaDeEspecialidades, normalizarTexto, faixaEtaria } = require("./validacao");

const LIMITE_REJEICOES_GUARDADAS = 500;

// Planilhas exportadas pelo Excel em português usam ";" como separador.
const detectarSeparador = (conteudo) => {
    const cabecalho = conteudo.split(/\r?\n/, 1)[0] || "";
    return (cabecalho.match(/;/g) || []).length > (cabecalho.match(/,/g) || []).length ? ";" : ",";
};

/**
 * Lê o CSV, valida o cabeçalho e cada linha, e separa aceitos e rejeitados. Não grava nada.
 * Usada pela importação (API e linha de comando) e pela checagem de dados do pipeline.
 */
const analisarCsv = (conteudo, { especialidades, origemPadrao, hoje = dataISO() }) => {
    const texto = String(conteudo ?? "");
    if (!texto.trim()) throw new AppError("Arquivo vazio", 400);

    let linhas;
    try {
        linhas = parse(texto, {
            delimiter: detectarSeparador(texto),
            columns: (cabecalho) => cabecalho.map((coluna) => normalizarTexto(coluna).replace(/\s/g, "_")),
            bom: true,
            skip_empty_lines: true,
            trim: true,
            relax_column_count: true,
            relax_quotes: true,
            info: true
        });
    } catch (erro) {
        throw new AppError(`CSV ilegível: ${erro.message}`, 400);
    }

    const colunas = linhas[0] ? Object.keys(linhas[0].record) : [];
    const faltando = validarCabecalho(colunas.length ? colunas : texto.split(/\r?\n/, 1)[0].split(/[;,]/));
    if (faltando.length) {
        throw new AppError(`Cabeçalho inválido. Colunas que faltam: ${faltando.join(", ")}. Esperado: ${COLUNAS.join(",")}`, 400);
    }

    const contexto = { especialidades, idsVistos: new Set(), hoje, origemPadrao };
    const aceitos = [];
    const rejeitados = [];
    const porMotivo = {};

    for (const { record, info } of linhas) {
        const numeroLinha = info.lines;
        const { registro, motivos } =
            info.invalid_field_length > 0
                ? { registro: null, motivos: ["COLUNAS_INCORRETAS"] }
                : validarLinha(record, contexto);
        if (registro) {
            aceitos.push({ ...registro, linha: numeroLinha });
        } else {
            rejeitados.push({ linha: numeroLinha, idRegistro: record.id_registro || "", motivos });
            for (const motivo of motivos) porMotivo[motivo] = (porMotivo[motivo] || 0) + 1;
        }
    }

    return { linhasLidas: linhas.length, aceitos, rejeitados, porMotivo };
};

// Catálogo de referência: especialidades cadastradas no banco + catálogo oficial da clínica.
const especialidadesDeReferencia = async () => {
    const doBanco = await Especialidade.find().distinct("nome");
    return mapaDeEspecialidades([...new Set([...ESPECIALIDADES.map((item) => item.nome), ...doBanco])]);
};

/**
 * Importa um CSV para o banco: valida, rejeita com motivo, grava os aceitos e registra o lote.
 * Reimportar o mesmo arquivo (mesmo hash) é recusado para não duplicar dados.
 */
const importarCsv = async ({ conteudo, arquivo = "upload.csv", origem, usuario = null, requestId = "" }) => {
    const inicio = Date.now();
    const hashSha256 = crypto.createHash("sha256").update(String(conteudo ?? "")).digest("hex");

    const repetido = await LoteImportacao.findOne({ hashSha256, status: "Concluído" });
    if (repetido) {
        throw new AppError(`Este arquivo já foi importado em ${repetido.createdAt.toISOString()} (lote ${repetido._id})`, 409);
    }

    const origemDoLote = origem || arquivo;
    const lote = await LoteImportacao.create({ arquivo, origem: origemDoLote, hashSha256, usuario, requestId });

    try {
        const analise = analisarCsv(conteudo, { especialidades: await especialidadesDeReferencia(), origemPadrao: origemDoLote });

        // Identificadores que já estão no banco (importados por outro arquivo) também são rejeitados.
        const codigos = analise.aceitos.map((registro) => registro.codigo);
        const existentes = new Set(await RegistroAtendimento.find({ codigo: { $in: codigos } }).distinct("codigo"));
        const novos = [];
        for (const registro of analise.aceitos) {
            if (existentes.has(registro.codigo)) {
                analise.rejeitados.push({ linha: registro.linha, idRegistro: registro.codigo, motivos: ["DUPLICADO_NO_BANCO"] });
                analise.porMotivo.DUPLICADO_NO_BANCO = (analise.porMotivo.DUPLICADO_NO_BANCO || 0) + 1;
            } else {
                const { linha: _linha, ...dados } = registro;
                novos.push({ ...dados, lote: lote._id });
            }
        }

        if (novos.length) await RegistroAtendimento.insertMany(novos, { ordered: false });

        analise.rejeitados.sort((a, b) => a.linha - b.linha);
        Object.assign(lote, {
            status: "Concluído",
            linhasLidas: analise.linhasLidas,
            aceitas: novos.length,
            rejeitadas: analise.rejeitados.length,
            porMotivo: analise.porMotivo,
            rejeicoes: analise.rejeitados.slice(0, LIMITE_REJEICOES_GUARDADAS),
            duracaoMs: Date.now() - inicio
        });
        await lote.save();

        logger.info("importacao_concluida", {
            requestId,
            lote: String(lote._id),
            arquivo,
            origem: origemDoLote,
            linhasLidas: lote.linhasLidas,
            aceitas: lote.aceitas,
            rejeitadas: lote.rejeitadas,
            porMotivo: analise.porMotivo,
            duracaoMs: lote.duracaoMs
        });
        return lote;
    } catch (erro) {
        lote.status = "Falhou";
        lote.erro = erro.message;
        lote.duracaoMs = Date.now() - inicio;
        // Libera o mesmo arquivo para nova tentativa depois de corrigido.
        lote.hashSha256 = `${hashSha256}-falhou-${lote._id}`;
        await lote.save();
        // Arquivo inválido é erro do usuário (aviso); falha inesperada é erro do sistema.
        logger[erro instanceof AppError ? "aviso" : "erro"]("importacao_falhou", { requestId, lote: String(lote._id), arquivo, erro: erro.message });
        throw erro;
    }
};

const idadeEm = (nascimento, data) => {
    if (!nascimento) return null;
    const [ano, mes, dia] = nascimento.split("-").map(Number);
    const [anoRef, mesRef, diaRef] = data.split("-").map(Number);
    return anoRef - ano - (mesRef < mes || (mesRef === mes && diaRef < dia) ? 1 : 0);
};

// Converte as consultas do sistema para o mesmo formato do histórico importado.
const registrosDoSistema = async (filtro = {}) => {
    const consultas = await Consulta.find(filtro).populate("paciente", "convenio dataNascimento").lean();
    return consultas.map((consulta) => {
        const criadaEm = consulta.createdAt ? new Date(consulta.createdAt).toISOString().slice(0, 10) : consulta.data;
        // Consultas de demonstração podem ter sido criadas depois da data; nesse caso a antecedência é 0.
        const dataAgendamento = criadaEm > consulta.data ? consulta.data : criadaEm;
        const idade = idadeEm(consulta.paciente?.dataNascimento, consulta.data);
        const convenio = consulta.paciente?.convenio || "Não informado";
        return {
            codigo: `SIS-${consulta.codigo}`,
            origem: "sistema",
            dataAgendamento,
            dataConsulta: consulta.data,
            hora: consulta.hora,
            especialidade: consulta.especialidade,
            convenio,
            particular: normalizarTexto(convenio) === "particular",
            canal: consulta.canal === "Paciente" ? "Portal" : "Recepção",
            idadePaciente: idade,
            faixaEtaria: faixaEtaria(idade),
            confirmouPresenca: consulta.respostaConfirmacao === "Confirmou" ? true : consulta.respostaConfirmacao === "Cancelou" ? null : false,
            status: consulta.status,
            valor: consulta.pagamento?.valor || 0,
            antecedenciaDias: Math.round((Date.parse(`${consulta.data}T00:00:00Z`) - Date.parse(`${dataAgendamento}T00:00:00Z`)) / 86400000),
            diaSemana: new Date(`${consulta.data}T12:00:00Z`).getUTCDay(),
            mes: consulta.data.slice(0, 7),
            turno: Number(consulta.hora.slice(0, 2)) < 12 ? "Manhã" : "Tarde"
        };
    });
};

// Junta as fontes pedidas: "historico" (importado), "sistema" (consultas da plataforma) ou "todas".
const carregarRegistros = async ({ fonte = "todas", de, ate, especialidade } = {}) => {
    const filtroData = {};
    if (de) filtroData.$gte = de;
    if (ate) filtroData.$lte = ate;

    const lista = [];
    if (fonte === "historico" || fonte === "todas") {
        const filtro = {};
        if (de || ate) filtro.dataConsulta = filtroData;
        if (especialidade) filtro.especialidade = { $eq: String(especialidade) };
        lista.push(...(await RegistroAtendimento.find(filtro).lean()));
    }
    if (fonte === "sistema" || fonte === "todas") {
        const filtro = {};
        if (de || ate) filtro.data = filtroData;
        if (especialidade) filtro.especialidade = { $eq: String(especialidade) };
        lista.push(...(await registrosDoSistema(filtro)));
    }
    return lista;
};

module.exports = { analisarCsv, importarCsv, especialidadesDeReferencia, carregarRegistros, detectarSeparador };

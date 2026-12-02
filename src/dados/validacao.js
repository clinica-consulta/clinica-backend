// Validação e tratamento de cada linha do histórico de atendimentos (CSV).
// Funções puras: não acessam o banco, então são testadas isoladamente e reaproveitadas
// pela API (importação), pelo script de linha de comando e pelo pipeline (npm run dados:validar).

const COLUNAS = [
    "id_registro",
    "origem",
    "data_agendamento",
    "data_consulta",
    "hora",
    "especialidade",
    "convenio",
    "canal",
    "idade_paciente",
    "confirmou_presenca",
    "status",
    "valor"
];

const OBRIGATORIAS = ["id_registro", "data_agendamento", "data_consulta", "hora", "especialidade", "status"];

// Motivos de rejeição. O código vai para o relatório de qualidade; o texto explica ao usuário.
const MOTIVOS = {
    COLUNAS_INCORRETAS: "Quantidade de colunas diferente do cabeçalho",
    CAMPO_OBRIGATORIO: "Campo obrigatório vazio",
    ID_INVALIDO: "Identificador com caracteres inválidos",
    DATA_INVALIDA: "Data inexistente ou fora do formato AAAA-MM-DD / DD/MM/AAAA",
    HORA_INVALIDA: "Horário inválido (use HH:MM entre 06:00 e 22:00)",
    AGENDAMENTO_APOS_CONSULTA: "Data de agendamento posterior à data da consulta",
    STATUS_INVALIDO: "Status desconhecido (use Realizada, Não compareceu ou Cancelada)",
    STATUS_INCOMPATIVEL_COM_DATA: "Consulta futura marcada como realizada ou falta",
    ESPECIALIDADE_DESCONHECIDA: "Especialidade fora do catálogo da clínica",
    CANAL_INVALIDO: "Canal desconhecido (use Portal, Recepção ou Telefone)",
    IDADE_INVALIDA: "Idade fora do intervalo de 0 a 120 anos",
    CONFIRMACAO_INVALIDA: "Confirmação de presença inválida (use sim ou não)",
    VALOR_INVALIDO: "Valor negativo ou não numérico",
    DUPLICADO_NO_ARQUIVO: "Identificador repetido dentro do arquivo",
    DUPLICADO_NO_BANCO: "Identificador já importado anteriormente"
};

// Sem acento, minúsculo e sem espaços extras: compara "cardiologia " com "Cardiologia".
const normalizarTexto = (valor) =>
    String(valor ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();

const STATUS = {
    realizada: "Realizada",
    realizado: "Realizada",
    atendida: "Realizada",
    "nao compareceu": "Não compareceu",
    falta: "Não compareceu",
    faltou: "Não compareceu",
    "no-show": "Não compareceu",
    cancelada: "Cancelada",
    cancelado: "Cancelada"
};

const CANAIS = {
    portal: "Portal",
    paciente: "Portal",
    site: "Portal",
    recepcao: "Recepção",
    balcao: "Recepção",
    telefone: "Telefone",
    whatsapp: "Telefone"
};

const SIM = ["sim", "s", "true", "1", "confirmou"];
const NAO = ["nao", "n", "false", "0", "sem resposta"];

// Aceita AAAA-MM-DD e DD/MM/AAAA e confere se a data existe no calendário (recusa 2026-02-30).
const normalizarData = (valor) => {
    const texto = String(valor ?? "").trim();
    let ano;
    let mes;
    let dia;
    let partes = texto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (partes) [, ano, mes, dia] = partes;
    else {
        partes = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (!partes) return null;
        [, dia, mes, ano] = partes;
    }
    const data = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));
    if (data.getUTCFullYear() !== Number(ano) || data.getUTCMonth() !== Number(mes) - 1 || data.getUTCDate() !== Number(dia)) {
        return null;
    }
    return `${ano}-${mes}-${dia}`;
};

const normalizarHora = (valor) => {
    const partes = String(valor ?? "").trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!partes) return null;
    const hora = Number(partes[1]);
    const minuto = Number(partes[2]);
    if (hora < 6 || hora > 22 || minuto > 59 || (hora === 22 && minuto > 0)) return null;
    return `${String(hora).padStart(2, "0")}:${partes[2]}`;
};

// "R$ 1.250,50" -> 1250.5; "250.00" -> 250; vazio -> 0.
const normalizarValor = (valor) => {
    let texto = String(valor ?? "").replace(/R\$/i, "").replace(/\s/g, "");
    if (!texto) return 0;
    if (texto.includes(",")) texto = texto.replace(/\./g, "").replace(",", ".");
    if (!/^-?\d+(\.\d+)?$/.test(texto)) return Number.NaN;
    return Number(texto);
};

const diasEntre = (inicio, fim) => Math.round((Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`)) / 86400000);

const faixaEtaria = (idade) => {
    if (idade === null) return null;
    if (idade < 18) return "0-17";
    if (idade < 40) return "18-39";
    if (idade < 60) return "40-59";
    return "60+";
};

const validarCabecalho = (colunas) => {
    const recebidas = colunas.map((coluna) => normalizarTexto(coluna));
    return COLUNAS.filter((coluna) => !recebidas.includes(coluna));
};

/**
 * Valida e trata uma linha do CSV.
 * @param {object} bruto linha lida do arquivo (coluna -> texto)
 * @param {object} contexto { especialidades: Map(nomeNormalizado -> nomeOficial), idsVistos: Set, hoje: "AAAA-MM-DD", origemPadrao }
 * @returns {{ registro: object|null, motivos: string[] }}
 */
const validarLinha = (bruto, contexto) => {
    const motivos = [];
    const campo = (nome) => String(bruto[nome] ?? "").trim();

    const faltando = OBRIGATORIAS.filter((nome) => !campo(nome));
    if (faltando.length) motivos.push("CAMPO_OBRIGATORIO");

    const codigo = campo("id_registro");
    if (codigo && !/^[\w.-]{1,40}$/.test(codigo)) motivos.push("ID_INVALIDO");
    if (codigo && contexto.idsVistos?.has(codigo)) motivos.push("DUPLICADO_NO_ARQUIVO");
    if (codigo) contexto.idsVistos?.add(codigo);

    const dataAgendamento = campo("data_agendamento") ? normalizarData(campo("data_agendamento")) : null;
    const dataConsulta = campo("data_consulta") ? normalizarData(campo("data_consulta")) : null;
    if ((campo("data_agendamento") && !dataAgendamento) || (campo("data_consulta") && !dataConsulta)) motivos.push("DATA_INVALIDA");
    if (dataAgendamento && dataConsulta && dataAgendamento > dataConsulta) motivos.push("AGENDAMENTO_APOS_CONSULTA");

    const hora = campo("hora") ? normalizarHora(campo("hora")) : null;
    if (campo("hora") && !hora) motivos.push("HORA_INVALIDA");

    const status = campo("status") ? STATUS[normalizarTexto(campo("status"))] : null;
    if (campo("status") && !status) motivos.push("STATUS_INVALIDO");
    const hoje = contexto.hoje || new Date().toISOString().slice(0, 10);
    if (status && status !== "Cancelada" && dataConsulta && dataConsulta > hoje) motivos.push("STATUS_INCOMPATIVEL_COM_DATA");

    const especialidade = campo("especialidade") ? contexto.especialidades.get(normalizarTexto(campo("especialidade"))) : null;
    if (campo("especialidade") && !especialidade) motivos.push("ESPECIALIDADE_DESCONHECIDA");

    const canal = campo("canal") ? CANAIS[normalizarTexto(campo("canal"))] : "Não informado";
    if (!canal) motivos.push("CANAL_INVALIDO");

    let idade = null;
    if (campo("idade_paciente")) {
        idade = Number(campo("idade_paciente"));
        if (!Number.isInteger(idade) || idade < 0 || idade > 120) motivos.push("IDADE_INVALIDA");
    }

    let confirmou = null;
    const textoConfirmacao = normalizarTexto(campo("confirmou_presenca"));
    if (SIM.includes(textoConfirmacao)) confirmou = true;
    else if (NAO.includes(textoConfirmacao)) confirmou = false;
    else if (textoConfirmacao) motivos.push("CONFIRMACAO_INVALIDA");

    const valor = normalizarValor(campo("valor"));
    if (Number.isNaN(valor) || valor < 0) motivos.push("VALOR_INVALIDO");

    if (motivos.length) return { registro: null, motivos: [...new Set(motivos)] };

    const convenio = campo("convenio") || "Não informado";
    return {
        motivos: [],
        registro: {
            codigo,
            origem: campo("origem") || contexto.origemPadrao || "não informada",
            dataAgendamento,
            dataConsulta,
            hora,
            especialidade,
            convenio,
            particular: normalizarTexto(convenio) === "particular",
            canal,
            idadePaciente: idade,
            faixaEtaria: faixaEtaria(idade),
            confirmouPresenca: confirmou,
            status,
            valor: Math.round(valor * 100) / 100,
            // Campos derivados usados pelos indicadores.
            antecedenciaDias: diasEntre(dataAgendamento, dataConsulta),
            diaSemana: new Date(`${dataConsulta}T12:00:00Z`).getUTCDay(),
            mes: dataConsulta.slice(0, 7),
            turno: Number(hora.slice(0, 2)) < 12 ? "Manhã" : "Tarde"
        }
    };
};

const mapaDeEspecialidades = (nomes) => new Map(nomes.map((nome) => [normalizarTexto(nome), nome]));

module.exports = {
    COLUNAS,
    MOTIVOS,
    normalizarTexto,
    normalizarData,
    normalizarHora,
    normalizarValor,
    validarCabecalho,
    validarLinha,
    mapaDeEspecialidades,
    faixaEtaria
};

// Cálculo dos indicadores de atendimento. Recebe registros já tratados (do histórico importado
// e/ou das consultas do sistema, no mesmo formato) e devolve cada indicador com fórmula,
// numerador, denominador e interpretação. Funções puras, testadas em tests/dados.test.js.

const META_ABSENTEISMO = 15; // % — referência usada pela clínica para a taxa de faltas
const LIMITE_ALERTA_ABSENTEISMO = 20; // % — acima disso a especialidade entra na lista de alertas
const MINIMO_AMOSTRA = 20; // consultas encerradas mínimas para um alerta ser considerado

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const FAIXAS_ANTECEDENCIA = [
    { faixa: "0-2 dias", min: 0, max: 2 },
    { faixa: "3-7 dias", min: 3, max: 7 },
    { faixa: "8-14 dias", min: 8, max: 14 },
    { faixa: "15+ dias", min: 15, max: Infinity }
];

const arredondar = (valor, casas = 1) => {
    const fator = 10 ** casas;
    return Math.round(valor * fator) / fator;
};
const percentual = (parte, total) => (total ? arredondar((parte / total) * 100) : null);

// Contagens básicas de um grupo de registros.
const contar = (registros) => {
    const realizadas = registros.filter((r) => r.status === "Realizada").length;
    const faltas = registros.filter((r) => r.status === "Não compareceu").length;
    const canceladas = registros.filter((r) => r.status === "Cancelada").length;
    return {
        total: registros.length,
        realizadas,
        faltas,
        canceladas,
        absenteismo: percentual(faltas, realizadas + faltas),
        cancelamento: percentual(canceladas, registros.length)
    };
};

const agrupar = (registros, chave) => {
    const grupos = new Map();
    for (const registro of registros) {
        const valor = typeof chave === "function" ? chave(registro) : registro[chave];
        if (valor === null || valor === undefined) continue;
        if (!grupos.has(valor)) grupos.set(valor, []);
        grupos.get(valor).push(registro);
    }
    return grupos;
};

const filtrarRegistros = (registros, { de, ate, especialidade } = {}) =>
    registros.filter(
        (r) => (!de || r.dataConsulta >= de) && (!ate || r.dataConsulta <= ate) && (!especialidade || r.especialidade === especialidade)
    );

const calcularIndicadores = (registros, opcoes = {}) => {
    const limiteAlerta = opcoes.limiteAlerta ?? LIMITE_ALERTA_ABSENTEISMO;
    const base = contar(registros);
    const encerradas = registros.filter((r) => r.status === "Realizada" || r.status === "Não compareceu");

    // Antecedência: dias entre o agendamento e a consulta.
    const comAntecedencia = registros.filter((r) => Number.isFinite(r.antecedenciaDias));
    const antecedenciaMedia = comAntecedencia.length
        ? arredondar(comAntecedencia.reduce((soma, r) => soma + r.antecedenciaDias, 0) / comAntecedencia.length)
        : null;

    // Efeito da confirmação: faltas entre quem confirmou x quem não confirmou.
    const confirmaram = contar(encerradas.filter((r) => r.confirmouPresenca === true));
    const naoConfirmaram = contar(encerradas.filter((r) => r.confirmouPresenca === false));
    const efeitoConfirmacao =
        confirmaram.absenteismo !== null && naoConfirmaram.absenteismo !== null
            ? arredondar(naoConfirmaram.absenteismo - confirmaram.absenteismo)
            : null;

    // Valores das consultas particulares (convênio "Particular").
    const particulares = registros.filter((r) => r.particular);
    const receitaRealizada = arredondar(particulares.filter((r) => r.status === "Realizada").reduce((s, r) => s + (r.valor || 0), 0), 2);
    const receitaPerdida = arredondar(particulares.filter((r) => r.status === "Não compareceu").reduce((s, r) => s + (r.valor || 0), 0), 2);

    const datas = registros.map((r) => r.dataConsulta).sort();

    const indicadores = [
        {
            chave: "taxa_absenteismo",
            nome: "Taxa de absenteísmo (faltas)",
            valor: base.absenteismo,
            unidade: "%",
            formula: "faltas ÷ (realizadas + faltas) × 100",
            numerador: base.faltas,
            denominador: base.realizadas + base.faltas,
            meta: `≤ ${META_ABSENTEISMO}%`,
            interpretacao:
                base.absenteismo === null
                    ? "Sem consultas encerradas no período."
                    : base.absenteismo > META_ABSENTEISMO
                      ? `De cada 100 consultas encerradas, ${Math.round(base.absenteismo)} pacientes faltaram: acima da meta de ${META_ABSENTEISMO}%. Vale reforçar lembretes e confirmação.`
                      : `De cada 100 consultas encerradas, ${Math.round(base.absenteismo)} pacientes faltaram: dentro da meta de ${META_ABSENTEISMO}%.`
        },
        {
            chave: "taxa_cancelamento",
            nome: "Taxa de cancelamento",
            valor: base.cancelamento,
            unidade: "%",
            formula: "canceladas ÷ total de consultas × 100",
            numerador: base.canceladas,
            denominador: base.total,
            interpretacao:
                base.cancelamento === null
                    ? "Sem consultas no período."
                    : `${base.cancelamento}% das consultas foram canceladas. Cancelamentos liberam horário para a lista de espera; faltas não.`
        },
        {
            chave: "antecedencia_media",
            nome: "Antecedência média do agendamento",
            valor: antecedenciaMedia,
            unidade: "dias",
            formula: "média(data da consulta − data do agendamento)",
            numerador: comAntecedencia.reduce((soma, r) => soma + r.antecedenciaDias, 0),
            denominador: comAntecedencia.length,
            interpretacao:
                antecedenciaMedia === null
                    ? "Sem dados de agendamento."
                    : `Em média, o paciente marca ${antecedenciaMedia} dias antes. Agendamentos muito antecipados tendem a ter mais faltas (ver tabela por antecedência).`
        },
        {
            chave: "efeito_confirmacao",
            nome: "Redução de faltas com a confirmação de presença",
            valor: efeitoConfirmacao,
            unidade: "p.p.",
            formula: "absenteísmo de quem não confirmou − absenteísmo de quem confirmou",
            numerador: naoConfirmaram.absenteismo,
            denominador: confirmaram.absenteismo,
            interpretacao:
                efeitoConfirmacao === null
                    ? "Sem dados de confirmação suficientes."
                    : `Quem confirmou faltou ${confirmaram.absenteismo}% das vezes; quem não confirmou, ${naoConfirmaram.absenteismo}%. Diferença de ${efeitoConfirmacao} pontos percentuais a favor da confirmação.`
        },
        {
            chave: "receita_perdida_faltas",
            nome: "Receita particular perdida com faltas",
            valor: receitaPerdida,
            unidade: "R$",
            formula: "soma do valor das consultas particulares com status Não compareceu",
            numerador: receitaPerdida,
            denominador: arredondar(receitaRealizada + receitaPerdida, 2),
            interpretacao: `Foram R$ ${receitaPerdida.toFixed(2)} que deixaram de entrar por faltas, contra R$ ${receitaRealizada.toFixed(2)} recebidos em consultas particulares realizadas.`
        }
    ];

    const porEspecialidade = [...agrupar(registros, "especialidade").entries()]
        .map(([especialidade, grupo]) => ({ especialidade, ...contar(grupo) }))
        .sort((a, b) => (b.absenteismo ?? -1) - (a.absenteismo ?? -1));

    const porMes = [...agrupar(registros, "mes").entries()]
        .map(([mes, grupo]) => ({ mes, ...contar(grupo) }))
        .sort((a, b) => a.mes.localeCompare(b.mes));

    const porDiaSemana = [...agrupar(registros, "diaSemana").entries()]
        .map(([dia, grupo]) => ({ dia: Number(dia), nome: DIAS[dia], ...contar(grupo) }))
        .sort((a, b) => a.dia - b.dia);

    const porAntecedencia = FAIXAS_ANTECEDENCIA.map(({ faixa, min, max }) => ({
        faixa,
        ...contar(comAntecedencia.filter((r) => r.antecedenciaDias >= min && r.antecedenciaDias <= max))
    }));

    const alertas = porEspecialidade
        .filter((item) => item.absenteismo !== null && item.realizadas + item.faltas >= MINIMO_AMOSTRA && item.absenteismo > limiteAlerta)
        .map((item) => ({
            tipo: "absenteismo_alto",
            especialidade: item.especialidade,
            valor: item.absenteismo,
            limite: limiteAlerta,
            mensagem: `${item.especialidade}: ${item.absenteismo}% de faltas (limite ${limiteAlerta}%) em ${item.realizadas + item.faltas} consultas encerradas.`
        }));

    return {
        periodo: { de: datas[0] ?? null, ate: datas[datas.length - 1] ?? null },
        totais: base,
        indicadores,
        porEspecialidade,
        porMes,
        porDiaSemana,
        porAntecedencia,
        alertas
    };
};

module.exports = { calcularIndicadores, filtrarRegistros, contar, META_ABSENTEISMO, LIMITE_ALERTA_ABSENTEISMO };

// Testes unitários do fluxo de dados: validação, tratamento e cálculo dos indicadores.
// Não usam banco: rodam em milissegundos e cobrem as regras que alimentam os indicadores.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
    normalizarData,
    normalizarHora,
    normalizarValor,
    validarLinha,
    mapaDeEspecialidades
} = require("../src/dados/validacao");
const { analisarCsv } = require("../src/dados/ingestaoService");
const { calcularIndicadores } = require("../src/dados/indicadores");
const { percentil } = require("../src/observabilidade/metricas");
const { validarLeitura } = require("../src/controllers/telemetriaController");
const { ESPECIALIDADES } = require("../src/seed/catalogo");

const especialidades = mapaDeEspecialidades(ESPECIALIDADES.map((item) => item.nome));
const contexto = () => ({ especialidades, idsVistos: new Set(), hoje: "2026-12-01" });

const linha = (extra = {}) => ({
    id_registro: "T-1",
    origem: "teste",
    data_agendamento: "2026-10-01",
    data_consulta: "2026-10-10",
    hora: "09:30",
    especialidade: "Cardiologia",
    convenio: "Particular",
    canal: "Portal",
    idade_paciente: "45",
    confirmou_presenca: "sim",
    status: "Realizada",
    valor: "320",
    ...extra
});

describe("tratamento de campos", () => {
    it("aceita data ISO e brasileira e recusa data inexistente", () => {
        assert.equal(normalizarData("2026-10-05"), "2026-10-05");
        assert.equal(normalizarData("05/10/2026"), "2026-10-05");
        assert.equal(normalizarData("2026-02-30"), null);
        assert.equal(normalizarData("31/04/2026"), null);
        assert.equal(normalizarData("ontem"), null);
    });

    it("normaliza horário e recusa madrugada", () => {
        assert.equal(normalizarHora("8:30"), "08:30");
        assert.equal(normalizarHora("03:15"), null);
        assert.equal(normalizarHora("22:30"), null);
    });

    it("converte valores em reais", () => {
        assert.equal(normalizarValor("R$ 1.250,50"), 1250.5);
        assert.equal(normalizarValor("250.00"), 250);
        assert.equal(normalizarValor(""), 0);
        assert.ok(Number.isNaN(normalizarValor("abc")));
    });
});

describe("validação de linha", () => {
    it("aceita linha válida e calcula os campos derivados", () => {
        const { registro, motivos } = validarLinha(linha(), contexto());
        assert.deepEqual(motivos, []);
        assert.equal(registro.antecedenciaDias, 9);
        assert.equal(registro.mes, "2026-10");
        assert.equal(registro.diaSemana, 6);
        assert.equal(registro.turno, "Manhã");
        assert.equal(registro.faixaEtaria, "40-59");
        assert.equal(registro.particular, true);
        assert.equal(registro.confirmouPresenca, true);
    });

    it("limpa sujeira corrigível: maiúsculas, acentos, sinônimos de status e canal", () => {
        const { registro } = validarLinha(
            linha({ especialidade: "  CLINICA GERAL ", status: "falta", canal: "site", data_consulta: "10/10/2026" }),
            contexto()
        );
        assert.equal(registro.especialidade, "Clínica geral");
        assert.equal(registro.status, "Não compareceu");
        assert.equal(registro.canal, "Portal");
        assert.equal(registro.dataConsulta, "2026-10-10");
    });

    it("dado ausente opcional vira nulo, sem rejeitar", () => {
        const { registro } = validarLinha(linha({ idade_paciente: "", confirmou_presenca: "" }), contexto());
        assert.equal(registro.idadePaciente, null);
        assert.equal(registro.faixaEtaria, null);
        assert.equal(registro.confirmouPresenca, null);
    });

    const casos = [
        ["CAMPO_OBRIGATORIO", { status: "" }],
        ["DATA_INVALIDA", { data_consulta: "2026-02-30" }],
        ["HORA_INVALIDA", { hora: "03:15" }],
        ["AGENDAMENTO_APOS_CONSULTA", { data_agendamento: "2026-10-20" }],
        ["STATUS_INVALIDO", { status: "Remarcada?" }],
        ["STATUS_INCOMPATIVEL_COM_DATA", { data_consulta: "2027-01-15" }],
        ["ESPECIALIDADE_DESCONHECIDA", { especialidade: "Odontologia" }],
        ["CANAL_INVALIDO", { canal: "pombo-correio" }],
        ["IDADE_INVALIDA", { idade_paciente: "150" }],
        ["CONFIRMACAO_INVALIDA", { confirmou_presenca: "talvez" }],
        ["VALOR_INVALIDO", { valor: "-10" }]
    ];
    for (const [motivo, extra] of casos) {
        it(`rejeita com o motivo ${motivo}`, () => {
            const { registro, motivos } = validarLinha(linha(extra), contexto());
            assert.equal(registro, null);
            assert.ok(motivos.includes(motivo), `esperava ${motivo}, veio ${motivos}`);
        });
    }

    it("rejeita identificador repetido no mesmo arquivo", () => {
        const ctx = contexto();
        assert.equal(validarLinha(linha(), ctx).motivos.length, 0);
        assert.deepEqual(validarLinha(linha(), ctx).motivos, ["DUPLICADO_NO_ARQUIVO"]);
    });

    it("cancelamento futuro é aceito (a consulta ainda não aconteceu)", () => {
        const { registro } = validarLinha(linha({ data_consulta: "2027-01-15", status: "Cancelada" }), contexto());
        assert.equal(registro.status, "Cancelada");
    });
});

describe("leitura do CSV", () => {
    const cabecalho = "id_registro;origem;data_agendamento;data_consulta;hora;especialidade;convenio;canal;idade_paciente;confirmou_presenca;status;valor";

    it("detecta o separador ; do Excel e conta linhas com colunas a mais", () => {
        const csv = [cabecalho, "A1;x;01/10/2026;10/10/2026;09:00;Cardiologia;Unimed;Portal;40;sim;Realizada;0", "A2;x;01/10/2026;10/10/2026;09:00;Cardiologia;Unimed;Portal;40;sim;Realizada;0;extra"].join("\n");
        const analise = analisarCsv(csv, { especialidades, hoje: "2026-12-01" });
        assert.equal(analise.linhasLidas, 2);
        assert.equal(analise.aceitos.length, 1);
        assert.deepEqual(analise.rejeitados[0], { linha: 3, idRegistro: "A2", motivos: ["COLUNAS_INCORRETAS"] });
    });

    it("recusa arquivo sem as colunas obrigatórias", () => {
        assert.throws(() => analisarCsv("nome,cpf\nAna,123", { especialidades }), /Cabeçalho inválido/);
        assert.throws(() => analisarCsv("   ", { especialidades }), /Arquivo vazio/);
    });

    it("os arquivos de exemplo passam no limite de qualidade (até 10% rejeitado)", () => {
        const pasta = path.join(__dirname, "..", "data", "sample");
        for (const arquivo of fs.readdirSync(pasta).filter((nome) => nome.endsWith(".csv"))) {
            const analise = analisarCsv(fs.readFileSync(path.join(pasta, arquivo), "utf8"), { especialidades, hoje: "2026-12-01" });
            const taxa = analise.rejeitados.length / analise.linhasLidas;
            assert.ok(analise.linhasLidas > 1000, `${arquivo} tem poucas linhas`);
            assert.ok(taxa > 0 && taxa <= 0.1, `${arquivo}: ${(taxa * 100).toFixed(1)}% rejeitado`);
        }
    });
});

describe("indicadores", () => {
    const registro = (status, extra = {}) => ({
        dataConsulta: "2026-10-10",
        especialidade: "Cardiologia",
        status,
        confirmouPresenca: true,
        antecedenciaDias: 4,
        particular: false,
        valor: 0,
        mes: "2026-10",
        diaSemana: 6,
        ...extra
    });

    it("calcula absenteísmo, cancelamento e antecedência com as fórmulas documentadas", () => {
        const registros = [
            registro("Realizada"),
            registro("Realizada"),
            registro("Realizada", { antecedenciaDias: 20 }),
            registro("Não compareceu", { confirmouPresenca: false }),
            registro("Cancelada")
        ];
        const { indicadores, totais } = calcularIndicadores(registros);
        const por = Object.fromEntries(indicadores.map((item) => [item.chave, item]));
        assert.equal(totais.total, 5);
        assert.equal(por.taxa_absenteismo.valor, 25); // 1 falta ÷ (3 + 1)
        assert.equal(por.taxa_absenteismo.denominador, 4);
        assert.equal(por.taxa_cancelamento.valor, 20); // 1 ÷ 5
        assert.equal(por.antecedencia_media.valor, 7.2); // (4+4+20+4+4) ÷ 5
        assert.equal(por.efeito_confirmacao.valor, 100); // não confirmou: 100%; confirmou: 0%
        for (const item of indicadores) assert.ok(item.formula && item.interpretacao);
    });

    it("soma a receita perdida só das faltas particulares", () => {
        const { indicadores } = calcularIndicadores([
            registro("Não compareceu", { particular: true, valor: 300 }),
            registro("Não compareceu", { particular: false, valor: 0 }),
            registro("Realizada", { particular: true, valor: 200 })
        ]);
        const receita = indicadores.find((item) => item.chave === "receita_perdida_faltas");
        assert.equal(receita.valor, 300);
        assert.equal(receita.denominador, 500);
    });

    it("alerta especialidade com faltas acima do limite só com amostra suficiente", () => {
        const muitos = [
            ...Array.from({ length: 15 }, () => registro("Realizada", { especialidade: "Psiquiatria" })),
            ...Array.from({ length: 10 }, () => registro("Não compareceu", { especialidade: "Psiquiatria" })),
            registro("Não compareceu", { especialidade: "Urologia" })
        ];
        const { alertas } = calcularIndicadores(muitos);
        assert.equal(alertas.length, 1);
        assert.equal(alertas[0].especialidade, "Psiquiatria");
        assert.equal(alertas[0].valor, 40);
    });

    it("período vazio não quebra e explica a ausência de dados", () => {
        const { indicadores } = calcularIndicadores([]);
        assert.equal(indicadores[0].valor, null);
        assert.match(indicadores[0].interpretacao, /Sem consultas/);
    });
});

describe("observabilidade e telemetria", () => {
    it("percentil das latências", () => {
        assert.equal(percentil([10, 20, 30, 40, 100], 50), 30);
        assert.equal(percentil([10, 20, 30, 40, 100], 95), 100);
        assert.equal(percentil([], 95), 0);
    });

    it("marca leitura fora da faixa segura da geladeira de vacinas", () => {
        assert.equal(validarLeitura({ dispositivo: "geladeira-01", tipo: "temperatura_geladeira", valor: 5 }, 0).foraDoLimite, false);
        assert.equal(validarLeitura({ dispositivo: "geladeira-01", tipo: "temperatura_geladeira", valor: 9.2 }, 0).foraDoLimite, true);
    });

    it("recusa tipo desconhecido e valor impossível para o sensor", () => {
        assert.throws(() => validarLeitura({ dispositivo: "x-123", tipo: "pressao", valor: 1 }, 0), /tipo desconhecido/);
        assert.throws(() => validarLeitura({ dispositivo: "geladeira-01", tipo: "umidade", valor: 140 }, 0), /faixa física/);
    });
});

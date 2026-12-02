// Testes de integração do fluxo de dados ponta a ponta:
// arquivo CSV → importação (validação, rejeição com motivo) → MongoDB → indicadores pela API,
// além do health check, das métricas e da telemetria dos sensores.
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const request = require("supertest");

process.env.NODE_ENV = process.env.NODE_ENV || "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "segredo-dos-testes";
process.env.SENHA_PADRAO = "123456";
process.env.DISPOSITIVO_TOKEN = "token-de-teste-dos-sensores";

const app = require("../src/app");
const mongoose = require("mongoose");
const { conectarBanco, desconectarBanco } = require("../src/config/database");
const { popularBanco } = require("../src/seed/popular");
const RegistroAtendimento = require("../src/models/RegistroAtendimento");
const Notificacao = require("../src/models/Notificacao");

const URI = process.env.MONGODB_URI_TESTE || "mongodb://127.0.0.1:27017/gestao-consultas-teste";
const AMOSTRA = path.join(__dirname, "..", "data", "sample", "historico-sistema-legado.csv");
const PLANILHA = path.join(__dirname, "..", "data", "sample", "historico-planilha-recepcao.csv");

const api = () => request(app);
const tokens = {};
const como = (perfil) => ({ Authorization: `Bearer ${tokens[perfil]}` });
let loteId;

before(async () => {
    await conectarBanco(URI);
    await popularBanco();
    for (const perfil of ["recepcao", "paciente", "admin"]) {
        const resposta = await api().post("/api/auth/login").send({ email: `${perfil}@demo.com`, senha: "123456" });
        tokens[perfil] = resposta.body.token;
    }
});

after(async () => {
    await mongoose.connection.dropDatabase();
    await desconectarBanco();
});

describe("health check e versão", () => {
    it("responde com status, versão, commit e banco conectado", async () => {
        const resposta = await api().get("/api/health");
        assert.equal(resposta.status, 200);
        assert.equal(resposta.body.status, "ok");
        assert.equal(resposta.body.versao, require("../package.json").version);
        assert.ok(resposta.body.commit);
        assert.equal(resposta.body.banco.estado, "conectado");
        assert.ok(resposta.headers["x-request-id"]);
    });

    it("reaproveita o X-Request-Id enviado pelo cliente", async () => {
        const resposta = await api().get("/api/health").set("X-Request-Id", "teste-rastreio-123");
        assert.equal(resposta.headers["x-request-id"], "teste-rastreio-123");
    });
});

describe("importação de dados", () => {
    it("só o administrador importa", async () => {
        const csv = fs.readFileSync(AMOSTRA, "utf8");
        assert.equal((await api().post("/api/dados/importacoes").set(como("recepcao")).type("text/csv").send(csv)).status, 403);
        assert.equal((await api().post("/api/dados/importacoes").type("text/csv").send(csv)).status, 401);
    });

    it("importa o CSV, grava os aceitos e registra o lote com os motivos das rejeições", async () => {
        const resposta = await api()
            .post("/api/dados/importacoes?arquivo=historico-sistema-legado.csv")
            .set(como("admin"))
            .type("text/csv")
            .send(fs.readFileSync(AMOSTRA, "utf8"));
        assert.equal(resposta.status, 201);
        assert.equal(resposta.body.status, "Concluído");
        assert.ok(resposta.body.aceitas > 1000);
        assert.ok(resposta.body.rejeitadas > 0);
        assert.equal(resposta.body.aceitas + resposta.body.rejeitadas, resposta.body.linhasLidas);
        assert.equal(await RegistroAtendimento.countDocuments(), resposta.body.aceitas);
        loteId = resposta.body.id;

        const registro = await RegistroAtendimento.findOne({ codigo: "LEG-00001" });
        assert.equal(registro.origem, "sistema-legado");
        assert.equal(String(registro.lote), loteId);
    });

    it("mostra cada rejeição com linha e motivo", async () => {
        const resposta = await api().get(`/api/dados/importacoes/${loteId}`).set(como("recepcao"));
        assert.equal(resposta.status, 200);
        const rejeicao = resposta.body.rejeicoes[0];
        assert.ok(rejeicao.linha > 1);
        assert.ok(rejeicao.motivos.length > 0);
        assert.ok(resposta.body.descricaoMotivos[rejeicao.motivos[0]]);
    });

    it("recusa reimportar o mesmo arquivo", async () => {
        const resposta = await api().post("/api/dados/importacoes").set(como("admin")).type("text/csv").send(fs.readFileSync(AMOSTRA, "utf8"));
        assert.equal(resposta.status, 409);
    });

    it("aceita JSON e a planilha do Excel (separador ;, datas DD/MM/AAAA)", async () => {
        const resposta = await api()
            .post("/api/dados/importacoes")
            .set(como("admin"))
            .send({ arquivo: "historico-planilha-recepcao.csv", origem: "planilha-recepcao", conteudo: fs.readFileSync(PLANILHA, "utf8") });
        assert.equal(resposta.status, 201);
        assert.ok(resposta.body.aceitas > 1000);
        const registro = await RegistroAtendimento.findOne({ codigo: "PLA-00003" });
        assert.equal(registro.dataConsulta, "2026-09-01");
        assert.equal(registro.valor, 260);
    });

    it("rejeita registro já importado por outro arquivo", async () => {
        const csv = [
            "id_registro,origem,data_agendamento,data_consulta,hora,especialidade,convenio,canal,idade_paciente,confirmou_presenca,status,valor",
            "LEG-00001,reenvio,2026-05-31,2026-06-01,08:00,Cardiologia,Particular,Recepção,52,não,Realizada,320",
            "NOVO-1,reenvio,2026-05-31,2026-06-01,08:30,Cardiologia,Particular,Recepção,52,não,Realizada,320"
        ].join("\n");
        const resposta = await api().post("/api/dados/importacoes").set(como("admin")).type("text/csv").send(csv);
        assert.equal(resposta.status, 201);
        assert.equal(resposta.body.aceitas, 1);
        assert.deepEqual(resposta.body.rejeicoes[0].motivos, ["DUPLICADO_NO_BANCO"]);
    });

    it("cabeçalho errado falha o lote com mensagem clara", async () => {
        const resposta = await api().post("/api/dados/importacoes").set(como("admin")).type("text/csv").send("nome,cpf\nAna,1");
        assert.equal(resposta.status, 400);
        assert.match(resposta.body.mensagem, /Colunas que faltam/);
        const lotes = await api().get("/api/dados/importacoes").set(como("admin"));
        assert.equal(lotes.body[0].status, "Falhou");
    });

    it("relatório de qualidade soma os lotes e mostra a completude", async () => {
        const resposta = await api().get("/api/dados/qualidade").set(como("admin"));
        assert.equal(resposta.status, 200);
        assert.ok(resposta.body.taxaRejeicao > 0 && resposta.body.taxaRejeicao < 10);
        assert.ok(resposta.body.porMotivo.length > 3);
        assert.ok(resposta.body.completude.idadePaciente > 90);
    });
});

describe("indicadores pela API", () => {
    it("paciente não acessa os indicadores", async () => {
        assert.equal((await api().get("/api/indicadores").set(como("paciente"))).status, 403);
    });

    it("calcula os indicadores com fórmula e interpretação, filtrando período e especialidade", async () => {
        const resposta = await api()
            .get("/api/indicadores?fonte=historico&de=2026-07-01&ate=2026-07-31&especialidade=Cardiologia")
            .set(como("recepcao"));
        assert.equal(resposta.status, 200);
        assert.equal(resposta.body.filtros.especialidade, "Cardiologia");
        assert.ok(resposta.body.periodo.de >= "2026-07-01" && resposta.body.periodo.ate <= "2026-07-31");
        assert.deepEqual(resposta.body.porEspecialidade.map((item) => item.especialidade), ["Cardiologia"]);
        const chaves = resposta.body.indicadores.map((item) => item.chave);
        assert.deepEqual(chaves, ["taxa_absenteismo", "taxa_cancelamento", "antecedencia_media", "efeito_confirmacao", "receita_perdida_faltas"]);
        for (const indicador of resposta.body.indicadores) assert.ok(indicador.formula);
    });

    it("combina histórico importado e consultas do sistema", async () => {
        const [todas, sistema] = await Promise.all([
            api().get("/api/indicadores").set(como("admin")),
            api().get("/api/indicadores?fonte=sistema").set(como("admin"))
        ]);
        assert.ok(sistema.body.totais.total > 0);
        assert.equal(todas.body.totais.total, sistema.body.totais.total + (await RegistroAtendimento.countDocuments()));
        assert.ok(todas.body.porMes.length >= 6);
        assert.equal(todas.body.porAntecedencia.length, 4);
    });

    it("recusa filtro inválido", async () => {
        assert.equal((await api().get("/api/indicadores?de=01/07/2026").set(como("admin"))).status, 400);
        assert.equal((await api().get("/api/indicadores?fonte=planilha").set(como("admin"))).status, 400);
        assert.equal((await api().get("/api/indicadores?de=2026-08-01&ate=2026-07-01").set(como("admin"))).status, 400);
    });

    it("recusa filtro que não é texto simples (proteção contra injeção NoSQL)", async () => {
        assert.equal((await api().get("/api/indicadores?especialidade=Cardiologia&especialidade=Pediatria").set(como("admin"))).status, 400);
        assert.equal((await api().get("/api/dados/atendimentos.csv?de=2026-01-01&de=2026-02-01").set(como("admin"))).status, 400);
    });

    it("exporta os dados tratados em CSV", async () => {
        const resposta = await api().get("/api/dados/atendimentos.csv?fonte=historico&especialidade=Pediatria").set(como("admin"));
        assert.equal(resposta.status, 200);
        assert.match(resposta.headers["content-type"], /text\/csv/);
        const linhas = resposta.text.trim().split("\n");
        assert.match(linhas[0], /^codigo,origem,dataAgendamento/);
        assert.ok(linhas.slice(1).every((linha) => linha.includes(",Pediatria,")));
    });
});

describe("telemetria dos sensores (extensão opcional)", () => {
    const TOKEN = { "X-Dispositivo-Token": "token-de-teste-dos-sensores" };

    it("recusa dispositivo sem token válido", async () => {
        const leitura = { dispositivo: "geladeira-01", tipo: "temperatura_geladeira", valor: 5 };
        assert.equal((await api().post("/api/telemetria").send(leitura)).status, 401);
        assert.equal((await api().post("/api/telemetria").set("X-Dispositivo-Token", "errado").send(leitura)).status, 401);
    });

    it("recebe lote de leituras e alerta a equipe quando a geladeira sai da faixa", async () => {
        const resposta = await api()
            .post("/api/telemetria")
            .set(TOKEN)
            .send([
                { dispositivo: "geladeira-01", tipo: "temperatura_geladeira", valor: 4.8 },
                { dispositivo: "geladeira-01", tipo: "temperatura_geladeira", valor: 5.1 },
                { dispositivo: "geladeira-01", tipo: "temperatura_geladeira", valor: 9.4 },
                { dispositivo: "sala-espera-01", tipo: "ocupacao_sala_espera", valor: 12 }
            ]);
        assert.equal(resposta.status, 201);
        assert.deepEqual(resposta.body, { recebidas: 4, foraDoLimite: 1 });
        assert.ok(await Notificacao.findOne({ titulo: /geladeira de vacinas/ }));
    });

    it("leitura inválida é recusada inteira, sem gravar parte do lote", async () => {
        const resposta = await api()
            .post("/api/telemetria")
            .set(TOKEN)
            .send([{ dispositivo: "geladeira-01", tipo: "temperatura_geladeira", valor: 5 }, { dispositivo: "geladeira-01", tipo: "pressao", valor: 1 }]);
        assert.equal(resposta.status, 400);
        assert.match(resposta.body.mensagem, /Leitura 2/);
    });

    it("resume cada sensor com a conformidade (% dentro da faixa)", async () => {
        const resposta = await api().get("/api/telemetria/resumo").set(como("recepcao"));
        assert.equal(resposta.status, 200);
        const geladeira = resposta.body.sensores.find((sensor) => sensor.dispositivo === "geladeira-01");
        assert.equal(geladeira.leituras, 3);
        assert.equal(geladeira.conformidade, 66.7);
        assert.equal(geladeira.maximo, 9.4);
    });
});

describe("métricas", () => {
    it("só o administrador vê as métricas, com contagem de requisições e latência", async () => {
        assert.equal((await api().get("/api/metricas").set(como("recepcao"))).status, 403);
        const resposta = await api().get("/api/metricas").set(como("admin"));
        assert.equal(resposta.status, 200);
        assert.ok(resposta.body.requisicoes.total > 10);
        assert.ok(resposta.body.requisicoes.porClasse["4xx"] > 0);
        assert.ok(resposta.body.latenciaMs.p95 >= resposta.body.latenciaMs.p50);
        assert.ok(resposta.body.rotas.some((rota) => rota.rota === "POST /api/dados/importacoes"));
    });
});

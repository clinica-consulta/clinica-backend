#!/usr/bin/env node
// Ferramenta de linha de comando do fluxo de dados.
//
//   node scripts/dados.js validar <arquivo.csv>...   valida sem gravar (usada no pipeline). Sai com erro se o
//                                                   cabeçalho estiver errado ou se a rejeição passar de LIMITE_REJEICAO (%)
//   node scripts/dados.js importar <arquivo.csv>...  valida e grava no MongoDB de MONGODB_URI, registrando o lote
//   --saida <pasta> (com validar) grava atendimentos-tratados.csv, rejeicoes.csv e indicadores.json para a análise em Python
//
// Os scripts npm correspondentes são "dados:validar" e "dados:importar".

require("dotenv").config({ quiet: true });
const fs = require("node:fs");
const path = require("node:path");

const { analisarCsv } = require("../src/dados/ingestaoService");
const { mapaDeEspecialidades, MOTIVOS } = require("../src/dados/validacao");
const { calcularIndicadores } = require("../src/dados/indicadores");
const { ESPECIALIDADES } = require("../src/seed/catalogo");

const LIMITE_REJEICAO = Number(process.env.LIMITE_REJEICAO || 10);
const argumentos = process.argv.slice(2);
const indiceSaida = argumentos.indexOf("--saida");
const pastaSaida = indiceSaida > -1 ? argumentos.splice(indiceSaida, 2)[1] : null;
const [comando, ...arquivos] = argumentos;

const sair = (mensagem) => {
    console.error(mensagem);
    process.exit(1);
};

if (!["validar", "importar"].includes(comando) || !arquivos.length) {
    sair("Uso: node scripts/dados.js <validar|importar> <arquivo.csv>...");
}

const csvDe = (linhas, colunas) => {
    const escapar = (valor) => {
        const texto = valor === null || valor === undefined ? "" : Array.isArray(valor) ? valor.join("|") : String(valor);
        return /[",\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
    };
    return `${[colunas.join(","), ...linhas.map((linha) => colunas.map((c) => escapar(linha[c])).join(","))].join("\n")}\n`;
};

// Dados tratados para a análise exploratória (analise/analise_atendimentos.py) e conferência cruzada dos indicadores.
const salvarSaida = (aceitos, rejeicoes) => {
    fs.mkdirSync(pastaSaida, { recursive: true });
    const colunas = ["codigo", "origem", "dataAgendamento", "dataConsulta", "hora", "especialidade", "convenio", "particular", "canal", "idadePaciente", "faixaEtaria", "confirmouPresenca", "status", "valor", "antecedenciaDias", "diaSemana", "mes", "turno"];
    fs.writeFileSync(path.join(pastaSaida, "atendimentos-tratados.csv"), csvDe(aceitos, colunas));
    fs.writeFileSync(path.join(pastaSaida, "rejeicoes.csv"), csvDe(rejeicoes, ["arquivo", "linha", "idRegistro", "motivos"]));
    fs.writeFileSync(path.join(pastaSaida, "indicadores.json"), JSON.stringify(calcularIndicadores(aceitos), null, 2));
    console.log(`\nSaída gravada em ${pastaSaida}`);
};

const validar = () => {
    const especialidades = mapaDeEspecialidades(ESPECIALIDADES.map((item) => item.nome));
    let falhou = false;
    const todosAceitos = [];
    const todasRejeicoes = [];

    for (const arquivo of arquivos) {
        const conteudo = fs.readFileSync(arquivo, "utf8");
        let analise;
        try {
            analise = analisarCsv(conteudo, { especialidades, origemPadrao: path.basename(arquivo) });
        } catch (erro) {
            console.error(`✗ ${arquivo}: ${erro.message}`);
            falhou = true;
            continue;
        }
        const taxa = analise.linhasLidas ? (analise.rejeitados.length / analise.linhasLidas) * 100 : 0;
        const ok = taxa <= LIMITE_REJEICAO;
        if (!ok) falhou = true;
        todosAceitos.push(...analise.aceitos);
        todasRejeicoes.push(...analise.rejeitados.map((r) => ({ arquivo: path.basename(arquivo), ...r })));

        console.log(`${ok ? "✓" : "✗"} ${arquivo}`);
        console.log(`  linhas lidas: ${analise.linhasLidas} | aceitas: ${analise.aceitos.length} | rejeitadas: ${analise.rejeitados.length} (${taxa.toFixed(1)}%, limite ${LIMITE_REJEICAO}%)`);
        for (const [motivo, quantidade] of Object.entries(analise.porMotivo).sort((a, b) => b[1] - a[1])) {
            console.log(`    - ${motivo} (${MOTIVOS[motivo]}): ${quantidade}`);
        }
        for (const rejeicao of analise.rejeitados.slice(0, 5)) {
            console.log(`    linha ${rejeicao.linha} [${rejeicao.idRegistro || "sem id"}]: ${rejeicao.motivos.join(", ")}`);
        }
    }

    if (todosAceitos.length) {
        const { indicadores } = calcularIndicadores(todosAceitos);
        console.log("\nIndicadores calculados com os registros aceitos:");
        for (const indicador of indicadores) console.log(`  ${indicador.nome}: ${indicador.valor} ${indicador.unidade}`);
    }
    if (pastaSaida) salvarSaida(todosAceitos, todasRejeicoes);
    process.exit(falhou ? 1 : 0);
};

const importar = async () => {
    const { conectarBanco, desconectarBanco } = require("../src/config/database");
    const { importarCsv } = require("../src/dados/ingestaoService");
    await conectarBanco();
    let falhou = false;
    for (const arquivo of arquivos) {
        try {
            const lote = await importarCsv({ conteudo: fs.readFileSync(arquivo, "utf8"), arquivo: path.basename(arquivo) });
            console.log(`✓ ${arquivo}: lote ${lote._id} | aceitas ${lote.aceitas} | rejeitadas ${lote.rejeitadas}`);
        } catch (erro) {
            console.error(`✗ ${arquivo}: ${erro.message}`);
            falhou = true;
        }
    }
    await desconectarBanco();
    process.exit(falhou ? 1 : 0);
};

if (comando === "validar") validar();
else importar();

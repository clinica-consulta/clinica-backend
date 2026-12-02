#!/usr/bin/env node
// Gera o histórico sintético de atendimentos usado como fonte de dados do projeto (data/sample/).
// É determinístico (semente fixa): rodar de novo gera exatamente os mesmos arquivos.
//
// Duas fontes, como numa clínica real que trocou de sistema:
//   historico-sistema-legado.csv    jun–ago/2026, separador ",", datas AAAA-MM-DD
//   historico-planilha-recepcao.csv set–nov/2026, separador ";", datas DD/MM/AAAA, valores "R$ 250,00" (exportado do Excel)
// Cerca de 3% das linhas têm erros reais (data inexistente, duplicidade, especialidade fora do catálogo...)
// e outras têm "sujeira" corrigível (maiúsculas, espaços, "falta" no lugar de "Não compareceu").
//
// Uso: node scripts/gerar-dados-sinteticos.js [pasta-de-saida]

const fs = require("node:fs");
const path = require("node:path");

const SEMENTE = 20261201;
const saida = path.resolve(process.argv[2] || path.join(__dirname, "..", "data", "sample"));

// Gerador pseudoaleatório com semente (mulberry32): mesmo resultado em qualquer máquina.
let estado = SEMENTE;
const aleatorio = () => {
    estado = (estado + 0x6d2b79f5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const escolher = (lista) => lista[Math.floor(aleatorio() * lista.length)];
const ponderado = (pares) => {
    const total = pares.reduce((soma, [, peso]) => soma + peso, 0);
    let sorteio = aleatorio() * total;
    for (const [valor, peso] of pares) {
        sorteio -= peso;
        if (sorteio <= 0) return valor;
    }
    return pares[pares.length - 1][0];
};

// Especialidade: [peso na demanda, taxa base de faltas, valor da consulta particular]
const ESPECIALIDADES = {
    "Clínica geral": [22, 0.13, 180],
    Cardiologia: [11, 0.09, 320],
    Pediatria: [12, 0.08, 220],
    Dermatologia: [9, 0.17, 280],
    Ortopedia: [8, 0.12, 300],
    Ginecologia: [9, 0.11, 260],
    Oftalmologia: [7, 0.14, 250],
    Neurologia: [4, 0.12, 350],
    Psiquiatria: [6, 0.24, 380],
    Endocrinologia: [5, 0.15, 300],
    Otorrinolaringologia: [4, 0.13, 270],
    Urologia: [3, 0.12, 290]
};
const CONVENIOS = [["Particular", 30], ["Unimed", 22], ["Bradesco Saúde", 14], ["SulAmérica", 12], ["Amil", 10], ["Hapvida", 7], ["Porto Saúde", 5]];
const HORAS = ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30"];

const iso = (data) => data.toISOString().slice(0, 10);
const somarDias = (dataIso, dias) => iso(new Date(Date.parse(`${dataIso}T12:00:00Z`) + dias * 86400000));
const br = (dataIso) => dataIso.split("-").reverse().join("/");

const gerarAtendimento = (id, dataConsulta) => {
    const especialidade = ponderado(Object.entries(ESPECIALIDADES).map(([nome, [peso]]) => [nome, peso]));
    const [, taxaBase, preco] = ESPECIALIDADES[especialidade];
    const convenio = ponderado(CONVENIOS);
    const canal = ponderado([["Portal", 45], ["Recepção", 35], ["Telefone", 20]]);
    const idade = especialidade === "Pediatria" ? Math.floor(aleatorio() * 17) : 18 + Math.floor(aleatorio() * 70);
    const antecedencia = ponderado([[0, 8], [1, 10], [2, 10], [3, 9], [5, 10], [7, 12], [10, 12], [14, 10], [21, 10], [30, 9]]);
    const dataAgendamento = somarDias(dataConsulta, -antecedencia);
    const diaSemana = new Date(`${dataConsulta}T12:00:00Z`).getUTCDay();

    // Quem agenda pelo portal confirma mais; agendamentos antigos confirmam menos.
    const chanceConfirmar = (canal === "Portal" ? 0.72 : 0.58) - (antecedencia > 14 ? 0.12 : 0);
    const confirmou = aleatorio() < chanceConfirmar;

    let taxaFalta = taxaBase;
    taxaFalta *= confirmou ? 0.45 : 1.7;
    taxaFalta *= antecedencia > 14 ? 1.5 : antecedencia > 7 ? 1.2 : antecedencia <= 2 ? 0.7 : 1;
    taxaFalta *= diaSemana === 1 ? 1.15 : diaSemana === 5 ? 1.25 : 1;
    taxaFalta *= idade >= 18 && idade < 40 ? 1.3 : idade >= 60 ? 0.7 : 1;
    const taxaCancelamento = 0.06 + (antecedencia > 14 ? 0.08 : 0);

    const sorteio = aleatorio();
    const status = sorteio < taxaCancelamento ? "Cancelada" : sorteio < taxaCancelamento + taxaFalta * (1 - taxaCancelamento) ? "Não compareceu" : "Realizada";

    return {
        id_registro: id,
        data_agendamento: dataAgendamento,
        data_consulta: dataConsulta,
        hora: escolher(HORAS),
        especialidade,
        convenio,
        canal,
        idade_paciente: aleatorio() < 0.04 ? "" : String(idade), // ~4% sem idade (dado ausente)
        confirmou_presenca: status === "Cancelada" ? "não" : confirmou ? "sim" : "não",
        status,
        valor: convenio === "Particular" ? preco : 0
    };
};

// Dias úteis do período, com volume crescendo (adoção do novo canal de agendamento).
const gerarPeriodo = (inicio, fim, prefixo, origem) => {
    const linhas = [];
    let contador = 1;
    for (let data = inicio; data <= fim; data = somarDias(data, 1)) {
        const dia = new Date(`${data}T12:00:00Z`).getUTCDay();
        if (dia === 0 || dia === 6) continue;
        const mes = Number(data.slice(5, 7));
        const volume = 14 + (mes - 6) * 2 + Math.floor(aleatorio() * 6);
        for (let i = 0; i < volume; i += 1) {
            linhas.push({ origem, ...gerarAtendimento(`${prefixo}-${String(contador).padStart(5, "0")}`, data) });
            contador += 1;
        }
    }
    return linhas;
};

// Erros reais (devem ser rejeitados) e sujeira corrigível (deve ser tratada e aceita).
const ERROS = [
    (l) => ({ ...l, data_consulta: "2026-02-30" }),
    (l) => ({ ...l, especialidade: "Odontologia" }),
    (l) => ({ ...l, status: "" }),
    (l) => ({ ...l, status: "Remarcada?" }),
    (l) => ({ ...l, idade_paciente: "150" }),
    (l) => ({ ...l, hora: "03:15" }),
    (l) => ({ ...l, valor: "-180" }),
    (l) => ({ ...l, data_agendamento: somarDias(l.data_consulta, 5) }),
    (l) => ({ ...l, data_consulta: "2027-01-15", data_agendamento: "2026-11-20", status: "Realizada" }),
    (l) => ({ ...l, confirmou_presenca: "talvez" })
];
const SUJEIRA = [
    (l) => ({ ...l, especialidade: `  ${l.especialidade.toUpperCase()} ` }),
    (l) => ({ ...l, status: l.status === "Não compareceu" ? "falta" : l.status.toLowerCase() }),
    (l) => ({ ...l, canal: l.canal === "Portal" ? "site" : l.canal.toLowerCase() }),
    (l) => ({ ...l, especialidade: l.especialidade.normalize("NFD").replace(/[̀-ͯ]/g, "") })
];

const aplicarRuido = (linhas) => {
    const resultado = [];
    for (const linha of linhas) {
        const sorteio = aleatorio();
        if (sorteio < 0.025) resultado.push(escolher(ERROS)(linha));
        else if (sorteio < 0.06) resultado.push(escolher(SUJEIRA)(linha));
        else resultado.push(linha);
        // ~0,5% de linhas duplicadas (exportação repetida).
        if (aleatorio() < 0.005) resultado.push({ ...linha });
    }
    return resultado;
};

const COLUNAS = ["id_registro", "origem", "data_agendamento", "data_consulta", "hora", "especialidade", "convenio", "canal", "idade_paciente", "confirmou_presenca", "status", "valor"];

const escrever = (arquivo, linhas, { separador, formatar }) => {
    const escapar = (valor) => {
        const texto = String(valor ?? "");
        return texto.includes(separador) || texto.includes('"') ? `"${texto.replace(/"/g, '""')}"` : texto;
    };
    const conteudo = [COLUNAS.join(separador), ...linhas.map((linha) => COLUNAS.map((c) => escapar(formatar(c, linha[c]))).join(separador))].join("\n");
    fs.writeFileSync(path.join(saida, arquivo), `${conteudo}\n`);
    console.log(`${arquivo}: ${linhas.length} linhas`);
};

fs.mkdirSync(saida, { recursive: true });

const legado = aplicarRuido(gerarPeriodo("2026-06-01", "2026-08-31", "LEG", "sistema-legado"));
escrever("historico-sistema-legado.csv", legado, { separador: ",", formatar: (_c, valor) => valor });

const planilha = aplicarRuido(gerarPeriodo("2026-09-01", "2026-11-30", "PLA", "planilha-recepcao"));
escrever("historico-planilha-recepcao.csv", planilha, {
    separador: ";",
    formatar: (coluna, valor) => {
        if ((coluna === "data_consulta" || coluna === "data_agendamento") && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return br(valor);
        if (coluna === "valor" && Number(valor) > 0) return `R$ ${Number(valor).toFixed(2).replace(".", ",")}`;
        return valor;
    }
});

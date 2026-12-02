#!/usr/bin/env node
// Simulador de sensores da clínica (extensão opcional de automação, nível intermediário: API de dispositivo).
// Faz o papel de um gateway que lê os sensores e envia lotes de leituras para POST /api/telemetria.
//
// Sensores simulados:
//   geladeira-vacinas-01  temperatura_geladeira  (faixa segura 2–8 °C; às vezes a porta fica aberta e passa de 8 °C)
//   sala-espera-01        temperatura_ambiente, umidade e ocupacao_sala_espera (pico de pessoas no fim da manhã)
//
// Uso:
//   API_URL=http://localhost:3000 DISPOSITIVO_TOKEN=... node scripts/simulador-sensores.js [--intervalo 10] [--ciclos 0]
//   --ciclos 0 roda até Ctrl+C. Dados 100% sintéticos: nenhum equipamento real é acionado.

const argumento = (nome, padrao) => {
    const indice = process.argv.indexOf(`--${nome}`);
    return indice > -1 ? process.argv[indice + 1] : padrao;
};

const API_URL = (process.env.API_URL || "http://localhost:3000").replace(/\/$/, "");
const TOKEN = process.env.DISPOSITIVO_TOKEN;
const INTERVALO = Number(argumento("intervalo", 10)) * 1000;
const CICLOS = Number(argumento("ciclos", 0));

if (!TOKEN) {
    console.error("Defina DISPOSITIVO_TOKEN (o mesmo configurado na API).");
    process.exit(1);
}

let temperaturaGeladeira = 4.5;
let portaAbertaPor = 0;
const variar = (valor, amplitude) => valor + (Math.random() - 0.5) * amplitude;
const uma = (valor) => Math.round(valor * 10) / 10;

const lerSensores = () => {
    // Porta da geladeira aberta: ~5% de chance por ciclo, a temperatura sobe por alguns ciclos.
    if (portaAbertaPor === 0 && Math.random() < 0.05) portaAbertaPor = 4;
    if (portaAbertaPor > 0) {
        temperaturaGeladeira += 1.4;
        portaAbertaPor -= 1;
    } else {
        temperaturaGeladeira += (4.5 - temperaturaGeladeira) * 0.35; // o compressor puxa de volta para ~4,5 °C
    }
    const hora = new Date().getHours();
    const pico = hora >= 9 && hora <= 11 ? 14 : hora >= 14 && hora <= 16 ? 10 : 4;
    const medidoEm = new Date().toISOString();
    return [
        { dispositivo: "geladeira-vacinas-01", tipo: "temperatura_geladeira", valor: uma(variar(temperaturaGeladeira, 0.4)), medidoEm },
        { dispositivo: "sala-espera-01", tipo: "temperatura_ambiente", valor: uma(variar(23, 2)), medidoEm },
        { dispositivo: "sala-espera-01", tipo: "umidade", valor: uma(variar(55, 8)), medidoEm },
        { dispositivo: "sala-espera-01", tipo: "ocupacao_sala_espera", valor: Math.max(0, Math.round(variar(pico, 6))), medidoEm }
    ];
};

let ciclo = 0;
const enviar = async () => {
    ciclo += 1;
    const leituras = lerSensores();
    try {
        const resposta = await fetch(`${API_URL}/api/telemetria`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-dispositivo-token": TOKEN },
            body: JSON.stringify(leituras),
            signal: AbortSignal.timeout(15000)
        });
        const corpo = await resposta.json().catch(() => ({}));
        const resumo = leituras.map((l) => `${l.tipo}=${l.valor}`).join(" ");
        console.log(`[${new Date().toLocaleTimeString("pt-BR")}] ${resposta.status} ${resumo}${corpo.foraDoLimite ? "  ⚠ fora do limite" : ""}`);
    } catch (erro) {
        console.error(`[${new Date().toLocaleTimeString("pt-BR")}] falha ao enviar: ${erro.message} (tentará de novo no próximo ciclo)`);
    }
    if (CICLOS && ciclo >= CICLOS) process.exit(0);
};

console.log(`Simulador enviando para ${API_URL}/api/telemetria a cada ${INTERVALO / 1000}s`);
enviar();
setInterval(enviar, INTERVALO);

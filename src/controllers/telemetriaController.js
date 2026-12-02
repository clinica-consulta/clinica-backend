const crypto = require("node:crypto");
const LeituraSensor = require("../models/LeituraSensor");
const AppError = require("../utils/AppError");
const logger = require("../observabilidade/logger");
const { notificar } = require("../services/notificacaoService");

// Extensão opcional de automação: monitoramento de ambiente da clínica.
// Os limites seguem as boas práticas de conservação: vacinas e medicamentos termolábeis entre 2 °C e 8 °C.
const TIPOS = {
    temperatura_geladeira: { nome: "Temperatura da geladeira de vacinas", unidade: "°C", min: 2, max: 8, faixaFisica: [-30, 60] },
    temperatura_ambiente: { nome: "Temperatura da sala de espera", unidade: "°C", min: 18, max: 26, faixaFisica: [-10, 60] },
    umidade: { nome: "Umidade relativa", unidade: "%", min: 30, max: 70, faixaFisica: [0, 100] },
    ocupacao_sala_espera: { nome: "Pessoas na sala de espera", unidade: "pessoas", min: 0, max: 30, faixaFisica: [0, 500] }
};

const INTERVALO_ALERTA_MS = 15 * 60 * 1000;
const ultimoAlerta = new Map();

// O dispositivo se identifica pelo cabeçalho X-Dispositivo-Token (segredo em DISPOSITIVO_TOKEN, nunca no código).
const autenticarDispositivo = (req, _res, next) => {
    const esperado = process.env.DISPOSITIVO_TOKEN;
    if (!esperado) throw new AppError("Telemetria desativada: defina DISPOSITIVO_TOKEN na API", 503);
    const recebido = String(req.headers["x-dispositivo-token"] || "");
    const a = Buffer.from(recebido);
    const b = Buffer.from(esperado);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new AppError("Dispositivo não autorizado", 401);
    next();
};

const validarLeitura = (bruta, indice) => {
    const prefixo = `Leitura ${indice + 1}`;
    const dispositivo = String(bruta?.dispositivo ?? "").trim();
    if (!/^[\w.-]{3,60}$/.test(dispositivo)) throw new AppError(`${prefixo}: dispositivo inválido`, 400);
    const tipo = TIPOS[bruta?.tipo];
    if (!tipo) throw new AppError(`${prefixo}: tipo desconhecido. Use: ${Object.keys(TIPOS).join(", ")}`, 400);
    const valor = Number(bruta.valor);
    if (!Number.isFinite(valor) || valor < tipo.faixaFisica[0] || valor > tipo.faixaFisica[1]) {
        throw new AppError(`${prefixo}: valor fora da faixa física do sensor`, 400);
    }
    const medidoEm = bruta.medidoEm ? new Date(bruta.medidoEm) : new Date();
    if (Number.isNaN(medidoEm.getTime()) || medidoEm.getTime() > Date.now() + 5 * 60 * 1000) {
        throw new AppError(`${prefixo}: horário da medição inválido`, 400);
    }
    return {
        dispositivo,
        tipo: bruta.tipo,
        valor,
        unidade: tipo.unidade,
        medidoEm,
        foraDoLimite: valor < tipo.min || valor > tipo.max
    };
};

const alertar = async (leitura) => {
    const chave = `${leitura.dispositivo}:${leitura.tipo}`;
    const agora = Date.now();
    if (agora - (ultimoAlerta.get(chave) || 0) < INTERVALO_ALERTA_MS) return;
    ultimoAlerta.set(chave, agora);
    const tipo = TIPOS[leitura.tipo];
    logger.aviso("telemetria_fora_do_limite", { dispositivo: leitura.dispositivo, tipo: leitura.tipo, valor: leitura.valor, min: tipo.min, max: tipo.max });
    await notificar({
        titulo: `Alerta: ${tipo.nome}`,
        texto: `${leitura.dispositivo} registrou ${leitura.valor} ${tipo.unidade} (faixa segura: ${tipo.min} a ${tipo.max} ${tipo.unidade}).`,
        publico: ["administrador", "recepcionista"]
    });
};

// POST /api/telemetria — uma leitura ou uma lista (gateway enviando em lote, até 100).
const receber = async (req, res) => {
    const lista = Array.isArray(req.body) ? req.body : [req.body];
    if (!lista.length || lista.length > 100) throw new AppError("Envie de 1 a 100 leituras por requisição", 400);
    const leituras = lista.map(validarLeitura);
    await LeituraSensor.insertMany(leituras);
    for (const leitura of leituras.filter((item) => item.foraDoLimite)) await alertar(leitura);
    res.status(201).json({ recebidas: leituras.length, foraDoLimite: leituras.filter((item) => item.foraDoLimite).length });
};

// GET /api/telemetria/resumo?horas=24 — situação de cada sensor e % do tempo dentro da faixa segura.
const resumo = async (req, res) => {
    const horas = Math.min(Math.max(Number(req.query.horas) || 24, 1), 720);
    const desde = new Date(Date.now() - horas * 60 * 60 * 1000);
    const grupos = await LeituraSensor.aggregate([
        { $match: { medidoEm: { $gte: desde } } },
        { $sort: { medidoEm: 1 } },
        {
            $group: {
                _id: { dispositivo: "$dispositivo", tipo: "$tipo" },
                leituras: { $sum: 1 },
                foraDoLimite: { $sum: { $cond: ["$foraDoLimite", 1, 0] } },
                minimo: { $min: "$valor" },
                maximo: { $max: "$valor" },
                media: { $avg: "$valor" },
                ultimoValor: { $last: "$valor" },
                ultimaLeitura: { $last: "$medidoEm" }
            }
        },
        { $sort: { "_id.dispositivo": 1 } }
    ]);

    res.json({
        janelaHoras: horas,
        limites: TIPOS,
        sensores: grupos.map((grupo) => {
            const tipo = TIPOS[grupo._id.tipo];
            return {
                dispositivo: grupo._id.dispositivo,
                tipo: grupo._id.tipo,
                nome: tipo?.nome || grupo._id.tipo,
                unidade: tipo?.unidade || "",
                faixa: tipo ? { min: tipo.min, max: tipo.max } : null,
                leituras: grupo.leituras,
                minimo: grupo.minimo,
                maximo: grupo.maximo,
                media: Math.round(grupo.media * 10) / 10,
                ultimoValor: grupo.ultimoValor,
                ultimaLeitura: grupo.ultimaLeitura,
                // Indicador: % das leituras dentro da faixa segura (conformidade).
                conformidade: Math.round(((grupo.leituras - grupo.foraDoLimite) / grupo.leituras) * 1000) / 10,
                situacao: tipo && (grupo.ultimoValor < tipo.min || grupo.ultimoValor > tipo.max) ? "Fora do limite" : "Normal"
            };
        })
    });
};

module.exports = { autenticarDispositivo, receber, resumo, TIPOS, validarLeitura };

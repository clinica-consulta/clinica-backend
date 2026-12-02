const mongoose = require("mongoose");

// Registro de execução de cada importação: de onde veio o arquivo, quantas linhas foram lidas,
// aceitas e rejeitadas, e o motivo de cada rejeição. É a trilha de auditoria da qualidade dos dados.
const rejeicaoSchema = new mongoose.Schema(
    {
        linha: Number,
        idRegistro: String,
        motivos: [String]
    },
    { _id: false }
);

const loteImportacaoSchema = new mongoose.Schema(
    {
        arquivo: { type: String, required: true },
        origem: { type: String, required: true },
        hashSha256: { type: String, required: true, index: true },
        status: { type: String, enum: ["Processando", "Concluído", "Falhou"], default: "Processando" },
        linhasLidas: { type: Number, default: 0 },
        aceitas: { type: Number, default: 0 },
        rejeitadas: { type: Number, default: 0 },
        porMotivo: { type: Map, of: Number, default: {} },
        // Guarda até 500 rejeições por lote; o total fica em "rejeitadas".
        rejeicoes: { type: [rejeicaoSchema], default: [] },
        erro: { type: String, default: "" },
        duracaoMs: { type: Number, default: 0 },
        usuario: { type: mongoose.Schema.Types.ObjectId, ref: "Usuario", default: null },
        requestId: { type: String, default: "" }
    },
    { timestamps: true }
);

module.exports = mongoose.model("LoteImportacao", loteImportacaoSchema, "lotes_importacao");

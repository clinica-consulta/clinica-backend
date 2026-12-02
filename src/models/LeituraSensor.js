const mongoose = require("mongoose");

// Leituras enviadas pelos sensores da clínica (extensão opcional de automação).
// Ficam 30 dias no banco (índice TTL) para não crescer sem limite.
const leituraSensorSchema = new mongoose.Schema(
    {
        dispositivo: { type: String, required: true, trim: true },
        tipo: { type: String, required: true },
        valor: { type: Number, required: true },
        unidade: { type: String, required: true },
        medidoEm: { type: Date, required: true },
        foraDoLimite: { type: Boolean, default: false },
        recebidoEm: { type: Date, default: Date.now }
    },
    { versionKey: false }
);

leituraSensorSchema.index({ dispositivo: 1, medidoEm: -1 });
leituraSensorSchema.index({ recebidoEm: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = mongoose.model("LeituraSensor", leituraSensorSchema, "telemetria");

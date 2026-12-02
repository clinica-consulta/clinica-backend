const mongoose = require("mongoose");

// Histórico de atendimentos importado de arquivos CSV (sistema anterior ou planilhas da recepção).
// Cada registro guarda o identificador de origem, o arquivo/lote de onde veio e os campos derivados
// usados pelos indicadores. Não guarda nome, CPF ou contato do paciente (dados anonimizados).
const registroAtendimentoSchema = new mongoose.Schema(
    {
        codigo: { type: String, required: true, unique: true, trim: true },
        origem: { type: String, required: true },
        lote: { type: mongoose.Schema.Types.ObjectId, ref: "LoteImportacao", required: true },
        dataAgendamento: { type: String, required: true },
        dataConsulta: { type: String, required: true },
        hora: { type: String, required: true },
        especialidade: { type: String, required: true },
        convenio: { type: String, default: "Não informado" },
        particular: { type: Boolean, default: false },
        canal: { type: String, default: "Não informado" },
        idadePaciente: { type: Number, default: null },
        faixaEtaria: { type: String, default: null },
        confirmouPresenca: { type: Boolean, default: null },
        status: { type: String, enum: ["Realizada", "Não compareceu", "Cancelada"], required: true },
        valor: { type: Number, default: 0 },
        antecedenciaDias: { type: Number, required: true },
        diaSemana: { type: Number, required: true },
        mes: { type: String, required: true },
        turno: { type: String, required: true }
    },
    { timestamps: { createdAt: "importadoEm", updatedAt: false } }
);

registroAtendimentoSchema.index({ dataConsulta: 1 });
registroAtendimentoSchema.index({ especialidade: 1, dataConsulta: 1 });
registroAtendimentoSchema.index({ lote: 1 });

module.exports = mongoose.model("RegistroAtendimento", registroAtendimentoSchema, "atendimentos_historico");

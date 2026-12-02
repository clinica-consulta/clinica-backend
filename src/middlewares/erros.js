const mongoose = require("mongoose");
const AppError = require("../utils/AppError");
const logger = require("../observabilidade/logger");

const rotaNaoEncontrada = (req, _res, next) => {
    next(new AppError(`Rota ${req.method} ${req.originalUrl} não encontrada`, 404));
};

// O Express reconhece o tratador de erros pelos 4 parâmetros, por isso _next fica na assinatura.
const tratarErros = (erro, req, res, _next) => {
    if (erro instanceof AppError) {
        return res.status(erro.status).json({ mensagem: erro.message });
    }

    if (erro instanceof mongoose.Error.ValidationError) {
        const detalhes = Object.values(erro.errors).map((item) => item.message);
        return res.status(400).json({ mensagem: "Dados inválidos", detalhes });
    }

    if (erro instanceof mongoose.Error.CastError) {
        return res.status(400).json({ mensagem: `Identificador inválido: ${erro.value}` });
    }

    if (erro.code === 11000) {
        const campo = Object.keys(erro.keyValue ?? {})[0] ?? "campo";
        return res.status(409).json({ mensagem: `Já existe um cadastro com este ${campo}` });
    }

    if (erro.type === "entity.parse.failed") {
        return res.status(400).json({ mensagem: "JSON inválido no corpo da requisição" });
    }

    if (erro.type === "entity.too.large") {
        return res.status(413).json({ mensagem: "Arquivo ou corpo da requisição grande demais" });
    }

    // Erro inesperado: vai para o log com o request id, que também volta ao usuário para facilitar o diagnóstico.
    logger.erro("erro_nao_tratado", {
        requestId: req.id,
        metodo: req.method,
        caminho: req.originalUrl,
        erro: erro.message,
        pilha: erro.stack?.split("\n").slice(0, 5).join(" | ")
    });
    return res.status(500).json({ mensagem: "Erro interno do servidor", codigoErro: req.id });
};

module.exports = { rotaNaoEncontrada, tratarErros };

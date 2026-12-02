const express = require("express");
const controller = require("../controllers/dadosController");
const { autenticar, permitir, EQUIPE } = require("../middlewares/auth");
const { limiteDados } = require("../middlewares/limite");

const rotas = express.Router();

rotas.use(limiteDados, autenticar);

// Só o administrador importa dados; a equipe consulta lotes, qualidade e exportação.
rotas.post(
    "/importacoes",
    permitir("administrador"),
    express.text({ type: ["text/csv", "text/plain", "application/csv"], limit: "5mb" }),
    controller.importar
);
rotas.get("/importacoes", permitir(...EQUIPE), controller.listarImportacoes);
rotas.get("/importacoes/:id", permitir(...EQUIPE), controller.obterImportacao);
rotas.get("/qualidade", permitir(...EQUIPE), controller.qualidade);
rotas.get("/atendimentos.csv", permitir(...EQUIPE), controller.exportarCsv);

module.exports = rotas;

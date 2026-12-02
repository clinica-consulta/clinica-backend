const { Router } = require("express");
const controller = require("../controllers/telemetriaController");
const { autenticar, permitir, EQUIPE } = require("../middlewares/auth");

const rotas = Router();

// Dispositivos enviam com o token do dispositivo; a equipe consulta com o login normal.
rotas.post("/", controller.autenticarDispositivo, controller.receber);
rotas.get("/resumo", autenticar, permitir(...EQUIPE), controller.resumo);

module.exports = rotas;

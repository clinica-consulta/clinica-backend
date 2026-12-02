const { Router } = require("express");

const { autenticar, permitir, EQUIPE } = require("../middlewares/auth");
const { limiteDados } = require("../middlewares/limite");
const dados = require("../controllers/dadosController");
const saude = require("../controllers/saudeController");

const rotas = Router();

rotas.get("/", (_req, res) => {
    res.json({ mensagem: "API Gestão de Consultas funcionando!" });
});

rotas.use("/auth", require("./authRoutes"));
rotas.use("/usuarios", require("./usuarioRoutes"));
rotas.use("/pacientes", require("./pacienteRoutes"));
rotas.use("/profissionais", require("./profissionalRoutes"));
rotas.use("/consultas", require("./consultaRoutes"));
rotas.use("/bloqueios", require("./bloqueioRoutes"));
rotas.use("/fila-espera", require("./filaEsperaRoutes"));
rotas.use("/notificacoes", require("./notificacaoRoutes"));
rotas.use("/relatorios", require("./relatorioRoutes"));
rotas.use("/especialidades", require("./especialidadeRoutes"));
rotas.use("/convenios", require("./convenioRoutes"));
rotas.use("/configuracoes", require("./configuracaoRoutes"));
rotas.use("/pagamentos", require("./pagamentoRoutes"));
// Dados, indicadores e observabilidade (Projeto Integrador II).
rotas.use("/dados", require("./dadosRoutes"));
rotas.get("/indicadores", limiteDados, autenticar, permitir(...EQUIPE), dados.indicadores);
rotas.use("/telemetria", require("./telemetriaRoutes"));
rotas.get("/health", saude.health);
rotas.get("/metricas", limiteDados, autenticar, permitir("administrador"), saude.metricas);

module.exports = rotas;

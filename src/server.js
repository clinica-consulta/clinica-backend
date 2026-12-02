require("dotenv").config({ quiet: true });

const app = require("./app");
const { conectarBanco, desconectarBanco } = require("./config/database");
const { iniciarEncerramentoAutomatico } = require("./services/cicloConsultaService");
const logger = require("./observabilidade/logger");
const { versaoAtual } = require("./observabilidade/versao");

const PORT = process.env.PORT || 3000;

const iniciar = async () => {
    try {
        await conectarBanco();
        // Encerra sozinho, 1 hora após o horário, as consultas que ficaram sem resultado registrado.
        iniciarEncerramentoAutomatico();
        const servidor = app.listen(PORT, () => {
            logger.info("api_iniciada", { porta: Number(PORT), ...versaoAtual() });
        });

        // A nuvem (Render/Docker) envia SIGTERM ao trocar de versão: termina as requisições em andamento e fecha o banco.
        const encerrar = (sinal) => {
            logger.info("api_encerrando", { sinal });
            servidor.close(async () => {
                await desconectarBanco();
                process.exit(0);
            });
            setTimeout(() => process.exit(1), 10000).unref();
        };
        process.on("SIGTERM", () => encerrar("SIGTERM"));
        process.on("SIGINT", () => encerrar("SIGINT"));
    } catch (erro) {
        logger.erro("api_falhou_ao_iniciar", { erro: erro.message });
        process.exit(1);
    }
};

process.on("unhandledRejection", (motivo) => {
    logger.erro("promessa_rejeitada_sem_tratamento", { erro: String(motivo?.message || motivo) });
});

iniciar();

const { version } = require("../../package.json");

// Identifica a versão em execução: número da release (package.json) e commit de origem.
// No Render o commit vem de RENDER_GIT_COMMIT; na imagem Docker, de GIT_COMMIT (definido no build).
const versaoAtual = () => {
    const commit = process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || "local";
    return {
        versao: version,
        commit,
        commitCurto: commit === "local" ? "local" : commit.slice(0, 7),
        ambiente: process.env.AMBIENTE || (process.env.RENDER ? "render" : process.env.NODE_ENV || "desenvolvimento")
    };
};

module.exports = { versaoAtual };

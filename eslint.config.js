// Análise estática do código (npm run lint). Roda no pipeline e bloqueia o merge se houver erro.
const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
    { ignores: ["node_modules/", "coverage/", "analise/"] },
    js.configs.recommended,
    {
        files: ["**/*.js"],
        languageOptions: { ecmaVersion: 2023, sourceType: "commonjs", globals: { ...globals.node } },
        rules: {
            "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
            "no-console": "off",
            eqeqeq: ["error", "always"],
            "no-var": "error",
            "prefer-const": "error"
        }
    }
];

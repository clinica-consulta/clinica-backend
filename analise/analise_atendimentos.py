"""
Análise exploratória e estatística do histórico de atendimentos (Ciência de Dados).

Entrada  : analise/dados/atendimentos-tratados.csv, rejeicoes.csv e indicadores.json
           (gerados por `npm run dados:analise-preparar`, com as mesmas regras de validação da API)
Saída    : analise/resultados/relatorio.md, graficos/*.png e metricas.json

Perguntas respondidas
  1. Qual a taxa de faltas (absenteísmo) e como ela varia por especialidade, dia da semana e mês?
  2. Agendar com muita antecedência aumenta as faltas?
  3. A confirmação de presença reduz as faltas? (teste qui-quadrado)
  4. É possível prever o risco de falta de uma consulta? (regressão logística, AUC em dados de teste)

Conferência cruzada: o absenteísmo recalculado aqui (pandas) precisa bater com o calculado pela API (Node).
Se não bater, o script sai com erro e o pipeline falha.

Uso: python analise/analise_atendimentos.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from scipy.stats import chi2_contingency  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import roc_auc_score  # noqa: E402
from sklearn.model_selection import train_test_split  # noqa: E402

PASTA = Path(__file__).resolve().parent
DADOS = PASTA / "dados"
SAIDA = PASTA / "resultados"
GRAFICOS = SAIDA / "graficos"
SEMENTE = 42
DIAS = {1: "Seg", 2: "Ter", 3: "Qua", 4: "Qui", 5: "Sex"}
COR = "#2563eb"
COR_ALERTA = "#dc2626"


def carregar() -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    df = pd.read_csv(DADOS / "atendimentos-tratados.csv", dtype={"codigo": str})
    rejeicoes = pd.read_csv(DADOS / "rejeicoes.csv")
    indicadores_api = json.loads((DADOS / "indicadores.json").read_text(encoding="utf-8"))
    df["dataConsulta"] = pd.to_datetime(df["dataConsulta"])
    df["confirmouPresenca"] = df["confirmouPresenca"].map({True: True, False: False, "true": True, "false": False})
    df["particular"] = df["particular"].astype(str).str.lower().eq("true")
    return df, rejeicoes, indicadores_api


def absenteismo(grupo: pd.DataFrame) -> float:
    encerradas = grupo[grupo["status"].isin(["Realizada", "Não compareceu"])]
    if encerradas.empty:
        return float("nan")
    return round((encerradas["status"] == "Não compareceu").mean() * 100, 1)


def tabela_absenteismo(df: pd.DataFrame, coluna: str) -> pd.DataFrame:
    encerradas = df[df["status"].isin(["Realizada", "Não compareceu"])]
    tabela = encerradas.groupby(coluna, observed=True).agg(
        consultas=("status", "size"), faltas=("status", lambda s: (s == "Não compareceu").sum())
    )
    tabela["absenteismo_%"] = (tabela["faltas"] / tabela["consultas"] * 100).round(1)
    return tabela


def grafico_barras(tabela: pd.DataFrame, titulo: str, arquivo: str, referencia: float | None = None, horizontal=False):
    fig, eixo = plt.subplots(figsize=(8, 4.5))
    valores = tabela["absenteismo_%"]
    cores = [COR_ALERTA if referencia is not None and v > referencia else COR for v in valores]
    if horizontal:
        eixo.barh([str(i) for i in tabela.index], valores, color=cores)
        eixo.invert_yaxis()
        eixo.set_xlabel("Absenteísmo (%)")
        if referencia is not None:
            eixo.axvline(referencia, color="#6b7280", linestyle="--", linewidth=1, label=f"Meta {referencia:.0f}%")
    else:
        eixo.bar([str(i) for i in tabela.index], valores, color=cores)
        eixo.set_ylabel("Absenteísmo (%)")
        if referencia is not None:
            eixo.axhline(referencia, color="#6b7280", linestyle="--", linewidth=1, label=f"Meta {referencia:.0f}%")
    if referencia is not None:
        eixo.legend(frameon=False)
    eixo.set_title(titulo, loc="left", fontsize=12, fontweight="bold")
    eixo.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(GRAFICOS / arquivo, dpi=130)
    plt.close(fig)


def grafico_serie(df: pd.DataFrame):
    mensal = df.groupby("mes").apply(lambda g: pd.Series({"consultas": len(g), "absenteismo": absenteismo(g)}), include_groups=False)
    fig, eixo = plt.subplots(figsize=(8, 4.5))
    eixo.bar(mensal.index, mensal["consultas"], color="#bfdbfe", label="Consultas no mês")
    eixo.set_ylabel("Consultas")
    eixo2 = eixo.twinx()
    eixo2.plot(mensal.index, mensal["absenteismo"], color=COR_ALERTA, marker="o", label="Absenteísmo (%)")
    eixo2.set_ylabel("Absenteísmo (%)")
    eixo2.set_ylim(0, max(30, mensal["absenteismo"].max() + 5))
    eixo.set_title("Volume mensal de consultas e taxa de faltas", loc="left", fontsize=12, fontweight="bold")
    linhas = eixo.get_legend_handles_labels()[0] + eixo2.get_legend_handles_labels()[0]
    rotulos = eixo.get_legend_handles_labels()[1] + eixo2.get_legend_handles_labels()[1]
    eixo.legend(linhas, rotulos, frameon=False, loc="upper left")
    eixo.spines[["top"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(GRAFICOS / "serie-mensal.png", dpi=130)
    plt.close(fig)
    return mensal


def grafico_qualidade(rejeicoes: pd.DataFrame):
    motivos = rejeicoes["motivos"].str.split("|").explode().value_counts().sort_values()
    fig, eixo = plt.subplots(figsize=(8, 4.5))
    eixo.barh(motivos.index, motivos.values, color="#f59e0b")
    eixo.set_xlabel("Linhas rejeitadas")
    eixo.set_title("Qualidade dos dados: motivos de rejeição", loc="left", fontsize=12, fontweight="bold")
    eixo.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(GRAFICOS / "qualidade-rejeicoes.png", dpi=130)
    plt.close(fig)
    return motivos.sort_values(ascending=False)


def modelo_risco(df: pd.DataFrame) -> dict:
    """Regressão logística simples para estimar a chance de falta (consultas encerradas)."""
    base = df[df["status"].isin(["Realizada", "Não compareceu"])].copy()
    base = base[base["confirmouPresenca"].notna()]
    base["faltou"] = (base["status"] == "Não compareceu").astype(int)
    base["idade"] = base["idadePaciente"].fillna(base["idadePaciente"].median())
    X = pd.get_dummies(
        base[["antecedenciaDias", "idade", "confirmouPresenca", "particular", "diaSemana", "canal", "especialidade"]].astype(
            {"diaSemana": str, "confirmouPresenca": int, "particular": int}
        ),
        columns=["diaSemana", "canal", "especialidade"],
        drop_first=True,
        dtype=int,
    )
    y = base["faltou"]
    X_treino, X_teste, y_treino, y_teste = train_test_split(X, y, test_size=0.3, random_state=SEMENTE, stratify=y)
    media, desvio = X_treino.mean(), X_treino.std().replace(0, 1)
    modelo = LogisticRegression(max_iter=2000)
    modelo.fit((X_treino - media) / desvio, y_treino)
    auc = roc_auc_score(y_teste, modelo.predict_proba((X_teste - media) / desvio)[:, 1])

    # Razões de chance por unidade original das variáveis principais.
    coeficientes = pd.Series(modelo.coef_[0], index=X.columns) / desvio
    razoes = {
        "antecedencia_7_dias": round(float(np.exp(coeficientes["antecedenciaDias"] * 7)), 2),
        "confirmou_presenca": round(float(np.exp(coeficientes["confirmouPresenca"])), 2),
        "idade_10_anos": round(float(np.exp(coeficientes["idade"] * 10)), 2),
    }
    return {"amostras_treino": len(X_treino), "amostras_teste": len(X_teste), "auc_teste": round(float(auc), 3), "razoes_de_chance": razoes}


def main() -> int:
    SAIDA.mkdir(exist_ok=True)
    GRAFICOS.mkdir(exist_ok=True)
    df, rejeicoes, api = carregar()

    total_lido = len(df) + len(rejeicoes)
    taxa_rejeicao = round(len(rejeicoes) / total_lido * 100, 1)
    ausentes = (df[["idadePaciente", "confirmouPresenca"]].isna().mean() * 100).round(1)

    geral = absenteismo(df)
    meta = 15.0
    por_especialidade = tabela_absenteismo(df, "especialidade").sort_values("absenteismo_%", ascending=False)
    por_dia = tabela_absenteismo(df, "diaSemana").rename(index=DIAS)
    faixas = pd.cut(df["antecedenciaDias"], bins=[-1, 2, 7, 14, 1000], labels=["0-2 dias", "3-7 dias", "8-14 dias", "15+ dias"])
    por_antecedencia = tabela_absenteismo(df.assign(faixa=faixas), "faixa")
    por_confirmacao = tabela_absenteismo(df[df["confirmouPresenca"].notna()], "confirmouPresenca").rename(index={True: "Confirmou", False: "Não confirmou"})
    por_faixa_etaria = tabela_absenteismo(df, "faixaEtaria")
    por_canal = tabela_absenteismo(df, "canal")

    # Teste qui-quadrado: faltar depende de ter confirmado presença?
    encerradas = df[df["status"].isin(["Realizada", "Não compareceu"]) & df["confirmouPresenca"].notna()]
    contingencia = pd.crosstab(encerradas["confirmouPresenca"], encerradas["status"])
    qui2, p_confirmacao, _, _ = chi2_contingency(contingencia)
    contingencia_ant = pd.crosstab(faixas[encerradas.index], encerradas["status"])
    qui2_ant, p_antecedencia, _, _ = chi2_contingency(contingencia_ant)

    modelo = modelo_risco(df)

    grafico_barras(por_especialidade, "Absenteísmo por especialidade", "absenteismo-especialidade.png", meta, horizontal=True)
    grafico_barras(por_antecedencia, "Faltas crescem com a antecedência do agendamento", "absenteismo-antecedencia.png", meta)
    grafico_barras(por_dia, "Absenteísmo por dia da semana", "absenteismo-dia-semana.png", meta)
    grafico_barras(por_confirmacao, "Quem confirma a presença falta menos", "absenteismo-confirmacao.png", meta)
    mensal = grafico_serie(df)
    motivos = grafico_qualidade(rejeicoes)

    # Conferência cruzada com a API (Node.js): mesmas regras, mesmo resultado.
    api_abs = next(i["valor"] for i in api["indicadores"] if i["chave"] == "taxa_absenteismo")
    api_canc = next(i["valor"] for i in api["indicadores"] if i["chave"] == "taxa_cancelamento")
    py_canc = round((df["status"] == "Cancelada").mean() * 100, 1)
    conferencia_ok = bool(abs(api_abs - geral) < 0.05 and abs(api_canc - py_canc) < 0.05)

    metricas = {
        "registros_validos": int(len(df)),
        "linhas_rejeitadas": int(len(rejeicoes)),
        "taxa_rejeicao_%": taxa_rejeicao,
        "ausentes_%": ausentes.to_dict(),
        "absenteismo_%": geral,
        "cancelamento_%": py_canc,
        "p_valor_confirmacao": float(p_confirmacao),
        "p_valor_antecedencia": float(p_antecedencia),
        "modelo": modelo,
        "conferencia_api": {"api_absenteismo": api_abs, "python_absenteismo": geral, "api_cancelamento": api_canc, "python_cancelamento": py_canc, "ok": conferencia_ok},
    }
    (SAIDA / "metricas.json").write_text(json.dumps(metricas, indent=2, ensure_ascii=False), encoding="utf-8")

    def md(tabela: pd.DataFrame) -> str:
        return tabela.to_markdown()

    pior = por_especialidade.index[0]
    relatorio = f"""# Relatório de análise: histórico de atendimentos

Gerado automaticamente por `analise/analise_atendimentos.py` a partir dos dados tratados pela API
(mesmas regras de validação). Período: {df['dataConsulta'].min():%d/%m/%Y} a {df['dataConsulta'].max():%d/%m/%Y}.

## 1. Qualidade dos dados

| Métrica | Valor |
|---|---|
| Linhas lidas | {total_lido} |
| Registros válidos | {len(df)} |
| Linhas rejeitadas | {len(rejeicoes)} ({taxa_rejeicao}%) |
| Idade ausente | {ausentes['idadePaciente']}% (mantida como nula; mediana usada só no modelo) |
| Confirmação ausente | {ausentes['confirmouPresenca']}% |

Motivos de rejeição:

{motivos.rename('linhas').to_frame().to_markdown()}

![Motivos de rejeição](graficos/qualidade-rejeicoes.png)

## 2. Indicadores gerais

- **Absenteísmo:** {geral}% (meta ≤ {meta:.0f}%). Fórmula: faltas ÷ (realizadas + faltas) × 100.
- **Cancelamento:** {py_canc}%. Fórmula: canceladas ÷ total × 100.
- **Conferência com a API:** absenteísmo API {api_abs}% x Python {geral}% · cancelamento API {api_canc}% x Python {py_canc}% → **{'OK' if conferencia_ok else 'DIVERGENTE'}**.

![Série mensal](graficos/serie-mensal.png)

{md(mensal.rename(columns={'consultas': 'consultas', 'absenteismo': 'absenteismo_%'}))}

## 3. Onde estão as faltas

### Por especialidade

{md(por_especialidade)}

![Por especialidade](graficos/absenteismo-especialidade.png)

**Leitura:** {pior} tem a maior taxa ({por_especialidade.iloc[0]['absenteismo_%']}%). Especialidades acima da meta são candidatas a lembrete reforçado.

### Por antecedência do agendamento

{md(por_antecedencia)}

![Por antecedência](graficos/absenteismo-antecedencia.png)

**Leitura:** consultas marcadas com 15 dias ou mais de antecedência faltam {por_antecedencia.loc['15+ dias', 'absenteismo_%']}%,
contra {por_antecedencia.loc['0-2 dias', 'absenteismo_%']}% nas marcadas com até 2 dias. Teste qui-quadrado: χ² = {qui2_ant:.1f}, p = {p_antecedencia:.2g}
({'diferença estatisticamente significativa' if p_antecedencia < 0.05 else 'sem evidência de diferença'} a 5%).

### Por confirmação de presença

{md(por_confirmacao)}

![Por confirmação](graficos/absenteismo-confirmacao.png)

**Leitura:** teste qui-quadrado χ² = {qui2:.1f}, p = {p_confirmacao:.2g}. A confirmação está associada a
{por_confirmacao.loc['Não confirmou', 'absenteismo_%'] - por_confirmacao.loc['Confirmou', 'absenteismo_%']:.1f} pontos percentuais a menos de faltas.
Isso justifica o pedido de confirmação que a plataforma já envia (associação, não prova causal: quem confirma pode ser um paciente mais organizado).

### Por dia da semana, faixa etária e canal

{md(por_dia)}

![Por dia da semana](graficos/absenteismo-dia-semana.png)

{md(por_faixa_etaria)}

{md(por_canal)}

## 4. Modelo de risco de falta (regressão logística)

| Item | Valor |
|---|---|
| Amostras de treino / teste | {modelo['amostras_treino']} / {modelo['amostras_teste']} |
| AUC no conjunto de teste | {modelo['auc_teste']} |
| Razão de chance: +7 dias de antecedência | {modelo['razoes_de_chance']['antecedencia_7_dias']} |
| Razão de chance: confirmou presença | {modelo['razoes_de_chance']['confirmou_presenca']} |
| Razão de chance: +10 anos de idade | {modelo['razoes_de_chance']['idade_10_anos']} |

**Leitura:** AUC de {modelo['auc_teste']} indica capacidade {'razoável' if modelo['auc_teste'] >= 0.65 else 'limitada'} de ordenar as consultas por risco.
O uso proposto é priorizar a quem a recepção liga antes da consulta, não negar atendimento.

## 5. Limitações

- Os dados são **sintéticos** (gerados por `scripts/gerar-dados-sinteticos.js` com semente fixa), com padrões inspirados
  em estudos de absenteísmo ambulatorial; os números ilustram o método, não a realidade de uma clínica específica.
- Linhas com erro são **rejeitadas**, não corrigidas por suposição; a taxa de rejeição fica visível acima.
- Idade ausente não é imputada nos indicadores; só no modelo (mediana), para não descartar a consulta.
- Associação não é causalidade: confirmar presença e faltar menos podem ter uma causa comum.

## 6. Recomendações

1. Ligar ou enviar lembrete extra para consultas com mais de 14 dias de antecedência que não foram confirmadas.
2. Acompanhar {pior} de perto: está acima do limite de alerta da API.
3. Oferecer as vagas liberadas por cancelamento para a lista de espera (funcionalidade já existente).
"""
    (SAIDA / "relatorio.md").write_text(relatorio, encoding="utf-8")
    print(f"Relatório: {SAIDA / 'relatorio.md'}")
    print(json.dumps(metricas, indent=2, ensure_ascii=False))

    if not conferencia_ok:
        print("ERRO: os indicadores calculados em Python não batem com os da API.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

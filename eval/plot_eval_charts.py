#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从评测结果 JSON 生成：消融三线表（LaTeX + Markdown）与柱状图（PDF + PNG）。

用法：python -X utf8 eval/plot_eval_charts.py
输出：project/eval/results/ablation-table.tex、ablation-table.md、charts/*.pdf|png
"""
import argparse
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

HERE = Path(__file__).resolve().parent
plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei"]
plt.rcParams.update({
    "axes.unicode_minus": False,
    "axes.spines.top": False,
    "axes.spines.right": False,
    "axes.axisbelow": True,
    "hatch.linewidth": 0.85,
    "pdf.fonttype": 42,
})

ROWS = [
    ("keyword", "关键词检索", "✓", "", ""),
    ("vector", "向量检索（RAG）", "", "✓", ""),
    ("graph", "知识图谱检索", "", "", "✓"),
    ("expand", "向量+图谱扩展", "", "✓", "✓"),
    ("rrf_vg", "向量+图谱 RRF 融合", "", "✓", "✓"),
    ("rrf_kvg", "关键词+向量+图谱 RRF", "✓", "✓", "✓"),
]
NAMES = {k: n for k, n, *_ in ROWS}

def pct(x): return f"{x:.2%}".replace("%", "").ljust(5) + ""

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--charts-only", action="store_true", help="保留既有结果表，仅重新绘图")
    args = parser.parse_args()
    r = json.loads((HERE / "results/retrieval-eval-results.json").read_text(encoding="utf-8"))
    bank = r["bank"]

    if args.charts_only:
        plot_charts(bank)
        return

    # ---- 三线表（Markdown） ----
    md = ["| 检索配置 | 关键词 | 向量RAG | 知识图谱 | Hit@1 | Hit@3 | Hit@5 | MRR | 同考点Recall@8 |",
          "|---|:-:|:-:|:-:|---:|---:|---:|---:|---:|"]
    for key, name, ck, cv, cg in ROWS:
        s = bank[key]
        md.append(f"| {name} | {ck or '—'} | {cv or '—'} | {cg or '—'} | "
                  f"{s['hit@1']:.2%} | {s['hit@3']:.2%} | {s['hit@5']:.2%} | "
                  f"{s['mrr']:.3f} | {s['topic_recall8']:.2%} |")
    md.append("")
    md.append(f"注：n={bank['vector']['n']} 条改述查询，题库 516 题；纯图谱检索有 "
              f"{bank['graph']['no_result']} 条查询未能链接到任何知识点（无结果）；"
              f"RRF 常数 k=60；加权 RRF（向量:图谱:关键词=2:1:4，phase1 调参）全集 Hit@1 63.64%、"
              f"但在 phase2 验证集上仅 38.10%，权重不可迁移，未纳入主表。")
    (HERE / "results/ablation-table.md").write_text("\n".join(md), encoding="utf-8")

    # ---- 三线表（LaTeX booktabs） ----
    tex = [r"""\begin{table}[H]
\centering
\caption{题库检索消融实验结果（n=88 条改述查询，题库 516 题）}
\begin{tabular}{lcccrrrrr}
\toprule
检索配置 & 关键词 & 向量RAG & 知识图谱 & Hit@1 & Hit@3 & Hit@5 & MRR & Recall@8 \\
\midrule"""]
    for key, name, ck, cv, cg in ROWS:
        s = bank[key]
        tex.append(f"{name} & {ck or '--'} & {cv or '--'} & {cg or '--'} & "
                   f"{s['hit@1']*100:.2f} & {s['hit@3']*100:.2f} & {s['hit@5']*100:.2f} & "
                   f"{s['mrr']:.3f} & {s['topic_recall8']*100:.2f} \\\\")
    tex.append(r"""\bottomrule
\end{tabular}
\begin{flushleft}
\small 注：Recall@8 为同考点召回（相关集=目标题∪图谱同知识点题目）；纯图谱检索有 13 条查询
无法链接任何知识点（无结果）；RRF 常数 $k{=}60$；加权 RRF（2:1:4，phase1 调参）全集
Hit@1 63.64\%、phase2 验证集仅 38.10\%，权重不可迁移，未纳入主表。
\end{flushleft}
\end{table}""")
    (HERE / "results/ablation-table.tex").write_text("\n".join(tex), encoding="utf-8")

    plot_charts(bank)
    print("\n".join(md))


def plot_charts(bank):
    edge = "#252525"
    # ---- 柱状图 1：Hit@1/3/5 分组柱状 ----
    keys = [k for k, *_ in ROWS]
    labels = [NAMES[k] for k in keys]
    x = range(len(keys))
    w = 0.26
    fig, ax = plt.subplots(figsize=(10.5, 4.6), dpi=200)
    for off, k, color, hatch in (
        (-w, 1, "#c1d5ef", "///"),
        (0, 3, "#d6eadb", "++"),
        (w, 5, "#f3d7ba", "*"),
    ):
        vals = [bank[m][f"hit@{k}"] * 100 for m in keys]
        bars = ax.bar(
            [i + off for i in x], vals, width=w, label=f"Hit@{k}",
            color=color, edgecolor=edge, linewidth=0.65, hatch=hatch,
        )
        ax.bar_label(bars, fmt="%.1f", fontsize=7.5, padding=1.5)
    ax.set_xticks(list(x))
    ax.set_xticklabels(labels, fontsize=9)
    ax.set_ylabel("命中率（%）")
    ax.set_ylim(0, 108)
    ax.set_title("题库检索消融：各配置 Hit@1 / Hit@3 / Hit@5（n=88，题库 516 题）", fontsize=11)
    ax.legend(loc="upper left", fontsize=9, ncol=3, handlelength=2.6, frameon=True)
    ax.grid(axis="y", linestyle="--", alpha=0.35)
    fig.tight_layout()
    charts = HERE / "results/charts"
    charts.mkdir(parents=True, exist_ok=True)
    fig.savefig(charts / "ablation-hit.pdf")
    fig.savefig(charts / "ablation-hit.png", dpi=350)
    plt.close(fig)

    # ---- 柱状图 2：MRR 与 同考点Recall@8 ----
    fig, axes = plt.subplots(1, 2, figsize=(10.5, 4.2), dpi=200)
    for ax, metric, title, fmt in ((axes[0], "mrr", "MRR（平均倒数排名）", "%.3f"),
                                   (axes[1], "topic_recall8", "同考点 Recall@8（相关题召回）", "%.1f%%")):
        scale = 100 if metric == "topic_recall8" else 1
        vals = [bank[m][metric] * scale for m in keys]
        colors = ["#ececec" if m in ("keyword", "graph") else "#c1d5ef" for m in keys]
        colors[keys.index("expand")] = "#f3d7ba"
        bars = ax.bar(range(len(keys)), vals, color=colors, edgecolor=edge, linewidth=0.65)
        for bar, hatch in zip(bars, ("//", "..", "\\\\", "*", "++", "oo")):
            bar.set_hatch(hatch)
        ax.bar_label(bars, fmt=fmt, fontsize=8.5, padding=2)
        ax.set_xticks(range(len(keys)))
        ax.set_xticklabels(labels, fontsize=8, rotation=18, ha="right")
        ax.set_title(title, fontsize=10.5)
        ax.set_ylim(0, max(vals) * 1.18)
        ax.grid(axis="y", linestyle="--", alpha=0.35)
    fig.suptitle("题库检索消融：排序质量与同考点召回（星纹为最终采用配置）", fontsize=11)
    fig.tight_layout(rect=(0, 0, 1, 0.94))
    fig.savefig(charts / "ablation-mrr-recall.pdf")
    fig.savefig(charts / "ablation-mrr-recall.png", dpi=350)
    plt.close(fig)

    print("已生成两组柱状图（PDF、PNG）。")

if __name__ == "__main__":
    main()

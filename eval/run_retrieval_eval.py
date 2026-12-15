#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""映答双源检索评测：关键词 / 向量RAG / 知识图谱 / 图谱扩展 / RRF融合 消融套件。

用法（本机四容器与后端 8002 均已启动、已建图时执行）：
    python -X utf8 eval/run_retrieval_eval.py --refresh

方法与来源（全部真实接口或全库导出，无离线复算；所有请求目标均为本机固定地址）：
  keyword     NFKC 归一化关键词 LIKE（题干+参考答案），命中数降序、同分按 id 升序（强基线）
  keyword_raw 同上但不做归一化（模拟产品现状的字面检索）
  vector      题库向量检索（RediSearch HNSW，/question-bank/search top-8）
  graph       纯图谱检索（/knowledge-graph/graph-search：词面实体链接→TESTS）
  expand      图谱扩展（/knowledge-graph/expand-search：向量种子+同知识点追加，对照法）
  rrf_vg      RRF 融合（/knowledge-graph/rrf-search：向量+图谱，k=60）
  rrf_kvg     RRF 三路融合（客户端对 关键词/向量/图谱 三份排名列表按 k=60 融合）

指标：Hit@1/3/5、MRR、同考点 Recall@8（relevant=目标题∪图谱同知识点题）。
"""
import argparse
import json
import subprocess
import sys
import unicodedata
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
COURSE_ROOT = HERE.parents[1]
MYSQL_CONTAINER = "lqx-ai-meeting-mysql-1"
MYSQL_DB = "ai_meeting_lqx"
RRF_K = 60

def norm(s: str) -> str:
    return unicodedata.normalize("NFKC", s)

def load_tokens(path: Path) -> dict:
    if not path.exists():
        sys.exit(f"缺少令牌文件 {path}，请先登录生成")
    return json.loads(path.read_text(encoding="utf-8"))

def export_tsvs(workdir: Path, refresh: bool = False) -> tuple[Path, Path]:
    """从 MySQL 导出题库与知识块，供关键词基线使用。"""
    workdir.mkdir(parents=True, exist_ok=True)
    bank = workdir / "question_bank.tsv"
    chunks = workdir / "chunks.tsv"
    def dump(sql: str, out: Path):
        inner = ("mysql -uroot -p\"$MYSQL_ROOT_PASSWORD\" --default-character-set=utf8mb4 "
                 f"-N -B {MYSQL_DB} -e \"{sql}\"")
        r = subprocess.run(["docker", "exec", MYSQL_CONTAINER, "sh", "-c", inner], capture_output=True)
        if r.returncode != 0:
            sys.exit(f"MySQL 导出失败: {r.stderr.decode('utf-8', 'ignore')[:300]}")
        out.write_bytes(r.stdout)
    if refresh or not bank.exists():
        dump("SELECT id,question_text,reference_answer FROM question_bank "
             "WHERE del_flag=0 AND status=1;", bank)
    if refresh or not chunks.exists():
        dump("SELECT id,document_id,REPLACE(content,'\\t',' ') FROM knowledge_chunk "
             "WHERE del_flag=0 AND document_id IN "
             "(SELECT id FROM knowledge_document WHERE del_flag=0 AND library_id=5);", chunks)
    return bank, chunks

def load_bank(path: Path) -> list[dict]:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        f = line.split("\t")
        if len(f) >= 3:
            rows.append({"id": int(f[0]), "raw": f[1] + "\n" + f[2], "text": norm(f[1] + "\n" + f[2])})
    return rows

def load_chunks(path: Path) -> list[dict]:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        f = line.split("\t")
        if len(f) >= 3:
            rows.append({"id": int(f[0]), "doc": int(f[1]), "raw": f[2], "text": norm(f[2])})
    return rows

# ---------- 检索源：排名列表（目标均为本机固定接口，字面量 URL） ----------

def vector_bank_ids(token: str, query: str, topk: int) -> list[int]:
    r = requests.get("http://127.0.0.1:8002/api/xunzhi/v1/interview/question-bank/search",
                     params={"query": query, "topK": topk},
                     headers={"Authorization": "Bearer " + token}, timeout=60)
    r.raise_for_status()
    return [h["id"] for h in r.json()["data"]]

def graph_ids(token: str, query: str, topk: int) -> list[int]:
    r = requests.get("http://127.0.0.1:8002/api/xunzhi/v1/interview/knowledge-graph/graph-search",
                     params={"query": query, "topK": topk},
                     headers={"Authorization": "Bearer " + token}, timeout=60)
    r.raise_for_status()
    return [h["id"] for h in r.json()["data"]]

def expand_ids(token: str, query: str, topk: int) -> list[int]:
    r = requests.get("http://127.0.0.1:8002/api/xunzhi/v1/interview/knowledge-graph/expand-search",
                     params={"query": query, "topK": topk, "seedCount": 3},
                     headers={"Authorization": "Bearer " + token}, timeout=60)
    r.raise_for_status()
    return [h["id"] for h in r.json()["data"]]

def rrf_ids(token: str, query: str, topk: int) -> list[int]:
    r = requests.get("http://127.0.0.1:8002/api/xunzhi/v1/interview/knowledge-graph/rrf-search",
                     params={"query": query, "topK": topk},
                     headers={"Authorization": "Bearer " + token}, timeout=60)
    r.raise_for_status()
    return [h["id"] for h in r.json()["data"]]

def knowledge_hits(token: str, query: str, topk: int) -> list[dict]:
    r = requests.get("http://127.0.0.1:8002/api/xunzhi/v1/interview/knowledge/search",
                     params={"query": query, "topK": topk, "libraryId": 5},
                     headers={"Authorization": "Bearer " + token}, timeout=60)
    r.raise_for_status()
    return r.json()["data"]

def keyword_list(items: list[dict], keywords: list[str], raw: bool = False) -> list[int]:
    scored = []
    for it in items:
        text = it["raw"] if raw else it["text"]
        hits = sum(1 for k in keywords if (k if raw else norm(k)) in text)
        if hits > 0:
            scored.append((hits, it["id"]))
    scored.sort(key=lambda t: (-t[0], t[1]))
    return [i for _, i in scored]

def keyword_doc_rank(chunk_rows: list[dict], keywords: list[str], relevant: set, raw: bool = False):
    scored = []
    for it in chunk_rows:
        text = it["raw"] if raw else it["text"]
        hits = sum(1 for k in keywords if (k if raw else norm(k)) in text)
        if hits > 0:
            scored.append((hits, it))
    scored.sort(key=lambda t: (-t[0], t[1]["id"]))
    seen, pos = set(), 0
    for hits, it in scored:
        if it["doc"] not in seen:
            seen.add(it["doc"])
            pos += 1
            if it["doc"] in relevant:
                return pos, hits
    return None, 0

def rrf_fuse(lists: list[list[int]], k: int = RRF_K) -> list[int]:
    scores, best = {}, {}
    for lst in lists:
        for i, qid in enumerate(lst):
            scores[qid] = scores.get(qid, 0.0) + 1.0 / (k + i + 1)
            best[qid] = min(best.get(qid, i + 1), i + 1)
    return sorted(scores, key=lambda q: (-scores[q], best[q]))

# ---------- 指标 ----------

def topic_recall(retrieved: list, target: int, siblings: list, k: int = 8) -> float:
    relevant = set(siblings) | {target}
    if not relevant:
        return 1.0
    return len(set(retrieved[:k]) & relevant) / len(relevant)

def summarize(details: list[dict]) -> dict:
    n = len(details)
    out = {"n": n, "no_result": sum(1 for d in details if not d["retrieved"])}
    for k in (1, 3, 5):
        out[f"hit@{k}"] = round(sum(1 for d in details if d["rank"] is not None and d["rank"] <= k) / n, 4)
    rr = [1.0 / d["rank"] for d in details if d["rank"] is not None]
    out["mrr"] = round(sum(rr) / n, 4)
    out["topic_recall8"] = round(sum(d["topic_recall8"] for d in details) / n, 4)
    return out

def summarize2(details: list[dict]) -> dict:
    n = len(details)
    out = {"n": n}
    for k in (1, 3, 5, 8):
        out[f"hit@{k}"] = round(sum(1 for d in details if d["rank"] is not None and d["rank"] <= k) / n, 4)
    rr = [1.0 / d["rank"] for d in details if d["rank"] is not None]
    out["mrr"] = round(sum(rr) / n, 4)
    scores = [d["score"] for d in details if d.get("score") is not None]
    if scores:
        out["mean_target_score"] = round(sum(scores) / len(scores), 4)
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", default=str(HERE / "retrieval-eval-dataset.json"))
    ap.add_argument("--workdir", default=str(COURSE_ROOT / ".local" / "graph-eval"))
    ap.add_argument("--topk", type=int, default=8)
    ap.add_argument("--out", default=str(HERE / "results"))
    ap.add_argument("--refresh", action="store_true", help="强制重导题库/知识块 TSV")
    args = ap.parse_args()

    data = json.loads(Path(args.dataset).read_text(encoding="utf-8"))
    workdir = Path(args.workdir)
    tokens = load_tokens(workdir / "tokens.json")
    bank_tsv, chunk_tsv = export_tsvs(workdir, refresh=args.refresh)
    bank_rows = load_bank(bank_tsv)
    chunk_rows = load_chunks(chunk_tsv)
    print(f"题库 {len(bank_rows)} 题在库，知识块 {len(chunk_rows)} 条在库")

    # 图谱同知识点兄弟题（Cypher 直查，完整集合）
    sib_path = workdir / "graph-siblings.json"
    if not sib_path.exists():
        inner = ('/var/lib/neo4j/bin/cypher-shell -u neo4j -p "${NEO4J_AUTH#*/}" '
                 '"MATCH (q:Question)-[:TESTS]->(kp:KnowledgePoint)<-[:TESTS]-(sib:Question) '
                 'WHERE sib.id <> q.id RETURN q.id AS q, collect(DISTINCT sib.id) AS sibs" --format plain')
        r = subprocess.run(["docker", "exec", "lqx-ai-meeting-neo4j-1", "bash", "-c", inner], capture_output=True)
        sib = {}
        for line in r.stdout.decode("utf-8", "ignore").splitlines():
            idx = line.find(", [")
            if idx < 0:
                continue
            q = line[:idx].strip().strip('"')
            raw = line[idx + 3:].rstrip().rstrip("]")
            ids = [int(x.strip()) for x in raw.split(",") if x.strip().isdigit()]
            if q.isdigit() and ids:
                sib[int(q)] = ids
        sib_path.write_text(json.dumps(sib), encoding="utf-8")
    siblings = {int(k): v for k, v in json.loads(sib_path.read_text(encoding="utf-8")).items()}

    methods = ["keyword_raw", "keyword", "vector", "graph", "expand", "rrf_vg", "rrf_kvg"]
    bank = {m: [] for m in methods}
    for q in data["bank"]:
        sib = siblings.get(q["qid"], [])
        rows = {
            "keyword_raw": keyword_list(bank_rows, q["keywords"], raw=True),
            "keyword": keyword_list(bank_rows, q["keywords"]),
            "vector": vector_bank_ids(tokens["demo"], q["query"], args.topk),
            "graph": graph_ids(tokens["demo"], q["query"], args.topk),
            "expand": expand_ids(tokens["demo"], q["query"], args.topk),
            "rrf_vg": rrf_ids(tokens["demo"], q["query"], args.topk),
        }
        rows["rrf_kvg"] = rrf_fuse([rows["keyword"], rows["vector"], rows["graph"]])
        line = f"[bank {q['qid']:>3}]"
        for m in methods:
            ids = rows[m]
            rank = ids.index(q["qid"]) + 1 if q["qid"] in ids else None
            bank[m].append({"qid": q["qid"], "query": q["query"], "rank": rank, "retrieved": ids,
                            "topic_recall8": topic_recall(ids, q["qid"], sib)})
            line += f" {m.split('_')[0][:3]}{'x' if rank is None else rank}"
        print(line, flush=True)

    kb_kw, kb_kwr, kb_vec = [], [], []
    for q in data["knowledge"]:
        rel = set(q["relevantDocs"])
        rk, hk = keyword_doc_rank(chunk_rows, q["keywords"], rel)
        rkr, _ = keyword_doc_rank(chunk_rows, q["keywords"], rel, raw=True)
        hits = knowledge_hits(tokens["admin"], q["query"], args.topk)
        ids = [h["documentId"] for h in hits]
        seen, pos, rv = set(), 0, None
        for d in ids:
            if d not in seen:
                seen.add(d)
                pos += 1
                if d in rel:
                    rv = pos
                    break
        score = next((h["score"] for h in hits if h["documentId"] in rel), None)
        kb_kw.append({"query": q["query"], "rank": rk, "kw_hits": hk})
        kb_kwr.append({"query": q["query"], "rank": rkr})
        kb_vec.append({"query": q["query"], "rank": rv, "score": score, "top8": ids})

    result = {
        "meta": {"date": data["meta"]["date"], "topk": args.topk, "rrf_k": RRF_K,
                 "bankN": len(data["bank"]), "knowledgeN": len(data["knowledge"]),
                 "bankSize": len(bank_rows), "knowledgeChunks": len(chunk_rows)},
        "bank": {m: summarize(bank[m]) for m in methods},
        "knowledge": {"keyword_raw": summarize2(kb_kwr), "keyword": summarize2(kb_kw),
                      "vector": summarize2(kb_vec)},
        "details": {"bank": bank, "knowledge": {"keyword": kb_kw, "keyword_raw": kb_kwr, "vector": kb_vec}},
    }
    outdir = Path(args.out)
    outdir.mkdir(parents=True, exist_ok=True)
    outfile = outdir / "retrieval-eval-results.json"
    outfile.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    print("\n==== 题库消融汇总（n=%d，题库 %d 题）====" % (len(data["bank"]), len(bank_rows)))
    print(f"{'方法':<12}{'Hit@1':>8}{'Hit@3':>8}{'Hit@5':>8}{'MRR':>8}{'Recall@8':>10}{'无结果':>7}")
    for m in methods:
        s = result["bank"][m]
        print(f"{m:<12}{s['hit@1']:>8.2%}{s['hit@3']:>8.2%}{s['hit@5']:>8.2%}"
              f"{s['mrr']:>8.3f}{s['topic_recall8']:>10.2%}{s['no_result']:>7}")
    print("\n==== 知识库（文档级，n=%d）====" % len(data["knowledge"]))
    for m in ("keyword_raw", "keyword", "vector"):
        s = result["knowledge"][m]
        print(f"{m:<12}{s['hit@1']:>8.2%}{s['hit@3']:>8.2%}{s['hit@5']:>8.2%}{s['mrr']:>8.3f}")
    print(f"\n结果已写入 {outfile}")

if __name__ == "__main__":
    main()

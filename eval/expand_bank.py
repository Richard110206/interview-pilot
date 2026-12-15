#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""题库联网扩充驱动：调用既有 POST /question-bank/expand 管道，按岗位/技能配额批量扩题。

用法：python eval/expand_bank.py [--dry-run]
需要：后端已启动、.local/graph-eval/tokens.json 内有有效令牌。
每次调用 = 1 次 DeepSeek Search + 1 次编题 + 自动向量化；查重由服务端完成。
"""
import argparse
import json
import sys
import time
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
COURSE_ROOT = HERE.parents[1]
API = "http://127.0.0.1:8002/api/xunzhi/v1"

# 目标：136 → ~506。配额 = 每岗位技能标签的新增题数（每次调用最多 10 题）
PLAN = [
    ("Java后端", [("并发", 30), ("MySQL", 20), ("Redis", 20), ("Spring", 20), ("JVM", 10), ("网络", 10), ("集合", 10)]),
    ("C++开发", [("C++基础", 30), ("内存与RAII", 20), ("C++并发", 10)]),
    ("Go后端", [("Go基础", 20), ("Go并发", 10), ("Go运行时", 10), ("Go框架", 10)]),
    ("前端开发", [("JavaScript", 20), ("Vue", 15), ("浏览器与性能", 15), ("HTML与CSS", 10)]),
    ("测试开发", [("测试策略", 15), ("用例设计", 15), ("接口测试", 10), ("自动化测试", 10)]),
    ("算法与NLP", [("Transformer", 10), ("预训练模型", 5), ("分词", 5), ("序列标注", 5), ("模型评估", 5)]),
]

def bank_count(tok: str) -> int:
    m = requests.get(f"{API}/interview/question-bank/skill-tags",
                     headers={"Authorization": "Bearer " + tok}, timeout=30).json()
    data = m.get("data")
    return sum(data.values()) if isinstance(data, dict) else -1

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    tokens = json.loads((COURSE_ROOT / ".local/graph-eval/tokens.json").read_text(encoding="utf-8"))
    tok = tokens["admin"]  # /expand 在服务层要求管理员权限
    h = {"Authorization": "Bearer " + tok}

    total_quota = sum(n for _, tags in PLAN for _, n in tags)
    print(f"配额合计 {total_quota} 题，当前题库 {bank_count(tok)} 题", flush=True)
    if args.dry_run:
        for cat, tags in PLAN:
            print(" ", cat, tags)
        return

    log_path = COURSE_ROOT / ".local/graph-eval/expand-log.jsonl"
    done = {}
    if log_path.exists():
        for line in log_path.read_text(encoding="utf-8").splitlines():
            try:
                rec = json.loads(line)
                done[(rec["category"], rec["skillTag"])] = done.get((rec["category"], rec["skillTag"]), 0) + rec["inserted"]
            except Exception:
                pass
    with log_path.open("a", encoding="utf-8") as log:
        for category, tags in PLAN:
            for skill, quota in tags:
                already = done.get((category, skill), 0)
                remaining = quota - already
                while remaining > 0:
                    batch = min(5, remaining)  # 小批次降低截断与限流风险（服务端 max_tokens 已放宽到 8192）
                    payload = {"category": category, "skillTag": skill, "count": batch}
                    rec = None
                    for attempt in range(3):
                        try:
                            r = requests.post(f"{API}/interview/question-bank/expand", json=payload,
                                              headers=h, timeout=300)
                            body = r.json()
                            res = body.get("data")
                            if r.status_code == 200 and isinstance(res, dict):
                                rec = {"category": category, "skillTag": skill, "count": batch,
                                       **{k: res.get(k) for k in ("searched", "generated", "inserted",
                                                                   "skippedDuplicate", "skippedInvalid")},
                                       "note": res.get("note"), "http": r.status_code}
                                break
                            rec = {"category": category, "skillTag": skill, "count": batch,
                                   "http": r.status_code, "code": body.get("code"),
                                   "message": body.get("message"), "attempt": attempt + 1}
                        except Exception as e:
                            rec = {"category": category, "skillTag": skill, "count": batch,
                                   "error": str(e)[:200], "attempt": attempt + 1}
                        time.sleep(8)  # 服务端用户级限流 15 req/s，失败重试前留足间隔
                    log.write(json.dumps(rec, ensure_ascii=False) + "\n")
                    log.flush()
                    print(json.dumps(rec, ensure_ascii=False), flush=True)
                    if rec.get("inserted") is None:
                        break  # 连续三次无效响应，放弃该技能标签，继续下一个
                    got = rec.get("inserted") or 0
                    dups = rec.get("skippedDuplicate") or 0
                    # 重复跳过说明题源趋饱和，只按插入量推进，重复>生成一半时提前结束该标签
                    remaining -= max(got + dups, min(batch, got + 1))
                    time.sleep(2)
    print(f"扩充调用完成，当前题库 {bank_count(tok)} 题", flush=True)

if __name__ == "__main__":
    main()

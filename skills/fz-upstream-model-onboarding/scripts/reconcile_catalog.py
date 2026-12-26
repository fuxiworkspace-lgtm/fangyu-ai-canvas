#!/usr/bin/env python3
"""Reconcile one upstream key group's catalog against a CSV disposition report."""

import argparse
import csv
import json
import sys
from pathlib import Path


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def exact_ids(values, label):
    if not isinstance(values, list):
        raise ValueError(f"{label}需要 JSON 数组")
    ids = set()
    for value in values:
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"{label}含空值或非字符串 ID")
        if value in ids:
            raise ValueError(f"{label}重复 ID：{value!r}；请核对分页或分组")
        ids.add(value)
    return ids


def read_catalog(path):
    document = read_json(path)
    models = document.get("data") if isinstance(document, dict) else None
    if not isinstance(models, list) or not all(isinstance(item, dict) for item in models):
        raise ValueError("目录需要 data 数组，每项应含原始 id")
    if document.get("error") is not None or document.get("success") is False or document.get("code", 0) != 0:
        raise ValueError("上游返回业务错误，请使用成功读取的完整目录")
    if document.get("complete") is False or any(document.get(field) for field in (
        "has_more", "hasMore", "next", "next_page", "nextPageToken", "next_cursor",
    )):
        raise ValueError("该文件仍有后续页，请合并完整目录后再核对")
    if document.get("pagination") is not None:
        raise ValueError("请先按上游分页协议确认已读取全部页面，再导出完整快照")
    ids = exact_ids([item.get("id") for item in models], "上游目录")
    total = document.get("total")
    if total is not None and (type(total) is not int or total != len(ids)):
        raise ValueError("上游声明的总数与快照中的精确型号数量不一致")
    return ids


def read_report(path):
    ids = []
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream)
        required = {"model_id", "decision", "evidence"}
        if not required.issubset(rows.fieldnames or ()):
            raise ValueError("CSV 缺少必需列 model_id、decision 或 evidence")
        for row in rows:
            if None in row or not all((row.get(field) or "").strip() for field in required):
                raise ValueError(f"CSV 第 {rows.line_num} 行列数有误或缺少型号、结论、依据")
            ids.append(row["model_id"])
    return exact_ids(ids, "本批记录")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("catalog", type=Path, help="单一 Key 分组的完整目录快照")
    parser.add_argument("report", type=Path, help="每个本次目标型号一行的结果 CSV")
    parser.add_argument("--selected", type=Path, help="可选：指定型号的 JSON 字符串数组")
    args = parser.parse_args()
    try:
        catalog = read_catalog(args.catalog)
        targets = exact_ids(read_json(args.selected), "指定清单") if args.selected else catalog
        report = read_report(args.report)
    except (OSError, ValueError, csv.Error) as error:
        parser.exit(2, f"输入错误：{error}\n")

    differences = {
        "指定型号在本 Key 目录中缺失": targets - catalog,
        "本批尚无结论": targets - report,
        "本批范围外的记录": report - targets,
    }
    print(f"目录 {len(catalog)} 个，本批目标 {len(targets)} 个，已记录 {len(report)} 个。")
    for label, names in differences.items():
        if names:
            print(f"{label}：{json.dumps(sorted(names), ensure_ascii=False)}")
    if not targets:
        print("本批目标为空，需核对目录或选择范围。")
    return int(not targets or any(differences.values()))


if __name__ == "__main__":
    sys.exit(main())

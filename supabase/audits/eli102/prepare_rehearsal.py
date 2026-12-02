"""Generate private fixture data from the approved ledger for a disposable database."""

import argparse
import csv
from hashlib import md5
import json
from pathlib import Path
from uuid import UUID
from zipfile import ZipFile

from prepare_bundle import prepare


def fixture(archive_path):
    prepare(archive_path)
    with ZipFile(archive_path) as archive:
        ledger = json.loads(archive.read("decisiones_v6.json"))
    topics = {}
    concepts = {}
    questions = []
    for row in ledger["decisions"]:
        topic_id = row["topic_id"]
        topics[topic_id] = {"id": topic_id, "number": row["topic"], "title": f"T{row['topic']:02d}"}
        for mapping in row["baseline_mappings"]:
            concepts[mapping["code"]] = {
                "id": mapping["id"], "code": mapping["code"], "topic_id": topic_id,
            }
        questions.append({
            "id": row["id"], "code": row["code"], "topic_id": topic_id, "subtopic_id": row["subtopic_id"],
            "fields": row["baseline"], "mappings": row["baseline_mappings"],
        })
    for code, capacity in ledger["concept_coverage"].items():
        if code not in concepts:
            topic_number = int(code.split("-")[1][1:])
            topic_id = next(topic["id"] for topic in topics.values() if topic["number"] == topic_number)
            concepts[code] = {"id": str(UUID(md5(code.encode(), usedforsecurity=False).hexdigest())),
                              "code": code, "topic_id": topic_id}
        concepts[code]["source_status"] = capacity["source_status"]
        concepts[code]["source_ceiling"] = capacity["source_ceiling"]
    return {"topics": list(topics.values()), "concepts": list(concepts.values()), "questions": questions}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with args.output.open("x", encoding="utf-8", newline="") as output:
        csv.writer(output).writerow([json.dumps(fixture(args.archive), ensure_ascii=False, separators=(",", ":"))])


if __name__ == "__main__":
    main()

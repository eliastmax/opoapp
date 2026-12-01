"""Convert the approved private archive into one CSV row for psql COPY."""

import argparse
from collections import Counter
import csv
from hashlib import md5, sha256
import json
from pathlib import Path
from zipfile import ZipFile

APPROVED_ARCHIVE_SHA256 = "a08856e24af879b5b0c873397b1c3ed00a0afaa52a53e76ce847b9397cd97a60"
AUXILIAR = "00000000-0000-4000-8000-000000000001"
STRATEGIES = {
    "in_place_only_if_no_exposure_at_release": "eli45",
    "new_identity_retire_old": "version",
    "retire_only": "retire",
}


def mappings(rows):
    return [{"id": row["id"], "role": row["role"]} for row in sorted(rows, key=lambda row: row["id"])]


def primary(rows):
    (concept_id,) = (row["id"] for row in rows if row["role"] == "primary")
    return concept_id


def coverage(rows):
    counts = Counter(
        (row["topic_id"], primary(row["mappings"]), row["item"]["level"]) for row in rows
    )
    return [
        {"topic": topic, "concept": concept, "level": level, "total": total}
        for (topic, concept, level), total in sorted(counts.items())
    ]


def prepare(archive_path, reconciliations=None):
    if sha256(archive_path.read_bytes()).hexdigest() != APPROVED_ARCHIVE_SHA256:
        raise ValueError("This archive does not match the approved ELI-102 archive SHA-256.")
    with ZipFile(archive_path) as archive:
        ledger = json.loads(archive.read("decisiones_v6.json"))
        interventions = json.loads(archive.read("cambios_v6.json"))
        final_bank = json.loads(archive.read("banco_v6_propuesto.json"))
        eli45 = [
            json.loads(archive.read(name))
            for name in sorted(archive.namelist())
            if name.startswith("preflight_eli45/") and name.endswith(".json")
        ]
    originals = {row["code"]: row for row in ledger["decisions"]}
    if ledger["opposition_id"] != AUXILIAR or (
        len(originals), len(interventions), len(final_bank), sum(len(pkg["changes"]) for pkg in eli45)
    ) != (4437, 881, 4436, 51):
        raise ValueError("The archive does not match the approved ELI-102 scope and counts.")
    baseline = "".join(
        f"{row['id']}:{code}:{row['topic_id']}:{primary(row['baseline_mappings'])}|"
        for code, row in sorted(originals.items())
    ).removesuffix("|")
    pending = dict(reconciliations or {})
    changes = []
    for row in interventions:
        plan = row["release_plan"]
        strategy = STRATEGIES[plan["strategy"]]
        change = {
            "id": row["id"],
            "code": row["code"],
            "topic_id": row["topic_id"],
            "subtopic_id": row["subtopic_id"],
            "strategy": strategy,
            "before": row["baseline"],
            "before_mappings": mappings(row["baseline_mappings"]),
        }
        if strategy == "retire":
            change["redirect_id"] = originals["SMS-T02-0110"]["id"]
        else:
            change.update({
                "successor_id": plan["fallback_new_uuid"],
                "successor_code": plan.get("proposed_successor_code") or f"{row['code']}-V6",
                "after": {key: row["candidate"][key] for key in row["baseline"]},
                "after_mappings": mappings(row.get("candidate_mappings") or row["baseline_mappings"]),
            })
        historical = row.get("historical_assessment", {})
        if "old_item_valid_answer_letters_in_catalog_order" in historical:
            change["valid_answers"] = historical["old_item_valid_answer_letters_in_catalog_order"]
            change["proof"] = f"ELI-102/decisiones_v6.json/{row['code']}/historical_assessment"
        if plan["evidence_review"] != "retain":
            change["baseline_grades"] = row["exposure_reconciliation"]["grades_by_option_and_correctness"]
            reviewed = pending.pop(row["code"], None)
            if reviewed is not None:
                if "valid_answers" in change:
                    raise ValueError(f"{row['code']} already has an approved adjudication.")
                proof = reviewed["proof"].strip()
                grades = reviewed["grades"]
                allowed_buckets = {f"{letter}:{grade}" for letter in "ABCD" for grade in ("true", "false")}
                if not proof or set(grades) - allowed_buckets or any(
                    type(total) is not int or total < 1 for total in grades.values()
                ):
                    raise ValueError(f"Unverified or malformed evidence disposition for {row['code']}.")
                change.update({"reviewed_grades": grades, "review_reference": proof})
                if "valid_answers" in reviewed:
                    letters = reviewed["valid_answers"]
                    if not isinstance(letters, list) or set(letters) - set("ABCD"):
                        raise ValueError(f"Invalid original catalog answer letters for {row['code']}.")
                    change.update({"valid_answers": letters, "proof": proof})
        changes.append(change)
    if pending:
        raise ValueError(f"Evidence disposition outside the approved review scope: {', '.join(sorted(pending))}.")
    if Counter(row["strategy"] for row in changes) != {"version": 829, "eli45": 51, "retire": 1}:
        raise ValueError("The release strategies differ from the approved ELI-102 counts.")
    return {
        "release": "ELI-102",
        "opposition_id": AUXILIAR,
        "archive_sha256": APPROVED_ARCHIVE_SHA256,
        "before_identity": md5(baseline.encode(), usedforsecurity=False).hexdigest(),
        "before_coverage": coverage([
            {"topic_id": row["topic_id"], "item": row["baseline"], "mappings": row["baseline_mappings"]}
            for row in originals.values()
        ]),
        "after_coverage": coverage(final_bank),
        "eli45": eli45,
        "changes": changes,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--reconciliation", type=Path, help="private, approved disposition of new graded evidence")
    args = parser.parse_args()
    reconciliations = json.loads(args.reconciliation.read_text()) if args.reconciliation else None
    bundle = prepare(args.archive, reconciliations)
    with args.output.open("x", encoding="utf-8", newline="") as output:
        csv.writer(output).writerow([json.dumps(bundle, ensure_ascii=False, separators=(",", ":"))])


if __name__ == "__main__":
    main()

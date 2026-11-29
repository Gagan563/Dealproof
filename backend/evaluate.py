"""Deterministic keyless evaluation of extraction only (not speech recognition). Reuses the app's own extract/questions/money."""
import json
from datetime import datetime, timezone
from pathlib import Path

METRICS = ["product", "quantity", "unit_price", "missing_fields", "conflict_detection", "arithmetic", "exact_match"]


def run():
    import app as A
    cases = json.loads(Path(__file__).with_name("eval_cases.json").read_text(encoding="utf-8"))
    per, fails = {}, []
    for c in cases:
        f, ev, hint = A.extract(c["text"])
        q, e = A.questions(f, hint), c["expect"]
        r = {"product": f.get("product") == e["product"], "quantity": f.get("qty") == e["qty"],
             "unit_price": f.get("price") == e["price"],
             "missing_fields": sorted(x["k"] for x in q if not x.get("conflict")) == sorted(e["missing"]),
             "conflict_detection": any(x.get("conflict") for x in q) == e["conflict"],
             "arithmetic": (A.money(f) or {}).get("goods") == e["goods"]}
        r["exact_match"] = all(r.values())
        for key in (c["lang"], "_all"):
            row = per.setdefault(key, {"cases": 0, **{m: 0 for m in METRICS}})
            row["cases"] += 1
            for m in METRICS:
                row[m] += int(r[m])
        if not r["exact_match"]:
            fails.append({"id": c["id"], "failed": [m for m in METRICS[:-1] if not r[m]]})
    overall = per.pop("_all")
    return {"mode": "keyless", "cases": len(cases), "timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "per_language": per, "overall": overall, "failures": fails, "live_llm": "not run",
            "not_measured": ["speech recognition accuracy", "correction handling", "evidence validation", "latency"],
            "note": "Extraction only, on development cases written by the team (not real merchant speech). Results describe these cases only."}

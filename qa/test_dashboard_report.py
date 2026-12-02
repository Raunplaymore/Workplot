"""Dashboard decisions must match the current gate even when later reads fail."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".agents/skills/workplot/scripts"))
from dashboard_report import collect


class DashboardDecisionTest(unittest.TestCase):
    def test_distinguishes_decisions_without_counting_quota_or_unreadable_gates(self):
        document = {"kind": "review"}
        views = {
            "document": ("waiting", document, None),
            "handoff": ("waiting", {**document, "startNextSession": True}, None),
            "answer": ("waiting", {"kind": "question"}, None),
            "form": ("waiting", {"kind": "question", "form": {"index": 0}}, None),
            "later": ("waiting", document, 1000),
            "advanced": ("completed", None, None),
            "unreadable": None,
        }

        def get(path, plain=False):
            if path == "/runs":
                return [dict(id=rid, name=rid, workflowId="flow", workflowVersion=1, status="waiting")
                        for rid in views]
            if path.endswith("/view"):
                snapshot = views[path.split("/")[2]]
                if snapshot is None:
                    raise ValueError("unavailable")
                status, gate, retry = snapshot
                return {"summary": {"status": status}, "gate": gate, "quotaRetryAt": retry,
                        "results": ["brief.md", "final.md"], "stepId": "same-title"}
            # A document or definition can become unavailable after the gate was read.
            raise ValueError("unavailable")

        report = collect(get)
        self.assertEqual(report["waiting_counts"], dict(
            document_review=1, next_session_review=1, question=1, form=1, quota=1, unconfirmed=1))
        items = {r["workflow"]: r for r in report["runs"]}
        for rid, kind in (("document", "document_review"), ("handoff", "next_session_review")):
            decision = items[rid]["decision"]
            self.assertEqual(decision["kind"], kind)
            self.assertEqual(decision["document"], "final.md")
            self.assertTrue(decision["url"].endswith(f"#/inbox/{rid}/review"))
        self.assertNotEqual(items["document"]["decision"]["on_approval"],
                            items["handoff"]["decision"]["on_approval"])
        for rid in ("later", "advanced", "unreadable"):
            self.assertNotIn("decision", items[rid])


if __name__ == "__main__":
    unittest.main()

"""Check metered CLI usage without querying a live account."""
import runpy
import unittest
from pathlib import Path

usage = runpy.run_path(str(Path(__file__).resolve().parents[1] / "src-tauri/src/agent_usage.py"))


class CreditUsage(unittest.TestCase):
    def test_codex_reports_measured_usage_with_numeric_or_string_amounts(self):
        for used, limit in [(25, 100), ("25", "100")]:
            reading = usage["codex_limits"]({"rateLimits": {"individualLimit": {"used": used, "limit": limit}}})
            self.assertEqual(reading["monthlyCreditLimit"], {"used": 25, "limit": 100, "remainingPercent": 75, "resetsAt": None})
        balance_only = {"credits": {"hasCredits": True, "unlimited": False, "balance": "25"}}
        self.assertIsNone(usage["codex_limits"]({"rateLimits": balance_only})["monthlyCreditLimit"])

    def test_claude_extra_usage_requires_an_enabled_measurable_limit(self):
        extra = {"is_enabled": True, "monthly_limit": 400, "used_credits": 100}
        def reading(**changes):
            return usage["claude_reading"]({"extra_usage": {**extra, **changes}}, "cli", 1)
        self.assertEqual(reading()["creditUsedPercent"], 25)
        self.assertEqual(reading(used_credits=0)["creditUsedPercent"], 0)
        self.assertIsNone(reading(is_enabled=False))
        self.assertIsNone(reading(monthly_limit=0))
        self.assertIsNone(reading(used_credits=None))


if __name__ == "__main__":
    unittest.main()

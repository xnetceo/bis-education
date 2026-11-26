import unittest

from router_logic import (
    MODEL_KIMI_PRO,
    MODEL_MISTRAL_LARGE,
    MODEL_PRIMARY_TEXT,
    MODEL_PRIMARY_VISION,
    build_role_scoped_system_prompt,
    choose_ai_route,
    normalize_role,
    strip_think_blocks,
)


class TestSmartAIRouter(unittest.TestCase):
    def test_never_uses_lightning_or_small_models(self):
        for prompt in (
            "Salom, bugun nechta darsim bor?",
            "Dushanba kungi jadvalni ayt",
            "entilini o'rganishga maslahat ber",
            "Bu oygi oyligim qancha?",
        ):
            decision = choose_ai_route(prompt=prompt, mode="chat")
            self.assertEqual(decision.primary_model, MODEL_PRIMARY_TEXT)
            self.assertEqual(decision.temperature, 0.2)
            for model in decision.model_chain:
                self.assertNotIn("lightning", model.lower())
                self.assertNotIn("bolt", model.lower())
                self.assertNotIn("30b", model.lower())
                self.assertNotIn("8b", model.lower())
                self.assertNotIn("4b", model.lower())

    def test_routes_image_to_large_vision_model(self):
        decision = choose_ai_route(
            prompt="Bu vazifani tekshirib ber",
            mode="chat",
            image_data_url="data:image/png;base64,iVBORw0KGgo=",
        )
        self.assertEqual(decision.primary_model, MODEL_PRIMARY_VISION)
        self.assertEqual(decision.tier, "vision")
        self.assertTrue(decision.has_image)
        self.assertIn(MODEL_KIMI_PRO, decision.model_chain)

    def test_routes_analysis_and_finance_to_primary_large_model_with_mistral_backup(self):
        for mode in ("analysis", "tahlil", "yaxshilash", "oylik", "payout", "grade_test"):
            decision = choose_ai_route(prompt="Hisobot ber", mode=mode)
            self.assertEqual(decision.primary_model, MODEL_PRIMARY_TEXT)
            self.assertIn(MODEL_MISTRAL_LARGE, decision.model_chain)
            self.assertEqual(decision.tier, "deep_analysis")

    def test_system_prompt_is_english_and_contains_no_legacy_uzbek_leaks(self):
        route = choose_ai_route("Salom", mode="chat")
        prompt = build_role_scoped_system_prompt(
            user={"name": "Alisher", "role": "main_teacher", "sharePct": 50},
            context={
                "db_counts": {"students_count": 3, "teachers_count": 5, "active_groups_count": 7},
                "groups": [{"group_code": "ENG-253", "level": "B1", "lesson_start_time": "09:00"}],
                "my_groups": [{"group_code": "ENG-253", "level": "B1", "lesson_start_time": "09:00"}],
                "payouts": [{"billing_month": "2026-11", "gross_collected_som": 8000000, "teacher_amount_som": 4000000}],
                "kpi": [{"period_month": "2026-11", "total_kpi_pct": 92.5, "ranking_position": 1}],
                "schedules": [{"lesson_date": "2026-11-24", "topic_title": "Unit 12.3"}],
            },
            route=route,
        )
        self.assertIn("<REAL_DB_DATA>", prompt)
        self.assertIn('"registered_students_count": 3', prompt)
        self.assertIn("4000000", prompt)
        self.assertIn("ENG-253", prompt)
        self.assertNotIn("2-4 gap", prompt)
        self.assertNotIn("zharang", prompt)
        self.assertNotIn("danklilik", prompt)
        self.assertNotIn("Foydalanuvchi aynan shu", prompt)

    def test_student_role_never_sees_teacher_payouts_or_admin_finance(self):
        route = choose_ai_route("Oylik hisobotni ko'rsat", mode="oylik")
        prompt = build_role_scoped_system_prompt(
            user={"name": "Sardor", "role": "student", "id": "S-101"},
            context={
                "db_counts": {"students_count": 3, "teachers_count": 5, "active_groups_count": 7},
                "groups": [{"group_code": "ENG-253", "level": "B1"}],
                "payouts": [{"billing_month": "2026-11", "teacher_amount_som": 4500000}],
                "admin_finance": {"net_profit_som": 12000000},
            },
            route=route,
        )
        self.assertNotIn("4500000", prompt)
        self.assertNotIn("12000000", prompt)
        self.assertNotIn("teacher_monthly_payouts", prompt)
        self.assertNotIn("center_finance_this_month", prompt)

    def test_admin_role_receives_center_finance_profit_summary(self):
        route = choose_ai_route("Bu oygi foydam qancha?", mode="chat")
        prompt = build_role_scoped_system_prompt(
            user={"name": "Direktor", "role": "director"},
            context={
                "db_counts": {"students_count": 3, "teachers_count": 5, "active_groups_count": 7},
                "admin_finance": {
                    "billing_month": "2026-11",
                    "total_tuition_revenue_som": 15000000,
                    "total_teacher_payouts_som": 6000000,
                    "net_profit_som": 9000000,
                    "tuition_payments_count": 10,
                    "teacher_payouts_count": 4,
                },
            },
            route=route,
        )
        self.assertIn("center_finance_this_month", prompt)
        self.assertIn("9000000", prompt)

    def test_strip_think_blocks_and_emojis(self):
        self.assertEqual(strip_think_blocks("<think>hidden</think> Salom! 😊"), "Salom!")
        self.assertEqual(strip_think_blocks("<o'ylash>yashirin</o'ylash> Yaxshi."), "Yaxshi.")
        self.assertEqual(normalize_role("director"), "admin")
        self.assertEqual(normalize_role("main_teacher"), "teacher")


if __name__ == "__main__":
    unittest.main()

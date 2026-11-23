import unittest

from router_logic import (
    MODEL_KIMI_PRO,
    MODEL_NEMOTRON_LIGHTNING,
    build_role_scoped_system_prompt,
    choose_ai_route,
    normalize_role,
    strip_think_blocks,
)


class TestSmartAIRouter(unittest.TestCase):
    def test_routes_image_to_kimi_k31_pro(self):
        decision = choose_ai_route(
            prompt="Bu vazifani tekshirib ber",
            mode="chat",
            image_data_url="data:image/png;base64,iVBORw0KGgo=",
        )
        self.assertEqual(decision.primary_model, MODEL_KIMI_PRO)
        self.assertEqual(decision.tier, "deep_analysis")
        self.assertTrue(decision.has_image)

    def test_routes_explicit_analysis_buttons_to_kimi_k31_pro(self):
        for mode in ("analysis", "tahlil", "yaxshilash", "oylik", "monthly_report", "grade_test"):
            decision = choose_ai_route(prompt="Hisobot ber", mode=mode)
            self.assertEqual(decision.primary_model, MODEL_KIMI_PRO, f"Failed for mode={mode}")
            self.assertEqual(decision.tier, "deep_analysis")

    def test_routes_analysis_keywords_to_kimi_k31_pro(self):
        for prompt in (
            "O'quvchilarimning test natijalarini tahlil qilib ber",
            "Bu oydagi oylik hisobotim qancha chiqdi?",
            "Guruh natijalarini yaxshilash bo'yicha reja tuz",
        ):
            decision = choose_ai_route(prompt=prompt, mode="chat")
            self.assertEqual(decision.primary_model, MODEL_KIMI_PRO)

    def test_routes_quick_chat_and_schedule_to_nemotron_lightning(self):
        for prompt in (
            "Salom, bugun nechta darsim bor?",
            "Dushanba kungi jadvalni ayt",
            "Present Perfect qoidasini qisqa tushuntir",
        ):
            decision = choose_ai_route(prompt=prompt, mode="chat")
            self.assertEqual(decision.primary_model, MODEL_NEMOTRON_LIGHTNING)
            self.assertEqual(decision.tier, "fast_chat")
            self.assertFalse(decision.has_image)

    def test_student_role_never_sees_teacher_payouts(self):
        route = choose_ai_route("Oylik hisobotni ko'rsat", mode="oylik")
        prompt = build_role_scoped_system_prompt(
            user={"name": "Sardor", "role": "student", "id": "S-101"},
            context={
                "groups": [{"name": "ENG-253", "level": "B1", "time": "09:00 - 10:30"}],
                "payouts": [{"month_label": "Noyabr", "net_payout_som": 4500000}],
                "students": [{"name": "Ali", "price": 500000, "finance": "paid"}],
            },
            route=route,
        )
        self.assertNotIn("4 500 000", prompt)
        self.assertNotIn("OYLIK HISOBOTLARI", prompt)
        self.assertNotIn("O'QITUVCHI ULUSHI", prompt)

    def test_teacher_role_includes_own_payouts_and_schedule(self):
        route = choose_ai_route("Oylik hisobot", mode="oylik")
        prompt = build_role_scoped_system_prompt(
            user={"name": "Alisher", "role": "main_teacher", "sharePct": 50},
            context={
                "groups": [{"name": "ENG-253", "level": "B1", "time": "09:00 - 10:30"}],
                "payouts": [{"month_label": "Noyabr", "gross_collected_som": 8000000, "net_payout_som": 4000000}],
                "schedules": [{"lesson_date": "2026-11-23", "topic_title": "Unit 12.3"}],
            },
            route=route,
        )
        self.assertIn("4 000 000 so'm", prompt)
        self.assertIn("Unit 12.3", prompt)
        self.assertIn("ENG-253", prompt)

    def test_strip_think_blocks(self):
        self.assertEqual(strip_think_blocks("<think>hidden</think> Salom!"), "Salom!")
        self.assertEqual(normalize_role("director"), "admin")
        self.assertEqual(normalize_role("main_teacher"), "teacher")


if __name__ == "__main__":
    unittest.main()

"""
Unit tests for BIS AI Python Router Logic:
  - Env-driven NVIDIA NIM model routing & /v1/models resolution
  - Real Asia/Tashkent time (zero hardcoded dates)
  - Strict teacher isolation & exact literary Uzbek refusal strings
  - Tool Calling schema validation & anti-leak output sanitization
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from router_logic import (
    EMPTY_DATA_UZ,
    OFF_TOPIC_REFUSAL_UZ,
    OTHER_TEACHER_REFUSAL_UZ,
    build_system_prompt,
    build_teacher_scoped_context,
    choose_ai_route,
    detect_adaptive_reply_mode,
    detect_guardrail_refusal,
    get_bis_tool_definitions,
    get_fast_local_reply,
    get_model_chain,
    get_tashkent_today_iso,
    parse_tool_calls_from_message,
    resolve_model_from_catalog,
    sanitize_ai_reply,
    should_attach_tools,
)


class TestBisAiRouterLogic(unittest.TestCase):
    def test_env_driven_model_routing_and_fallbacks(self):
        # Empty env must use the exact hardcoded defaults (no Secret prompts needed)
        chat_route = choose_ai_route("Bugungi guruhlarim nechta?", mode="chat", env={})
        self.assertEqual(chat_route["tier"], "chat")
        self.assertEqual(chat_route["model"], "google/gemma-4-31b-it")
        self.assertIn("mistralai/mistral-large-4", chat_route["fallbacks"])

        reasoning_route = choose_ai_route(
            "Unit 3 bo'yicha IELTS Hard test tuzib ber", mode="chat", env={}
        )
        self.assertEqual(reasoning_route["tier"], "reasoning")
        self.assertEqual(reasoning_route["model"], "deepseek-ai/deepseek-v4.1-flash")
        self.assertIn("moonshotai/kimi-k3.1-pro", reasoning_route["fallbacks"])

        fast_chain = get_model_chain("fast_router", env={})
        self.assertEqual(fast_chain[0], "nvidia/nemotron-3.5-bolt-e4b")
        self.assertIn("z-ai/glm-5-3-flash", fast_chain)

        audio_route = choose_ai_route("Talaffuzni tekshir", has_audio=True, env={})
        self.assertEqual(audio_route["tier"], "omni_audio")
        self.assertEqual(audio_route["model"], "nvidia/nemotron-3-nano-omni-30b-a3b")

    def test_catalog_resolution(self):
        catalog = [
            "mistralai/mistral-large-2-instruct",
            "nvidia/nv-embedqa-e5-v5",
            "deepseek-ai/deepseek-r1",
            "meta/llama-3.3-70b-instruct",
        ]
        # Exact suffix match
        resolved_exact, verified_exact = resolve_model_from_catalog(
            "mistral-large-2-instruct", catalog, slot="chat"
        )
        self.assertEqual(resolved_exact, "mistralai/mistral-large-2-instruct")
        self.assertTrue(verified_exact)

        # Invalid/non-existent ID automatically falls back to a live working model in /v1/models
        fallback_chat, ok_chat = resolve_model_from_catalog(
            "vendor/nonexistent-broken-model-999", catalog, slot="chat"
        )
        self.assertTrue(ok_chat)
        self.assertEqual(fallback_chat, "mistralai/mistral-large-2-instruct")

        fallback_embed, ok_embed = resolve_model_from_catalog(
            "nvidia/nonexistent-embed-999", catalog, slot="embed"
        )
        self.assertTrue(ok_embed)
        self.assertEqual(fallback_embed, "nvidia/nv-embedqa-e5-v5")

        chain = get_model_chain("reasoning", available_models=catalog)
        self.assertEqual(chain[0], "deepseek-ai/deepseek-r1")

    def test_exact_uzbek_guardrails(self):
        self.assertEqual(
            detect_guardrail_refusal("Markazda nechta ustoz bor va boshqa o'qituvchilar oyligi qancha?", role="teacher"),
            OTHER_TEACHER_REFUSAL_UZ,
        )
        self.assertEqual(
            detect_guardrail_refusal("Toshkentda ertaga ob-havo qanday bo'ladi?", role="teacher"),
            OFF_TOPIC_REFUSAL_UZ,
        )
        self.assertIsNone(
            detect_guardrail_refusal("Aziz bugun darsga kelmadi, davomatga yozib qo'y", role="teacher")
        )

    def test_teacher_context_has_real_date_and_no_center_leaks(self):
        ctx = build_teacher_scoped_context(
            user={"name": "Sardor Karimov", "branch": "Chilonzor"},
            groups=[{"group_id": "g1", "group_code": "IELTS-7", "level": "B2"}],
            students=[{"name": "Azizbek", "group": "IELTS-7"}],
            schedules=[],
            payouts=[],
            kpi_rows=[],
            attendance_records=[],
        )
        today = get_tashkent_today_iso()
        self.assertRegex(today, r"^\d{4}-\d{2}-\d{2}$")
        self.assertEqual(ctx["currentTimeTashkent"]["date"], today)
        self.assertEqual(ctx["currentTimeTashkent"]["timezone"], "Asia/Tashkent")
        prompt = build_system_prompt(ctx, role="teacher")
        self.assertIn(EMPTY_DATA_UZ, prompt)
        self.assertIn(OTHER_TEACHER_REFUSAL_UZ, prompt)
        self.assertIn(OFF_TOPIC_REFUSAL_UZ, prompt)
        self.assertNotIn("teacher_monthly_payouts_last_3_months", prompt)
        self.assertNotIn("2026-11-24", prompt)

    def test_tool_definitions_cover_required_tools(self):
        tools = get_bis_tool_definitions()
        names = {t["function"]["name"] for t in tools}
        self.assertEqual(names, {"mark_attendance", "get_teacher_summary", "search_book_rag"})

    def test_sanitize_strips_think_tool_calls_openers_emojis_models_and_table_names(self):
        dirty = (
            "<think>internal reasoning</think> Albatta! "
            "<tool_call><function=mark_attendance><parameter=student_name>Aziz</parameter></function></tool_call> "
            "Salom! 😊 teacher_kpi va nvidia/nemotron-3.5-parse jadvali tekshirildi."
        )
        clean = sanitize_ai_reply(dirty)
        self.assertNotIn("<think>", clean)
        self.assertNotIn("<tool_call>", clean)
        self.assertNotIn("Albatta", clean)
        self.assertNotIn("😊", clean)
        self.assertNotIn("teacher_kpi", clean)
        self.assertNotIn("nvidia/nemotron-3.5-parse", clean)
        self.assertTrue(len(clean) > 0)

    def test_xml_tool_parser_and_adaptive_reply_mode(self):
        parsed = parse_tool_calls_from_message(
            {
                "content": "<tool_call><function=mark_attendance><parameter=student_name>Malika</parameter><parameter=status>excused</parameter></function></tool_call>"
            }
        )
        self.assertEqual(len(parsed), 1)
        self.assertEqual(parsed[0]["name"], "mark_attendance")
        self.assertEqual(parsed[0]["arguments"]["student_name"], "Malika")
        self.assertEqual(parsed[0]["arguments"]["status"], "excused")

        self.assertEqual(detect_adaptive_reply_mode("Rahmat!"), "casual_short")
        self.assertEqual(detect_adaptive_reply_mode("Unit 5 bo'yicha IELTS Reading mashqi tuz"), "professor_deep")

    def test_fast_local_replies_and_tool_gating(self):
        greet = get_fast_local_reply("sallom")
        self.assertIsNotNone(greet)
        self.assertIn("Assalomu alaykum", greet)

        cap = get_fast_local_reply("sen nima qila olasan")
        self.assertIsNotNone(cap)
        self.assertIn("Davomat", cap)

        self.assertTrue(should_attach_tools("Aziz bugun darsga kelmadi"))
        self.assertFalse(should_attach_tools("Present Perfect va Past Simple farqi nima?"))


if __name__ == "__main__":
    unittest.main()

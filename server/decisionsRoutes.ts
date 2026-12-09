import type { Express, Request, Response } from 'express';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  formatDecisionEvaluation,
  GRAMMAR_RUBRIC_CRITERIA,
  PRIMARY_FOCUS_CRITERIA,
  SUPPORT_ROUTING_CRITERIA,
  TASK_RUBRIC_CRITERIA,
  VOCABULARY_RUBRIC_CRITERIA,
} from '../src/features/homework/decisionScoringUtils.ts';

interface DecisionsRouteDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any>;
}

const MAX_TEXT_LENGTH = 12000;

let cachedDecisionsClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getDecisionsClient(): GoogleGenAI | null {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedDecisionsClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedDecisionsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedDecisionsClient;
}

export function registerDecisionsRoutes(app: Express, deps: DecisionsRouteDeps) {
  app.post(
    '/api/decisions/evaluate-submission',
    express.json({ limit: '256kb' }),
    async (req: Request, res: Response) => {
      const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
      if (!user) {
        res.status(401).json({
          ok: false,
          error: 'Avtorizatsiya talab qilinadi',
        });
        return;
      }

      const submissionText = String(req.body?.submissionText || '').trim();
      const taskPrompt = String(req.body?.taskPrompt || '').trim().slice(0, 2000);
      const level = String(req.body?.level || 'Elementary (A2)').trim().slice(0, 80);
      const unitTitle = String(req.body?.unitTitle || '').trim().slice(0, 160);

      if (!submissionText) {
        res.status(400).json({
          ok: false,
          error: "Baholash uchun o'quvchi javobini kiriting.",
        });
        return;
      }

      if (submissionText.length > MAX_TEXT_LENGTH) {
        res.status(400).json({
          ok: false,
          error: `Matn juda uzun (maksimal ${MAX_TEXT_LENGTH} belgi).`,
        });
        return;
      }

      const decisionsAi = getDecisionsClient();
      if (!decisionsAi) {
        res.status(503).json({
          ok: false,
          code: 'GEMINI_API_KEY_MISSING',
          error:
            "Tezkor baholash xizmati uchun serverda GEMINI_API_KEY sozlanmagan. Settings > Secrets bo'limida tekshiring.",
        });
        return;
      }

      try {
        const assignmentPayload = {
          course_level: level,
          unit_title: unitTitle || 'General English Practice',
          assigned_task_prompt:
            taskPrompt || 'Evaluate this English learner homework submission on grammar, clarity, and completeness.',
        };
        const studentPayload = {
          student_submission: submissionText,
        };

        const result = await decisionsAi.decisions.create({
          model: 'gemini-decision-1',
          input: [
            { type: 'text', text: `${JSON.stringify(assignmentPayload)}\n` },
            { type: 'text', text: JSON.stringify(studentPayload) },
          ],
          questions: {
            on_topic: {
              type: 'noul',
              instructions:
                'Does `student_submission` directly address `assigned_task_prompt` for this English assignment?',
              criteria: {
                true_description: 'The student writes about the assigned topic and attempts the requested task.',
                false_description: 'The response is off-topic, unrelated, spam, or ignores the prompt.',
              },
            },
            ready_for_next_unit: {
              type: 'noul',
              instructions:
                'Based on `course_level` and `student_submission`, has the student demonstrated sufficient mastery to advance to the next unit without extra remedial drills?',
              criteria: {
                true_description: 'Adequate accuracy and task completion for the target level; ready to move on.',
                false_description: 'Major grammar, vocabulary, or task gaps remain and require practice first.',
              },
            },
            primary_focus: {
              type: 'choice',
              instructions:
                'Which single area should the teacher focus on first when reviewing `student_submission`?',
              criteria: PRIMARY_FOCUS_CRITERIA,
            },
            support_routing: {
              type: 'choice',
              instructions:
                'What is the best next classroom action for the teacher based on `student_submission` and `course_level`?',
              criteria: SUPPORT_ROUTING_CRITERIA,
            },
            grammar_accuracy: {
              type: 'score',
              instructions:
                'Rate the grammatical accuracy and sentence control of `student_submission` relative to `course_level`.',
              criteria: [...GRAMMAR_RUBRIC_CRITERIA],
            },
            task_achievement: {
              type: 'score',
              instructions:
                'Rate how completely and clearly `student_submission` fulfills `assigned_task_prompt`.',
              criteria: [...TASK_RUBRIC_CRITERIA],
            },
            vocabulary_range: {
              type: 'score',
              instructions:
                'Rate the vocabulary range and word choice accuracy in `student_submission` for `course_level`.',
              criteria: [...VOCABULARY_RUBRIC_CRITERIA],
            },
          },
        });

        if (!result?.answers || Object.keys(result.answers).length === 0) {
          const blockReason = (result as any)?.prompt_feedback?.block_reason || 'content_blocked';
          res.status(400).json({
            ok: false,
            code: String(blockReason),
            error: "Kiritilgan matn xavfsizlik filtri tufayli baholanmadi. Matnni tekshirib qayta urinib ko'ring.",
          });
          return;
        }

        const evaluation = formatDecisionEvaluation(
          result.answers as Record<string, any>,
          (result as any)?.usage
        );

        res.json({
          ok: true,
          model: 'gemini-decision-1',
          evaluation,
        });
      } catch (err: any) {
        const status = Number(err?.status || err?.statusCode || 502);
        const safeStatus = status >= 400 && status < 600 ? status : 502;
        const rawMsg = String(err?.message || '');
        const isAuthError =
          safeStatus === 401 ||
          safeStatus === 403 ||
          rawMsg.includes('API_KEY_INVALID') ||
          rawMsg.includes('PERMISSION_DENIED');
        const isQuotaError = safeStatus === 429 || rawMsg.includes('RESOURCE_EXHAUSTED');

        console.error('[DecisionsAPI] evaluate-submission failed:', safeStatus, rawMsg);
        res.status(safeStatus).json({
          ok: false,
          code: isAuthError
            ? 'GEMINI_API_KEY_INVALID'
            : isQuotaError
              ? 'GEMINI_QUOTA_EXCEEDED'
              : 'DECISIONS_API_ERROR',
          error: isAuthError
            ? "GEMINI_API_KEY yaroqsiz yoki ruxsat yetarli emas. Settings > Secrets bo'limida tekshiring."
            : isQuotaError
              ? "Baholash kvotasi vaqtincha tugadi. Birozdan so'ng qayta urinib ko'ring."
              : "Tezkor baholash xizmatidan javob olib bo'lmadi. Qayta urinib ko'ring.",
        });
      }
    }
  );
}

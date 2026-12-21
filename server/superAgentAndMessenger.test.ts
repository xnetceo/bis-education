import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  detectAdaptiveReplyMode,
  getBisToolDefinitions,
} from './nvidiaClient.ts';
import {
  classifyAbsenceReason,
  escalateToCeo,
  inspectStudentAbsenceContext,
  openBookInReader,
  sendMessageToChat,
} from './chatActionTools.ts';
import {
  canEditMessageClient,
  computeNextUserReaction,
  extractExistingReactionRows,
  isDuplicateReactionWriteError,
  isMessageHiddenForUser,
  resolveMessageDeletePermission,
  runSerializedByKey,
} from './chatPermissions.ts';
import { buildWebSocketUrl } from '../src/shared/utils/apiBase.ts';

// ---------------------------------------------------------------------------
// 1. Super-AI 4-Mode Adaptive Persona & Tool Definitions
// ---------------------------------------------------------------------------
test('detectAdaptiveReplyMode distinguishes all 4 modes accurately', () => {
  assert.equal(detectAdaptiveReplyMode('Assalomu alaykum!'), 'casual_short');
  assert.equal(detectAdaptiveReplyMode('Rahmat!'), 'casual_short');
  assert.equal(
    detectAdaptiveReplyMode('New Round-Up 1 kitobini 24-betdan ochib ber'),
    'action_executor'
  );
  assert.equal(
    detectAdaptiveReplyMode("Directorga shikoyat xabar yubor"),
    'action_executor'
  );
  assert.equal(
    detectAdaptiveReplyMode("Katalog tugmasi ishlamayapti, PDF yuklanishida xatolik chiqdi"),
    'tech_support'
  );
  assert.equal(
    detectAdaptiveReplyMode(
      'IELTS Writing Task 2 uchun Present Perfect va Past Simple farqini chuqur tushuntirib ber'
    ),
    'professor_deep'
  );
});

test('getBisToolDefinitions exposes all 4 new Super-AI tools', () => {
  const defs = getBisToolDefinitions();
  const names = new Set(defs.map((d: any) => d?.function?.name));
  assert.ok(names.has('open_book_in_reader'), 'open_book_in_reader must be registered');
  assert.ok(
    names.has('inspect_student_absence_context'),
    'inspect_student_absence_context must be registered'
  );
  assert.ok(names.has('send_message_to_chat'), 'send_message_to_chat must be registered');
  assert.ok(names.has('escalate_to_ceo'), 'escalate_to_ceo must be registered');
});

// ---------------------------------------------------------------------------
// 2. Super-AI Tool: openBookInReader
// ---------------------------------------------------------------------------
test('openBookInReader opens New Round-Up 1 at exact printed page + offset', async () => {
  const res = await openBookInReader(
    {
      teacherId: '11111111-1111-4111-8111-111111111111',
      bookQuery: 'New Round-Up 1',
      page: 24,
    },
    {
      loadTeacherBooks: async () => [],
      loadCatalogOffsets: async () => ({ 'new-round-up-1-sb': 3 }),
    }
  );

  assert.equal(res.ok, true);
  assert.ok(res.clientAction, 'should emit a clientAction');
  assert.equal(res.clientAction?.type, 'open_book_reader');
  assert.equal(res.clientAction?.printedPage, 24);
  assert.equal(res.clientAction?.pageOffset, 3);
  assert.equal(res.clientAction?.page, 27);
  assert.equal(res.clientAction?.catalogSlug, 'new-round-up-1-sb');
});

test('openBookInReader resolves Laser A2 Workbook variant and Unit 3 start page', async () => {
  const res = await openBookInReader(
    {
      teacherId: '11111111-1111-4111-8111-111111111111',
      bookQuery: 'Laser A2',
      unitNumber: 3,
      variant: 'wb',
    },
    {
      loadTeacherBooks: async () => [],
      loadCatalogOffsets: async () => ({}),
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.clientAction?.type, 'open_book_reader');
  assert.match(String(res.clientAction?.catalogSlug || ''), /laser-a2.*wb|workbook/i);
  assert.ok((res.clientAction?.page || 0) >= 1);
});

// ---------------------------------------------------------------------------
// 3. Super-AI Tool: inspectStudentAbsenceContext
// ---------------------------------------------------------------------------
test('inspectStudentAbsenceContext detects excused illness vs unexcused absence', async () => {
  assert.equal(
    classifyAbsenceReason("Assalomu alaykum ustoz, bugun isitmam bor, kasal bo'lib qoldim").hasReason,
    true
  );

  const teacherId = '11111111-1111-4111-8111-111111111111';
  const groupId = '22222222-2222-4222-8222-222222222222';
  const stuAli = '33333333-3333-4333-8333-333333333333';
  const stuVali = '44444444-4444-4444-8444-444444444444';

  const res = await inspectStudentAbsenceContext(
    {
      teacherId,
      groupQuery: 'G14',
      studentNames: ['Ali Karimov', 'Vali Saidov'],
      hoursBack: 48,
    },
    {
      loadTeacherGroups: async () => [
        { group_id: groupId, group_code: 'G14', level: 'Elementary' },
      ],
      loadGroupStudents: async () => [
        { student_id: stuAli, full_name: 'Ali Karimov', group_id: groupId, group_code: 'G14' },
        { student_id: stuVali, full_name: 'Vali Saidov', group_id: groupId, group_code: 'G14' },
      ],
      loadRecentGroupMessages: async () => [
        {
          id: 'm1',
          sender_user_id: stuAli,
          content: "Ustoz uzr, bugun isitmam chiqib kasal bo'lib qoldim, darsga kelolmayman",
          created_at: new Date().toISOString(),
          channel: 'group',
        },
      ],
      loadRecentDirectMessages: async () => [],
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.studentsWithReason.length, 1);
  assert.equal(res.studentsWithReason[0].studentName, 'Ali Karimov');
  assert.equal(res.studentsWithoutReason.length, 1);
  assert.equal(res.studentsWithoutReason[0].studentName, 'Vali Saidov');
});

// ---------------------------------------------------------------------------
// 4. Super-AI Tools: sendMessageToChat & escalateToCeo
// ---------------------------------------------------------------------------
test('sendMessageToChat persists group & DM messages and broadcasts live WS events', async () => {
  const teacherId = '11111111-1111-4111-8111-111111111111';
  const groupId = '22222222-2222-4222-8222-222222222222';
  const stuId = '33333333-3333-4333-8333-333333333333';
  const broadcasts: Array<{ event: string; payload: any }> = [];

  const groupRes = await sendMessageToChat(
    {
      teacherId,
      teacherName: 'Ustoz Aziza',
      teacherCode: 'TCH-01',
      targetType: 'group',
      targetQuery: 'G14',
      messageText: 'Ertaga Unit 4 dan lugat yodlab kelinglar!',
    },
    {
      loadTeacherGroups: async () => [
        { group_id: groupId, group_code: 'G14', level: 'Elementary' },
      ],
      insertGroupMessage: async () => ({
        id: 'gm-101',
        createdAt: new Date().toISOString(),
      }),
      broadcast: (event, payload) => broadcasts.push({ event, payload }),
    }
  );

  assert.equal(groupRes.ok, true);
  assert.equal(groupRes.messageId, 'gm-101');
  assert.equal(broadcasts.some((b) => b.event === 'chat:message'), true);

  const dmRes = await sendMessageToChat(
    {
      teacherId,
      teacherName: 'Ustoz Aziza',
      teacherCode: 'TCH-01',
      targetType: 'student',
      targetQuery: 'Ali Karimov',
      messageText: 'Ali, bugungi darsga nega kelmadingiz?',
    },
    {
      loadTeacherGroups: async () => [
        { group_id: groupId, group_code: 'G14', level: 'Elementary' },
      ],
      loadGroupStudents: async () => [
        { student_id: stuId, full_name: 'Ali Karimov', group_id: groupId, group_code: 'G14' },
      ],
      insertDirectMessage: async () => ({
        id: 'dm-202',
        conversationId: 'conv-1',
        createdAt: new Date().toISOString(),
      }),
      broadcast: (event, payload) => broadcasts.push({ event, payload }),
    }
  );

  assert.equal(dmRes.ok, true);
  assert.equal(dmRes.messageId, 'dm-202');
  assert.equal(dmRes.conversationId, 'conv-1');
});

test('escalateToCeo delivers DM, notification, escalation row, and WS broadcast', async () => {
  let dmSent = 0;
  let notifSent = 0;
  let escalatedRowSaved = 0;
  const wsEvents: string[] = [];

  const res = await escalateToCeo(
    {
      teacherId: '11111111-1111-4111-8111-111111111111',
      teacherName: 'Ustoz Aziza',
      teacherCode: 'TCH-01',
      subject: 'Darsxona proyektori ishlamayapti',
      message: '3-xonadagi proyektor HDMI kabeli uzilib qolgan, zudlik bilan texnik yordam kerak.',
      groupQuery: 'G14',
      priority: 'urgent',
    },
    {
      loadCeoUsers: async () => [
        { id: '99999999-9999-4999-8999-999999999999', full_name: 'BIS Director', user_code: 'CEO-01', role: 'director' },
      ],
      insertDirectMessage: async () => {
        dmSent += 1;
        return { id: 'ceo-dm-1', conversationId: 'conv-ceo', createdAt: new Date().toISOString() };
      },
      insertNotification: async () => {
        notifSent += 1;
        return true;
      },
      persistEscalationRow: async () => {
        escalatedRowSaved += 1;
        return true;
      },
      broadcast: (evt) => wsEvents.push(evt),
    }
  );

  assert.equal(res.ok, true);
  assert.equal(dmSent, 1);
  assert.equal(notifSent, 1);
  assert.equal(escalatedRowSaved, 1);
  assert.ok(wsEvents.length >= 1, 'should emit live WS notification/message');
});

// ---------------------------------------------------------------------------
// 5. Messenger Permissions, Per-User Delete & Strict 1-Person=1-Sticker Rules
// ---------------------------------------------------------------------------
test('canEditMessageClient strictly restricts editing to author non-voice messages', () => {
  assert.equal(canEditMessageClient({ isMine: true, isVoiceMessage: false }), true);
  assert.equal(canEditMessageClient({ isMine: true, isVoiceMessage: true }), false);
  assert.equal(canEditMessageClient({ isMine: false, isVoiceMessage: false }), false);
  assert.equal(canEditMessageClient({ isMine: false, isVoiceMessage: true }), false);
});

test('resolveMessageDeletePermission enforces DM & Group moderation boundaries', () => {
  // DM author can choose 'me' or 'everyone'
  const dmAuthorEveryone = resolveMessageDeletePermission({
    isAuthor: true,
    isGroupChat: false,
    userRole: 'student',
    requestedScope: 'everyone',
  });
  assert.equal(dmAuthorEveryone.effectiveScope, 'everyone');
  assert.equal(dmAuthorEveryone.canChooseScope, true);

  const dmAuthorMe = resolveMessageDeletePermission({
    isAuthor: true,
    isGroupChat: false,
    userRole: 'main_teacher',
    requestedScope: 'me',
  });
  assert.equal(dmAuthorMe.effectiveScope, 'me');
  assert.equal(dmAuthorMe.requiresAuditArchive, false);

  // DM non-author MUST be forced to 'me' even when requesting 'everyone'
  const dmNonAuthor = resolveMessageDeletePermission({
    isAuthor: false,
    isGroupChat: false,
    userRole: 'main_teacher',
    requestedScope: 'everyone',
  });
  assert.equal(dmNonAuthor.effectiveScope, 'me');
  assert.equal(dmNonAuthor.canChooseScope, false);
  assert.equal(dmNonAuthor.requiresAuditArchive, false);

  // Group non-author: only the message author can delete for everyone (non-authors forced to 'me')
  const groupMod = resolveMessageDeletePermission({
    isAuthor: false,
    isGroupChat: true,
    userRole: 'main_teacher',
    requestedScope: 'everyone',
  });
  assert.equal(groupMod.effectiveScope, 'me');
  assert.equal(groupMod.canChooseScope, false);
  assert.equal(groupMod.requiresAuditArchive, false);

  // Group non-author student MUST be forced to 'me'
  const groupStudent = resolveMessageDeletePermission({
    isAuthor: false,
    isGroupChat: true,
    userRole: 'student',
    requestedScope: 'everyone',
  });
  assert.equal(groupStudent.effectiveScope, 'me');
  assert.equal(groupStudent.canChooseScope, false);
});

test('computeNextUserReaction enforces strict 1 person = 1 sticker per message', () => {
  const added = computeNextUserReaction([], '🔥');
  assert.equal(added.action, 'added');
  assert.deepEqual(added.toDeleteIds, []);
  assert.equal(added.toInsertEmoji, '🔥');
  assert.equal(added.added, true);

  const replaced = computeNextUserReaction([{ id: 'r1', emoji: '🔥' }], '❤️');
  assert.equal(replaced.action, 'replaced');
  assert.deepEqual(replaced.toDeleteIds, ['r1']);
  assert.equal(replaced.toInsertEmoji, '❤️');
  assert.equal(replaced.previousEmoji, '🔥');
  assert.equal(replaced.added, true);

  const removed = computeNextUserReaction([{ id: 'r2', emoji: '❤️' }], '❤️');
  assert.equal(removed.action, 'removed');
  assert.deepEqual(removed.toDeleteIds, ['r2']);
  assert.equal(removed.toInsertEmoji, null);
  assert.equal(removed.added, false);
});

test('extractExistingReactionRows and isDuplicateReactionWriteError handle PK variants and 23505 conflicts', () => {
  const rows = extractExistingReactionRows([
    { reaction_id: 'rx-1', reaction_value: '❤️' },
    { id: 'rx-2', emoji: '👍' },
    { reaction_value: '' },
  ]);
  assert.deepEqual(rows, [
    { id: 'rx-1', emoji: '❤️' },
    { id: 'rx-2', emoji: '👍' },
  ]);

  assert.equal(
    isDuplicateReactionWriteError(
      409,
      '{"code":"23505","message":"duplicate key value violates unique constraint \\"uq_reaction_direct\\""}'
    ),
    true
  );
  assert.equal(
    isDuplicateReactionWriteError(
      500,
      'duplicate key value violates unique constraint "uq_reaction_group"'
    ),
    true
  );
  assert.equal(isDuplicateReactionWriteError(500, 'connection timeout'), false);
});

test('runSerializedByKey serializes concurrent reaction mutations on the same user+message key', async () => {
  const events: string[] = [];
  const p1 = runSerializedByKey('u1:m1', async () => {
    events.push('start-1');
    await new Promise((r) => setTimeout(r, 25));
    events.push('end-1');
    return 1;
  });
  const p2 = runSerializedByKey('u1:m1', async () => {
    events.push('start-2');
    events.push('end-2');
    return 2;
  });
  const results = await Promise.all([p1, p2]);
  assert.deepEqual(results, [1, 2]);
  assert.deepEqual(events, ['start-1', 'end-1', 'start-2', 'end-2']);
});

test('isMessageHiddenForUser respects is_deleted and deleted_for_user_ids', () => {
  assert.equal(isMessageHiddenForUser({ is_deleted: true }, 'u-1'), true);
  assert.equal(
    isMessageHiddenForUser({ is_deleted: false, deleted_for_user_ids: ['u-1', 'u-2'] }, 'U-1'),
    true
  );
  assert.equal(
    isMessageHiddenForUser({ is_deleted: false, deleted_for_user_ids: ['u-2'] }, 'u-1'),
    false
  );
});

// ---------------------------------------------------------------------------
// 6. Mobile Capacitor / Tauri WebSocket URL Builder
// ---------------------------------------------------------------------------
test('buildWebSocketUrl resolves https/http API bases and browser locations safely', () => {
  assert.equal(
    buildWebSocketUrl('https://api.bis-school.uz', { protocol: 'capacitor:', host: 'localhost' }, 'tok123'),
    'wss://api.bis-school.uz/api/ws?token=tok123'
  );
  assert.equal(
    buildWebSocketUrl('http://192.168.1.50:3000/', { protocol: 'tauri:', host: 'localhost' }, 'abc'),
    'ws://192.168.1.50:3000/api/ws?token=abc'
  );
  assert.equal(
    buildWebSocketUrl('', { protocol: 'https:', host: 'app.bis-school.uz' }, 'xyz'),
    'wss://app.bis-school.uz/api/ws?token=xyz'
  );
  assert.equal(
    buildWebSocketUrl('', { protocol: 'http:', host: 'localhost:3000' }),
    'ws://localhost:3000/api/ws'
  );
});

// ---------------------------------------------------------------------------
// 7. Migration 020 & README Static Security Audit
// ---------------------------------------------------------------------------
test('Migration 020 covers all remaining tables, locks sensitive tables, and README preserves order', () => {
  const mig020Path = path.resolve(
    process.cwd(),
    'backend/migrations/020_messenger_permissions_and_rls_fix.sql'
  );
  const readmePath = path.resolve(process.cwd(), 'backend/migrations/README.md');

  const sql = fs.readFileSync(mig020Path, 'utf8');
  const readme = fs.readFileSync(readmePath, 'utf8');

  assert.match(sql, /deleted_for_user_ids\s+UUID\[\]/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.ceo_escalations/i);
  assert.match(sql, /rls_auto_enable/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION/i);

  const requiredAppTables = [
    'direct_conversations',
    'direct_messages',
    'group_contextual_messages',
    'message_reactions',
    'message_read_receipts',
    'chat_user_settings',
    'user_online_status',
    'group_enrollments',
    'group_lesson_schedule',
    'lesson_student_records',
    'curriculum_units',
    'student_parent_contacts',
    'student_tuition_payments',
    'coins_ledger',
    'teacher_notifications',
    'support_slots',
    'support_and_reception_tickets',
    'center_holidays',
    'teacher_monthly_bonuses',
    'student_exam_results',
    'waiting_room_uploads',
    'library_materials',
    'library_material_likes',
    'library_material_comments',
    'ai_conversations',
    'ai_messages',
    'materials',
    'material_books',
    'material_videos',
    'material_quizzes',
  ];

  for (const tbl of requiredAppTables) {
    assert.ok(
      sql.includes(`public.${tbl}`),
      `Migration 020 must configure RLS for public.${tbl}`
    );
  }

  // Strictly zero CREATE POLICY on the 3 service_role-only tables
  const lockedTables = [
    'auth_sessions_and_ip_logs',
    'security_audit_logs',
    'teacher_payout_cards',
  ];
  for (const locked of lockedTables) {
    assert.ok(sql.includes(`'${locked}'`), `Migration 020 must lock ${locked}`);
    const badPolicyRe = new RegExp(`CREATE POLICY[^;]+ON\\s+public\\.${locked}\\b`, 'i');
    assert.equal(
      badPolicyRe.test(sql),
      false,
      `Sensitive table public.${locked} must have ZERO client CREATE POLICY statements`
    );
  }
  assert.match(sql, /REVOKE ALL ON TABLE public\.%I FROM anon, authenticated/i);

  // README sequential order check
  const idx014 = readme.indexOf('014_auth_uid_bridge_and_rls_fix.sql');
  const idx017 = readme.indexOf('017_supabase_hygiene_and_perf_indexes.sql');
  const idx019 = readme.indexOf('019_rls_auth_uid_hardening.sql');
  const idx020 = readme.indexOf('020_messenger_permissions_and_rls_fix.sql');
  assert.ok(idx014 !== -1 && idx017 !== -1 && idx019 !== -1 && idx020 !== -1);
  assert.ok(idx014 < idx017 && idx017 < idx019 && idx019 < idx020);
});

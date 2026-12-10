import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveWorkspaceRouteTarget,
  getRouteLabelUz,
  classifyToolImpact,
  shouldGateToolForApproval,
  classifyAutoAgentMode,
  buildRouteAgentMissions,
  buildSuggestedFollowUps,
} from './aiAgentUtils.ts';
import {
  navigateWorkspaceTool,
  analyzeGroupRisksAndDebtors,
  createHomeworkAssignmentTool,
  openMessengerChatTool,
  executeGlobalChatTool,
} from '../../../server/chatActionTools.ts';
import { getBisToolDefinitions } from '../../../server/nvidiaClient.ts';

describe('aiAgentUtils — route resolution, impact tiers, missions, follow-ups', () => {
  it('resolves Uzbek and English workspace destinations accurately', () => {
    assert.equal(resolveWorkspaceRouteTarget('Jurnal sahifasi')?.path, '/app/journal');
    assert.equal(resolveWorkspaceRouteTarget('qarzdorlar ro‘yxati')?.path, '/app/finance/debtors');
    assert.equal(resolveWorkspaceRouteTarget('uyga vazifalar')?.path, '/app/homework');
    assert.equal(resolveWorkspaceRouteTarget('Darslarim')?.path, '/app/my-lessons');
    assert.equal(resolveWorkspaceRouteTarget('/app/messages')?.path, '/app/messages');
    assert.equal(resolveWorkspaceRouteTarget('unknown xyz 123'), null);
  });

  it('returns Uzbek route labels for app paths', () => {
    assert.equal(getRouteLabelUz('/app/journal'), 'Jurnal');
    assert.equal(getRouteLabelUz('/app/finance/debtors'), 'Moliya · Qarzdorlar');
    assert.equal(getRouteLabelUz('/app/my-lessons'), 'Darslarim');
    assert.equal(getRouteLabelUz('/app/home'), 'Bosh sahifa');
  });

  it('classifies tool impact and gates external writes only when safe confirmation is active', () => {
    assert.equal(classifyToolImpact('send_message_to_chat'), 'write_external');
    assert.equal(classifyToolImpact('escalate_to_ceo'), 'write_external');
    assert.equal(classifyToolImpact('create_homework_assignment_draft'), 'write_internal');
    assert.equal(classifyToolImpact('navigate_workspace'), 'ui');
    assert.equal(classifyToolImpact('analyze_group_risks_and_debtors'), 'read');

    assert.equal(shouldGateToolForApproval('send_message_to_chat', true), true);
    assert.equal(shouldGateToolForApproval('escalate_to_ceo', true), true);
    assert.equal(shouldGateToolForApproval('send_message_to_chat', false), false);
    assert.equal(shouldGateToolForApproval('navigate_workspace', true), false);
    assert.equal(shouldGateToolForApproval('analyze_group_risks_and_debtors', true), false);
  });

  it('auto-classifies prompts into Agent vs Conversational Chat modes accurately', () => {
    assert.equal(classifyAutoAgentMode('Assalomu alaykum').mode, 'chat');
    assert.equal(classifyAutoAgentMode('Assalomu alaykum').intent, 'casual');
    assert.equal(classifyAutoAgentMode('Present Perfect va Past Simple farqi nima?').mode, 'chat');
    assert.equal(classifyAutoAgentMode('IELTS Writing Task 2 uchun misol ber').mode, 'chat');

    assert.equal(classifyAutoAgentMode('Jurnal sahifasini ochib ber').mode, 'agent');
    assert.equal(classifyAutoAgentMode('Jurnal sahifasini ochib ber').intent, 'navigation');
    assert.equal(classifyAutoAgentMode('New Round-Up 1 kitobini 3-unitdan och').intent, 'book');
    assert.equal(classifyAutoAgentMode('Bugun Ali kasal sababli kelmadi deb belgilab qo‘y').intent, 'attendance');
    assert.equal(classifyAutoAgentMode('Qarzdorlarni va xavf guruhini tahlil qil').intent, 'risk_finance');
    assert.equal(classifyAutoAgentMode('BE-101 uchun uyga vazifa yaratib saqla').intent, 'homework');
    assert.equal(classifyAutoAgentMode('Aliga shaxsiy chatdan xabar yubor').intent, 'chat_ops');
    assert.equal(classifyAutoAgentMode('Direktorga proyektor bo‘yicha murojaat yubor').intent, 'ceo');
  });

  it('builds 4 screen-aware missions tailored to route and active group', () => {
    const journalMissions = buildRouteAgentMissions('/app/journal', { name: 'BE-101', unit: 'Unit 4' });
    assert.equal(journalMissions.length, 4);
    assert.match(journalMissions[0].prompt, /BE-101/);

    const lessonsMissions = buildRouteAgentMissions('/app/my-lessons', {
      name: 'IELTS-2',
      unit: 'Unit 3',
      bookTitle: 'New Round-Up 2',
    });
    assert.equal(lessonsMissions.length, 4);
    assert.ok(lessonsMissions.some((m) => m.prompt.includes('New Round-Up 2')));

    const financeMissions = buildRouteAgentMissions('/app/finance/debtors', null);
    assert.equal(financeMissions.length, 4);
    assert.ok(financeMissions[0].id.startsWith('finance-'));

    const homeMissions = buildRouteAgentMissions('/app/home', null);
    assert.equal(homeMissions.length, 4);
  });

  it('builds contextual follow-up suggestions after agent tools run', () => {
    const afterAbsence = buildSuggestedFollowUps(
      [{ tool: 'inspect_student_absence_context' }],
      '/app/journal',
      'BE-101'
    );
    assert.ok(afterAbsence.length >= 2);
    assert.ok(afterAbsence.some((s) => /xabar/i.test(s)));

    const afterRisk = buildSuggestedFollowUps(
      [{ tool: 'analyze_group_risks_and_debtors' }],
      '/app/home',
      'BE-101'
    );
    assert.ok(afterRisk.some((s) => /qarzdor/i.test(s)));

    const afterHw = buildSuggestedFollowUps(
      [{ tool: 'create_homework_assignment_draft' }],
      '/app/my-lessons',
      'BE-101'
    );
    assert.ok(afterHw.some((s) => /Uyga vazifalar/i.test(s)));
  });
});

describe('Autonomous Workspace Agent tools', () => {
  it('registers all 13 agent tools including the 4 new autonomous tools', () => {
    const tools = getBisToolDefinitions();
    const names = new Set(tools.map((t) => t.function.name));
    assert.ok(names.has('navigate_workspace'));
    assert.ok(names.has('analyze_group_risks_and_debtors'));
    assert.ok(names.has('create_homework_assignment_draft'));
    assert.ok(names.has('open_messenger_chat'));
    assert.ok(names.has('open_book_in_reader'));
    assert.ok(names.has('send_message_to_chat'));
    assert.ok(names.has('escalate_to_ceo'));
    assert.ok(tools.length >= 13);
  });

  it('navigateWorkspaceTool resolves valid route into navigate_route client action', () => {
    const res = navigateWorkspaceTool({ destination: 'Jurnal', groupQuery: 'BE-101' });
    assert.equal(res.ok, true);
    assert.equal(res.clientAction?.type, 'navigate_route');
    if (res.clientAction?.type === 'navigate_route') {
      assert.equal(res.clientAction.path, '/app/journal');
      assert.equal(res.clientAction.groupQuery, 'BE-101');
    }

    const bad = navigateWorkspaceTool({ destination: 'nonexistent-xyz' });
    assert.equal(bad.ok, false);
    assert.equal(bad.clientAction, null);
  });

  it('analyzeGroupRisksAndDebtors identifies debtors and red-list/at-risk students accurately', async () => {
    const res = await analyzeGroupRisksAndDebtors(
      { teacherId: 't-1', groupQuery: 'BE-101', focus: 'all' },
      {
        loadTeacherGroups: async () => [
          { group_id: 'g-1', group_code: 'BE-101', level: 'Beginner' },
        ],
        loadEnrollments: async () => [
          { group_id: 'g-1', student_id: 's-1', status_tag: 'red_list', tuition_debt_uzs: 450000 },
          { group_id: 'g-1', student_id: 's-2', status_tag: 'active', balance_uzs: 0 },
          { group_id: 'g-1', student_id: 's-3', status_tag: 'active', tuition_debt_uzs: 0 },
        ],
        loadUsers: async () => [
          { user_id: 's-1', full_name: 'Ali Valiyev' },
          { user_id: 's-2', full_name: 'Madina Karimova' },
          { user_id: 's-3', full_name: 'Jasur Toshmatov' },
        ],
        loadPayments: async () => [
          { student_id: 's-3', amount_due: 500000, amount_paid: 200000, status: 'overdue' },
        ],
      }
    );

    assert.equal(res.ok, true);
    assert.equal(res.totalStudents, 3);
    assert.equal(res.debtors.length, 2);
    assert.equal(res.riskStudents.length, 1);
    assert.equal(res.riskStudents[0].fullName, 'Ali Valiyev');
  });

  it('createHomeworkAssignmentTool writes only canonical homework_assignments columns (no top-level status/due_date)', async () => {
    const insertedRows: Array<Record<string, any>> = [];
    const broadcasted: Array<{ event: string; payload: Record<string, any> }> = [];

    const res = await createHomeworkAssignmentTool(
      {
        teacherId: '11111111-1111-4111-8111-111111111111',
        groupQuery: 'BE-101',
        title: 'Unit 3 Present Continuous',
        description: 'Mashqlarni daftarga yozing',
        unitNumber: 3,
        dueDate: '2026-12-15',
        tasks: ['Exercise 1 (p. 24)', 'Exercise 2 (p. 25)'],
      },
      {
        loadTeacherGroups: async () => [
          { group_id: '22222222-2222-4222-8222-222222222222', group_code: 'BE-101' },
        ],
        insertHomeworkRow: async (row) => {
          insertedRows.push(row);
          return true;
        },
        broadcast: (event, payload) => {
          broadcasted.push({ event, payload });
        },
      }
    );

    assert.equal(res.ok, true);
    assert.equal(insertedRows.length, 1);
    const row = insertedRows[0];
    assert.equal('status' in row, false, 'must NOT send top-level status column');
    assert.equal('due_date' in row, false, 'must NOT send top-level due_date column');
    assert.equal(row.content_json.unit_number, 3);
    assert.equal(row.content_json.due_date, '2026-12-15');
    assert.equal(row.content_json.tasks.length, 2);
    assert.equal(row.is_published, true);
    assert.equal(broadcasted[0]?.event, 'homework:created');
  });

  it('openMessengerChatTool resolves group and student targets cleanly', async () => {
    const grpRes = await openMessengerChatTool(
      { teacherId: 't-1', targetType: 'group', targetQuery: 'BE-101' },
      {
        loadTeacherGroups: async () => [{ group_id: 'g-1', group_code: 'BE-101' }],
      }
    );
    assert.equal(grpRes.ok, true);
    assert.equal(grpRes.clientAction?.type, 'open_chat');
    if (grpRes.clientAction?.type === 'open_chat') {
      assert.equal(grpRes.clientAction.targetId, 'BE-101');
      assert.equal(grpRes.clientAction.tab, 'groups');
    }

    const stuRes = await openMessengerChatTool(
      { teacherId: 't-1', targetType: 'student', targetQuery: 'Ali Valiyev' },
      {
        loadTeacherGroups: async () => [{ group_id: 'g-1', group_code: 'BE-101' }],
        loadGroupStudents: async () => [
          { student_id: 's-1', full_name: 'Ali Valiyev', group_id: 'g-1', group_code: 'BE-101' },
        ],
      }
    );
    assert.equal(stuRes.ok, true);
    assert.equal(stuRes.clientAction?.type, 'open_chat');
    if (stuRes.clientAction?.type === 'open_chat') {
      assert.equal(stuRes.clientAction.targetId, 's-1');
      assert.equal(stuRes.clientAction.tab, 'students');
    }
  });

  it('executeGlobalChatTool gates send_message_to_chat and escalate_to_ceo when requireApprovalForExternal=true', async () => {
    const gatedMsg = await executeGlobalChatTool(
      {
        id: 'tc-1',
        name: 'send_message_to_chat',
        arguments: {
          target_type: 'student',
          target_query: 'Ali Valiyev',
          message_text: 'Assalomu alaykum Ali, bugungi darsga kela olmadingizmi?',
        },
      },
      {
        teacherId: 't-1',
        teacherName: 'Azizbek',
        dbSnapshot: {},
        effectivePrompt: 'Aliga xabar yubor',
        requireApprovalForExternal: true,
      }
    );

    assert.ok(gatedMsg.pendingApproval, 'should return pendingApproval instead of sending immediately');
    assert.equal(gatedMsg.pendingApproval?.toolName, 'send_message_to_chat');
    assert.match(gatedMsg.pendingApproval?.previewText || '', /Assalomu alaykum Ali/);

    const gatedCeo = await executeGlobalChatTool(
      {
        id: 'tc-2',
        name: 'escalate_to_ceo',
        arguments: {
          subject: 'Proyektor nosozligi',
          message: '3-xonadagi proyektor ishlamayapti.',
          priority: 'high',
        },
      },
      {
        teacherId: 't-1',
        teacherName: 'Azizbek',
        dbSnapshot: {},
        effectivePrompt: 'CEO ga yoz',
        requireApprovalForExternal: true,
      }
    );
    assert.ok(gatedCeo.pendingApproval);
    assert.equal(gatedCeo.pendingApproval?.toolName, 'escalate_to_ceo');
  });
});

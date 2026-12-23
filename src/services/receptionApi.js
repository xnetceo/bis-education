import { resolveApiUrl } from '../shared/utils/apiBase';

function getAuthHeaders(extra = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
  const headers = {
    'Content-Type': 'application/json',
    ...extra,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(resolveApiUrl(path), {
      ...options,
      headers: getAuthHeaders(options.headers || {}),
    });
  } catch {
    throw new Error("Server bilan aloqa o'rnatilmadi. Internetni tekshirib qayta urinib ko'ring.");
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || data?.ok === false) {
    const err = new Error(data?.error || data?.message || "So'rovni bajarishda xatolik yuz berdi.");
    err.status = res.status;
    err.data = data;
    err.needsConfirm = Boolean(data?.needsConfirm);
    throw err;
  }
  return data;
}

export const receptionApi = {
  getOverview() {
    return request('/api/reception/overview');
  },

  getAttendanceCalls(params = {}) {
    const qs = new URLSearchParams();
    if (params.date) qs.set('date', params.date);
    if (params.filter) qs.set('filter', params.filter);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/reception/attendance-calls${suffix}`);
  },

  logCall(payload) {
    return request('/api/reception/calls', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getStudents(params = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.groupId) qs.set('groupId', params.groupId);
    if (params.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/reception/students${suffix}`);
  },

  createStudent(payload) {
    return request('/api/reception/students', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateStudent(id, payload) {
    return request(`/api/reception/students/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  transferStudent(id, payload) {
    return request(`/api/reception/students/${encodeURIComponent(id)}/transfer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  resendCredentials(userId, payload = {}) {
    return request(`/api/reception/users/${encodeURIComponent(userId)}/resend-credentials`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getTeachers() {
    return request('/api/reception/teachers');
  },

  createTeacher(payload) {
    return request('/api/reception/teachers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTeacher(id, payload) {
    return request(`/api/reception/teachers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  updateTeacherShare(id, sharePct) {
    return request(`/api/reception/teachers/${encodeURIComponent(id)}/share`, {
      method: 'PATCH',
      body: JSON.stringify({ sharePct }),
    });
  },

  getGroups() {
    return request('/api/reception/groups');
  },

  getGroupStudents(groupId) {
    return request(`/api/reception/groups/${encodeURIComponent(groupId)}/students`);
  },

  updateGroupCurriculum(groupId, payload) {
    return request(`/api/reception/groups/${encodeURIComponent(groupId)}/curriculum`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  createGroup(payload) {
    return request('/api/reception/groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateGroup(id, payload) {
    return request(`/api/reception/groups/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteGroup(id) {
    return request(`/api/reception/groups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  approveGroup(id, payload = {}) {
    return request(`/api/reception/groups/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  rejectGroup(id, payload = {}) {
    return request(`/api/reception/groups/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  launchGroup(id, payload = {}) {
    return request(`/api/reception/groups/${encodeURIComponent(id)}/launch`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getTrials(params = {}) {
    const qs = new URLSearchParams();
    if (params.filter) qs.set('filter', params.filter);
    if (params.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/reception/trials${suffix}`);
  },

  createTrial(payload) {
    return request('/api/reception/trials', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTrial(id, payload) {
    return request(`/api/reception/trials/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  enrollTrial(id, payload = {}) {
    return request(`/api/reception/trials/${encodeURIComponent(id)}/enroll`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getFinance(month = '') {
    const suffix = month ? `?month=${encodeURIComponent(month)}` : '';
    return request(`/api/reception/finance${suffix}`);
  },

  recordPayment(payload) {
    return request('/api/reception/finance/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  recordTeacherPayout(payload) {
    return request('/api/reception/finance/teacher-payout', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getCoins(month = '') {
    const suffix = month ? `?month=${encodeURIComponent(month)}` : '';
    return request(`/api/reception/coins${suffix}`);
  },

  updateCoinBudget(payload) {
    return request('/api/reception/coins/budget', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  awardCoins(payload) {
    return request('/api/reception/coins/award', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getLibrary() {
    return request('/api/reception/library');
  },

  assignLibraryBook(payload) {
    return request('/api/reception/library/assign', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateLibraryBook(id, payload) {
    return request(`/api/reception/library/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteLibraryBook(id, source = '') {
    const qs = source ? `?source=${encodeURIComponent(source)}` : '';
    return request(`/api/reception/library/${encodeURIComponent(id)}${qs}`, {
      method: 'DELETE',
    });
  },

  getComplaintsAndSupport(month = '') {
    const suffix = month ? `?month=${encodeURIComponent(month)}` : '';
    return request(`/api/reception/complaints-and-support${suffix}`);
  },

  updateComplaint(id, payload) {
    return request(`/api/reception/complaints/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  createSupportSlot(payload) {
    return request('/api/reception/support-slots', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateSupportSlot(id, payload) {
    return request(`/api/reception/support-slots/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getSmsLogs() {
    return request('/api/reception/sms-logs');
  },

  sendSms(payload) {
    return request('/api/reception/sms/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  retrySms(id) {
    return request(`/api/reception/sms/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  chatAi(payload) {
    return request('/api/reception/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAiHistory(conversationId = '') {
    const qs = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : '';
    return request(`/api/reception/ai/history${qs}`);
  },

  getAiSessions() {
    return request('/api/reception/ai/sessions');
  },

  executeActionCard(endpoint, method, payload) {
    return request(endpoint, {
      method: method || 'POST',
      body: JSON.stringify(payload || {}),
    });
  },

  getSchedule(date = '') {
    const suffix = date ? `?date=${encodeURIComponent(date)}` : '';
    return request(`/api/reception/schedule${suffix}`);
  },

  getChannels() {
    return request('/api/reception/channels');
  },

  createChannel(payload) {
    return request('/api/reception/channels', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateChannel(id, payload) {
    return request(`/api/reception/channels/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteChannel(id) {
    return request(`/api/reception/channels/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  resetUserPassword(userId, payload = {}) {
    return request(`/api/reception/users/${encodeURIComponent(userId)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  testChannel(id, payload = {}) {
    return request(`/api/reception/channels/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  syncTelegramChannel(id) {
    return request(`/api/reception/channels/${encodeURIComponent(id)}/sync-telegram`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  getInstagramThreads(options = {}) {
    return request('/api/reception/instagram/threads', options.signal ? { signal: options.signal } : {});
  },

  getInstagramThreadMessages(threadId, options = {}) {
    return request(
      `/api/reception/instagram/threads/${encodeURIComponent(threadId)}/messages`,
      options.signal ? { signal: options.signal } : {}
    );
  },

  replyInstagramThread(threadId, payload) {
    return request(`/api/reception/instagram/threads/${encodeURIComponent(threadId)}/reply`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  sendInstagramDirect(payload) {
    return request('/api/reception/instagram/send-direct', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getLeads(params = {}, options = {}) {
    const qs = new URLSearchParams();
    if (params.source && params.source !== 'all') qs.set('source', params.source);
    if (params.channelType && params.channelType !== 'all') qs.set('channelType', params.channelType);
    if (params.stage && params.stage !== 'all') qs.set('stage', params.stage);
    if (params.lostReason && params.lostReason !== 'all') qs.set('lostReason', params.lostReason);
    if (params.q) qs.set('q', params.q);
    if (params.branch) qs.set('branch', params.branch);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/reception/leads${suffix}`, options.signal ? { signal: options.signal } : {});
  },

  createLead(payload) {
    return request('/api/reception/leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getLeadDetail(id) {
    return request(`/api/reception/leads/${encodeURIComponent(id)}`);
  },

  logLeadCall(id, payload) {
    return request(`/api/reception/leads/${encodeURIComponent(id)}/calls`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateLead(id, payload) {
    return request(`/api/reception/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  bookLeadTrial(id, payload) {
    return request(`/api/reception/leads/${encodeURIComponent(id)}/book-trial`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  convertLeadToStudent(id, payload = {}) {
    return request(`/api/reception/leads/${encodeURIComponent(id)}/convert-student`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  lookupCaller(q) {
    return request(`/api/reception/caller-lookup?q=${encodeURIComponent(q)}`);
  },

  addStudentExtraPhone(studentId, payload) {
    return request(`/api/reception/students/${encodeURIComponent(studentId)}/extra-phone`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getPaymentSettings() {
    return request('/api/reception/payment-settings');
  },

  savePaymentSettings(payload) {
    return request('/api/reception/payment-settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getPaymentReceipts(status = 'all') {
    return request(`/api/reception/payment-receipts?status=${encodeURIComponent(status)}`);
  },

  decidePaymentReceipt(id, payload) {
    return request(`/api/reception/payment-receipts/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getParentChangeRequests() {
    return request('/api/reception/parent-change-requests');
  },

  updateParentChangeRequest(id, payload) {
    return request(`/api/reception/parent-change-requests/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getUserActivity() {
    return request('/api/admin/user-activity');
  },

  linkStudentParentBot(studentId, payload) {
    return request(`/api/reception/students/${encodeURIComponent(studentId)}/link-parent-bot`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getMonthlyReport(month = '', months = 6) {
    const params = new URLSearchParams();
    if (month) params.set('month', month);
    params.set('months', String(months));
    return request(`/api/reception/reports/monthly?${params.toString()}`);
  },

  remindUnpaidParents(payload = {}) {
    return request('/api/reception/finance/remind-unpaid', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  autoDistributeCoins(payload = {}) {
    return request('/api/reception/coins/auto-distribute', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getParentTelegramThreads() {
    return request('/api/reception/parent-telegram/threads');
  },

  getParentTelegramMessages(chatId) {
    return request(`/api/reception/parent-telegram/threads/${encodeURIComponent(chatId)}/messages`);
  },

  replyParentTelegramThread(chatId, text) {
    return request(`/api/reception/parent-telegram/threads/${encodeURIComponent(chatId)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  getStudentAttendanceHistory(studentId) {
    return request(`/api/reception/students/${encodeURIComponent(studentId)}/attendance-history`);
  },

  notifyParentAttendance(payload) {
    return request('/api/reception/attendance/notify-parent', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getNotifications() {
    return request('/api/reception/notifications');
  },

  markNotificationRead(id) {
    return request(`/api/reception/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    });
  },

  markAllNotificationsRead() {
    return request('/api/reception/notifications/read-all', {
      method: 'POST',
    });
  },

  deleteNotification(id) {
    return request(`/api/reception/notifications/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  getParentTelegramDirectory() {
    return request('/api/reception/parent-telegram/directory');
  },

  linkParentTelegramSession(payload) {
    return request('/api/reception/parent-telegram/link-session', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  sendParentTelegramToStudent(payload) {
    return request('/api/reception/parent-telegram/send-to-student', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export default receptionApi;

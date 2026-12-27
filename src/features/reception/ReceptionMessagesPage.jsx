import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MessageSquare, Send, Instagram, Users } from 'lucide-react';
import MessengerScreen from '../messenger/MessengerScreen';
import ReceptionExternalInbox from './ReceptionExternalInbox';
import DirectParentChatPanel from '../parent/DirectParentChatPanel';
import { usePlatform } from '../platform/PlatformContext';
import receptionApi from '../../services/receptionApi';
import { socketService } from '../../services/socket';

export default function ReceptionMessagesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { openChatInMessenger, groups, staffChats } = usePlatform();
  const handledChatRef = useRef('');

  const chatParam = searchParams.get('chat') || '';
  const tabParam = searchParams.get('tab') || '';
  const [inboxMode, setInboxMode] = useState(() =>
    tabParam === 'parent_app'
      ? 'parent_app'
      : tabParam === 'parent_tg'
        ? 'parent_tg'
        : tabParam === 'instagram_dm'
          ? 'instagram_dm'
          : 'internal'
  );
  const [parentTgUnread, setParentTgUnread] = useState(0);

  const loadParentUnread = useCallback(async () => {
    try {
      const res = await receptionApi.getParentTelegramThreads();
      const total = Array.isArray(res?.threads)
        ? res.threads.reduce((s, t) => s + (Number(t.unreadCount) || 0), 0)
        : 0;
      setParentTgUnread(total);
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    loadParentUnread();
    const unsub = socketService.onPlatformEvent((evt) => {
      if (evt?.type === 'data:changed' && evt.payload?.domain === 'tickets') {
        loadParentUnread();
      }
    });
    return () => unsub?.();
  }, [loadParentUnread]);

  useEffect(() => {
    if (tabParam === 'parent_app' || tabParam === 'parent_tg' || tabParam === 'instagram_dm') {
      setInboxMode(tabParam);
    }
  }, [tabParam]);

  useEffect(() => {
    if (!chatParam || handledChatRef.current === chatParam) return;
    if (tabParam === 'parent_tg' || tabParam === 'instagram_dm') return;
    const hasGroups = Array.isArray(groups) && groups.length > 0;
    const hasStaff = Array.isArray(staffChats) && staffChats.length > 0;
    if (!tabParam && !hasGroups && !hasStaff) return;

    const matchedGroup = (groups || []).find(
      (g) =>
        String(g.id || '').toLowerCase() === chatParam.toLowerCase() ||
        String(g.name || '').toLowerCase() === chatParam.toLowerCase() ||
        String(g.groupCode || '').toLowerCase() === chatParam.toLowerCase()
    );
    const matchedStaff = (staffChats || []).find(
      (s) => String(s.id || '').toLowerCase() === chatParam.toLowerCase()
    );

    const targetId = matchedGroup?.id || matchedStaff?.id || chatParam;
    const targetTab =
      tabParam || (matchedGroup ? 'channels' : matchedStaff ? 'staff' : 'direct');

    handledChatRef.current = chatParam;
    setInboxMode('internal');
    if (typeof openChatInMessenger === 'function') {
      openChatInMessenger(targetId, targetTab);
    }

    const next = new URLSearchParams(searchParams);
    next.delete('chat');
    next.delete('tab');
    setSearchParams(next, { replace: true });
    setTimeout(() => {
      if (handledChatRef.current === chatParam) handledChatRef.current = '';
    }, 500);
  }, [chatParam, tabParam, groups, staffChats, openChatInMessenger, searchParams, setSearchParams]);

  const switchMode = (nextMode) => {
    setInboxMode(nextMode);
    const next = new URLSearchParams(searchParams);
    if (nextMode === 'internal') next.delete('tab');
    else next.set('tab', nextMode);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="h-full w-full min-h-0 flex flex-col">
      <div
        className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 shrink-0 overflow-x-auto"
        style={{
          background: 'var(--bg-card)',
          borderBottom: '1px solid var(--border-primary)',
        }}
      >
        {[
          { id: 'internal', label: 'Ichki chat', fullLabel: "Ichki chat (Ustoz / O'quvchi)", icon: MessageSquare, badge: 0 },
          { id: 'parent_app', label: 'Ota-ona', fullLabel: 'Ota-ona ilovasi (Chat)', icon: Users, badge: 0 },
          { id: 'parent_tg', label: 'TG bot', fullLabel: 'Ota-ona (Telegram bot)', icon: Send, badge: parentTgUnread },
          { id: 'instagram_dm', label: 'Instagram', fullLabel: 'Instagram Direct', icon: Instagram, badge: 0 },
        ].map((t) => {
          const Icon = t.icon;
          const active = inboxMode === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => switchMode(t.id)}
              className="h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 whitespace-nowrap"
              style={{
                background: active ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-primary)',
                color: active ? '#FFFFFF' : 'var(--text-primary)',
              }}
            >
              <Icon size={13} />
              <span className="sm:hidden">{t.label}</span>
              <span className="hidden sm:inline">{t.fullLabel}</span>
              {t.badge > 0 && (
                <span
                  className="min-w-[17px] h-[17px] px-1 rounded-full text-[10px] font-bold inline-flex items-center justify-center tabular-nums"
                  style={{
                    background: active ? '#FFFFFF' : 'var(--accent-primary)',
                    color: active ? 'var(--accent-primary)' : '#FFFFFF',
                  }}
                >
                  {t.badge > 99 ? '99+' : t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {inboxMode === 'internal' ? (
          <MessengerScreen />
        ) : inboxMode === 'parent_app' ? (
          <div className="flex-1 min-h-0 p-2 sm:p-3">
            <DirectParentChatPanel mode="staff" />
          </div>
        ) : (
          <ReceptionExternalInbox
            mode={inboxMode}
            onUnreadChange={inboxMode === 'parent_tg' ? setParentTgUnread : undefined}
          />
        )}
      </div>
    </div>
  );
}

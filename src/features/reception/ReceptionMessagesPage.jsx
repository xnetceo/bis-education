import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MessageSquare, Send, Instagram } from 'lucide-react';
import MessengerScreen from '../messenger/MessengerScreen';
import ReceptionExternalInbox from './ReceptionExternalInbox';
import { usePlatform } from '../platform/PlatformContext';

export default function ReceptionMessagesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { openChatInMessenger, groups, staffChats } = usePlatform();
  const handledChatRef = useRef('');

  const chatParam = searchParams.get('chat') || '';
  const tabParam = searchParams.get('tab') || '';
  const [inboxMode, setInboxMode] = useState(() =>
    tabParam === 'parent_tg' ? 'parent_tg' : tabParam === 'instagram_dm' ? 'instagram_dm' : 'internal'
  );

  useEffect(() => {
    if (tabParam === 'parent_tg' || tabParam === 'instagram_dm') {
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
        className="flex flex-wrap items-center gap-1.5 px-3 py-2 shrink-0"
        style={{
          background: 'var(--bg-card)',
          borderBottom: '1px solid var(--border-primary)',
        }}
      >
        {[
          { id: 'internal', label: 'Ichki chat (Ustoz / O‘quvchi)', icon: MessageSquare },
          { id: 'parent_tg', label: 'Ota-ona (Telegram bot)', icon: Send },
          { id: 'instagram_dm', label: 'Instagram Direct', icon: Instagram },
        ].map((t) => {
          const Icon = t.icon;
          const active = inboxMode === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => switchMode(t.id)}
              className="h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              style={{
                background: active ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-primary)',
                color: active ? '#FFFFFF' : 'var(--text-primary)',
              }}
            >
              <Icon size={13} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {inboxMode === 'internal' ? (
          <MessengerScreen />
        ) : (
          <ReceptionExternalInbox mode={inboxMode} />
        )}
      </div>
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MessageSquare, Users } from 'lucide-react';
import MessengerScreen from './MessengerScreen';
import DirectParentChatPanel from '../parent/DirectParentChatPanel';

/**
 * Teacher / Support messages wrapper combining:
 * 1) Internal group & student messenger (`MessengerScreen`)
 * 2) Direct 2-way chat with parents from Blue Parent App (`DirectParentChatPanel`)
 */
export default function TeacherMessagesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(() => (searchParams.get('tab') === 'parents' ? 'parents' : 'internal'));

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'parents') setTab('parents');
    else if (t === 'internal') setTab('internal');
  }, [searchParams]);

  const switchTab = (next) => {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'parents') params.set('tab', 'parents');
    else params.delete('tab');
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="flex flex-col h-full min-h-0" data-testid="teacher-messages-page">
      <div
        className="flex items-center gap-1.5 px-3 py-2 border-b shrink-0"
        style={{
          background: 'var(--bg-card)',
          borderColor: 'var(--border-primary)',
        }}
      >
        <button
          type="button"
          onClick={() => switchTab('internal')}
          className="h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          style={{
            background: tab === 'internal' ? 'var(--accent-primary)' : 'var(--bg-secondary)',
            color: tab === 'internal' ? '#FFFFFF' : 'var(--text-primary)',
            border: `1px solid ${tab === 'internal' ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
          }}
        >
          <MessageSquare size={13} />
          <span>Jamoa va o&apos;quvchilar</span>
        </button>
        <button
          type="button"
          onClick={() => switchTab('parents')}
          className="h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          style={{
            background: tab === 'parents' ? 'var(--accent-primary)' : 'var(--bg-secondary)',
            color: tab === 'parents' ? '#FFFFFF' : 'var(--text-primary)',
            border: `1px solid ${tab === 'parents' ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
          }}
        >
          <Users size={13} />
          <span>Ota-ona ilovasi</span>
        </button>
      </div>

      <div className="flex-1 min-h-0">
        {tab === 'parents' ? (
          <div className="h-[calc(100vh-170px)] min-h-[460px] p-2 sm:p-3">
            <DirectParentChatPanel mode="staff" />
          </div>
        ) : (
          <MessengerScreen />
        )}
      </div>
    </div>
  );
}


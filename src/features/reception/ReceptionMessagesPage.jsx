import React, { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import MessengerScreen from '../messenger/MessengerScreen';
import { usePlatform } from '../platform/PlatformContext';

export default function ReceptionMessagesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { openChatInMessenger, groups, staffChats } = usePlatform();
  const handledChatRef = useRef('');

  const chatParam = searchParams.get('chat') || '';
  const tabParam = searchParams.get('tab') || '';

  useEffect(() => {
    if (!chatParam || handledChatRef.current === chatParam) return;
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

  return (
    <div className="h-full w-full min-h-0 flex flex-col">
      <MessengerScreen />
    </div>
  );
}

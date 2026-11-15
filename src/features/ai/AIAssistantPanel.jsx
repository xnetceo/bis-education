import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../features/auth/AuthContext';
import { usePlatform } from '../platform/PlatformContext';
import { X, Send, Bot, Database } from 'lucide-react';
import { askNvidiaAI } from '../../services/nvidiaAiService';

const QUICK_TOPICS = [
  "Qaysi o'quvchilarga ko'proq e'tibor berishim kerak?",
  "12 ta o'quvchi va ularning ota-onalari kimlar?",
  "Qarzdor o'quvchilar va ota-ona raqamlari",
  "6 ta guruhim va oylik ulushim qancha?",
];

export default function AIAssistantPanel() {
  const { user } = useAuth();
  const { students, groups } = usePlatform();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const handleSend = async (customText) => {
    const messageText = (typeof customText === 'string' ? customText : input).trim();
    if (!messageText || isLoading) return;

    setInput('');
    const nextHistory = [...messages, { role: 'user', content: messageText }];
    setMessages(nextHistory);
    setIsLoading(true);

    try {
      const responseText = await askNvidiaAI({
        prompt: messageText,
        messages: nextHistory,
      });

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content:
            responseText ||
            "Backend ma'lumotlar bazasidan javob olindi. Qo'shimcha savolingizni yozishingiz mumkin.",
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: `Backend server bilan bog'lanishda xatolik yuz berdi (${err?.message || 'Tarmoq xatosi'}). Qayta urinib ko'ring.`,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const togglePanel = () => {
    setIsOpen((prev) => !prev);
  };

  return (
    <>
      <button
        type="button"
        id="btnFloatingAiAssistant"
        onClick={togglePanel}
        className={`fixed bottom-20 lg:bottom-6 right-6 z-50 w-13 h-13 p-3.5 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-xl hover:bg-indigo-500 active:scale-95 transition-all duration-200 ${
          isOpen ? 'scale-90 opacity-0 pointer-events-none' : ''
        }`}
        aria-label="AI Yordamchi"
        title="BIS AI Yordamchi"
      >
        <Bot className="w-6 h-6" />
      </button>

      {isOpen && (
        <div
          id="aiAssistantWindow"
          className="fixed bottom-20 lg:bottom-6 right-6 z-50 w-[400px] max-w-[calc(100vw-24px)] max-h-[580px] bg-bg-card border border-border-primary rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-slideUp"
        >
          {/* Header */}
          <div className="p-4 border-b border-border-primary flex items-center justify-between bg-bg-secondary">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center shadow-sm">
                <Bot className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="font-extrabold text-text-primary text-sm flex items-center gap-1.5">
                  <span>BIS AI Yordamchi</span>
                </h3>
                <p className="text-xs text-text-muted flex items-center gap-1">
                  <Database className="w-3 h-3" />
                  <span>
                    Baza: {groups.length} guruh • {students.length} o'quvchi
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={togglePanel}
              className="w-8 h-8 rounded-xl bg-bg-tertiary hover:bg-bg-hover flex items-center justify-center text-text-secondary transition-colors"
              aria-label="Yopish"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3" style={{ maxHeight: '400px' }}>
            {messages.length === 0 && (
              <div className="space-y-2.5">
                <div className="p-3 rounded-xl bg-bg-tertiary border border-border-primary text-xs text-text-secondary leading-relaxed font-medium">
                  Assalomu alaykum! Men to'g'ridan-to'g'ri <strong className="text-text-primary">Backend ma'lumotlar bazasiga ({groups.length} ta guruh, {students.length} nafar real o'quvchi va ota-onalari)</strong> ulanganman. Kimlarga ko'proq e'tibor berish kerakligi, ota-onalar yoki istalgan mavzuda so'rashingiz mumkin:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TOPICS.map((topic, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => handleSend(topic)}
                      className="text-left px-3 py-2 rounded-xl bg-bg-tertiary hover:bg-bg-hover transition-colors text-xs font-bold text-text-primary border border-border-primary"
                    >
                      {topic}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, i) => (
              <div
                key={i}
                className={`flex gap-2.5 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-800 text-white'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <span className="text-xs font-bold">
                      {user?.name?.charAt(0) || 'J'}
                    </span>
                  ) : (
                    <Bot className="w-4 h-4" />
                  )}
                </div>
                <div
                  className={`max-w-[84%] px-3.5 py-2.5 rounded-2xl ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white rounded-br-md'
                      : 'bg-bg-tertiary text-text-primary rounded-bl-md border border-border-primary'
                  }`}
                >
                  <p className="text-xs sm:text-[13px] leading-relaxed whitespace-pre-line font-medium">
                    {msg.content}
                  </p>
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex gap-2">
                <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center flex-shrink-0">
                  <Bot className="w-4 h-4 text-white" />
                </div>
                <div className="px-4 py-2.5 rounded-2xl bg-bg-tertiary rounded-bl-md border border-border-primary">
                  <div className="flex gap-1">
                    <span
                      className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce"
                      style={{ animationDelay: '0ms' }}
                    />
                    <span
                      className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce"
                      style={{ animationDelay: '150ms' }}
                    />
                    <span
                      className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce"
                      style={{ animationDelay: '300ms' }}
                    />
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="p-3 border-t border-border-primary bg-bg-secondary">
            <div className="flex gap-2">
              <input
                type="text"
                id="aiAssistantInput"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                placeholder="Savolingizni yozing (o'quvchilar, e'tibor, ota-onalar)..."
                className="flex-1 px-3.5 py-2.5 bg-bg-input border border-border-primary rounded-xl text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-accent-primary font-medium"
                disabled={isLoading}
              />
              <button
                type="button"
                id="aiAssistantSendBtn"
                onClick={() => handleSend()}
                disabled={!input.trim() || isLoading}
                className="w-10 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                aria-label="Yuborish"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

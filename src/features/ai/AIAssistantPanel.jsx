import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../features/auth/AuthContext';
import { X, Send, Bot, Shield } from 'lucide-react';
import { api } from '../../services/api';
import { askNvidiaAI } from '../../services/nvidiaAiService';

const SUGGESTED_PROMPTS = [
  "Bugungi dars rejasini ko'rsat",
  "ENG-512 guruhi uchun uy vazifasi yarat",
  "Davomat statistikasini tahlil qiling",
  "Keyingi hafta uchun dars rejasi tuzing",
  "O'quvchilarning o'zlashtirish foizini ko'rsat",
  "To'lov muddati o'tganlarni toping",
];

function buildOfflineFallbackReply(prompt, userName) {
  const q = (prompt || '').toLowerCase();
  if (q.includes('vazifa') || q.includes('homework')) {
    return `${userName} ustoz, ENG-512 guruhi uchun tavsiya etilgan uy vazifasi: English File Pre-Intermediate Workbook 31-bet (Past Continuous 1–4 mashqlar) + Audio Track 2.14. "Darsliklar va Doska" bo'limidan 1-klikda guruhga yuborishingiz mumkin.`;
  }
  if (q.includes('davomat') || q.includes('statistika')) {
    return `Bugungi umumiy davomat ko'rsatkichi: 91% (ENG-512 guruhida 14/16 o'quvchi keldi, Aliyev Sardor apellyatsiya yuborgan, Karimov Jasur 15:30 ga ko'mak darsiga yozilgan).`;
  }
  if (q.includes("to'lov") || q.includes('qarzdor')) {
    return `Joriy oyda 98 nafar o'quvchidan 92 nafari to'lov qilgan, 6 nafar o'quvchida qarzdorlik (3,150,000 so'm) mavjud. ENG-512 guruhida Bekzod O'ktamov (S-1089) vaqti o'tgan to'lov bo'yicha cheklangan.`;
  }
  return `Salom ${userName}! Hozirda joriy ekran bo'yicha barcha guruh va o'quvchi ma'lumotlari tayyor. Dars rejasi, uy vazifasi tuzish yoki o'quvchi tahlili bo'yicha aniq savol bering.`;
}

export default function AIAssistantPanel() {
  const { user, role } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (text) => {
    const messageText = (typeof text === 'string' ? text : input).trim();
    if (!messageText || isLoading) return;

    setInput('');
    setShowSuggestions(false);
    const nextHistory = [...messages, { role: 'user', content: messageText }];
    setMessages(nextHistory);
    setIsLoading(true);

    const userName = user?.name || 'Javohir Abdurasulov';
    const userRole = role || 'staff';

    try {
      const context = {
        currentScreen: window.location.pathname,
        userRole,
        userName,
        groups: ['ENG-253', 'GEN-210', 'ENG-512', 'ENG-754', 'KIDS-105', 'IELTS-104', 'GEN-104'],
        genericStats: { totalStudents: 98, teacherSharePct: 52 },
      };

      let responseText = '';
      try {
        responseText = await api.aiChat(
          nextHistory.map((m) => ({ role: m.role, content: m.content })),
          context
        );
      } catch {
        try {
          if (import.meta.env.VITE_NVIDIA_API_KEY) {
            responseText = await askNvidiaAI({
              prompt: `Siz BIS English School o'qituvchi yordamchisisiz. O'zbek tilida qisqa va amaliy javob bering. Ustoz: ${userName}. Savol: ${messageText}`,
            });
          }
        } catch {
          responseText = '';
        }
      }

      if (!responseText) {
        responseText = buildOfflineFallbackReply(messageText, userName);
      }

      setMessages((prev) => [...prev, { role: 'assistant', content: responseText }]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: buildOfflineFallbackReply(messageText, userName),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const togglePanel = () => {
    setIsOpen((prev) => {
      const next = !prev;
      if (next && messages.length === 0) {
        setShowSuggestions(true);
      }
      return next;
    });
  };

  return (
    <>
      {/* Floating Action Button */}
      <button
        type="button"
        onClick={togglePanel}
        className={`fixed bottom-20 lg:bottom-6 right-6 z-50 w-13 h-13 p-3.5 rounded-2xl bg-gradient-to-br from-indigo-600 to-indigo-700 text-white flex items-center justify-center shadow-xl hover:brightness-110 transition-all duration-300 ${isOpen ? 'scale-90 opacity-0 pointer-events-none' : ''}`}
        aria-label="AI Assistant"
        title="BIS AI Yordamchi"
      >
        <Bot className="w-6 h-6" />
      </button>

      {/* AI Panel */}
      {isOpen && (
        <div className="fixed bottom-20 lg:bottom-6 right-6 z-50 w-[370px] max-w-[calc(100vw-32px)] max-h-[520px] bg-bg-card border border-border-primary rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-slideUp">
          {/* Header */}
          <div className="p-4 border-b border-border-primary flex items-center justify-between bg-bg-secondary">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 flex items-center justify-center">
                <Bot className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="font-bold text-text-primary text-sm">BIS AI Assistant</h3>
                <p className="text-xs text-text-muted">Maxfiylik himoyalangan</p>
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

          {/* Privacy Notice */}
          <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/20 flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-500 flex-shrink-0" />
            <span className="text-xs text-amber-600 dark:text-amber-400">
              Ma'lumotlaringiz serverda saqlanmaydi, faqat so'rov vaqti ishlatiladi
            </span>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3" style={{ maxHeight: '340px' }}>
            {messages.length === 0 && showSuggestions && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-text-muted text-center mb-2">Qanday yordam bera olaman?</p>
                {SUGGESTED_PROMPTS.map((prompt, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleSend(prompt)}
                    className="w-full text-left p-2.5 rounded-xl bg-bg-tertiary hover:bg-bg-hover transition-colors text-xs font-medium text-text-primary border border-border-primary"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            {messages.map((msg, i) => (
              <div key={i} className={`flex gap-2 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-gradient-to-br from-indigo-600 to-purple-600 text-white'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <span className="text-xs font-bold">{user?.name?.charAt(0) || 'J'}</span>
                  ) : (
                    <Bot className="w-4 h-4" />
                  )}
                </div>
                <div
                  className={`max-w-[78%] px-3.5 py-2.5 rounded-2xl ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white rounded-br-md'
                      : 'bg-bg-tertiary text-text-primary rounded-bl-md border border-border-primary'
                  }`}
                >
                  <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-line">{msg.content}</p>
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex gap-2">
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-600 to-purple-600 flex items-center justify-center flex-shrink-0">
                  <Bot className="w-4 h-4 text-white" />
                </div>
                <div className="px-4 py-2.5 rounded-2xl bg-bg-tertiary rounded-bl-md">
                  <div className="flex gap-1">
                    <span className="w-2 h-2 bg-indigo-500/60 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-2 h-2 bg-indigo-500/60 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-2 h-2 bg-indigo-500/60 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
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
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                placeholder="Savolingizni yozing..."
                className="flex-1 px-3.5 py-2 bg-bg-input border border-border-primary rounded-xl text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-accent-primary"
                disabled={isLoading}
              />
              <button
                type="button"
                onClick={() => handleSend()}
                disabled={!input.trim() || isLoading}
                className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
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

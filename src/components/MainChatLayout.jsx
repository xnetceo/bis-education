import React, { useState } from 'react'
import { useAuth } from '../features/auth/AuthContext'
import Sidebar from './Sidebar'
import GroupList from './GroupList'
import ChatArea from './ChatArea'
import { LogOut } from 'lucide-react'

export default function MainChatLayout() {
  const { user, role, logout } = useAuth()
  const [activeScreen, setActiveScreen] = useState('messages')
  const [sidebarExpanded, setSidebarExpanded] = useState(false)
  const [activeChatId, setActiveChatId] = useState('ENG-512')
  const [activeTab, setActiveTab] = useState('channels')

  const [chats, setChats] = useState([
    { id: "ENG-512", name: "14:00 • ENG-512", subtitle: "16 a'zo • 4 nafar onlayn", lastMessage: "Karimov: Qo'shimcha darsga yozildim", lastTimeStr: "13:52", lastMessageTime: 1729778100000, unreadCount: 0, online: true },
    { id: "IELTS-104", name: "17:00 • IELTS-104", subtitle: "15 a'zo • 3 nafar onlayn", lastMessage: "Javohir: Cambridge 19 Test 2 tahlili", lastTimeStr: "16:48", lastMessageTime: 1729777800000, unreadCount: 2, online: true },
    { id: "ENG-253", name: "09:00 • ENG-253", subtitle: "14 a'zo • 3 nafar onlayn", lastMessage: "Aziza: 30 ta yangi so'zni yodladim", lastTimeStr: "08:55", lastMessageTime: 1729777200000, unreadCount: 1, online: true }
  ])

  const [messagesByChat, setMessagesByChat] = useState({
    "ENG-512": [
      { sender: "Javohir Abdurasulov", mine: true, time: "13:40", text: "Hurmatli ENG-512 guruhi! Bugungi Unit 12.3 darsimiz soat 14:00 da 3-xonada boshlanadi." },
      { sender: "Aliyev Sardor", mine: false, time: "13:44", text: "Ustoz, 42-betdagi 4-mashqda 'was/were' qachon gap boshiga chiqishini tushuntirib bera olasizmi?" }
    ]
  })

  const activeChat = chats.find(c => c.id === activeChatId) || chats[0]
  const currentMessages = messagesByChat[activeChatId] || []

  const handleSendMessage = (text) => {
    if (!text.trim()) return
    const newMsg = {
      sender: user?.name || (role === 'staff' ? "Ustoz" : "O'quvchi"),
      mine: true,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      text
    }
    setMessagesByChat(prev => ({
      ...prev,
      [activeChatId]: [...(prev[activeChatId] || []), newMsg]
    }))
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg-primary text-text-primary">
      <Sidebar
        activeScreen={activeScreen}
        onSelectScreen={setActiveScreen}
        isExpanded={sidebarExpanded}
        onToggleExpand={() => setSidebarExpanded(!sidebarExpanded)}
        onCloseExpand={() => setSidebarExpanded(false)}
      />

      <div className="flex flex-1 h-full overflow-hidden min-w-0">
        <GroupList
          chats={chats}
          activeChatId={activeChatId}
          onSelectChat={setActiveChatId}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          folders={[]}
          onOpenFolderMenu={() => { }}
          onOpenSettings={() => { }}
          isDark={true}
        />

        <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
          <div className="h-12 border-b border-border-primary bg-bg-card flex items-center justify-between px-4">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              {role === 'staff' ? 'BIS Staff Hub' : 'BIS Student Hub'}
            </span>
            <button
              onClick={logout}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Chiqish</span>
            </button>
          </div>

          <div className="flex-1 overflow-hidden">
            <ChatArea
              activeChat={activeChat}
              messages={currentMessages}
              onSendMessage={handleSendMessage}
              onEditMessage={() => { }}
              onDeleteMessage={() => { }}
              onClearHistory={() => { }}
              onOpenProfile={() => { }}
              onOpenSettings={() => { }}
              isDark={true}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

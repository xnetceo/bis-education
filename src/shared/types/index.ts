export type UserRole = 'staff' | 'student' | 'admin';

export interface User {
    id: string;
    name: string;
    phone: string;
    role: UserRole;
    avatar?: string;
    email?: string;
    createdAt: string;
}

export interface AuthState {
    user: User | null;
    role: UserRole | null;
    isAuthenticated: boolean;
    isLoading: boolean;
    accessToken: string | null;
    refreshToken: string | null;
}

export interface LoginCredentials {
    identifier: string;
    password: string;
    role: UserRole;
}

export interface Group {
    id: string;
    name: string;
    subtitle: string;
    time: string;
    days: string;
    room: string;
    studentsCount: number;
    onlineCount: number;
    teacherId: string;
    courseId: string;
    color: string;
}

export interface Student {
    id: string;
    name: string;
    phone: string;
    groupId: string;
    groupName: string;
    courseFee: number;
    paidAmount: number;
    status: 'paid' | 'pending' | 'unpaid' | 'blocked';
    attendanceRate: number;
    homeworkRate: number;
    avatar?: string;
}

export interface Message {
    id: string;
    chatId: string;
    senderId: string;
    senderName: string;
    senderRole: UserRole;
    text: string;
    time: string;
    edited?: boolean;
    replyTo?: Message;
    reactions?: Record<string, string[]>;
    readBy?: string[];
    pinned?: boolean;
    avatar?: string;
}

export interface Chat {
    id: string;
    name: string;
    subtitle: string;
    lastMessage: string;
    lastTimeStr: string;
    lastMessageTime: number;
    unreadCount: number;
    online: boolean;
    avatar?: string;
    type: 'channel' | 'direct' | 'staff';
}

export interface AttendanceRecord {
    id: string;
    studentId: string;
    groupId: string;
    date: string;
    status: 'present' | 'absent' | 'late' | 'excused';
    markedBy: string;
    markedAt: string;
}

export interface Grade {
    id: string;
    studentId: string;
    groupId: string;
    unit: string;
    skill: string;
    score: number;
    maxScore: number;
    date: string;
}

export interface Homework {
    id: string;
    groupId: string;
    unit: string;
    title: string;
    description: string;
    assignedDate: string;
    dueDate: string;
    submissions: HomeworkSubmission[];
}

export interface HomeworkSubmission {
    studentId: string;
    submittedAt: string;
    content: string;
    grade?: number;
    feedback?: string;
}

export interface Payment {
    id: string;
    studentId: string;
    groupId: string;
    amount: number;
    date: string;
    method: 'cash' | 'card' | 'transfer' | 'online';
    status: 'completed' | 'pending' | 'failed';
    month: string;
}

export interface TeacherShare {
    groupId: string;
    groupName: string;
    totalRevenue: number;
    teacherShare: number;
    sharePercentage: number;
    paidStudents: number;
    totalStudents: number;
}

export interface TimetableSlot {
    id: string;
    groupId: string;
    groupName: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    room: string;
    type: 'regular' | 'support' | 'makeup';
    teacherId: string;
}

export interface SupportSlot {
    id: string;
    studentId: string;
    studentName: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    room: string;
    status: 'booked' | 'available' | 'completed';
}

export interface RankingEntry {
    rank: number;
    teacherId: string;
    teacherName: string;
    level: string;
    specialization: string;
    activeStudents: number;
    overallScore: number;
    league: 'A' | 'B' | 'S';
}

export interface ChartDataPoint {
    label: string;
    value: number;
    color?: string;
}

export interface SkillBar {
    skill: string;
    percentage: number;
    students: number;
}

export interface Notification {
    id: string;
    userId: string;
    type: 'info' | 'warning' | 'success' | 'error';
    title: string;
    message: string;
    read: boolean;
    createdAt: string;
    actionUrl?: string;
}

export interface AIMessage {
    id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    timestamp: number;
}

export interface AIContext {
    currentScreen: string;
    userRole: UserRole;
    userName: string;
    groups: string[];
    genericStats: Record<string, number>;
}
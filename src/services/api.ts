import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import type { User, LoginCredentials, AuthState } from '../shared/types';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

class ApiService {
    private client: AxiosInstance;
    private refreshPromise: Promise<string> | null = null;

    constructor() {
        this.client = axios.create({
            baseURL: API_BASE_URL,
            headers: {
                'Content-Type': 'application/json',
            },
            withCredentials: true,
        });

        this.setupInterceptors();
    }

    private setupInterceptors() {
        this.client.interceptors.request.use(
            (config: InternalAxiosRequestConfig) => {
                const token = localStorage.getItem('accessToken');
                if (token && config.headers) {
                    config.headers.Authorization = `Bearer ${token}`;
                }
                return config;
            },
            (error) => Promise.reject(error)
        );

        this.client.interceptors.response.use(
            (response) => response,
            async (error: AxiosError) => {
                const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

                if (error.response?.status === 401 && !originalRequest._retry) {
                    originalRequest._retry = true;

                    try {
                        const newToken = await this.refreshAccessToken();
                        if (originalRequest.headers) {
                            originalRequest.headers.Authorization = `Bearer ${newToken}`;
                        }
                        return this.client(originalRequest);
                    } catch (refreshError) {
                        this.clearAuth();
                        window.location.href = '/login';
                        return Promise.reject(refreshError);
                    }
                }

                return Promise.reject(error);
            }
        );
    }

    private async refreshAccessToken(): Promise<string> {
        if (this.refreshPromise) {
            return this.refreshPromise;
        }

        this.refreshPromise = (async () => {
            const refreshToken = localStorage.getItem('refreshToken');
            if (!refreshToken) {
                throw new Error('No refresh token');
            }

            const response = await axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken }, { withCredentials: true });
            const { accessToken, refreshToken: newRefreshToken } = response.data;

            localStorage.setItem('accessToken', accessToken);
            localStorage.setItem('refreshToken', newRefreshToken);

            return accessToken;
        })();

        try {
            return await this.refreshPromise;
        } finally {
            this.refreshPromise = null;
        }
    }

    private clearAuth() {
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('user');
    }

    async login(credentials: LoginCredentials): Promise<{ user: User; accessToken: string; refreshToken: string }> {
        const response = await this.client.post('/auth/login', credentials);
        const { user, accessToken, refreshToken } = response.data;

        localStorage.setItem('accessToken', accessToken);
        localStorage.setItem('refreshToken', refreshToken);
        localStorage.setItem('user', JSON.stringify(user));

        return { user, accessToken, refreshToken };
    }

    async register(data: LoginCredentials & { name: string }): Promise<{ user: User; accessToken: string; refreshToken: string }> {
        const response = await this.client.post('/auth/register', data);
        const { user, accessToken, refreshToken } = response.data;

        localStorage.setItem('accessToken', accessToken);
        localStorage.setItem('refreshToken', refreshToken);
        localStorage.setItem('user', JSON.stringify(user));

        return { user, accessToken, refreshToken };
    }

    async logout(): Promise<void> {
        try {
            await this.client.post('/auth/logout');
        } finally {
            this.clearAuth();
        }
    }

    async getMe(): Promise<User> {
        const response = await this.client.get('/auth/me');
        return response.data;
    }

    async getGroups(): Promise<any[]> {
        const response = await this.client.get('/groups');
        return response.data;
    }

    async getStudents(groupId?: string): Promise<any[]> {
        const response = await this.client.get('/students', { params: { groupId } });
        return response.data;
    }

    async getMessages(chatId: string): Promise<any[]> {
        const response = await this.client.get(`/messages/${chatId}`);
        return response.data;
    }

    async sendMessage(chatId: string, text: string, replyToId?: string): Promise<any> {
        const response = await this.client.post(`/messages/${chatId}`, { text, replyToId });
        return response.data;
    }

    async getAttendance(groupId: string, date: string): Promise<any[]> {
        const response = await this.client.get('/attendance', { params: { groupId, date } });
        return response.data;
    }

    async markAttendance(data: { studentId: string; groupId: string; date: string; status: string }): Promise<any> {
        const response = await this.client.post('/attendance', data);
        return response.data;
    }

    async getGrades(groupId: string): Promise<any[]> {
        const response = await this.client.get('/grades', { params: { groupId } });
        return response.data;
    }

    async getPayments(groupId?: string): Promise<any[]> {
        const response = await this.client.get('/payments', { params: { groupId } });
        return response.data;
    }

    async getTeacherShares(): Promise<any[]> {
        const response = await this.client.get('/teacher-shares');
        return response.data;
    }

    async getTimetable(teacherId?: string): Promise<any[]> {
        const response = await this.client.get('/timetable', { params: { teacherId } });
        return response.data;
    }

    async getRanking(league?: string): Promise<any[]> {
        const response = await this.client.get('/ranking', { params: { league } });
        return response.data;
    }

    async getNotifications(): Promise<any[]> {
        const response = await this.client.get('/notifications');
        return response.data;
    }

    async markNotificationRead(id: string): Promise<void> {
        await this.client.patch(`/notifications/${id}/read`);
    }

    async aiChat(messages: any[], context?: any): Promise<string> {
        const response = await this.client.post('/ai/chat', { messages, context });
        return response.data.content;
    }

    getClient(): AxiosInstance {
        return this.client;
    }
}

export const api = new ApiService();
export default api;
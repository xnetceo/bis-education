import { Router, Request, Response } from 'express';

const router = Router();

// AI Assistant endpoint with privacy controls
router.post('/chat', async (req: Request, res: Response) => {
    try {
        const { messages, context } = req.body;

        if (!messages || !Array.isArray(messages)) {
            return res.status(400).json({ message: 'Messages array is required' });
        }

        // Sanitize context - only allow safe, non-PII data
        const sanitizedContext = context ? {
            currentScreen: context.currentScreen || 'unknown',
            userRole: context.userRole || 'staff',
            userName: context.userName || 'Teacher',
            groups: Array.isArray(context.groups) ? context.groups.slice(0, 10) : [],
            genericStats: context.genericStats || {},
        } : {};

        // System prompt for the AI assistant
        const systemPrompt = `You are BIS AI Assistant, a helpful teaching assistant for BIS English School teachers.
    
Your capabilities:
- Answer questions about app usage and features
- Help create lesson plans, homework, and materials
- Analyze teaching data and provide insights
- Navigate users to relevant screens
- Explain educational concepts

Privacy rules:
- NEVER ask for or store personal data, passwords, or tokens
- NEVER access browser APIs, localStorage, or cookies
- ONLY use the sanitized context provided
- Keep responses concise and practical
- If unsure, ask clarifying questions

Current context:
- Screen: ${sanitizedContext.currentScreen}
- Role: ${sanitizedContext.userRole}
- Teacher: ${sanitizedContext.userName}
- Groups: ${sanitizedContext.groups.join(', ') || 'none'}
- Stats: ${JSON.stringify(sanitizedContext.genericStats)}`;

        // In production, call NVIDIA NIM API here
        // For now, return a mock response
        const mockResponses = [
            "I can help you with that! Based on your current screen (${sanitizedContext.currentScreen}), I suggest...",
            "For your ${sanitizedContext.groups.length} groups, I recommend...",
            "As a ${sanitizedContext.userRole}, you might want to...",
        ];

        const response = mockResponses[Math.floor(Math.random() * mockResponses.length)]
            .replace(/\$\{sanitizedContext\.currentScreen\}/g, sanitizedContext.currentScreen)
            .replace(/\$\{sanitizedContext\.groups\.length\}/g, sanitizedContext.groups.length.toString())
            .replace(/\$\{sanitizedContext\.userRole\}/g, sanitizedContext.userRole);

        res.json({ content: response });
    } catch (error) {
        console.error('AI chat error:', error);
        res.status(500).json({ message: 'AI service temporarily unavailable' });
    }
});

export default router;
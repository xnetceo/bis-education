export async function askNvidiaAI({ prompt, messages }) {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      prompt,
      messages,
    }),
  });

  if (!response.ok) {
    throw new Error(`Backend AI xatosi: ${response.status}`);
  }

  const data = await response.json();
  return (data?.reply || data?.content || '').trim();
}

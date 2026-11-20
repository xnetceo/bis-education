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

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || `AI server xatosi (${response.status})`);
  }

  return (data?.reply || data?.content || '').trim();
}

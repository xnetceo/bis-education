// BIS Staff - NVIDIA NIM AI Service (Vision & Chat)
const NVIDIA_API_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
export const NVIDIA_VISION_MODEL = "mistralai/mistral-large-4-1t-a52b";
export const NVIDIA_CODE_MODEL = "mistralai/codestral-22b-instruct-v0.1";

export async function askNvidiaAI({ prompt, imageBase64, model = NVIDIA_VISION_MODEL }) {
  const apiKey = import.meta.env.VITE_NVIDIA_API_KEY || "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";

  const content = [];
  if (prompt) {
    content.push({ type: "text", text: prompt });
  }
  if (imageBase64) {
    const url = imageBase64.startsWith("data:") ? imageBase64 : `data:image/jpeg;base64,${imageBase64}`;
    content.push({
      type: "image_url",
      image_url: { url }
    });
  }

  const response = await fetch(NVIDIA_API_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "user",
          content: content.length === 1 && content[0].type === "text" ? content[0].text : content
        }
      ],
      max_tokens: 4096,
      temperature: 0.5
    })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData?.message || `NVIDIA API xatosi (${response.status})`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || "";
}

use reqwest::Client;
use serde_json::{json, Value};

use crate::router::{
    strip_think_blocks, RouteDecision, MODEL_KIMI_PRO, MODEL_PRIMARY_VISION, NVIDIA_NIM_ENDPOINT,
};

pub async fn call_nvidia_nim(
    client: &Client,
    api_key: &str,
    route: &RouteDecision,
    messages: &[Value],
) -> Result<(String, String), (u16, String)> {
    let mut last_status = 502u16;
    let mut last_err = "NVIDIA NIM javob bermadi".to_string();

    for &model in &route.model_chain {
        let is_vision = model == MODEL_PRIMARY_VISION || model == MODEL_KIMI_PRO;
        let model_messages: Vec<Value> = if route.has_image && !is_vision {
            messages
                .iter()
                .map(|m| {
                    if let Some(arr) = m.get("content").and_then(|c| c.as_array()) {
                        let txt = arr
                            .iter()
                            .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                            .collect::<Vec<_>>()
                            .join("\n");
                        json!({ "role": m["role"], "content": if txt.is_empty() { "Rasm tahlili" } else { &txt } })
                    } else {
                        m.clone()
                    }
                })
                .collect()
        } else {
            messages.to_vec()
        };

        let mut body = json!({
            "model": model,
            "messages": model_messages,
            "max_tokens": route.max_tokens,
            "temperature": route.temperature,
            "stream": false
        });
        if model.to_lowercase().contains("nemotron") {
            if let Some(obj) = body.as_object_mut() {
                obj.insert(
                    "chat_template_kwargs".to_string(),
                    json!({ "enable_thinking": false }),
                );
            }
        }

        match client
            .post(NVIDIA_NIM_ENDPOINT)
            .header("Authorization", format!("Bearer {}", api_key))
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .json(&body)
            .send()
            .await
        {
            Ok(resp) => {
                let status = resp.status().as_u16();
                if resp.status().is_success() {
                    if let Ok(parsed) = resp.json::<Value>().await {
                        let raw = parsed
                            .pointer("/choices/0/message/content")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        let clean = strip_think_blocks(raw);
                        if !clean.is_empty() {
                            return Ok((clean, model.to_string()));
                        }
                    }
                } else {
                    last_status = status;
                    last_err = resp.text().await.unwrap_or_default();
                    if status == 401 || status == 403 {
                        return Err((status, last_err));
                    }
                }
            }
            Err(e) => {
                last_err = e.to_string();
            }
        }
    }

    Err((last_status, last_err))
}

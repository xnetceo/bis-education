mod nvidia;
mod router;
mod supabase;

use axum::{
    extract::State,
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{env, net::SocketAddr, sync::Arc, time::Duration};
use tower_http::cors::CorsLayer;

use crate::nvidia::call_nvidia_nim;
use crate::router::{
    build_role_scoped_system_prompt, choose_ai_route, MODEL_MISTRAL_LARGE, MODEL_PRIMARY_TEXT,
    MODEL_PRIMARY_VISION,
};
use crate::supabase::load_role_scoped_context;

struct AppState {
    http: Client,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatPayload {
    #[serde(default)]
    prompt: String,
    #[serde(default)]
    message: String,
    #[serde(default = "default_mode")]
    mode: String,
    image_data_url: Option<String>,
    image_url: Option<String>,
    #[serde(default)]
    messages: Vec<Value>,
    #[serde(default)]
    user: Value,
    platform_state: Option<Value>,
}

fn default_mode() -> String {
    "chat".to_string()
}

async fn handle_health() -> Json<Value> {
    let key_present = env::var("NVIDIA_API_KEY")
        .map(|k| !k.trim().is_empty())
        .unwrap_or(false);
    Json(json!({
        "ok": true,
        "engine": "rust-ai-router",
        "models": {
            "primaryText": MODEL_PRIMARY_TEXT,
            "primaryVision": MODEL_PRIMARY_VISION,
            "fallbackLarge": [MODEL_MISTRAL_LARGE]
        },
        "nvidiaKeyConfigured": key_present
    }))
}

async fn handle_chat(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<ChatPayload>,
) -> (StatusCode, Json<Value>) {
    let prompt = if !payload.prompt.trim().is_empty() {
        payload.prompt.trim().to_string()
    } else {
        payload.message.trim().to_string()
    };
    let image = payload
        .image_data_url
        .as_deref()
        .or(payload.image_url.as_deref());

    if prompt.is_empty() && image.map(|s| s.trim().is_empty()).unwrap_or(true) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "Savol matnini kiriting" })),
        );
    }

    let api_key = env::var("NVIDIA_API_KEY")
        .or_else(|_| env::var("VITE_NVIDIA_API_KEY"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if api_key.is_empty() {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "ok": false, "error": "NVIDIA_API_KEY ulanmagan." })),
        );
    }

    let route = choose_ai_route(&prompt, &payload.mode, image);
    let ctx = load_role_scoped_context(&state.http, &payload.user, payload.platform_state.as_ref()).await;
    let students_count = ctx.students.len();
    let groups_count = ctx.groups.len();
    let system_prompt = build_role_scoped_system_prompt(
        &ctx.user,
        &ctx.role,
        &ctx.groups,
        &ctx.schedules,
        &ctx.students,
        &ctx.payouts,
        &ctx.records,
        &route,
    );

    let mut nim_messages = vec![json!({ "role": "system", "content": system_prompt })];
    let start_idx = payload.messages.len().saturating_sub(14);
    for item in &payload.messages[start_idx..] {
        let txt = item
            .get("content")
            .or_else(|| item.get("text"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        if txt.is_empty() {
            continue;
        }
        let r = match item.get("role").and_then(|v| v.as_str()) {
            Some("assistant") | Some("model") => "assistant",
            _ => "user",
        };
        nim_messages.push(json!({ "role": r, "content": txt }));
    }

    if let Some(img_url) = image.filter(|s| !s.trim().is_empty()) {
        nim_messages.push(json!({
            "role": "user",
            "content": [
                { "type": "text", "text": if prompt.is_empty() { "Ushbu rasmni tahlil qilib ber." } else { &prompt } },
                { "type": "image_url", "image_url": { "url": img_url } }
            ]
        }));
    } else {
        nim_messages.push(json!({ "role": "user", "content": prompt }));
    }

    match call_nvidia_nim(&state.http, &api_key, &route, &nim_messages).await {
        Ok((reply, model_used)) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "reply": reply,
                "model": model_used,
                "routedModel": route.primary_model,
                "routeTier": route.tier,
                "routeReason": route.reason,
                "engine": "rust-ai-router",
                "dbStats": {
                    "studentsCount": students_count,
                    "groupsCount": groups_count,
                    "dbConnected": true
                }
            })),
        ),
        Err((status, _)) => {
            let code = StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY);
            (
                code,
                Json(json!({ "ok": false, "error": "AI javob berishda xatolik yuz berdi. Qaytadan urining." })),
            )
        }
    }
}

#[tokio::main]
async fn main() {
    let port: u16 = env::var("AI_ENGINE_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(4090);

    let http = Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .expect("reqwest client");

    let state = Arc::new(AppState { http });
    let app = Router::new()
        .route("/health", get(handle_health))
        .route("/v1/ai/chat", post(handle_chat))
        .layer(CorsLayer::permissive())
        .with_state(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    println!(
        "[BIS Rust AI Router] Listening on http://{} (text={}, vision={})",
        addr, MODEL_PRIMARY_TEXT, MODEL_PRIMARY_VISION
    );
    let listener = tokio::net::TcpListener::bind(addr).await.expect("bind");
    axum::serve(listener, app).await.expect("serve");
}

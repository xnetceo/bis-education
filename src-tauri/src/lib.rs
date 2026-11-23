mod ai_router;

use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopRuntimeInfo {
    platform: String,
    arch: String,
    engine: String,
    deep_model: String,
    fast_model: String,
}

#[tauri::command]
fn get_desktop_runtime_info() -> DesktopRuntimeInfo {
    DesktopRuntimeInfo {
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        engine: "tauri-rust-v2".to_string(),
        deep_model: ai_router::MODEL_KIMI_PRO.to_string(),
        fast_model: ai_router::MODEL_NEMOTRON_LIGHTNING.to_string(),
    }
}

#[tauri::command]
fn route_ai_intent(prompt: String, mode: String, has_image: bool) -> ai_router::DesktopRoutePreview {
    ai_router::decide_route(&prompt, &mode, has_image)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_desktop_runtime_info,
            route_ai_intent
        ])
        .run(tauri::generate_context!())
        .expect("error while running BIS Teacher desktop application");
}

use serde::Serialize;

pub const MODEL_KIMI_PRO: &str = "moonshotai/kimi-k3.1-pro";
pub const MODEL_NEMOTRON_LIGHTNING: &str = "nvidia/nemotron-3.5-lightning-30b-a3b";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRoutePreview {
    pub tier: String,
    pub primary_model: String,
    pub reason: String,
    pub has_image: bool,
}

pub fn decide_route(prompt: &str, mode: &str, has_image: bool) -> DesktopRoutePreview {
    if has_image {
        return DesktopRoutePreview {
            tier: "deep_analysis".into(),
            primary_model: MODEL_KIMI_PRO.into(),
            reason: "vision_image_attached".into(),
            has_image: true,
        };
    }

    let m = mode.trim().to_lowercase();
    if matches!(
        m.as_str(),
        "analysis" | "tahlil" | "improve" | "yaxshilash" | "salary" | "oylik" | "monthly_report" | "grade_test"
    ) {
        return DesktopRoutePreview {
            tier: "deep_analysis".into(),
            primary_model: MODEL_KIMI_PRO.into(),
            reason: format!("explicit_mode:{}", m),
            has_image: false,
        };
    }

    let lower = prompt.to_lowercase();
    if [
        "tahlil",
        "yaxshilash",
        "oylik hisobot",
        "oylik maosh",
        "hisobot",
        "moliya",
        "diagnostika",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
    {
        return DesktopRoutePreview {
            tier: "deep_analysis".into(),
            primary_model: MODEL_KIMI_PRO.into(),
            reason: "analysis_intent_detected".into(),
            has_image: false,
        };
    }

    DesktopRoutePreview {
        tier: "fast_chat".into(),
        primary_model: MODEL_NEMOTRON_LIGHTNING.into(),
        reason: "fast_chat_default".into(),
        has_image: false,
    }
}

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const NVIDIA_NIM_ENDPOINT: &str = "https://integrate.api.nvidia.com/v1/chat/completions";
pub const MODEL_KIMI_PRO: &str = "moonshotai/kimi-k3.1-pro";
pub const MODEL_NEMOTRON_LIGHTNING: &str = "nvidia/nemotron-3.5-lightning-30b-a3b";

pub const KIMI_FALLBACK_CHAIN: &[&str] = &[
    MODEL_KIMI_PRO,
    "moonshotai/kimi-k2-instruct",
    "nvidia/nemotron-3-ultra-550b-a55b",
    "nvidia/llama-3.3-nemotron-super-49b-v1.5",
    "meta/llama-3.3-70b-instruct",
];

pub const LIGHTNING_FALLBACK_CHAIN: &[&str] = &[
    MODEL_NEMOTRON_LIGHTNING,
    "nvidia/nemotron-3-ultra-550b-a55b",
    "nvidia/llama-3.3-nemotron-super-49b-v1.5",
    "meta/llama-3.3-70b-instruct",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RouteTier {
    DeepAnalysis,
    FastChat,
}

#[derive(Debug, Clone, Serialize)]
pub struct RouteDecision {
    pub tier: RouteTier,
    pub primary_model: &'static str,
    pub model_chain: Vec<&'static str>,
    pub reason: String,
    pub has_image: bool,
    pub max_tokens: u32,
    pub temperature: f32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CanonicalRole {
    Admin,
    Teacher,
    Student,
}

pub fn normalize_role(raw: Option<&str>) -> CanonicalRole {
    match raw.unwrap_or("").trim().to_lowercase().as_str() {
        "admin" | "director" | "super_admin" | "owner" | "accountant" => CanonicalRole::Admin,
        r if r.contains("student") || r.contains("oquvchi") => CanonicalRole::Student,
        _ => CanonicalRole::Teacher,
    }
}

pub fn choose_ai_route(prompt: &str, mode: &str, image_data_url: Option<&str>) -> RouteDecision {
    let clean_mode = mode.trim().to_lowercase();
    let has_image = image_data_url.map(|s| !s.trim().is_empty()).unwrap_or(false);

    if has_image {
        return RouteDecision {
            tier: RouteTier::DeepAnalysis,
            primary_model: MODEL_KIMI_PRO,
            model_chain: KIMI_FALLBACK_CHAIN.to_vec(),
            reason: "vision_image_attached".to_string(),
            has_image: true,
            max_tokens: 2048,
            temperature: 0.35,
        };
    }

    let explicit_deep = matches!(
        clean_mode.as_str(),
        "analysis"
            | "tahlil"
            | "improve"
            | "yaxshilash"
            | "salary"
            | "oylik"
            | "monthly_report"
            | "grade_test"
            | "vision"
    );

    if explicit_deep {
        return RouteDecision {
            tier: RouteTier::DeepAnalysis,
            primary_model: MODEL_KIMI_PRO,
            model_chain: KIMI_FALLBACK_CHAIN.to_vec(),
            reason: format!("explicit_mode:{}", clean_mode),
            has_image: false,
            max_tokens: 2200,
            temperature: 0.35,
        };
    }

    let lower = prompt.to_lowercase();
    let deep_keywords = [
        "tahlil",
        "yaxshilash",
        "oylik hisobot",
        "oylik maosh",
        "oylik ulush",
        "hisobot",
        "moliya",
        "daromad",
        "strategiya",
        "diagnostika",
        "xatolarini",
        "chuqur",
        "monthly report",
        "analyze",
    ];

    if deep_keywords.iter().any(|kw| lower.contains(kw)) {
        return RouteDecision {
            tier: RouteTier::DeepAnalysis,
            primary_model: MODEL_KIMI_PRO,
            model_chain: KIMI_FALLBACK_CHAIN.to_vec(),
            reason: "analysis_intent_detected".to_string(),
            has_image: false,
            max_tokens: 2000,
            temperature: 0.4,
        };
    }

    RouteDecision {
        tier: RouteTier::FastChat,
        primary_model: MODEL_NEMOTRON_LIGHTNING,
        model_chain: LIGHTNING_FALLBACK_CHAIN.to_vec(),
        reason: "fast_chat_default".to_string(),
        has_image: false,
        max_tokens: 1400,
        temperature: 0.5,
    }
}

pub fn strip_think_blocks(raw: &str) -> String {
    let mut out = raw.to_string();
    while let Some(start) = out.to_lowercase().find("<think>") {
        if let Some(rel_end) = out[start..].to_lowercase().find("</think>") {
            out.replace_range(start..start + rel_end + "</think>".len(), "");
        } else {
            break;
        }
    }
    out.replace(['„', '“', '”', '‟'], "\"")
        .trim()
        .to_string()
}

pub fn build_role_scoped_system_prompt(
    user: &Value,
    role: &CanonicalRole,
    groups: &[Value],
    schedules: &[Value],
    students: &[Value],
    payouts: &[Value],
    records: &[Value],
    route: &RouteDecision,
) -> String {
    let name = user
        .get("name")
        .or_else(|| user.get("full_name"))
        .and_then(|v| v.as_str())
        .unwrap_or("Foydalanuvchi");
    let role_label = match role {
        CanonicalRole::Admin => "Administrator / Direktor",
        CanonicalRole::Teacher => "O'qituvchi",
        CanonicalRole::Student => "O'quvchi",
    };

    let mut lines = vec![
        "Sen BIS English School o'quv markazining rasmiy AI yordamchisisiz (BIS AI).".to_string(),
        match route.tier {
            RouteTier::DeepAnalysis => {
                "CHUQUR TAHLIL REJIMI: Aniq raqamlar, asosiy xulosalar va amaliy qadamlar bilan ixcham, tartibli javob ber.".to_string()
            }
            RouteTier::FastChat => {
                "TEZKOR SUHBAT REJIMI: Oddiy savolga 2-4 gapdan oshmaydigan tabiiy, lo'nda va aniq javob qaytar.".to_string()
            }
        },
        "QAT'IY QOIDALAR: 1) Qisqa va aniq javob ber (oddiy savolga 2-4 gap, foydalanuvchi 'batafsil' demaguncha uzun ro'yxat/jadval yozma). 2) Faqat toza adabiy o'zbek tilida yoz, so'zma-so'z xato tarjima qilma. 3) Emojilarni umuman ishlatma va ortiqcha --- chiziqlar qo'yma. 4) Bazadagi ma'lumotlarni faqat foydalanuvchi shu haqida so'ragandagina ishlat, oddiy suhbatga fayl nomlarini aralashtirma.".to_string(),
        format!("FOYDALANUVCHI: {} | Rol: {}", name, role_label),
    ];

    if !groups.is_empty() {
        lines.push(format!("\nGURUHLAR ({} ta):", groups.len()));
        for g in groups.iter().take(25) {
            let code = g
                .get("group_code")
                .or_else(|| g.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("—");
            let time = g
                .get("time")
                .or_else(|| g.get("lesson_start_time"))
                .and_then(|v| v.as_str())
                .unwrap_or("—");
            lines.push(format!("- {} | Vaqt: {}", code, time));
        }
    }

    if !schedules.is_empty() {
        lines.push(format!("\nDARS JADVALI ({} ta):", schedules.len()));
        for s in schedules.iter().take(20) {
            let date = s.get("lesson_date").and_then(|v| v.as_str()).unwrap_or("—");
            let topic = s
                .get("topic_title")
                .or_else(|| s.get("title"))
                .and_then(|v| v.as_str())
                .unwrap_or("Dars");
            lines.push(format!("- [{}] {}", date, topic));
        }
    }

    if matches!(role, CanonicalRole::Teacher | CanonicalRole::Admin) {
        if !students.is_empty() {
            lines.push(format!("\nO'QUVCHILAR ({} nafar):", students.len()));
            for st in students.iter().take(40) {
                let sname = st.get("name").and_then(|v| v.as_str()).unwrap_or("—");
                let grp = st.get("group").and_then(|v| v.as_str()).unwrap_or("—");
                let rating = st.get("rating").and_then(|v| v.as_i64()).unwrap_or(0);
                lines.push(format!("- {} ({}) | Ball: {}%", sname, grp, rating));
            }
        }
        if !records.is_empty() {
            lines.push(format!("\nBAHOLAR VA DAVOMAT ({} ta oxirgi yozuv):", records.len()));
            for rec in records.iter().take(20) {
                let att = rec.get("attendance_status").and_then(|v| v.as_str()).unwrap_or("—");
                let score = rec.get("lesson_score").and_then(|v| v.as_i64()).unwrap_or(0);
                lines.push(format!("- Davomat: {} | Ball: {}", att, score));
            }
        }
        if !payouts.is_empty() {
            lines.push("\nOYLIK HISOBOTLARI:".to_string());
            for p in payouts.iter().take(12) {
                let month = p
                    .get("month_label")
                    .or_else(|| p.get("payout_month"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Joriy oy");
                let net = p
                    .get("net_payout_som")
                    .or_else(|| p.get("payout_amount"))
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                lines.push(format!("- {}: {} so'm", month, net));
            }
        }
    }

    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn routes_image_to_kimi_pro() {
        let d = choose_ai_route("Tekshirib ber", "chat", Some("data:image/png;base64,AAA"));
        assert_eq!(d.primary_model, MODEL_KIMI_PRO);
        assert_eq!(d.tier, RouteTier::DeepAnalysis);
        assert!(d.has_image);
    }

    #[test]
    fn routes_monthly_report_to_kimi_pro() {
        let d = choose_ai_route("Oylik hisobotimni chiqar", "oylik", None);
        assert_eq!(d.primary_model, MODEL_KIMI_PRO);
        assert_eq!(d.tier, RouteTier::DeepAnalysis);
    }

    #[test]
    fn routes_quick_chat_to_nemotron_lightning() {
        let d = choose_ai_route("Bugungi jadvalim qanday?", "chat", None);
        assert_eq!(d.primary_model, MODEL_NEMOTRON_LIGHTNING);
        assert_eq!(d.tier, RouteTier::FastChat);
    }

    #[test]
    fn student_prompt_excludes_payouts() {
        let route = choose_ai_route("Oylik hisobot", "oylik", None);
        let prompt = build_role_scoped_system_prompt(
            &json!({"name": "Sardor", "role": "student"}),
            &CanonicalRole::Student,
            &[],
            &[],
            &[],
            &[json!({"month_label": "Noyabr", "net_payout_som": 5000000})],
            &[],
            &route,
        );
        assert!(!prompt.contains("OYLIK HISOBOTLARI"));
        assert!(!prompt.contains("5000000"));
    }
}

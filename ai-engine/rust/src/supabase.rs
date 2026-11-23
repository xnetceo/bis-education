use reqwest::Client;
use serde_json::Value;
use std::env;

use crate::router::{normalize_role, CanonicalRole};

pub struct SupabaseContext {
    pub user: Value,
    pub role: CanonicalRole,
    pub groups: Vec<Value>,
    pub schedules: Vec<Value>,
    pub students: Vec<Value>,
    pub payouts: Vec<Value>,
    pub records: Vec<Value>,
}

fn supabase_config() -> Option<(String, String)> {
    let raw_url = env::var("SUPABASE_URL")
        .or_else(|_| env::var("VITE_SUPABASE_URL"))
        .ok()?
        .trim()
        .to_string();
    let key = env::var("SUPABASE_SERVICE_ROLE_KEY")
        .or_else(|_| env::var("SUPABASE_SECRET_KEY"))
        .ok()?
        .trim()
        .to_string();
    if raw_url.is_empty() || key.is_empty() {
        return None;
    }
    let clean_url = raw_url.trim_end_matches('/').to_string();
    Some((clean_url, key))
}

async fn query_rest(client: &Client, url: &str, key: &str, path: &str) -> Vec<Value> {
    let full = format!("{}/rest/v1/{}", url, path);
    match client
        .get(&full)
        .header("apikey", key)
        .header("Authorization", format!("Bearer {}", key))
        .header("Accept", "application/json")
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => resp.json::<Vec<Value>>().await.unwrap_or_default(),
        _ => Vec::new(),
    }
}

pub async fn load_role_scoped_context(
    client: &Client,
    incoming_user: &Value,
    platform_state: Option<&Value>,
) -> SupabaseContext {
    let mut verified_user = incoming_user.clone();
    let user_uuid = incoming_user
        .get("uuid")
        .or_else(|| incoming_user.get("user_id"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    let mut payouts = Vec::new();
    let mut schedules = Vec::new();
    let mut records = Vec::new();

    if let Some((sb_url, sb_key)) = supabase_config() {
        if !user_uuid.is_empty() {
            let encoded = urlencoding::encode(&user_uuid);
            let rows = query_rest(
                client,
                &sb_url,
                &sb_key,
                &format!(
                    "users?user_id=eq.{}&select=user_id,display_code,role,full_name,branch_name,base_salary_share_pct&limit=1",
                    encoded
                ),
            )
            .await;
            if let Some(row) = rows.first() {
                if let Some(obj) = verified_user.as_object_mut() {
                    if let Some(r) = row.get("role") {
                        obj.insert("dbRole".to_string(), r.clone());
                    }
                    if let Some(n) = row.get("full_name") {
                        obj.insert("name".to_string(), n.clone());
                    }
                }
            }
        }

        let role_check = normalize_role(
            verified_user
                .get("dbRole")
                .or_else(|| verified_user.get("role"))
                .and_then(|v| v.as_str()),
        );

        match role_check {
            CanonicalRole::Admin => {
                let (p, s, r) = tokio::join!(
                    query_rest(client, &sb_url, &sb_key, "teacher_monthly_payouts?select=*&order=created_at.desc&limit=12"),
                    query_rest(client, &sb_url, &sb_key, "group_lesson_schedule?select=*&order=lesson_date.desc&limit=20"),
                    query_rest(client, &sb_url, &sb_key, "lesson_student_records?select=*&order=created_at.desc&limit=25"),
                );
                payouts = p;
                schedules = s;
                records = r;
            }
            CanonicalRole::Teacher if !user_uuid.is_empty() => {
                let encoded = urlencoding::encode(&user_uuid);
                let (p, s, r) = tokio::join!(
                    query_rest(
                        client,
                        &sb_url,
                        &sb_key,
                        &format!("teacher_monthly_payouts?teacher_id=eq.{}&select=*&order=created_at.desc&limit=12", encoded)
                    ),
                    query_rest(client, &sb_url, &sb_key, "group_lesson_schedule?select=*&order=lesson_date.desc&limit=20"),
                    query_rest(client, &sb_url, &sb_key, "lesson_student_records?select=*&order=created_at.desc&limit=20"),
                );
                payouts = p;
                schedules = s;
                records = r;
            }
            _ => {}
        }
    }

    let role = normalize_role(
        verified_user
            .get("dbRole")
            .or_else(|| verified_user.get("role"))
            .and_then(|v| v.as_str()),
    );

    let groups = platform_state
        .and_then(|s| s.get("groups"))
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let students = if role == CanonicalRole::Student {
        Vec::new()
    } else {
        platform_state
            .and_then(|s| s.get("students"))
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default()
    };

    if role == CanonicalRole::Student {
        payouts.clear();
        records.clear();
    }

    SupabaseContext {
        user: verified_user,
        role,
        groups,
        schedules,
        students,
        payouts,
        records,
    }
}

//! Experimental result application only. HTTP/auth/ownership remain in the Node API.
use serde_json::Value;
use sqlx::PgPool;
use std::time::Duration;

pub fn validator() -> Result<jsonschema::Validator, Box<dyn std::error::Error + Send + Sync>> {
    let schema: Value = serde_json::from_str(include_str!(
        "../../../contracts/grading-result.schema.json"
    ))?;
    Ok(jsonschema::draft202012::options()
        .should_validate_formats(true)
        .build(&schema)?)
}
fn text(v: &Value, name: &str) -> Option<String> {
    v.get(name).and_then(Value::as_str).map(str::to_owned)
}
fn bounded(v: &Value, name: &str, limit: usize) -> Option<String> {
    text(v, name)
        .map(|s| String::from_utf16_lossy(&s.encode_utf16().take(limit).collect::<Vec<_>>()))
}
fn integer(v: &Value, name: &str) -> Result<Option<i32>, &'static str> {
    match v.get(name).filter(|v| !v.is_null()) {
        None => Ok(None),
        Some(v) => v
            .as_i64()
            .and_then(|n| i32::try_from(n).ok())
            .map(Some)
            .ok_or("invalid_integer"),
    }
}
#[derive(Debug, PartialEq)]
pub enum Outcome {
    Applied,
    Ignored,
    Invalid,
}

pub async fn apply(
    pool: &PgPool,
    check: &jsonschema::Validator,
    raw: &str,
) -> Result<Outcome, sqlx::Error> {
    let event: Value = match serde_json::from_str(raw) {
        Ok(v) => v,
        Err(_) => return Ok(Outcome::Invalid),
    };
    if !check.is_valid(&event) {
        return Ok(Outcome::Invalid);
    }
    // All numeric narrowing is checked before the transaction. Never turn overflow into NULL.
    let attempt = match integer(&event, "attempt") {
        Ok(Some(n)) => n,
        _ => return Ok(Outcome::Invalid),
    };
    let result = apply_valid(pool, &event, attempt).await;
    match result {
        Err(sqlx::Error::Database(ref e))
            if e.code()
                .is_some_and(|c| c.starts_with("22") || c.starts_with("23")) =>
        {
            Ok(Outcome::Invalid)
        }
        other => other,
    }
}
async fn apply_valid(pool: &PgPool, e: &Value, attempt: i32) -> Result<Outcome, sqlx::Error> {
    if e["event"] == "started" {
        let n = sqlx::query("UPDATE submissions SET status='running', started_at=COALESCE(started_at,$3::text::timestamptz), worker_id=$4 WHERE id=$1::text::uuid AND attempt=$2 AND status='queued'")
            .bind(text(e,"submission_id")).bind(attempt).bind(text(e,"emitted_at")).bind(text(e,"worker_id"))
            .execute(pool).await?.rows_affected();
        return Ok(if n > 0 {
            Outcome::Applied
        } else {
            Outcome::Ignored
        });
    }
    for field in [
        "passed_count",
        "total_count",
        "max_time_ms",
        "max_memory_kb",
    ] {
        if integer(e, field).is_err() {
            return Ok(Outcome::Invalid);
        }
    }
    let tests = match e["test_results"].as_array() {
        Some(v) => v,
        None => return Ok(Outcome::Invalid),
    };
    for t in tests {
        for field in ["order", "time_ms", "memory_kb", "exit_code", "signal"] {
            if integer(t, field).is_err() {
                return Ok(Outcome::Invalid);
            }
        }
    }
    let mut tx = pool.begin().await?;
    // Server-side statement timeout prevents an unbounded lock/DB stall.
    sqlx::query("SET LOCAL statement_timeout = '5s'")
        .execute(&mut *tx)
        .await?;
    let n = sqlx::query("UPDATE submissions SET status=$3::text::submission_status, score=$4::float8::numeric, passed_count=$5, total_count=$6, max_time_ms=$7, max_memory_kb=$8, compile_output=$9, system_message=$10, worker_id=$11, started_at=COALESCE(started_at,$12::text::timestamptz), finished_at=$13::text::timestamptz WHERE id=$1::text::uuid AND attempt=$2 AND status IN ('queued','running')")
        .bind(text(e,"submission_id")).bind(attempt).bind(text(e,"verdict")).bind(e["score"].as_f64())
        .bind(integer(e,"passed_count").ok().flatten()).bind(integer(e,"total_count").ok().flatten())
        .bind(integer(e,"max_time_ms").ok().flatten()).bind(integer(e,"max_memory_kb").ok().flatten())
        .bind(bounded(e,"compile_output",8192)).bind(bounded(e,"system_message",2000)).bind(text(e,"worker_id"))
        .bind(text(e,"started_at")).bind(text(e,"finished_at")).execute(&mut *tx).await?.rows_affected();
    if n == 0 {
        tx.rollback().await?;
        return Ok(Outcome::Ignored);
    }
    sqlx::query("DELETE FROM submission_test_results WHERE submission_id=$1::text::uuid")
        .bind(text(e, "submission_id"))
        .execute(&mut *tx)
        .await?;
    for t in tests {
        sqlx::query("INSERT INTO submission_test_results (submission_id,ord,test_case_id,verdict,time_ms,memory_kb,exit_code,signal,message) VALUES ($1::text::uuid,$2,(SELECT id FROM test_cases WHERE id=$3::text::uuid),$4::text::test_verdict,$5,$6,$7,$8,$9)")
            .bind(text(e,"submission_id")).bind(integer(t,"order").ok().flatten()).bind(text(t,"test_case_id"))
            .bind(text(t,"verdict")).bind(integer(t,"time_ms").ok().flatten()).bind(integer(t,"memory_kb").ok().flatten())
            .bind(integer(t,"exit_code").ok().flatten()).bind(integer(t,"signal").ok().flatten()).bind(bounded(t,"message",1024))
            .execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(Outcome::Applied)
}
pub async fn pool(url: &str) -> Result<PgPool, sqlx::Error> {
    sqlx::postgres::PgPoolOptions::new()
        .max_connections(5)
        .acquire_timeout(Duration::from_secs(5))
        .after_connect(|connection, _| {
            Box::pin(async move {
                sqlx::query("SET statement_timeout = '5s'")
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect(url)
        .await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn same_contract_example_and_reject_wrong_format(
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let validator = validator()?;
        let mut v: Value = serde_json::from_str(include_str!(
            "../../../contracts/examples/grading-result.example.json"
        ))?;
        assert!(validator.is_valid(&v));
        v["submission_id"] = Value::String("not-a-uuid".into());
        assert!(!validator.is_valid(&v));
        Ok(())
    }
    #[test]
    fn integer_overflow_never_becomes_null() {
        assert!(integer(&serde_json::json!({"n": 1u64 << 40}), "n").is_err());
        assert_eq!(integer(&serde_json::json!({"n": null}), "n"), Ok(None));
    }
}

use cloudjudge_rust_results::{apply, pool, validator};
use std::{env, time::Duration};
async fn serve() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let db = pool(&env::var("DATABASE_URL")?).await?;
    let check = validator()?;
    let client = redis::Client::open(env::var("REDIS_URL")?)?;
    let config = redis::AsyncConnectionConfig::new()
        .set_connection_timeout(Duration::from_secs(5))
        .set_response_timeout(Duration::from_secs(5));
    let mut control = client
        .get_multiplexed_async_connection_with_config(&config)
        .await?;
    let mut blocking = client
        .get_multiplexed_async_connection_with_config(&config)
        .await?;
    let id = env::var("BACKEND_INSTANCE_ID")?;
    if id.is_empty() || id.len() > 128 {
        return Err("invalid_instance_id".into());
    }
    let source = env::var("REDIS_RESULTS").unwrap_or_else(|_| "cloudjudge:grading:results".into());
    let prefix = env::var("REDIS_RESULTS_PROCESSING_PREFIX")
        .unwrap_or_else(|_| "cloudjudge:grading:results:processing".into());
    let processing = format!("{prefix}:{id}");
    let heartbeat = format!(
        "{}:{id}",
        env::var("REDIS_HEARTBEAT_PREFIX")
            .unwrap_or_else(|_| "cloudjudge:grading:heartbeat".into())
    );
    let _: () = redis::cmd("SET")
        .arg(&heartbeat)
        .arg("1")
        .arg("EX")
        .arg(30)
        .query_async(&mut control)
        .await?;
    let mut beat = control.clone();
    let heartbeat_task = tokio::spawn(async move {
        loop {
            let response: redis::RedisResult<()> = redis::cmd("SET")
                .arg(&heartbeat)
                .arg("1")
                .arg("EX")
                .arg(30)
                .query_async(&mut beat)
                .await;
            if response.is_err() {
                eprintln!("heartbeat_failed");
            }
            tokio::time::sleep(Duration::from_secs(10)).await;
        }
    });
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    let mut dirty = true;
    loop {
        if dirty {
            loop {
                let moved: Option<String> = redis::cmd("LMOVE")
                    .arg(&processing)
                    .arg(&source)
                    .arg("LEFT")
                    .arg("RIGHT")
                    .query_async(&mut control)
                    .await?;
                if moved.is_none() {
                    break;
                }
            }
        }
        dirty = true;
        let mut command = redis::cmd("BLMOVE");
        command
            .arg(&source)
            .arg(&processing)
            .arg("RIGHT")
            .arg("LEFT")
            .arg(2);
        let next: redis::RedisResult<Option<String>> = tokio::select! {
            _ = terminate.recv() => break,
            _ = tokio::signal::ctrl_c() => break,
            value = command.query_async(&mut blocking) => value,
        };
        let raw = match next {
            Ok(Some(v)) => v,
            Ok(None) => {
                dirty = false;
                continue;
            }
            Err(_) => {
                eprintln!("queue_read_failed");
                tokio::time::sleep(Duration::from_secs(1)).await;
                continue;
            }
        };
        match apply(&db, &check, &raw).await {
            Ok(_outcome) => {
                let _: i64 = redis::cmd("LREM")
                    .arg(&processing)
                    .arg(1)
                    .arg(raw)
                    .query_async(&mut control)
                    .await?;
                dirty = false;
            }
            Err(_) => {
                eprintln!("result_storage_failed");
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        }
    }
    heartbeat_task.abort();
    // Any unacknowledged response remains in processing for Node's ResultReaper.
    db.close().await;
    Ok(())
}
#[tokio::main(worker_threads = 2)]
async fn main() {
    if serve().await.is_err() {
        eprintln!("result_consumer_failed");
        std::process::exit(1);
    }
}

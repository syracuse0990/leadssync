//! Presence is short-lived and optional. Design edits and authorization never
//! depend on Redis being available.
use axum::{
    Json, Router,
    extract::{Path, State},
    routing::post,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{ApiError, App, Result, auth::Actor};

pub(super) fn routes() -> Router<App> {
    Router::new().route("/api/design/files/{id}/presence", post(update))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Position {
    page: Uuid,
    x: f64,
    y: f64,
}

#[derive(Serialize, Deserialize)]
struct Cursor {
    id: Uuid,
    name: String,
    page: Uuid,
    x: f64,
    y: f64,
}

async fn update(
    State(app): State<App>,
    actor: Actor,
    Path(file): Path<Uuid>,
    Json(point): Json<Position>,
) -> Result<Json<Vec<Cursor>>> {
    super::can_edit(&app, &actor, file).await?;
    if ![point.x, point.y]
        .into_iter()
        .all(|v| v.is_finite() && v.abs() <= 1_000_000.0)
    {
        return Err(ApiError::invalid("Cursor outside the design area."));
    }
    #[cfg(unix)]
    {
        let cursor = Cursor {
            id: actor.id,
            name: actor.name,
            page: point.page,
            x: point.x,
            y: point.y,
        };
        let peers = tokio::time::timeout(
            std::time::Duration::from_millis(200),
            redis::publish(actor.workspace_id, file, &cursor),
        )
        .await
        .ok()
        .and_then(std::result::Result::ok)
        .unwrap_or_default();
        Ok(Json(peers))
    }
    #[cfg(not(unix))]
    {
        let _ = point.page;
        Ok(Json(Vec::new()))
    }
}

#[cfg(any(unix, test))]
mod redis {
    use super::{Cursor, Uuid};
    use std::io;
    use tokio::io::{
        AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader,
    };

    // One hash per workspace/file and one entry per authenticated member
    // (workspace limit 25). Expire idle files and prune individual cursors on
    // active files in the same atomic operation. JSON stays opaque to Lua.
    const UPDATE: &str = r#"
local key, user, now, json, ttl = KEYS[1], ARGV[1], ARGV[2], ARGV[3], ARGV[4]
redis.call('HSET', key, user, now .. ' ' .. json)
redis.call('PEXPIRE', key, ttl)
local cutoff = tonumber(now) - tonumber(ttl)
local entries = redis.call('HGETALL', key)
local peers = {}
for i = 1, #entries, 2 do
    local id, value = entries[i], entries[i + 1]
    local split = string.find(value, ' ', 1, true)
    if tonumber(string.sub(value, 1, split - 1)) <= cutoff then
        redis.call('HDEL', key, id)
    elseif id ~= user then
        peers[#peers + 1] = string.sub(value, split + 1)
    end
end
return '[' .. table.concat(peers, ',') .. ']'
"#;

    #[cfg(unix)]
    pub(super) async fn publish(
        workspace: Uuid,
        file: Uuid,
        cursor: &Cursor,
    ) -> io::Result<Vec<Cursor>> {
        let stream = tokio::net::UnixStream::connect("/run/leadssync-presence/redis.sock").await?;
        exchange(stream, workspace, file, cursor).await
    }

    // A single RESP2 command with byte-counted arguments. The only accepted
    // response is a bulk string up to 32 KiB, never a general Redis command.
    async fn exchange(
        mut stream: impl AsyncRead + AsyncWrite + Unpin,
        workspace: Uuid,
        file: Uuid,
        cursor: &Cursor,
    ) -> io::Result<Vec<Cursor>> {
        let key = format!("cursors:{workspace}:{file}");
        let user = cursor.id.to_string();
        let now = chrono::Utc::now().timestamp_millis().to_string();
        let data = serde_json::to_string(cursor)?;
        let args = ["EVAL", UPDATE, "1", &key, &user, &now, &data, "8000"];
        let mut command = format!("*{}\r\n", args.len());
        for arg in args {
            command.push_str(&format!("${}\r\n{}\r\n", arg.len(), arg));
        }
        stream.write_all(command.as_bytes()).await?;

        let mut reader = BufReader::new(stream);
        let mut header = String::new();
        (&mut reader).take(16).read_line(&mut header).await?;
        let length = header
            .strip_prefix('$')
            .and_then(|s| s.strip_suffix("\r\n"))
            .and_then(|s| s.parse::<usize>().ok())
            .filter(|n| *n <= 32 * 1024)
            .ok_or(io::ErrorKind::InvalidData)?;
        let mut bytes = vec![0; length + 2];
        reader.read_exact(&mut bytes).await?;
        if !bytes.ends_with(b"\r\n") {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok(serde_json::from_slice(&bytes[..length])?)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn cursor() -> Cursor {
            Cursor {
                id: Uuid::new_v4(),
                name: "Finn ☀ \r\n".to_string(),
                page: Uuid::new_v4(),
                x: 15.2,
                y: -12.0,
            }
        }

        #[tokio::test]
        async fn presence_is_scoped_and_uses_byte_lengths() {
            let (client, mut server) = tokio::io::duplex(4096);
            let (me, other) = (cursor(), cursor());
            let (workspace, file) = (Uuid::new_v4(), Uuid::new_v4());
            let data = serde_json::to_string(&[&other]).unwrap();
            server
                .write_all(format!("${}\r\n{data}\r\n", data.len()).as_bytes())
                .await
                .unwrap();
            let peers = exchange(client, workspace, file, &me).await.unwrap();
            assert_eq!(peers.len(), 1);
            assert_eq!(peers[0].id, other.id);
            assert_eq!(peers[0].name, other.name);
            let mut command = String::new();
            server.read_to_string(&mut command).await.unwrap();
            let body = serde_json::to_string(&me).unwrap();
            assert!(command.contains(&format!("cursors:{workspace}:{file}\r\n")));
            assert!(command.ends_with(&format!("${}\r\n{body}\r\n$4\r\n8000\r\n", body.len())));
        }

        #[tokio::test]
        async fn invalid_or_oversized_presence_replies_are_rejected() {
            for bytes in [
                "-ERR\r\n",
                "$-1\r\n",
                "$32769\r\n",
                "$2\r\n[]XX",
                "$1\r\n?\r\n",
            ] {
                let (client, mut server) = tokio::io::duplex(4096);
                server.write_all(bytes.as_bytes()).await.unwrap();
                server.shutdown().await.unwrap();
                assert!(
                    exchange(client, Uuid::new_v4(), Uuid::new_v4(), &cursor())
                        .await
                        .is_err()
                );
            }
        }
    }
}

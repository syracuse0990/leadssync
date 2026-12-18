//! Capacity bounds for the initial deployment. Call these inside the transaction
//! that performs the write. Locks are acquired before the count query so a
//! waiter sees the preceding transaction's commit at READ COMMITTED.

use sqlx::PgConnection;
use uuid::Uuid;

use crate::error::{ApiError, Result};

pub async fn registration(conn: &mut PgConnection, joining: Option<Uuid>) -> Result<()> {
    // Only signups contend for this lock. Reads and ordinary foreign-key checks
    // on users can continue while the new account is provisioned.
    sqlx::query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE")
        .execute(&mut *conn)
        .await?;
    let (accounts, workspaces, members): (i64, i64, i64) = sqlx::query_as(
        "SELECT count(*) FILTER (WHERE role <> 'super_admin'), count(*) FILTER (WHERE role = 'owner'),
                count(*) FILTER (WHERE workspace_id = $1) FROM users",
    )
    .bind(joining)
    .fetch_one(conn)
    .await?;
    if accounts >= 300 {
        return Err(ApiError::conflict(
            "The server has reached its 300-account limit. Contact the administrator.",
        ));
    }
    if joining.is_none() && workspaces >= 100 {
        return Err(ApiError::conflict(
            "The server has reached its 100-workspace limit. Contact the administrator.",
        ));
    }
    if members >= 25 {
        return Err(ApiError::conflict("This workspace already has 25 members."));
    }
    Ok(())
}

pub async fn session(conn: &mut PgConnection, user_id: Uuid) -> Result<()> {
    sqlx::query("SELECT id FROM users WHERE id = $1 FOR UPDATE")
        .bind(user_id)
        .fetch_one(&mut *conn)
        .await?;
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM sessions WHERE user_id = $1 AND expires_at > now()",
    )
    .bind(user_id)
    .fetch_one(conn)
    .await?;
    if count >= 64 {
        return Err(ApiError::conflict(
            "This account has 64 active sessions. Sign out on another device first.",
        ));
    }
    Ok(())
}

pub async fn lock_workspace(conn: &mut PgConnection, workspace_id: Uuid) -> Result<()> {
    sqlx::query("SELECT id FROM workspaces WHERE id = $1 AND NOT suspended FOR UPDATE")
        .bind(workspace_id)
        .fetch_one(conn)
        .await?;
    Ok(())
}

pub async fn invite(conn: &mut PgConnection, workspace_id: Uuid) -> Result<()> {
    lock_workspace(conn, workspace_id).await?;
    let (links, members): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM invites WHERE workspace_id = $1 AND expires_at > now())
               + (SELECT count(*) FROM membership_requests WHERE workspace_id = $1),
                (SELECT count(*) FROM users WHERE workspace_id = $1)",
    )
    .bind(workspace_id)
    .fetch_one(conn)
    .await?;
    if members >= 25 {
        return Err(ApiError::conflict("This workspace already has 25 members."));
    }
    if links >= 32 {
        return Err(ApiError::conflict(
            "This workspace has 32 open invitations or requests. Revoke a link or review a request first.",
        ));
    }
    Ok(())
}

pub async fn project(conn: &mut PgConnection, workspace_id: Uuid) -> Result<()> {
    lock_workspace(conn, workspace_id).await?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM projects WHERE workspace_id = $1")
        .bind(workspace_id)
        .fetch_one(conn)
        .await?;
    if count >= 50 {
        return Err(ApiError::conflict(
            "This workspace has reached its 50-project limit.",
        ));
    }
    Ok(())
}

// These totals include the pending write. Rejecting it rolls back the task
// number, content and associated activity together.
pub async fn content(conn: &mut PgConnection, workspace_id: Uuid) -> Result<()> {
    let (tasks, comments, bytes): (i64, i64, i64) = sqlx::query_as(
        "SELECT t.total, c.total, t.bytes + c.bytes + notes.bytes
         FROM (SELECT count(*) AS total, coalesce(sum(content_bytes), 0) AS bytes
               FROM tasks WHERE workspace_id = $1) t
         CROSS JOIN (SELECT count(*) AS total, coalesce(sum(content_bytes), 0) AS bytes
                     FROM comments WHERE workspace_id = $1) c
         CROSS JOIN (
             SELECT coalesce(sum(octet_length(coalesce(image->>'concern', ''))
                               + octet_length(coalesce(image->>'expectedOutput', ''))), 0) AS bytes
             FROM tasks CROSS JOIN LATERAL jsonb_array_elements(description_images) AS layout(image)
             WHERE workspace_id = $1 AND description_images <> '[]'::jsonb
         ) notes",
    )
    .bind(workspace_id)
    .fetch_one(conn)
    .await?;
    if tasks > 1000 {
        return Err(ApiError::conflict(
            "This workspace has reached its 1,000-task limit.",
        ));
    }
    if comments > 5000 {
        return Err(ApiError::conflict(
            "This workspace has reached its 5,000-comment limit.",
        ));
    }
    if bytes > 8 * 1024 * 1024 {
        return Err(ApiError::conflict(
            "Task and comment content exceeds this workspace’s 8 MiB limit. Shorten the text or contact the administrator.",
        ));
    }
    Ok(())
}

pub async fn trim_activity(conn: &mut PgConnection, workspace_id: Uuid) -> Result<()> {
    sqlx::query(
        "DELETE FROM activities WHERE workspace_id = $1 AND id IN (
            SELECT id FROM activities WHERE workspace_id = $1 ORDER BY created_at DESC, id DESC OFFSET 5000
         )",
    )
    .bind(workspace_id)
    .execute(conn)
    .await?;
    Ok(())
}

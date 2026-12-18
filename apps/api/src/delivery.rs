//! SMTP and storage share a constrained, TLS-verifying curl transport.
//! systemd provides private netrc files. No credentials or one-time links in argv or logs.
use std::{env, path::PathBuf, process::Stdio};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
};

pub fn configured() -> bool {
    credential("smtp.netrc").is_some() && env::var("APP_ORIGIN").is_ok()
}

fn credential(name: &str) -> Option<PathBuf> {
    let path = PathBuf::from(env::var_os("CREDENTIALS_DIRECTORY")?).join(name);
    path.is_file().then_some(path)
}

pub async fn transfer(name: &str, args: &[&str], input: Option<&[u8]>) -> Result<Vec<u8>, ()> {
    transfer_bounded(name, args, input, 200 * 1024).await
}

pub async fn transfer_bounded(
    name: &str,
    args: &[&str],
    input: Option<&[u8]>,
    max_output: usize,
) -> Result<Vec<u8>, ()> {
    let mut cmd = Command::new("/usr/bin/curl");
    cmd.kill_on_drop(true)
        .args([
            "--disable",
            "--silent",
            "--fail",
            "--connect-timeout",
            "5",
            "--max-time",
            "18",
            "--proto",
            "=https,smtp",
            "--netrc-file",
        ])
        .arg(credential(name).ok_or(())?)
        .args(args)
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = cmd.spawn().map_err(|_| ())?;
    if let Some(bytes) = input {
        let mut stdin = child.stdin.take().ok_or(())?;
        stdin.write_all(bytes).await.map_err(|_| ())?;
    }
    // Enforce a bound even when the remote server omits Content-Length.
    let mut output = Vec::with_capacity(max_output + 1);
    child
        .stdout
        .take()
        .ok_or(())?
        .take((max_output + 1) as u64)
        .read_to_end(&mut output)
        .await
        .map_err(|_| ())?;
    if output.len() > max_output || !child.wait().await.map_err(|_| ())?.success() {
        return Err(());
    }
    Ok(output)
}

fn message(email: &str, purpose: &str, token: &str, origin: &str) -> Result<String, ()> {
    if email.contains(['\r', '\n', '<', '>', ',', ';', '"', '\\'])
        || !email.is_ascii()
        || token.len() != 64
        || !token.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err(());
    }
    let (subject, body, expiry) = match purpose {
        "reset" => (
            "Reset your LeadsSync password",
            "Use this private link to choose a new password.",
            "30 minutes",
        ),
        "verify" => (
            "Verify your LeadsSync email",
            "Confirm this email address to finish setting up your LeadsSync account.",
            "24 hours",
        ),
        _ => return Err(()),
    };
    let date = chrono::Utc::now().to_rfc2822();
    let id = uuid::Uuid::new_v4();
    Ok(format!(
        "From: LeadsSync <support@digisaka.app>\r\nTo: <{email}>\r\nSubject: {subject}\r\nDate: {date}\r\nMessage-ID: <{id}@digisaka.app>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 7bit\r\n\r\n{body}\r\n\r\n{origin}/{purpose}?token={token}\r\n\r\nThis link expires in {expiry} and can be used once. If you didn't request this, ignore this message.\r\n\r\nLeadsSync\r\n"
    ))
}

pub async fn send(email: &str, purpose: &str, token: &str) -> Result<(), ()> {
    let origin = env::var("APP_ORIGIN").map_err(|_| ())?;
    let mail = message(email, purpose, token, &origin)?;
    transfer(
        "smtp.netrc",
        &[
            "--ssl-reqd",
            "--mail-from",
            "support@digisaka.app",
            "--mail-rcpt",
            email,
            "--upload-file",
            "-",
            "smtp://smtp.hostinger.com:587",
        ],
        Some(mail.as_bytes()),
    )
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::message;
    #[test]
    fn email_links_and_header_safety() {
        let token = "a".repeat(64);
        for purpose in ["reset", "verify"] {
            let mail = message("test@example.org", purpose, &token, "https://example.org").unwrap();
            assert!(mail.contains(&format!("https://example.org/{purpose}?token={token}\r\n")));
        }
        assert!(
            message(
                "me@test.com\r\nBcc:bad@domain.com",
                "reset",
                &token,
                "https://example.org"
            )
            .is_err()
        );
    }
}

//! The object key never contains a user-supplied name. Only the API accesses Wasabi.
use std::ops::Range;

use axum::body::Bytes;
use uuid::Uuid;

use super::{Result, UNAVAILABLE};

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(super) struct Object {
    pub workspace_id: Uuid,
    pub id: Uuid,
}

pub(super) enum Operation {
    Put(Bytes),
    Get(Range<usize>),
    Delete,
}

#[cfg(not(test))]
impl Object {
    pub async fn run(self, operation: Operation) -> Result<Vec<u8>> {
        use sha2::{Digest, Sha256};

        #[cfg(debug_assertions)]
        if let Some(dir) = std::env::var_os("LEADSSYNC_ATTACHMENT_DIR") {
            return tokio::task::spawn_blocking(move || self.local(dir.into(), operation))
                .await
                .map_err(|_| UNAVAILABLE)?
                .map_err(|_| UNAVAILABLE);
        }

        let url = format!(
            "https://s3.ap-southeast-1.wasabisys.com/leadssync/workspaces/{}/attachments/{}",
            self.workspace_id, self.id
        );
        let mut args = vec![
            "--aws-sigv4",
            "aws:amz:ap-southeast-1:s3",
            "--write-out",
            "%{http_code}",
        ];
        let (checksum, length, range);
        let (input, expected) = match &operation {
            Operation::Put(bytes) => {
                checksum = format!(
                    "x-amz-content-sha256: {}",
                    hex::encode(Sha256::digest(bytes))
                );
                length = format!("Content-Length: {}", bytes.len());
                args.extend([
                    "--header",
                    "Content-Type: application/octet-stream",
                    "--header",
                    &checksum,
                    "--header",
                    &length,
                    "--header",
                    "Transfer-Encoding:",
                    "--upload-file",
                    "-",
                ]);
                (Some(bytes.as_ref()), 0)
            }
            Operation::Get(slice) => {
                range = format!("Range: bytes={}-{}", slice.start, slice.end - 1);
                args.extend(["--header", &range]);
                (None, slice.len())
            }
            Operation::Delete => {
                args.extend(["--request", "DELETE"]);
                (None, 0)
            }
        };
        args.push(&url);
        // curl --fail does not reject redirects. Require both the exact payload
        // length and a successful status before publishing a file or clearing a job.
        let mut body =
            crate::delivery::transfer_bounded("wasabi.netrc", &args, input, expected + 3)
                .await
                .map_err(|_| UNAVAILABLE)?;
        let status = body.get(expected..).ok_or(UNAVAILABLE)?;
        let success = match operation {
            Operation::Get(slice) => status == b"206" || (status == b"200" && slice.start == 0),
            Operation::Put(_) => status == b"200",
            Operation::Delete => status == b"204" || status == b"200",
        };
        if !success {
            return Err(UNAVAILABLE);
        }
        body.truncate(expected);
        Ok(body)
    }

    #[cfg(debug_assertions)]
    fn local(self, root: std::path::PathBuf, operation: Operation) -> std::io::Result<Vec<u8>> {
        use std::{
            fs,
            io::{ErrorKind, Read, Seek, SeekFrom},
        };

        if !root.is_absolute() {
            return Err(ErrorKind::InvalidInput.into());
        }
        let dir = root.join(self.workspace_id.to_string());
        let path = dir.join(self.id.to_string());
        match operation {
            Operation::Put(bytes) => {
                fs::create_dir_all(dir)?;
                fs::write(path, bytes)?;
            }
            Operation::Get(slice) => {
                let mut file = fs::File::open(path)?;
                file.seek(SeekFrom::Start(slice.start as u64))?;
                let mut bytes = vec![0; slice.len()];
                file.read_exact(&mut bytes)?;
                return Ok(bytes);
            }
            Operation::Delete => match fs::remove_file(path) {
                Err(error) if error.kind() != ErrorKind::NotFound => return Err(error),
                _ => {}
            },
        }
        Ok(Vec::new())
    }
}

#[cfg(test)]
impl Object {
    pub async fn run(self, operation: Operation) -> Result<Vec<u8>> {
        use std::{
            collections::HashMap,
            sync::{LazyLock, Mutex},
        };
        static FILES: LazyLock<Mutex<HashMap<Object, Bytes>>> = LazyLock::new(Mutex::default);
        let mut files = FILES.lock().unwrap();
        match operation {
            Operation::Put(bytes) => {
                files.insert(self, bytes);
            }
            Operation::Get(slice) => {
                return files
                    .get(&self)
                    .and_then(|data| data.get(slice))
                    .map(<[u8]>::to_vec)
                    .ok_or(UNAVAILABLE);
            }
            Operation::Delete => {
                files.remove(&self);
            }
        }
        Ok(Vec::new())
    }
}

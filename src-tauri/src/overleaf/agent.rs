use super::{read, review, review::Edit, tree, uploads, Grant, Overleaf, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    os::unix::fs::{FileTypeExt, PermissionsExt},
    path::Path,
    time::Duration,
};
#[cfg(target_os = "macos")]
use std::os::fd::AsRawFd;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{UnixListener, UnixStream},
    process::Command,
};

const LIMIT: u64 = 28 * 1024 * 1024;
const RELATIVE: &str = ".cache/happiest/overleaf";
const CLI: &str = include_str!("cli.py");
const WRITING_GUIDE: &str = include_str!("writing-guide.json");

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Request {
    Context {},
    Feedback {
        id: uuid::Uuid,
        text: String,
        #[serde(default)]
        options: Vec<String>,
    },
    Upload {
        id: String,
        folder: String,
        description: String,
        files: Vec<uploads::Input>,
    },
    Delete {
        id: String,
        path: String,
        description: String,
    },
    DeleteBatch {
        id: String,
        files: Vec<super::deletions::Input>,
    },
    Tree {},
    Read {
        path: String,
    },
    Status {
        id: String,
    },
    Propose {
        id: String,
        base: String,
        edit: Edit,
        description: String,
    },
}

pub async fn pane_pid(session: &str) -> Result<i32> {
    if !crate::ssh::valid_session(session) {
        return Err("Choose a local Happiest Agent session.".into());
    }
    let tmux = [
        "/opt/homebrew/bin/tmux",
        "/usr/local/bin/tmux",
        "/opt/local/bin/tmux",
        #[cfg(happiest_server)]
        "/usr/bin/tmux",
    ]
    .into_iter()
    .find(|path| Path::new(path).is_file())
    .ok_or("Could not find tmux.")?;
    let result = tokio::time::timeout(
        Duration::from_secs(3),
        Command::new(tmux)
            .kill_on_drop(true)
            .args([
                "-L",
                "happiest-prototype",
                "-f",
                "/dev/null",
                "display-message",
                "-p",
                "-t",
                &format!("={session}:"),
                "#{pane_dead} #{pane_pid}",
            ])
            .output(),
    )
    .await
    .map_err(|_| "tmux did not respond.")?
    .map_err(|_| "Could not open tmux.")?;
    let text = std::str::from_utf8(&result.stdout).unwrap_or("");
    result
        .status
        .success()
        .then_some(text)
        .and_then(|text| text.trim().strip_prefix("0 "))
        .and_then(|pid| pid.parse().ok())
        .filter(|pid| *pid > 1)
        .ok_or_else(|| "Open a running local Agent session first.".into())
}

#[cfg(target_os = "linux")]
fn peer_pid(stream: &UnixStream) -> Result<i32> {
    let peer = stream.peer_cred().map_err(|_| "Unknown Agent process.")?;
    if peer.uid() != unsafe { libc::geteuid() } {
        return Err("Unknown Agent process.".into());
    }
    peer.pid().filter(|pid| *pid > 1).ok_or_else(|| "Unknown Agent process.".into())
}

#[cfg(target_os = "macos")]
fn peer_pid(stream: &UnixStream) -> Result<i32> {
    let credentials = stream.peer_cred().map_err(|_| "Unknown Agent process.")?;
    let mut pid: libc::pid_t = 0;
    let mut length = std::mem::size_of_val(&pid) as libc::socklen_t;
    // macOS provides the kernel peer PID separately from the Unix socket UID.
    let status = unsafe {
        if credentials.uid() != libc::geteuid() {
            return Err("Unknown Agent process.".into());
        }
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_LOCAL,
            libc::LOCAL_PEERPID,
            (&mut pid as *mut libc::pid_t).cast(),
            &mut length,
        )
    };
    if status != 0 || pid <= 1 || length as usize != std::mem::size_of_val(&pid) {
        return Err("Unknown Agent process.".into());
    }
    Ok(pid)
}

async fn ancestors(mut pid: i32) -> Result<Vec<i32>> {
    let output = tokio::time::timeout(
        Duration::from_secs(3),
        Command::new("/bin/ps")
            .kill_on_drop(true)
            .args(["-axo", "pid=,ppid="])
            .output(),
    )
    .await
    .map_err(|_| "Could not verify the Agent process.")?
    .map_err(|_| "Could not verify the Agent process.")?;
    let output =
        std::str::from_utf8(&output.stdout).map_err(|_| "Could not verify the Agent process.")?;
    let parents: HashMap<i32, i32> = output
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            Some((fields.next()?.parse().ok()?, fields.next()?.parse().ok()?))
        })
        .collect();
    let mut chain = Vec::new();
    while pid > 1 && chain.len() < 128 {
        let Some(parent) = parents.get(&pid) else {
            break;
        };
        chain.push(pid);
        pid = *parent;
    }
    Ok(chain)
}

async fn authorize(service: &Overleaf, pid: i32) -> Result<(String, Grant)> {
    let chain = ancestors(pid).await?;
    let candidate = {
        let state = service.0.lock().unwrap();
        chain
            .iter()
            .find_map(|pid| state.grants.iter().find(|(_, grant)| grant.pane == *pid))
            .map(|(key, grant)| (key.clone(), grant.clone()))
    };
    let (session, grant) =
        candidate.ok_or("Open Overleaf mode in this local Happiest session first.")?;
    if pane_pid(&session).await? != grant.pane || !ancestors(pid).await?.contains(&grant.pane) {
        return Err("The Agent process changed. Reopen Overleaf mode.".into());
    }
    grant.check()?;
    Ok((session, grant))
}

async fn request(service: &Overleaf, pid: i32, command: Request) -> Result<Value> {
    let (session, grant) = authorize(service, pid).await?;
    match command {
        Request::Context {} => {
            let binding = &grant.binding;
            let can_propose = binding.live && binding.writable;
            let mut commands = vec!["context", "tree", "read", "status"];
            let awaiting = grant.feedback.lock().unwrap().awaiting_reply();
            if awaiting {
                commands.push("feedback");
            }
            if can_propose {
                commands.extend(["propose", "upload", "delete"]);
            }
            let writing_guide: Value = serde_json::from_str(WRITING_GUIDE)
                .map_err(|_| "The Overleaf writing guide is unavailable.")?;
            let mut context = json!({
                "project": {"id":binding.project,"name":binding.name,"url":binding.url},
                "canProposeTextChanges":can_propose,
                "requiresApproval":true,
                "writingGuide":writing_guide,
                "commands":commands,
            });
            if awaiting {
                context["feedbackOptions"] = json!(true);
            }
            Ok(context)
        }
        Request::Feedback { id, text, options } => {
            super::feedback::reply(&grant, id, text, options)
        }
        Request::Upload {
            id,
            folder,
            description,
            files,
        } => review::propose_upload(&grant, &session, id, folder, description, files).await,
        Request::Delete {
            id,
            path,
            description,
        } => review::propose_delete(&grant, &session, id, path, description, false).await,
        Request::DeleteBatch { id, files } => {
            review::propose_deletions(&grant, &session, id, files, false).await
        }
        Request::Tree {} => tree(&grant).await,
        Request::Read { path } => read(&grant, path).await,
        Request::Propose {
            id,
            base,
            edit,
            description,
        } => review::propose(&grant, &session, id, base, edit, description).await,
        Request::Status { id } => {
            let store = grant.project.reviews.lock().await;
            grant.check()?;
            store.inspect(&session, &id, false)
        }
    }
}

async fn connection(service: Overleaf, mut stream: UnixStream) -> std::io::Result<()> {
    let result = async {
        let pid = peer_pid(&stream)?;
        let mut data = Vec::new();
        tokio::time::timeout(
            Duration::from_secs(5),
            BufReader::new(&mut stream)
                .take(LIMIT)
                .read_until(b'\n', &mut data),
        )
        .await
        .map_err(|_| "Agent request timed out.")?
        .map_err(|_| "Invalid Agent request.")?;
        if data.last() != Some(&b'\n') {
            return Err("Agent request exceeds the size limit.".into());
        }
        let operation = serde_json::from_slice(&data).map_err(|_| "Unknown Agent command.")?;
        request(&service, pid, operation).await
    }
    .await;
    let response = match result {
        Ok(result) => json!({"result":result}),
        Err(error) => json!({"error":error}),
    };
    let mut response = response.to_string().into_bytes();
    response.push(b'\n');
    stream.write_all(&response).await
}

pub async fn serve(service: Overleaf) {
    let Some(home) = std::env::var_os("HOME") else {
        return;
    };
    let directory = std::path::PathBuf::from(home).join(RELATIVE);
    if std::fs::create_dir_all(&directory).is_err() {
        return;
    }
    if !std::fs::symlink_metadata(&directory).is_ok_and(|meta| meta.file_type().is_dir())
        || std::fs::set_permissions(&directory, std::fs::Permissions::from_mode(0o700)).is_err()
    {
        return;
    }
    let socket = directory.join("agent.sock");
    if std::fs::symlink_metadata(&socket).is_ok_and(|meta| meta.file_type().is_socket()) {
        match UnixStream::connect(&socket).await {
            Ok(_) => return,
            Err(error) if error.kind() == std::io::ErrorKind::ConnectionRefused => {
                let _ = std::fs::remove_file(&socket);
            }
            Err(_) => return,
        }
    }
    let Ok(listener) = UnixListener::bind(&socket) else {
        return;
    };
    if std::fs::set_permissions(&socket, std::fs::Permissions::from_mode(0o600)).is_err() {
        return;
    }
    if let Ok(script) = tempfile::NamedTempFile::new_in(&directory) {
        use std::io::Write;
        let mut script = script;
        if script.write_all(CLI.as_bytes()).is_ok() {
            let _ = script.persist(directory.join("happiest-overleaf.py"));
        }
    }
    let limit = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
    while let Ok((stream, _)) = listener.accept().await {
        let Ok(permit) = limit.clone().try_acquire_owned() else {
            continue;
        };
        let service = service.clone();
        tokio::spawn(async move {
            let _permit = permit;
            let _ = connection(service, stream).await;
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn agent_socket_does_not_deserialize_approval_or_accept_an_outside_process() {
        let (mut client, server) = UnixStream::pair().unwrap();
        assert_eq!(peer_pid(&server).unwrap(), std::process::id() as i32);
        let handle = tokio::spawn(connection(Overleaf::default(), server));
        client
            .write_all(b"{\"kind\":\"approve\",\"session\":\"fake\"}\n")
            .await
            .unwrap();
        let mut line = String::new();
        BufReader::new(client).read_line(&mut line).await.unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&line).unwrap()["error"],
            "Unknown Agent command."
        );
        handle.await.unwrap().unwrap();
        assert!(serde_json::from_str::<Request>(r#"{"kind":"tree","project":"other"}"#).is_err());
        assert!(serde_json::from_str::<Request>(r#"{"kind":"compile"}"#).is_err());
        assert!(
            serde_json::from_str::<Request>(r#"{"kind":"context","project":"other"}"#).is_err()
        );
        assert!(authorize(&Overleaf::default(), std::process::id() as i32)
            .await
            .is_err());
    }

    #[tokio::test]
    #[ignore = "run with a dedicated TMUX_TMPDIR; starts a fixture pane and Python CLI"]
    async fn isolated_agent_cli_obeys_session_boundaries_and_revocation() {
        use crate::overleaf::tests::grant;
        assert!(std::env::var("TMUX_TMPDIR").unwrap().contains("overleaf"));
        let service = Overleaf::default();
        let second = Overleaf::default();
        let home = tempfile::tempdir().unwrap();
        let base = home.path().join(RELATIVE);
        std::fs::create_dir_all(&base).unwrap();
        let script = base.join("happiest-overleaf.py");
        std::fs::write(&script, CLI).unwrap();
        let listener = UnixListener::bind(base.join("agent.sock")).unwrap();
        let parent = service.clone();
        let server = tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                tokio::spawn(connection(parent.clone(), stream));
            }
        });
        let tmux = Path::new("/opt/homebrew/bin/tmux");
        assert!(tmux.is_file(), "fixture expects Homebrew tmux");
        let id = format!("codex-{}", uuid::Uuid::new_v4());
        let output = Command::new(tmux)
            .args([
                "-L",
                "happiest-prototype",
                "-f",
                "/dev/null",
                "new-session",
                "-d",
                "-s",
                &id,
                "/bin/sh",
            ])
            .output()
            .await
            .unwrap();
        assert!(output.status.success());
        let pane = pane_pid(&id).await.unwrap();
        let mut binding = grant();
        binding.pane = pane;
        binding.binding.live = true;
        binding.binding.writable = true;
        let (live, _) = crate::overleaf::live::tests::review_socket("First version\n").await;
        binding.project.realtime.lock().await.socket = Some(live);

        async fn from_pane(
            tmux: &Path,
            id: &str,
            home: &Path,
            script: &Path,
            command: &str,
            turn: usize,
        ) -> Value {
            let output = home.join(format!("result-{turn}"));
            let done = home.join(format!("done-{turn}"));
            let (format, command) = command
                .strip_prefix("plain:")
                .map_or(("--json", command), |command| ("", command));
            let (input, command) = command.split_once(" | ").unwrap_or(("", command));
            let prefix = if input.is_empty() {
                String::new()
            } else {
                format!("{input} | ")
            };
            let code = format!(
                "{prefix}HOME='{}' python3 '{}' {format} {} >'{}' 2>&1; touch '{}'",
                home.display(),
                script.display(),
                command,
                output.display(),
                done.display()
            );
            let status = Command::new(tmux)
                .args([
                    "-L",
                    "happiest-prototype",
                    "send-keys",
                    "-t",
                    id,
                    &code,
                    "Enter",
                ])
                .status()
                .await
                .unwrap();
            assert!(status.success());
            tokio::time::timeout(Duration::from_secs(8), async {
                while !done.is_file() {
                    tokio::time::sleep(Duration::from_millis(30)).await;
                }
            })
            .await
            .unwrap();
            let output = std::fs::read(output).unwrap();
            if format == "--json" {
                serde_json::from_slice(&output).unwrap()
            } else {
                json!(String::from_utf8(output).unwrap())
            }
        }

        let denied = from_pane(tmux, &id, home.path(), &script, "context", 1).await;
        assert!(denied["error"].is_string());
        service.insert(id.clone(), binding);
        let context = from_pane(tmux, &id, home.path(), &script, "context", 2).await;
        assert_eq!(
            context["project"],
            json!({"id":"paper","name":"Paper","url":"https://example.invalid/project/paper"})
        );
        assert_eq!(
            context["commands"],
            json!(["context", "tree", "read", "status", "propose", "upload", "delete"])
        );
        assert_eq!(context["requiresApproval"], true);
        assert_eq!(context["canProposeTextChanges"], true);
        assert!(context.get("cookie").is_none());
        assert!(context.get("feedbackOptions").is_none());
        let guide = context["writingGuide"].as_array().unwrap();
        assert!(guide
            .iter()
            .any(|rule| rule["en"].as_str().unwrap().contains("Start small.")));
        assert!(guide
            .iter()
            .any(|rule| rule["zh"].as_str().unwrap().contains("集中在一条消息里")));
        let plain = from_pane(tmux, &id, home.path(), &script, "plain:context", 8).await;
        let plain = plain.as_str().unwrap();
        assert!(plain.contains("Writing collaboration guide:"));
        assert!(plain.contains("Use the approval dialog as the single confirmation"));
        assert!(!plain.contains(" feedback <question-id>"));
        let ticket = uuid::Uuid::new_v4();
        let message = format!("printf 'Evidence: Fig. 2. 需要补充对照。\\n' | feedback {ticket}");
        let missing = from_pane(tmux, &id, home.path(), &script, &message, 15).await;
        assert!(missing["error"].is_string());
        let current = service.grant(&id).unwrap();
        let expected = current.binding.grant_id;
        use crate::overleaf::feedback;
        assert!(
            feedback::prepare(&service, &id, uuid::Uuid::new_v4(), &[ticket], true)
                .await
                .is_err()
        );
        feedback::prepare(&service, &id, expected, &[ticket], true)
            .await
            .unwrap();
        let invited = from_pane(tmux, &id, home.path(), &script, "plain:context", 17).await;
        assert!(invited.as_str().unwrap().contains("--option"));
        assert!(invited
            .as_str()
            .unwrap()
            .contains(" feedback <question-id>"));
        let answer = from_pane(tmux, &id, home.path(), &script, &message, 12).await;
        assert_eq!(answer["status"], "answered");
        assert_eq!(
            feedback::read(&current, expected, ticket, false).unwrap(),
            "Evidence: Fig. 2. 需要补充对照。"
        );
        assert_eq!(service.bindings(Some(&id))[&id]["pending"], 0);
        let closed = from_pane(tmux, &id, home.path(), &script, "plain:context", 18).await;
        assert!(!closed.as_str().unwrap().contains(" feedback <question-id>"));
        let replay = from_pane(tmux, &id, home.path(), &script, &message, 13).await;
        assert_eq!(answer, replay);
        let path = home.path().join("answer.txt");
        std::fs::write(&path, "Evidence: Fig. 2. 需要补充对照。\n").unwrap();
        let message_file = format!("plain:feedback {ticket} < '{}'", path.display());
        let plain_reply = from_pane(tmux, &id, home.path(), &script, &message_file, 16).await;
        assert_eq!(plain_reply, format!("{ticket} answered\n"));
        let choice = uuid::Uuid::new_v4();
        feedback::prepare(&service, &id, expected, &[choice], true)
            .await
            .unwrap();
        let alternatives = format!(
            "feedback {choice} --option '限定结论' --option '补充实验' < '{}'",
            path.display()
        );
        let answered = from_pane(tmux, &id, home.path(), &script, &alternatives, 19).await;
        assert_eq!(answered["status"], "answered");
        assert_eq!(
            from_pane(tmux, &id, home.path(), &script, &alternatives, 20).await,
            answered
        );
        let conflict = alternatives.replace("补充实验", "换个论点");
        assert!(
            from_pane(tmux, &id, home.path(), &script, &conflict, 21).await["error"].is_string()
        );
        assert_eq!(
            feedback::read(&current, expected, choice, true).unwrap(),
            json!({"text":"Evidence: Fig. 2. 需要补充对照。", "options":["限定结论","补充实验"]})
        );
        assert_eq!(
            feedback::read(&current, expected, choice, false).unwrap(),
            "Evidence: Fig. 2. 需要补充对照。"
        );
        assert_eq!(service.bindings(Some(&id))[&id]["pending"], 0);
        let granted = from_pane(tmux, &id, home.path(), &script, "read main.tex", 3).await;
        assert_eq!(granted["text"], "First version\n");
        let version = granted["version"].as_str().unwrap();
        let description = "[PDF-c95e7f649bf44bc1] Revise note";
        let command = format!("printf 'Revised version\\n' | propose change-1 {version} '{description}' replace main.tex");
        let proposed = from_pane(tmux, &id, home.path(), &script, &command, 4).await;
        assert_eq!(proposed["status"], "pending");
        // A proposal must be available before any tree refresh.
        let active = service.bindings(Some(&id));
        assert_eq!(active[&id]["pending"], 1);
        assert_eq!(active[&id]["suggestions"][0]["id"], "change-1");
        assert_eq!(active[&id]["suggestions"][0]["description"], description);
        assert_eq!(active[&id]["suggestions"][0]["author"], id);
        let background = service.bindings(None);
        assert_eq!(background[&id]["pending"], 1);
        assert!(background[&id].get("suggestions").is_none());
        {
            let grant = service.grant(&id).unwrap();
            let _busy = grant.project.reviews.lock().await;
            assert!(service.bindings(Some(&id))[&id].get("pending").is_none());
        }
        assert!(second.grant(&id).is_err());
        let ordinary_file = home.path().join("note.tex");
        std::fs::write(ordinary_file, "Local writes cannot update Overleaf").unwrap();
        let tree = from_pane(tmux, &id, home.path(), &script, "tree", 5).await;
        assert_eq!(tree["version"], "paper");
        assert_eq!(
            tree["files"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|file| file["text"] == true)
                .count(),
            1
        );
        let image = home.path().join("figure.png");
        let pdf = home.path().join("notes.pdf");
        std::fs::write(&image, b"PNG fixture data").unwrap();
        std::fs::write(&pdf, b"PDF fixture data").unwrap();
        let command = format!(
            "upload --folder assets upload-1 'Add supporting files' '{}' '{}'",
            image.display(),
            pdf.display()
        );
        let uploaded = from_pane(tmux, &id, home.path(), &script, &command, 6).await;
        assert_eq!(uploaded["status"], "pending");
        assert_eq!(uploaded["path"], "assets");
        assert_eq!(uploaded["files"].as_array().unwrap().len(), 2);
        assert_eq!(uploaded["files"][0]["size"], 16);
        let folder = from_pane(
            tmux,
            &id,
            home.path(),
            &script,
            "delete clean assets 'Remove folder'",
            9,
        )
        .await;
        assert_eq!(
            folder["error"],
            "Agents can propose deleting files. Delete a folder from Happiest."
        );
        assert!(plain.contains("--file <path1> '<reason1>' --file <path2> '<reason2>'"));
        let duplicate = from_pane(
            tmux,
            &id,
            home.path(),
            &script,
            "delete clean --file main.tex 'Old draft' --file main.tex 'Duplicate'",
            10,
        )
        .await;
        assert_eq!(
            duplicate["error"],
            "Each Overleaf file can appear only once in a deletion request."
        );
        let missing = from_pane(
            tmux,
            &id,
            home.path(),
            &script,
            "delete clean --file main.tex 'Old draft' --file blocked.pdf ' '",
            11,
        )
        .await;
        assert_eq!(
            missing["error"],
            "Give a deletion reason for each Overleaf file."
        );
        service.revoke(&id);
        let denied = from_pane(tmux, &id, home.path(), &script, &message, 14).await;
        assert!(denied["error"].is_string());
        let revoked = from_pane(
            tmux,
            &id,
            home.path(),
            &script,
            "delete clean main.tex 'Remove file'",
            7,
        )
        .await;
        assert!(revoked["error"].is_string());
        assert!(
            from_pane(tmux, &id, home.path(), &script, &alternatives, 22).await["error"]
                .is_string()
        );
        assert!(feedback::read(&current, expected, choice, true).is_err());
        let _ = Command::new(tmux)
            .args(["-L", "happiest-prototype", "kill-session", "-t", &id])
            .status()
            .await;
        server.abort();
    }
}

use super::*;

#[test]
fn project_directory_expands_home_and_preserves_literal_suffix() {
    let path = "~/项目 dir's $literal";
    let argument = project_directory_argument(path).unwrap();
    let output = std::process::Command::new("/bin/sh")
        .args(["-c", &format!("printf '%s' {argument}")])
        .output()
        .unwrap();
    assert!(output.status.success());
    let mut expected = std::env::var("HOME").unwrap();
    expected.push_str(&path[1..]);
    assert_eq!(output.stdout, expected.as_bytes());

    assert_eq!(project_directory_argument("~").unwrap(), "\"$HOME\"");
    assert_eq!(project_directory_argument("").unwrap(), "\"$HOME\"");
    assert_eq!(project_directory_argument("/tmp/project").unwrap(), "'/tmp/project'");
    for invalid in ["project", "~other/project", "~/bad\nname"] {
        assert!(project_directory_argument(invalid).is_err());
    }
}

#[test]
fn tied_hosts_accept_ssh_aliases_and_reject_option_injection() {
    assert!(valid_tied_host_name("gpu-01"));
    assert!(!valid_tied_host_name("-oProxyCommand"));
    assert!(!valid_tied_host_name("gpu 01"));
    assert!(valid_tied_host_target("liuxiao@100.122.132.125"));
    assert!(valid_tied_host_target("[fe80::1]"));
    assert!(valid_tied_host_target("jump1,jump2"));
    assert!(!valid_tied_host_target("-oProxyCommand=touch"));
    assert!(!valid_tied_host_target("host;rm"));
    assert!(!valid_tied_host_target("host name"));
}

#[test]
fn tied_routes_require_membership_uniqueness_and_an_acyclic_direction() {
    let route = |from: &str, to: &str| TiedRoute {
        from: from.to_owned(), to: to.to_owned(),
    };
    let members = ["review", "build", "test"];
    let valid = |routes: &[TiedRoute]| valid_tied_routes(routes, members.into_iter());
    assert!(valid(&[route("review", "build"), route("build", "test")]));
    assert!(!valid(&[route("review", "build"), route("build", "test"), route("test", "review")]));
    assert!(!valid(&[route("review", "other")]));
    assert!(!valid(&[route("build", "build")]));
    assert!(!valid(&[route("review", "build"), route("review", "build")]));
}

#[tokio::test]
async fn streams_tied_payload_larger_than_a_shell_argument() {
    let input = vec![b'x'; 160 * 1024];
    let output = local::capture_with_input("exec wc -c".to_owned(), SSH_TIMEOUT, Some(&input))
        .await
        .unwrap();
    assert_eq!(output.trim(), input.len().to_string());
}

#[test]
fn tied_paste_preserves_source_and_newlines_without_submitting() {
    let text = "[Tied from 审核 claude-id]\n检查测试\n总结结果";
    assert_eq!(tied_paste(text).unwrap(), format!("\x1b[200~{text}\x1b[201~").into_bytes());
    assert!(tied_paste("bad\rinput").is_err());
    assert!(tied_paste("bad\u{0085}input").is_err());
    assert!(tied_paste(&"中".repeat(2401)).is_err());
}

#[tokio::test]
#[ignore = "requires tmux, a C compiler and an isolated TMUX_TMPDIR"]
async fn agent_stages_to_the_pane_without_a_terminal_client() {
    assert!(std::env::var_os("TMUX_TMPDIR").is_some());
    let folder = tempfile::tempdir().unwrap();
    let log = folder.path().join("input");
    let source = folder.path().join("prompt.c");
    let fixture = folder.path().join("agy");
    std::fs::write(&source, r#"
#include <fcntl.h>
#include <stdio.h>
#include <termios.h>
#include <unistd.h>

int main(int argc, char **argv) {
    struct termios terminal;
    if (argc != 4 || tcgetattr(STDIN_FILENO, &terminal) != 0) return 1;
    cfmakeraw(&terminal);
    if (tcsetattr(STDIN_FILENO, TCSANOW, &terminal) != 0) return 1;
    int log = open(argv[1], O_WRONLY | O_CREAT, 0600);
    if (log < 0) return 1;
    const char *edge = "──────────────────────────────";
    printf("\x1b[?2004h\x1b[?25h\x1b[10;1H%s\x1b[11;1H%s\x1b[12;1H%s\x1b[13;1H%s\x1b[14;1H? for shortcuts\x1b[12;3H",
           argv[2], edge, argv[3], edge);
    fflush(stdout);
    char input[4096];
    ssize_t size;
    while ((size = read(STDIN_FILENO, input, sizeof(input))) > 0) {
        if (write(log, input, size) != size) return 1;
    }
    close(log);
    return 0;
}
"#).unwrap();
    assert!(std::process::Command::new("cc").arg(&source).arg("-o").arg(&fixture).status().unwrap().success());
    let machine = Machine::local();
    let draft = "[Tied from Audit fixture]\n中文任务\nSecond line";
    for (agent, name, status, marker, prompt, ready) in [
        ("agy", "agy", "Running command", "running", "> ", false),
        ("agy", "agy", "", "waiting", "> ", false),
        ("agy", "agy", "", "running", "> ", true),
        ("agy", "agy", "", "unknown", "> ", true),
        ("codex", "bash", "", "idle", "\x1b[1m\x1b[39m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m", true),
        ("codex", "bash", "", "idle", "› draft", false),
        ("codex", "bash", "", "idle", "$ ", false),
        ("claude", "2.1.352", "", "idle", "❯\u{a0}\x1b[2msuggested task\x1b[0m", true),
        ("claude", "2.1.352", "", "idle", "❯\u{a0}draft", false),
        ("claude", "2.1.352", "", "idle", "❯\u{a0}", true),
        ("claude", "2.1.352", "", "running", "❯\u{a0}", false),
        ("claude", "2.1.352", "", "waiting", "❯\u{a0}", false),
    ] {
        std::fs::write(&log, []).unwrap();
        let binary = folder.path().join(name);
        if !binary.exists() { std::fs::copy(&fixture, &binary).unwrap(); }
        let id = format!("{agent}-{}", Uuid::new_v4());
        let command = format!("exec {} {} {} {}", shell_quote(binary.to_str().unwrap()),
            shell_quote(log.to_str().unwrap()), shell_quote(status), shell_quote(prompt));
        machine.capture(format!("{TMUX} new-session -d -s {id} {} \\; set-option -t {id} @happiest-agent-activity {marker}", shell_quote(&command))).await.unwrap();
        for _ in 0..40 {
            let state = machine.capture(format!("{TMUX} display-message -p -t '{id}:' '#{{bracket_paste_flag}}'")).await.unwrap();
            if state.trim() == "1" { break; }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        assert_eq!(machine.stage_ready_tied(&id, draft).await.unwrap(), ready, "{name}:{status}:{marker}");
        let expected = if ready { tied_paste(draft).unwrap() } else { Vec::new() };
        tokio::time::sleep(Duration::from_millis(70)).await;
        assert_eq!(std::fs::read(&log).unwrap(), expected);
        let stale = ComposerIntent { submit: true, created_at: Some(1) };
        assert!(!machine.stage_composer(&id, "stale", Some(stale)).await.unwrap());
        let intent = ComposerIntent { submit: true, created_at: None };
        assert_eq!(machine.stage_composer(&id, "提交", Some(intent)).await.unwrap(), ready);
        let mut submitted = expected;
        if ready {
            submitted.extend(tied_paste("提交").unwrap());
            submitted.push(b'\r');
        }
        tokio::time::sleep(Duration::from_millis(70)).await;
        assert_eq!(std::fs::read(&log).unwrap(), submitted);
        machine.end_session(&id).await.unwrap();
        assert!(!machine.stage_ready_tied(&id, draft).await.unwrap());
    }
}

#[tokio::test]
#[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
async fn scroll_reaches_mouse_enabled_alternate_screen() {
    assert_alternate_screen_scroll(false, false).await;
}

#[tokio::test]
#[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
async fn scroll_recovers_from_stale_copy_mode_in_alternate_screen() {
    assert_alternate_screen_scroll(true, false).await;
}

#[tokio::test]
#[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
async fn codex_attachment_enables_its_session_mouse_policy() {
    assert_alternate_screen_scroll(false, true).await;
}

#[tokio::test]
#[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
async fn codex_without_mouse_capture_does_not_enter_empty_history() {
    assert!(std::env::var_os("TMUX_TMPDIR").is_some());
    let machine = Machine::local();
    let id = format!("codex-{}", Uuid::new_v4());
    let fixture = r#"stty raw -echo; printf '\033[?1049h'; exec sleep 30"#;
    machine.capture(format!("{TMUX} new-session -d -s {id} {}", shell_quote(fixture))).await.unwrap();
    timeout(Duration::from_secs(4), async {
        loop {
            if machine.capture(format!("{TMUX} display-message -p -t '{id}:' '#{{alternate_on}}'")).await.unwrap().trim() == "1" { break; }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }).await.unwrap();
    // Exercise scroll repair without a fresh attach, as for an existing connection.
    scroll_tmux_history(None, &id, -3).await.unwrap();
    let state = machine.capture(format!("{TMUX} display-message -p -t '{id}:' '#{{pane_in_mode}} #{{mouse_sgr_flag}} #{{mouse}}'")).await.unwrap();
    machine.capture(format!("{TMUX} kill-session -t {id}")).await.unwrap();
    assert_eq!(state.trim(), "0 0 1");
}

#[tokio::test]
#[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
async fn scroll_preserves_plain_terminal_history_and_cancels_on_typing() {
    assert!(std::env::var_os("TMUX_TMPDIR").is_some());
    let machine = Machine::local();
    let id = format!("codex-{}", Uuid::new_v4());
    let target = format!("'{id}:'");
    let fixture = "i=0; while [ $i -lt 100 ]; do printf 'history-%s\\n' $i; i=$((i+1)); done; exec sleep 30";
    machine.capture(format!("{TMUX} new-session -d -x 80 -y 24 -s {id} {}", shell_quote(fixture))).await.unwrap();
    timeout(Duration::from_secs(4), async {
        loop {
            let history = machine.capture(format!("{TMUX} display-message -p -t {target} '#{{history_size}}'")).await.unwrap();
            if history.trim().parse::<u32>().unwrap_or(0) > 0 { break; }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }).await.unwrap();
    let terminal = machine.attach(&id, 80, 24, false).await.unwrap();
    terminal.scroll_history(&id, -3).await.unwrap();
    let browsing = machine.capture(format!("{TMUX} display-message -p -t {target} '#{{pane_mode}}'")).await.unwrap();
    terminal.scroll_history(&id, 0).await.unwrap();
    let resumed = machine.capture(format!("{TMUX} display-message -p -t {target} '#{{pane_in_mode}}'")).await.unwrap();
    terminal.close().await;
    machine.capture(format!("{TMUX} kill-session -t {id}")).await.unwrap();
    assert_eq!(browsing.trim(), "copy-mode");
    assert_eq!(resumed.trim(), "0");
}

async fn assert_alternate_screen_scroll(stale_copy_mode: bool, follow_mouse_policy: bool) {
    assert!(std::env::var_os("TMUX_TMPDIR").is_some());
    let machine = Machine::local();
    let id = format!("codex-{}", Uuid::new_v4());
    let target = format!("'{id}:'");
    let wait_for_mouse = if follow_mouse_policy {
        format!("while [ \"$({TMUX} display-message -p -t {target} '#{{mouse}}')\" != 1 ]; do sleep 0.02; done; ")
    } else { String::new() };
    let fixture = format!(r#"stty raw -echo; printf '\033[?1049h'; {wait_for_mouse}printf '\033[?1000h\033[?1006h'; dd bs=1 count=24 2>/dev/null | od -An -v -tx1; sleep 30"#);
    let command = if follow_mouse_policy {
        format!("{TMUX} new-session -d -x 80 -y 24 -s {id} 'sleep 30' \\; set-option -g mouse off \\; set-option -t {target} mouse off \\; respawn-pane -k -t {target} {}", shell_quote(&fixture))
    } else {
        format!("{TMUX} new-session -d -x 80 -y 24 -s {id} {}", shell_quote(&fixture))
    };
    machine
        .capture(command)
        .await
        .unwrap();
    let terminal = machine.attach(&id, 80, 24, false).await.unwrap();
    timeout(Duration::from_secs(4), async {
        loop {
            let state = machine
                .capture(format!(
                    "{TMUX} display-message -p -t {target} '#{{alternate_on}} #{{mouse_sgr_flag}}'"
                ))
                .await
                .unwrap();
            if state.trim() == "1 1" {
                break;
            }
            tokio::time::sleep(Duration::from_millis(40)).await;
        }
    })
    .await
    .unwrap();

    if stale_copy_mode {
        machine.capture(format!("{TMUX} copy-mode -e -t {target}")).await.unwrap();
        assert_eq!(machine.capture(format!("{TMUX} display-message -p -t {target} '#{{pane_mode}}'")).await.unwrap().trim(), "copy-mode");
    }
    terminal.scroll_history(&id, -3).await.unwrap();
    terminal.scroll_history(&id, 3).await.unwrap();
    if follow_mouse_policy {
        assert_eq!(machine.capture(format!("{TMUX} show-options -gv mouse")).await.unwrap().trim(), "off");
    }
    let result = timeout(Duration::from_secs(4), async {
        loop {
            let screen = machine
                .capture(format!("{TMUX} capture-pane -p -t {target}"))
                .await
                .unwrap();
            let bytes = screen.split_whitespace().collect::<Vec<_>>().join(" ");
            if bytes.ends_with("34 30 3b 31 32 4d") {
                return bytes;
            }
            tokio::time::sleep(Duration::from_millis(40)).await;
        }
    })
    .await;
    terminal.close().await;
    machine
        .capture(format!("{TMUX} kill-session -t {id}"))
        .await
        .unwrap();
    assert_eq!(
        result.unwrap(),
        "1b 5b 3c 36 34 3b 34 30 3b 31 32 4d 1b 5b 3c 36 35 3b 34 30 3b 31 32 4d"
    );
}

#[test]
fn request_reply_handles_openssh_window_adjust_before_ack() {
    let messages = [
        ChannelMsg::WindowAdjusted {
            new_size: 2_097_152,
        },
        ChannelMsg::Success,
    ];
    let reply = messages
        .into_iter()
        .find_map(|message| request_reply(Some(message), "执行 tmux 接回命令"));
    assert!(matches!(reply, Some(Ok(()))));
}

#[test]
fn request_reply_distinguishes_rejection_and_early_close() {
    let rejected = request_reply(Some(ChannelMsg::Failure), "分配 SSH 伪终端（PTY）");
    let closed = request_reply(Some(ChannelMsg::Close), "执行 tmux 接回命令");
    assert!(
        matches!(rejected, Some(Err(SshError::Message { message })) if message.contains("拒绝分配"))
    );
    assert!(
        matches!(closed, Some(Err(SshError::Message { message })) if message.contains("关闭了 SSH 通道"))
    );
}

#[test]
fn tmux_probe_uses_the_remote_package_manager() {
    let cases = [
        (
            "uname() { echo Darwin; }; id() { echo 501; };",
            Some("brew install tmux"),
        ),
        (
            "uname() { echo Linux; }; id() { echo 1000; }; dnf() { :; };",
            Some("sudo dnf install tmux"),
        ),
        (
            "uname() { echo Linux; }; id() { echo 0; }; apk() { :; };",
            Some("apk add tmux"),
        ),
        ("uname() { echo Linux; }; id() { echo 1000; };", None),
    ];
    for (fixture, expected) in cases {
        let output = std::process::Command::new("/bin/sh")
            .args(["-c", &format!("PATH=/nonexistent; {fixture}\n{TMUX_PROBE}")])
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        let stdout = String::from_utf8(output.stdout).unwrap();
        assert_eq!(tmux_install(&stdout).unwrap().command.as_deref(), expected);
    }
    assert_eq!(
        tmux_install("happiest:tmux-missing apt-get 1000")
            .unwrap()
            .command
            .as_deref(),
        Some("sudo apt-get update && sudo apt-get install tmux")
    );

    let installed = std::process::Command::new("/bin/sh")
        .args([
            "-c",
            &format!("tmux() {{ :; }}\n{TMUX_PROBE}\nprintf ready"),
        ])
        .output()
        .unwrap();
    assert_eq!(installed.stdout, b"ready");
    assert!(tmux_install("ready").is_none());
}

fn test_machine(fingerprint: Option<String>) -> Machine {
    let key_path = std::env::var("HAPPIEST_TEST_SSH_KEY").expect("set HAPPIEST_TEST_SSH_KEY");
    Machine::new(
        std::env::var("HAPPIEST_TEST_HOST").unwrap_or_else(|_| "127.0.0.1".to_owned()),
        std::env::var("HAPPIEST_TEST_PORT")
            .unwrap_or_else(|_| "22".to_owned())
            .parse()
            .unwrap(),
        std::env::var("HAPPIEST_TEST_USER").expect("set HAPPIEST_TEST_USER"),
        Login::Key {
            private_key: std::fs::read_to_string(key_path).unwrap(),
            passphrase: String::new(),
        },
        fingerprint,
    )
    .unwrap()
}

#[tokio::test]
#[ignore = "requires an isolated SSH host with tmux"]
async fn independent_ssh_clients_resume_the_same_session() {
    let fingerprint = std::env::var("HAPPIEST_TEST_HOST_KEY").unwrap();
    let first = test_machine(Some(fingerprint.clone()));
    let second = test_machine(Some(fingerprint));
    let id = format!("codex-{}", Uuid::new_v4());
    let shell = r#"printf 'shared-console\n'; while IFS= read -r line; do printf 'reply:%s\n' "$line"; done"#;
    first
        .capture(format!(
            "{TMUX} new-session -d -s '{id}' {}",
            shell_quote(shell)
        ))
        .await
        .unwrap();

    let result = timeout(Duration::from_secs(12), async {
        let pid = format!("{TMUX} display-message -p -t '{id}:' '#{{pane_pid}}'");
        let before = first.capture(pid.clone()).await.unwrap();
        let original = first.attach(&id, 90, 26, false).await.unwrap();
        original.input(b"from-first\r".to_vec()).await.unwrap();
        wait_for_screen(&first, &id, "reply:from-first")
            .await
            .unwrap();
        assert!(
            second
                .session_terminal_state(&id)
                .await
                .unwrap()
                .unwrap()
                .attached
        );
        let viewer = second.attach(&id, 60, 22, true).await.unwrap();
        viewer.close().await;
        let controller = second.attach(&id, 60, 22, false).await.unwrap();
        controller.input(b"from-second\r".to_vec()).await.unwrap();
        wait_for_screen(&second, &id, "reply:from-second")
            .await
            .unwrap();
        assert_eq!(second.capture(pid).await.unwrap(), before);
        controller.close().await;
    })
    .await;
    first.end_session(&id).await.unwrap();
    result.unwrap();
}

async fn wait_for_screen(machine: &Machine, id: &str, expected: &str) -> Result<(), SshError> {
    let mut screen = String::new();
    for _ in 0..50 {
        screen = machine
            .capture(format!("{TMUX} capture-pane -p -t {id}:0.0"))
            .await?;
        if screen
            .lines()
            .any(|line| line.trim().trim_start_matches('•').trim() == expected)
        {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(700)).await;
    }
    Err(format!("Codex did not display the expected response: {expected}\n{screen}").into())
}

async fn send_prompt(terminal: &Terminal, prompt: String) -> Result<(), SshError> {
    terminal
        .input(format!("\x1b[200~{prompt}\x1b[201~").into_bytes())
        .await?;
    tokio::time::sleep(Duration::from_millis(400)).await;
    terminal.input(vec![b'\r']).await?;
    Ok(())
}

#[tokio::test]
#[ignore = "requires an authorized test SSH host with a signed-in Codex CLI"]
async fn codex_context_survives_client_handoff() {
    let expected = std::env::var("HAPPIEST_TEST_HOST_KEY").expect("set HAPPIEST_TEST_HOST_KEY");
    let untrusted = test_machine(None).sessions().await;
    assert!(
        matches!(untrusted, Err(SshError::HostKey { fingerprint, changed: false }) if fingerprint == expected)
    );
    let mismatched = test_machine(Some("SHA256:invalid".to_owned()))
        .sessions()
        .await;
    assert!(matches!(
        mismatched,
        Err(SshError::HostKey { changed: true, .. })
    ));

    let desktop = test_machine(Some(expected.clone()));
    let phone = test_machine(Some(expected));
    let cwd = std::env::var("HAPPIEST_TEST_CWD").expect("set HAPPIEST_TEST_CWD");
    let id = desktop.create(Agent::Codex, cwd).await.unwrap();

    let result = async {
        let mut first = desktop.attach(&id, 110, 32, false).await?;
        let observed = phone
            .sessions()
            .await?
            .sessions
            .into_iter()
            .any(|session| session.id == id);
        if !observed {
            return Err("Second client could not discover the newly created session.".into());
        }

        // Codex may ask to trust the empty test directory on first launch.
        tokio::time::sleep(Duration::from_secs(2)).await;
        let screen = desktop
            .capture(format!("{TMUX} capture-pane -p -t {id}:0.0"))
            .await?;
        if screen.contains("Do you trust") || screen.contains("Trust this") {
            first.input(vec![b'\r']).await?;
            tokio::time::sleep(Duration::from_secs(2)).await;
        }

        let label = format!("Handoff-{}", Uuid::new_v4().simple());
        send_prompt(
            &first,
            format!("Remember {label} for my next message. Reply only READY."),
        )
        .await?;
        wait_for_screen(&desktop, &id, "READY").await?;

        let pid = desktop
            .capture(format!(
                "{TMUX} display-message -p -t {id}:0.0 '#{{pane_pid}}'"
            ))
            .await?;
        let second = phone.attach(&id, 92, 28, false).await?;
        let detached = timeout(Duration::from_secs(5), async {
            while let Some(message) = first.receive().await {
                if matches!(message, ChannelMsg::Eof | ChannelMsg::Close) {
                    return;
                }
            }
        })
        .await;
        if detached.is_err() {
            return Err("The first terminal did not close after takeover.".into());
        }

        send_prompt(
            &second,
            "Reply with only the label I asked you to remember.".to_owned(),
        )
        .await?;
        wait_for_screen(&phone, &id, &label).await?;
        let after = phone
            .capture(format!(
                "{TMUX} display-message -p -t {id}:0.0 '#{{pane_pid}}'"
            ))
            .await?;
        if pid != after {
            return Err("The Codex process changed during handoff.".into());
        }
        Ok::<_, SshError>(())
    }
    .await;

    let _ = desktop
        .execute(format!("{TMUX} kill-session -t '={id}'"))
        .await;
    result.unwrap();
}

#[tokio::test]
#[ignore = "requires a dedicated test SSH host"]
async fn temporary_terminal_ends_remote_shell() {
    let fingerprint = std::env::var("HAPPIEST_TEST_HOST_KEY").expect("set HAPPIEST_TEST_HOST_KEY");
    let machine = test_machine(Some(fingerprint));
    let mut terminal = machine.temporary_terminal(80, 24, None, None).await.unwrap();
    terminal
        .input(b" printf '\\n%s%s\\n' 'HAPPIEST-PID:' \"$$\"\r".to_vec())
        .await
        .unwrap();
    let pid = timeout(Duration::from_secs(8), async {
        let mut screen = Vec::new();
        while let Some(message) = terminal.receive().await {
            if let ChannelMsg::Data { data } = message {
                screen.extend_from_slice(&data);
                for line in String::from_utf8_lossy(&screen).split_terminator('\n') {
                    if let Some(pid) = line.strip_prefix("HAPPIEST-PID:") {
                        if let Ok(pid) = pid.trim_end_matches('\r').parse::<u32>() {
                            return pid;
                        }
                    }
                }
            }
        }
        panic!("SSH shell closed before reporting its PID");
    })
    .await
    .unwrap();

    terminal.close().await;
    drop(terminal);
    for _ in 0..16 {
        let output = machine
            .capture(format!("kill -0 {pid} 2>/dev/null || printf '%s' 'closed'"))
            .await
            .unwrap();
        if output == "closed" {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("remote login shell remained alive after closing the SSH PTY");
}

#[tokio::test]
#[ignore = "requires an isolated SSH host with prepared tmux fixtures"]
async fn session_listing_reports_tmux_activity() {
    let fingerprint = std::env::var("HAPPIEST_TEST_HOST_KEY").expect("set HAPPIEST_TEST_HOST_KEY");
    let machine = test_machine(Some(fingerprint));
    let listing = machine.sessions().await.unwrap();
    assert!(listing.tmux_install.is_none());
    let fixture = |key| {
        let id = std::env::var(key).unwrap();
        listing
            .sessions
            .iter()
            .find(|session| session.id == id)
            .unwrap()
    };
    let active = fixture("HAPPIEST_TEST_ACTIVE_SESSION");
    let idle = fixture("HAPPIEST_TEST_IDLE_SESSION");
    let dead = fixture("HAPPIEST_TEST_DEAD_SESSION");
    assert!(!active.attached);
    assert!(!active.exited);
    assert_eq!(active.activity, SessionActivity::Running);
    assert!(!idle.exited);
    assert_eq!(idle.activity, SessionActivity::Idle);
    assert!(dead.exited);
}

#[tokio::test]
#[ignore = "requires isolated Claude and Codex configurations with a delayed local model endpoint"]
async fn cli_activity_outlasts_terminal_output_window() {
    let machine = if std::env::var("HAPPIEST_TEST_TRANSPORT").as_deref() == Ok("local") {
        Machine::local()
    } else {
        let fingerprint =
            std::env::var("HAPPIEST_TEST_HOST_KEY").expect("set HAPPIEST_TEST_HOST_KEY");
        test_machine(Some(fingerprint))
    };
    let cwd = std::env::var("HAPPIEST_TEST_CWD").expect("set HAPPIEST_TEST_CWD");
    let claude = machine.create(Agent::Claude, cwd.clone()).await.unwrap();
    let codex = machine.create(Agent::Codex, cwd).await.unwrap();

    async fn expect_state(machine: &Machine, ids: &[&str], state: SessionActivity, seconds: u64) {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(seconds);
        loop {
            let listing = machine.sessions().await.unwrap();
            if ids.iter().all(|id| {
                listing.sessions.iter().any(|session| {
                    session.id == *id
                        && !session.exited
                        && matches!(session.activity_source, ActivitySource::Cli)
                        && session.activity == state
                        && session.instruction.as_deref()
                            == (state == SessionActivity::Running).then_some("Respond briefly.")
                })
            }) {
                return;
            }
            if tokio::time::Instant::now() >= deadline {
                for session in &listing.sessions {
                    eprintln!(
                        "{}: {:?} {:?}, instruction: {:?}",
                        session.id, session.activity, session.activity_source, session.instruction
                    );
                }
                for id in ids {
                    let screen = machine
                        .capture(format!("{TMUX} capture-pane -p -t {id}:0.0"))
                        .await
                        .unwrap_or_default();
                    eprintln!("{id}: {screen}");
                }
                panic!("did not observe CLI state {state:?} for both sessions");
            }
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
    }

    let ids = [&*claude, &*codex];
    expect_state(&machine, &ids, SessionActivity::Idle, 12).await;
    let a = machine.attach(&claude, 100, 28, false).await.unwrap();
    let b = machine.attach(&codex, 100, 28, false).await.unwrap();
    send_prompt(&a, "Respond briefly.".to_owned())
        .await
        .unwrap();
    send_prompt(&b, "Respond briefly.".to_owned())
        .await
        .unwrap();
    let mut terminal_readers = tokio::task::JoinSet::new();
    for mut terminal in [a, b] {
        terminal_readers.spawn(async move {
            while terminal.receive().await.is_some() {}
        });
    }
    expect_state(&machine, &ids, SessionActivity::Running, 10).await;
    tokio::time::sleep(Duration::from_secs(17)).await;
    expect_state(&machine, &ids, SessionActivity::Running, 2).await;
    expect_state(&machine, &ids, SessionActivity::Idle, 24).await;
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn local_machine_opens_a_pty_and_serves_files_without_ssh() {
    let machine = Machine::local();
    let mut terminal = machine
        .open_terminal(
            80,
            24,
            Some("stty size; read line; printf 'read:%s\\n' \"$line\"".into()),
        )
        .await
        .unwrap();
    async fn wait_for(terminal: &mut Terminal, needle: &str) {
        timeout(Duration::from_secs(3), async {
            let mut screen = String::new();
            while let Some(ChannelMsg::Data { data }) = terminal.receive().await {
                screen.push_str(&String::from_utf8_lossy(&data));
                if screen.contains(needle) {
                    return;
                }
            }
            panic!("missing local PTY output {needle:?}: {screen:?}");
        })
        .await
        .unwrap();
    }
    wait_for(&mut terminal, "24 80").await;
    terminal.resize(90, 30).await.unwrap();
    terminal
        .input(b"local-user-input\r".to_vec())
        .await
        .unwrap();
    wait_for(&mut terminal, "read:local-user-input").await;

    let folder = tempfile::tempdir().unwrap();
    std::fs::write(folder.path().join("test.txt"), b"local").unwrap();
    let connection = machine.sftp().await.unwrap();
    assert!(connection
        .sftp
        .read_dir(folder.path().to_str().unwrap())
        .await
        .unwrap()
        .any(|entry| entry.file_name() == "test.txt"));
}

#[tokio::test]
#[ignore = "requires isolated local Claude and Codex configurations with a delayed local model endpoint"]
async fn resumes_original_local_cli_history() {
    let machine = Machine::local();
    let cwd = std::env::var("HAPPIEST_TEST_CWD").expect("use an isolated test workspace");
    let command = |agent: Agent| {
        format!(
            "{REMOTE_PATH}cd {} && exec {}",
            shell_quote(&cwd),
            agent.executable()
        )
    };
    let mut claude = machine
        .open_terminal(100, 28, Some(command(Agent::Claude)))
        .await
        .unwrap();
    let mut codex = machine
        .open_terminal(100, 28, Some(command(Agent::Codex)))
        .await
        .unwrap();

    async fn wait_for_terminal(terminal: &mut Terminal, text: &str) {
        timeout(Duration::from_secs(10), async {
            let mut output = String::new();
            while let Some(ChannelMsg::Data { data }) = terminal.receive().await {
                output.push_str(&String::from_utf8_lossy(&data));
                if output.contains(text) {
                    return;
                }
            }
            panic!("terminal stopped before displaying {text}");
        })
        .await
        .unwrap();
    }

    wait_for_terminal(&mut claude, "Claude Code").await;
    wait_for_terminal(&mut codex, "OpenAI Codex").await;
    tokio::time::sleep(Duration::from_secs(1)).await;
    let prior_text = "Respond briefly.";
    send_prompt(&claude, prior_text.to_owned()).await.unwrap();
    send_prompt(&codex, prior_text.to_owned()).await.unwrap();
    tokio::time::sleep(Duration::from_secs(28)).await;
    claude.close().await;
    codex.close().await;
    drop((claude, codex));

    for agent in [Agent::Claude, Agent::Codex] {
        let page = serde_json::to_value(history::list(agent, None).await.unwrap()).unwrap();
        let item = page["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["cwd"] == cwd)
            .unwrap_or_else(|| {
                panic!(
                    "outside {} session missing from local history",
                    agent.executable()
                )
            });
        let original_id = item["id"].as_str().unwrap();
        let id = machine
            .resume_local(agent, original_id, &cwd)
            .await
            .unwrap();
        assert_eq!(id, format!("{}-{original_id}", agent.executable()));
        assert_eq!(
            machine
                .resume_local(agent, original_id, &cwd)
                .await
                .unwrap(),
            id
        );
        let _attached = machine.attach(&id, 100, 28, false).await.unwrap();
        assert_eq!(machine.session_directory(&id).await.unwrap(), cwd);
        let mut screen = String::new();
        for _ in 0..35 {
            screen = machine
                .capture(format!("{TMUX} capture-pane -p -t {id}:0.0"))
                .await
                .unwrap();
            if screen.contains(prior_text) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        assert!(
            screen.contains(prior_text),
            "original prompt absent from resumed {} terminal: {screen}",
            agent.executable()
        );
        machine.end_session(&id).await.unwrap();

        let reopened = format!("{}-{}", agent.executable(), Uuid::new_v4());
        machine.resume_exited_session(&reopened, Some(SavedAgentSession {
            agent_session_id: Some(original_id.to_owned()),
            cwd: cwd.clone(),
        })).await.unwrap();
        let mut resumed = machine.attach(&reopened, 100, 28, false).await.unwrap();
        wait_for_terminal(&mut resumed, prior_text).await;
        machine.end_session(&reopened).await.unwrap();
    }
}

#[tokio::test]
#[ignore = "requires isolated Claude and Codex configurations"]
async fn applies_native_agent_settings() {
    use super::agent_settings::Selection;

    let machine = Machine::local();
    let cwd = std::env::var("HAPPIEST_TEST_CWD").expect("use an isolated test workspace");
    for agent in [Agent::Claude, Agent::Codex] {
        let id = machine.create(agent, cwd.clone()).await.unwrap();
        let mut terminal = machine.attach(&id, 105, 34, false).await.unwrap();
        let capture = || machine.capture(format!("{TMUX} capture-pane -p -t '{id}:'"));
        let mut screen = String::new();
        for _ in 0..60 {
            let _ = timeout(Duration::from_millis(50), terminal.receive()).await;
            screen = capture().await.unwrap();
            if screen.contains("Ask Codex") || screen.contains("❯") {
                break;
            }
        }
        assert!(
            screen.contains("❯") || screen.contains("Ask Codex"),
            "{screen}"
        );

        terminal.input(b"private-draft".to_vec()).await.unwrap();
        tokio::time::sleep(Duration::from_millis(450)).await;
        assert!(capture().await.unwrap().contains("private-draft"));
        assert!(machine
            .apply_agent_setting(
                &terminal,
                &id,
                Selection::Effort {
                    value: "high".into()
                }
            )
            .await
            .is_err());
        assert!(capture().await.unwrap().contains("private-draft"));
        terminal.input(vec![21]).await.unwrap();
        tokio::time::sleep(Duration::from_millis(450)).await;

        let (model, effort, expected) = match agent {
            Agent::Claude => ("sonnet".to_owned(), None, "Set model to Sonnet".to_owned()),
            Agent::Codex => {
                let models = machine.codex_models(&id).await.unwrap();
                let model = models
                    .into_iter()
                    .find(|entry| {
                        ["medium", "high"].into_iter().all(|level| {
                            entry
                                .supported_reasoning_efforts
                                .iter()
                                .any(|effort| effort.reasoning_effort == level)
                        })
                    })
                    .expect("fixture needs a model with medium and high reasoning")
                    .model;
                let expected = format!("Model changed to {model}");
                (model, Some("medium".to_owned()), expected)
            }
            Agent::Antigravity => unreachable!("fixture uses Claude Code and Codex"),
        };
        machine
            .apply_agent_setting(
                &terminal,
                &id,
                Selection::Model {
                    value: model,
                    effort,
                },
            )
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(550)).await;
        let screen = capture().await.unwrap();
        assert!(
            screen.to_lowercase().contains(&expected.to_lowercase()),
            "{screen}"
        );
        if matches!(agent, Agent::Codex) {
            assert!(screen.contains("medium"), "{screen}");
        }

        machine
            .apply_agent_setting(
                &terminal,
                &id,
                Selection::Effort {
                    value: "high".into(),
                },
            )
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(550)).await;
        let screen = capture().await.unwrap();
        assert!(screen.contains("high"), "{screen}");
        machine.end_session(&id).await.unwrap();
    }
}

#[cfg(target_os = "macos")]
#[tokio::test]
#[ignore = "requires an isolated loopback SSH host and temporary local HOME"]
async fn skills_archives_round_trip_over_ssh() {
    use serde_json::json;
    let machine = test_machine(Some(std::env::var("HAPPIEST_TEST_HOST_KEY").unwrap()));
    let local = Machine::local();
    let owner = "loopback-library";
    let name = "portable-fixture";
    let home = std::env::var_os("HOME").expect("temporary HOME");
    let path = std::path::PathBuf::from(home).join(".claude/skills").join(name);
    assert!(std::env::var_os("HAPPIEST_TEST_ISOLATED_SKILLS").is_some());
    std::fs::create_dir_all(&path).unwrap();
    std::fs::write(path.join("SKILL.md"), "---\nname: portable-fixture\ndescription: An isolated sync fixture\n---\nFixture\n").unwrap();
    assert!(std::process::Command::new("/bin/dd").arg("if=/dev/urandom")
        .arg(format!("of={}", path.join("fixture.bin").display())).args(["bs=1024", "count=512"])
        .output().unwrap().status.success());
    let read = |agent| json!({"action":"read","agent":agent,"name":name,"owner":owner});
    let archive = local.skills_helper(read("claude")).await.unwrap();
    assert!(archive["archive"].as_str().unwrap().len() > 262_144);
    local.skills_helper(json!({"action":"write","agent":"library","name":name,"owner":owner,
        "archive":archive["archive"]})).await.unwrap();
    let install = json!({"action":"write","agent":"codex","name":name,"owner":owner,
        "hash":archive["hash"],"archive":archive["archive"]});
    machine.skills_helper(install).await.unwrap();
    let scan = || json!({"action":"scan","owner":owner,"hashes":{(name):archive["hash"]}});
    let current = machine.skills_helper(scan()).await.unwrap();
    assert!(current["rows"].as_array().unwrap().iter().any(|row| row["name"] == name && row["state"] == "synced"));
    machine.capture("printf '\\nSSH change\\n' >> \"$HOME/.agents/skills/portable-fixture/SKILL.md\"".into()).await.unwrap();
    let current = machine.skills_helper(scan()).await.unwrap();
    assert!(current["rows"].as_array().unwrap().iter().any(|row| row["name"] == name && row["state"] == "modified"));
    let pull = machine.skills_helper(read("codex")).await.unwrap();
    local.skills_helper(json!({"action":"write","agent":"library","name":name,"owner":owner,
        "archive":pull["archive"],"overwrite":true})).await.unwrap();
    assert_eq!(local.skills_helper(read("library")).await.unwrap()["hash"], pull["hash"]);
}

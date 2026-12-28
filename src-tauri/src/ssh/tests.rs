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
    let fixture = prompt_fixture(folder.path());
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
        machine.end_session(&id).await.unwrap();
        assert!(!machine.stage_ready_tied(&id, draft).await.unwrap());
    }
}

#[tokio::test]
#[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
async fn room_wake_submits_only_into_an_empty_idle_composer() {
    assert!(std::env::var_os("TMUX_TMPDIR").is_some());
    let folder = tempfile::tempdir().unwrap();
    let log = folder.path().join("input");
    let binary = folder.path().join("2.1.352");
    std::fs::copy(prompt_fixture(folder.path()), &binary).unwrap();
    let machine = Machine::local();
    let packet = "[Tied Room · 唤醒]\n房间目标：fixture\nT-2 实验（待办，你负责）";
    for (marker, prompt, expected) in [
        ("idle", "❯\u{a0}", Paste::Submitted),
        ("idle", "❯\u{a0}\x1b[2msuggested task\x1b[0m", Paste::Submitted),
        ("idle", "❯\u{a0}user draft", Paste::NotReady),
        ("running", "❯\u{a0}", Paste::NotReady),
        ("waiting", "❯\u{a0}", Paste::NotReady),
    ] {
        std::fs::write(&log, []).unwrap();
        let id = format!("claude-{}", Uuid::new_v4());
        let command = format!("exec {} {} '' {}", shell_quote(binary.to_str().unwrap()),
            shell_quote(log.to_str().unwrap()), shell_quote(prompt));
        machine.capture(format!("{TMUX} new-session -d -s {id} {} \\; set-option -t {id} @happiest-agent-activity {marker}", shell_quote(&command))).await.unwrap();
        for _ in 0..40 {
            let state = machine.capture(format!("{TMUX} display-message -p -t '{id}:' '#{{bracket_paste_flag}}'")).await.unwrap();
            if state.trim() == "1" { break; }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        assert_eq!(machine.submit_ready_tied(&id, packet).await.unwrap(), expected, "{marker}:{prompt}");
        tokio::time::sleep(Duration::from_millis(70)).await;
        let mut wanted = Vec::new();
        if expected == Paste::Submitted {
            wanted = tied_paste(packet).unwrap();
            wanted.push(b'\r');
        }
        assert_eq!(std::fs::read(&log).unwrap(), wanted, "{marker}:{prompt}");
        machine.end_session(&id).await.unwrap();
        assert_eq!(machine.submit_ready_tied(&id, packet).await.unwrap(), Paste::NotReady, "ended session");
    }
}

#[tokio::test]
#[ignore = "requires tmux, cc and an isolated TMUX_TMPDIR"]
async fn room_wake_dismisses_only_the_known_idle_model_notice() {
    assert!(std::env::var_os("TMUX_TMPDIR").is_some());
    let folder = tempfile::tempdir().unwrap();
    let log = folder.path().join("input");
    let binary = prompt_fixture(folder.path());
    let machine = Machine::local();
    let packet = "[Tied Room · 唤醒]\nfixture";
    let notice = "\x1b[8;1H┃ Introducing Gemini Helium\x1b[9;1H┃ The next evolution of Gemini models for efficient, fast tasks.\x1b[10;1H┃ esc to dismiss";
    for (status, marker, prompt, dismiss, stays) in [
        (notice, "running", "> ", true, false),
        (notice, "running", "> ", true, true),
        (notice, "waiting", "> ", false, false),
        (notice, "running", "> user draft", false, false),
        ("┃ Permission required: esc to dismiss", "running", "> ", false, false),
    ] {
        std::fs::write(&log, []).unwrap();
        let id = format!("agy-{}", Uuid::new_v4());
        let command = format!("exec {} {} {} {} {}", shell_quote(binary.to_str().unwrap()), shell_quote(log.to_str().unwrap()), shell_quote(status), shell_quote(prompt), if stays { "keep-notice" } else { "normal" });
        machine.capture(format!("{TMUX} new-session -d -s {id} {} \\; set-option -t {id} @happiest-agent-activity {marker}", shell_quote(&command))).await.unwrap();
        for _ in 0..40 {
            if machine.capture(format!("{TMUX} display-message -p -t '{id}:' '#{{bracket_paste_flag}}'")).await.unwrap().trim() == "1" { break; }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        assert_eq!(machine.submit_ready_tied(&id, packet).await.unwrap(), Paste::NotReady);
        tokio::time::sleep(Duration::from_millis(70)).await;
        assert_eq!(std::fs::read(&log).unwrap(), if dismiss {vec![27]} else {vec![]}, "{marker}:{prompt}");
        if stays {
            for _ in 0..2 { assert_eq!(machine.submit_ready_tied(&id, packet).await.unwrap(), Paste::NotReady); }
            tokio::time::sleep(Duration::from_millis(70)).await;
            assert_eq!(std::fs::read(&log).unwrap(), vec![27], "persistent notice gets only one Escape");
        } else if dismiss {
            assert_eq!(machine.submit_ready_tied(&id, packet).await.unwrap(), Paste::Submitted);
            let mut expected = vec![27]; expected.extend(tied_paste(packet).unwrap()); expected.push(b'\r');
            tokio::time::sleep(Duration::from_millis(70)).await;
            assert_eq!(std::fs::read(&log).unwrap(), expected);
        }
        machine.end_session(&id).await.unwrap();
    }
}

/// Room wakes also go into a terminal the user is watching. A key from the attached client in the current
/// second refuses the paste, and a key while the paste settles leaves it unsent for the user.
#[tokio::test]
#[ignore = "requires tmux, cc and an isolated TMUX_TMPDIR"]
async fn room_wake_yields_to_a_user_typing_in_an_attached_terminal() {
    assert!(std::env::var_os("TMUX_TMPDIR").is_some());
    let folder = tempfile::tempdir().unwrap();
    let log = folder.path().join("input");
    let binary = folder.path().join("2.1.352");
    std::fs::copy(prompt_fixture(folder.path()), &binary).unwrap();
    let machine = Machine::local();
    let packet = "[Tied Room · 唤醒]\n房间目标：fixture\nT-2 实验（待办，你负责）";
    let start = |id: String| {
        let command = format!("exec {} {} '' {}", shell_quote(binary.to_str().unwrap()), shell_quote(log.to_str().unwrap()), shell_quote("❯\u{a0}"));
        let machine = machine.clone();
        async move {
            machine.capture(format!("{TMUX} new-session -d -x 100 -y 28 -s {id} {} \\; set-option -t {id} @happiest-agent-activity idle", shell_quote(&command))).await.unwrap();
            for _ in 0..40 {
                let state = machine.capture(format!("{TMUX} display-message -p -t '{id}:' '#{{bracket_paste_flag}}'")).await.unwrap();
                if state.trim() == "1" { break; }
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
            let terminal = machine.attach(&id, 100, 28, false).await.unwrap();
            // Attaching counts as activity, recorded in whole seconds: wait for a full quiet second.
            tokio::time::sleep(Duration::from_millis(2100)).await;
            terminal
        }
    };
    let mut wanted = tied_paste(packet).unwrap();

    // Watched but quiet: the wake is submitted.
    std::fs::write(&log, []).unwrap();
    let id = format!("claude-{}", Uuid::new_v4());
    let terminal = start(id.clone()).await;
    assert_eq!(machine.submit_ready_tied(&id, packet).await.unwrap(), Paste::Submitted);
    tokio::time::sleep(Duration::from_millis(70)).await;
    wanted.push(b'\r');
    assert_eq!(std::fs::read(&log).unwrap(), wanted);
    wanted.pop();
    terminal.close().await;
    machine.end_session(&id).await.unwrap();

    // A key just now: nothing is written.
    std::fs::write(&log, []).unwrap();
    let id = format!("claude-{}", Uuid::new_v4());
    let terminal = start(id.clone()).await;
    terminal.input(b"x".to_vec()).await.unwrap();
    tokio::time::sleep(Duration::from_millis(60)).await;
    assert_eq!(machine.submit_ready_tied(&id, packet).await.unwrap(), Paste::NotReady);
    tokio::time::sleep(Duration::from_millis(70)).await;
    assert_eq!(std::fs::read(&log).unwrap(), b"x");
    terminal.close().await;
    machine.end_session(&id).await.unwrap();

    // A key while the paste settles: the packet stays in the composer without Enter.
    std::fs::write(&log, []).unwrap();
    let id = format!("claude-{}", Uuid::new_v4());
    let terminal = start(id.clone()).await;
    let typing = async {
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while std::fs::read(&log).unwrap().is_empty() && std::time::Instant::now() < deadline {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        terminal.input(b"y".to_vec()).await.unwrap();
    };
    let (outcome, ()) = tokio::join!(machine.submit_ready_tied(&id, packet), typing);
    assert_eq!(outcome.unwrap(), Paste::Staged);
    tokio::time::sleep(Duration::from_millis(70)).await;
    wanted.push(b'y');
    assert_eq!(std::fs::read(&log).unwrap(), wanted);
    terminal.close().await;
    machine.end_session(&id).await.unwrap();
}

/// Calls the group machine helper's app entry point in a throwaway HOME, as Happiest does over SSH.
fn room_app(home: &std::path::Path, group: &str, action: &str, payload: serde_json::Value) -> serde_json::Value {
    use std::io::Write;
    let mut input = serde_json::json!({
        "source": include_str!("tied-exchange.py"), "context": include_str!("tied-context.py"),
        "board": include_str!("tied-monitor.py"), "room": include_str!("tied-room.py"),
    });
    input.as_object_mut().unwrap().extend(payload.as_object().unwrap().clone());
    let mut child = std::process::Command::new("python3")
        .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/src/ssh/tied-exchange.py")).args(["app", action, group])
        .env("HOME", home).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped())
        .spawn().unwrap();
    child.stdin.take().unwrap().write_all(input.to_string().as_bytes()).unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success(), "{action}: {}", String::from_utf8_lossy(&output.stderr));
    serde_json::from_slice(&output.stdout).unwrap_or(serde_json::Value::Null)
}

/// Three fake members in an isolated tmux work through a room: the lead assigns, the developer finishes and
/// discusses, completion notices flow back, a draft blocks a wake until it is cleared, and the user accepts the goal.
#[tokio::test]
#[ignore = "requires tmux, python3, cc and an isolated TMUX_TMPDIR"]
async fn room_runs_end_to_end_with_fake_members() {
    assert!(std::env::var_os("TMUX_TMPDIR").is_some());
    let folder = tempfile::tempdir().unwrap();
    let dir = folder.path();
    let home = dir.join("home");
    std::fs::create_dir(&home).unwrap();
    let source = dir.join("agent.c");
    let binary = dir.join("2.1.352");
    // Draws an empty Claude composer (or a user draft until Ctrl-U), then on Enter writes the pasted packet
    // to a file, hides the composer while the brain script acts, and redraws it.
    std::fs::write(&source, r#"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <termios.h>
#include <unistd.h>
static void draw(const char *prompt) {
    const char *edge = "──────────────────────────────";
    printf("\x1b[2J\x1b[?2004h\x1b[?25h\x1b[10;1H\x1b[11;1H%s\x1b[12;1H%s\x1b[13;1H%s\x1b[14;1H? for shortcuts\x1b[12;3H", edge, prompt, edge);
    fflush(stdout);
}
int main(int argc, char **argv) {
    struct termios terminal;
    if ((argc != 4 && argc != 5) || tcgetattr(STDIN_FILENO, &terminal) != 0) return 1;
    cfmakeraw(&terminal);
    if (tcsetattr(STDIN_FILENO, TCSANOW, &terminal) != 0) return 1;
    static char packet[65536];
    size_t size = 0;
    int draft = argv[3][0] == '1';
    draw(draft ? "\xe2\x9d\xaf\xc2\xa0user draft" : "\xe2\x9d\xaf\xc2\xa0");
    char input;
    while (read(STDIN_FILENO, &input, 1) == 1) {
        if (input == 0x15) { draft = 0; draw("\xe2\x9d\xaf\xc2\xa0"); continue; }
        if (input != '\r') { if (size < sizeof(packet) - 1) packet[size++] = input; continue; }
        packet[size] = 0;
        FILE *file = fopen(argv[1], "w");
        if (!file) return 1;
        fputs(packet, file);
        fclose(file);
        size = 0;
        printf("\x1b[2J\x1b[1;1Hworking");
        fflush(stdout);
        if (system(argv[2]) != 0) return 1;
        draw("\xe2\x9d\xaf\xc2\xa0");
    }
    return 0;
}
"#).unwrap();
    assert!(std::process::Command::new("cc").arg(&source).arg("-o").arg(&binary).status().unwrap().success());
    let group = Uuid::new_v4().to_string();
    let [lead, dev, review] = [0; 3].map(|_| format!("claude-{}", Uuid::new_v4()));
    let routes = serde_json::json!([{"from": lead, "to": dev}, {"from": dev, "to": review}, {"from": lead, "to": review}]);
    room_app(&home, &group, "setup", serde_json::json!({"members": {&lead: "Lead", &dev: "Dev", &review: "Review"}, "routes": routes}));
    room_app(&home, &group, "room_open", serde_json::json!({"goal": "写完实验报告", "lead": lead}));
    let root = home.join(".local/share/happiest/tied").join(&group);
    let brain = dir.join("brain.py");
    std::fs::write(&brain, format!(r#"
import json, os, subprocess, sys
member, packet_path, log_path = sys.argv[1:4]
packet = open(packet_path, encoding="utf8").read()
def run(*args):
    result = subprocess.run([sys.executable, {exchange:?}, "--as", member, "--json", *args], capture_output=True, text=True,
                            env={{**os.environ, "HOME": {home:?}}})
    with open(log_path, "a", encoding="utf8") as log:
        log.write(" ".join(args[:2]) + " -> " + result.stdout.strip().splitlines()[-1] + "\n")
assert packet.startswith("\x1b[200~[Tied Room · 唤醒]") or packet.startswith("[Tied Room · 唤醒]"), packet[:80]
if member == {lead:?}:
    if "统筹目标 T-1" in packet:
        run("task", "new", "--title", "跑实验", "--to", {dev:?}, "--accept", "说明完成情况")
    if "T-2 跑实验 完成" in packet:
        run("task", "set", "T-1", "--status", "done", "--note", "实验完成，报告就绪")
elif member == {dev:?}:
    if "task take T-2" in packet:
        run("task", "take", "T-2")
        run("send", "--to", {review:?}, "--text", "请复核实验设置")
        run("task", "set", "T-2", "--status", "done", "--note", "完成并自测")
elif "请复核实验设置" in packet:
    run("note", "--text", "已复核，设置无误")
"#, exchange = root.join("exchange.approval.py"), home = home, lead = lead, dev = dev, review = review)).unwrap();
    let machine = Machine::local();
    for member in [&lead, &dev, &review] {
        let packet = dir.join(format!("{member}.packet"));
        let log = dir.join(format!("{member}.log"));
        let think = format!("python3 {} {} {} {}", shell_quote(brain.to_str().unwrap()), member, shell_quote(packet.to_str().unwrap()), shell_quote(log.to_str().unwrap()));
        let command = format!("exec {} {} {} {}", shell_quote(binary.to_str().unwrap()), shell_quote(packet.to_str().unwrap()),
            shell_quote(&think), if member == &review { "1" } else { "0" });
        machine.capture(format!("{TMUX} new-session -d -s {member} {} \\; set-option -t {member} @happiest-agent-activity idle", shell_quote(&command))).await.unwrap();
        for _ in 0..40 {
            let state = machine.capture(format!("{TMUX} display-message -p -t '{member}:' '#{{bracket_paste_flag}}'")).await.unwrap();
            if state.trim() == "1" { break; }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }
    // The scheduler loop of the Mac, driven by the same operations: queue, begin, guarded paste with Enter, finish or release.
    let mut refused = 0;
    let mut cleared = false;
    let mut accepted = false;
    for _ in 0..80 {
        let queue = room_app(&home, &group, "room_queue", serde_json::json!({}));
        for member in [&lead, &dev, &review] {
            if queue["members"][member]["waking"] != true || queue["members"][member]["staged"] == true { continue; }
            let begin = room_app(&home, &group, "room_wake_begin", serde_json::json!({"member": member}));
            let Some(packet) = begin["packet"].as_str() else { continue };
            let receipt = begin["receipt"].as_str().unwrap();
            match machine.submit_ready_tied(member, packet).await.unwrap() {
                Paste::Submitted => { room_app(&home, &group, "room_wake_finish", serde_json::json!({"member": member, "receipt": receipt, "outcome": "submitted"})); }
                outcome => {
                    assert_eq!(outcome, Paste::NotReady);
                    room_app(&home, &group, "room_wake_release", serde_json::json!({"member": member, "receipt": receipt, "reason": "busy"}));
                    if member == &review && !cleared {
                        refused += 1;
                        // The user's draft blocked the wake. Clearing it lets the next tick deliver.
                        machine.capture(format!("{TMUX} send-keys -t '{member}:' C-u")).await.unwrap();
                        cleared = true;
                    }
                }
            }
        }
        let summary = room_app(&home, &group, "read", serde_json::json!({}))["room"].clone();
        let root_task = summary["tasks"].as_array().unwrap().iter().find(|task| task["id"] == "T-1").unwrap().clone();
        let gate = summary["asks"].as_array().unwrap().iter().find(|card| card["gate"] == "T-1" && card["state"] == "pending").cloned();
        if let (Some(card), false) = (gate, accepted) {
            assert_eq!(root_task["status"], "in_review");
            room_app(&home, &group, "room_answer", serde_json::json!({"roomId": summary["id"], "ask": card["id"], "action": "accept"}));
            accepted = true;
        }
        if accepted && std::fs::read_to_string(dir.join(format!("{review}.log"))).is_ok_and(|log| log.contains("note")) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(150)).await;
    }
    let summary = room_app(&home, &group, "read", serde_json::json!({}))["room"].clone();
    let status = |id: &str| summary["tasks"].as_array().unwrap().iter().find(|task| task["id"] == id).unwrap()["status"].clone();
    assert_eq!((status("T-1"), status("T-2")), (serde_json::json!("done"), serde_json::json!("done")));
    assert!(accepted && refused == 1, "accepted {accepted}, refused {refused}");
    let lead_log = std::fs::read_to_string(dir.join(format!("{lead}.log"))).unwrap();
    let dev_log = std::fs::read_to_string(dir.join(format!("{dev}.log"))).unwrap();
    let review_log = std::fs::read_to_string(dir.join(format!("{review}.log"))).unwrap();
    assert!(lead_log.contains("task new -> {\"ok\":true") && lead_log.contains("task set -> {\"ok\":true"), "{lead_log}");
    assert_eq!(dev_log.matches("{\"ok\":true").count(), 3, "{dev_log}");
    assert!(review_log.contains("note --text -> {\"ok\":true"), "{review_log}");
    // Every member was woken by a packet, and the queues are empty at the end.
    let queues = room_app(&home, &group, "room_queue", serde_json::json!({}));
    assert!([&lead, &dev, &review].iter().all(|member| queues["members"][member]["waking"] == false));
    for member in [&lead, &dev, &review] { machine.end_session(member).await.unwrap(); }
}

/// A raw-mode fake CLI that draws a composer and logs every byte it receives.
fn prompt_fixture(folder: &std::path::Path) -> std::path::PathBuf {
    let source = folder.join("prompt.c");
    let fixture = folder.join("agy");
    std::fs::write(&source, r#"
#include <fcntl.h>
#include <stdio.h>
#include <termios.h>
#include <string.h>
#include <unistd.h>

int main(int argc, char **argv) {
    struct termios terminal;
    if ((argc != 4 && argc != 5) || tcgetattr(STDIN_FILENO, &terminal) != 0) return 1;
    cfmakeraw(&terminal);
    if (tcsetattr(STDIN_FILENO, TCSANOW, &terminal) != 0) return 1;
    int log = open(argv[1], O_WRONLY | O_CREAT, 0600);
    if (log < 0) return 1;
    const char *edge = "──────────────────────────────";
    printf("\x1b[?2004h\x1b[?25h\x1b[10;1H%s\x1b[11;1H%s\x1b[12;1H%s\x1b[13;1H%s\x1b[14;1H? for shortcuts\x1b[12;3H",
           argv[2], edge, argv[3], edge);
    fflush(stdout);
    int notice = strstr(argv[2], "Introducing Gemini Helium") != NULL;
    char input[4096];
    ssize_t size;
    while ((size = read(STDIN_FILENO, input, sizeof(input))) > 0) {
        if (write(log, input, size) != size) return 1;
        if (notice && size == 1 && input[0] == 27 && !(argc > 4 && strcmp(argv[4], "keep-notice") == 0)) {
            notice = 0;
            printf("\x1b[8;1H\x1b[2K\x1b[9;1H\x1b[2K\x1b[10;1H\x1b[2K\x1b[12;3H");
            fflush(stdout);
        }
    }
    close(log);
    return 0;
}
"#).unwrap();
    assert!(std::process::Command::new("cc").arg(&source).arg("-o").arg(&fixture).status().unwrap().success());
    fixture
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

#[path = "spawn_guard_tests.rs"]
mod spawn_guard_tests;

#[tokio::test]
async fn council_install_and_preview_in_isolated_home() {
    // Machine::local inherits HOME. Isolate the process, including all Tied hooks.
    if std::env::var_os("HAPPIEST_COUNCIL_CHILD").is_none() {
        let home = tempfile::tempdir().unwrap();
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "ssh::tests::council_install_and_preview_in_isolated_home", "--nocapture"])
            .env("HAPPIEST_COUNCIL_CHILD", home.path())
            .env("HOME", home.path()).env("TMUX_TMPDIR",home.path())
            .env_remove("XDG_CACHE_HOME").env_remove("XDG_DATA_HOME")
            .output().unwrap();
        assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
        assert!(String::from_utf8_lossy(&output.stdout).contains("1 passed"));
        return;
    }
    use serde_json::json;
    let home = std::env::var_os("HAPPIEST_COUNCIL_CHILD").unwrap();
    assert_eq!(home, std::env::var_os("HOME").unwrap());
    let local = Machine::local();
    let id = || Uuid::new_v4().to_string();
    let (host, target, room) = (id(), id(), id());
    let (owner, other) = (format!("codex-{}",id()),format!("claude-{}",id()));
    let member = format!("codex-{}",id());
    local.tied_exchange(&host,"setup",json!({"members":{&owner:"Lead",&other:"Review"}})).await.unwrap();
    let installed = std::path::PathBuf::from(home).join(".local/share/happiest/tied").join(&host);
    assert!(installed.join("council.py").exists());
    let opened = local.tied_exchange(&host, "room_open", json!({"goal":"Test","lead":owner})).await.unwrap();
    let round = &opened["room"]["id"];
    let config = json!({"name":"","targets":{},"issuedAt":1,"coord":{"grants":{&target:"scope"},
        "updates":[{"id":target,"name":"B","roomId":"","lead":member,"grant":"scope","members":[{"id":member}]}]}});
    local.tied_exchange(&host,"bridge_sync",config.clone()).await.unwrap();
    for verified in [false,true] {
        let proposed = std::process::Command::new("python3").arg(installed.join("exchange.approval.py"))
            .args(["--as",&owner,"coord","open-room","--group",&target,"--goal","Test","--json"]).output().unwrap();
        assert!(proposed.status.success(), "{}", String::from_utf8_lossy(&proposed.stderr));
        let data:serde_json::Value = serde_json::from_slice(&proposed.stdout).unwrap();
        let ask = &data["result"]["ask"];
        let view = local.tied_exchange(&host,"room_view",json!({"roomId":round,"ask":ask})).await.unwrap();
        let mut answer = json!({"roomId":round,"ask":ask,"action":"accept"});
        if verified { answer["coordCard"] = view["card"]["body"].clone(); }
        local.tied_exchange(&host,"room_answer",answer).await.unwrap();
        let poll = local.tied_exchange(&host,"bridge_sync",config.clone()).await.unwrap();
        let jobs = poll["coord"]["jobs"].as_array().unwrap();
        assert_eq!(jobs.len(),usize::from(verified));
        if verified { assert_eq!(&jobs[0]["ask"],ask); }
    }
    // A confirmed dissolve must survive physical deletion of the target.
    let peer = format!("claude-{}", id());
    local.tied_exchange(&target,"setup",json!({"members":{&member:"Test",&peer:"Reviewer"}})).await.unwrap();
    let first=local.tied_exchange(&target,"room_open",json!({"lead":member,"goal":"Old round"})).await.unwrap();
    local.tied_exchange(&target,"room_state",json!({"roomId":first["room"]["id"],"state":"closed"})).await.unwrap();
    let second=local.tied_exchange(&target,"room_open",json!({"lead":member,"goal":"Final round"})).await.unwrap();
    let target_room=&second["room"]["id"];
    local.tied_exchange(&target,"room_user",json!({"roomId":target_room,"kind":"say","task":"T-1","text":"Keep this comment"})).await.unwrap();
    let helper=installed.parent().unwrap().join(&target).join("exchange.approval.py");
    assert!(std::process::Command::new("python3").arg(&helper).args(["--as",&member,"ask","--task","T-1","--kind","confirm","--title","Retain decision"]).output().unwrap().status.success());
    let mut config=config;
    config["coord"]["updates"][0]["roomId"]=target_room.clone();
    local.tied_exchange(&host,"bridge_sync",config.clone()).await.unwrap();
    let proposed=std::process::Command::new("python3").arg(installed.join("exchange.approval.py"))
        .args(["--as",&owner,"coord","propose-end","--group",&target,"--why","Finished","--json"]).output().unwrap();
    let data:serde_json::Value=serde_json::from_slice(&proposed.stdout).unwrap();
    let ask=&data["result"]["ask"];
    let card=local.tied_exchange(&host,"room_view",json!({"roomId":round,"ask":ask})).await.unwrap();
    local.tied_exchange(&host,"room_answer",json!({"roomId":round,"ask":ask,"action":"accept","coordCard":card["card"]["body"]})).await.unwrap();
    let poll=local.tied_exchange(&host,"bridge_sync",config).await.unwrap();
    let job=poll["coord"]["jobs"].as_array().unwrap().iter().find(|job|job["op"]=="propose-end").unwrap();
    let args=json!({"host":host,"round":round,"job":job,"memberIds":[member,peer]});
    let mut bad=args.clone();
    bad["job"]["params"]=json!({"mutated":true});
    assert!(local.tied_exchange(&target,"coord_dissolve",bad).await.is_err());
    let receipt=local.tied_exchange(&target,"coord_dissolve",args.clone()).await.unwrap();
    assert_eq!(local.tied_exchange(&target,"coord_dissolve",args).await.unwrap(),receipt);
    assert!(!helper.parent().unwrap().join("room").exists());
    std::fs::remove_dir_all(helper.parent().unwrap()).unwrap();
    let mut lookup=json!({"archive":receipt["archive"],"round":round,"task":job["task"],"id":job["id"]});
    let history=local.tied_exchange(&host,"coord_archive_view",lookup.clone()).await.unwrap();
    assert_eq!(history["rounds"],json!(["Final round","Old round"]));
    assert!(history.to_string().contains("Keep this comment") && history.to_string().contains("Retain decision"));
    let file=installed.parent().unwrap().parent().unwrap().join("room-archives").join(format!("{}.json",receipt["archive"].as_str().unwrap()));
    assert!(file.metadata().unwrap().permissions().readonly());
    lookup["index"]=json!(1);
    let previous=local.tied_exchange(&host,"coord_archive_view",lookup.clone()).await.unwrap();
    assert_eq!(previous["meta"]["goal"],"Old round");
    lookup["task"]=json!("T-999");
    assert!(local.tied_exchange(&host,"coord_archive_view",lookup).await.is_err());
    let pair = json!({"host":host,"hostName":"Host","hostContact":owner,"target":target,
        "name":"Peer","machine":"local","liaison":member,"grant":"auth","roomId":room,"lead":member,"online":true});
    let sync = json!({"name":"Host","liaison":owner,"issuedAt":1,"councilAccess":{"host":true,"links":[pair]},
        "targets":{"peer":{"name":"Peer","role":"Lead","description":"","grant":"auth","activity":"idle"}}});
    local.tied_exchange(&host,"bridge_sync",sync.clone()).await.unwrap();
    let meeting = local.tied_exchange(&host,"council_ui",json!({"op":"start","topic":"Review","hours":20,
        "deadline":4000000000u64,"groups":[target]})).await.unwrap();
    assert_eq!(meeting["state"],"preview");
    assert_eq!(meeting["projects"]["Peer"]["roomId"],room);
    let no_send = local.tied_exchange(&host,"bridge_sync",sync.clone()).await.unwrap();
    assert!(no_send.get("councilPackets").is_none());
    let allow = json!({"op":"invite","reviewed":true,"id":meeting["id"],"rev":meeting["rev"],"version":0});
    local.tied_exchange(&host,"council_ui",allow).await.unwrap();
    let sent = local.tied_exchange(&host,"bridge_sync",sync).await.unwrap();
    assert_eq!(sent["councilPackets"][0]["to"],target);
    assert!(local.tied_exchange(&host,"council_import",sent["councilPackets"][0].clone()).await.is_err());
}

#[tokio::test]
#[ignore = "isolated fake Claude PTY and coordinator relay"]
async fn coordinator_resumes_without_attaching_or_writing() {
    use std::os::unix::fs::PermissionsExt;
    if std::env::var_os("HAPPIEST_COORD_TEST").is_none() {
        let temp = tempfile::Builder::new().prefix("coord-").tempdir_in("/tmp").unwrap();
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["coordinator_resumes_without_attaching_or_writing","--ignored","--nocapture"])
            .env_clear().env("HOME",temp.path()).env("TMUX_TMPDIR",temp.path())
            .env("HAPPIEST_COORD_TEST","1").env("PATH","/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin")
            .env("SHELL","/bin/sh").env("LANG","en_US.UTF-8").status().unwrap();
        assert!(status.success());
        return;
    }
    let home = std::path::PathBuf::from(std::env::var_os("HOME").unwrap());
    assert_eq!(std::env::var_os("TMUX_TMPDIR").unwrap(), home.as_os_str());
    let bin = home.join(".local/bin/claude");
    std::fs::create_dir_all(bin.parent().unwrap()).unwrap();
    std::fs::write(&bin, r#"#!/bin/sh
case "$1" in --help|--version) exit 0;; esac
test -t 0 || exit 1
stty raw -echo
echo "$*" >> "$HOME/launches"
exec dd bs=1 count=1 of="$HOME/input" 2>/dev/null
"#).unwrap();
    std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o700)).unwrap();
    let machine = Machine::local();
    assert_eq!(machine.capture("command -v claude".into()).await.unwrap().trim(),bin.to_str().unwrap());
    let history = Uuid::new_v4().to_string();
    let id = format!("claude-{}",Uuid::new_v4());
    for _ in 0..2 {
        machine.resume_exited_session(&id,Some(SavedAgentSession {
            agent_session_id: Some(history.clone()),cwd:home.to_string_lossy().into_owned()
        })).await.unwrap();
        for _ in 0..40 {
            if home.join("input").exists() { break; }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        let listing = machine.sessions().await.unwrap();
        let item = listing.sessions.iter().find(|item| item.id == id).unwrap();
        assert!(!item.attached && !item.exited);
    }
    assert_eq!(std::fs::read_to_string(home.join("launches")).unwrap().trim(),format!("--resume {history}"));
    assert!(std::fs::read(home.join("input")).unwrap().is_empty());
    machine.end_session(&id).await.unwrap();
}

use super::*;

/// A missing membership entry is not proof that its CLI has stopped. Exercise the real native
/// preflight and helper transaction with a live isolated tmux pane, without launching any model.
#[tokio::test]
#[ignore = "requires isolated HOME and TMUX_TMPDIR; no real agent is launched"]
async fn spawn_replacement_refuses_a_live_previous_terminal() {
    let home = std::env::var("HOME").unwrap();
    assert!(home.starts_with("/tmp/happiest-spawn-native."));
    assert_eq!(std::env::var("HAPPIEST_SPAWN_TEST_HOME").unwrap(), home);
    assert!(std::env::var_os("TMUX_TMPDIR").is_some());
    let machine = Machine::local();
    let group = Uuid::new_v4().to_string();
    let lead = format!("claude-{}", Uuid::new_v4());
    let peer = format!("codex-{}", Uuid::new_v4());
    let prior = format!("codex-{}", Uuid::new_v4());
    let role = "Reviewer";
    let text = "Review /tmp/中文 图.png without changing the source";
    machine.tied_exchange(&group, "setup", serde_json::json!({
        "members": {&lead: "Lead", &peer: "Dev"}, "routes": [{"from": &lead, "to": &peer}]
    })).await.unwrap();
    machine.tied_exchange(&group, "spawn_policy", serde_json::json!({"member": &lead, "enabled": true})).await.unwrap();
    let root = std::path::Path::new(&home).join(".local/share/happiest/tied").join(&group);
    let command = format!("python3 {} --as {} --json spawn --role {role} --agent codex --worktree current --text {}",
        shell_quote(root.join("exchange.approval.py").to_str().unwrap()), shell_quote(&lead), shell_quote(text));
    let reply: serde_json::Value = serde_json::from_str(&machine.capture(command).await.unwrap()).unwrap();
    assert_eq!(reply["ok"], true, "{reply}");
    let request = reply["result"]["id"].as_str().unwrap();
    let receipt = Uuid::new_v4().to_string();
    let mut claim = serde_json::json!({"id": request, "receipt": receipt, "sender": &lead, "agent": "codex",
        "role": role, "text": text, "worktree": "current", "name": null});
    assert_eq!(machine.tied_exchange(&group, "request_claim", claim.clone()).await.unwrap()["claimed"], true);
    machine.tied_exchange(&group, "join", serde_json::json!({"peer": &lead, "member": &prior,
        "role": role, "routeFrom": &lead, "spawn": {"id": request, "receipt": receipt}})).await.unwrap();
    machine.tied_exchange(&group, "remove_session", serde_json::json!({"session": &prior})).await.unwrap();
    let request_path = root.join("requests").join(format!("{request}.json"));
    let before = std::fs::read(&request_path).unwrap();
    machine.capture(format!("{TMUX} new-session -d -s {prior} 'sleep 60'")).await.unwrap();
    claim["receipt"] = Uuid::new_v4().to_string().into();
    claim["member"] = prior.clone().into();
    let result = machine.tied_exchange(&group, "request_claim", claim.clone()).await;
    machine.end_session(&prior).await.unwrap();
    let error = result.expect_err("a live old terminal must refuse replacement");
    assert!(format!("{error:?}").contains("原成员的会话仍在运行"), "{error:?}");
    assert_eq!(std::fs::read(&request_path).unwrap(), before, "refusal must leave the approved task untouched");
    assert_eq!(machine.tied_exchange(&group, "request_claim", claim).await.unwrap()["claimed"], true,
        "an explicit replacement is allowed after the original terminal stops");
}

//! No GUI dependencies. Only the supervisor owns sockets, devices and secrets.
//! stdin/stdout are private pipes between the supervisor and this process.
mod agent_usage;
mod autopilot;
mod experiments;
mod forwarding;
mod machine_groups;
mod machine_store;
mod overleaf;
mod overview_brief;
mod remote_files;
mod remote_status;
mod session_removal;
mod ssh;
mod tailscale;
mod tied_room;
mod todos;
mod todos_model;
mod very_happy;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use russh::ChannelMsg;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use ssh::{Agent, Login, Machine, SessionListing, SshError};
use std::{
    collections::HashMap,
    future::Future,
    marker::PhantomData,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    self as runtime,
    io::{AsyncBufReadExt, AsyncWriteExt},
    sync::{mpsc, oneshot},
};
use uuid::Uuid;
use zeroize::Zeroizing;

const LOCAL_MACHINE: &str = "local";
type State<'a, T> = &'a T;
struct Webview(String);
impl Webview {
    fn label(&self) -> &str {
        &self.0
    }
}

type Pending = Arc<Mutex<HashMap<Uuid, oneshot::Sender<Result<Value, String>>>>>;
#[derive(Clone)]
struct AppHandle {
    id: Uuid,
    output: mpsc::Sender<Value>,
    pending: Pending,
}

struct Channel<T>(AppHandle, PhantomData<T>);
impl<T> Clone for Channel<T> {
    fn clone(&self) -> Self {
        Self(self.0.clone(), PhantomData)
    }
}
impl<T: Serialize> Channel<T> {
    fn send(&self, message: T) -> Result<(), ()> {
        self.0
            .output
            .try_send(json!({"event": self.0.id, "data": message}))
            .map_err(|_| ())
    }
}
impl AppHandle {
    fn channel<T>(&self) -> Channel<T> {
        Channel(self.clone(), PhantomData)
    }
    async fn ask(&self, kind: &str, args: Value) -> Result<Value, String> {
        let ask = Uuid::new_v4();
        let (send, recv) = oneshot::channel();
        self.pending.lock().unwrap().insert(ask, send);
        let result = tokio::time::timeout(Duration::from_secs(120), async {
            self.output
                .send(json!({"ask":ask,"id":self.id,"kind":kind,"args":args}))
                .await
                .map_err(|_| "工作区已断开。")?;
            recv.await.map_err(|_| "工作区已断开。")?
        })
        .await;
        self.pending.lock().unwrap().remove(&ask);
        result.map_err(|_| "等待工作区确认超时。".to_owned())?
    }
    async fn confirm(&self, action: &str, message: String) -> Result<bool, SshError> {
        Ok(self
            .ask("confirm", json!({"action":action,"message":message}))
            .await?
            == true)
    }
}

mod credentials {
    use super::*;
    pub fn account(host: &str, port: u16, username: &str) -> String {
        json!([host.trim().to_lowercase(), port, username.trim()]).to_string()
    }
    pub async fn load(app: &AppHandle, account: &str) -> Result<Login, String> {
        serde_json::from_value(app.ask("load", json!({"account":account})).await?)
            .map_err(|_| "请重新登录 SSH。".into())
    }
    pub async fn save(app: &AppHandle, account: &str, data: &[u8]) -> Result<(), String> {
        let login: Login = serde_json::from_slice(data).map_err(|_| "SSH 凭据无效。")?;
        app.ask("save", json!({"account":account,"login":login}))
            .await
            .map(drop)
    }
    pub async fn forget(app: &AppHandle, account: &str) -> Result<(), String> {
        app.ask("forget", json!({"account":account}))
            .await
            .map(drop)
    }
}

include!("workspace_commands.rs");
include!("room_artifact.rs");

#[derive(Default)]
struct Engine {
    state: AppState,
    overleaf: overleaf::Overleaf,
    directory: PathBuf,
    tunnels: forwarding::Tunnels,
    watch: todos::Watch,
    monitor: todos_model::Monitor,
    brief: overview_brief::BriefGate,
}
#[derive(Deserialize)]
struct Request {
    id: Uuid,
    window: String,
    command: String,
    args: Value,
    // Internal staging path from the supervisor, never parsed out of client arguments.
    file: Option<PathBuf>,
}
fn decode<T: DeserializeOwned>(v: &Value, key: &str) -> Result<T, SshError> {
    serde_json::from_value(v[key].clone()).map_err(|_| format!("工作区参数无效 · {key}").into())
}
fn value(v: impl Serialize) -> Result<Value, SshError> {
    serde_json::to_value(v).map_err(|_| "工作区结果无法编码。".into())
}

impl Engine {
    async fn dispatch(&self, req: Request, app: AppHandle) -> Result<Value, SshError> {
        let s = &self.state;
        let f = &self.tunnels;
        let window = Webview(req.window);
        let args = &req.args;
        macro_rules! arg {
            ($key:literal) => {
                decode(args, $key)?
            };
        }
        let machine = || decode::<String>(args, "machineId");
        let session = || decode::<String>(args, "sessionId");
        let attachment = || -> Result<String, SshError> {
            let id: String = arg!("attachmentId");
            if id.is_empty() || id.len() > 128 || id.chars().any(char::is_control) {
                return Err("终端标识无效。".into());
            }
            Ok(format!("{}:{id}", window.label()))
        };
        match req.command.as_str() {
            "health" => value(json!({"version": env!("CARGO_PKG_VERSION"),"protocol":1})),
            "window_closed" => {
                s.terminal
                    .lock()
                    .unwrap()
                    .retain(|_, item| item.window != window.label());
                s.temporary_terminal
                    .lock()
                    .unwrap()
                    .retain(|_, item| item.window != window.label());
                self.watch.close_window(window.label());
                value(())
            }
            "machine_store_load" => value(machine_store_load(s)),
            "machine_store_save" => value(machine_store_save(s, arg!("profiles"))?),
            "machine_store_import" => {
                value(machine_store_import(s, arg!("profiles"), arg!("hostKeys"))?)
            }
            "session_removals" => value(session_removals(s)),
            "can_remember_credentials" => value(can_remember_credentials()),
            "local_machine" => value(local_machine(s).await?),
            "tailscale_status" => value(tailscale::tailscale_status().await),
            "ssh_config_aliases" => value(ssh_config_aliases().await),
            "connect" => value(
                connect(
                    app.clone(),
                    s,
                    f,
                    arg!("host"),
                    arg!("port"),
                    arg!("username"),
                    arg!("login"),
                    arg!("remember"),
                    arg!("trusted"),
                    arg!("proxyJump"),
                    arg!("gatewayId"),
                    arg!("interactive"),
                    app.channel(),
                )
                .await?,
            ),
            "verify_ssh_host" => value(
                verify_ssh_host(
                    s,
                    arg!("host"),
                    arg!("port"),
                    arg!("username"),
                    arg!("trusted"),
                    arg!("proxyJump"),
                    arg!("gatewayId"),
                )
                .await?,
            ),
            "probe_machine" => value(probe_machine(arg!("host"), arg!("port")).await),
            "probe_gateway_machine" => value(
                machine_groups::probe_gateway_machine(
                    s,
                    arg!("host"),
                    arg!("port"),
                    arg!("gatewayId"),
                )
                .await?,
            ),
            "forget_credential" => {
                value(forget_credential(app, arg!("host"), arg!("port"), arg!("username")).await?)
            }
            "answer_ssh_challenge" => value(answer_ssh_challenge(s, arg!("id"), arg!("answers"))?),
            "install_missing_agents" => {
                value(install_missing_agents(s, machine()?, arg!("agent")).await?)
            }
            "machine_status" => value(machine_status(s, machine()?).await?),
            "machine_agent_usage" => value(
                machine_agent_usage(
                    s,
                    machine()?,
                    arg!("refreshClaude"),
                    arg!("quotaAgents"),
                    arg!("quotaOnly"),
                )
                .await?,
            ),
            "list_sessions" => value(list_sessions(s, machine()?).await?),
            "local_session_history" => {
                value(local_session_history(arg!("agent"), arg!("cursor")).await?)
            }
            "resume_local_session" => {
                value(resume_local_session(s, arg!("agent"), arg!("historyId"), arg!("cwd")).await?)
            }
            "resume_exited_session" => {
                value(resume_exited_session(s, machine()?, session()?, arg!("saved")).await?)
            }
            "create_session" => value(
                create_session(s, machine()?, arg!("agent"), arg!("cwd"), arg!("tied")).await?,
            ),
            "end_session" => {
                let id = session()?;
                let target = machine()?;
                end_session(app, s, target.clone(), id.clone()).await?;
                if target == LOCAL_MACHINE {
                    self.overleaf.revoke(&id);
                }
                value(())
            }
            "rotation_context" => rotation_context(s, machine()?, session()?).await,
            "archive_workspace" => {
                archive_workspace(s, machine()?, arg!("operation"), arg!("payload")).await
            }
            "git_tools" => git_tools(s, machine()?, arg!("operation"), arg!("payload")).await,
            "tied_exchange" => {
                tied_exchange(
                    s,
                    machine()?,
                    arg!("group"),
                    arg!("operation"),
                    arg!("payload"),
                )
                .await
            }
            "tied_room_wake" => {
                value(tied_room::tied_room_wake(s, machine()?, session()?, arg!("text")).await?)
            }
            "codex_session_models" => value(codex_session_models(s, machine()?, session()?).await?),
            "apply_agent_setting" => {
                value(apply_agent_setting(s, attachment()?, arg!("selection")).await?)
            }
            "session_terminal_state" => value(
                s.machine(&machine()?)?
                    .session_terminal_state(&session()?)
                    .await?,
            ),
            "attach" => value(
                attach(
                    Webview(window.0.clone()),
                    s,
                    machine()?,
                    session()?,
                    attachment()?,
                    arg!("cols"),
                    arg!("rows"),
                    arg!("readOnly"),
                    arg!("slot"),
                    app.channel(),
                )
                .await?,
            ),
            "open_temporary_terminal" => value(
                open_temporary_terminal(
                    Webview(window.0.clone()),
                    s,
                    machine()?,
                    attachment()?,
                    arg!("cols"),
                    arg!("rows"),
                    arg!("agent"),
                    arg!("cwd"),
                    app.channel(),
                )
                .await?,
            ),
            "set_terminal_parked" => value(set_terminal_parked(
                Webview(window.0.clone()),
                s,
                arg!("slot"),
                attachment()?,
                machine()?,
                session()?,
                arg!("parked"),
            )),
            "detach" => value(detach(s, attachment()?)),
            "terminal_input" => value(terminal_input(s, attachment()?, arg!("data"))?),
            "terminal_resize" | "mirror_resize" => {
                // Only the host may mirror a writer's size to a read-only PTY.
                // A viewer's own resize cannot change any user's terminal.
                if s.terminal
                    .lock()
                    .unwrap()
                    .get(&attachment()?)
                    .is_some_and(|a| a.read_only)
                    != (req.command == "mirror_resize")
                {
                    return value(());
                }
                value(terminal_resize(
                    s,
                    attachment()?,
                    arg!("cols"),
                    arg!("rows"),
                )?)
            }
            "terminal_stage_tied" => value(
                terminal_stage_tied(
                    Webview(window.0.clone()),
                    s,
                    attachment()?,
                    session()?,
                    arg!("text"),
                )
                .await?,
            ),
            "terminal_auto_tied" => {
                value(terminal_auto_tied(s, machine()?, session()?, arg!("text")).await?)
            }
            "terminal_scroll_history" => {
                value(terminal_scroll_history(s, attachment()?, arg!("lines")).await?)
            }
            "remote_directory" => {
                value(remote_directory(s, machine()?, arg!("path"), arg!("root"), arg!("cursor")).await?)
            }
            "remote_browse_path" => value(
                remote_browse_path(s, machine()?, arg!("path"), arg!("base"), arg!("root")).await?,
            ),
            "remote_missing_paths" => {
                value(remote_missing_paths(s, machine()?, arg!("paths")).await?)
            }
            "remote_recent" => {
                value(remote_recent(s, machine()?, arg!("root"), arg!("since")).await?)
            }
            "remote_read_text" => {
                value(remote_read_text(s, machine()?, arg!("path"), arg!("root")).await?)
            }
            "remote_save_text" => value(
                remote_save_text(
                    s,
                    machine()?,
                    arg!("path"),
                    arg!("root"),
                    arg!("revision"),
                    arg!("text"),
                )
                .await?,
            ),
            "remote_file_change" => value(
                remote_files::change(
                    app,
                    &s.machine(&machine()?)?,
                    args["root"].as_str(),
                    arg!("change"),
                )
                .await?,
            ),
            "remote_preview" => value(
                STANDARD.encode(
                    remote_files::preview(
                        &s.machine(&machine()?)?,
                        &decode::<String>(args, "path")?,
                        args["root"].as_str(),
                    )
                    .await?,
                ),
            ),
            "room_artifact_preview" => {
                let request: RoomArtifact = arg!("request");
                value(STANDARD.encode(request.read(&s.machine(&request.machine_id)?).await?))
            }
            "download" => {
                let (m, path, root) = if args["request"].is_object() {
                    let request: RoomArtifact = arg!("request");
                    let target = s.machine(&request.machine_id)?;
                    let parent = request.verify(&target).await?;
                    (target, request.path, Some(parent))
                } else {
                    (s.machine(&machine()?)?, arg!("path"), arg!("root"))
                };
                let connection = m.sftp().await?;
                let mut remote =
                    remote_files::open_file(&connection.sftp, &path, root.as_deref()).await?;
                let mut file = tokio::fs::File::create_new(req.file.ok_or("缺少下载路径。")?)
                    .await
                    .map_err(|e| e.to_string())?;
                let size = tokio::io::copy(&mut remote, &mut file)
                    .await
                    .map_err(|e| e.to_string())?;
                file.flush().await.map_err(|e| e.to_string())?;
                value(size)
            }
            "upload" | "upload_session_file" => {
                let m = s.machine(&machine()?)?;
                let name: String = arg!("name");
                let (root, directory) = if args["sessionId"].is_string() {
                    (Some(m.session_directory(&session()?).await?), String::new())
                } else {
                    (arg!("root"), arg!("directory"))
                };
                if let Some(path) = req.file {
                    let file = tokio::fs::File::open(path)
                        .await
                        .map_err(|e| e.to_string())?;
                    value(
                        remote_files::upload_from(
                            &app,
                            &m,
                            root.as_deref(),
                            &directory,
                            &name,
                            file,
                        )
                        .await?,
                    )
                } else {
                    let data = args["data"]
                        .as_str()
                        .filter(|v| v.len() <= 32 * 1024 * 1024)
                        .ok_or("文件超过 24 MiB。")?;
                    let bytes = STANDARD.decode(data).map_err(|_| "文件无效。")?;
                    value(
                        remote_files::upload_bytes(
                            &app,
                            &m,
                            root.as_deref().ok_or("缺少会话。")?,
                            &name,
                            &bytes,
                        )
                        .await?,
                    )
                }
            }
            "start_port_forward" => value(
                forwarding::start_port_forward(
                    s,
                    f,
                    machine()?,
                    arg!("remotePort"),
                    arg!("localPort"),
                    arg!("name"),
                    arg!("remoteHost"),
                )
                .await?,
            ),
            "list_port_forwards" => value(forwarding::list_port_forwards(f, machine()?)),
            "rename_port_forward" => value(forwarding::rename_port_forward(
                f,
                arg!("id"),
                arg!("name"),
            )?),
            "retry_port_forward" => value(forwarding::retry_port_forward(s, f, arg!("id")).await?),
            "stop_port_forward" => value(forwarding::stop_port_forward(f, arg!("id")).await?),
            "overleaf_ui" => {
                let operation = arg!("operation");
                if matches!(operation, overleaf::Ui::Start { .. }) {
                    overleaf::listen(self.overleaf.clone());
                }
                Ok(overleaf::dispatch(
                    app,
                    window,
                    self.overleaf.clone(),
                    self.directory.join("overleaf-accounts.json"),
                    operation,
                )
                .await?)
            }
            "vh_account" => {
                let mut result = very_happy::account::vh_account(
                    app,
                    arg!("action"),
                    arg!("username"),
                    arg!("password"),
                    arg!("pairing"),
                    arg!("accessPass"),
                )
                .await?;
                if result["nativeSocket"] == true {
                    result["networkCookie"] = json!(very_happy::account::network_header()
                        .await
                        .and_then(|v| v.to_str().ok().map(str::to_owned)));
                }
                Ok(result)
            }
            "vh_bind" => value(very_happy::vh_bind(s, f, arg!("ids"), app.channel()).await?),
            "vh_output" => value(very_happy::vh_output(arg!("id"), arg!("data")).await?),
            "vh_reply" => value(very_happy::vh_reply(
                arg!("request"),
                arg!("value"),
                arg!("error"),
            )),
            "todos_action" => s.machine(&machine()?)?.todos_action(arg!("action")).await,
            "todos_read" => s.machine(&machine()?)?.read_todos().await,
            "todos_watch" => {
                let m = s.machine(&machine()?)?;
                todos::start_watch(
                    &self.watch,
                    window.label(),
                    arg!("id"),
                    app.channel(),
                    move |send| async move { m.watch_todos(send).await },
                );
                value(())
            }
            "todos_unwatch" => value(self.watch.stop(window.label(), Some(arg!("id")))),
            "todos_models" => value(todos_model::todos_models().await),
            "todos_associate" => value(
                todos_model::todos_associate(
                    &self.monitor,
                    arg!("provider"),
                    arg!("targets"),
                    arg!("actions"),
                )
                .await?,
            ),
            "overview_brief" => value(
                overview_brief::overview_brief(
                    &self.brief,
                    arg!("provider"),
                    arg!("projects"),
                    arg!("english"),
                )
                .await?,
            ),
            "experiments_action" => {
                experiments::experiments_action(s, machine()?, arg!("action"), arg!("payload"))
                    .await
            }
            "autopilot_check" => Ok(autopilot::execute(
                &decode::<String>(args, "source")?,
                arg!("context"),
                Duration::from_secs(15),
            )
            .await?),
            _ => Err("此版本的工作区不支持该操作。".into()),
        }
    }
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let arg = std::env::args_os()
        .nth(1)
        .ok_or("Expected workspace directory")?;
    if arg == "--identity" {
        let key = rcgen::generate_simple_self_signed(vec!["happiest.workspace".to_owned()])
            .map_err(|e| e.to_string())?;
        println!(
            "{}",
            json!({"cert": STANDARD.encode(key.cert.der()), "key": STANDARD.encode(key.signing_key.serialize_der())})
        );
        return Ok(());
    }
    let dir = PathBuf::from(arg);
    let engine = Arc::new(Engine {
        directory: dir.clone(),
        ..Engine::default()
    });
    engine
        .state
        .removals
        .load(&dir)
        .map_err(|e| e.to_string())?;
    *engine.state.machine_store.lock().unwrap() =
        machine_store::MachineStore::load(dir.join("machines.json"))
            .map_err(|e| format!("{e:?}"))?;
    engine
        .tunnels
        .load(dir.join("port-forwards.json"))
        .map_err(|e| format!("{e:?}"))?;
    let (output, mut receive) = mpsc::channel::<Value>(512);
    let pending: Pending = Default::default();
    tokio::spawn(async move {
        let mut stdout = tokio::io::stdout();
        while let Some(frame) = receive.recv().await {
            let mut line = frame.to_string().into_bytes();
            line.push(b'\n');
            if stdout.write_all(&line).await.is_err() || stdout.flush().await.is_err() {
                break;
            }
        }
    });
    let mut lines = tokio::io::BufReader::new(tokio::io::stdin()).lines();
    while let Some(line) = lines.next_line().await.map_err(|e| e.to_string())? {
        let raw: Value = serde_json::from_str(&line).map_err(|_| "Invalid supervisor frame")?;
        if let Some(answer) = raw["answer"].as_str().and_then(|s| Uuid::parse_str(s).ok()) {
            if let Some(reply) = pending.lock().unwrap().remove(&answer) {
                let _ = reply.send(match raw["error"].as_str() {
                    Some(message) => Err(message.to_owned()),
                    None => Ok(raw["value"].clone()),
                });
            }
            continue;
        }
        let req: Request = serde_json::from_value(raw).map_err(|_| "Invalid supervisor request")?;
        let id = req.id;
        let engine = engine.clone();
        let app = AppHandle {
            id,
            output: output.clone(),
            pending: pending.clone(),
        };
        let send = output.clone();
        tokio::spawn(async move {
            let response = match engine.dispatch(req, app).await {
                Ok(result) => json!({"id":id,"value":result}),
                Err(error) => json!({"id":id,"error":error}),
            };
            let _ = send.send(response).await;
        });
    }
    Ok(())
}

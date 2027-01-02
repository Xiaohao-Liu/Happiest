mod agent;
mod deletions;
mod feedback;
mod live;
mod online;
#[cfg(not(happiest_server))]
pub(crate) mod pdf_export;
mod review;
mod snapshot;
mod uploads;

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
#[cfg(not(happiest_server))]
use tauri::{AppHandle, Manager, Webview};
#[cfg(happiest_server)]
use crate::{AppHandle, Webview};

use self::online::{Account, Secret, Web};
pub use review::Decision;
type Result<T> = std::result::Result<T, String>;
const MAX_FILE: usize = 2 * 1024 * 1024;
const MAX_PREVIEW: usize = 20 * 1024 * 1024;

#[derive(Serialize)]
struct FileEntry {
    path: String,
    text: bool,
    directory: bool,
    blob: String,
    #[serde(skip)]
    incomplete: bool,
}

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 80
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

fn valid_path(value: &str) -> Result<()> {
    if value.len() > 512
        || value.contains('\\')
        || value.chars().any(char::is_control)
        || value.split('/').any(|part| {
            part.is_empty()
                || matches!(part, "." | "..")
                || part.eq_ignore_ascii_case(".git")
                || part.len() > 255
        })
    {
        return Err("Choose a regular path inside the Overleaf project.".into());
    }
    Ok(())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Binding {
    grant_id: uuid::Uuid,
    account: String,
    project: String,
    name: String,
    writable: bool,
    live: bool,
    url: String,
}

#[derive(Clone)]
struct Grant {
    feedback: Arc<Mutex<feedback::Inbox>>,
    binding: Binding,
    project: Arc<Project>,
    open: Arc<AtomicBool>,
    pane: i32,
}

impl Grant {
    fn check(&self) -> Result<()> {
        if self.open.load(Ordering::Acquire) {
            Ok(())
        } else {
            Err("This session no longer has Overleaf access.".into())
        }
    }
}

struct Project {
    reviews: tokio::sync::Mutex<review::Store>,
    realtime: tokio::sync::Mutex<Realtime>,
    snapshot: tokio::sync::Mutex<Option<snapshot::Snapshot>>,
    web: Web,
    user: String,
    id: String,
    compile: tokio::sync::Mutex<CompileState>,
    cancel: tokio::sync::watch::Sender<u64>,
}

#[derive(Default)]
struct Realtime {
    socket: Option<live::Live>,
    failed_at: Option<std::time::Instant>,
}

#[derive(Default)]
struct CompileState {
    version: Option<String>,
    attempted: Option<String>,
    finished: Option<std::time::Instant>,
    pdf: Option<String>,
    pdf_revision: Option<String>,
    sync: Option<online::SyncBuild>,
    error: Option<String>,
    log: String,
}
impl CompileState {
    fn response(&self, head: &str, known: Option<&str>) -> Value {
        let version = self.version.as_deref();
        let send_pdf = self.pdf_revision.as_deref() != known;
        json!({ "version":version, "sourceVersion":head, "pdfRevision":self.pdf_revision,
            "stale":version != Some(head) || self.error.is_some(), "error":self.error,
            "log": self.log, "pdf": if send_pdf { self.pdf.as_deref() } else { None } })
    }
}

impl Project {
    async fn realtime(&self) -> Result<live::Live> {
        let mut realtime = self.realtime.lock().await;
        if let Some(socket) = realtime.socket.as_ref().filter(|socket| !socket.closed()) {
            return Ok(socket.clone());
        }
        if realtime
            .failed_at
            .is_some_and(|last| last.elapsed() < Duration::from_secs(4))
        {
            return Err("The Overleaf realtime connection is reconnecting.".into());
        }
        match live::Live::connect(&self.web, &self.id, &self.user).await {
            Ok(socket) => {
                realtime.failed_at = None;
                realtime.socket = Some(socket.clone());
                Ok(socket)
            }
            Err(error) => {
                realtime.failed_at = Some(std::time::Instant::now());
                Err(error)
            }
        }
    }

    async fn with_snapshot<T>(
        &self,
        force: bool,
        grant: &Grant,
        work: impl FnOnce(&mut snapshot::Snapshot) -> Result<T>,
    ) -> Result<T> {
        let mut snapshot = self.snapshot.lock().await;
        grant.check()?;
        if force || !snapshot.as_ref().is_some_and(snapshot::Snapshot::fresh) {
            let bytes = self.web.download_source(&self.id).await?;
            let parsed = tokio::task::spawn_blocking(move || snapshot::Snapshot::parse(bytes))
                .await
                .map_err(|_| "Overleaf source download was interrupted.")??;
            grant.check()?;
            *snapshot = Some(parsed);
        }
        work(snapshot.as_mut().ok_or("Overleaf source is unavailable.")?)
    }

    async fn version(&self, grant: &Grant, force: bool) -> Result<String> {
        self.with_snapshot(force, grant, |snapshot| Ok(snapshot.version.clone()))
            .await
    }

    async fn compile(
        self: &Arc<Self>,
        grant: &Grant,
        run: bool,
        known: Option<String>,
    ) -> Result<Value> {
        let mut result = self.compile.lock().await;
        let head = self.version(grant, run).await?;
        if run
            && !(result.attempted.as_deref() == Some(head.as_str())
                && result
                    .finished
                    .is_some_and(|time| time.elapsed() < Duration::from_secs(3)))
        {
            let mut cancel = self.cancel.subscribe();
            let compiled = tokio::select! {
                compiled = self.web.compile(&self.id, &self.user) => compiled,
                _ = cancel.changed() => return Err("Compilation request cancelled. The previous PDF was kept.".into()),
            };
            grant.check()?;
            let after = self.version(grant, true).await?;
            result.finished = Some(std::time::Instant::now());
            result.attempted = Some(head.clone());
            match compiled {
                Ok(output) if head == after => {
                    result.log = output.log;
                    result.error = output.error.or_else(|| {
                        output
                            .pdf
                            .is_none()
                            .then(|| "Overleaf compilation failed.".into())
                    });
                    if let Some(pdf) = output.pdf {
                        result.pdf = Some(STANDARD.encode(pdf));
                        result.sync = output.sync;
                        result.pdf_revision = Some(uuid::Uuid::new_v4().to_string());
                        result.version = Some(head);
                    }
                }
                Ok(_) => {
                    result.error = Some(
                        "Source changed during compilation. Compile the latest version again."
                            .into(),
                    );
                }
                Err(error) => {
                    result.error = Some(error);
                }
            }
            return Ok(result.response(&after, known.as_deref()));
        }
        Ok(result.response(&head, known.as_deref()))
    }
    async fn sync_pdf(
        &self,
        grant: &Grant,
        revision: &str,
        page: usize,
        h: f64,
        v: f64,
    ) -> Result<Value> {
        if !(1..=100_000).contains(&page)
            || !h.is_finite()
            || !v.is_finite()
            || h.abs() > 100_000.0
            || v.abs() > 100_000.0
        {
            return Err("Choose a valid position inside the PDF.".into());
        }
        let (build, source) = {
            let compiled = self.compile.lock().await;
            if compiled.pdf_revision.as_deref() != Some(revision) {
                return Err("The PDF changed. Double-click the latest preview again.".into());
            }
            (
                compiled
                    .sync
                    .clone()
                    .ok_or("This PDF has no SyncTeX build. Compile the project again.")?,
                compiled.version.clone(),
            )
        };
        if Some(self.version(grant, false).await?) != source {
            return Err("The source changed. Recompile the PDF before jumping to source.".into());
        }
        grant.check()?;
        let locations = self.web.sync_pdf(&self.id, &build, page, h, v).await?;
        grant.check()?;
        if self.compile.lock().await.pdf_revision.as_deref() != Some(revision) {
            return Err("The PDF changed. Double-click the latest preview again.".into());
        }
        Ok(json!(locations))
    }
}

#[derive(Default)]
struct State {
    grants: HashMap<String, Grant>,
    projects: HashMap<(String, String), Arc<Project>>,
}

#[derive(Default, Clone)]
pub struct Overleaf(Arc<Mutex<State>>, Arc<tokio::sync::Mutex<()>>);

impl Overleaf {
    fn bindings(&self, session: Option<&str>) -> Value {
        let grants = self.0.lock().unwrap();
        json!(grants
            .grants
            .iter()
            .map(|(key, grant)| {
                // Approval metadata is local. Don't wait for a live file-tree
                // request or a concurrent write to display the review queue.
                let mut status = json!({"binding":grant.binding});
                if session == Some(key.as_str()) {
                    let replies = grant.feedback.lock().unwrap().answered();
                    if !replies.is_empty() {
                        status["pdfReplies"] = json!(replies);
                    }
                }
                if let Ok(store) = grant.project.reviews.try_lock() {
                    if session == Some(key.as_str()) {
                        let suggestions = store.list(key);
                        status["pending"] = json!(suggestions.len());
                        status["suggestions"] = Value::Array(suggestions);
                    } else {
                        status["pending"] = json!(store.pending(key));
                    }
                }
                (key, status)
            })
            .collect::<HashMap<_, _>>())
    }

    fn grant(&self, session: &str) -> Result<Grant> {
        let state = self.0.lock().unwrap();
        let grant = state
            .grants
            .get(session)
            .ok_or("Manually open Overleaf mode in this session first.")?;
        grant.check()?;
        Ok(grant.clone())
    }

    #[cfg(not(happiest_server))]
    pub(crate) fn close_workspace(&self) {
        let sessions: Vec<_> = self.0.lock().unwrap().grants.keys().cloned().collect();
        for session in sessions { self.revoke(&session); }
    }

    pub fn revoke(&self, session: &str) {
        let mut state = self.0.lock().unwrap();
        if let Some(grant) = state.grants.remove(session) {
            grant.open.store(false, Ordering::Release);
            if !state
                .grants
                .values()
                .any(|other| Arc::ptr_eq(&other.project, &grant.project))
            {
                if let Ok(mut realtime) = grant.project.realtime.try_lock() {
                    realtime.socket = None;
                }
            }
        }
    }

    fn insert(&self, session: String, grant: Grant) {
        let mut state = self.0.lock().unwrap();
        if let Some(previous) = state.grants.insert(session, grant) {
            previous.open.store(false, Ordering::Release);
        }
    }

    fn remove_account(&self, account: &str) {
        let mut state = self.0.lock().unwrap();
        state.grants.retain(|_, grant| {
            let keep = grant.binding.account != account;
            if !keep {
                grant.open.store(false, Ordering::Release);
            }
            keep
        });
        state.projects.retain(|(key, _), _| key != account);
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Ui {
    Accounts,
    Connect {
        server: String,
        label: String,
        cookie: String,
    },
    Disconnect {
        account: String,
    },
    Projects {
        account: String,
    },
    Start {
        session: String,
        account: String,
        project: String,
    },
    Exit {
        session: String,
    },
    Bindings {
        session: Option<String>,
    },
    PreparePdfNotes {
        session: String,
        #[serde(rename = "grantId")]
        grant_id: uuid::Uuid,
        questions: Vec<uuid::Uuid>,
        fill: bool,
    },
    PdfReply {
        session: String,
        #[serde(rename = "grantId")]
        grant_id: uuid::Uuid,
        id: uuid::Uuid,
        #[serde(default)]
        structured: bool,
    },
    Tree {
        session: String,
    },
    Read {
        session: String,
        path: String,
    },
    PreviewFile {
        session: String,
        path: String,
    },
    LiveRead {
        session: String,
        path: String,
        known: Option<String>,
    },
    LiveEdit {
        session: String,
        path: String,
        base: String,
        text: String,
    },
    LiveCursor {
        session: String,
        path: String,
        row: usize,
        column: usize,
    },
    Compile {
        session: String,
        run: bool,
        known: Option<String>,
    },
    ExportPdf {
        session: String,
        revision: String,
    },
    SyncPdf {
        session: String,
        revision: String,
        page: usize,
        h: f64,
        v: f64,
    },
    CancelCompile {
        session: String,
    },
    Inspect {
        session: String,
        id: String,
    },
    QueueDelete {
        session: String,
        id: String,
        path: String,
        description: String,
    },
    QueueUpload {
        session: String,
        id: String,
        folder: String,
        description: String,
        files: Option<Vec<uploads::Input>>,
        #[serde(rename = "dropId")]
        drop_id: Option<String>,
    },
    Decide {
        session: String,
        id: String,
        revision: String,
        decision: Decision,
    },
}

#[cfg(not(happiest_server))]
fn accounts_path(app: &AppHandle) -> Result<PathBuf> {
    app.path()
        .app_data_dir()
        .map(|path| path.join("overleaf-accounts.json"))
        .map_err(|_| "App storage is unavailable.".into())
}
fn accounts(path: &Path) -> Result<Vec<Account>> {
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| "Overleaf accounts could not be read.".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(_) => Err("Overleaf accounts could not be read.".into()),
    }
}
/// Called only after the native "copy saved sign-ins" confirmation.
#[cfg(not(happiest_server))]
pub(crate) fn migration_accounts(directory: &Path) -> Result<Value> {
    let mut copy = json!({});
    for account in accounts(&directory.join("overleaf-accounts.json"))? {
        let server = online::server_url(&account.server)?.to_string();
        if !account.id.starts_with(&format!("{server}#")) {
            return Err("Check the saved Overleaf server before copying.".into());
        }
        let login = online::credentials(&account.id)?;
        copy[format!("overleaf:{}", account.id)] = json!({"account": account, "login": login});
    }
    Ok(copy)
}

fn save_accounts(path: &Path, accounts: &[Account]) -> Result<()> {
    if let Some(directory) = path.parent() {
        std::fs::create_dir_all(directory)
            .map_err(|_| "Could not open Overleaf account storage.")?;
    }
    let temporary = path.with_extension("tmp");
    std::fs::write(
        &temporary,
        serde_json::to_vec(accounts).map_err(|_| "Invalid accounts")?,
    )
    .and_then(|_| std::fs::rename(temporary, path))
    .map_err(|_| "Could not save Overleaf accounts.".into())
}
fn find_account(path: &Path, key: &str) -> Result<Account> {
    accounts(path)?
        .into_iter()
        .find(|account| account.id == key)
        .ok_or_else(|| "Connect an Overleaf account first.".into())
}

#[cfg(not(happiest_server))]
pub(crate) async fn upload_inputs(paths: Vec<PathBuf>) -> Result<Value> {
    Ok(json!(uploads::local_inputs(paths).await?))
}
async fn credential(app: &AppHandle, account: &str) -> Result<Secret> {
    #[cfg(not(happiest_server))]
    { let _ = app; online::credentials(account) }
    #[cfg(happiest_server)]
    {
        let data = app.ask("load", json!({"account":format!("overleaf:{account}")})).await?;
        serde_json::from_value(data).map_err(|_| "Reconnect the Overleaf account on the host.".into())
    }
}

#[cfg(not(happiest_server))]
#[tauri::command]
pub async fn overleaf_ui(app: AppHandle, webview: Webview, operation: Ui) -> Result<Value> {
    if !crate::windows::is_workbench_window(webview.label()) {
        return Err("Open Overleaf from a Happiest workbench.".into());
    }
    let service = app.state::<Overleaf>().inner().clone();
    let path = accounts_path(&app)?;
    dispatch(app, webview, service, path, operation).await
}

pub(crate) async fn dispatch(app: AppHandle, webview: Webview, service: Overleaf, path: PathBuf, operation: Ui) -> Result<Value> {
    #[cfg(happiest_server)]
    let _ = webview;
    match operation {
        Ui::Accounts => Ok(json!(accounts(&path)?)),
        Ui::Connect {
            server,
            label,
            cookie,
        } => {
            let _serial = service.1.lock().await;
            let secret = Secret { cookie };
            let server = online::server_url(&server)?.to_string();
            if secret.cookie.trim().is_empty()
                || secret.cookie.len() > 8192
                || label.trim().is_empty()
                || label.len() > 120
            {
                return Err("Enter a label and a signed-in Overleaf session cookie.".into());
            }
            let web = Web::new(&server, &secret.cookie)?;
            let (user, _) = web.identity().await?;
            let id = format!("{server}#{user}");
            let mut accounts = accounts(&path)?;
            #[cfg(not(happiest_server))]
            online::save(&id, &secret)?;
            #[cfg(happiest_server)]
            app.ask("save", json!({"account":format!("overleaf:{id}"),"login":secret})).await?;
            service.remove_account(&id);
            accounts.retain(|account| account.id != id);
            accounts.push(Account {
                id,
                server,
                label: label.trim().into(),
            });
            save_accounts(&path, &accounts)?;
            Ok(json!(accounts))
        }
        Ui::Disconnect { account } => {
            let _serial = service.1.lock().await;
            find_account(&path, &account)?;
            service.remove_account(&account);
            #[cfg(not(happiest_server))]
            online::forget(&account)?;
            #[cfg(happiest_server)]
            app.ask("forget", json!({"account":format!("overleaf:{account}")})).await?;
            let mut accounts = accounts(&path)?;
            accounts.retain(|item| item.id != account);
            save_accounts(&path, &accounts)?;
            Ok(json!(accounts))
        }
        Ui::Projects { account } => {
            let _serial = service.1.lock().await;
            let account = find_account(&path, &account)?;
            let secret = credential(&app, &account.id).await?;
            let web = Web::new(&account.server, &secret.cookie)?;
            if account.id != format!("{}#{}", account.server, web.identity().await?.0) {
                return Err("The connected Overleaf account changed.".into());
            }
            Ok(json!(web.projects().await?))
        }
        Ui::Start {
            session,
            account,
            project,
        } => {
            let _serial = service.1.lock().await;
            if !valid_id(&project)
                || !session.starts_with("codex-")
                    && !session.starts_with("claude-")
                    && !session.starts_with("agy-")
            {
                return Err("Select a local Agent session and Overleaf project.".into());
            }
            let pane = agent::pane_pid(&session).await?;
            let account = find_account(&path, &account)?;
            let secret = credential(&app, &account.id).await?;
            let web = Web::new(&account.server, &secret.cookie)?;
            let (user, _) = web.identity().await?;
            if account.id != format!("{}#{user}", account.server) {
                return Err("The connected Overleaf account changed.".into());
            }
            let name = web
                .projects()
                .await?
                .into_iter()
                .find(|item| item.id == project)
                .ok_or("This account cannot access the selected project.")?
                .name;
            let key = (account.id.clone(), project.clone());
            let existing = service.0.lock().unwrap().projects.get(&key).cloned();
            let project_state = if let Some(project) = existing {
                project
            } else {
                let realtime = live::Live::connect(&web, &project, &user).await.ok();
                let snapshot = if realtime.is_none() {
                    let bytes = web.download_source(&project).await?;
                    Some(
                        tokio::task::spawn_blocking(move || snapshot::Snapshot::parse(bytes))
                            .await
                            .map_err(|_| "Overleaf project initialization was interrupted")??,
                    )
                } else {
                    None
                };
                let state = Arc::new(Project {
                    reviews: Default::default(),
                    realtime: tokio::sync::Mutex::new(Realtime {
                        failed_at: realtime.is_none().then(std::time::Instant::now),
                        socket: realtime,
                    }),
                    snapshot: tokio::sync::Mutex::new(snapshot),
                    web,
                    user,
                    id: project.clone(),
                    compile: tokio::sync::Mutex::new(CompileState::default()),
                    cancel: tokio::sync::watch::channel(0).0,
                });
                service
                    .0
                    .lock()
                    .unwrap()
                    .projects
                    .insert(key, state.clone());
                state
            };
            if agent::pane_pid(&session).await? != pane {
                return Err("The Agent restarted. Open Overleaf mode again.".into());
            }
            let live = project_state.realtime().await.ok();
            let binding = Binding {
                grant_id: uuid::Uuid::new_v4(),
                account: account.id,
                url: format!("{}project/{project}", account.server),
                project,
                name,
                writable: live.as_ref().is_some_and(|live| live.writable),
                live: live.is_some(),
            };
            service.insert(
                session,
                Grant {
                    feedback: Default::default(),
                    binding: binding.clone(),
                    project: project_state,
                    open: Arc::new(AtomicBool::new(true)),
                    pane,
                },
            );
            Ok(json!(binding))
        }
        Ui::Exit { session } => {
            service.revoke(&session);
            Ok(Value::Null)
        }
        Ui::Bindings { session } => Ok(service.bindings(session.as_deref())),
        Ui::PreparePdfNotes {
            session,
            grant_id,
            questions,
            fill,
        } => feedback::prepare(&service, &session, grant_id, &questions, fill).await,
        Ui::PdfReply {
            session,
            grant_id,
            id,
            structured,
        } => feedback::read(&service.grant(&session)?, grant_id, id, structured),
        Ui::Tree { session } => {
            let grant = service.grant(&session)?;
            let mut result = tree(&grant).await?;
            let reviews = grant.project.reviews.lock().await;
            result["lastApproval"] = json!(reviews.last_approval(&session));
            drop(reviews);
            grant.check()?;
            Ok(result)
        }
        Ui::Read { session, path } => read(&service.grant(&session)?, path).await,
        Ui::PreviewFile { session, path } => preview_file(&service.grant(&session)?, &path).await,
        Ui::LiveRead {
            session,
            path,
            known,
        } => {
            let grant = service.grant(&session)?;
            grant
                .project
                .realtime()
                .await?
                .request(&grant, live::Operation::Read { path, known })
                .await
        }
        Ui::LiveEdit {
            session,
            path,
            base,
            text,
        } => {
            let grant = service.grant(&session)?;
            grant
                .project
                .realtime()
                .await?
                .request(&grant, live::Operation::Write { path, base, text })
                .await
        }
        Ui::LiveCursor {
            session,
            path,
            row,
            column,
        } => {
            let grant = service.grant(&session)?;
            grant
                .project
                .realtime()
                .await?
                .request(&grant, live::Operation::Cursor { path, row, column })
                .await
        }
        Ui::Compile {
            session,
            run,
            known,
        } => {
            let grant = service.grant(&session)?;
            grant.project.compile(&grant, run, known).await
        }
        #[cfg(happiest_server)]
        Ui::ExportPdf { session, revision } => {
            let grant = service.grant(&session)?;
            let build = grant.project.compile.lock().await;
            grant.check()?;
            if build.pdf_revision.as_deref() != Some(&revision) {
                return Err("The preview changed. Download the displayed PDF again.".into());
            }
            Ok(json!({"name":grant.binding.name,"pdf":build.pdf.as_deref().ok_or("No PDF is available.")?}))
        }
        #[cfg(not(happiest_server))]
        Ui::ExportPdf { session, revision } => Ok(json!(
            pdf_export::save(&app, &webview, &service.grant(&session)?, &session, &revision).await?
        )),
        Ui::SyncPdf {
            session,
            revision,
            page,
            h,
            v,
        } => {
            let grant = service.grant(&session)?;
            grant.project.sync_pdf(&grant, &revision, page, h, v).await
        }
        Ui::CancelCompile { session } => {
            service
                .grant(&session)?
                .project
                .cancel
                .send_modify(|version| *version = version.wrapping_add(1));
            Ok(Value::Null)
        }
        Ui::Inspect { session, id } => {
            let grant = service.grant(&session)?;
            let store = grant.project.reviews.lock().await;
            grant.check()?;
            store.inspect(&session, &id, true)
        }
        Ui::QueueDelete {
            session,
            id,
            path,
            description,
        } => {
            review::propose_delete(
                &service.grant(&session)?,
                &session,
                id,
                path,
                description,
                true,
            )
            .await
        }
        Ui::QueueUpload {
            session,
            id,
            folder,
            description,
            files,
            drop_id,
        } => {
            let grant = service.grant(&session)?;
            if !grant.binding.live || !grant.binding.writable {
                return Err("This Overleaf project is read-only.".into());
            }
            let files = match (files, drop_id) {
                (Some(files), None) => files,
                #[cfg(not(happiest_server))]
                (None, Some(id)) => {
                    let paths = app
                        .state::<crate::AppState>()
                        .file_drop
                        .lock()
                        .unwrap()
                        .take(&id, std::time::Instant::now())
                        .ok_or("Drop the local files again.")?;
                    uploads::local_inputs(paths).await?
                }
                _ => return Err("Choose local files or drop them into the file manager.".into()),
            };
            review::propose_upload(&grant, &session, id, folder, description, files).await
        }
        Ui::Decide {
            session,
            id,
            revision,
            decision,
        } => {
            let grant = service.grant(&session)?;
            review::decide(&grant, &session, &id, &revision, decision).await
        }
    }
}

async fn tree(grant: &Grant) -> Result<Value> {
    if grant.binding.live {
        let socket = grant.project.realtime().await?;
        grant.check()?;
        return Ok(json!({ "version": &grant.binding.project, "files": &*socket.files }));
    }
    grant
        .project
        .with_snapshot(false, grant, |snapshot| {
            Ok(json!({
                "version": snapshot.version, "files": snapshot.files()
            }))
        })
        .await
}

async fn read(grant: &Grant, path: String) -> Result<Value> {
    valid_path(&path)?;
    if grant.binding.live {
        return grant
            .project
            .realtime()
            .await?
            .request(grant, live::Operation::Read { path, known: None })
            .await;
    }
    grant
        .project
        .with_snapshot(false, grant, |snapshot| {
            Ok(json!({"version":snapshot.version, "text":snapshot.read(&path)?}))
        })
        .await
}

async fn preview_file(grant: &Grant, path: &str) -> Result<Value> {
    grant.check()?;
    valid_path(path)?;
    let matches_format = match Path::new(path).extension().and_then(|ext| ext.to_str()) {
        Some(ext) if ext.eq_ignore_ascii_case("pdf") => &b"%PDF-"[..],
        Some(ext) if ext.eq_ignore_ascii_case("png") => &b"\x89PNG\r\n\x1a\n"[..],
        _ => return Err("Only PDF and PNG files can be previewed.".into()),
    };
    let bytes = if grant.binding.live {
        let live = grant.project.realtime().await?;
        let file = live
            .files
            .iter()
            .find(|entry| entry.path == path && !entry.text && !entry.directory)
            .ok_or("This file is unavailable in the Overleaf project.")?;
        grant.check()?;
        grant
            .project
            .web
            .download_file(&grant.project.id, &file.blob)
            .await?
    } else {
        grant
            .project
            .with_snapshot(false, grant, |snapshot| snapshot.preview(path))
            .await?
    };
    grant.check()?;
    if !bytes.starts_with(matches_format) {
        return Err("Overleaf returned an invalid preview file.".into());
    }
    Ok(json!(STANDARD.encode(bytes)))
}

#[cfg(happiest_server)]
pub fn listen(service: Overleaf) {
    static START: std::sync::Once = std::sync::Once::new();
    START.call_once(|| { tokio::spawn(agent::serve(service)); });
}

#[cfg(not(happiest_server))]
pub fn install(app: &AppHandle) -> tauri::async_runtime::JoinHandle<()> {
    let service = app.state::<Overleaf>().inner().clone();
    tauri::async_runtime::spawn(agent::serve(service))
}

#[cfg(test)]
mod tests;

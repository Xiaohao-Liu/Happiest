import { Folder, Leaf, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDelayedFeedback } from "./async-feedback";
import { SelectField } from "./select-field";
import { PluginDetail, PluginEntry } from "./plugin-settings";
import { overleaf, type OverleafAccount, type OverleafChoice, type OverleafController } from "./overleaf-controller";
import { OverleafAgentBriefButton } from "./overleaf-agent-brief";
import { uiText as t } from "./ui-language";

export { Leaf as OverleafIcon };

export function OverleafEntry({ open }: { open: () => void }) {
  return <PluginEntry icon={Leaf} name="Overleaf" status={t("在线 LaTeX 项目", "Online LaTeX projects")} open={open} />;
}

function useAccounts(enabled = true) {
  const [accounts, setAccounts] = useState<OverleafAccount[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [failure, setFailure] = useState("");
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true);
    setFailure("");
    void overleaf<OverleafAccount[]>({ kind: "accounts" }).then(items => {
      if (active) setAccounts(items);
    }).catch(reason => {
      if (active) setFailure(String(reason));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [generation, enabled]);
  const reload = () => setGeneration(previous => previous + 1);
  const showLoading = useDelayedFeedback(loading);
  const status = loading ? showLoading && <p role="status" className="settings-note">{accounts.length
    ? t("正在刷新账号…", "Refreshing accounts…") : t("正在读取账号…", "Loading accounts…")}</p>
    : failure ? <div role="alert" className="detail-inline-error overleaf-error">
      <div>{accounts.length ? t("无法刷新 Overleaf 账号，仍显示上次读取的列表。", "Could not refresh Overleaf accounts. Showing the previous list.")
        : t("无法读取 Overleaf 账号。请重试。", "Could not load Overleaf accounts. Try again.")}
        <details><summary>{t("错误详情", "Error details")}</summary>{failure}</details>
      </div>
      <button type="button" className="compact" onClick={reload}>{t("重试", "Retry")}</button>
    </div>
    : !accounts.length && <p className="settings-note">{t("还没有连接的账号。", "No accounts connected.")}</p>;
  return { accounts, setAccounts, reload, status, loading, failed: !!failure };
}

export function OverleafSettings({ close }: { close: () => void }) {
  const { accounts, setAccounts, reload, loading, failed, status } = useAccounts();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  async function change(operation: Parameters<typeof overleaf>[0]) {
    if (loading || failed || busy) return;
    setBusy(true);
    setError("");
    try {
      setAccounts(await overleaf<OverleafAccount[]>(operation));
      setAdding(false);
    } catch (failure) { setError(String(failure)); }
    finally { setBusy(false); }
  }
  return <PluginDetail close={close}>
    <section className="settings-card" aria-label="Overleaf">
      <div className="settings-heading"><h3>Overleaf</h3>
        {!adding && !failed && <div className="settings-heading-actions">
          <button type="button" className="icon-button" disabled={busy || loading} onClick={reload}
            aria-label={t("刷新账号", "Refresh accounts")} title={t("刷新账号", "Refresh accounts")}><RefreshCw /></button>
          <button type="button" className="compact" disabled={busy || loading} onClick={() => setAdding(true)}>{t("连接账号", "Connect account")}</button>
        </div>}
      </div>
      <p className="settings-note">{t("使用 Cookie 连接实时编辑和 Agent 写入审批。", "Use a cookie for live editing and approving Agent changes.")}</p>
      {status}
      {accounts.map((account) => <div className="settings-row overleaf-account-row" key={account.id}>
        <span className="overleaf-account-id"><strong>{account.label}</strong><small>{account.server}</small></span>
        <button className="compact" type="button" disabled={busy || loading || failed || adding} onClick={() => void change({ kind: "disconnect", account: account.id })}>{t("退出登录", "Sign out")}</button>
      </div>)}
      {adding && <form className="overleaf-form" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const cookie = String(fields.get("cookie") ?? "");
        event.currentTarget.querySelectorAll<HTMLInputElement>("input[type=password]").forEach((input) => { input.value = ""; });
        void change({ kind: "connect", server: fields.get("server"), label: fields.get("label"), cookie: cookie.trim() });
      }}>
        <label>{t("服务器", "Server")}<input name="server" type="url" required defaultValue="https://www.overleaf.com" /></label>
        <label>{t("账号名称", "Account label")}<input name="label" maxLength={120} required /></label>
        <label>{t("已登录的会话 Cookie", "Signed-in session cookie")}<input name="cookie" maxLength={8192} type="password" autoComplete="off" required /></label>
        <p className="settings-note">{t("在浏览器登录 Overleaf 后，复制 /project 请求中的 Cookie。凭据保存在本机钥匙串。", "After signing in to Overleaf in your browser, copy the Cookie from the /project request. Credentials stay in Keychain.")}</p>
        <div className="settings-actions">
          <button type="button" className="compact" disabled={busy} onClick={() => setAdding(false)}>{t("取消", "Cancel")}</button>
          <button className="primary compact" disabled={busy}>{busy ? t("正在连接…", "Connecting…") : t("连接", "Connect")}</button>
        </div>
      </form>}
      {error && <p role="alert" className="detail-inline-error">{error}</p>}
    </section>
  </PluginDetail>;
}

export function OverleafChooser({ controller, openSettings }: { controller: OverleafController; openSettings: () => void }) {
  const [account, setAccount] = useState(controller.preferred?.account ?? "");
  const [projects, setProjects] = useState<OverleafChoice[]>([]);
  const [project, setProject] = useState(controller.preferred?.project ?? "");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  const bound = controller.chooser && controller.bindings[controller.chooser]?.binding;
  const { accounts, loading, failed, status } = useAccounts(!bound);
  const available = accounts.some(item => item.id === account);

  useEffect(() => { modal.current?.showModal(); }, []);
  useEffect(() => {
    if (bound || loading || failed || available) return;
    setAccount(accounts.length === 1 ? accounts[0]!.id : "");
    setProject("");
  }, [accounts, available, bound, loading, failed]);
  useEffect(() => {
    if (!available || bound) return;
    let alive = true;
    setProjects([]);
    setReading(true);
    void overleaf<OverleafChoice[]>({ kind: "projects", account }).then((items) => { if (alive) setProjects(items); })
      .catch((failure) => { if (alive) setError(String(failure)); }).finally(() => { if (alive) setReading(false); });
    return () => { alive = false; };
  }, [account, available, bound]);

  return <dialog className="dialog overleaf-chooser" ref={modal} aria-labelledby="overleaf-dialog-heading" onCancel={(event) => {
    event.preventDefault();
    if (!busy) controller.close();
  }}>
    <header className="dialog-header"><h2 id="overleaf-dialog-heading">Overleaf</h2></header>
    <div className="overleaf-form">
      {bound ? <>
        <strong>{bound.name}</strong>
        <p className="settings-note">{t("把项目说明粘贴到当前 Agent 对话中，告知它项目权限和写作协作规范。", "Paste the instructions into the current Agent conversation to share project access and the writing collaboration guide.")}</p>
        <div><OverleafAgentBriefButton compact /></div>
        <p className="settings-note">{t("退出后，当前 Agent 会话会失去通过 Happiest 访问此项目的权限。", "Exiting revokes this Agent session’s project access through Happiest.")}</p>
      </> : <>
        {status}
        {!!accounts.length && <div className="form-field">{t("账号", "Account")}
          <SelectField label={t("账号", "Account")} value={account} disabled={busy}
            search={accounts.length > 6 ? t("搜索账号", "Search accounts") : undefined}
            placeholder={t("选择账号", "Select account")} onChange={(value) => {
              setAccount(value); setProjects([]); setProject(""); setError("");
            }} options={accounts.map((item) => ({ value: item.id, label: item.label, description: item.server }))} />
        </div>}
        {available && <div className="form-field">{t("项目", "Project")}
          <SelectField key={account} icon={Folder} label={t("项目", "Project")} value={project} onChange={setProject}
            disabled={busy || reading} search={t("搜索项目名称", "Search project names")}
            placeholder={reading ? t("正在读取项目…", "Loading projects…") : projects.length
              ? t("选择项目", "Select project") : t("没有可用的项目", "No projects available")}
            empty={t("没有匹配的项目", "No matching projects")}
            options={projects.map((item) => ({ value: item.id, label: item.name, keywords: item.id }))} />
        </div>}
      </>}
      {(error || controller.error) && <p role="alert" className="detail-inline-error">{error || controller.error}</p>}
      <div className="settings-actions">
        <button type="button" className="compact" disabled={busy} onClick={controller.close}>{t("关闭", "Close")}</button>
        {bound ? <button type="button" className="compact" disabled={busy} onClick={() => {
          setBusy(true); void controller.exit(controller.chooser).finally(() => setBusy(false));
        }}>{t("退出并撤销权限", "Exit and revoke access")}</button> : <>
          {!accounts.length && !loading && !failed && <button type="button" className="compact" onClick={openSettings}>{t("连接账号", "Connect account")}</button>}
          <button type="button" className="primary compact" disabled={busy || !available || reading || !projects.some((item) => item.id === project)} onClick={() => {
            setBusy(true); setError("");
            void controller.start(account, project).catch((failure) => setError(String(failure))).finally(() => setBusy(false));
          }}>{busy ? t("正在打开…", "Opening…") : t("开始", "Start")}</button>
        </>}
      </div>
    </div>
  </dialog>;
}

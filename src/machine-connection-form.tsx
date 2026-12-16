import { KeyRound, Server } from "lucide-react";
import { useState, type FormEvent } from "react";
import { PendingButton } from "./async-feedback";
import { Dialog } from "./dialog";
import { machineAddress, machineName, type Endpoint, type Profile } from "./machines";
import { SshChallengeForm, SshConfigPicker, type SshChallenge } from "./machine-connection-options";
import { GatewayPicker } from "./machine-group-settings";
import { mobileClient } from "./native";
import { uiText } from "./ui-language";
import { TailscaleDevices } from "./tailscale-devices";

export type MachineAuth = "password" | "key" | "interactive";
export type HostKey = { kind: "hostKey"; fingerprint: string; changed: boolean };

type Props = {
  machineForm: "add" | "connect"; busy: boolean; endpoint: Endpoint; profile?: Profile;
  auth: MachineAuth; setAuth: (value: MachineAuth) => void; secret: string; setSecret: (value: string) => void;
  passphrase: string; setPassphrase: (value: string) => void; remember: boolean; setRemember: (value: boolean) => void;
  keychain: boolean; usingSavedLogin: boolean; pendingKey: HostKey | null; error: string; nativeChrome: boolean;
  profiles: Profile[]; removed: Record<string, number>;
  challenge: SshChallenge | null; respondChallenge: (answers: string[] | null) => Promise<void>;
  closeDialog: () => void; changeEndpoint: (endpoint: Endpoint) => void; saveConnection: (event?: FormEvent, trusted?: string) => void;
  verified: boolean;
  onEnterLogin: () => void; forgetLogin: () => void;
};

export function MachineConnectionForm({
  machineForm, busy, endpoint, profile, auth, setAuth, secret, setSecret, passphrase, setPassphrase,
  remember, setRemember, keychain, usingSavedLogin, pendingKey, error, nativeChrome, profiles, removed,
  challenge, respondChallenge, closeDialog, changeEndpoint, saveConnection, onEnterLogin, forgetLogin, verified,
}: Props) {
  const [choosingTailscale, setChoosingTailscale] = useState(false);
  if (choosingTailscale) return <Dialog title={uiText("从 Tailscale 添加", "Add from Tailscale")} busy={false} close={closeDialog} back={() => setChoosingTailscale(false)}>
    <TailscaleDevices profiles={profiles} choose={(chosen) => { changeEndpoint(chosen); setChoosingTailscale(false); }} />
  </Dialog>;
  return (
<Dialog title={machineForm === "add" ? uiText("新增机器", "Add machine") : uiText("连接机器", "Connect to machine")} busy={busy && !challenge} close={challenge ? () => void respondChallenge(null) : closeDialog}>
          {challenge ? <SshChallengeForm key={challenge.id} challenge={challenge} respond={respondChallenge} /> : <form onSubmit={saveConnection}>
            <fieldset disabled={busy}>
              <GatewayPicker endpoint={endpoint} profiles={profiles} change={changeEndpoint} />
              {machineForm === "connect" ? (
                <div className="connection-target">
                  <span className="nav-icon"><Server aria-hidden="true" /></span>
                  <div><strong>{machineName(profile ?? endpoint)}</strong><small>{machineAddress(endpoint)}</small></div>
                </div>
              ) : (
                <>
                  {nativeChrome && <SshConfigPicker profiles={profiles} removed={removed} onChoose={(chosen) => changeEndpoint({ ...chosen, gatewayId: endpoint.gatewayId })} />}
                  {nativeChrome && <button type="button" className="compact" onClick={() => setChoosingTailscale(true)}>{uiText("从 Tailscale 添加", "Add from Tailscale")}</button>}
                  {endpoint.tailscale && <label>{uiText("机器名称", "Machine name")}<input maxLength={128} value={endpoint.name ?? ""}
                    onChange={(event) => changeEndpoint({ ...endpoint, name: event.target.value })} /></label>}
                  <label>{uiText("地址", "Address")}<input required autoFocus placeholder={uiText("IP 地址或主机名", "IP address or hostname")} autoCapitalize="none" spellCheck={false}
                    value={endpoint.host} onChange={(event) => changeEndpoint({ ...endpoint, host: event.target.value, proxyJump: undefined, sshAlias: undefined, tailscale: undefined })} /></label>
                  <div className="host-fields">
                    <label>{uiText("用户名", "Username")}<input required autoCapitalize="none" spellCheck={false}
                      value={endpoint.username} onChange={(event) => changeEndpoint({ ...endpoint, username: event.target.value, proxyJump: undefined, sshAlias: undefined })} /></label>
                    <label>{uiText("SSH 端口", "SSH port")}<input required type="number" min="1" max="65535"
                      value={endpoint.port} onChange={(event) => changeEndpoint({ ...endpoint, port: event.target.value, proxyJump: undefined, sshAlias: undefined })} /></label>
                  </div>
                </>
              )}
              {verified && (usingSavedLogin ? (
                <div className="saved-login">
                  <span><KeyRound aria-hidden="true" /> {mobileClient ? uiText("此手机保存的 SSH 凭据", "SSH credentials on this phone") : uiText("macOS 钥匙串凭据", "macOS Keychain credentials")}</span>
                  <div>
                    <button type="button" className="text-button" onClick={onEnterLogin}>{uiText("重新输入", "Enter again")}</button>
                    <button type="button" className="text-button" onClick={forgetLogin}>{uiText("移除凭据", "Remove credentials")}</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="form-field">
                    <span id="auth-label">{uiText("认证方式", "Authentication method")}</span>
                    <div className="auth-choices" role="group" aria-labelledby="auth-label">
                      {(["password", "key", "interactive"] as const).map((choice) => (
                        <button key={choice} type="button" aria-pressed={auth === choice} onClick={() => {
                          if (auth === choice) return;
                          setAuth(choice); setSecret(""); setPassphrase("");
                        }}>
                          <KeyRound aria-hidden="true" />{choice === "password" ? uiText("密码", "Password") : choice === "key" ? uiText("SSH 私钥", "SSH private key") : uiText("交互认证", "Interactive")}
                        </button>
                      ))}
                    </div>
                  </div>
                  {auth === "password" ? (
                    <label>{uiText("密码", "Password")}<input required type="password" autoComplete="current-password"
                      value={secret} onChange={(event) => setSecret(event.target.value)} /></label>
                  ) : auth === "key" ? (
                    <>
                      <label>{uiText("私钥", "Private key")}<textarea required rows={4} autoCapitalize="none" spellCheck={false}
                        placeholder={uiText("粘贴 OpenSSH 私钥", "Paste OpenSSH private key")} value={secret} onChange={(event) => setSecret(event.target.value)} /></label>
                      <label>{uiText("私钥口令（可选）", "Private key passphrase (optional)")}<input type="password" value={passphrase}
                        onChange={(event) => setPassphrase(event.target.value)} /></label>
                    </>
                  ) : null}
                  {auth === "password" && <p className="settings-note">{uiText("密码登录成功后，Happiest 会尝试安装本机 SSH 公钥，再验证免密重连。",
                    "After password login, Happiest tries to install this device’s SSH public key and verify key login.")}</p>}
                  {auth !== "interactive" && keychain && <label className="remember"><input type="checkbox" checked={remember}
                    onChange={(event) => setRemember(event.target.checked)} />{mobileClient ? uiText("在此手机保存 SSH 凭据", "Save SSH credentials on this phone") : uiText("记住到 macOS 钥匙串", "Save to macOS Keychain")}</label>}
                </>
              ))}
            </fieldset>
            {machineForm === "add" && !endpoint.gatewayId && !endpoint.tailscale && <p className="form-hint">{uiText("连接成功后会自动安装该机器缺少的 Agent CLI。", "Missing agent CLIs will be installed automatically after connecting.")}</p>}
            {pendingKey && (
              <div className="dialog-notice security-notice" role="alert">
                <strong>{pendingKey.changed ? uiText("SSH 主机密钥已变更", "SSH host key changed") : uiText("核对 SSH 主机指纹", "Verify SSH host fingerprint")}</strong>
                <code>{pendingKey.fingerprint}</code>
                <p>{pendingKey.changed
                  ? uiText("请联系机器管理员核实指纹及本机的 SSH 信任记录。", "Ask the machine’s administrator to verify the fingerprint and check your local SSH trust records.")
                  : uiText("请核对这台机器的主机指纹后继续。", "Verify this machine’s host key fingerprint to continue.")}</p>
              </div>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            <footer className="dialog-actions">
              <button type="button" disabled={busy} onClick={closeDialog}>{uiText("取消", "Cancel")}</button>
              <PendingButton type={pendingKey ? "button" : "submit"} className="primary" pending={busy} disabled={pendingKey?.changed}
                onClick={pendingKey ? () => saveConnection(undefined, pendingKey.fingerprint) : undefined}
                label={pendingKey ? uiText("确认指纹", "Confirm fingerprint")
                  : !verified ? uiText("核对主机指纹", "Verify host key") : machineForm === "add" ? uiText("保存并连接", "Save and connect") : uiText("连接", "Connect")}
                pendingLabel={uiText("正在连接", "Connecting")} />
            </footer>
          </form>}
        </Dialog>
  );
}

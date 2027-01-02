import nacl from "tweetnacl";
import { invoke } from "./native";
import { encode } from "./very-happy-client";
import { uiText } from "./ui-language";

type Reply = { protocolVersion: number; claimSecretRequired: boolean; state: string; response?: string; token?: string };

function delay(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, 2000);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export async function pairInBrowser(signal: AbortSignal, showFingerprint: (fingerprint: string, url: string) => void,
  command: <T>(name: string, args: Record<string, unknown>) => Promise<T> = invoke) {
  const keys = nacl.box.keyPair();
  const publicKey = encode(keys.publicKey);
  const key = publicKey.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const claimSecret = encode(nacl.randomBytes(32));
  const expires = Date.now() + 10 * 60_000;
  const invalid = () => Error(uiText("无法验证 Very Happy 授权，请重试。", "Could not verify Very Happy authorization. Try again."));
  async function request(pairingAction: "create" | "poll") {
    signal.throwIfAborted();
    const reply = await command<Reply>("vh_account", { action: "pair", pairing: { publicKey, claimSecret, pairingAction } });
    signal.throwIfAborted();
    if (reply.protocolVersion !== 3 || reply.claimSecretRequired !== true) throw invalid();
    return reply;
  }
  try {
    if ((await request("create")).state !== "requested") throw invalid();
    const url = "https://veryhappy.dev/terminal/connect#key=" + key;
    showFingerprint(key.slice(0, 12), url);
    await command("open_web_link", { url });
    while (Date.now() < expires) {
      signal.throwIfAborted();
      await delay(signal);
      const reply = await request("poll");
      if (reply.state === "requested") continue;
      if (reply.state !== "authorized" || !reply.token || !reply.response) throw invalid();
      const box = Uint8Array.from(atob(reply.response), c => c.charCodeAt(0));
      if (box.length !== 104) throw invalid();
      const secret = nacl.box.open(box.slice(56), box.slice(32, 56), box.slice(0, 32), keys.secretKey);
      if (!secret || secret.length !== 32) throw invalid();
      try { return { token: reply.token, secret: encode(secret) }; }
      finally { secret.fill(0); }
    }
    throw Error(uiText("授权已过期，请重新登录。", "Authorization expired. Sign in again."));
  } finally {
    keys.secretKey.fill(0);
  }
}

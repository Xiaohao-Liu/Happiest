// Keep partial UTF-8 and escape sequences as bytes for xterm's streaming parser.
export function terminalBytes(data: string) {
  const factory = Uint8Array as typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array };
  if (factory.fromBase64) return factory.fromBase64(data);
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

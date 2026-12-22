import type { Embed, Env, Interaction, MessageBody } from "./types";

export const InteractionType = { PING: 1, COMMAND: 2, COMPONENT: 3, AUTOCOMPLETE: 4 } as const;
export const ResponseType = {
  PONG: 1,
  MESSAGE: 4,
  DEFERRED_MESSAGE: 5,
  UPDATE_MESSAGE: 7,
  AUTOCOMPLETE_RESULT: 8,
} as const;
export const EPHEMERAL = 64;

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** 驗證 Discord 的 Ed25519 簽章；驗證失敗回傳 null（Discord 會測試這點，必須回 401） */
export async function verifyRequest(request: Request, publicKey: string): Promise<string | null> {
  const signature = request.headers.get("x-signature-ed25519");
  const timestamp = request.headers.get("x-signature-timestamp");
  const body = await request.text();
  if (!signature || !timestamp || !publicKey || !/^[0-9a-f]+$/i.test(signature)) return null;
  try {
    const key = await crypto.subtle.importKey("raw", hexToBytes(publicKey), { name: "Ed25519" }, false, ["verify"]);
    const ok = await crypto.subtle.verify(
      "Ed25519",
      key,
      hexToBytes(signature),
      new TextEncoder().encode(timestamp + body),
    );
    return ok ? body : null;
  } catch {
    return null;
  }
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json;charset=UTF-8" },
  });
}

export function reply(body: MessageBody | string, ephemeral = false): Response {
  const data: MessageBody = typeof body === "string" ? { content: body } : { ...body };
  if (ephemeral) data.flags = EPHEMERAL;
  return json({ type: ResponseType.MESSAGE, data });
}

/** 延遲回覆後，用 interaction token 編輯原本的「思考中」訊息 */
export async function editOriginal(env: Env, interaction: Interaction, body: MessageBody | string) {
  const base = (env.DISCORD_API_BASE || "https://discord.com/api/v10").replace(/\/$/, "");
  const url = `${base}/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`;
  const data = typeof body === "string" ? { content: body, embeds: [], components: [] } : body;
  const resp = await fetch(url, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!resp.ok) console.error("editOriginal failed", resp.status, await resp.text());
}

export function interactionUser(interaction: Interaction): string {
  return interaction.member?.user.username ?? interaction.user?.username ?? "unknown";
}

export function embedTitle(text: string): string {
  return text.length > 256 ? text.slice(0, 255) + "…" : text;
}

export function withFooter(embeds: Embed[], label: (i: number, n: number) => string): Embed[] {
  return embeds.map((e, i) => ({ ...e, footer: { text: label(i + 1, embeds.length) } }));
}

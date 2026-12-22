import type { Env } from "./types";

export class LyApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Params = Record<string, string | number | undefined | null> | [string, string | number][];

/** 呼叫立法院 API。有設定 LY_API_TOKEN 時帶 Bearer Token（訪客依 IP 限流，雲端主機的共用 IP 常直接被擋） */
export async function lyGet(env: Env, path: string, params: Params = {}): Promise<unknown> {
  const base = (env.LY_API_BASE || "https://ly.govapi.tw/v2").replace(/\/$/, "");
  const url = new URL(base + path);
  const entries = Array.isArray(params) ? params : Object.entries(params);
  for (const [k, v] of entries) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.append(k, String(v));
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "lybot-discord (Cloudflare Worker)",
  };
  if (env.LY_API_TOKEN) headers.Authorization = `Bearer ${env.LY_API_TOKEN}`;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const resp = await fetch(url.toString(), { headers });
    if (resp.status === 429) {
      if (attempt < 2 && !env.LY_API_TOKEN) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      throw new LyApiError(
        429,
        env.LY_API_TOKEN
          ? "立法院 API 今日用量已達上限（HTTP 429），請稍後再試。"
          : "立法院 API 拒絕了訪客請求（HTTP 429）。請管理員設定 LY_API_TOKEN。",
      );
    }
    if (!resp.ok) throw new LyApiError(resp.status, `立法院 API 回傳 HTTP ${resp.status}`);
    return JSON.parse(await resp.text());
  }
  throw new LyApiError(0, "立法院 API 無回應");
}

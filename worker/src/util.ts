function isEmpty(v: unknown): boolean {
  if (v === undefined || v === null || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return Object.keys(v as object).length === 0;
  return false;
}

/** 依序嘗試多個欄位名稱（LYAPI v2 使用中文欄位，保留英文欄位作為相容） */
export function pick<T = unknown>(d: Record<string, unknown>, keys: string[], fallback?: T): T {
  for (const k of keys) {
    const v = d[k];
    if (!isEmpty(v)) return v as T;
  }
  return fallback as T;
}

/** 把 list / object / string 轉成可顯示的字串 */
export function joinNames(value: unknown, fallback: string): string {
  if (Array.isArray(value)) {
    const names = value
      .filter((v) => v)
      .map((v) => String(typeof v === "object" && v && "name" in v ? (v as { name: unknown }).name : v).trim())
      .filter((n) => n);
    return names.join("、") || fallback;
  }
  if (!value) return fallback;
  return String(value).trim() || fallback;
}

export function extractList(data: unknown, ...keys: string[]): Record<string, unknown>[] {
  let list: unknown = [];
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === "object") list = pick(data as Record<string, unknown>, keys, []);
  return Array.isArray(list) ? list.filter((x) => x && typeof x === "object") : [];
}

export function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

/** 接受 2026-08-27、2026/8/27、20260827，回傳 YYYY-MM-DD；格式錯誤回傳 null */
export function parseDate(text: string): string | null {
  const m = /^\s*(\d{4})[-/.]?(\d{1,2})[-/.]?(\d{1,2})\s*$/.exec(text || "");
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function formatDuration(seconds: unknown): string {
  const s = Number(seconds);
  if (!Number.isFinite(s)) return "未知";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

export function isHttpUrl(v: unknown): v is string {
  return typeof v === "string" && /^https?:\/\//.test(v);
}

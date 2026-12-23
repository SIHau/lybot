import { lyGet } from "./lyapi";
import type { Committee, Env, Legislator } from "./types";
import { extractList, pick } from "./util";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// 同一個 Worker isolate 內快取名冊，避免每次互動都讀 D1
let cache: { legislators: Legislator[]; committees: Committee[]; loadedAt: number } | null = null;

export async function loadData(env: Env): Promise<{ legislators: Legislator[]; committees: Committee[] }> {
  if (cache && Date.now() - cache.loadedAt < 5 * MINUTE) return cache;
  const { results } = await env.DB.prepare("SELECT key, json FROM snapshot").all<{ key: string; json: string }>();
  const legislators: Legislator[] = [];
  let committees: Committee[] = [];
  for (const row of results) {
    if (row.key.startsWith("legislators:")) legislators.push(...(JSON.parse(row.json) as Legislator[]));
    else if (row.key === "committees") committees = JSON.parse(row.json) as Committee[];
  }
  cache = { legislators, committees, loadedAt: Date.now() };
  return cache;
}

export function latestTerm(env: Env, legislators: Legislator[]): number {
  let max = Number(env.CURRENT_TERM || 11);
  for (const l of legislators) if (l.term && l.term > max) max = l.term;
  return max;
}

export function parseLegislator(r: Record<string, unknown>): Legislator | null {
  const name = pick<string>(r, ["委員姓名", "name"]);
  if (!name) return null;
  const termNum = Number(pick(r, ["屆", "term"]));
  return {
    name: String(name).trim(),
    term: Number.isInteger(termNum) && termNum > 0 ? termNum : null, // 屆期不明就不要假裝是現任
    party: String(pick(r, ["黨籍", "party"], "無黨籍")),
    areaName: String(pick(r, ["選區名稱", "areaName"], "全國不分區")),
    committee: pick(r, ["委員會", "committee"], "院會 / 待分派"),
    picUrl: pick<string | null>(r, ["照片位址", "picUrl"], null),
    resigned: String(pick(r, ["是否離職"], "否")) === "是",
  };
}

async function saveSnapshot(env: Env, key: string, value: unknown) {
  await env.DB.prepare("INSERT OR REPLACE INTO snapshot (key, json, updated) VALUES (?, ?, ?)")
    .bind(key, JSON.stringify(value), Date.now())
    .run();
}

/** 抓一整屆的立委（約 110～230 筆，1～3 頁） */
/** saveEmpty：沒有資料也記錄（API 沒有第 1 屆的資料，不記錄的話每次排程都會重抓） */
async function refreshTerm(env: Env, term: number, saveEmpty = true): Promise<number> {
  const limit = 100;
  const records: Legislator[] = [];
  for (let page = 1; page <= 10; page++) {
    const data = await lyGet(env, "/legislators", [
      ["屆", term],
      ["limit", limit],
      ["page", page],
    ]);
    const raw = extractList(data, "legislators");
    for (const r of raw) {
      const leg = parseLegislator(r);
      if (leg) records.push(leg);
    }
    const totalPage = Number((data as { total_page?: number }).total_page || 0);
    if (raw.length < limit || (totalPage && page >= totalPage)) break;
  }
  if (records.length || saveEmpty) await saveSnapshot(env, `legislators:${term}`, records);
  return records.length;
}

async function refreshCommittees(env: Env): Promise<number> {
  const data = await lyGet(env, "/committees", { limit: 100 });
  const committees: Committee[] = [];
  for (const c of extractList(data, "committees")) {
    const code = c["委員會代號"];
    const name = c["委員會名稱"];
    if (code === undefined || code === null || !name) continue;
    committees.push({ code: Number(code), name: String(name), old: c["委員會類別"] === 3 });
  }
  // 現行委員會排前面，國會改革前的舊委員會排後面
  committees.sort((a, b) => Number(a.old) - Number(b.old) || a.code - b.code);
  if (committees.length) await saveSnapshot(env, "committees", committees);
  return committees.length;
}

/**
 * 排程（每 10 分鐘）：每次最多處理 3 項，避免超過 Worker 的 CPU 與子請求上限。
 * 第一次部署後約 40 分鐘可載入全部 11 屆名冊；之後現任屆期每 6 小時、舊屆期每 7 天更新一次。
 */
export async function refreshSnapshot(env: Env): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT key, updated FROM snapshot").all<{ key: string; updated: number }>();
  const updated = new Map(results.map((r) => [r.key, r.updated]));
  const now = Date.now();
  const age = (key: string) => (updated.has(key) ? now - (updated.get(key) as number) : Infinity);

  const knownTerms = [...updated.keys()]
    .filter((k) => k.startsWith("legislators:"))
    .map((k) => Number(k.split(":")[1]));
  const current = Math.max(Number(env.CURRENT_TERM || 11), ...knownTerms);

  const tasks: { label: string; run: () => Promise<number> }[] = [];
  if (age("committees") > DAY) tasks.push({ label: "committees", run: () => refreshCommittees(env) });
  if (age(`legislators:${current}`) > 6 * HOUR) {
    tasks.push({ label: `term ${current}`, run: () => refreshTerm(env, current) });
    // 順便偵測是否已有下一屆
    tasks.push({ label: `term ${current + 1}`, run: () => refreshTerm(env, current + 1, false) });
  }
  for (let t = current - 1; t >= 1; t--) {
    if (age(`legislators:${t}`) > 7 * DAY) tasks.push({ label: `term ${t}`, run: () => refreshTerm(env, t) });
  }

  const log: string[] = [];
  for (const task of tasks.slice(0, 3)) {
    try {
      log.push(`${task.label}: ${await task.run()} 筆`);
    } catch (e) {
      log.push(`${task.label}: 失敗 ${(e as Error).message}`);
    }
  }

  // 清除過期的分頁狀態
  await env.DB.prepare("DELETE FROM views WHERE created < ?").bind(now - DAY).run();
  if (log.length) cache = null;
  return log;
}

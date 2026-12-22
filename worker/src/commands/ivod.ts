import { withFooter } from "../discord";
import { loadData } from "../data";
import { lyGet } from "../lyapi";
import type { CommandResult, ParsedOptions } from "../options";
import { logReport } from "../reports";
import { COLORS, type Committee, type Embed, type Env } from "../types";
import { extractList, formatDuration, isHttpUrl, joinNames, parseDate } from "../util";
import { paginate } from "../views";
import { legislatorNames } from "./legislator";

const VIDEO_TYPES: Record<string, string> = { Full: "完整會議", Clip: "委員發言片段" };

function committeeLabel(c: Committee) {
  return c.old ? `${c.name}（舊）` : c.name;
}

function resolveCommittee(committees: Committee[], text: string): Committee | undefined {
  const t = text.trim();
  if (!t) return undefined;
  if (/^\d+$/.test(t)) return committees.find((c) => c.code === Number(t));
  return committees.find((c) => c.name === t) ?? committees.find((c) => c.name.includes(t));
}

export async function committeeAutocomplete(env: Env, opts: ParsedOptions) {
  const { committees } = await loadData(env);
  const current = String(opts.focused()?.value ?? "").trim();
  return committees
    .filter((c) => c.name.includes(current))
    .slice(0, 25)
    .map((c) => ({ name: committeeLabel(c), value: String(c.code) }));
}

type Ivod = Record<string, unknown> & { 會議資料?: Record<string, unknown> };

/** 議程比對用文字：會議名稱（含事由）與會議標題 */
function ivodText(item: Ivod): string {
  return `${item["會議名稱"] ?? ""} ${item["會議資料"]?.["標題"] ?? ""}`;
}

function formatIvodLine(item: Ivod): string {
  const meeting = item["會議資料"] ?? {};
  const date = item["日期"] || "日期不明";
  const start = String(item["開始時間"] ?? "").slice(11, 16);
  const committees = joinNames(meeting["委員會代碼:str"], "") || String(meeting["種類"] ?? "");
  const kind = item["影片種類"] === "Full" ? "完整會議" : `🎤 ${item["委員名稱"] ?? ""}`;
  let name = String(item["會議名稱"] || meeting["標題"] || "未命名會議");
  if (name.length > 90) name = name.slice(0, 90) + "…";
  const url = item["IVOD_URL"];
  const link = isHttpUrl(url) ? `[▶ 觀看](${url})` : "";
  return `**${date} ${start}**｜${committees}｜${kind}｜${formatDuration(item["影片長度"])}\n${name}\n${link}`;
}

export async function queryIvod(env: Env, opts: ParsedOptions, user: string): Promise<CommandResult> {
  const keyword = (opts.get("keyword") || "").replaceAll('"', "").trim();
  const agenda = (opts.get("agenda") || "").replaceAll('"', "").trim();
  const dateText = opts.get("date");
  const committeeText = opts.get("committee");
  const videoType = opts.get("video_type");

  if (!keyword && !dateText && !committeeText && !agenda) {
    return { reply: "❌ 請至少填入一個條件：關鍵字、日期、委員會或議程。", ephemeral: true };
  }

  let apiDate: string | null = null;
  if (dateText) {
    apiDate = parseDate(dateText);
    if (!apiDate) {
      return { reply: `❌ 無法辨識日期「${dateText}」，請使用 2026-08-27 或 2026/8/27 的格式。`, ephemeral: true };
    }
  }

  let comm: Committee | undefined;
  if (committeeText) {
    comm = resolveCommittee((await loadData(env)).committees, committeeText);
    if (!comm) return { reply: `❌ 找不到委員會「${committeeText}」，請從下拉選單選擇。`, ephemeral: true };
  }

  return {
    defer: async () => {
      const params: Record<string, string | number> = {};
      if (apiDate) params["日期"] = apiDate;
      if (comm) params["會議資料.委員會代碼"] = comm.code;
      if (videoType) params["影片種類"] = videoType;

      // 關鍵字是委員姓名 → 用「委員名稱」篩選發言片段；其他關鍵字 → 全文詞組搜尋
      const bySpeaker = !!keyword && (await legislatorNames(env)).has(keyword);
      if (bySpeaker) params["委員名稱"] = keyword;

      // 全文搜尋只能帶一個 q：優先用議程，關鍵字改在本地比對
      let localKeyword = "";
      if (agenda) {
        params.q = `"${agenda}"`;
        if (keyword && !bySpeaker) localKeyword = keyword;
      } else if (keyword && !bySpeaker) {
        params.q = `"${keyword}"`;
      }
      const needsLocal = !!(agenda || localKeyword);
      params.limit = needsLocal ? 50 : 20;

      const data = (await lyGet(env, "/ivods", params)) as Record<string, unknown>;
      let items = extractList(data, "ivods") as Ivod[];

      // API 沒有處理 q（回應裡沒有 query）時，關鍵字也改在本地比對
      if ("q" in params && !("query" in data) && keyword && !bySpeaker) localKeyword = keyword;
      if (agenda) items = items.filter((i) => ivodText(i).includes(agenda));
      if (localKeyword) items = items.filter((i) => `${ivodText(i)} ${i["委員名稱"] ?? ""}`.includes(localKeyword));

      const filters: string[] = [];
      if (keyword) filters.push(`關鍵字：${keyword}`);
      if (apiDate) filters.push(`日期：${apiDate}`);
      if (comm) filters.push(`委員會：${committeeLabel(comm)}`);
      if (agenda) filters.push(`議程：${agenda}`);
      if (videoType) filters.push(`種類：${VIDEO_TYPES[videoType] ?? videoType}`);
      const filterText = filters.join("｜");

      if (!items.length) return `找不到符合條件的議事錄影（${filterText}）。`;

      const total = !needsLocal ? Number(data.total || 0) : 0;
      const header =
        filterText + (total > items.length ? `\n共 ${total} 筆，顯示最新 ${items.length} 筆` : `\n共 ${items.length} 筆`);
      const lines = items.map(formatIvodLine);
      const pages: Embed[] = [];
      for (let i = 0; i < lines.length; i += 5) {
        pages.push({
          title: "🎬 議事錄影搜尋結果",
          color: COLORS.gold,
          description: `${header}\n\n${lines.slice(i, i + 5).join("\n\n")}`.slice(0, 4000),
        });
      }
      await logReport(env, user, `[IVOD] ${filterText}`, "success");
      return paginate(env, withFooter(pages, (i, n) => `第 ${i} 頁 / 共 ${n} 頁`));
    },
  };
}

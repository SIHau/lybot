import { embedTitle, withFooter } from "../discord";
import { latestTerm, loadData } from "../data";
import type { CommandResult, ParsedOptions } from "../options";
import { COLORS, type Embed, type Env, type Legislator } from "../types";
import { isHttpUrl, joinNames, truncate } from "../util";
import { paginate } from "../views";

const LOADING_TEXT = "⏳ 立委名冊仍在載入中（每 10 分鐘自動更新），請稍後再試。";

// 常見簡稱 → API 上的正式黨名
const PARTY_ALIASES: Record<string, string> = {
  民進黨: "民主進步黨",
  國民黨: "中國國民黨",
  民眾黨: "台灣民眾黨",
  時力: "時代力量",
  基進: "台灣基進",
  台聯: "台灣團結聯盟",
};

const MOURNING_TEXT = "🕯️ 他們本屆不在國會裡面，讓我們一起為他們默哀";

export function buildLegislatorEmbed(item: Legislator, title: string, color: number): Embed {
  const fields = [
    { name: "屆期", value: item.term ? `第 ${item.term} 屆` : "未提供", inline: true },
    { name: "政黨", value: item.party || "無黨籍", inline: true },
    { name: "所屬選區", value: item.areaName || "全國不分區", inline: false },
  ];
  if (item.resigned) fields.push({ name: "任職狀態", value: "已離職", inline: true });
  fields.push({ name: "委員會紀錄", value: truncate(joinNames(item.committee, "院會 / 待分派"), 1000), inline: false });
  const embed: Embed = { title: embedTitle(`👤 ${item.name} 委員資訊（${title}）`), color, fields };
  if (isHttpUrl(item.picUrl)) embed.thumbnail = { url: item.picUrl };
  return embed;
}

// ---------- /立委 姓名 ----------
export function queryByName(env: Env, opts: ParsedOptions): CommandResult {
  const name = (opts.get("name") || "").trim();
  const mode = opts.get("status") === "all" ? "all" : "current";
  return {
    defer: async () => {
      const { legislators } = await loadData(env);
      if (!legislators.length) return LOADING_TEXT;
      const latest = latestTerm(env, legislators);
      const source =
        mode === "current" ? legislators.filter((l) => l.term === latest && !l.resigned) : legislators;
      const modeText = mode === "current" ? `現任（第 ${latest} 屆）` : "歷任";

      const matched = source.filter((l) => l.name.includes(name));
      if (!matched.length) return `❌ 在 **${modeText}** 名單中找不到名為 **${name}** 的委員資料。`;
      matched.sort((a, b) => (b.term ?? 0) - (a.term ?? 0));

      if (matched.length === 1) {
        return { embeds: [buildLegislatorEmbed(matched[0], modeText, mode === "current" ? COLORS.blue : COLORS.purple)] };
      }
      const pages = matched.map((l) => buildLegislatorEmbed(l, `查詢結果: ${name}`, COLORS.purple));
      return paginate(env, withFooter(pages, (i, n) => `第 ${i} 筆 / 共 ${n} 筆資料`));
    },
  };
}

// ---------- /立委 黨籍 ----------
function resolveParty(text: string | undefined): string {
  const t = (text || "").trim();
  return PARTY_ALIASES[t] ?? t;
}

function filterByParty(legislators: Legislator[], party: string, term?: number | null, area?: string) {
  const a = (area || "").trim();
  return legislators.filter(
    (r) => r.party === party && (term == null || r.term === term) && (!a || r.areaName.includes(a)),
  );
}

export function queryByParty(env: Env, opts: ParsedOptions): CommandResult {
  const partyInput = opts.get("party") || "";
  const termText = opts.get("term");
  const term = termText ? Number(termText) : null;
  const area = (opts.get("area") || "").trim();

  return {
    defer: async () => {
      const { legislators } = await loadData(env);
      if (!legislators.length) return LOADING_TEXT;

      const party = resolveParty(partyInput);
      const partyRecords = filterByParty(legislators, party);
      if (!partyRecords.length) return `❌ 歷屆立委名單中找不到黨籍 **${partyInput}**，請從下拉選單選擇。`;

      // 最新一屆完全沒有該黨委員 → 默哀
      const latest = Math.max(...legislators.map((l) => l.term ?? 0));
      const mourning = !partyRecords.some((r) => r.term === latest);

      const matched = filterByParty(legislators, party, term, area);
      const filters = [term ? `第 ${term} 屆` : "歷屆"];
      if (area) filters.push(area);

      if (!matched.length) {
        const text = `找不到符合條件的委員：**${party}**／${filters.join("／")}`;
        return mourning ? `${MOURNING_TEXT}\n\n${text}` : text;
      }

      matched.sort(
        (a, b) => (b.term ?? 0) - (a.term ?? 0) || a.areaName.localeCompare(b.areaName) || a.name.localeCompare(b.name),
      );
      const lines = matched.map(
        (r) => `第 ${r.term} 屆｜**${r.name}**｜${r.areaName}${r.resigned ? "（已離職）" : ""}`,
      );
      const header = (mourning ? `${MOURNING_TEXT}\n\n` : "") + `共 ${matched.length} 筆`;
      const title = embedTitle(`🏛️ ${party} 立委名單（${filters.join("・")}）`);

      const pages: Embed[] = [];
      for (let i = 0; i < lines.length; i += 20) {
        pages.push({ title, color: COLORS.gold, description: `${header}\n\n${lines.slice(i, i + 20).join("\n")}` });
      }
      return paginate(env, withFooter(pages, (i, n) => `第 ${i} 頁 / 共 ${n} 頁`));
    },
  };
}

// ---------- 黨籍查詢的三層自動完成 ----------
export async function partyAutocomplete(env: Env, opts: ParsedOptions) {
  const { legislators } = await loadData(env);
  const focused = opts.focused();
  const current = String(focused?.value ?? "").trim();

  if (focused?.name === "party") {
    const target = resolveParty(current);
    const counts = new Map<string, number>();
    for (const r of legislators) counts.set(r.party, (counts.get(r.party) ?? 0) + 1);
    return [...counts.keys()]
      .sort((a, b) => (counts.get(b) as number) - (counts.get(a) as number))
      .filter((p) => !current || p.includes(current) || p.includes(target))
      .slice(0, 25)
      .map((p) => ({ name: p, value: p }));
  }

  const party = resolveParty(opts.get("party"));
  if (focused?.name === "term") {
    const records = party ? filterByParty(legislators, party) : legislators;
    const terms = [...new Set(records.map((r) => r.term).filter((t): t is number => !!t))].sort((a, b) => b - a);
    return terms
      .filter((t) => !current || String(t).includes(current))
      .slice(0, 25)
      .map((t) => ({ name: `第 ${t} 屆`, value: t }));
  }

  if (focused?.name === "area") {
    const termText = opts.get("term");
    const term = termText && /^\d+$/.test(termText) ? Number(termText) : null;
    const records = party ? filterByParty(legislators, party, term) : legislators;
    const areas = [...new Set(records.map((r) => r.areaName).filter(Boolean))].sort();
    return areas
      .filter((a) => a.includes(current))
      .slice(0, 25)
      .map((a) => ({ name: a, value: a }));
  }
  return [];
}

export async function legislatorNames(env: Env): Promise<Set<string>> {
  const { legislators } = await loadData(env);
  return new Set(legislators.map((l) => l.name));
}

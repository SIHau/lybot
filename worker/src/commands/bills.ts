import { embedTitle, withFooter } from "../discord";
import { lyGet } from "../lyapi";
import type { CommandResult, ParsedOptions } from "../options";
import { logReport } from "../reports";
import { COLORS, type Embed, type Env } from "../types";
import { extractList, isHttpUrl, joinNames, pick, truncate } from "../util";
import { paginate } from "../views";
import { legislatorNames } from "./legislator";

function billEmbed(item: Record<string, unknown>, keyword: string): Embed {
  const url = pick(item, ["url"]);
  return {
    title: embedTitle(`📜 提案查詢結果：${keyword}`),
    color: COLORS.teal,
    url: isHttpUrl(url) ? url : undefined,
    fields: [
      { name: "案由", value: truncate(String(pick(item, ["議案名稱", "案由", "billName"], "無案由說明")), 1000) },
      { name: "議案編號", value: String(pick(item, ["議案編號", "billNo"], "未提供")), inline: true },
      {
        name: "提案人/機關",
        value: truncate(joinNames(pick(item, ["提案人", "提案單位/提案委員"], []), "未提供"), 200),
        inline: true,
      },
      { name: "目前狀態", value: String(pick(item, ["議案狀態", "status"], "審議中")), inline: true },
      { name: "議案類別", value: String(pick(item, ["議案類別"], "未提供")), inline: true },
      { name: "最新進度日期", value: String(pick(item, ["最新進度日期"], "未提供")), inline: true },
    ],
  };
}

export function queryBills(env: Env, opts: ParsedOptions, user: string): CommandResult {
  const keyword = (opts.get("keyword") || "").trim();
  return {
    defer: async () => {
      // 關鍵字剛好是委員姓名 → 用「提案人」篩選；否則用加引號的完整詞組全文搜尋
      // （q 不加引號會逐字比對，幾乎所有議案都符合）
      const byProposer = (await legislatorNames(env)).has(keyword);
      const params = byProposer
        ? { 提案人: keyword, limit: 10 }
        : { q: `"${keyword.replaceAll('"', "")}"`, limit: 10 };

      const data = await lyGet(env, "/bills", params);
      const bills = extractList(data, "bills");
      if (!bills.length) return `找不到與關鍵字「**${keyword}**」相關的提案。`;

      await logReport(env, user, keyword, "success");
      const pages = bills.map((b) => billEmbed(b, keyword));
      return paginate(env, withFooter(pages, (i, n) => `第 ${i} 頁 / 共 ${n} 頁`));
    },
  };
}

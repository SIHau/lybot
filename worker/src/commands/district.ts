import type { CommandResult, ParsedOptions } from "../options";
import { COLORS } from "../types";

// 與 lybot.py 的 DISTRICT_DATA 相同：寫在程式裡的部分選區清單
export const DISTRICT_DATA = [
  { name: "臺北市 第一選區（北投、士林）", legislator: "吳思瑤", party: "民主進步黨" },
  { name: "臺北市 第二選區（大同、士林）", legislator: "王世堅", party: "民主進步黨" },
  { name: "臺北市 第三選區（中山、松山）", legislator: "王鴻薇", party: "中國國民黨" },
  { name: "新北市 第一選區（淡水、林口、泰山等）", legislator: "洪孟楷", party: "中國國民黨" },
  { name: "新北市 第七選區（板橋東區）", legislator: "葉元之", party: "中國國民黨" },
  { name: "新北市 第八選區（中和）", legislator: "張智倫", party: "中國國民黨" },
  { name: "新竹市 選區（全區）", legislator: "鄭正鈐", party: "中國國民黨" },
  { name: "新竹縣 第一選區（竹北西區、新豐、湖口等）", legislator: "徐欣瑩", party: "中國國民黨" },
  { name: "新竹縣 第二選區（竹東、寶山、竹北東區等）", legislator: "林思銘", party: "中國國民黨" },
  { name: "臺中市 第二選區（沙鹿、龍井、大肚、烏日、霧峰）", legislator: "顏寬恒", party: "中國國民黨" },
  { name: "臺中市 第四選區（西屯、南屯）", legislator: "廖偉翔", party: "中國國民黨" },
  { name: "高雄市 第六選區（鼓山、鹽埕、前金、新興、苓雅）", legislator: "黃捷", party: "民主進步黨" },
  { name: "高雄市 第八選區（前鎮、小港、旗津）", legislator: "賴瑞隆", party: "民主進步黨" },
];

export function districtAutocomplete(opts: ParsedOptions) {
  const current = String(opts.focused()?.value ?? "").toLowerCase();
  return DISTRICT_DATA.filter((d) => d.name.toLowerCase().includes(current))
    .slice(0, 25)
    .map((d) => ({ name: d.name, value: d.name }));
}

export function queryDistrict(opts: ParsedOptions): CommandResult {
  const target = DISTRICT_DATA.find((d) => d.name === opts.get("district"));
  if (!target) return { reply: "❌ 找不到該選區，請在輸入時直接從選單清單中選擇。", ephemeral: true };
  return {
    reply: {
      embeds: [
        {
          title: `📍 ${target.name}`,
          color: COLORS.green,
          fields: [
            { name: "現任立委", value: target.legislator, inline: true },
            { name: "政黨", value: target.party, inline: true },
          ],
        },
      ],
    },
  };
}

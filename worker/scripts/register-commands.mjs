// 向 Discord 註冊斜線指令，並可設定 Interactions Endpoint URL。
//
// 用法：
//   DISCORD_BOT_TOKEN=xxx node scripts/register-commands.mjs                 # 註冊指令
//   DISCORD_BOT_TOKEN=xxx node scripts/register-commands.mjs --endpoint URL  # 註冊指令並設定 Endpoint
//
// Application ID 與 Public Key 會用 Bot Token 自動查詢，不用另外填。

const API = (process.env.DISCORD_API_BASE || "https://discord.com/api/v10").replace(/\/$/, "");
const TOKEN = process.env.DISCORD_BOT_TOKEN;
if (!TOKEN) {
  console.error("❌ 請設定環境變數 DISCORD_BOT_TOKEN");
  process.exit(1);
}

const STRING = 3;
const INTEGER = 4;
const SUB_COMMAND = 1;

export const COMMANDS = [
  {
    name: "立委",
    description: "查詢立法委員資料",
    options: [
      {
        type: SUB_COMMAND,
        name: "姓名",
        description: "依姓名查詢現任或歷任立法委員基本資料、選區與所屬委員會",
        options: [
          { type: STRING, name: "name", description: "請輸入立法委員姓名（例如：黃國昌、王金平、柯建銘）", required: true },
          {
            type: STRING,
            name: "status",
            description: "請選擇查詢現任或歷任委員（預設為現任）",
            choices: [
              { name: "現任委員（最新一屆）", value: "current" },
              { name: "歷任委員（歷屆全部）", value: "all" },
            ],
          },
        ],
      },
      {
        type: SUB_COMMAND,
        name: "黨籍",
        description: "依黨籍查詢立法委員，可再依屆數與選區篩選",
        options: [
          { type: STRING, name: "party", description: "第一層：黨籍（可輸入簡稱，例如：民進黨、國民黨、民眾黨）", required: true, autocomplete: true },
          { type: INTEGER, name: "term", description: "第二層：屆數（選填，不填則查詢歷屆）", min_value: 1, max_value: 99, autocomplete: true },
          { type: STRING, name: "area", description: "第三層：選區（選填，例如：全國不分區；輸入「臺北市」可查全部臺北市選區）", autocomplete: true },
        ],
      },
    ],
  },
  {
    name: "選區",
    description: "依縣市或鄉鎮市區關鍵字查詢代表立委",
    options: [{ type: STRING, name: "district", description: "輸入選區或鄉鎮關鍵字（例如：竹北、板橋）", required: true, autocomplete: true }],
  },
  {
    name: "提案",
    description: "查詢立法院最新相關法律提案與進度",
    options: [{ type: STRING, name: "keyword", description: "輸入案由關鍵字或提案委員姓名", required: true }],
  },
  {
    name: "議事錄影",
    description: "搜尋立法院議事錄影（IVOD），可依關鍵字、日期、委員會、議程篩選",
    options: [
      { type: STRING, name: "keyword", description: "關鍵字：輸入委員姓名可找該委員的發言片段，其他文字做全文搜尋" },
      { type: STRING, name: "date", description: "日期（例如：2026-08-27、2026/8/27）" },
      { type: STRING, name: "committee", description: "委員會（從選單選擇）", autocomplete: true },
      { type: STRING, name: "agenda", description: "議程：會議名稱或事由中的文字（例如：身心障礙者權益保障法）" },
      {
        type: STRING,
        name: "video_type",
        description: "影片種類（預設全部）",
        choices: [
          { name: "完整會議", value: "Full" },
          { name: "委員發言片段", value: "Clip" },
        ],
      },
    ],
  },
];

async function discord(method, path, body) {
  const resp = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bot ${TOKEN}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await resp.text();
  if (!resp.ok) throw new Error(`${method} ${path} → HTTP ${resp.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const app = await discord("GET", "/applications/@me");
console.log(`應用程式：${app.name}`);
console.log(`Application ID：${app.id}`);
console.log(`Public Key：${app.verify_key}`);

const registered = await discord("PUT", `/applications/${app.id}/commands`, COMMANDS);
console.log(`✅ 已註冊 ${registered.length} 個指令：${registered.map((c) => "/" + c.name).join("、")}`);

const i = process.argv.indexOf("--endpoint");
if (i !== -1) {
  const endpoint = process.argv[i + 1];
  if (!endpoint) throw new Error("--endpoint 後面要接網址");
  // Discord 會先對這個網址送出驗證請求，Worker 必須已部署且 Public Key 正確
  await discord("PATCH", "/applications/@me", { interactions_endpoint_url: endpoint });
  console.log(`✅ Interactions Endpoint URL 已設為 ${endpoint}`);
}

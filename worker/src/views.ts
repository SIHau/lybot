import { ResponseType, json, reply } from "./discord";
import type { Embed, Env, MessageBody } from "./types";

// Worker 不會常駐，分頁內容存在 D1，按鈕的 custom_id 只帶查詢 id 與頁碼
const VIEW_TTL = 6 * 60 * 60 * 1000;

interface StoredView {
  pages: Embed[];
  content?: string;
}

function render(id: string, view: StoredView, page: number): MessageBody {
  const n = view.pages.length;
  const button = (label: string, target: number, disabled: boolean) => ({
    type: 2,
    style: 1,
    label,
    custom_id: `pg:${id}:${target}`,
    disabled,
  });
  return {
    content: view.content ?? "",
    embeds: [view.pages[page]],
    components: [
      { type: 1, components: [button("◀ 上一頁", page - 1, page === 0), button("下一頁 ▶", page + 1, page >= n - 1)] },
    ],
  };
}

/** 多頁時存進 D1 並加上分頁按鈕；只有一頁就直接回傳 */
export async function paginate(env: Env, pages: Embed[], content?: string): Promise<MessageBody> {
  if (pages.length <= 1) return { content: content ?? "", embeds: pages, components: [] };
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  const view: StoredView = { pages, content };
  await env.DB.prepare("INSERT INTO views (id, payload, created) VALUES (?, ?, ?)")
    .bind(id, JSON.stringify(view), Date.now())
    .run();
  return render(id, view, 0);
}

export async function handlePageButton(env: Env, customId: string): Promise<Response> {
  const [, id, pageText] = customId.split(":");
  const row = await env.DB.prepare("SELECT payload, created FROM views WHERE id = ?")
    .bind(id)
    .first<{ payload: string; created: number }>();
  if (!row || Date.now() - row.created > VIEW_TTL) {
    return reply("⌛ 這筆查詢已過期，請重新執行指令。", true);
  }
  const view = JSON.parse(row.payload) as StoredView;
  const page = Math.min(Math.max(Number(pageText) || 0, 0), view.pages.length - 1);
  return json({ type: ResponseType.UPDATE_MESSAGE, data: render(id, view, page) });
}

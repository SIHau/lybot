import type { Env } from "./types";

/** 寫入查詢紀錄（對應 lybot.py 的 reports.db） */
export async function logReport(env: Env, user: string, keyword: string, status: string, proposalId = "") {
  try {
    await env.DB.prepare(
      "INSERT INTO reports (event_time, user, keyword, proposal_id, status) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(new Date().toISOString(), user, keyword, proposalId, status)
      .run();
  } catch (e) {
    console.error("logReport failed", e);
  }
}

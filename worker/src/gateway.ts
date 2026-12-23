import { DurableObject } from "cloudflare:workers";
import type { Env } from "./types";

/**
 * 維持一條 Discord Gateway 連線，只為了讓機器人顯示「上線」。
 * intents = 0，不訂閱任何事件；指令仍走 HTTP Interactions Endpoint。
 *
 * Durable Object 不會永遠留在記憶體：用 alarm 每個心跳週期叫醒自己，
 * 連線還在就送心跳，斷了就用上次的 session RESUME（失敗才重新 IDENTIFY）。
 */

const Op = {
  DISPATCH: 0,
  HEARTBEAT: 1,
  IDENTIFY: 2,
  RESUME: 6,
  RECONNECT: 7,
  INVALID_SESSION: 9,
  HELLO: 10,
  HEARTBEAT_ACK: 11,
} as const;

// 這些關閉代碼代表設定有問題（Token 錯誤、intents 不合法等），重連也沒用
const FATAL_CLOSE_CODES = new Set([4004, 4010, 4011, 4012, 4013, 4014]);
// 這些代表 session 已失效，下次要重新 IDENTIFY
const RESET_SESSION_CODES = new Set([4007, 4009]);

interface Session {
  sessionId: string | null;
  resumeUrl: string | null;
  seq: number | null;
}

interface GatewayPayload {
  op: number;
  d: unknown;
  s: number | null;
  t: string | null;
}

export class GatewayPresence extends DurableObject<Env> {
  private ws: WebSocket | null = null;
  private connecting = false;
  private heartbeatInterval = 41_250;
  private acked = true;
  private session: Session = { sessionId: null, resumeUrl: null, seq: null };
  private loaded = false;

  private async loadSession() {
    if (this.loaded) return;
    this.session = (await this.ctx.storage.get<Session>("session")) ?? this.session;
    this.loaded = true;
  }

  private async saveSession() {
    await this.ctx.storage.put("session", this.session);
  }

  private async resetSession() {
    this.session = { sessionId: null, resumeUrl: null, seq: null };
    await this.saveSession();
  }

  /** 由排程呼叫：確保有連線，並確保 alarm 有排上 */
  async ensure(): Promise<string> {
    if (!this.env.DISCORD_BOT_TOKEN) return "DISCORD_BOT_TOKEN 未設定，略過上線狀態";
    if (!this.ws && !this.connecting) await this.openGateway();
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + this.heartbeatInterval);
    }
    return this.ws ? "connected" : "connecting";
  }

  async status() {
    await this.loadSession();
    return { connected: !!this.ws, sessionId: this.session.sessionId, seq: this.session.seq };
  }

  async alarm() {
    if (!this.env.DISCORD_BOT_TOKEN) return;
    if (this.ws && this.acked) {
      this.sendHeartbeat();
    } else if (this.ws) {
      // 上一個心跳沒收到 ACK：連線已經死掉，關掉後重連（RESUME）
      this.ws.close(4000, "heartbeat timeout");
      this.ws = null;
      await this.openGateway();
    } else if (!this.connecting) {
      await this.openGateway();
    }
    await this.ctx.storage.setAlarm(Date.now() + this.heartbeatInterval);
  }

  private sendHeartbeat() {
    this.acked = false;
    this.send({ op: Op.HEARTBEAT, d: this.session.seq });
  }

  private send(payload: unknown) {
    try {
      this.ws?.send(JSON.stringify(payload));
    } catch (e) {
      console.error("gateway send failed", e);
    }
  }

  private async openGateway() {
    this.connecting = true;
    try {
      await this.loadSession();
      const base = this.session.resumeUrl || this.env.DISCORD_GATEWAY_URL || "wss://gateway.discord.gg";
      // Workers 的 fetch 只接受 http(s)，WebSocket 用 Upgrade header 建立
      const url = `${base.replace(/^ws/, "http").replace(/\/$/, "")}/?v=10&encoding=json`;
      const resp = await fetch(url, { headers: { Upgrade: "websocket" } });
      const ws = resp.webSocket;
      if (!ws) throw new Error(`gateway upgrade failed: HTTP ${resp.status}`);
      ws.accept();
      this.ws = ws;
      this.acked = true;

      ws.addEventListener("message", (event) => {
        this.onMessage(JSON.parse(String(event.data)) as GatewayPayload).catch((e) =>
          console.error("gateway message failed", e),
        );
      });
      ws.addEventListener("close", (event) => {
        if (this.ws === ws) this.ws = null;
        this.onClose(event.code, event.reason).catch((e) => console.error("gateway close failed", e));
      });
      ws.addEventListener("error", () => {
        if (this.ws === ws) this.ws = null;
      });
    } catch (e) {
      console.error("gateway connect failed", e);
      this.ws = null;
      // RESUME 網址失效時，下次改用預設網址重新 IDENTIFY
      if (this.session.resumeUrl) await this.resetSession();
    } finally {
      this.connecting = false;
    }
  }

  private async onClose(code: number, reason: string) {
    console.log(`gateway closed: ${code} ${reason}`);
    if (FATAL_CLOSE_CODES.has(code)) {
      // 設定錯誤：不再自動重連，等下次排程（每 10 分鐘）再試
      await this.resetSession();
      await this.ctx.storage.deleteAlarm();
    } else if (RESET_SESSION_CODES.has(code)) {
      await this.resetSession();
    }
  }

  private async onMessage(p: GatewayPayload) {
    if (p.s !== null && p.s !== undefined) this.session.seq = p.s;

    switch (p.op) {
      case Op.HELLO: {
        this.heartbeatInterval = (p.d as { heartbeat_interval: number }).heartbeat_interval;
        const token = this.env.DISCORD_BOT_TOKEN;
        if (this.session.sessionId) {
          this.send({
            op: Op.RESUME,
            d: { token, session_id: this.session.sessionId, seq: this.session.seq },
          });
        } else {
          this.send({
            op: Op.IDENTIFY,
            d: {
              token,
              intents: 0,
              properties: { os: "linux", browser: "lybot", device: "lybot" },
              presence: {
                status: "online",
                since: null,
                afk: false,
                activities: [{ name: "立法院資料", type: 3 }], // 「正在觀看 立法院資料」
              },
            },
          });
        }
        // 依 Discord 規定，第一個心跳在隨機延遲後送出
        await this.ctx.storage.setAlarm(Date.now() + Math.floor(this.heartbeatInterval * Math.random()));
        break;
      }
      case Op.HEARTBEAT_ACK:
        this.acked = true;
        break;
      case Op.HEARTBEAT:
        this.sendHeartbeat();
        break;
      case Op.DISPATCH:
        if (p.t === "READY") {
          const d = p.d as { session_id: string; resume_gateway_url: string };
          this.session.sessionId = d.session_id;
          this.session.resumeUrl = d.resume_gateway_url;
          await this.saveSession();
          console.log("gateway READY");
        } else if (p.t === "RESUMED") {
          await this.saveSession();
          console.log("gateway RESUMED");
        }
        break;
      case Op.RECONNECT:
        this.ws?.close(4000, "reconnect requested");
        this.ws = null;
        await this.openGateway();
        break;
      case Op.INVALID_SESSION:
        if (!p.d) await this.resetSession();
        this.ws?.close(4000, "invalid session");
        this.ws = null;
        // Discord 建議等 1～5 秒再重連
        await this.ctx.storage.setAlarm(Date.now() + 1000 + Math.floor(Math.random() * 4000));
        break;
    }
  }
}

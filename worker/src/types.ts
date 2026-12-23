export interface Env {
  DB: D1Database;
  /** 維持 Gateway 連線、讓機器人顯示上線的 Durable Object */
  GATEWAY: DurableObjectNamespace<import("./gateway").GatewayPresence>;
  /** Discord Bot Token（Secret，選填）：有設定才會連 Gateway 顯示上線 */
  DISCORD_BOT_TOKEN?: string;
  /** 測試用：覆寫 Gateway 位址 */
  DISCORD_GATEWAY_URL?: string;
  /** Discord 應用程式的 Public Key（Developer Portal → General Information） */
  DISCORD_PUBLIC_KEY: string;
  /** 歐噴 data.openfun.tw 的 API Token（Secret，選填但強烈建議設定） */
  LY_API_TOKEN?: string;
  /** 現任屆期；名冊資料出現更新一屆時會自動以較大者為準 */
  CURRENT_TERM?: string;
  /** 測試用：覆寫 API 位址 */
  LY_API_BASE?: string;
  DISCORD_API_BASE?: string;
}

export interface Legislator {
  name: string;
  term: number | null;
  party: string;
  areaName: string;
  committee: unknown;
  picUrl: string | null;
  resigned: boolean;
}

export interface Committee {
  code: number;
  name: string;
  /** 國會改革前的舊委員會 */
  old: boolean;
}

export interface EmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface Embed {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  fields?: EmbedField[];
  thumbnail?: { url: string };
  footer?: { text: string };
}

export interface MessageBody {
  content?: string;
  embeds?: Embed[];
  components?: unknown[];
  flags?: number;
}

export interface CommandOption {
  name: string;
  type: number;
  value?: string | number | boolean;
  focused?: boolean;
  options?: CommandOption[];
}

export interface Interaction {
  type: number;
  id: string;
  application_id: string;
  token: string;
  data?: {
    name?: string;
    options?: CommandOption[];
    custom_id?: string;
  };
  member?: { user: { id: string; username: string } };
  user?: { id: string; username: string };
}

export const COLORS = {
  teal: 0x1abc9c,
  purple: 0x9b59b6,
  blue: 0x3498db,
  green: 0x2ecc71,
  gold: 0xf1c40f,
};

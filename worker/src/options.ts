import type { CommandOption, Interaction, MessageBody } from "./types";

export interface ParsedOptions {
  subcommand?: string;
  options: CommandOption[];
  get(name: string): string | undefined;
  focused(): CommandOption | undefined;
}

/** 攤平 slash command 的參數；有子指令（例如 /立委 黨籍）時取子指令底下的參數 */
export function parseOptions(interaction: Interaction): ParsedOptions {
  let options = interaction.data?.options ?? [];
  let subcommand: string | undefined;
  if (options[0]?.type === 1) {
    subcommand = options[0].name;
    options = options[0].options ?? [];
  }
  return {
    subcommand,
    options,
    get(name) {
      const v = options.find((o) => o.name === name)?.value;
      return v === undefined || v === null ? undefined : String(v);
    },
    focused() {
      return options.find((o) => o.focused);
    },
  };
}

/** 指令處理結果：立即回覆（通常是錯誤提示），或先回「思考中」再於背景完成 */
export type CommandResult =
  | { reply: MessageBody | string; ephemeral?: boolean }
  | { defer: () => Promise<MessageBody | string> };

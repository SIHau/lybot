import { queryBills } from "./commands/bills";
import { districtAutocomplete, queryDistrict } from "./commands/district";
import { committeeAutocomplete, queryIvod } from "./commands/ivod";
import { partyAutocomplete, queryByName, queryByParty } from "./commands/legislator";
import { refreshSnapshot } from "./data";
import {
  InteractionType,
  ResponseType,
  editOriginal,
  interactionUser,
  json,
  reply,
  verifyRequest,
} from "./discord";
import { LyApiError } from "./lyapi";
import { type CommandResult, parseOptions } from "./options";
import type { Env, Interaction } from "./types";
import { handlePageButton } from "./views";

export { GatewayPresence } from "./gateway";

function gatewayStub(env: Env) {
  return env.GATEWAY.get(env.GATEWAY.idFromName("presence"));
}

async function runCommand(env: Env, interaction: Interaction): Promise<CommandResult> {
  const opts = parseOptions(interaction);
  const user = interactionUser(interaction);
  switch (interaction.data?.name) {
    case "立委":
      return opts.subcommand === "黨籍" ? queryByParty(env, opts) : queryByName(env, opts);
    case "選區":
      return queryDistrict(opts);
    case "提案":
      return queryBills(env, opts, user);
    case "議事錄影":
      return queryIvod(env, opts, user);
    default:
      return { reply: "❌ 未知的指令", ephemeral: true };
  }
}

async function autocomplete(env: Env, interaction: Interaction) {
  const opts = parseOptions(interaction);
  switch (interaction.data?.name) {
    case "立委":
      return partyAutocomplete(env, opts);
    case "選區":
      return districtAutocomplete(opts);
    case "議事錄影":
      return committeeAutocomplete(env, opts);
    default:
      return [];
  }
}

async function handleInteraction(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const body = await verifyRequest(request, env.DISCORD_PUBLIC_KEY);
  if (body === null) return new Response("Bad request signature", { status: 401 });
  const interaction = JSON.parse(body) as Interaction;

  switch (interaction.type) {
    case InteractionType.PING:
      return json({ type: ResponseType.PONG });

    case InteractionType.AUTOCOMPLETE: {
      let choices: unknown[] = [];
      try {
        choices = await autocomplete(env, interaction);
      } catch (e) {
        console.error("autocomplete failed", e);
      }
      return json({ type: ResponseType.AUTOCOMPLETE_RESULT, data: { choices } });
    }

    case InteractionType.COMPONENT: {
      const customId = interaction.data?.custom_id ?? "";
      if (customId.startsWith("pg:")) return handlePageButton(env, customId);
      return reply("❌ 未知的按鈕", true);
    }

    case InteractionType.COMMAND: {
      let result: CommandResult;
      try {
        result = await runCommand(env, interaction);
      } catch (e) {
        console.error("command failed", e);
        return reply(`❌ 發生錯誤：${(e as Error).message}`, true);
      }
      if ("reply" in result) return reply(result.reply, result.ephemeral);

      // Discord 要求 3 秒內回應：先回「思考中」，查詢完成後再編輯訊息
      const work = result.defer;
      ctx.waitUntil(
        (async () => {
          try {
            await editOriginal(env, interaction, await work());
          } catch (e) {
            console.error("deferred command failed", e);
            const msg = e instanceof LyApiError ? e.message : `${(e as Error).name} - ${(e as Error).message}`;
            await editOriginal(env, interaction, `❌ 查詢失敗：${msg}`);
          }
        })(),
      );
      return json({ type: ResponseType.DEFERRED_MESSAGE });
    }
  }
  return new Response("Unknown interaction type", { status: 400 });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && (url.pathname === "/" || url.pathname === "/interactions")) {
      return handleInteraction(request, env, ctx);
    }
    if (request.method === "GET" && url.pathname === "/") {
      return new Response("lybot is running. Set this URL as the Discord Interactions Endpoint.");
    }
    return new Response("Not found", { status: 404 });
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      refreshSnapshot(env).then((log) => {
        if (log.length) console.log("snapshot refresh:", log.join("; "));
      }),
    );
    // 確認 Gateway 連線還在（斷線或 Durable Object 被回收時重新連上）
    ctx.waitUntil(
      gatewayStub(env)
        .ensure()
        .catch((e) => console.error("gateway ensure failed", e)),
    );
  },
} satisfies ExportedHandler<Env>;

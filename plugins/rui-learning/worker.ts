import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { Brain } from "./contract.ts";
import { learningPlugin } from "./plugin.ts";

/**
 * 课堂/定课/支线会话的 prompt 注入：Brain 按会话身份返回阶段上下文
 * （定课指令 / 本节讲义与综合任务 / 支线所带讲义）。找不到身份（普通会话）返回空。
 */
export default defineFacet((host) => {
  contribute(host, learningPlugin.id("prompt"), (self) => {
    const settings = self.registry(SessionSettings);
    self.contribute(HarnessPlugins, [
      defineExtension({
        name: learningPlugin.id("identity"),
        sections: [
          section("rui_learning", async ({ conversationId }, context) => {
            try {
              const now = settings.value;
              const conversation = conversationKey(conversationId);
              if (!now?.known || now.ended || now.main !== conversation) return undefined;
              const text = await chord(
                async (ctx) => (await ctx.get(Brain, {})).render({ conversation }, ctx),
                context,
              );
              return text || undefined;
            } catch {
              // 抛错会让 Durable 在权限丢失后复用上一份 section；返回空更安全。
              return undefined;
            }
          }),
        ],
      }),
    ]);
  });
});

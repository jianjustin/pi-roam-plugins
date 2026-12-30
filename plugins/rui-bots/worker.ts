import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { Brain } from "./contract.ts";
import { botsPlugin } from "./plugin.ts";

export default defineFacet((host) => {
  contribute(host, botsPlugin.id("prompt"), (self) => {
    const settings = self.registry(SessionSettings);
    self.contribute(HarnessPlugins, [
      defineExtension({
        name: botsPlugin.id("identity"),
        sections: [
          section("rui_bot", async ({ conversationId }, context) => {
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
              // Throwing would cause Durable to reuse the previous section after permission loss.
              return undefined;
            }
          }),
        ],
      }),
    ]);
  });
});

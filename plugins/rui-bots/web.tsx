import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { botsPlugin } from "./plugin.ts";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { StartSlot, ScopeLabel } from "./start.tsx";
import { messages } from "./messages.ts";
import { BotRail } from "./rail.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  composerPart(self, { part: botsPlugin.id("start"), slot: "below", component: StartSlot });
  composerPart(self, { part: botsPlugin.id("scope"), slot: "footer", component: ScopeLabel });
  self.contribute(CodingRailSections, [
    { slot: "body", part: botsPlugin.id("rail"), order: 20, component: BotRail },
  ]);
});

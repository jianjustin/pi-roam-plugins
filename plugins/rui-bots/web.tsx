import { defineFacet } from "@earendil-works/pi-roam/v1";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { botsPlugin } from "./plugin.ts";
import { BotRail } from "./rail.tsx";

export default defineFacet((_host, self) => {
  self.contribute(CodingRailSections, [
    { slot: "body", part: botsPlugin.id("rail"), order: 20, component: BotRail },
  ]);
});

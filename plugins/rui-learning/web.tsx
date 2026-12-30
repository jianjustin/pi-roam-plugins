import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, MenuBookIcon } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { Tile } from "./app.tsx";
import { LearningApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { learningPlugin } from "./plugin.ts";
import { LearningAppView } from "./app.tsx";
import { learningRoute } from "./route.ts";

/** 页面 facet：Learning 应用（与 Coding 并列）+ Home 的 tile。 */
export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  appView(self, {
    id: LearningApp,
    title: messages.message("home"),
    icon: MenuBookIcon,
    component: LearningAppView,
    route: learningRoute,
  });
  homePart(self, { slot: "tile", part: learningPlugin.id("tile"), component: Tile });
});

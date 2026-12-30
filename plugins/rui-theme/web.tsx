import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { componentOf, Components, PiSettings } from "@earendil-works/pi-roam/v1/web";
import { RailView } from "@earendil-works/pi-roam/v1/web/coding";
import { TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { RuiTitleBar } from "./title-bar.tsx";
import { ProjectRail } from "./rail.tsx";
import { ArchiveSetting } from "./archive-view.tsx";
import { messages } from "./messages.ts";
import { ruiTheme } from "./plugin.ts";
import "./look.module.css";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  self.contribute(PiSettings, [
    { slot: "this-pi", part: ruiTheme.id("archive"), order: 9, component: ArchiveSetting },
  ]);
  self.contribute(Components, [
    componentOf(RailView, ProjectRail, { replaces: true }),
    componentOf(TitleBarView, RuiTitleBar, { replaces: true }),
  ]);
});

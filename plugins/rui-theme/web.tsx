import { defineFacet } from "@earendil-works/pi-roam/v1";
import { componentOf, Components } from "@earendil-works/pi-roam/v1/web";
import { RailView } from "@earendil-works/pi-roam/v1/web/coding";
import { TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { RuiTitleBar } from "./title-bar.tsx";
import { ProjectRail } from "./rail.tsx";
import "./look.module.css";

export default defineFacet((_host, self) => {
  self.contribute(Components, [
    componentOf(RailView, ProjectRail, { replaces: true }),
    componentOf(TitleBarView, RuiTitleBar, { replaces: true }),
  ]);
});

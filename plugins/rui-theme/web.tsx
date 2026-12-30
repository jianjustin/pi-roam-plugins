import { defineFacet } from "@earendil-works/pi-roam/v1";
import { componentOf, Components } from "@earendil-works/pi-roam/v1/web";
import { RailView } from "@earendil-works/pi-roam/v1/web/coding";
import { ProjectRail } from "./rail.tsx";
import "./look.module.css";

export default defineFacet((_host, self) => {
  self.contribute(Components, [componentOf(RailView, ProjectRail, { replaces: true })]);
});

import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { plugin, useMe, usePageSlot, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useId, useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { archiveControls, archiveRoute } from "./archive.ts";
import { ruiTheme } from "./plugin.ts";

// Only ids cross the page boundary. The native section keeps its rail model and permission context.
const web = plugin(ruiTheme.name);
const target = web.pageSlot<string | null>("archive-target", { initial: null });
export const memberArchive = web.pageSlot<string | null>("member-archive", { initial: null });

export function ArchiveTarget({ slot }: { slot: "settings" | "more" }) {
  const id = useId();
  const [, set] = usePageSlot(target, slot);
  useLayoutEffect(() => {
    set(id);
    return () => set((current) => (current === id ? null : current));
  }, [id, set]);
  return <div id={id} data-rui-archive={slot} />;
}

export function ArchiveSetting() {
  return (
    <li data-rui-archive-setting="">
      <ArchiveTarget slot="settings" />
    </li>
  );
}

export function useArchiveControls(rail: RefObject<HTMLElement | null>) {
  const [controls, setControls] = useState({ settings: false, more: false });
  useLayoutEffect(() => {
    const scope = rail.current?.closest("[data-coding-sidebar], [data-coding-drawer-kept]");
    if (!scope) return;
    const measure = () => {
      const next = archiveControls(scope);
      setControls((old) => (old.settings === next.settings && old.more === next.more ? old : next));
    };
    const observer = new MutationObserver(measure);
    observer.observe(scope, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-coding-pi-settings", "data-rui-more", "disabled", "aria-disabled", "hidden"],
    });
    measure();
    return () => observer.disconnect();
  }, [rail]);
  return controls;
}

type PlacementProps = { model: RailModel; controls: ReturnType<typeof archiveControls>; children: ReactNode };
export function ArchivePlacement({ model, controls, children }: PlacementProps) {
  const me = useMe();
  const pi = useWorkspace(PI_WORKSPACE, ["info"]);
  const [, offer] = usePageSlot(memberArchive);
  const info = pi.kind === "ready" ? pi.held.data.info : undefined;
  const route = archiveRoute({
    owner: me?.kind === "person" && me.owner,
    global: model.root === info?.workspace,
    settings: info?.present === true && controls.settings,
    more: controls.more,
  });
  const [id] = usePageSlot(target, route);
  const [mount, setMount] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (route !== "more") return;
    offer(model.root);
    return () => offer(null);
  }, [route, model.root, offer]);
  useLayoutEffect(() => setMount(id ? document.getElementById(id) : null), [id]);
  if (route === "rail") return children;
  return mount && mount.id === id ? createPortal(children, mount) : null;
}

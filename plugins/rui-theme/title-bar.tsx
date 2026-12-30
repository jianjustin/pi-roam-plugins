import { IconButton } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
  Menu,
  MoreHorizIcon,
  PersonIcon,
  homePath,
  useLinkHref,
  useLocate,
  useMe,
  useNames,
  usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { PluginsApp, type TitleBarViewProps } from "@earendil-works/pi-roam/v1/web/chrome";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { windowLayout } from "./window-layout.ts";

function More() {
  const popup = usePopup();
  const href = useLinkHref();
  const me = useMe();
  return (
    <Menu.Root popup={popup}>
      <Menu.Trigger render={<IconButton aria-label="更多导航" density="compact" data-rui-more="" />}>
        <MoreHorizIcon />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="end" sideOffset={6}>
          <Menu.Popup data-rui-menu="">
            <Menu.LinkItem href={href(homePath([]))}>主页</Menu.LinkItem>
            {me?.kind === "person" && me.owner && (
              <Menu.LinkItem href={href(homePath([], PluginsApp))}>插件</Menu.LinkItem>
            )}
            <Menu.Separator />
            <Menu.Item onClick={() => history.back()}>后退</Menu.Item>
            <Menu.Item onClick={() => history.forward()}>前进</Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function SessionLabel({ workspace }: { workspace: WorkspaceId }) {
  const place = useLocate({ kind: "workspace", workspace });
  const names = useNames();
  if (place.kind !== "ready" || place.placement !== "workspace") return null;
  const name = names.place(place.row.kind, place.row.name);
  return (
    <span data-rui-label="" title={name}>
      {name}
    </span>
  );
}

type Dock = { foot: HTMLElement; shared: boolean; tabs: HTMLElement | null; session?: string | undefined };
const railSelector = '[data-coding-app="desktop"] > aside[data-coding-sidebar]';
const footSelector = "[data-coding-rail-foot]";

/** The chrome and Coding mount independently. Observe structural changes, never the transcript text. */
function useDock(form: TitleBarViewProps["form"], items: number) {
  const probe = useRef<HTMLSpanElement>(null);
  const [dock, setDock] = useState<Dock | null>(null);
  useLayoutEffect(() => {
    const marker = probe.current;
    const frame = marker?.closest<HTMLElement>('[data-frame="app"]');
    if (!marker || !frame || form === "phone") {
      setDock(null);
      return;
    }
    const style = frame.style;
    let sidebar: HTMLElement | null = null;
    const anchors = `${footSelector}, [data-pane-tabs]`;
    function measure() {
      const foot = sidebar?.querySelector<HTMLElement>(footSelector);
      if (!sidebar || !foot || !marker) {
        style.removeProperty("--rui-tab-inset");
        return setDock(null);
      }
      const box = sidebar.getBoundingClientRect();
      const layout = windowLayout({
        form,
        items,
        left: box.left,
        rail: box.width,
        expanded: !sidebar.hasAttribute("data-collapsed") && box.height > 0,
        viewport: window.innerWidth,
        area: marker.getBoundingClientRect(),
      });
      const shared = typeof layout === "object";
      if (shared && layout.inset > 0) style.setProperty("--rui-tab-inset", `${layout.inset}px`);
      else style.removeProperty("--rui-tab-inset");
      const tabs =
        sidebar.parentElement?.querySelector<HTMLElement>(
          'main [data-coding-session] [data-pane-tabs][data-pane-solo="transcript"]',
        ) ?? null;
      const session = tabs?.closest<HTMLElement>("[data-coding-session]")?.dataset.codingSession;
      setDock((previous) => {
        if (layout === "native") return null;
        return previous?.foot === foot &&
          previous.shared === shared &&
          previous.tabs === tabs &&
          previous.session === session
          ? previous
          : { foot, shared, tabs, session };
      });
    }
    const resize = new ResizeObserver(measure);
    const state = new MutationObserver(measure);
    state.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    resize.observe(marker);
    function locate() {
      const next = frame?.querySelector<HTMLElement>(railSelector) ?? null;
      if (next !== sidebar) {
        if (sidebar) resize.unobserve(sidebar);
        sidebar = next;
        if (sidebar) resize.observe(sidebar);
      }
      measure();
    }
    const structure = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") return locate();
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node instanceof Element && (node.matches(anchors) || node.querySelector(anchors))) return locate();
        }
      }
    });
    structure.observe(frame, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-collapsed", "data-coding-app", "data-pane-solo", "data-coding-session"],
    });
    window.addEventListener("resize", measure);
    locate();
    return () => {
      window.removeEventListener("resize", measure);
      structure.disconnect();
      state.disconnect();
      resize.disconnect();
      style.removeProperty("--rui-tab-inset");
    };
  }, [form, items]);
  return { probe, dock };
}

export function RuiTitleBar(props: TitleBarViewProps) {
  const { probe, dock } = useDock(props.form, props.items.length);
  const { BuiltIn, plugins, account, connection } = props;
  return (
    <>
      <span aria-hidden="true" data-rui-window={dock?.shared ? "shared" : "separate"} ref={probe} />
      <BuiltIn
        {...props}
        plugins={dock ? null : plugins}
        connection={dock ? null : connection}
        account={dock ? null : account}
      />
      {dock?.tabs &&
        dock.session &&
        createPortal(<SessionLabel workspace={dock.session as WorkspaceId} />, dock.tabs)}
      {dock &&
        createPortal(
          <>
            <div data-rui-status="">
              {connection}
              {plugins}
            </div>
            <div data-rui-account="" title="账户设置">
              {account}
              <span aria-hidden="true"><PersonIcon /></span>
            </div>
            <More />
          </>,
          dock.foot,
        )}
    </>
  );
}

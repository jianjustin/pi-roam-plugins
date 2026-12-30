import { SideNavigation } from "@earendil-works/elanor-react";
import { namedContext } from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useMemo, useState, type ReactNode } from "react";
import { SessionItem, ShownBots } from "./project-tree.tsx";
import styles from "./rail.module.css";

type RowProps = {
  row: Extract<RailRow, { kind: "workspace" }>;
  model: RailModel;
  botExpanded?: boolean | undefined;
};
function BotRow(props: RowProps) {
  return (
    <SideNavigation.Root>
      <SideNavigation.List className={styles.rows}>
        <SessionItem {...props} />
      </SideNavigation.List>
    </SideNavigation.Root>
  );
}
// Optional, per-rail bridge. No dependency on a running Bots plugin.
const Bridge = namedContext<{ Row: typeof BotRow; register: (id: string) => () => void } | undefined>(
  "rui.theme.bot-rows",
  undefined,
);
export function BotRows({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const bridge = useMemo(
    () => ({
      Row: BotRow,
      register: (id: string) => {
        setIds((old) => new Set(old).add(id));
        return () =>
          setIds((old) => {
            const next = new Set(old);
            next.delete(id);
            return next;
          });
      },
    }),
    [],
  );
  return (
    <Bridge.Provider value={bridge}>
      <ShownBots.Provider value={ids}>{children}</ShownBots.Provider>
    </Bridge.Provider>
  );
}

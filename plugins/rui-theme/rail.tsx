import { AddThing, useMessageText } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useState } from "react";
import { BotRows } from "./bot-bridge.tsx";
import { ProjectTree } from "./project-tree.tsx";
import styles from "./rail.module.css";

const PLACES = "pi.coding.places";

export function ProjectRail({ model }: { readonly model: RailModel }) {
  const messageText = useMessageText();
  const facts = model.source.useFacts(model.root);
  const canAdd = model.offersAny(facts.kind === "ready" ? facts.value : undefined);
  const [adding, setAdding] = useState(false);
  const close = () => setAdding(false);

  return (
    <BotRows>
      <nav aria-label="工作区与会话" className={styles.rail} data-rui-project-rail="">
        <div className={styles.actions}>
          {canAdd && (
            <button className={styles.newButton} onClick={() => setAdding(true)} type="button">
              <span aria-hidden="true">＋</span> 新建
            </button>
          )}
          {model.sections
            .filter((section) => section.slot === "header")
            .map(({ part, component: Section }) => (
              <Section key={part} model={model} root={model.root} />
            ))}
        </div>
        {model.sections
          .filter((section) => section.slot === "body")
          .map(({ part, title, component: Section }) => (
            <section className={styles.section} key={part}>
              {part === PLACES && model.thingsShown !== "all" ? (
                <ProjectTree model={model} workspace={model.root} path={model.rootPath} />
              ) : (
                <>
                  {title && <h3 className={styles.heading}>{messageText(title)}</h3>}
                  <Section model={model} root={model.root} />
                </>
              )}
            </section>
          ))}
        {adding && <AddThing workspace={model.root} opens onAdded={close} onClose={close} />}
      </nav>
    </BotRows>
  );
}

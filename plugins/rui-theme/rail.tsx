import { AddThing, useMessages, useMessageText } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useRef, useState } from "react";
import { isNativeArchive } from "./archive.ts";
import { ArchivePlacement, useArchiveControls } from "./archive-view.tsx";
import { messages } from "./messages.ts";
import { BotRows } from "./bot-bridge.tsx";
import { ProjectTree } from "./project-tree.tsx";
import styles from "./rail.module.css";

const PLACES = "pi.coding.places";

export function ProjectRail({ model }: { readonly model: RailModel }) {
  const { t } = useMessages(messages);
  const messageText = useMessageText();
  const rail = useRef<HTMLElement>(null);
  const controls = useArchiveControls(rail);
  const facts = model.source.useFacts(model.root);
  const canAdd = model.offersAny(facts.kind === "ready" ? facts.value : undefined);
  const [adding, setAdding] = useState(false);
  const close = () => setAdding(false);

  return (
    <BotRows>
      <nav ref={rail} aria-label={t("rail")} className={styles.rail} data-rui-project-rail="">
        <div className={styles.actions}>
          {canAdd && (
            <button className={styles.newButton} onClick={() => setAdding(true)} type="button">
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M11 16l-4 1 1-4L18 3a2 2 0 0 1 3 3Z" />
              </svg>
              {t("create")}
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
          .map(({ part, title, component: Section }) =>
            isNativeArchive(part) ? (
              <ArchivePlacement model={model} controls={controls} key={part}>
                <Section model={model} root={model.root} />
              </ArchivePlacement>
            ) : (
              <section className={styles.section} key={part}>
                {part === PLACES && model.thingsShown !== "all" ? (
                  <ProjectTree
                    model={model}
                    workspace={model.root}
                    path={model.rootPath}
                    add={canAdd ? () => setAdding(true) : undefined}
                  />
                ) : (
                  <>
                    {title && <h3 className={styles.heading}>{messageText(title)}</h3>}
                    <Section model={model} root={model.root} />
                  </>
                )}
              </section>
            ),
          )}
        {adding && <AddThing workspace={model.root} opens onAdded={close} onClose={close} />}
      </nav>
    </BotRows>
  );
}

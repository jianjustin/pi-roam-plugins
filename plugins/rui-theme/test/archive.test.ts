import test from "node:test";
import assert from "node:assert/strict";
import { archiveControls, archiveRoute, isNativeArchive } from "../archive.ts";

test("only mounted settings and more controls can replace the native archive", () => {
  const buttons = new Set<string>();
  const scope = { querySelector: (selector: string) => (buttons.has(selector.split(":")[0]!) ? {} : null) };
  const route = () => archiveRoute({ owner: true, global: true, ...archiveControls(scope) });
  assert.equal(route(), "rail");
  buttons.add("[data-coding-pi-settings]");
  assert.equal(route(), "settings"); // drawer and collapsed rail have a gear without More
  buttons.add("[data-rui-more]");
  assert.equal(route(), "settings");
  buttons.delete("[data-coding-pi-settings]");
  assert.equal(route(), "more");
  buttons.clear();
  assert.equal(route(), "rail");
});

test("route the native archive only when its alternative is reachable", () => {
  const owner = { owner: true, global: true, settings: true, more: true };
  assert.equal(archiveRoute(owner), "settings");
  assert.equal(archiveRoute({ ...owner, more: false }), "settings");
  assert.equal(archiveRoute({ ...owner, owner: false }), "more");
  assert.equal(archiveRoute({ ...owner, global: false }), "more");
  assert.equal(archiveRoute({ ...owner, settings: false }), "more");
  assert.equal(archiveRoute({ ...owner, settings: false, more: false }), "rail");
  assert.equal(archiveRoute({ ...owner, more: false, owner: false }), "rail");
});

test("leave other sections and third-party archive contributions alone", () => {
  assert.equal(isNativeArchive("pi.coding.archive-section"), true);
  for (const part of ["pi.coding.places", "rui.bots.rail", "other.archive-section"]) {
    assert.equal(isNativeArchive(part), false);
  }
});

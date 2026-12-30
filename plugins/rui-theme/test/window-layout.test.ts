import assert from "node:assert/strict";
import test from "node:test";
import { windowLayout } from "../window-layout.ts";

const mac = {
  form: "desktop",
  expanded: true,
  items: 0,
  left: 0,
  rail: 320,
  viewport: 1456,
  area: { x: 282, y: 0, width: 1174, height: 52 },
} as const;

test("desktop Coding moves the account but only shares a row inside the reported safe span", () => {
  assert.equal(windowLayout(mac), "shared");
  assert.equal(windowLayout({ ...mac, form: "row", area: null }), "foot");
  assert.equal(windowLayout({ ...mac, items: 1 }), "foot");
  assert.equal(windowLayout({ ...mac, rail: 266 }), "foot");
  assert.equal(windowLayout({ ...mac, left: 1136 }), "foot");
});

test("missing geometry, full screen, caption controls and invalid spans fail closed", () => {
  assert.equal(windowLayout({ ...mac, area: null }), "foot");
  for (const partial of [
    { height: 0 },
    { height: 95 },
    { height: NaN },
    { width: 0 },
    { width: 1050 },
    { x: -1 },
    { x: 0 },
    { x: 380 },
    { y: 12 },
    { width: 1300 },
  ]) {
    assert.equal(windowLayout({ ...mac, area: { ...mac.area, ...partial } }), "foot");
  }
});

test("phone, collapsed, missing or very small rail keeps native controls", () => {
  assert.equal(windowLayout({ ...mac, form: "phone" }), "native");
  assert.equal(windowLayout({ ...mac, expanded: false }), "native");
  for (const rail of [0, 96, NaN]) assert.equal(windowLayout({ ...mac, rail }), "native");
});

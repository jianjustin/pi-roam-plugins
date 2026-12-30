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
  assert.deepEqual(windowLayout(mac), { inset: 0 });
  assert.equal(windowLayout({ ...mac, form: "row", area: null }), "foot");
  assert.equal(windowLayout({ ...mac, items: 1 }), "foot");
  assert.deepEqual(windowLayout({ ...mac, rail: 266 }), { inset: 24 });
  assert.equal(windowLayout({ ...mac, left: 1136 }), "foot");
});

test("saved rail widths clear the Mac controls without forcing a second row", () => {
  const area = { ...mac.area, x: 324, width: 1132 };
  for (const [rail, inset] of [[240, 92], [304, 28], [319, 13], [331.5, 0.5], [332, 0], [380, 0]] as const) {
    assert.deepEqual(windowLayout({ ...mac, area, rail }), { inset });
  }
});

test("the minimum tab span is measured after clearing both the rail and controls", () => {
  const measure = (viewport: number, rail: number) =>
    windowLayout({ ...mac, viewport, rail, area: { ...mac.area, x: 324, width: viewport - 324 } });
  assert.equal(measure(691, 319), "foot");
  assert.deepEqual(measure(692, 319), { inset: 13 });
  assert.equal(measure(739, 380), "foot");
  assert.deepEqual(measure(740, 380), { inset: 0 });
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

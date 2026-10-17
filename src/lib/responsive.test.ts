import assert from "node:assert/strict";
import test from "node:test";

import { frameWidth, responsiveMetrics } from "./responsive.ts";

const phones = [
  { name: "very small", width: 320, height: 568, top: 20, bottom: 0 },
  { name: "budget", width: 360, height: 800, top: 24, bottom: 16 },
  { name: "se", width: 375, height: 667, top: 20, bottom: 0 },
  { name: "base", width: 390, height: 844, top: 47, bottom: 34 },
  { name: "pro", width: 393, height: 852, top: 59, bottom: 34 },
  { name: "max", width: 430, height: 932, top: 59, bottom: 34 },
  { name: "ultra", width: 412, height: 915, top: 32, bottom: 24 },
  { name: "fold open", width: 673, height: 841, top: 24, bottom: 16 },
  { name: "tablet", width: 1024, height: 1366, top: 24, bottom: 20 },
];

test("boards stay square, inside the screen, and capped on large devices", () => {
  for (const phone of phones) {
    const layout = responsiveMetrics(phone.width, phone.height, { top: phone.top, bottom: phone.bottom });
    assert.ok(layout.boardSize <= phone.width - layout.gutter * 2, phone.name);
    assert.ok(layout.boardSize <= phone.height, phone.name);
    assert.ok(layout.boardSize >= 96, phone.name);
    if (phone.width >= 600) assert.ok(layout.boardSize <= 520, phone.name);
    if (phone.width < 600) assert.ok(layout.boardSize <= 480, phone.name);
    assert.equal(layout.landscape, phone.width > phone.height);
  }
});

test("breakpoints match small phones and tablets", () => {
  assert.equal(responsiveMetrics(359, 700).isSmall, true);
  assert.equal(responsiveMetrics(360, 800).isSmall, false);
  assert.equal(responsiveMetrics(599, 900).isTablet, false);
  assert.equal(responsiveMetrics(600, 960).isTablet, true);
  const small = responsiveMetrics(320, 568);
  const tablet = responsiveMetrics(1024, 1366);
  assert.ok(small.scale < tablet.scale);
  assert.ok(small.fontSize.hero < tablet.fontSize.hero);
  assert.ok(small.space.medium <= tablet.space.medium);
  assert.equal(frameWidth(small), null);
  assert.equal(frameWidth(tablet), tablet.contentWidth);
});

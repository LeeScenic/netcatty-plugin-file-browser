import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildMosaicTileLayout,
  createImageMosaic,
  IMAGE_MOSAIC_LIMITS,
} from "../src/renderers/imageMosaic.js";
import { makeRgba } from "./helpers/imageFixtures.mjs";
import {
  chromiumSerializedMosaicCss,
  hostStylePolicy,
  hostTreePolicy,
} from "./helpers/hostPolicy.mjs";

const mosaicStylesheet = readFileSync(
  new URL("../src/styles.css", import.meta.url),
  "utf8",
);

function assertHostSafe(mosaic) {
  assert.ok(Array.isArray(mosaic.tiles) && mosaic.tiles.length > 0);
  assert.equal(mosaic.tiles.reduce((total, tile) => total + tile.rows, 0), mosaic.height);
  let expectedStartRow = 0;
  let totalSerializedLength = 0;
  const serializedTiles = [];
  const layoutTiles = buildMosaicTileLayout(mosaic);
  assert.equal(layoutTiles.length, mosaic.tiles.length);
  assert.ok(
    Math.abs(layoutTiles.reduce((total, tile) => total + tile.heightPercent, 0) - 100) < 0.00001,
    "nominal tile heights must add up to the exact image height",
  );
  for (const tile of layoutTiles) {
    assert.equal(tile.startRow, expectedStartRow);
    assert.equal(tile.width, mosaic.width);
    expectedStartRow += tile.rows;
    const expectedTop = (tile.startRow / mosaic.height) * 100;
    const expectedHeight = (tile.rows / mosaic.height) * 100;
    assert.ok(Math.abs(tile.topPercent - expectedTop) < 0.000001);
    assert.ok(Math.abs(tile.heightPercent - expectedHeight) < 0.000001);
    assert.equal(
      tile.style.height,
      `calc(${Number(expectedHeight.toFixed(6))}% + 1px)`,
    );
    assert.equal(tile.style.position, "absolute");
    const css = chromiumSerializedMosaicCss(tile);
    assert.ok(
      css.length <= IMAGE_MOSAIC_LIMITS.maxTileSerializedStyleLength,
      `serialized tile CSS was ${css.length} characters`,
    );
    assert.ok(css.length <= hostTreePolicy.MAX_VALUE);
    assert.doesNotThrow(() => hostStylePolicy.validatePluginInlineStyle(css));
    totalSerializedLength += css.length;
    serializedTiles.push(css);
  }
  assert.ok(
    totalSerializedLength <= IMAGE_MOSAIC_LIMITS.maxTotalSerializedStyleLength,
    `serialized total CSS was ${totalSerializedLength} characters`,
  );
  return { serializedTiles, totalSerializedLength };
}

test("builds bounded CSS gradient pixels while preserving transparency", () => {
  const data = makeRgba(2, 1, (x) => (
    x === 0 ? [255, 0, 0, 255] : [0, 0, 255, 128]
  ));
  const mosaic = createImageMosaic({ width: 2, height: 1, data });

  assert.equal(mosaic.originalWidth, 2);
  assert.equal(mosaic.originalHeight, 1);
  assert.equal(mosaic.width, 2);
  assert.equal(mosaic.height, 1);
  assert.equal(mosaic.tiles.length, 1);
  const [tile] = mosaic.tiles;
  assert.match(tile.style.backgroundImage, /#ff0000/);
  assert.match(tile.style.backgroundImage, /rgba\(0,0,255,0?\.502\)/);
  assert.match(tile.style.backgroundRepeat, /no-repeat/);
  assert.equal(tile.style.backgroundSize, "100% calc(100% + 1px)");
  assert.equal(tile.style.backgroundImage.split("linear-gradient").length - 1, 1);
  const { serializedTiles } = assertHostSafe(mosaic);
  assert.equal((serializedTiles[0].match(/rgb\(255, 0, 0\)/gu) ?? []).length, 2);
  assert.equal((serializedTiles[0].match(/rgba\(0, 0, 255, 0\.502\)/gu) ?? []).length, 2);

  const transparent = makeRgba(1, 1, () => [0, 0, 0, 0]);
  const transparentMosaic = createImageMosaic({ width: 1, height: 1, data: transparent });
  assert.match(transparentMosaic.tiles[0].style.backgroundImage, /rgba\(0,0,0,0\.000\)/);
  assertHostSafe(transparentMosaic);
});

test("tiles repeated horizontal pixels to raise screenshot preview resolution", () => {
  const width = 1440;
  const height = 900;
  const data = makeRgba(width, height, (x, y) => {
    const band = Math.floor(x / 60);
    return [
      (band * 37 + y * 3) & 0xff,
      (band * 17 + Math.floor(y / 6) * 5) & 0xff,
      (band * 71 + y * 7) & 0xff,
      255,
    ];
  });
  const mosaic = createImageMosaic({ width, height, data });
  const { totalSerializedLength } = assertHostSafe(mosaic);

  assert.ok(mosaic.width >= 300, `expected higher width, got ${mosaic.width}`);
  assert.ok(mosaic.height >= 180, `expected higher height, got ${mosaic.height}`);
  assert.ok(mosaic.tiles.length >= 2);
  assert.ok(mosaic.width * mosaic.height > 100 * 100);
  assert.match(mosaic.tiles[0].style.backgroundSize, /^100% calc\(.+ \+ 1px\)$/u);
  assert.ok(totalSerializedLength > 100_000);
});

test("keeps large noisy opaque previews inside tile and total host budgets", () => {
  const width = 1440;
  const height = 900;
  const data = makeRgba(width, height, (x, y) => [
    (x * 37 + y * 13) & 0xff,
    (x * 17 + y * 53) & 0xff,
    (x * 71 + y * 29) & 0xff,
    255,
  ]);
  const mosaic = createImageMosaic({ width, height, data });
  assertHostSafe(mosaic);

  assert.ok(mosaic.width >= 120, `expected at least 120px width, got ${mosaic.width}`);
  assert.ok(mosaic.height >= 70, `expected at least 70px height, got ${mosaic.height}`);
  assert.ok(mosaic.tiles.length > 1);
  assert.ok(mosaic.width * mosaic.height >= 10_000);
});

test("limits noisy translucent previews and preserves finite dimensions", () => {
  const width = 96;
  const height = 72;
  const data = makeRgba(width, height, (x, y) => [
    (x * 37 + y * 13) & 0xff,
    (x * 17 + y * 53) & 0xff,
    (x * 71 + y * 29) & 0xff,
    128 + ((x + y) & 0x7f),
  ]);
  const mosaic = createImageMosaic({ width, height, data });
  assertHostSafe(mosaic);

  assert.ok(mosaic.width >= 80);
  assert.ok(mosaic.height >= 60);
  assert.ok(mosaic.tiles.length >= 1);
});

test("keeps extreme aspect ratios within the serialized style budget", () => {
  const cases = [
    {
      width: 1,
      height: 10_000,
      data: makeRgba(1, 10_000, (x, y) => [x * 37 + y, y * 19, y * 53, y & 0xff]),
    },
    {
      width: 10_000,
      height: 1,
      data: makeRgba(10_000, 1, (x) => [x * 37, x * 19, x * 53, x & 0xff]),
    },
    {
      width: 1,
      height: 1,
      data: makeRgba(1, 1, () => [12, 34, 56, 78]),
    },
  ];
  for (const image of cases) {
    const mosaic = createImageMosaic(image);
    assertHostSafe(mosaic);
    assert.ok(mosaic.width >= 1 && mosaic.width <= IMAGE_MOSAIC_LIMITS.maxTargetEdge);
    assert.ok(mosaic.height >= 1 && mosaic.height <= IMAGE_MOSAIC_LIMITS.maxTargetEdge);
    assert.ok(mosaic.width * mosaic.height <= IMAGE_MOSAIC_LIMITS.maxTargetPixels);
  }
});

test("overlaps absolute mosaic tiles without reducing the image height", () => {
  assert.doesNotThrow(() => hostStylePolicy.validatePluginStylesheet(mosaicStylesheet));
  assert.match(
    mosaicStylesheet,
    /\.nex-image-mosaic-stack\s*\{[^}]*position:\s*relative;[^}]*overflow:\s*hidden;/u,
  );
  assert.match(
    mosaicStylesheet,
    /\.nex-image-mosaic-tile\s*\{[^}]*position:\s*absolute;/u,
  );
  assert.doesNotMatch(
    mosaicStylesheet,
    /\.nex-image-mosaic-tile\s*\{[^}]*margin-(?:top|bottom):\s*-1px/u,
  );
});

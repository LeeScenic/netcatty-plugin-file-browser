import assert from "node:assert/strict";
import test from "node:test";
import { decodeImageBytes } from "../src/renderers/imageDecoder.js";
import {
  makeBmp24,
  makeBmp32,
  makeGif,
  makeJpeg,
  makePng,
  makeRgba,
} from "./helpers/imageFixtures.mjs";

function assertPixels(decoded, expected) {
  assert.equal(decoded.data.length, expected.length);
  assert.deepEqual([...decoded.data], expected);
}

test("decodes 1-bit indexed PNG rows with tRNS alpha", () => {
  const palette = [
    [255, 0, 0],
    [0, 255, 0],
  ];
  const indices = [
    0, 1, 1, 0, 1,
    1, 1, 0, 0, 0,
  ];
  const decoded = decodeImageBytes(makePng({
    width: 5,
    height: 2,
    bitDepth: 1,
    colorType: 3,
    palette,
    transparency: [255, 64],
    pixels: indices,
  }), "image/png");

  assert.equal(decoded.width, 5);
  assert.equal(decoded.height, 2);
  assertPixels(decoded, indices.flatMap((index) => (
    index === 0 ? [255, 0, 0, 255] : [0, 255, 0, 64]
  )));
});

test("decodes 2-bit and 4-bit indexed PNGs with packed row boundaries", () => {
  const palette = Array.from({ length: 16 }, (_, index) => [
    index * 16,
    255 - index * 12,
    (index * 37) & 0xff,
  ]);
  const transparency = Array.from({ length: 8 }, (_, index) => 255 - index * 20);

  const twoBitIndices = [
    0, 1, 2,
    3, 2, 1,
  ];
  const twoBit = decodeImageBytes(makePng({
    width: 3,
    height: 2,
    bitDepth: 2,
    colorType: 3,
    palette: palette.slice(0, 4),
    transparency: transparency.slice(0, 4),
    pixels: twoBitIndices,
  }), "image/png");
  assertPixels(twoBit, twoBitIndices.flatMap((index) => [
    ...palette[index],
    transparency[index],
  ]));

  const fourBitIndices = [
    0, 1, 2, 3, 4, 5,
    15, 14, 13, 12, 11, 10,
  ];
  const fourBit = decodeImageBytes(makePng({
    width: 6,
    height: 2,
    bitDepth: 4,
    colorType: 3,
    palette,
    transparency,
    pixels: fourBitIndices,
  }), "image/png");
  assertPixels(fourBit, fourBitIndices.flatMap((index) => [
    ...palette[index],
    transparency[index] ?? 255,
  ]));
});

test("decodes grayscale low-bit and 16-bit PNG samples", () => {
  const oneBit = decodeImageBytes(makePng({
    width: 4,
    height: 1,
    bitDepth: 1,
    colorType: 0,
    pixels: [0, 1, 1, 0],
  }), "image/png");
  assertPixels(oneBit, [
    0, 0, 0, 255,
    255, 255, 255, 255,
    255, 255, 255, 255,
    0, 0, 0, 255,
  ]);

  const sixteenBit = decodeImageBytes(makePng({
    width: 3,
    height: 1,
    bitDepth: 16,
    colorType: 2,
    pixels: [
      0, 0, 0,
      32_768, 32_768, 32_768,
      65_535, 65_535, 65_535,
    ],
  }), "image/png");
  assertPixels(sixteenBit, [
    0, 0, 0, 255,
    128, 128, 128, 255,
    255, 255, 255, 255,
  ]);
});

test("decodes JPEG images into opaque RGBA pixels", () => {
  const source = makeRgba(8, 8, () => [220, 32, 24, 255]);
  const decoded = decodeImageBytes(makeJpeg(8, 8, source, 100), "image/jpeg");
  assert.equal(decoded.width, 8);
  assert.equal(decoded.height, 8);
  assert.equal(decoded.data.length, 8 * 8 * 4);
  for (let offset = 0; offset < decoded.data.length; offset += 4) {
    assert.ok(decoded.data[offset] > 185, `red channel was ${decoded.data[offset]}`);
    assert.ok(decoded.data[offset + 1] < 80, `green channel was ${decoded.data[offset + 1]}`);
    assert.ok(decoded.data[offset + 2] < 75, `blue channel was ${decoded.data[offset + 2]}`);
    assert.equal(decoded.data[offset + 3], 255);
  }
});

test("decodes the first GIF frame, preserves transparency, and reports frame count", () => {
  const gif = makeGif({
    width: 2,
    height: 2,
    palette: [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ],
    transparentIndex: 1,
    frames: [
      { indices: [0, 1, 2, 0], delay: 5 },
      { indices: [2, 2, 2, 2], delay: 10 },
    ],
  });
  const decoded = decodeImageBytes(gif, "image/gif");
  assert.equal(decoded.width, 2);
  assert.equal(decoded.height, 2);
  assert.equal(decoded.frames, 2);
  assertPixels(decoded, [
    255, 0, 0, 255,
    0, 255, 0, 0,
    0, 0, 255, 255,
    255, 0, 0, 255,
  ]);
});

test("rejects GIF frames that exceed safe edge limits before decompression", () => {
  const gif = makeGif({
    width: 2,
    height: 2,
    palette: [
      [255, 0, 0],
      [0, 255, 0],
    ],
    frames: [
      { indices: [0, 1, 1, 0] },
      { width: 10_001, height: 1, indices: [0] },
    ],
  });
  assert.throws(
    () => decodeImageBytes(gif, "image/gif"),
    /GIF.*尺寸|GIF.*过大/,
  );
});

test("decodes bottom-up and top-down 24-bit BMPs including padded rows", () => {
  const pixels = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
    [0, 255, 255],
    [255, 0, 255],
  ];
  for (const topDown of [false, true]) {
    const decoded = decodeImageBytes(makeBmp24(3, 2, pixels, { topDown }), "image/bmp");
    assert.equal(decoded.width, 3);
    assert.equal(decoded.height, 2);
    assertPixels(decoded, pixels.flatMap(([red, green, blue]) => [red, green, blue, 255]));
  }
});

test("decodes 32-bit BMP alpha when present and treats all-zero reserved bytes as opaque", () => {
  const withAlpha = decodeImageBytes(makeBmp32(3, 1, [
    [255, 0, 0, 0],
    [0, 255, 0, 128],
    [0, 0, 255, 255],
  ]), "image/bmp");
  assertPixels(withAlpha, [
    255, 0, 0, 255,
    0, 255, 0, 128,
    0, 0, 255, 255,
  ]);

  const reservedZero = decodeImageBytes(makeBmp32(2, 1, [
    [12, 34, 56, 0],
    [78, 90, 123, 0],
  ]), "image/bmp");
  assertPixels(reservedZero, [
    12, 34, 56, 255,
    78, 90, 123, 255,
  ]);
});

test("rejects malformed, truncated, and unsupported image inputs", () => {
  assert.throws(() => decodeImageBytes(new Uint8Array([1, 2, 3]), "image/png"), /PNG/);
  assert.throws(() => decodeImageBytes(new Uint8Array([0xff, 0xd8, 0xff]), "image/jpeg"), /JPEG/);
  assert.throws(() => decodeImageBytes(new Uint8Array([0x47, 0x49, 0x46]), "image/gif"), /GIF/);
  assert.throws(() => decodeImageBytes(new Uint8Array(20), "image/bmp"), /BMP/);
  assert.throws(() => decodeImageBytes(new Uint8Array([1, 2, 3, 4]), "image/webp"), /支持/);

  const validBmp = makeBmp24(2, 2, [
    [255, 0, 0], [0, 255, 0],
    [0, 0, 255], [255, 255, 0],
  ]);
  assert.throws(
    () => decodeImageBytes(validBmp.slice(0, validBmp.length - 3), "image/bmp"),
    /BMP.*不完整/,
  );

  const invalidOffset = validBmp.slice();
  const view = new DataView(invalidOffset.buffer);
  view.setUint32(10, 12, true);
  assert.throws(() => decodeImageBytes(invalidOffset, "image/bmp"), /BMP/);

  const invalidCompression = validBmp.slice();
  new DataView(invalidCompression.buffer).setUint32(30, 1, true);
  assert.throws(() => decodeImageBytes(invalidCompression, "image/bmp"), /24\/32 位 BMP/);
});

test("rejects PNG and GIF canvases that exceed decoder limits", () => {
  const oversizedPng = makePng({
    width: 1,
    height: 1,
    colorType: 6,
    pixels: [0, 0, 0, 255],
  }).slice();
  const pngView = new DataView(oversizedPng.buffer);
  pngView.setUint32(16, 10_001, false);
  assert.throws(() => decodeImageBytes(oversizedPng, "image/png"), /尺寸过大/);

  const oversizedGif = makeGif({
    width: 2,
    height: 2,
    palette: [[255, 0, 0], [0, 255, 0]],
    frames: [{ indices: [0, 1, 1, 0] }],
  }).slice();
  oversizedGif[6] = 0x11;
  oversizedGif[7] = 0x27;
  assert.throws(() => decodeImageBytes(oversizedGif, "image/gif"), /GIF 尺寸过大/);
});

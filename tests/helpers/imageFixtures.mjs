import { deflateSync } from "node:zlib";
import jpeg from "jpeg-js";

const CRC_TABLE = new Uint32Array(256).map((_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([length, typeAndData, crc]);
}

function packPngRow(values, bitDepth) {
  if (bitDepth >= 8) return Buffer.from(values);
  const bytesPerRow = Math.ceil((values.length * bitDepth) / 8);
  const row = Buffer.alloc(bytesPerRow);
  for (let index = 0; index < values.length; index += 1) {
    const bitOffset = index * bitDepth;
    row[bitOffset >> 3] |= (values[index] & ((1 << bitDepth) - 1)) << (8 - bitDepth - (bitOffset & 7));
  }
  return row;
}

/**
 * Builds a valid non-interlaced PNG. For indexed/grayscale PNGs, `pixels`
 * contains palette indices/samples in row-major order. For truecolor/RGBA it
 * contains flat channel samples.
 */
export function makePng({
  width,
  height,
  bitDepth = 8,
  colorType = 6,
  palette = null,
  transparency = null,
  pixels,
}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const channels = colorType === 6 ? 4
    : colorType === 2 ? 3
      : colorType === 4 ? 2
        : 1;
  const valuesPerRow = colorType === 6 || colorType === 2
    ? width * channels
    : width;
  const rows = [];
  for (let rowIndex = 0; rowIndex < height; rowIndex += 1) {
    const rowValues = pixels.slice(rowIndex * valuesPerRow, (rowIndex + 1) * valuesPerRow);
    const packed = bitDepth === 16
      ? Buffer.from(rowValues.flatMap((value) => [value >> 8, value & 0xff]))
      : packPngRow(rowValues, bitDepth);
    rows.push(Buffer.concat([Buffer.from([0]), packed]));
  }

  const parts = [
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
  ];
  if (palette) {
    parts.push(pngChunk("PLTE", Buffer.from(palette.flatMap(([red, green, blue]) => [red, green, blue]))));
  }
  if (transparency) {
    parts.push(pngChunk("tRNS", Buffer.from(transparency)));
  }
  parts.push(pngChunk("IDAT", deflateSync(Buffer.concat(rows))));
  parts.push(pngChunk("IEND", Buffer.alloc(0)));
  return new Uint8Array(Buffer.concat(parts));
}

export function makeRgba(width, height, pixelAt) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue, alpha = 255] = pixelAt(x, y);
      const offset = (y * width + x) * 4;
      data[offset] = red;
      data[offset + 1] = green;
      data[offset + 2] = blue;
      data[offset + 3] = alpha;
    }
  }
  return data;
}

export function makeJpeg(width, height, rgba, quality = 100) {
  const encoded = jpeg.encode({
    width,
    height,
    data: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength),
  }, quality);
  return new Uint8Array(encoded.data);
}

export function makeBmp24(width, height, pixels, { topDown = false } = {}) {
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowStride * height;
  const fileHeaderSize = 14;
  const infoHeaderSize = 40;
  const pixelOffset = fileHeaderSize + infoHeaderSize;
  const bytes = Buffer.alloc(pixelOffset + pixelBytes);

  bytes.write("BM", 0, "ascii");
  bytes.writeUInt32LE(bytes.length, 2);
  bytes.writeUInt32LE(pixelOffset, 10);
  bytes.writeUInt32LE(infoHeaderSize, 14);
  bytes.writeInt32LE(width, 18);
  bytes.writeInt32LE(topDown ? -height : height, 22);
  bytes.writeUInt16LE(1, 26);
  bytes.writeUInt16LE(24, 28);
  bytes.writeUInt32LE(0, 30);
  bytes.writeUInt32LE(pixelBytes, 34);
  bytes.writeInt32LE(2835, 38);
  bytes.writeInt32LE(2835, 42);

  for (let fileRow = 0; fileRow < height; fileRow += 1) {
    const logicalY = topDown ? fileRow : height - 1 - fileRow;
    const rowStart = pixelOffset + fileRow * rowStride;
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue] = pixels[logicalY * width + x];
      const offset = rowStart + x * 3;
      bytes[offset] = blue;
      bytes[offset + 1] = green;
      bytes[offset + 2] = red;
    }
  }
  return new Uint8Array(bytes);
}

export function makeBmp32(width, height, pixels, { topDown = false } = {}) {
  const rowStride = width * 4;
  const pixelBytes = rowStride * height;
  const fileHeaderSize = 14;
  const infoHeaderSize = 40;
  const pixelOffset = fileHeaderSize + infoHeaderSize;
  const bytes = Buffer.alloc(pixelOffset + pixelBytes);

  bytes.write("BM", 0, "ascii");
  bytes.writeUInt32LE(bytes.length, 2);
  bytes.writeUInt32LE(pixelOffset, 10);
  bytes.writeUInt32LE(infoHeaderSize, 14);
  bytes.writeInt32LE(width, 18);
  bytes.writeInt32LE(topDown ? -height : height, 22);
  bytes.writeUInt16LE(1, 26);
  bytes.writeUInt16LE(32, 28);
  bytes.writeUInt32LE(0, 30);
  bytes.writeUInt32LE(pixelBytes, 34);
  bytes.writeInt32LE(2835, 38);
  bytes.writeInt32LE(2835, 42);

  for (let fileRow = 0; fileRow < height; fileRow += 1) {
    const logicalY = topDown ? fileRow : height - 1 - fileRow;
    const rowStart = pixelOffset + fileRow * rowStride;
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue, alpha = 255] = pixels[logicalY * width + x];
      const offset = rowStart + x * 4;
      bytes[offset] = blue;
      bytes[offset + 1] = green;
      bytes[offset + 2] = red;
      bytes[offset + 3] = alpha;
    }
  }
  return new Uint8Array(bytes);
}

function packGifCodes(codes, codeSize) {
  const bytes = [];
  let accumulator = 0;
  let bitCount = 0;
  for (const code of codes) {
    accumulator |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(accumulator & 0xff);
      accumulator >>>= 8;
      bitCount -= 8;
    }
  }
  if (bitCount > 0) bytes.push(accumulator & 0xff);
  return bytes;
}

function lzwEncodeResetPerPixel(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const codeSize = minCodeSize + 1;
  const codes = [];
  for (const index of indices) {
    codes.push(clearCode, index);
  }
  codes.push(endCode);
  return packGifCodes(codes, codeSize);
}

function subBlocks(bytes) {
  const output = [];
  for (let offset = 0; offset < bytes.length; offset += 255) {
    const chunk = bytes.slice(offset, offset + 255);
    output.push(chunk.length, ...chunk);
  }
  output.push(0);
  return output;
}

export function makeGif({
  width,
  height,
  palette,
  frames,
  transparentIndex = null,
}) {
  const tableSize = Math.max(2, 2 ** Math.ceil(Math.log2(palette.length)));
  const tableBits = Math.log2(tableSize) - 1;
  const header = [
    ...Buffer.from("GIF89a", "ascii"),
    width & 0xff, width >> 8,
    height & 0xff, height >> 8,
    0x80 | 0x70 | tableBits,
    0,
    0,
  ];
  const colorTable = [];
  for (let index = 0; index < tableSize; index += 1) {
    const [red, green, blue] = palette[index] ?? [0, 0, 0];
    colorTable.push(red, green, blue);
  }

  const output = [...header, ...colorTable];
  for (const frame of frames) {
    const transparent = frame.transparentIndex ?? transparentIndex;
    output.push(
      0x21, 0xf9, 0x04,
      0x04 | (transparent === null ? 0 : 1),
      frame.delay ?? 0, 0,
      transparent === null ? 0 : transparent,
      0,
    );
    const left = frame.left ?? 0;
    const top = frame.top ?? 0;
    const frameWidth = frame.width ?? width;
    const frameHeight = frame.height ?? height;
    output.push(
      0x2c,
      left & 0xff, left >> 8,
      top & 0xff, top >> 8,
      frameWidth & 0xff, frameWidth >> 8,
      frameHeight & 0xff, frameHeight >> 8,
      0,
    );
    const minCodeSize = Math.max(2, Math.ceil(Math.log2(tableSize)));
    const encoded = lzwEncodeResetPerPixel(frame.indices, minCodeSize);
    output.push(minCodeSize, ...subBlocks(encoded));
  }
  output.push(0x3b);
  return new Uint8Array(output);
}

import { decode as decodePng } from "fast-png";
import jpeg from "jpeg-js";
import { decompressFrame, parseGIF } from "gifuct-js";

const MAX_INPUT_PIXELS = 16_000_000;
const MAX_EDGE = 10_000;

function rgbaFromPng(decoded) {
  const { width, height, channels, depth } = decoded;
  const pixels = width * height;
  const rgba = new Uint8ClampedArray(pixels * 4);
  const source = decoded.data;
  const palette = decoded.palette;
  const transparency = decoded.transparency;
  const maxSample = (1 << Math.min(depth, 16)) - 1;

  const readSample = (pixelIndex, channelIndex) => {
    if (depth === 8) return source[pixelIndex * channels + channelIndex] ?? 0;
    if (depth === 16) return Math.round((source[pixelIndex * channels + channelIndex] ?? 0) / 257);
    const row = Math.floor(pixelIndex / width);
    const column = pixelIndex % width;
    const rowBytes = Math.ceil((width * depth) / 8);
    const bitOffset = column * depth;
    const byte = source[row * rowBytes + (bitOffset >> 3)] ?? 0;
    const shift = 8 - depth - (bitOffset & 7);
    const raw = (byte >> shift) & ((1 << depth) - 1);
    return Math.round((raw * 255) / maxSample);
  };

  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const target = pixel * 4;
    if (palette) {
      const rawIndex = depth === 16
        ? source[pixel] ?? 0
        : readSample(pixel, 0);
      const index = depth === 8 ? source[pixel] ?? 0 : Math.round((rawIndex * maxSample) / 255);
      const color = palette[index] ?? palette[0] ?? [0, 0, 0, 255];
      rgba[target] = color[0] ?? 0;
      rgba[target + 1] = color[1] ?? 0;
      rgba[target + 2] = color[2] ?? 0;
      rgba[target + 3] = color[3] ?? 255;
      continue;
    }

    if (channels === 1) {
      const gray = readSample(pixel, 0);
      let alpha = 255;
      if (transparency?.length) {
        const rawValue = depth === 16
          ? source[pixel] ?? 0
          : Math.round((gray * maxSample) / 255);
        if (rawValue === transparency[0]) alpha = 0;
      }
      rgba[target] = gray;
      rgba[target + 1] = gray;
      rgba[target + 2] = gray;
      rgba[target + 3] = alpha;
      continue;
    }

    if (channels === 2) {
      const gray = readSample(pixel, 0);
      rgba[target] = gray;
      rgba[target + 1] = gray;
      rgba[target + 2] = gray;
      rgba[target + 3] = readSample(pixel, 1);
      continue;
    }

    const red = readSample(pixel, 0);
    const green = readSample(pixel, 1);
    const blue = readSample(pixel, 2);
    let alpha = channels === 4 ? readSample(pixel, 3) : 255;
    if (channels === 3 && transparency?.length === 3) {
      const raw = depth === 16
        ? [source[pixel * 3], source[pixel * 3 + 1], source[pixel * 3 + 2]]
        : [Math.round((red * maxSample) / 255), Math.round((green * maxSample) / 255), Math.round((blue * maxSample) / 255)];
      if (raw[0] === transparency[0] && raw[1] === transparency[1] && raw[2] === transparency[2]) {
        alpha = 0;
      }
    }
    rgba[target] = red;
    rgba[target + 1] = green;
    rgba[target + 2] = blue;
    rgba[target + 3] = alpha;
  }
  return { width, height, data: rgba };
}

function decodePngImage(bytes) {
  if (bytes.length < 33) throw new Error("PNG 数据不完整");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width < 1 || height < 1 || width > MAX_EDGE || height > MAX_EDGE || width * height > MAX_INPUT_PIXELS) {
    throw new Error(`图片尺寸过大（${width}×${height}）`);
  }
  return rgbaFromPng(decodePng(bytes));
}

function decodeJpegImage(bytes) {
  const decoded = jpeg.decode(bytes, {
    useTArray: true,
    colorTransform: true,
    formatAsRGBA: true,
    tolerantDecoding: true,
    maxResolutionInMP: 16,
    maxMemoryUsageInMB: 128,
  });
  if (!decoded?.width || !decoded?.height) throw new Error("JPEG 解码失败");
  if (
    decoded.width > MAX_EDGE
    || decoded.height > MAX_EDGE
    || decoded.width * decoded.height > MAX_INPUT_PIXELS
  ) {
    throw new Error(`JPEG 尺寸过大（${decoded.width}×${decoded.height}）`);
  }
  return {
    width: decoded.width,
    height: decoded.height,
    data: decoded.data instanceof Uint8ClampedArray
      ? decoded.data
      : new Uint8ClampedArray(decoded.data),
  };
}

function decodeGifImage(bytes) {
  if (bytes.length < 13) throw new Error("GIF 数据不完整");
  const width = bytes[6] | (bytes[7] << 8);
  const height = bytes[8] | (bytes[9] << 8);
  if (
    width < 1
    || height < 1
    || width > MAX_EDGE
    || height > MAX_EDGE
    || width * height > MAX_INPUT_PIXELS
  ) {
    throw new Error(`GIF 尺寸过大（${width}×${height}）`);
  }
  let gif;
  try {
    gif = parseGIF(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  } catch {
    throw new Error("GIF 数据不完整或格式无效");
  }
  const imageFrames = (gif.frames ?? []).filter((frame) => frame?.image);
  if (imageFrames.length === 0) throw new Error("GIF 帧解码失败");
  for (const frame of imageFrames) {
    const descriptor = frame.image?.descriptor;
    const frameWidth = descriptor?.width;
    const frameHeight = descriptor?.height;
    const left = descriptor?.left;
    const top = descriptor?.top;
    if (
      !Number.isInteger(frameWidth)
      || !Number.isInteger(frameHeight)
      || !Number.isInteger(left)
      || !Number.isInteger(top)
      || frameWidth < 1
      || frameHeight < 1
      || frameWidth > MAX_EDGE
      || frameHeight > MAX_EDGE
      || frameWidth * frameHeight > MAX_INPUT_PIXELS
    ) {
      throw new Error(`GIF 帧尺寸过大（${frameWidth ?? "?"}×${frameHeight ?? "?"}）`);
    }
    if (left < 0 || top < 0 || left + frameWidth > width || top + frameHeight > height) {
      throw new Error("GIF 帧范围超出画布");
    }
  }
  let frame;
  try {
    frame = decompressFrame(imageFrames[0], gif.gct, true);
  } catch {
    throw new Error("GIF 帧解码失败");
  }
  if (!frame?.patch || !frame.dims) throw new Error("GIF 帧解码失败");
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let index = 3; index < rgba.length; index += 4) rgba[index] = 0;
  const patchWidth = frame.dims.width;
  const patchHeight = frame.dims.height;
  if (frame.patch.length < patchWidth * patchHeight * 4) throw new Error("GIF 帧解码失败");
  const { left, top } = frame.dims;
  for (let row = 0; row < patchHeight; row += 1) {
    const destinationY = top + row;
    if (destinationY < 0 || destinationY >= height) continue;
    for (let column = 0; column < patchWidth; column += 1) {
      const destinationX = left + column;
      if (destinationX < 0 || destinationX >= width) continue;
      const sourceIndex = (row * patchWidth + column) * 4;
      const targetIndex = (destinationY * width + destinationX) * 4;
      rgba[targetIndex] = frame.patch[sourceIndex] ?? 0;
      rgba[targetIndex + 1] = frame.patch[sourceIndex + 1] ?? 0;
      rgba[targetIndex + 2] = frame.patch[sourceIndex + 2] ?? 0;
      rgba[targetIndex + 3] = frame.patch[sourceIndex + 3] ?? 0;
    }
  }
  return { width, height, data: rgba, frames: imageFrames.length };
}

function decodeBmpImage(bytes) {
  if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
    throw new Error("BMP 数据不完整");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dibHeaderSize = view.getUint32(14, true);
  const pixelOffset = view.getUint32(10, true);
  const width = view.getInt32(18, true);
  const rawHeight = view.getInt32(22, true);
  const bitsPerPixel = view.getUint16(28, true);
  const compression = view.getUint32(30, true);
  const absoluteWidth = Math.abs(width);
  const absoluteHeight = Math.abs(rawHeight);
  if (dibHeaderSize < 40 || 14 + dibHeaderSize > bytes.length) {
    throw new Error("BMP 数据不完整");
  }
  if (pixelOffset < 14 + dibHeaderSize || pixelOffset >= bytes.length) {
    throw new Error("BMP 像素数据偏移无效");
  }
  if (width <= 0 || rawHeight === 0 || absoluteWidth > MAX_EDGE || absoluteHeight > MAX_EDGE || absoluteWidth * absoluteHeight > MAX_INPUT_PIXELS) {
    throw new Error("BMP 尺寸不受支持");
  }
  if (compression !== 0 || (bitsPerPixel !== 24 && bitsPerPixel !== 32)) {
    throw new Error("仅支持未压缩的 24/32 位 BMP");
  }
  const bytesPerPixel = bitsPerPixel / 8;
  const rowStride = Math.ceil((absoluteWidth * bytesPerPixel) / 4) * 4;
  if (!Number.isSafeInteger(rowStride * absoluteHeight) || pixelOffset + rowStride * absoluteHeight > bytes.length) {
    throw new Error("BMP 数据不完整");
  }
  const rgba = new Uint8ClampedArray(absoluteWidth * absoluteHeight * 4);
  for (let y = 0; y < absoluteHeight; y += 1) {
    const sourceRow = rawHeight > 0 ? absoluteHeight - 1 - y : y;
    for (let x = 0; x < absoluteWidth; x += 1) {
      const source = pixelOffset + sourceRow * rowStride + x * bytesPerPixel;
      const target = (y * absoluteWidth + x) * 4;
      rgba[target] = bytes[source + 2] ?? 0;
      rgba[target + 1] = bytes[source + 1] ?? 0;
      rgba[target + 2] = bytes[source] ?? 0;
      rgba[target + 3] = bitsPerPixel === 32 ? bytes[source + 3] || 255 : 255;
    }
  }
  return { width: absoluteWidth, height: absoluteHeight, data: rgba };
}

export function decodeImageBytes(bytes, mimeType = "") {
  if (!(bytes instanceof Uint8Array)) throw new Error("图片数据不可用");
  const normalizedMime = String(mimeType).toLowerCase();
  let decoded;
  if (
    normalizedMime === "image/png"
    || (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
  ) {
    decoded = decodePngImage(bytes);
  } else if (
    normalizedMime === "image/jpeg"
    || normalizedMime === "image/jpg"
    || (bytes[0] === 0xff && bytes[1] === 0xd8)
  ) {
    decoded = decodeJpegImage(bytes);
  } else if (
    normalizedMime === "image/gif"
    || (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46)
  ) {
    decoded = decodeGifImage(bytes);
  } else if (
    normalizedMime === "image/bmp"
    || (bytes[0] === 0x42 && bytes[1] === 0x4d)
  ) {
    decoded = decodeBmpImage(bytes);
  } else {
    throw new Error("当前安全预览支持 PNG、JPEG、GIF（首帧）和未压缩 BMP");
  }
  if (!decoded.width || !decoded.height || decoded.data.length < decoded.width * decoded.height * 4) {
    throw new Error("解码后的图片数据无效");
  }
  return decoded;
}

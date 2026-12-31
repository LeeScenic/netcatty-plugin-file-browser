const MAX_TILE_SERIALIZED_STYLE_LENGTH = 118_000;
const MAX_TOTAL_SERIALIZED_STYLE_LENGTH = 720_000;
const MAX_TILE_RUNS = 2_500;
const MAX_TARGET_EDGE = 1_024;
const MAX_TARGET_PIXELS = 400_000;
const INITIAL_SEARCH_SCALE = 0.35;
const MIN_SIDE = 1;
const GRADIENT_PREFIX = "linear-gradient(90deg, ";
const MAX_CSS_PERCENT_LENGTH = "100.0000%".length;
const MAX_OPAQUE_SERIALIZED_COLOR_LENGTH = "rgb(255, 255, 255)".length;
const MAX_ALPHA_SERIALIZED_COLOR_LENGTH = "rgba(255, 255, 255, 0.999)".length;
const SERIALIZED_STYLE_SAFETY_MARGIN = 512;

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function toHex(red, green, blue) {
  return `#${clampByte(red).toString(16).padStart(2, "0")}${clampByte(green).toString(16).padStart(2, "0")}${clampByte(blue).toString(16).padStart(2, "0")}`;
}

function colorToken(red, green, blue, alpha) {
  if (alpha >= 250) return toHex(red, green, blue);
  return `rgba(${clampByte(red)},${clampByte(green)},${clampByte(blue)},${(Math.max(0, alpha) / 255).toFixed(3)})`;
}

function formatPercent(value) {
  return `${Number(value.toFixed(4))}%`;
}

function samplePixels(image, targetWidth, targetHeight) {
  const result = new Array(targetWidth * targetHeight);
  const { width, height, data } = image;
  for (let targetY = 0; targetY < targetHeight; targetY += 1) {
    const sourceY0 = Math.floor((targetY * height) / targetHeight);
    const sourceY1 = Math.max(sourceY0 + 1, Math.floor(((targetY + 1) * height) / targetHeight));
    for (let targetX = 0; targetX < targetWidth; targetX += 1) {
      const sourceX0 = Math.floor((targetX * width) / targetWidth);
      const sourceX1 = Math.max(sourceX0 + 1, Math.floor(((targetX + 1) * width) / targetWidth));
      let red = 0;
      let green = 0;
      let blue = 0;
      let alpha = 0;
      let count = 0;
      for (let y = sourceY0; y < Math.min(height, sourceY1); y += 1) {
        for (let x = sourceX0; x < Math.min(width, sourceX1); x += 1) {
          const index = (y * width + x) * 4;
          const pixelAlpha = data[index + 3] / 255;
          red += data[index] * pixelAlpha;
          green += data[index + 1] * pixelAlpha;
          blue += data[index + 2] * pixelAlpha;
          alpha += pixelAlpha;
          count += 1;
        }
      }
      if (alpha > 0.0001) {
        red /= alpha;
        green /= alpha;
        blue /= alpha;
      }
      result[targetY * targetWidth + targetX] = colorToken(
        red,
        green,
        blue,
        count > 0 ? (alpha / count) * 255 : 0,
      );
    }
  }
  return result;
}

function buildRowGradient(colors, width, rowIndex) {
  const rowOffset = rowIndex * width;
  const rowPercent = 100 / width;
  const stops = [];
  const runColors = [];
  let runCount = 0;
  let runStart = 0;
  let runColor = colors[rowOffset];
  for (let x = 1; x <= width; x += 1) {
    const nextColor = x < width ? colors[rowOffset + x] : null;
    if (nextColor === runColor) continue;
    const start = formatPercent(runStart * rowPercent);
    const end = formatPercent(x * rowPercent);
    stops.push(`${runColor} ${start} ${end}`);
    runColors.push(runColor);
    runCount += 1;
    runStart = x;
    if (nextColor !== null) runColor = nextColor;
  }

  // Chromium's CSSOM normalizes hex colors to rgb(...), expands each
  // two-position stop into two stops, and adds spaces after commas. Budget
  // against that serialized form because that is what Netcatty validates.
  let estimatedLayerLength = GRADIENT_PREFIX.length + ")".length;
  estimatedLayerLength += Math.max(0, runCount * 2 - 1) * ", ".length;
  for (const color of runColors) {
    const serializedColorLength = color.startsWith("#")
      ? MAX_OPAQUE_SERIALIZED_COLOR_LENGTH
      : MAX_ALPHA_SERIALIZED_COLOR_LENGTH;
    estimatedLayerLength += 2 * (serializedColorLength + 1 + MAX_CSS_PERCENT_LENGTH);
  }

  return {
    gradient: `${GRADIENT_PREFIX}${stops.join(",")})`,
    estimatedLayerLength,
    runCount,
  };
}

function estimateTileStyleLength(rows) {
  const rowCount = rows.length;
  let serializedBackgroundLength = 0;
  for (let index = 0; index < rowCount; index += 1) {
    serializedBackgroundLength += rows[index].estimatedLayerLength + (index === 0 ? 0 : ", ".length);
  }
  const serializedPositionLength = rowCount * ("0px ".length + MAX_CSS_PERCENT_LENGTH)
    + Math.max(0, rowCount - 1) * ", ".length;
  const serializedSizeLength = `100% calc(${formatPercent(100 / rowCount)} + 1px)`.length + 16;
  return "background-image: ".length + serializedBackgroundLength
    + "; background-position: ".length + serializedPositionLength
    + "; background-size: ".length + serializedSizeLength
    + "; background-repeat: ".length + "no-repeat".length
    + 1
    + SERIALIZED_STYLE_SAFETY_MARGIN;
}

function buildTileStyle(rows, width) {
  const rowCount = rows.length;
  const positions = Array.from({ length: rowCount }, (_, row) => {
    const position = rowCount === 1 ? 0 : (row * 100) / (rowCount - 1);
    return `0 ${formatPercent(position)}`;
  });
  return {
    backgroundImage: rows.map((row) => row.gradient).join(","),
    backgroundPosition: positions.join(","),
    // Each row is an independently rasterized background layer. At fractional
    // device pixels, touching layers can leave a 1 px translucent seam that
    // mixes adjacent rows into horizontal bands. Extend every row by 1 px so
    // the upper layer covers that boundary cleanly.
    backgroundSize: `100% calc(${formatPercent(100 / rowCount)} + 1px)`,
    backgroundRepeat: "no-repeat",
  };
}

function createTilesForImage(image, targetWidth, targetHeight) {
  if (targetWidth > MAX_TARGET_EDGE || targetHeight > MAX_TARGET_EDGE) return null;
  if (targetWidth * targetHeight > MAX_TARGET_PIXELS) return null;
  const colors = samplePixels(image, targetWidth, targetHeight);
  const tiles = [];
  let currentRows = [];
  let currentRuns = 0;
  let currentStartRow = 0;
  let totalStyleLength = 0;

  const flush = () => {
    if (currentRows.length === 0) return false;
    const estimatedStyleLength = estimateTileStyleLength(currentRows);
    if (estimatedStyleLength > MAX_TILE_SERIALIZED_STYLE_LENGTH) return false;
    tiles.push({
      width: targetWidth,
      rows: currentRows.length,
      startRow: currentStartRow,
      estimatedStyleLength,
      style: buildTileStyle(currentRows, targetWidth),
    });
    totalStyleLength += estimatedStyleLength;
    currentRows = [];
    currentRuns = 0;
    return totalStyleLength <= MAX_TOTAL_SERIALIZED_STYLE_LENGTH && tiles.length <= 12;
  };

  for (let row = 0; row < targetHeight; row += 1) {
    const rowInfo = buildRowGradient(colors, targetWidth, row);
    if (rowInfo.runCount > MAX_TILE_RUNS) return null;
    const candidate = [...currentRows, rowInfo];
    const candidateLength = estimateTileStyleLength(candidate);
    if (candidateLength > MAX_TILE_SERIALIZED_STYLE_LENGTH || currentRuns + rowInfo.runCount > MAX_TILE_RUNS) {
      if (currentRows.length === 0) return null;
      if (!flush()) return null;
    }
    if (currentRows.length === 0) currentStartRow = row;
    currentRows.push(rowInfo);
    currentRuns += rowInfo.runCount;
  }
  if (!flush()) return null;
  if (tiles.length === 0 || totalStyleLength > MAX_TOTAL_SERIALIZED_STYLE_LENGTH) return null;
  return { width: targetWidth, height: targetHeight, tiles, totalStyleLength };
}

function dimensionsForScale(image, scale) {
  return {
    width: Math.max(MIN_SIDE, Math.round(image.width * scale)),
    height: Math.max(MIN_SIDE, Math.round(image.height * scale)),
  };
}

/**
 * Turns decoded RGBA pixels into bounded, host-safe CSS gradient tiles.
 * Netcatty's plugin UI forbids dynamic <img src="data:...">, URL CSS loads,
 * canvas and SVG. It permits inline gradients and gives each view 1 MiB of
 * cumulative text/attributes, so splitting rows across tiles materially raises
 * fidelity without changing the host security boundary.
 */
export function createImageMosaic(image) {
  const maxEdgeScale = MAX_TARGET_EDGE / Math.max(image.width, image.height);
  const maxPixelScale = Math.sqrt(MAX_TARGET_PIXELS / (image.width * image.height));
  const maxScale = Math.min(1, maxEdgeScale, maxPixelScale);
  const cache = new Map();

  const evaluate = (scale) => {
    const dimensions = dimensionsForScale(image, scale);
    const key = `${dimensions.width}x${dimensions.height}`;
    if (!cache.has(key)) {
      cache.set(key, createTilesForImage(image, dimensions.width, dimensions.height));
    }
    return cache.get(key);
  };

  const initialScale = Math.min(maxScale, INITIAL_SEARCH_SCALE);
  let best = evaluate(initialScale);
  let low = best ? initialScale : 0;
  let high = best ? maxScale : initialScale;
  if (!best) best = evaluate(0);

  if (best) {
    for (let iteration = 0; iteration < 10; iteration += 1) {
      if (high - low < 0.002) break;
      const middle = (low + high) / 2;
      const result = evaluate(middle);
      if (result) {
        best = result;
        low = middle;
      } else {
        high = middle;
      }
    }
  }
  if (!best) throw new Error("图片无法在当前宿主视图预算内生成安全预览");

  return {
    originalWidth: image.width,
    originalHeight: image.height,
    width: best.width,
    height: best.height,
    tiles: best.tiles,
    totalStyleLength: best.totalStyleLength,
  };
}

/**
 * Position each tile against one fixed aspect-ratio stack. Every tile extends
 * one device pixel into the next boundary so fractional zoom cannot expose a
 * gap; the stack clips that overlap without changing the image's layout size.
 */
export function buildMosaicTileLayout(mosaic) {
  if (!mosaic || !Number.isFinite(mosaic.width) || !Number.isFinite(mosaic.height)) {
    return [];
  }
  const totalHeight = Math.max(1, mosaic.height);
  const sourceTiles = Array.isArray(mosaic.tiles) && mosaic.tiles.length > 0
    ? mosaic.tiles
    : [{
      startRow: 0,
      rows: totalHeight,
      style: mosaic.style ?? {},
    }];
  let fallbackStartRow = 0;
  return sourceTiles.map((tile) => {
    const startRow = Number.isFinite(tile.startRow) ? tile.startRow : fallbackStartRow;
    const rows = Math.max(1, Number.isFinite(tile.rows) ? tile.rows : totalHeight - startRow);
    fallbackStartRow = startRow + rows;
    const topPercent = Math.min(100, Math.max(0, (startRow / totalHeight) * 100));
    const heightPercent = Math.min(100, Math.max(0, (rows / totalHeight) * 100));
    return {
      ...tile,
      topPercent,
      heightPercent,
      style: {
        ...tile.style,
        position: "absolute",
        top: `${Number(topPercent.toFixed(6))}%`,
        height: `calc(${Number(heightPercent.toFixed(6))}% + 1px)`,
      },
    };
  });
}

export const IMAGE_MOSAIC_LIMITS = Object.freeze({
  maxTileSerializedStyleLength: MAX_TILE_SERIALIZED_STYLE_LENGTH,
  maxTotalSerializedStyleLength: MAX_TOTAL_SERIALIZED_STYLE_LENGTH,
  maxTileRuns: MAX_TILE_RUNS,
  maxTargetEdge: MAX_TARGET_EDGE,
  maxTargetPixels: MAX_TARGET_PIXELS,
});

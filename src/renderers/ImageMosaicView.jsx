import React from "react";
import { buildMosaicTileLayout } from "./imageMosaic.js";

export function ImageMosaicView({ mosaic, label, className = "" }) {
  if (!mosaic) return null;
  const tiles = buildMosaicTileLayout(mosaic);
  return (
    <div
      className={`nex-image-mosaic-stack${className ? ` ${className}` : ""}`}
      role="img"
      aria-label={label}
      style={{ aspectRatio: `${mosaic.width} / ${mosaic.height}` }}
    >
      {tiles.map((tile) => (
        <div
          key={`${tile.startRow ?? tile.topPercent}-${tile.rows}`}
          className="nex-image-mosaic-tile"
          style={tile.style}
        />
      ))}
    </div>
  );
}

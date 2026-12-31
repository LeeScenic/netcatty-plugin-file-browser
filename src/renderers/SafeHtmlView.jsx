import React from "react";
import { ImageMosaicView } from "./ImageMosaicView.jsx";

function reactAttributes(attributes) {
  const props = {};
  for (const [name, value] of Object.entries(attributes ?? {})) {
    if (name === "colspan") props.colSpan = value;
    else if (name === "rowspan") props.rowSpan = value;
    else props[name] = value;
  }
  return props;
}

function renderNode(node, key) {
  if (node.kind === "text") return node.text;
  if (node.kind === "notice") {
    return (
      <div key={key} className="nex-html-notice">
        {node.text}
      </div>
    );
  }
  if (node.kind === "image") {
    return (
      <div key={key} className="nex-html-figure">
        {node.mosaic ? (
          <>
            <div className="nex-image-checker nex-html-image-frame">
              <ImageMosaicView
                mosaic={node.mosaic}
                label={node.alt || "预览图片"}
              />
            </div>
            <div className="nex-image-caption">
              {node.alt || "图片"}
              <span>
                {node.mosaic.originalWidth}×{node.mosaic.originalHeight} · 分片 CSS 像素预览
                {node.sourceNote ? ` · ${node.sourceNote}` : ""}
              </span>
            </div>
          </>
        ) : (
          <div className="nex-image-error">
            <strong>{node.alt || "图片"}</strong>
            <span>{node.error || "图片无法预览"}</span>
          </div>
        )}
      </div>
    );
  }
  if (node.kind !== "element") return null;
  const props = {
    key,
    className: node.className,
    ...reactAttributes(node.attributes),
    ...(node.styleObject ? { style: node.styleObject } : {}),
  };
  return React.createElement(
    node.tag,
    props,
    ...(node.children ?? []).map((child, index) => renderNode(child, `${key}-${index}`)),
  );
}

export function SafeHtmlView({ document }) {
  if (!document) return null;
  return (
    <div className="nex-html-doc" style={document.styleObject}>
      {document.children.map((node, index) => renderNode(node, `html-${index}`))}
    </div>
  );
}

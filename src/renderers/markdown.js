import { Marked } from "marked";

const markdown = new Marked({
  gfm: true,
  breaks: false,
  pedantic: false,
  async: false,
});

markdown.use({
  renderer: {
    checkbox({ checked }) {
      const label = checked ? "已完成" : "未完成";
      const glyph = checked ? "☑" : "☐";
      return `<span title="${label}">${glyph}</span> `;
    },
    tablecell(token) {
      const tag = token.header ? "th" : "td";
      const alignment = ["left", "center", "right"].includes(token.align) ? token.align : "";
      const style = alignment ? ` style="text-align:${alignment}"` : "";
      return `<${tag}${style}>${this.parser.parseInline(token.tokens)}</${tag}>`;
    },
  },
});

/**
 * Renders GFM Markdown to HTML. Callers must pass the result through
 * prepareSafeHtml before it reaches the host view.
 */
export function renderMarkdownToHtml(source) {
  return markdown.parse(typeof source === "string" ? source : "");
}

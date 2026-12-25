import MarkdownIt from "markdown-it";

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;

/**
 * 1. YAML Front Matter plugin (--- ... --- at line 0)
 */
function frontMatterPlugin(md: MarkdownIt) {
  md.block.ruler.before(
    "hr",
    "front_matter",
    (state, startLine, endLine, silent) => {
      if (startLine !== 0) return false;
      const startPos = state.bMarks[0] + state.tShift[0];
      const maxPos = state.eMarks[0];
      const firstLine = state.src.slice(startPos, maxPos).trim();
      if (firstLine !== "---") return false;

      let nextLine = 1;
      let foundClose = false;
      const yamlLines: string[] = [];

      while (nextLine < endLine) {
        const pos = state.bMarks[nextLine] + state.tShift[nextLine];
        const lineMax = state.eMarks[nextLine];
        const rawLine = state.src.slice(state.bMarks[nextLine], lineMax);
        const trimmed = state.src.slice(pos, lineMax).trim();
        if (trimmed === "---" || trimmed === "...") {
          foundClose = true;
          break;
        }
        yamlLines.push(rawLine);
        nextLine++;
      }

      if (!foundClose || yamlLines.length === 0) return false;
      // Ensure it looks like YAML (at least one key: value line)
      if (!yamlLines.some((l) => /^\s*[A-Za-z0-9_-]+\s*:/.test(l))) {
        return false;
      }

      if (silent) return true;

      const token = state.push("front_matter", "div", 0);
      token.content = yamlLines.join("\n");
      token.map = [0, nextLine + 1];
      state.line = nextLine + 1;
      return true;
    }
  );

  md.renderer.rules.front_matter = (tokens, idx) => {
    const yaml = tokens[idx].content;
    return `<div data-type="front-matter" data-yaml="${escapeHtmlAttr(yaml)}"></div>\n`;
  };
}

/**
 * 2. HTML Comments (<!-- ... -->) & Obsidian Comments (%% ... %%) + Safe <script> Sanitization
 */
function commentsAndSanitizePlugin(md: MarkdownIt) {
  // Block HTML comment: <!-- ... -->
  md.block.ruler.before(
    "html_block",
    "html_comment_block",
    (state, startLine, endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const lineText = state.src.slice(startPos, maxPos);
      if (!lineText.startsWith("<!--")) return false;

      const singleEnd = lineText.indexOf("-->", 4);
      if (singleEnd !== -1 && lineText.slice(singleEnd + 3).trim() === "") {
        if (silent) return true;
        const body = lineText.slice(4, singleEnd);
        const token = state.push("html_comment_block", "div", 0);
        token.content = body;
        token.info = "html";
        state.line = startLine + 1;
        return true;
      }

      // Multi-line comment
      let nextLine = startLine + 1;
      const lines = [lineText.slice(4)];
      let found = false;
      while (nextLine < endLine) {
        const pos = state.bMarks[nextLine];
        const lMax = state.eMarks[nextLine];
        const cur = state.src.slice(pos, lMax);
        const endIdx = cur.indexOf("-->");
        if (endIdx !== -1) {
          lines.push(cur.slice(0, endIdx));
          found = true;
          break;
        }
        lines.push(cur);
        nextLine++;
      }

      if (!found) return false;
      if (silent) return true;

      const token = state.push("html_comment_block", "div", 0);
      token.content = lines.join("\n");
      token.info = "html";
      state.line = nextLine + 1;
      return true;
    }
  );

  // Block Obsidian comment: %% ... %%
  md.block.ruler.before(
    "paragraph",
    "obsidian_comment_block",
    (state, startLine, endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const lineText = state.src.slice(startPos, maxPos);
      if (!lineText.startsWith("%%")) return false;

      const singleEnd = lineText.indexOf("%%", 2);
      if (singleEnd !== -1 && lineText.slice(singleEnd + 2).trim() === "") {
        if (silent) return true;
        const token = state.push("html_comment_block", "div", 0);
        token.content = lineText.slice(2, singleEnd);
        token.info = "obsidian";
        state.line = startLine + 1;
        return true;
      }

      let nextLine = startLine + 1;
      const lines = [lineText.slice(2)];
      let found = false;
      while (nextLine < endLine) {
        const pos = state.bMarks[nextLine];
        const lMax = state.eMarks[nextLine];
        const cur = state.src.slice(pos, lMax);
        const endIdx = cur.indexOf("%%");
        if (endIdx !== -1) {
          lines.push(cur.slice(0, endIdx));
          found = true;
          break;
        }
        lines.push(cur);
        nextLine++;
      }

      if (!found) return false;
      if (silent) return true;

      const token = state.push("html_comment_block", "div", 0);
      token.content = lines.join("\n");
      token.info = "obsidian";
      state.line = nextLine + 1;
      return true;
    }
  );

  // Block <script> sanitization (never execute, hide safely)
  md.block.ruler.before(
    "html_block",
    "sanitize_script_block",
    (state, startLine, endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const lineText = state.src.slice(startPos, maxPos);
      if (!/^<script\b/i.test(lineText)) return false;

      let nextLine = startLine;
      const lines: string[] = [];
      while (nextLine < endLine) {
        const cur = state.src.slice(state.bMarks[nextLine], state.eMarks[nextLine]);
        lines.push(cur);
        if (/<\/script\s*>/i.test(cur)) {
          nextLine++;
          break;
        }
        nextLine++;
      }

      if (silent) return true;
      const token = state.push("html_comment_block", "div", 0);
      token.content = lines.join("\n");
      token.info = "sanitized-script";
      state.line = nextLine;
      return true;
    }
  );

  // Inline HTML comment <!-- ... --> & Obsidian comment %% ... %% & inline <script>
  md.inline.ruler.before("escape", "inline_comments", (state, silent) => {
    const start = state.pos;
    const src = state.src;

    if (src.startsWith("<!--", start)) {
      const end = src.indexOf("-->", start + 4);
      if (end !== -1) {
        if (!silent) {
          const token = state.push("html_comment_inline", "span", 0);
          token.content = src.slice(start + 4, end);
          token.info = "html";
        }
        state.pos = end + 3;
        return true;
      }
    }

    if (src.startsWith("%%", start)) {
      const end = src.indexOf("%%", start + 2);
      if (end !== -1 && end > start + 2) {
        if (!silent) {
          const token = state.push("html_comment_inline", "span", 0);
          token.content = src.slice(start + 2, end);
          token.info = "obsidian";
        }
        state.pos = end + 2;
        return true;
      }
    }

    if (/^<script\b/i.test(src.slice(start))) {
      const closeMatch = /<\/script\s*>/i.exec(src.slice(start));
      if (closeMatch) {
        const end = start + closeMatch.index + closeMatch[0].length;
        if (!silent) {
          const token = state.push("html_comment_inline", "span", 0);
          token.content = src.slice(start, end);
          token.info = "sanitized-script";
        }
        state.pos = end;
        return true;
      }
    }

    return false;
  });

  md.renderer.rules.html_comment_block = (tokens, idx) => {
    const t = tokens[idx];
    return `<div data-type="html-comment" data-syntax="${escapeHtmlAttr(t.info || "html")}" data-comment="${escapeHtmlAttr(t.content)}"></div>\n`;
  };

  md.renderer.rules.html_comment_inline = (tokens, idx) => {
    const t = tokens[idx];
    return `<span data-type="html-comment-inline" data-syntax="${escapeHtmlAttr(t.info || "html")}" data-comment="${escapeHtmlAttr(t.content)}"></span>`;
  };
}

/**
 * 3. Safe Native HTML Plugin:
 *    - <details><summary>...</summary> ... </details>
 *    - <table>...</table>
 *    - <img src="..." alt="..." width="..." height="...">
 *    - <br>, <kbd>, <mark>, <sub>, <sup>, <del>, <s>
 */
function safeHtmlPlugin(md: MarkdownIt) {
  // Block <details>
  md.block.ruler.before(
    "html_block",
    "safe_details_block",
    (state, startLine, endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const first = state.src.slice(startPos, maxPos).trim();
      if (!/^<details\b[^>]*>/i.test(first)) return false;

      let nextLine = startLine;
      let depth = 0;
      const lines: string[] = [];
      let foundClose = false;

      while (nextLine < endLine) {
        const line = state.src.slice(state.bMarks[nextLine], state.eMarks[nextLine]);
        lines.push(line);
        const opens = (line.match(/<details\b[^>]*>/gi) || []).length;
        const closes = (line.match(/<\/details\s*>/gi) || []).length;
        depth += opens - closes;
        nextLine++;
        if (depth <= 0) {
          foundClose = true;
          break;
        }
      }

      if (!foundClose) return false;
      if (silent) return true;

      const raw = lines.join("\n");
      const inner = raw
        .replace(/^<details\b[^>]*>/i, "")
        .replace(/<\/details\s*>\s*$/i, "")
        .trim();

      let summary = "详情";
      let bodyMd = inner;
      const summaryMatch = /<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/i.exec(inner);
      if (summaryMatch) {
        summary = summaryMatch[1].trim() || "详情";
        bodyMd = (
          inner.slice(0, summaryMatch.index) +
          inner.slice(summaryMatch.index + summaryMatch[0].length)
        ).trim();
      }

      const token = state.push("safe_details_block", "div", 0);
      token.meta = { summary, bodyMd };
      state.line = nextLine;
      return true;
    }
  );

  // Block aligned / custom-width table wrapper:
  // <div align="left|center|right" data-col-widths="120,240"> ...table... </div>
  // or <div data-col-widths="120,240"> ...table... </div>
  md.block.ruler.before(
    "html_block",
    "safe_html_aligned_table_block",
    (state, startLine, endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const first = state.src.slice(startPos, maxPos).trim();
      if (!/^<div\b[^>]*>\s*$/i.test(first)) return false;

      const alignMatch = /\balign\s*=\s*["']?(left|center|right)["']?/i.exec(first);
      const widthsMatch = /\bdata-col-widths\s*=\s*["']?([0-9,\s]+)["']?/i.exec(first);
      if (!alignMatch && !widthsMatch) return false;

      let nextLine = startLine + 1;
      const innerLines: string[] = [];
      let foundClose = false;
      while (nextLine < endLine) {
        const raw = state.src.slice(state.bMarks[nextLine], state.eMarks[nextLine]);
        if (/^\s*<\/div\s*>\s*$/i.test(raw)) {
          foundClose = true;
          nextLine++;
          break;
        }
        innerLines.push(raw);
        nextLine++;
      }

      if (!foundClose) return false;
      const innerMd = innerLines.join("\n").trim();
      // Only handle <div> wrappers that actually contain a table
      if (
        !/^\|.+\|/m.test(innerMd) &&
        !/^<table\b/i.test(innerMd)
      ) {
        return false;
      }
      if (silent) return true;

      const token = state.push("safe_html_aligned_table", "div", 0);
      token.content = innerMd;
      token.meta = {
        align: alignMatch ? alignMatch[1].toLowerCase() : "",
        colWidths: widthsMatch ? widthsMatch[1].replace(/\s+/g, "") : "",
      };
      state.line = nextLine;
      return true;
    }
  );

  // Block <table>...</table>
  md.block.ruler.before(
    "html_block",
    "safe_html_table",
    (state, startLine, endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const first = state.src.slice(startPos, maxPos).trim();
      if (!/^<table\b[^>]*>/i.test(first)) return false;

      let nextLine = startLine;
      const lines: string[] = [];
      let foundClose = false;
      while (nextLine < endLine) {
        const line = state.src.slice(state.bMarks[nextLine], state.eMarks[nextLine]);
        lines.push(line);
        nextLine++;
        if (/<\/table\s*>/i.test(line)) {
          foundClose = true;
          break;
        }
      }

      if (!foundClose) return false;
      if (silent) return true;

      const token = state.push("safe_html_table", "table", 0);
      token.content = lines.join("\n");
      state.line = nextLine;
      return true;
    }
  );

  // Block aligned image wrapper: <p align="left|center|right"><img ...></p> or <div align="..."><img ...></div>
  md.block.ruler.before(
    "html_block",
    "safe_html_aligned_img_block",
    (state, startLine, _endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const line = state.src.slice(startPos, maxPos).trim();
      const match =
        /^<(p|div)\b[^>]*\balign\s*=\s*["']?(left|center|right)["']?[^>]*>\s*<img\b([^>]*?)\/?>\s*<\/\1\s*>$/i.exec(
          line
        );
      if (!match) return false;
      if (silent) return true;

      const token = state.push("safe_html_img", "img", 0);
      token.content = match[3];
      token.meta = { align: match[2].toLowerCase() };
      state.line = startLine + 1;
      return true;
    }
  );

  // Block standalone <img ...>
  md.block.ruler.before(
    "html_block",
    "safe_html_img_block",
    (state, startLine, _endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const line = state.src.slice(startPos, maxPos).trim();
      const match = /^<img\b([^>]*?)\/?>$/i.exec(line);
      if (!match) return false;
      if (silent) return true;

      const token = state.push("safe_html_img", "img", 0);
      token.content = match[1];
      state.line = startLine + 1;
      return true;
    }
  );

  // Inline safe HTML: <br>, <img ...>, <kbd>...</kbd>, <mark>...</mark>, <sub>, <sup>, <del>, <s>
  md.inline.ruler.before("escape", "safe_html_inline", (state, silent) => {
    const start = state.pos;
    const rest = state.src.slice(start);
    if (!rest.startsWith("<")) return false;

    // <br> / <br/>
    const brMatch = /^<br\s*\/?>/i.exec(rest);
    if (brMatch) {
      if (!silent) {
        state.push("hardbreak", "br", 0);
      }
      state.pos = start + brMatch[0].length;
      return true;
    }

    // Inline <img ...>
    const imgMatch = /^<img\b([^>]*?)\/?>/i.exec(rest);
    if (imgMatch) {
      if (!silent) {
        const token = state.push("safe_html_img", "img", 0);
        token.content = imgMatch[1];
      }
      state.pos = start + imgMatch[0].length;
      return true;
    }

    // Paired safe inline tags: kbd, mark, sub, sup, del, s
    const tagMatch =
      /^<(kbd|mark|sub|sup|del|s)\b[^>]*>([\s\S]*?)<\/\1\s*>/i.exec(rest);
    if (tagMatch) {
      const tag = tagMatch[1].toLowerCase();
      const inner = tagMatch[2];
      if (!silent) {
        const htmlTag = tag === "del" ? "s" : tag;
        const open = state.push(`safe_${htmlTag}_open`, htmlTag, 1);
        open.markup = `<${tag}>`;
        const text = state.push("text", "", 0);
        text.content = inner;
        const close = state.push(`safe_${htmlTag}_close`, htmlTag, -1);
        close.markup = `</${tag}>`;
      }
      state.pos = start + tagMatch[0].length;
      return true;
    }

    return false;
  });

  function parseHtmlAttr(attrStr: string, name: string): string {
    const re = new RegExp(
      `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
      "i"
    );
    const m = re.exec(attrStr);
    return m ? m[1] ?? m[2] ?? m[3] ?? "" : "";
  }

  md.renderer.rules.safe_html_img = (tokens, idx) => {
    const token = tokens[idx];
    const attrs = token.content;
    const src = parseHtmlAttr(attrs, "src");
    const alt = parseHtmlAttr(attrs, "alt");
    const title = parseHtmlAttr(attrs, "title");
    const width = parseHtmlAttr(attrs, "width");
    const height = parseHtmlAttr(attrs, "height");
    const align =
      (token.meta as { align?: string } | null)?.align ||
      parseHtmlAttr(attrs, "data-align") ||
      "";
    const parts = [
      `src="${escapeHtmlAttr(src)}"`,
      `data-md-src="${escapeHtmlAttr(src)}"`,
      `alt="${escapeHtmlAttr(alt)}"`,
    ];
    if (title) parts.push(`title="${escapeHtmlAttr(title)}"`);
    if (width) parts.push(`width="${escapeHtmlAttr(width)}"`);
    if (height) parts.push(`height="${escapeHtmlAttr(height)}"`);
    if (align && ["left", "center", "right"].includes(align.toLowerCase())) {
      parts.push(`data-align="${align.toLowerCase()}"`);
    }
    return `<img ${parts.join(" ")} />\n`;
  };

  md.renderer.rules.safe_details_block = (tokens, idx) => {
    const { summary, bodyMd } = tokens[idx].meta as {
      summary: string;
      bodyMd: string;
    };
    const bodyHtml = bodyMd ? md.render(bodyMd) : "<p></p>";
    return `<div data-type="details-block" data-summary="${escapeHtmlAttr(summary)}">${bodyHtml}</div>\n`;
  };

  md.renderer.rules.safe_html_aligned_table = (tokens, idx) => {
    const align = tokens[idx].meta?.align || "";
    const colWidths = tokens[idx].meta?.colWidths || "";
    const rendered = md.render(tokens[idx].content);
    const attrs: string[] = [];
    if (align) attrs.push(`data-table-align="${escapeHtmlAttr(align)}"`);
    if (colWidths) attrs.push(`data-col-widths="${escapeHtmlAttr(colWidths)}"`);
    if (attrs.length === 0) return rendered;
    return rendered.replace(/<table\b/i, `<table ${attrs.join(" ")}`);
  };

  md.renderer.rules.safe_html_table = (tokens, idx) => {
    const raw = tokens[idx].content;
    // Sanitize: extract rows and th/td cells safely (strips scripts/event handlers)
    const rowMatches = raw.match(/<tr\b[^>]*>[\s\S]*?<\/tr\s*>/gi) || [];
    if (rowMatches.length === 0) return "";
    const renderedRows = rowMatches.map((rowHtml) => {
      const cells = rowHtml.match(/<(th|td)\b[^>]*>[\s\S]*?<\/\1\s*>/gi) || [];
      const renderedCells = cells.map((cellHtml) => {
        const m = /^<(th|td)\b([^>]*)>([\s\S]*?)<\/\1\s*>$/i.exec(cellHtml);
        if (!m) return "";
        const tag = m[1].toLowerCase();
        const inner = m[3].trim();
        return `<${tag}>${md.renderInline(inner)}</${tag}>`;
      });
      return `<tr>${renderedCells.join("")}</tr>`;
    });
    return `<table><tbody>${renderedRows.join("")}</tbody></table>\n`;
  };
}

/**
 * 4. Comprehensive Math Plugin:
 *    - Block: $$ ... $$, \[ ... \]
 *    - Inline: $`...`$ (GitHub), \( ... \) (LaTeX), $ ... $ (currency-safe)
 */
function mathPlugin(md: MarkdownIt) {
  // Block math: $$ ... $$ or \[ ... \]
  md.block.ruler.before(
    "fence",
    "math_block",
    (state, startLine, endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      if (startPos + 2 > maxPos) return false;

      const openMarker = state.src.slice(startPos, startPos + 2);
      const isDollar = openMarker === "$$";
      const isBracket = openMarker === "\\[";
      if (!isDollar && !isBracket) return false;

      const closeMarker = isDollar ? "$$" : "\\]";
      const delimType = isDollar ? "dollar" : "bracket";
      const firstLineRest = state.src.slice(startPos + 2, maxPos).trim();

      // Single-line $$ latex $$ or \[ latex \]
      if (
        firstLineRest.endsWith(closeMarker) &&
        firstLineRest.length >= closeMarker.length
      ) {
        if (silent) return true;
        const content = firstLineRest.slice(0, -closeMarker.length).trim();
        const token = state.push("math_block", "div", 0);
        token.content = content;
        token.info = delimType;
        token.map = [startLine, startLine + 1];
        state.line = startLine + 1;
        return true;
      }

      // Multi-line block math
      let nextLine = startLine + 1;
      let foundClose = false;
      const lines: string[] = [];
      if (firstLineRest.length > 0) {
        lines.push(firstLineRest);
      }

      while (nextLine < endLine) {
        const pos = state.bMarks[nextLine] + state.tShift[nextLine];
        const lineMax = state.eMarks[nextLine];
        const lineText = state.src.slice(pos, lineMax);
        const trimmed = lineText.trim();
        if (trimmed === closeMarker || trimmed.endsWith(closeMarker)) {
          if (trimmed.length > closeMarker.length) {
            lines.push(trimmed.slice(0, -closeMarker.length).trim());
          }
          foundClose = true;
          break;
        }
        lines.push(lineText);
        nextLine++;
      }

      if (!foundClose) return false;
      if (silent) return true;

      const token = state.push("math_block", "div", 0);
      token.content = lines.join("\n").trim();
      token.info = delimType;
      token.map = [startLine, nextLine + 1];
      state.line = nextLine + 1;
      return true;
    }
  );

  // Inline math BEFORE escape so \(...\) and $`...`$ work cleanly
  md.inline.ruler.before("escape", "math_inline", (state, silent) => {
    const start = state.pos;
    const src = state.src;

    // 1) GitHub-style inline math: $`...`$
    if (src.slice(start, start + 2) === "$`") {
      const end = src.indexOf("`$", start + 2);
      if (end !== -1 && end > start + 2) {
        const latex = src.slice(start + 2, end).trim();
        if (latex && !latex.includes("\n")) {
          if (!silent) {
            const token = state.push("math_inline", "span", 0);
            token.content = latex;
            token.info = "github";
          }
          state.pos = end + 2;
          return true;
        }
      }
      return false;
    }

    // 2) LaTeX parenthesis inline math: \(...\)
    if (src.slice(start, start + 2) === "\\(") {
      const end = src.indexOf("\\)", start + 2);
      if (end !== -1 && end > start + 2) {
        const latex = src.slice(start + 2, end).trim();
        if (latex && !latex.includes("\n")) {
          if (!silent) {
            const token = state.push("math_inline", "span", 0);
            token.content = latex;
            token.info = "paren";
          }
          state.pos = end + 2;
          return true;
        }
      }
      return false;
    }

    // 3) Standard $...$ inline math (currency-safe)
    if (src[start] !== "$") return false;
    if (src[start + 1] === "$") return false;
    if (src[start + 1] === " " || src[start + 1] === "\t") return false;

    let pos = start + 1;
    let found = false;
    while (pos < state.posMax) {
      if (src[pos] === "\\" && pos + 1 < state.posMax) {
        pos += 2;
        continue;
      }
      if (src[pos] === "\n") return false;
      if (src[pos] === "$") {
        // Closing $ must not be preceded by space, and must not be followed by a digit (currency like $5...$4)
        const nextChar = src[pos + 1] || "";
        if (
          pos > start + 1 &&
          src[pos - 1] !== " " &&
          !/^\d$/.test(nextChar)
        ) {
          found = true;
          break;
        }
        return false;
      }
      pos++;
    }

    if (!found) return false;
    const latex = src.slice(start + 1, pos);
    if (!latex.trim()) return false;

    if (!silent) {
      const token = state.push("math_inline", "span", 0);
      token.content = latex;
      token.info = "dollar";
    }
    state.pos = pos + 1;
    return true;
  });

  md.renderer.rules.math_block = (tokens, idx) => {
    const t = tokens[idx];
    return `<div data-type="math-block" data-latex="${escapeHtmlAttr(t.content)}" data-delim="${escapeHtmlAttr(t.info || "dollar")}"></div>\n`;
  };

  md.renderer.rules.math_inline = (tokens, idx) => {
    const t = tokens[idx];
    return `<span data-type="math-inline" data-latex="${escapeHtmlAttr(t.content)}" data-delim="${escapeHtmlAttr(t.info || "dollar")}"></span>`;
  };
}

/**
 * 5. Highlight (==text==), Subscript (~text~ - Scheme A), Superscript (^text^)
 */
function textMarksPlugin(md: MarkdownIt) {
  // ==highlight==
  md.inline.ruler.after("emphasis", "mark_highlight", (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== "==") return false;
    const end = state.src.indexOf("==", start + 2);
    if (end === -1 || end === start + 2) return false;
    const inner = state.src.slice(start + 2, end);
    if (inner.includes("\n")) return false;
    if (!silent) {
      const open = state.push("mark_open", "mark", 1);
      open.markup = "==";
      const text = state.push("text", "", 0);
      text.content = inner;
      const close = state.push("mark_close", "mark", -1);
      close.markup = "==";
    }
    state.pos = end + 2;
    return true;
  });

  // Scheme A + GFM single-tilde fallback:
  // - Single tilde WITHOUT spaces (~2~, ~i~) -> Subscript (<sub>)
  // - Single tilde WITH spaces (~Single-tilde GFM strikethrough~) -> Strikethrough (<s>)
  md.inline.ruler.after("strikethrough", "subscript_tilde", (state, silent) => {
    const start = state.pos;
    const src = state.src;
    if (src[start] !== "~" || src[start + 1] === "~") return false;
    if (start > 0 && src[start - 1] === "~") return false;
    if (
      start + 1 >= state.posMax ||
      src[start + 1] === " " ||
      src[start + 1] === "\t" ||
      src[start + 1] === "\n"
    ) {
      return false;
    }

    let pos = start + 1;
    let hasSpace = false;
    let found = false;
    while (pos < state.posMax) {
      if (src[pos] === "\n") return false;
      if (src[pos] === " " || src[pos] === "\t") {
        hasSpace = true;
      }
      if (src[pos] === "\\" && pos + 1 < state.posMax) {
        pos += 2;
        continue;
      }
      if (src[pos] === "~") {
        if (src[pos + 1] === "~") return false;
        if (pos > start + 1 && src[pos - 1] !== " " && src[pos - 1] !== "\t") {
          found = true;
          break;
        }
        return false;
      }
      pos++;
    }
    if (!found || pos === start + 1) return false;
    const content = src.slice(start + 1, pos).replace(/\\(.)/g, "$1");
    if (!silent) {
      if (hasSpace) {
        // Phrase containing spaces -> GFM single-tilde strikethrough
        const open = state.push("s_open", "s", 1);
        open.markup = "~";
        const t = state.push("text", "", 0);
        t.content = content;
        const close = state.push("s_close", "s", -1);
        close.markup = "~";
      } else {
        // Compact token without spaces -> Scheme A subscript (e.g. H~2~O)
        state.push("sub_open", "sub", 1);
        const t = state.push("text", "", 0);
        t.content = content;
        state.push("sub_close", "sub", -1);
      }
    }
    state.pos = pos + 1;
    return true;
  });

  // ^superscript^
  md.inline.ruler.after("subscript_tilde", "superscript_caret", (state, silent) => {
    const start = state.pos;
    const src = state.src;
    if (src[start] !== "^") return false;
    // Don't consume Obsidian block IDs at end of line (preceded by space and no closing ^)
    let pos = start + 1;
    while (pos < state.posMax) {
      if (src[pos] === " " || src[pos] === "\n" || src[pos] === "\t") {
        return false;
      }
      if (src[pos] === "\\" && pos + 1 < state.posMax) {
        pos += 2;
        continue;
      }
      if (src[pos] === "^") break;
      pos++;
    }
    if (pos >= state.posMax || pos === start + 1) return false;
    const content = src.slice(start + 1, pos).replace(/\\(.)/g, "$1");
    if (!silent) {
      state.push("sup_open", "sup", 1);
      const t = state.push("text", "", 0);
      t.content = content;
      state.push("sup_close", "sup", -1);
    }
    state.pos = pos + 1;
    return true;
  });
}

/**
 * 6. Footnotes Plugin ([^id] references + [^id]: multi-paragraph definitions)
 */
function footnotePlugin(md: MarkdownIt) {
  // Block rule: [^id]: definition (with multi-line / multi-paragraph 4-space continuation)
  md.block.ruler.before(
    "reference",
    "footnote_def",
    (state, startLine, endLine, silent) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const line = state.src.slice(startPos, maxPos);
      const match = /^\[\^([^\s\]]+)\]:\s*(.*)$/.exec(line);
      if (!match) return false;
      if (silent) return true;

      const id = match[1];
      const bodyLines = [match[2]];
      let nextLine = startLine + 1;

      while (nextLine < endLine) {
        const rawLine = state.src.slice(state.bMarks[nextLine], state.eMarks[nextLine]);
        if (rawLine.trim() === "") {
          // Peek ahead: if following non-empty line is indented >= 4 spaces or tab, include blank line
          let peek = nextLine + 1;
          while (
            peek < endLine &&
            state.src.slice(state.bMarks[peek], state.eMarks[peek]).trim() === ""
          ) {
            peek++;
          }
          if (peek < endLine) {
            const peekRaw = state.src.slice(state.bMarks[peek], state.eMarks[peek]);
            if (/^(?: {4}|\t)/.test(peekRaw)) {
              bodyLines.push("");
              nextLine++;
              continue;
            }
          }
          break;
        }
        if (/^(?: {4}|\t)/.test(rawLine)) {
          bodyLines.push(rawLine.replace(/^(?: {4}|\t)/, ""));
          nextLine++;
        } else if (
          !/^\[\^[^\s\]]+\]:/.test(rawLine.trim()) &&
          !/^#{1,6}\s/.test(rawLine.trim()) &&
          bodyLines[bodyLines.length - 1] !== ""
        ) {
          // Lazy continuation line right after previous line
          bodyLines.push(rawLine.trim());
          nextLine++;
        } else {
          break;
        }
      }

      const token = state.push("footnote_def", "div", 0);
      token.meta = { id, bodyMd: bodyLines.join("\n").trim() };
      state.line = nextLine;
      return true;
    }
  );

  // Inline rule: [^id]
  md.inline.ruler.before("link", "footnote_ref", (state, silent) => {
    const start = state.pos;
    const src = state.src;
    if (src.slice(start, start + 2) !== "[^") return false;
    const close = src.indexOf("]", start + 2);
    if (close === -1 || close === start + 2) return false;
    const id = src.slice(start + 2, close);
    if (/\s/.test(id)) return false;
    // Do not match definition syntax [^id]:
    if (src[close + 1] === ":") return false;

    if (!silent) {
      const token = state.push("footnote_ref", "span", 0);
      token.content = id;
    }
    state.pos = close + 1;
    return true;
  });

  md.renderer.rules.footnote_ref = (tokens, idx) => {
    const id = tokens[idx].content;
    return `<span data-type="footnote-ref" data-id="${escapeHtmlAttr(id)}"></span>`;
  };

  md.renderer.rules.footnote_def = (tokens, idx) => {
    const { id, bodyMd } = tokens[idx].meta as { id: string; bodyMd: string };
    const bodyHtml = bodyMd ? md.render(bodyMd) : "<p></p>";
    return `<div data-type="footnote-def" data-id="${escapeHtmlAttr(id)}">${bodyHtml}</div>\n`;
  };
}

/**
 * 7. Definition Lists Plugin (Term \n : Definition)
 */
function defListPlugin(md: MarkdownIt) {
  md.block.ruler.before(
    "paragraph",
    "def_list",
    (state, startLine, endLine, silent) => {
      if (startLine + 1 >= endLine) return false;
      const termLine = state.src
        .slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine])
        .trim();
      if (!termLine || termLine.startsWith(":") || termLine.startsWith("#")) {
        return false;
      }

      const nextRaw = state.src
        .slice(state.bMarks[startLine + 1] + state.tShift[startLine + 1], state.eMarks[startLine + 1])
        .trim();
      if (!/^:\s+/.test(nextRaw)) return false;

      if (silent) return true;

      const entries: { term: string; defs: string[] }[] = [];
      let curLine = startLine;

      while (curLine < endLine) {
        // Skip single blank line between consecutive definition items
        if (
          state.src.slice(state.bMarks[curLine], state.eMarks[curLine]).trim() === ""
        ) {
          if (curLine + 2 < endLine) {
            const pTerm = state.src
              .slice(state.bMarks[curLine + 1], state.eMarks[curLine + 1])
              .trim();
            const pDef = state.src
              .slice(state.bMarks[curLine + 2], state.eMarks[curLine + 2])
              .trim();
            if (pTerm && !pTerm.startsWith(":") && /^:\s+/.test(pDef)) {
              curLine++;
              continue;
            }
          }
          break;
        }

        const tLine = state.src
          .slice(state.bMarks[curLine] + state.tShift[curLine], state.eMarks[curLine])
          .trim();
        if (curLine + 1 >= endLine) break;
        const dLine = state.src
          .slice(state.bMarks[curLine + 1] + state.tShift[curLine + 1], state.eMarks[curLine + 1])
          .trim();
        if (!tLine || !/^:\s+/.test(dLine)) break;

        const defs: string[] = [];
        curLine++;
        while (curLine < endLine) {
          const dl = state.src
            .slice(state.bMarks[curLine] + state.tShift[curLine], state.eMarks[curLine])
            .trim();
          const m = /^:\s+(.*)$/.exec(dl);
          if (!m) break;
          defs.push(m[1]);
          curLine++;
        }
        entries.push({ term: tLine, defs });
      }

      if (entries.length === 0) return false;
      const token = state.push("def_list", "dl", 0);
      token.meta = entries;
      state.line = curLine;
      return true;
    }
  );

  md.renderer.rules.def_list = (tokens, idx) => {
    const entries = tokens[idx].meta as { term: string; defs: string[] }[];
    const items = entries
      .map((e) => {
        const dt = `<dt>${md.renderInline(e.term)}</dt>`;
        const dds = e.defs
          .map((d) => `<dd><p>${md.renderInline(d)}</p></dd>`)
          .join("");
        return dt + dds;
      })
      .join("\n");
    return `<dl>\n${items}\n</dl>\n`;
  };
}

/**
 * 8. Obsidian Wiki-links ([[...]]), Image/Note Embeds (![[...]]), Inline Tags (#tag), Block IDs (^id)
 */
function obsidianPlugin(md: MarkdownIt) {
  // ![[embed]] and [[wiki-link]]
  md.inline.ruler.before("image", "obsidian_wikilink", (state, silent) => {
    const start = state.pos;
    const src = state.src;
    const isEmbed = src.slice(start, start + 3) === "![[";
    const isLink = !isEmbed && src.slice(start, start + 2) === "[[";
    if (!isEmbed && !isLink) return false;

    const openLen = isEmbed ? 3 : 2;
    const close = src.indexOf("]]", start + openLen);
    if (close === -1 || close === start + openLen) return false;

    const rawInner = src.slice(start + openLen, close);
    if (rawInner.includes("\n")) return false;

    const pipeIdx = rawInner.indexOf("|");
    const target = (pipeIdx >= 0 ? rawInner.slice(0, pipeIdx) : rawInner).trim();
    const alias = (pipeIdx >= 0 ? rawInner.slice(pipeIdx + 1) : "").trim();

    if (!silent) {
      // If it's an image embed like ![[assets/Pasted image.png]], render as LocalImage!
      if (isEmbed && IMAGE_EXT_RE.test(target)) {
        const token = state.push("obsidian_image_embed", "img", 0);
        token.meta = { target, alias };
      } else {
        const token = state.push("obsidian_wikilink", "span", 0);
        token.meta = { target, alias, embed: isEmbed };
      }
    }

    state.pos = close + 2;
    return true;
  });

  // Inline tags: #project/alpha #status-review (after escape so \#not-a-tag is untouched)
  md.inline.ruler.after("escape", "obsidian_tag", (state, silent) => {
    const start = state.pos;
    const src = state.src;
    if (src[start] !== "#") return false;
    // Must be at start of string or preceded by whitespace
    if (start > 0 && !/\s/.test(src[start - 1])) return false;
    const rest = src.slice(start);
    const match = /^#([A-Za-z\u4e00-\u9fff_][A-Za-z0-9_\-/\u4e00-\u9fff]*)/.exec(rest);
    if (!match) return false;

    if (!silent) {
      const token = state.push("obsidian_tag", "span", 0);
      token.content = match[1];
    }
    state.pos = start + match[0].length;
    return true;
  });

  // Block ID at end of inline: " ^compatibility-block"
  md.inline.ruler.after("obsidian_tag", "obsidian_block_id", (state, silent) => {
    const start = state.pos;
    const src = state.src;
    if (src[start] !== "^") return false;
    if (start === 0 || !/\s/.test(src[start - 1])) return false;
    const rest = src.slice(start);
    const match = /^\^([A-Za-z0-9-]+)(?=\s*$|\s*\n)/.exec(rest);
    if (!match) return false;

    if (!silent) {
      const token = state.push("obsidian_block_id", "span", 0);
      token.content = match[1];
    }
    state.pos = start + match[0].length;
    return true;
  });

  md.renderer.rules.obsidian_image_embed = (tokens, idx) => {
    const { target, alias } = tokens[idx].meta as {
      target: string;
      alias: string;
    };
    return `<img src="${escapeHtmlAttr(target)}" data-md-src="${escapeHtmlAttr(target)}" data-obsidian-embed="true" alt="${escapeHtmlAttr(alias || target)}" />`;
  };

  md.renderer.rules.obsidian_wikilink = (tokens, idx) => {
    const { target, alias, embed } = tokens[idx].meta as {
      target: string;
      alias: string;
      embed: boolean;
    };
    return `<span data-type="wiki-link" data-target="${escapeHtmlAttr(target)}" data-alias="${escapeHtmlAttr(alias)}" data-embed="${embed ? "true" : "false"}"></span>`;
  };

  md.renderer.rules.obsidian_tag = (tokens, idx) => {
    const tag = tokens[idx].content;
    return `<span data-type="obsidian-tag" data-tag="${escapeHtmlAttr(tag)}"></span>`;
  };

  md.renderer.rules.obsidian_block_id = (tokens, idx) => {
    const id = tokens[idx].content;
    return `<span data-type="block-id" data-id="${escapeHtmlAttr(id)}"></span>`;
  };
}

/**
 * 8b. Todo Metadata Plugin: [P0]..[P3] priority badges & @ddl(YYYY-MM-DD) due-date badges
 */
function todoMetaPlugin(md: MarkdownIt) {
  md.inline.ruler.before("link", "todo_priority_badge", (state, silent) => {
    const start = state.pos;
    const rest = state.src.slice(start);
    const match = /^\[(P[0-3])\](?![(\[:])/i.exec(rest);
    if (!match) return false;
    if (!silent) {
      const token = state.push("todo_priority_badge", "span", 0);
      token.content = match[1].toUpperCase();
    }
    state.pos = start + match[0].length;
    return true;
  });

  md.inline.ruler.before("link", "todo_ddl_badge", (state, silent) => {
    const start = state.pos;
    const rest = state.src.slice(start);
    const match = /^@ddl\((\d{4}-\d{2}-\d{2})\)/i.exec(rest);
    if (!match) return false;
    if (!silent) {
      const token = state.push("todo_ddl_badge", "span", 0);
      token.content = match[1];
    }
    state.pos = start + match[0].length;
    return true;
  });

  md.renderer.rules.todo_priority_badge = (tokens, idx) => {
    const level = tokens[idx].content;
    return `<span data-type="priority-badge" data-level="${escapeHtmlAttr(level)}"></span>`;
  };

  md.renderer.rules.todo_ddl_badge = (tokens, idx) => {
    const date = tokens[idx].content;
    return `<span data-type="ddl-badge" data-date="${escapeHtmlAttr(date)}"></span>`;
  };
}

/**
 * 9. GitHub & Obsidian Callouts (> [!NOTE], > [!WARNING] Title, > [!TIP]-, > [!QUESTION]+)
 */
function calloutPlugin(md: MarkdownIt) {
  md.core.ruler.after("inline", "callout_blocks", (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== "blockquote_open") continue;

      // Find matching blockquote_close
      let depth = 0;
      let closeIdx = -1;
      for (let j = i; j < tokens.length; j++) {
        if (tokens[j].type === "blockquote_open") depth++;
        else if (tokens[j].type === "blockquote_close") {
          depth--;
          if (depth === 0) {
            closeIdx = j;
            break;
          }
        }
      }
      if (closeIdx === -1) continue;

      // Check first paragraph inline content for [!TYPE]([+-])?( title)?
      const pOpen = tokens[i + 1];
      const inline = tokens[i + 2];
      if (pOpen?.type !== "paragraph_open" || inline?.type !== "inline") continue;

      const firstLineMatch =
        /^\[!([A-Za-z]+)\]([+-])?(?:[ \t]+([^\n]*))?(?:\n([\s\S]*))?$/.exec(
          inline.content
        );
      if (!firstLineMatch) continue;

      const calloutType = firstLineMatch[1].toLowerCase();
      const foldChar = firstLineMatch[2] || "";
      const fold =
        foldChar === "-" ? "collapsed" : foldChar === "+" ? "expanded" : "none";
      const customTitle = (firstLineMatch[3] || "").trim();
      const restInline = (firstLineMatch[4] || "").trim();

      // Convert blockquote_open / blockquote_close to callout_open / callout_close
      tokens[i].type = "callout_open";
      tokens[i].tag = "div";
      tokens[i].attrSet("data-type", "callout-block");
      tokens[i].attrSet("data-callout-type", calloutType);
      tokens[i].attrSet("data-title", customTitle);
      tokens[i].attrSet("data-fold", fold);

      tokens[closeIdx].type = "callout_close";
      tokens[closeIdx].tag = "div";

      if (restInline) {
        // Replace first paragraph inline with the remaining text after [!TYPE] line
        inline.content = restInline;
        const newChildren: typeof inline.children = [];
        state.md.inline.parse(restInline, state.md, state.env, newChildren);
        inline.children = newChildren;
      } else {
        // First paragraph was ONLY the [!TYPE] header line -> remove empty paragraph if more blocks follow
        if (closeIdx > i + 4) {
          tokens.splice(i + 1, 3);
        } else {
          inline.content = "";
          inline.children = [];
        }
      }
    }
  });
}

/**
 * 10. GFM Task List plugin supporting arbitrary nesting + explicit <p> wrappers for TipTap TaskItem
 */
function tiptapTaskListPlugin(md: MarkdownIt) {
  md.core.ruler.after("callout_blocks", "tiptap_task_lists", (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== "bullet_list_open") continue;

      let depth = 0;
      const itemIndices: {
        openIdx: number;
        pOpenIdx: number;
        inlineIdx: number;
        pCloseIdx: number;
        checked: boolean;
      }[] = [];

      for (let j = i; j < tokens.length; j++) {
        const t = tokens[j];
        if (t.type === "bullet_list_open" || t.type === "ordered_list_open") {
          depth++;
        } else if (
          t.type === "bullet_list_close" ||
          t.type === "ordered_list_close"
        ) {
          depth--;
          if (depth === 0) break;
        } else if (depth === 1 && t.type === "list_item_open") {
          const pOpen = tokens[j + 1];
          const inline = tokens[j + 2];
          const pClose = tokens[j + 3];
          if (pOpen?.type === "paragraph_open" && inline?.type === "inline") {
            const match = /^\[([ xX])\]\s+/.exec(inline.content);
            if (match) {
              itemIndices.push({
                openIdx: j,
                pOpenIdx: j + 1,
                inlineIdx: j + 2,
                pCloseIdx: pClose?.type === "paragraph_close" ? j + 3 : -1,
                checked: match[1].toLowerCase() === "x",
              });
            }
          }
        }
      }

      if (itemIndices.length > 0) {
        tokens[i].attrSet("data-type", "taskList");
        for (const item of itemIndices) {
          const liToken = tokens[item.openIdx];
          liToken.attrSet("data-type", "taskItem");
          liToken.attrSet("data-checked", item.checked ? "true" : "false");

          // Unhide paragraph tags so TipTap TaskItem cleanly separates text from nested taskLists!
          tokens[item.pOpenIdx].hidden = false;
          if (item.pCloseIdx !== -1) {
            tokens[item.pCloseIdx].hidden = false;
          }

          const inlineToken = tokens[item.inlineIdx];
          inlineToken.content = inlineToken.content.replace(/^\[([ xX])\]\s+/, "");
          if (inlineToken.children && inlineToken.children.length > 0) {
            const firstChild = inlineToken.children[0];
            if (firstChild.type === "text") {
              firstChild.content = firstChild.content.replace(
                /^\[([ xX])\]\s+/,
                ""
              );
            }
          }
        }
      }
    }
  });
}

/**
 * 11. O(1) Table Column Alignment Hoisting:
 *     Moves GFM per-cell style="text-align:..." up to <table data-col-aligns="...">
 *     so 2,000+ row tables have zero redundant cell style attributes and instant O(1) column alignment!
 */
function hoistTableColAlignsPlugin(md: MarkdownIt) {
  md.core.ruler.after("tiptap_task_lists", "hoist_table_col_aligns", (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== "table_open") continue;

      let closeIdx = -1;
      let depth = 0;
      for (let j = i; j < tokens.length; j++) {
        if (tokens[j].type === "table_open") depth++;
        else if (tokens[j].type === "table_close") {
          depth--;
          if (depth === 0) {
            closeIdx = j;
            break;
          }
        }
      }
      if (closeIdx === -1) continue;

      const colAligns: string[] = [];
      let inHeaderRow = false;
      let colIdx = 0;

      for (let j = i + 1; j < closeIdx; j++) {
        const t = tokens[j];
        if (t.type === "thead_open") {
          inHeaderRow = true;
          colIdx = 0;
        } else if (t.type === "thead_close") {
          inHeaderRow = false;
        } else if (t.type === "th_open" || t.type === "td_open") {
          const style = t.attrGet("style") || "";
          const m = /text-align\s*:\s*(left|center|right)/i.exec(style);
          if (inHeaderRow && t.type === "th_open") {
            colAligns[colIdx] = m ? m[1].toLowerCase() : "";
            colIdx++;
          }
          if (m) {
            const remaining = style
              .replace(/text-align\s*:\s*(left|center|right)\s*;?/gi, "")
              .trim();
            if (remaining) {
              t.attrSet("style", remaining);
            } else if (t.attrs) {
              t.attrs = t.attrs.filter(([k]) => k !== "style");
            }
          }
        }
      }

      if (colAligns.some(Boolean)) {
        tokens[i].attrSet("data-col-aligns", colAligns.join(","));
      }
    }
  });
}

function createMarkdownParser(): MarkdownIt {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    breaks: true,
    typographer: false,
  });

  md.use(frontMatterPlugin);
  md.use(commentsAndSanitizePlugin);
  md.use(safeHtmlPlugin);
  md.use(mathPlugin);
  md.use(textMarksPlugin);
  md.use(footnotePlugin);
  md.use(defListPlugin);
  md.use(obsidianPlugin);
  md.use(todoMetaPlugin);
  md.use(calloutPlugin);
  md.use(tiptapTaskListPlugin);
  md.use(hoistTableColAlignsPlugin);

  // Custom fence renderer: route ```mermaid and ```math to dedicated TipTap blocks
  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    const info = token.info
      ? token.info.trim().split(/\s+/)[0].toLowerCase()
      : "";
    if (info === "mermaid") {
      const code = token.content.replace(/\n$/, "");
      return `<div data-type="mermaid-block" data-code="${escapeHtmlAttr(code)}"></div>\n`;
    }
    if (info === "math" || info === "latex" || info === "katex") {
      const latex = token.content.replace(/\n$/, "");
      return `<div data-type="math-block" data-latex="${escapeHtmlAttr(latex)}" data-delim="fence"></div>\n`;
    }
    if (info === "todo-planner") {
      const rawJson = token.content.replace(/\n$/, "");
      return `<div data-type="todo-planner" data-config="${escapeHtmlAttr(rawJson)}"></div>\n`;
    }
    const langAttr = info ? ` class="language-${escapeHtmlAttr(info)}"` : "";
    return `<pre><code${langAttr}>${escapeHtmlText(token.content.replace(/\n$/, ""))}</code></pre>\n`;
  };

  // Preserve original markdown src on images as data-md-src
  md.renderer.rules.image = (tokens, idx) => {
    const token = tokens[idx];
    const src = token.attrGet("src") || "";
    const title = token.attrGet("title") || "";
    const alt =
      token.content || token.children?.map((c) => c.content).join("") || "";
    const titleAttr = title ? ` title="${escapeHtmlAttr(title)}"` : "";
    return `<img src="${escapeHtmlAttr(src)}" data-md-src="${escapeHtmlAttr(src)}" alt="${escapeHtmlAttr(alt)}"${titleAttr} />`;
  };

  return md;
}

const mdParser = createMarkdownParser();

export function markdownToTiptapHtml(markdown: string): string {
  if (!markdown || !markdown.trim()) {
    return "<p></p>";
  }
  return mdParser.render(markdown);
}

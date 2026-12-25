import type { Node as ProseMirrorNode, Mark } from "@tiptap/pm/model";

export interface BlockLineSpan {
  blockIndex: number;
  pos: number;
  startLine: number;
  endLine: number;
}

/**
 * High-performance direct ProseMirror AST -> GFM Markdown serializer
 * with exact top-level block <-> Markdown 1-based line mapping.
 */
export function serializeProseMirrorWithLineMap(doc: ProseMirrorNode): {
  markdown: string;
  spans: BlockLineSpan[];
} {
  const blocks: string[] = [];
  const spans: BlockLineSpan[] = [];
  let currentLine = 1;

  doc.forEach((child, offset, index) => {
    const rendered = serializeBlock(child, "");
    if (rendered !== null) {
      const normalized = rendered.replace(/\n{3,}/g, "\n\n");
      const lineCount = countNewlines(normalized) + 1;
      const startLine = currentLine;
      const endLine = currentLine + lineCount - 1;
      spans.push({
        blockIndex: index,
        pos: offset,
        startLine,
        endLine,
      });
      blocks.push(normalized);
      currentLine = endLine + 2;
    }
  });

  return {
    markdown: blocks.join("\n\n"),
    spans,
  };
}

export function serializeProseMirrorToMarkdown(doc: ProseMirrorNode): string {
  return serializeProseMirrorWithLineMap(doc).markdown;
}

export function findProseMirrorBlockForLine(
  doc: ProseMirrorNode,
  targetLine: number
): BlockLineSpan | null {
  const { spans } = serializeProseMirrorWithLineMap(doc);
  if (spans.length === 0) return null;
  if (targetLine <= 1) return spans[0];

  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (targetLine >= span.startLine && targetLine <= span.endLine) {
      return span;
    }
    const next = spans[i + 1];
    if (next && targetLine > span.endLine && targetLine < next.startLine) {
      return next;
    }
  }
  return spans[spans.length - 1];
}

function countNewlines(str: string): number {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) === 10) n++;
  }
  return n;
}

function serializeBlock(node: ProseMirrorNode, indent: string): string | null {
  switch (node.type.name) {
    case "frontMatter": {
      const yaml = String(node.attrs.yaml || "").trimEnd();
      return `---\n${yaml}\n---`;
    }

    case "htmlComment": {
      const syntax = String(node.attrs.syntax || "html");
      const comment = String(node.attrs.comment || "");
      if (syntax === "obsidian") {
        return `${indent}%%${comment}%%`;
      }
      if (syntax === "sanitized-script") {
        return `${indent}${comment}`;
      }
      return `${indent}<!--${comment}-->`;
    }

    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs.level) || 1, 1), 6);
      const text = serializeInline(node);
      return `${indent}${"#".repeat(level)} ${text}`;
    }

    case "paragraph": {
      const text = serializeInline(node);
      return `${indent}${text}`;
    }

    case "blockquote": {
      const innerBlocks: string[] = [];
      node.forEach((child) => {
        const res = serializeBlock(child, "");
        if (res !== null) innerBlocks.push(res);
      });
      return innerBlocks
        .join("\n\n")
        .split("\n")
        .map((line) => (line.length > 0 ? `${indent}> ${line}` : `${indent}>`))
        .join("\n");
    }

    case "calloutBlock": {
      const type = String(node.attrs.calloutType || "note").toUpperCase();
      const fold = String(node.attrs.fold || "none");
      const foldSuffix =
        fold === "collapsed" ? "-" : fold === "expanded" ? "+" : "";
      const title = String(node.attrs.title || "").trim();
      const headerLine = `${indent}> [!${type}]${foldSuffix}${title ? ` ${title}` : ""}`;
      const innerBlocks: string[] = [];
      node.forEach((child) => {
        const res = serializeBlock(child, "");
        if (res !== null && res.trim() !== "") innerBlocks.push(res);
      });
      if (innerBlocks.length === 0) return headerLine;
      const body = innerBlocks
        .join("\n\n")
        .split("\n")
        .map((line) => (line.length > 0 ? `${indent}> ${line}` : `${indent}>`))
        .join("\n");
      return `${headerLine}\n${body}`;
    }

    case "detailsBlock": {
      const summary = String(node.attrs.summary || "详情");
      const innerBlocks: string[] = [];
      node.forEach((child) => {
        const res = serializeBlock(child, "");
        if (res !== null) innerBlocks.push(res);
      });
      return `${indent}<details>\n${indent}<summary>${summary}</summary>\n\n${innerBlocks.join("\n\n")}\n\n${indent}</details>`;
    }

    case "footnoteDef": {
      const id = String(node.attrs.id || "1");
      const innerBlocks: string[] = [];
      node.forEach((child) => {
        const res = serializeBlock(child, "");
        if (res !== null) innerBlocks.push(res);
      });
      if (innerBlocks.length === 0) return `${indent}[^${id}]: `;
      const [first, ...rest] = innerBlocks;
      if (rest.length === 0) {
        return `${indent}[^${id}]: ${first}`;
      }
      const indentedRest = rest
        .map((blk) =>
          blk
            .split("\n")
            .map((l) => `${indent}    ${l}`)
            .join("\n")
        )
        .join("\n\n");
      return `${indent}[^${id}]: ${first}\n\n${indentedRest}`;
    }

    case "definitionList": {
      const lines: string[] = [];
      node.forEach((child) => {
        if (child.type.name === "definitionTerm") {
          if (lines.length > 0) lines.push("");
          lines.push(`${indent}${serializeInline(child)}`);
        } else if (child.type.name === "definitionDesc") {
          const descParts: string[] = [];
          child.forEach((blk) => {
            const r = serializeBlock(blk, "");
            if (r !== null) descParts.push(r);
          });
          lines.push(`${indent}: ${descParts.join(" ")}`);
        }
      });
      return lines.join("\n");
    }

    case "codeBlock": {
      const lang = String(node.attrs.language || "").trim();
      const raw = node.textContent;
      const fence = raw.includes("```") ? "````" : "```";
      const indentedBody = raw
        .split("\n")
        .map((l) => `${indent}${l}`)
        .join("\n");
      return `${indent}${fence}${lang}\n${indentedBody}\n${indent}${fence}`;
    }

    case "mermaidBlock": {
      const code = String(node.attrs.code || "").trimEnd();
      const indentedBody = code
        .split("\n")
        .map((l: string) => `${indent}${l}`)
        .join("\n");
      return `${indent}\`\`\`mermaid\n${indentedBody}\n${indent}\`\`\``;
    }

    case "todoPlanner": {
      const rawJson = String(node.attrs.rawJson || "{}").trimEnd();
      const indentedBody = rawJson
        .split("\n")
        .map((l: string) => `${indent}${l}`)
        .join("\n");
      return `${indent}\`\`\`todo-planner\n${indentedBody}\n${indent}\`\`\``;
    }

    case "mathBlock": {
      const latex = String(node.attrs.latex || "").trim();
      const delim = String(node.attrs.delim || "dollar");
      const indentedBody = latex
        .split("\n")
        .map((l: string) => `${indent}${l}`)
        .join("\n");
      if (delim === "bracket") {
        return `${indent}\\[\n${indentedBody}\n${indent}\\]`;
      }
      if (delim === "fence") {
        return `${indent}\`\`\`math\n${indentedBody}\n${indent}\`\`\``;
      }
      return `${indent}$$\n${indentedBody}\n${indent}$$`;
    }

    case "horizontalRule": {
      return `${indent}---`;
    }

    case "bulletList": {
      const items: string[] = [];
      node.forEach((item) => {
        items.push(serializeListItem(item, indent, "- ", 2));
      });
      return items.join("\n");
    }

    case "orderedList": {
      const start = Number(node.attrs.start) || 1;
      const items: string[] = [];
      node.forEach((item, _offset, idx) => {
        const marker = `${start + idx}. `;
        items.push(serializeListItem(item, indent, marker, marker.length));
      });
      return items.join("\n");
    }

    case "taskList": {
      const items: string[] = [];
      node.forEach((item) => {
        const checked = Boolean(item.attrs.checked);
        // Critical: nested task lists indent by 2 spaces (matching "- "), NOT 6 spaces!
        items.push(
          serializeListItem(item, indent, checked ? "- [x] " : "- [ ] ", 2)
        );
      });
      return items.join("\n");
    }

    case "table": {
      return serializeTable(node, indent);
    }

    case "image": {
      return `${indent}${serializeImageNode(node)}`;
    }

    default: {
      const text = serializeInline(node);
      return `${indent}${text}`;
    }
  }
}

function serializeListItem(
  item: ProseMirrorNode,
  indent: string,
  marker: string,
  childIndentWidth: number
): string {
  const childIndent = indent + " ".repeat(childIndentWidth);
  const parts: string[] = [];

  item.forEach((child, _offset, idx) => {
    if (idx === 0 && child.type.name === "paragraph") {
      parts.push(`${indent}${marker}${serializeInline(child)}`);
    } else if (
      child.type.name === "bulletList" ||
      child.type.name === "orderedList" ||
      child.type.name === "taskList"
    ) {
      const nested = serializeBlock(child, childIndent);
      if (nested !== null) parts.push(nested);
    } else {
      const block = serializeBlock(child, childIndent);
      if (block !== null) {
        if (idx === 0) {
          parts.push(`${indent}${marker}${block.trimStart()}`);
        } else {
          parts.push(block);
        }
      }
    }
  });

  if (parts.length === 0) {
    return `${indent}${marker}`;
  }
  return parts.join("\n");
}

function serializeTable(table: ProseMirrorNode, indent: string): string {
  const rows: string[][] = [];
  const alignments: (string | null)[] = [];

  // Seed column alignments from O(1) table.attrs.colAligns
  const colAligns = (table.attrs.colAligns || {}) as Record<string, string>;
  for (const [k, v] of Object.entries(colAligns)) {
    const idx = Number(k);
    if (
      Number.isInteger(idx) &&
      idx >= 0 &&
      (v === "left" || v === "center" || v === "right")
    ) {
      alignments[idx] = v;
    }
  }

  table.forEach((row, _rowOffset, rowIdx) => {
    if (row.type.name === "tableRow") {
      const cells: string[] = [];
      row.forEach((cell, _cellOffset, colIdx) => {
        if (!alignments[colIdx] && (rowIdx === 0 || !alignments[colIdx])) {
          const align = cell.attrs.textAlign
            ? String(cell.attrs.textAlign).toLowerCase()
            : null;
          if (align) alignments[colIdx] = align;
        }
        const cellParts: string[] = [];
        cell.forEach((block) => {
          cellParts.push(serializeInline(block));
        });
        const text = cellParts
          .join("<br>")
          .replace(/\|/g, "\\|")
          .replace(/  \n/g, "<br>")
          .replace(/\n/g, "<br>");
        cells.push(text.trim());
      });
      rows.push(cells);
    }
  });

  if (rows.length === 0) return "";
  const colCount = Math.max(...rows.map((r) => r.length), 1);

  const normalizeRow = (r: string[]) => {
    const padded = [...r];
    while (padded.length < colCount) padded.push("");
    return `${indent}| ${padded.join(" | ")} |`;
  };

  const sepCells = Array.from({ length: colCount }, (_, idx) => {
    const a = alignments[idx];
    if (a === "center") return ":---:";
    if (a === "right") return "---:";
    if (a === "left") return ":---";
    return "---";
  });

  const headerLine = normalizeRow(rows[0]);
  const sepLine = `${indent}| ${sepCells.join(" | ")} |`;
  const bodyLines = rows.slice(1).map(normalizeRow);
  const tableMd = [headerLine, sepLine, ...bodyLines].join("\n");

  const tableAlign = table.attrs.tableAlign
    ? String(table.attrs.tableAlign).toLowerCase()
    : "";
  const rawWidths = Array.isArray(table.attrs.colWidths)
    ? (table.attrs.colWidths as number[])
        .map((w) => Math.max(36, Math.round(Number(w) || 80)))
        .filter((n) => Number.isFinite(n))
    : [];
  const divAttrs: string[] = [];
  if (
    tableAlign === "left" ||
    tableAlign === "center" ||
    tableAlign === "right"
  ) {
    divAttrs.push(`align="${tableAlign}"`);
  }
  if (rawWidths.length > 0) {
    divAttrs.push(`data-col-widths="${rawWidths.join(",")}"`);
  }
  if (divAttrs.length > 0) {
    return `${indent}<div ${divAttrs.join(" ")}>\n\n${tableMd}\n\n${indent}</div>`;
  }
  return tableMd;
}

function serializeImageNode(node: ProseMirrorNode): string {
  const mdSrc = String(node.attrs.mdSrc || node.attrs.src || "").trim();
  const alt = String(node.attrs.alt || "");
  const title = String(node.attrs.title || "").trim();
  const width = node.attrs.width ? String(node.attrs.width) : "";
  const height = node.attrs.height ? String(node.attrs.height) : "";
  const align = String(node.attrs.align || "center").toLowerCase();
  const obsidianEmbed = Boolean(node.attrs.obsidianEmbed);

  const hasCustomAlign = align === "left" || align === "right";

  if (hasCustomAlign || width || height) {
    const attrs = [`src="${mdSrc}"`];
    if (alt) attrs.push(`alt="${alt.replace(/"/g, "&quot;")}"`);
    if (width) attrs.push(`width="${width}"`);
    if (height) attrs.push(`height="${height}"`);
    const imgTag = `<img ${attrs.join(" ")}>`;
    if (hasCustomAlign) {
      return `<p align="${align}">${imgTag}</p>`;
    }
    return imgTag;
  }
  if (obsidianEmbed) {
    return `![[${mdSrc}]]`;
  }
  const safeAlt = alt.replace(/\]/g, "\\]");
  if (title) {
    return `![${safeAlt}](${mdSrc} "${title.replace(/"/g, '\\"')}")`;
  }
  return `![${safeAlt}](${mdSrc})`;
}

function serializeInline(node: ProseMirrorNode): string {
  let out = "";
  node.forEach((child) => {
    if (child.isText) {
      out += applyMarks(child.text || "", child.marks);
    } else if (child.type.name === "hardBreak") {
      out += "\n";
    } else if (child.type.name === "image") {
      out += serializeImageNode(child);
    } else if (child.type.name === "mathInline") {
      const latex = String(child.attrs.latex || "").trim();
      const delim = String(child.attrs.delim || "dollar");
      if (delim === "paren") {
        out += `\\(${latex}\\)`;
      } else if (delim === "github") {
        out += `$\`${latex}\`$`;
      } else {
        out += `$${latex}$`;
      }
    } else if (child.type.name === "footnoteRef") {
      out += `[^${String(child.attrs.id || "1")}]`;
    } else if (child.type.name === "wikiLink") {
      const target = String(child.attrs.target || "");
      const alias = String(child.attrs.alias || "");
      const prefix = child.attrs.embed ? "!" : "";
      out += `${prefix}[[${target}${alias ? `|${alias}` : ""}]]`;
    } else if (child.type.name === "obsidianTag") {
      out += `#${String(child.attrs.tag || "")}`;
    } else if (child.type.name === "blockId") {
      out += `^${String(child.attrs.id || "")}`;
    } else if (child.type.name === "priorityBadge") {
      out += `[${String(child.attrs.level || "P1").toUpperCase()}]`;
    } else if (child.type.name === "ddlBadge") {
      out += `@ddl(${String(child.attrs.date || "")})`;
    } else if (child.type.name === "htmlCommentInline") {
      const syntax = String(child.attrs.syntax || "html");
      const comment = String(child.attrs.comment || "");
      if (syntax === "obsidian") out += `%%${comment}%%`;
      else if (syntax === "sanitized-script") out += comment;
      else out += `<!--${comment}-->`;
    } else {
      out += serializeInline(child);
    }
  });
  return out;
}

function applyMarks(text: string, marks: readonly Mark[]): string {
  const hasCode = Boolean(marks?.some((m) => m.type.name === "code"));
  // Preserve escaped non-tags like \#not-a-tag across WYSIWYG <-> Source round-trips
  let result = hasCode
    ? text
    : text.replace(
        /(^|\s)#([A-Za-z\u4e00-\u9fff_][A-Za-z0-9_\-/\u4e00-\u9fff]*)/g,
        "$1\\#$2"
      );

  if (!marks || marks.length === 0) {
    return result;
  }

  if (hasCode) {
    const tickRun = result.includes("`") ? "``" : "`";
    const pad = result.startsWith("`") || result.endsWith("`") ? " " : "";
    result = `${tickRun}${pad}${result}${pad}${tickRun}`;
  }

  for (const mark of marks) {
    switch (mark.type.name) {
      case "bold":
        result = `**${result}**`;
        break;
      case "italic":
        result = `*${result}*`;
        break;
      case "strike":
        result = `~~${result}~~`;
        break;
      case "highlight":
        result = `==${result}==`;
        break;
      case "subscript":
        result = `~${result}~`;
        break;
      case "superscript":
        result = `^${result}^`;
        break;
      case "kbd":
        result = `<kbd>${result}</kbd>`;
        break;
      case "link": {
        const href = mark.attrs.href || "";
        const title = mark.attrs.title ? ` "${mark.attrs.title}"` : "";
        result = `[${result}](${href}${title})`;
        break;
      }
      case "code":
      default:
        break;
    }
  }

  return result;
}

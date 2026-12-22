import type { DocStats, OutlineItem } from "../types/editor";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

/**
 * Extract document headings directly from raw Markdown text (fast, skips fenced code blocks).
 */
export function extractOutlineFromMarkdown(markdown: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  if (!markdown) return items;

  const lines = markdown.split("\n");
  let inFence = false;
  let fenceChar = "";
  let index = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trimStart();

    if (!inFence) {
      if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
        inFence = true;
        fenceChar = trimmed.slice(0, 3);
        continue;
      }
    } else {
      if (trimmed.startsWith(fenceChar)) {
        inFence = false;
        fenceChar = "";
      }
      continue;
    }

    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(trimmed);
    if (match) {
      const level = match[1].length;
      const text = match[2]
        .replace(/[*_`~]/g, "")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .trim();
      if (text) {
        items.push({
          id: `h-${index}-${i + 1}`,
          level,
          text,
          line: i + 1,
          index,
        });
        index++;
      }
    }
  }

  return items;
}

/**
 * Extract headings directly from ProseMirror document (zero Markdown serialization).
 */
export function extractOutlineFromProseMirror(doc: ProseMirrorNode): OutlineItem[] {
  const items: OutlineItem[] = [];
  let index = 0;
  doc.forEach((node) => {
    if (node.type.name === "heading") {
      const text = node.textContent.trim();
      if (text) {
        items.push({
          id: `pm-h-${index}`,
          level: Number(node.attrs.level) || 1,
          text,
          index,
        });
        index++;
      }
    }
  });
  return items;
}

/**
 * Fast CJK + Latin word/character/line/reading-time calculator.
 */
export function computeDocStats(text: string): DocStats {
  if (!text) {
    return { words: 0, chars: 0, lines: 1, readingMinutes: 1 };
  }

  // Count lines without allocating a huge split array
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) lines++;
  }

  const chars = text.replace(/\s/g, "").length;
  // Count CJK characters + Latin/numeric words
  const cjkMatches = text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjk = text.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, " ");
  const latinMatches = nonCjk.match(/[A-Za-z0-9_'-]+/g);
  const latinCount = latinMatches ? latinMatches.length : 0;
  const words = cjkCount + latinCount;
  const readingMinutes = Math.max(1, Math.ceil(words / 260));

  return { words, chars, lines, readingMinutes };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

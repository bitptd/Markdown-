import type { DocStats, OutlineItem } from "../types/editor";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

const MAX_OUTLINE_ITEMS = 600;

/**
 * Zero-split single-pass heading extractor from raw Markdown (fast even on 100k+ lines).
 */
export function extractOutlineFromMarkdown(markdown: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  if (!markdown) return items;

  const len = markdown.length;
  let pos = 0;
  let lineNum = 1;
  let inFence = false;
  let fenceChar = "";
  let index = 0;

  while (pos < len && items.length < MAX_OUTLINE_ITEMS) {
    let nl = markdown.indexOf("\n", pos);
    if (nl === -1) nl = len;

    // Trim leading spaces/tabs without slicing full line unless needed
    let start = pos;
    while (
      start < nl &&
      (markdown.charCodeAt(start) === 32 || markdown.charCodeAt(start) === 9)
    ) {
      start++;
    }

    const firstCode = start < nl ? markdown.charCodeAt(start) : 0;

    if (!inFence) {
      // Check ``` (96) or ~~~ (126)
      if (
        (firstCode === 96 || firstCode === 126) &&
        start + 2 < nl &&
        markdown.charCodeAt(start + 1) === firstCode &&
        markdown.charCodeAt(start + 2) === firstCode
      ) {
        inFence = true;
        fenceChar = firstCode === 96 ? "```" : "~~~";
      } else if (firstCode === 35) {
        // '#' = 35
        const line = markdown.slice(start, nl);
        const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
        if (match) {
          const level = match[1].length;
          const text = match[2]
            .replace(/[*_`~]/g, "")
            .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
            .trim();
          if (text) {
            items.push({
              id: `h-${index}-${lineNum}`,
              level,
              text,
              line: lineNum,
              index,
            });
            index++;
          }
        }
      }
    } else if (
      (firstCode === 96 && fenceChar === "```") ||
      (firstCode === 126 && fenceChar === "~~~")
    ) {
      if (
        start + 2 < nl &&
        markdown.charCodeAt(start + 1) === firstCode &&
        markdown.charCodeAt(start + 2) === firstCode
      ) {
        inFence = false;
        fenceChar = "";
      }
    }

    pos = nl + 1;
    lineNum++;
  }

  return items;
}

/**
 * Extract headings directly from ProseMirror document (zero Markdown serialization).
 */
export function extractOutlineFromProseMirror(
  doc: ProseMirrorNode
): OutlineItem[] {
  const items: OutlineItem[] = [];
  let index = 0;
  doc.forEach((node) => {
    if (items.length >= MAX_OUTLINE_ITEMS) return;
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
 * Zero-allocation single-pass CJK + Latin word/char/line/reading-time calculator.
 * Runs in a few milliseconds even on 100k+ line (5MB+) documents with zero GC pressure.
 */
export function computeDocStats(text: string): DocStats {
  if (!text) {
    return { words: 0, chars: 0, lines: 1, readingMinutes: 1 };
  }

  const len = text.length;
  let lines = 1;
  let chars = 0;
  let cjkCount = 0;
  let latinCount = 0;
  let inLatinWord = false;

  for (let i = 0; i < len; i++) {
    const code = text.charCodeAt(i);
    if (code === 10) {
      lines++;
      inLatinWord = false;
      continue;
    }
    // Whitespace: space, tab, CR, FF, VT
    if (
      code === 32 ||
      code === 9 ||
      code === 13 ||
      code === 12 ||
      code === 11 ||
      code === 160 ||
      code === 0x3000
    ) {
      inLatinWord = false;
      continue;
    }

    chars++;

    // CJK Unified Ideographs
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0xf900 && code <= 0xfaff)
    ) {
      cjkCount++;
      inLatinWord = false;
      continue;
    }

    // Latin alphanumeric word character (A-Z, a-z, 0-9, _, ', -)
    const isLatin =
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      code === 95 ||
      code === 39 ||
      code === 45;

    if (isLatin) {
      if (!inLatinWord) {
        latinCount++;
        inLatinWord = true;
      }
    } else {
      inLatinWord = false;
    }
  }

  const words = cjkCount + latinCount;
  const readingMinutes = Math.max(1, Math.ceil(words / 260));
  return { words, chars, lines, readingMinutes };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

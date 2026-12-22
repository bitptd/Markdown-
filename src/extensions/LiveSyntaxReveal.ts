import { Extension } from "@tiptap/core";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Mark, Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";

export const liveSyntaxKey = new PluginKey<LiveSyntaxState>("liveSyntaxReveal");

interface ActiveExpandedSpan {
  from: number;
  to: number;
}

interface LiveSyntaxState {
  active: ActiveExpandedSpan | null;
}

interface MarkDelimSpec {
  open: string;
  close: string;
}

const SINGLE_MARK_DELIMS: Record<string, MarkDelimSpec> = {
  highlight: { open: "==", close: "==" },
  bold: { open: "**", close: "**" },
  italic: { open: "*", close: "*" },
  strike: { open: "~~", close: "~~" },
  code: { open: "`", close: "`" },
  subscript: { open: "~", close: "~" },
  superscript: { open: "^", close: "^" },
  kbd: { open: "<kbd>", close: "</kbd>" },
};

const REVEALABLE_MARKS = new Set([
  "highlight",
  "bold",
  "italic",
  "strike",
  "code",
  "subscript",
  "superscript",
  "kbd",
  "link",
]);

interface ParsedInlineSyntax {
  markNames: string[];
  openLen: number;
  closeLen: number;
  innerText: string;
  linkHref?: string;
}

/**
 * Parse raw expanded inline Markdown syntax back into structured mark + delimiter lengths.
 * Supports: ***bold+italic***, ==highlight==, **bold**, ~~strike~~, *italic*, `code`, ~sub~, ^sup^, <kbd>...</kbd>, [text](url).
 */
function parseExpandedSyntax(raw: string): ParsedInlineSyntax | null {
  if (!raw || raw.length < 2) return null;

  // ***bold and italic***
  if (raw.startsWith("***") && raw.endsWith("***") && raw.length > 6) {
    const inner = raw.slice(3, -3);
    if (!inner.includes("\n") && inner.trim().length > 0) {
      return {
        markNames: ["bold", "italic"],
        openLen: 3,
        closeLen: 3,
        innerText: inner,
      };
    }
  }

  // ==highlight==
  if (raw.startsWith("==") && raw.endsWith("==") && raw.length > 4) {
    const inner = raw.slice(2, -2);
    if (!inner.includes("\n") && !inner.includes("==")) {
      return {
        markNames: ["highlight"],
        openLen: 2,
        closeLen: 2,
        innerText: inner,
      };
    }
  }

  // **bold** or __bold__
  if (
    ((raw.startsWith("**") && raw.endsWith("**")) ||
      (raw.startsWith("__") && raw.endsWith("__"))) &&
    raw.length > 4
  ) {
    const delim = raw.slice(0, 2);
    const inner = raw.slice(2, -2);
    if (!inner.includes("\n") && !inner.includes(delim)) {
      return {
        markNames: ["bold"],
        openLen: 2,
        closeLen: 2,
        innerText: inner,
      };
    }
  }

  // ~~strike~~
  if (raw.startsWith("~~") && raw.endsWith("~~") && raw.length > 4) {
    const inner = raw.slice(2, -2);
    if (!inner.includes("\n") && !inner.includes("~~")) {
      return {
        markNames: ["strike"],
        openLen: 2,
        closeLen: 2,
        innerText: inner,
      };
    }
  }

  // <kbd>...</kbd>
  if (raw.startsWith("<kbd>") && raw.endsWith("</kbd>") && raw.length > 11) {
    const inner = raw.slice(5, -6);
    if (!inner.includes("\n")) {
      return {
        markNames: ["kbd"],
        openLen: 5,
        closeLen: 6,
        innerText: inner,
      };
    }
  }

  // [text](url)
  const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw);
  if (linkMatch) {
    const label = linkMatch[1];
    const href = linkMatch[2].trim();
    if (label && href) {
      return {
        markNames: ["link"],
        openLen: 1,
        closeLen: raw.length - 1 - label.length,
        innerText: label,
        linkHref: href,
      };
    }
  }

  // *italic* or _italic_
  if (
    ((raw.startsWith("*") && raw.endsWith("*") && !raw.startsWith("**")) ||
      (raw.startsWith("_") && raw.endsWith("_") && !raw.startsWith("__"))) &&
    raw.length > 2
  ) {
    const delim = raw[0];
    const inner = raw.slice(1, -1);
    if (
      !inner.includes("\n") &&
      !inner.includes(delim) &&
      !inner.startsWith(" ") &&
      !inner.endsWith(" ")
    ) {
      return {
        markNames: ["italic"],
        openLen: 1,
        closeLen: 1,
        innerText: inner,
      };
    }
  }

  // `code`
  if (raw.startsWith("`") && raw.endsWith("`") && raw.length > 2) {
    const inner = raw.slice(1, -1);
    if (!inner.includes("\n") && !inner.includes("`")) {
      return {
        markNames: ["code"],
        openLen: 1,
        closeLen: 1,
        innerText: inner,
      };
    }
  }

  // ~subscript~ (no spaces -> sub; with spaces -> strike)
  if (
    raw.startsWith("~") &&
    raw.endsWith("~") &&
    !raw.startsWith("~~") &&
    raw.length > 2
  ) {
    const inner = raw.slice(1, -1);
    if (!inner.includes("\n") && !inner.includes("~")) {
      if (/\s/.test(inner)) {
        if (!inner.startsWith(" ") && !inner.endsWith(" ")) {
          return {
            markNames: ["strike"],
            openLen: 1,
            closeLen: 1,
            innerText: inner,
          };
        }
      } else {
        return {
          markNames: ["subscript"],
          openLen: 1,
          closeLen: 1,
          innerText: inner,
        };
      }
    }
  }

  // ^superscript^
  if (raw.startsWith("^") && raw.endsWith("^") && raw.length > 2) {
    const inner = raw.slice(1, -1);
    if (!inner.includes("\n") && !inner.includes("^") && !/\s/.test(inner)) {
      return {
        markNames: ["superscript"],
        openLen: 1,
        closeLen: 1,
        innerText: inner,
      };
    }
  }

  return null;
}

function sameMark(a: Mark, b: Mark): boolean {
  if (a.type !== b.type) return false;
  if (a.type.name === "link") {
    return (a.attrs.href || "") === (b.attrs.href || "");
  }
  return true;
}

function findContiguousMarkRange(
  parent: ProseMirrorNode,
  parentStart: number,
  pos: number,
  targetMark: Mark
): { from: number; to: number } | null {
  const segs: { from: number; to: number; has: boolean }[] = [];
  let cur = parentStart;
  parent.forEach((child) => {
    const f = cur;
    const t = cur + child.nodeSize;
    const has = child.isText && child.marks.some((m) => sameMark(m, targetMark));
    segs.push({ from: f, to: t, has });
    cur = t;
  });

  let hit = -1;
  for (let i = 0; i < segs.length; i++) {
    if (segs[i].has && pos >= segs[i].from && pos <= segs[i].to) {
      hit = i;
      break;
    }
  }
  if (hit === -1) return null;

  let s = hit;
  while (s > 0 && segs[s - 1].has) s--;
  let e = hit;
  while (e + 1 < segs.length && segs[e + 1].has) e++;
  return { from: segs[s].from, to: segs[e].to };
}

interface ExpandCandidate {
  marks: Mark[];
  from: number;
  to: number;
  open: string;
  close: string;
}

/**
 * Find the innermost revealable mark (or exact-range bold+italic pair) touching `pos`.
 */
function findExpandableMarkAtPos(
  doc: ProseMirrorNode,
  pos: number
): ExpandCandidate | null {
  const $pos = doc.resolve(pos);
  const parent = $pos.parent;
  if (!parent.isTextblock || parent.type.name === "codeBlock") return null;

  const parentStart = $pos.start();
  const candidates: { mark: Mark; from: number; to: number }[] = [];

  const seen: Mark[] = [];
  const collect = (marks: readonly Mark[]) => {
    for (const m of marks) {
      if (!REVEALABLE_MARKS.has(m.type.name)) continue;
      if (seen.some((e) => sameMark(e, m))) continue;
      seen.push(m);
      const range = findContiguousMarkRange(parent, parentStart, pos, m);
      if (range && range.to > range.from) {
        candidates.push({ mark: m, from: range.from, to: range.to });
      }
    }
  };

  if ($pos.nodeBefore?.isText) collect($pos.nodeBefore.marks);
  if ($pos.nodeAfter?.isText) collect($pos.nodeAfter.marks);

  if (candidates.length === 0) return null;

  // Pick narrowest (innermost) span
  candidates.sort((a, b) => a.to - a.from - (b.to - b.from));
  const best = candidates[0];

  // Check if bold + italic share the EXACT same range -> expand together as ***...***
  const sameRangeBold = candidates.find(
    (c) =>
      c.mark.type.name === "bold" && c.from === best.from && c.to === best.to
  );
  const sameRangeItalic = candidates.find(
    (c) =>
      c.mark.type.name === "italic" && c.from === best.from && c.to === best.to
  );
  if (
    sameRangeBold &&
    sameRangeItalic &&
    (best.mark.type.name === "bold" || best.mark.type.name === "italic")
  ) {
    return {
      marks: [sameRangeBold.mark, sameRangeItalic.mark],
      from: best.from,
      to: best.to,
      open: "***",
      close: "***",
    };
  }

  if (best.mark.type.name === "link") {
    const href = String(best.mark.attrs.href || "");
    return {
      marks: [best.mark],
      from: best.from,
      to: best.to,
      open: "[",
      close: `](${href})`,
    };
  }

  const spec = SINGLE_MARK_DELIMS[best.mark.type.name];
  if (!spec) return null;

  return {
    marks: [best.mark],
    from: best.from,
    to: best.to,
    open: spec.open,
    close: spec.close,
  };
}

function buildMarksFromParsed(
  schema: Schema,
  parsed: ParsedInlineSyntax
): Mark[] {
  const result: Mark[] = [];
  for (const name of parsed.markNames) {
    const markType = schema.marks[name];
    if (!markType) continue;
    if (name === "link") {
      result.push(markType.create({ href: parsed.linkHref || "" }));
    } else {
      result.push(markType.create());
    }
  }
  return result;
}

/**
 * Collapse an active expanded span back into a real ProseMirror mark if its syntax is valid.
 */
function applyCollapseToTransaction(
  state: EditorState,
  tr: Transaction,
  span: ActiveExpandedSpan
): { delta: number; collapsedRange: { from: number; to: number } } {
  const from = Math.max(0, Math.min(span.from, tr.doc.content.size));
  const to = Math.max(from, Math.min(span.to, tr.doc.content.size));
  if (to <= from) {
    return { delta: 0, collapsedRange: { from, to } };
  }

  const raw = tr.doc.textBetween(from, to, "\n", "\n");
  const parsed = parseExpandedSyntax(raw);
  if (!parsed) {
    return { delta: 0, collapsedRange: { from, to } };
  }

  // Preserve any outer marks that exist on the expanded span (e.g. italic inside bold)
  const $inside = tr.doc.resolve(Math.min(from + 1, to));
  const existingMarks = $inside.marks();
  const newMarks = buildMarksFromParsed(state.schema, parsed);
  const combinedMarks = [...existingMarks];
  for (const m of newMarks) {
    if (!combinedMarks.some((e) => sameMark(e, m))) {
      combinedMarks.push(m);
    }
  }

  const textNode = state.schema.text(parsed.innerText, combinedMarks);
  tr.replaceWith(from, to, textNode);
  const delta = parsed.innerText.length - (to - from);
  return {
    delta,
    collapsedRange: { from, to: from + parsed.innerText.length },
  };
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    liveSyntaxReveal: {
      collapseActiveSyntax: () => ReturnType;
    };
  }
}

export const LiveSyntaxReveal = Extension.create({
  name: "liveSyntaxReveal",

  addCommands() {
    return {
      collapseActiveSyntax:
        () =>
        ({ state, tr, dispatch }) => {
          const pluginState = liveSyntaxKey.getState(state);
          if (!pluginState?.active) return false;
          if (dispatch) {
            applyCollapseToTransaction(state, tr, pluginState.active);
            tr.setMeta(liveSyntaxKey, { active: null });
            tr.setMeta("addToHistory", false);
            tr.setMeta("liveSyntaxSync", true);
            dispatch(tr);
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<LiveSyntaxState>({
        key: liveSyntaxKey,

        state: {
          init() {
            return { active: null };
          },
          apply(tr, prev, oldState, newState) {
            const meta = tr.getMeta(liveSyntaxKey) as
              | { active: ActiveExpandedSpan | null }
              | undefined;
            if (meta !== undefined) {
              return { active: meta.active };
            }
            if (!prev.active) return prev;
            if (!tr.docChanged) return prev;

            const oldFrom = Math.max(
              0,
              Math.min(prev.active.from, oldState.doc.content.size)
            );
            const oldTo = Math.max(
              oldFrom,
              Math.min(prev.active.to, oldState.doc.content.size)
            );
            const oldRaw = oldState.doc.textBetween(oldFrom, oldTo, "\n", "\n");
            const wasValid = parseExpandedSyntax(oldRaw) !== null;

            const outerFrom = tr.mapping.map(prev.active.from, -1);
            const innerFrom = tr.mapping.map(prev.active.from, 1);
            const innerTo = tr.mapping.map(prev.active.to, -1);
            const outerTo = tr.mapping.map(prev.active.to, 1);

            if (outerTo <= outerFrom) {
              return { active: null };
            }

            // If user typed normal text right AFTER the closing delimiter (e.g. `==高亮==|` + ` 世界`)
            // or right BEFORE the opening delimiter (`|==高亮==` + `前面 `), don't swallow it into the span!
            if (wasValid && innerTo > innerFrom) {
              const outerRaw = newState.doc.textBetween(
                outerFrom,
                outerTo,
                "\n",
                "\n"
              );
              const innerRaw = newState.doc.textBetween(
                innerFrom,
                innerTo,
                "\n",
                "\n"
              );
              const addedPrefix = newState.doc.textBetween(
                outerFrom,
                innerFrom,
                "",
                ""
              );
              const addedSuffix = newState.doc.textBetween(
                innerTo,
                outerTo,
                "",
                ""
              );
              const isSyntaxChar = (s: string) =>
                s.length > 0 && /^[*=~^`[\]()<>/_-]+$/.test(s);

              if (
                parseExpandedSyntax(outerRaw) === null &&
                parseExpandedSyntax(innerRaw) !== null &&
                !isSyntaxChar(addedPrefix) &&
                !isSyntaxChar(addedSuffix)
              ) {
                return { active: { from: innerFrom, to: innerTo } };
              }
            }

            return { active: { from: outerFrom, to: outerTo } };
          },
        },

        appendTransaction(transactions, oldState, newState) {
          // Never recurse on our own sync transactions
          if (transactions.some((t) => t.getMeta("liveSyntaxSync"))) {
            return null;
          }

          const anyDocChanged = transactions.some((t) => t.docChanged);
          const pluginState = liveSyntaxKey.getState(newState);
          const sel = newState.selection;
          const oldSel = oldState.selection;

          // If user is typing/editing inside the already-expanded span, stay expanded!
          // If user typed outside the boundary (cursor moved outside [from, to]), fall through and collapse!
          if (pluginState?.active && anyDocChanged) {
            const { from, to } = pluginState.active;
            const outOfBounds =
              from < 0 ||
              to > newState.doc.content.size ||
              newState.doc.textBetween(from, to, "\n", "\n").includes("\n");
            if (outOfBounds) {
              const tr = newState.tr;
              tr.setMeta(liveSyntaxKey, { active: null });
              tr.setMeta("addToHistory", false);
              tr.setMeta("liveSyntaxSync", true);
              return tr;
            }
            // Still inside the active span -> keep editing raw syntax
            if (sel.empty && sel.from >= from && sel.from <= to) {
              return null;
            }
            // User typed outside the span boundary (e.g. space after `==高亮==|`) -> collapse cleanly!
            const tr = newState.tr;
            const { delta } = applyCollapseToTransaction(
              newState,
              tr,
              pluginState.active
            );
            const nextCursor =
              sel.from > to ? Math.max(0, sel.from + delta) : sel.from;
            if (sel.empty) {
              tr.setSelection(
                TextSelection.create(
                  tr.doc,
                  Math.min(Math.max(0, nextCursor), tr.doc.content.size)
                )
              );
            }
            tr.setMeta(liveSyntaxKey, { active: null });
            tr.setMeta("addToHistory", false);
            tr.setMeta("liveSyntaxSync", true);
            return tr;
          }

          // Don't auto-expand right after an inputRule or paste/setContent doc change
          if (anyDocChanged) {
            return null;
          }

          // Ignore non-collapsed range selections (unless collapsing a previously active span)
          const cursorPos = sel.from;
          const isCollapsed = sel.empty;

          let tr: Transaction | null = null;
          let currentActive = pluginState?.active ?? null;
          let mappedCursorPos = cursorPos;

          // 1. If we have an active expanded span and cursor has LEFT it -> collapse it!
          if (
            currentActive &&
            (!isCollapsed ||
              cursorPos < currentActive.from ||
              cursorPos > currentActive.to)
          ) {
            tr = newState.tr;
            const { delta } = applyCollapseToTransaction(
              newState,
              tr,
              currentActive
            );
            if (cursorPos > currentActive.to) {
              mappedCursorPos = Math.max(0, cursorPos + delta);
            }
            currentActive = null;
          }

          // 2. If cursor is collapsed and NOT inside an active span -> check if it entered a mark!
          if (isCollapsed && !currentActive) {
            const docToInspect = tr ? tr.doc : newState.doc;
            const safePos = Math.min(
              Math.max(0, mappedCursorPos),
              docToInspect.content.size
            );
            const candidate = findExpandableMarkAtPos(docToInspect, safePos);

            if (candidate) {
              if (!tr) tr = newState.tr;
              const innerText = docToInspect.textBetween(
                candidate.from,
                candidate.to,
                "",
                ""
              );
              // Keep any OTHER outer marks on the text (e.g. italic inside bold)
              const $start = docToInspect.resolve(
                Math.min(candidate.from + 1, candidate.to)
              );
              const outerMarks = $start
                .marks()
                .filter((m) => !candidate.marks.some((cm) => sameMark(cm, m)));

              const expandedText = `${candidate.open}${innerText}${candidate.close}`;
              const expandedNode = newState.schema.text(
                expandedText,
                outerMarks
              );
              tr.replaceWith(candidate.from, candidate.to, expandedNode);

              const newFrom = candidate.from;
              const newTo = candidate.from + expandedText.length;

              // Place cursor naturally based on how user entered the mark:
              // - Walking right into start boundary -> before opening delimiter (|==text==)
              // - Walking left into end boundary -> after closing delimiter (==text==|)
              // - Clicking inside (or at end via click) -> exact mapped position inside text!
              let targetCursor: number;
              const walkedRightIntoStart =
                oldSel.empty &&
                oldSel.from < sel.from &&
                safePos === candidate.from;
              const walkedLeftIntoEnd =
                oldSel.empty &&
                oldSel.from > sel.from &&
                safePos === candidate.to;

              if (walkedRightIntoStart) {
                targetCursor = newFrom;
              } else if (walkedLeftIntoEnd) {
                targetCursor = newTo;
              } else {
                targetCursor = safePos + candidate.open.length;
              }

              tr.setSelection(
                TextSelection.create(
                  tr.doc,
                  Math.min(Math.max(0, targetCursor), tr.doc.content.size)
                )
              );
              tr.setMeta(liveSyntaxKey, {
                active: { from: newFrom, to: newTo },
              });
              tr.setMeta("addToHistory", false);
              tr.setMeta("liveSyntaxSync", true);
              return tr;
            }
          }

          // Finalize collapse-only transaction
          if (tr) {
            if (isCollapsed) {
              tr.setSelection(
                TextSelection.create(
                  tr.doc,
                  Math.min(Math.max(0, mappedCursorPos), tr.doc.content.size)
                )
              );
            }
            tr.setMeta(liveSyntaxKey, { active: null });
            tr.setMeta("addToHistory", false);
            tr.setMeta("liveSyntaxSync", true);
            return tr;
          }

          return null;
        },

        props: {
          decorations(state) {
            const { selection, doc } = state;
            const decos: Decoration[] = [];

            // 1. Reveal heading `# ` prefix when cursor is inside a heading
            const $from = selection.$from;
            if ($from.parent.type.name === "heading") {
              const level = Math.min(
                Math.max(Number($from.parent.attrs.level) || 1, 1),
                6
              );
              const blockStart = $from.start();
              decos.push(
                Decoration.widget(
                  blockStart,
                  () => {
                    const el = document.createElement("span");
                    el.className = "md-syntax-heading-prefix";
                    el.textContent = `${"#".repeat(level)} `;
                    el.setAttribute("contenteditable", "false");
                    return el;
                  },
                  { side: -1, key: `heading-prefix-${blockStart}-${level}` }
                )
              );
            }

            // 2. Style the currently expanded real-text Markdown span so it stays highlighted/bold/etc.
            //    while showing editable `==`, `**`, `~~`, `*`, `` ` ``, `~`, `^`, `[text](url)` characters!
            const pluginState = liveSyntaxKey.getState(state);
            if (pluginState?.active) {
              const { from, to } = pluginState.active;
              if (from >= 0 && to <= doc.content.size && to > from) {
                const raw = doc.textBetween(from, to, "\n", "\n");
                const parsed = parseExpandedSyntax(raw);
                if (parsed) {
                  const contentFrom = from + parsed.openLen;
                  const contentTo = to - parsed.closeLen;
                  const primaryMark = parsed.markNames[0];
                  const styleClasses = parsed.markNames
                    .map((m) => `md-live-style-${m}`)
                    .join(" ");

                  // Opening delimiter decoration (still real editable text!)
                  decos.push(
                    Decoration.inline(from, contentFrom, {
                      class: `md-live-delim md-live-delim-${primaryMark}`,
                    })
                  );
                  // Inner text keeps its full rich visual styling!
                  if (contentTo > contentFrom) {
                    decos.push(
                      Decoration.inline(contentFrom, contentTo, {
                        class: styleClasses,
                      })
                    );
                  }
                  // Closing delimiter decoration (still real editable text!)
                  decos.push(
                    Decoration.inline(contentTo, to, {
                      class: `md-live-delim md-live-delim-${primaryMark}`,
                    })
                  );
                } else {
                  // Unclosed / broken syntax while user is actively editing delimiters
                  decos.push(
                    Decoration.inline(from, to, {
                      class: "md-live-editing-raw",
                    })
                  );
                }
              }
            }

            if (decos.length === 0) return DecorationSet.empty;
            return DecorationSet.create(doc, decos);
          },
        },
      }),
    ];
  },
});

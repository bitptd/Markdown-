import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export interface SearchMatchRange {
  from: number;
  to: number;
}

export interface SearchPluginState {
  query: string;
  caseSensitive: boolean;
  useRegex: boolean;
  wholeWord: boolean;
  matches: SearchMatchRange[];
  activeIndex: number;
  decorations: DecorationSet;
}

export const searchHighlightPluginKey = new PluginKey<SearchPluginState>(
  "searchHighlight"
);

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildRegex(
  query: string,
  caseSensitive: boolean,
  useRegex: boolean,
  wholeWord: boolean
): RegExp | null {
  if (!query) return null;
  try {
    let pattern = useRegex ? query : escapeRegex(query);
    if (wholeWord) {
      pattern = `\\b(?:${pattern})\\b`;
    }
    return new RegExp(pattern, caseSensitive ? "g" : "gi");
  } catch {
    return null;
  }
}

function findMatchesInDoc(
  doc: ProseMirrorNode,
  query: string,
  caseSensitive: boolean,
  useRegex: boolean,
  wholeWord: boolean
): SearchMatchRange[] {
  const regex = buildRegex(query, caseSensitive, useRegex, wholeWord);
  if (!regex) return [];

  const matches: SearchMatchRange[] = [];
  const MAX_MATCHES = 5000;

  doc.descendants((node, pos) => {
    if (matches.length >= MAX_MATCHES) return false;
    if (!node.isTextblock) return true;

    // Collect concatenated text and character -> ProseMirror pos mapping within this block
    let text = "";
    const posMap: number[] = [];
    node.forEach((child, offset) => {
      if (child.isText && child.text) {
        const basePos = pos + 1 + offset;
        for (let i = 0; i < child.text.length; i++) {
          text += child.text[i];
          posMap.push(basePos + i);
        }
      } else {
        // Non-text inline atom (e.g. mathInline / image) acts as a separator
        text += "\uFFFC";
        posMap.push(pos + 1 + offset);
      }
    });

    if (!text) return false;

    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      if (matches.length >= MAX_MATCHES) break;
      const matchLen = m[0].length;
      if (matchLen === 0) {
        regex.lastIndex++;
        continue;
      }
      const startIdx = m.index;
      const endIdx = startIdx + matchLen - 1;
      const from = posMap[startIdx];
      const to = posMap[endIdx] + 1;
      if (from !== undefined && to !== undefined && to > from) {
        matches.push({ from, to });
      }
    }
    return false;
  });

  return matches;
}

function buildDecorations(
  doc: ProseMirrorNode,
  matches: SearchMatchRange[],
  activeIndex: number
): DecorationSet {
  if (matches.length === 0) return DecorationSet.empty;
  const decos: Decoration[] = matches.map((m, idx) =>
    Decoration.inline(m.from, m.to, {
      class: idx === activeIndex ? "search-match-active" : "search-match",
    })
  );
  return DecorationSet.create(doc, decos);
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    searchHighlight: {
      setSearchParams: (params: {
        query: string;
        caseSensitive: boolean;
        useRegex: boolean;
        wholeWord: boolean;
      }) => ReturnType;
      goToNextMatch: () => ReturnType;
      goToPrevMatch: () => ReturnType;
      replaceCurrentMatch: (replacement: string) => ReturnType;
      replaceAllMatches: (replacement: string) => ReturnType;
      clearSearch: () => ReturnType;
    };
  }
}

export const SearchHighlight = Extension.create({
  name: "searchHighlight",

  addCommands() {
    return {
      setSearchParams:
        (params) =>
        ({ tr, dispatch }) => {
          if (dispatch) {
            tr.setMeta(searchHighlightPluginKey, {
              type: "SET_PARAMS",
              ...params,
            });
            dispatch(tr);
          }
          return true;
        },

      goToNextMatch:
        () =>
        ({ state, tr, dispatch, view }) => {
          const ps = searchHighlightPluginKey.getState(state);
          if (!ps || ps.matches.length === 0) return false;
          const nextIdx = (ps.activeIndex + 1) % ps.matches.length;
          if (dispatch) {
            tr.setMeta(searchHighlightPluginKey, {
              type: "SET_INDEX",
              index: nextIdx,
            });
            dispatch(tr);
            const target = ps.matches[nextIdx];
            if (target && view) {
              requestAnimationFrame(() => {
                const dom = view.domAtPos(target.from);
                const el =
                  dom.node instanceof HTMLElement
                    ? dom.node
                    : dom.node.parentElement;
                el?.scrollIntoView({ behavior: "smooth", block: "center" });
              });
            }
          }
          return true;
        },

      goToPrevMatch:
        () =>
        ({ state, tr, dispatch, view }) => {
          const ps = searchHighlightPluginKey.getState(state);
          if (!ps || ps.matches.length === 0) return false;
          const prevIdx =
            (ps.activeIndex - 1 + ps.matches.length) % ps.matches.length;
          if (dispatch) {
            tr.setMeta(searchHighlightPluginKey, {
              type: "SET_INDEX",
              index: prevIdx,
            });
            dispatch(tr);
            const target = ps.matches[prevIdx];
            if (target && view) {
              requestAnimationFrame(() => {
                const dom = view.domAtPos(target.from);
                const el =
                  dom.node instanceof HTMLElement
                    ? dom.node
                    : dom.node.parentElement;
                el?.scrollIntoView({ behavior: "smooth", block: "center" });
              });
            }
          }
          return true;
        },

      replaceCurrentMatch:
        (replacement) =>
        ({ state, tr, dispatch }) => {
          const ps = searchHighlightPluginKey.getState(state);
          if (!ps || ps.matches.length === 0) return false;
          const idx = Math.min(ps.activeIndex, ps.matches.length - 1);
          const match = ps.matches[idx];
          if (!match) return false;
          if (dispatch) {
            tr.insertText(replacement, match.from, match.to);
            dispatch(tr);
          }
          return true;
        },

      replaceAllMatches:
        (replacement) =>
        ({ state, tr, dispatch }) => {
          const ps = searchHighlightPluginKey.getState(state);
          if (!ps || ps.matches.length === 0) return false;
          if (dispatch) {
            // Replace in reverse order so earlier offsets stay valid
            for (let i = ps.matches.length - 1; i >= 0; i--) {
              const m = ps.matches[i];
              tr.insertText(replacement, m.from, m.to);
            }
            dispatch(tr);
          }
          return true;
        },

      clearSearch:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) {
            tr.setMeta(searchHighlightPluginKey, {
              type: "SET_PARAMS",
              query: "",
              caseSensitive: false,
              useRegex: false,
              wholeWord: false,
            });
            dispatch(tr);
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<SearchPluginState>({
        key: searchHighlightPluginKey,
        state: {
          init() {
            return {
              query: "",
              caseSensitive: false,
              useRegex: false,
              wholeWord: false,
              matches: [],
              activeIndex: 0,
              decorations: DecorationSet.empty,
            };
          },
          apply(tr, prev, _oldState, newState) {
            const meta = tr.getMeta(searchHighlightPluginKey);
            if (meta?.type === "SET_PARAMS") {
              const matches = findMatchesInDoc(
                newState.doc,
                meta.query,
                meta.caseSensitive,
                meta.useRegex,
                meta.wholeWord
              );
              const activeIndex = matches.length > 0 ? 0 : -1;
              return {
                query: meta.query,
                caseSensitive: meta.caseSensitive,
                useRegex: meta.useRegex,
                wholeWord: meta.wholeWord,
                matches,
                activeIndex,
                decorations: buildDecorations(newState.doc, matches, activeIndex),
              };
            }

            if (meta?.type === "SET_INDEX") {
              const activeIndex = meta.index;
              return {
                ...prev,
                activeIndex,
                decorations: buildDecorations(
                  newState.doc,
                  prev.matches,
                  activeIndex
                ),
              };
            }

            if (tr.docChanged && prev.query) {
              const matches = findMatchesInDoc(
                newState.doc,
                prev.query,
                prev.caseSensitive,
                prev.useRegex,
                prev.wholeWord
              );
              const activeIndex =
                matches.length > 0
                  ? Math.min(Math.max(prev.activeIndex, 0), matches.length - 1)
                  : -1;
              return {
                ...prev,
                matches,
                activeIndex,
                decorations: buildDecorations(newState.doc, matches, activeIndex),
              };
            }

            return prev;
          },
        },
        props: {
          decorations(state) {
            return searchHighlightPluginKey.getState(state)?.decorations;
          },
        },
      }),
    ];
  },
});

export type ThemeId = "github" | "newsprint" | "sepia" | "night";

export type EditorMode = "wysiwyg" | "source";

export type SidebarTab = "files" | "outline" | "search";

export interface FileTreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children?: FileTreeNode[];
}

export interface FileReadResult {
  path: string;
  name: string;
  content: string;
  sizeBytes: number;
  lineCount: number;
}

export interface FileWriteResult {
  path: string;
  sizeBytes: number;
}

export interface SavedImageResult {
  relativePath: string;
  absolutePath: string;
}

export interface SearchLineMatch {
  lineNumber: number;
  column: number;
  matchLength: number;
  lineText: string;
  matchStartInSnippet: number;
  matchEndInSnippet: number;
}

export interface FileSearchGroup {
  filePath: string;
  fileName: string;
  relativePath: string;
  matches: SearchLineMatch[];
}

export interface WorkspaceSearchResult {
  groups: FileSearchGroup[];
  totalMatches: number;
  filesMatched: number;
  filesSearched: number;
  elapsedMs: number;
  truncated: boolean;
}

export interface OutlineItem {
  id: string;
  level: number;
  text: string;
  line?: number;
  index: number;
}

export interface DocStats {
  words: number;
  chars: number;
  lines: number;
  readingMinutes: number;
}

export interface SearchOptions {
  query: string;
  replaceText: string;
  caseSensitive: boolean;
  useRegex: boolean;
  wholeWord: boolean;
}

export interface ViewAnchor {
  /** 1-based Markdown line number */
  line: number;
  /** Normalized scroll ratio [0, 1] as fallback */
  scrollRatio: number;
  /** Desired vertical pixel offset from top of editor viewport */
  viewportOffsetPx: number;
  /** Whether the anchor came from an active visible cursor */
  hasCursor: boolean;
}

export interface DocumentTab {
  id: string;
  title: string;
  filePath: string | null;
  /** Canonical markdown content (synced lazily in WYSIWYG mode) */
  content: string;
  isDirty: boolean;
  mode: EditorMode;
  /** True when file exceeds large-file threshold (auto-opens in ultra-fast Virtual Preview mode) */
  isLargeFile: boolean;
  /** User explicitly opted into editable TipTap WYSIWYG even on a large file */
  forceEditableWysiwyg?: boolean;
  sizeBytes: number;
  lineCount: number;
  /** Monotonic counter bumped when external load/reload occurs */
  revision: number;
  /** Preserved scroll & cursor anchor across mode switches and tab switches */
  viewAnchor?: ViewAnchor;
  /** Pending jump target after opening from search */
  pendingJump?: {
    line: number;
    query?: string;
    nonce: number;
  };
}

/** Thresholds for automatic Large File Virtual Read-Only Preview Mode */
export const LARGE_FILE_BYTES_THRESHOLD = 1024 * 1024; // 1 MB
export const LARGE_FILE_LINES_THRESHOLD = 10000; // 10,000 lines

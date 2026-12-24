import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  FileReadResult,
  FileTreeNode,
  FileWriteResult,
  SavedImageResult,
  WorkspaceSearchResult,
} from "../types/editor";

export function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getStartupFiles(): Promise<string[]> {
  if (!isTauriEnv()) return [];
  return invoke<string[]>("get_startup_files");
}

export async function readMarkdownFile(path: string): Promise<FileReadResult> {
  return invoke<FileReadResult>("read_markdown_file", { path });
}

export async function writeMarkdownFile(
  path: string,
  content: string
): Promise<FileWriteResult> {
  return invoke<FileWriteResult>("write_markdown_file", { path, content });
}

export async function createNewFileInDir(
  dirPath: string,
  fileName: string
): Promise<string> {
  return invoke<string>("create_new_file", { dirPath, fileName });
}

export async function createNewFolderInDir(
  dirPath: string,
  folderName: string
): Promise<string> {
  return invoke<string>("create_new_folder", { dirPath, folderName });
}

export async function copyEntryToDir(
  sourcePath: string,
  targetDir: string
): Promise<string> {
  return invoke<string>("copy_entry_to_dir", { sourcePath, targetDir });
}

export async function moveEntryToDir(
  sourcePath: string,
  targetDir: string
): Promise<string> {
  return invoke<string>("move_entry_to_dir", { sourcePath, targetDir });
}

export async function importExternalEntries(
  sourcePaths: string[],
  targetDir: string
): Promise<string[]> {
  return invoke<string[]>("import_external_entries", { sourcePaths, targetDir });
}

export async function isDirectoryPath(path: string): Promise<boolean> {
  if (!isTauriEnv()) return false;
  return invoke<boolean>("is_directory_path", { path });
}

export async function revealInExplorer(path: string): Promise<void> {
  return invoke<void>("reveal_in_explorer", { path });
}

export async function deleteFilePath(path: string): Promise<void> {
  return invoke<void>("delete_file", { path });
}

export async function renameFilePath(
  oldPath: string,
  newName: string
): Promise<string> {
  return invoke<string>("rename_file", { oldPath, newName });
}

export async function readDirectoryTree(
  rootPath: string,
  maxDepth = 8
): Promise<FileTreeNode[]> {
  return invoke<FileTreeNode[]>("read_directory_tree", { rootPath, maxDepth });
}

export async function saveImageFromBase64(
  docPath: string | null,
  dataBase64: string,
  extension: string
): Promise<SavedImageResult> {
  return invoke<SavedImageResult>("save_image_from_base64", {
    docPath,
    dataBase64,
    extension,
  });
}

export async function copyImageToAssets(
  docPath: string | null,
  sourceImagePath: string
): Promise<SavedImageResult> {
  return invoke<SavedImageResult>("copy_image_to_assets", {
    docPath,
    sourceImagePath,
  });
}

export async function readImageAsDataUrl(
  docPath: string | null,
  imageSrc: string
): Promise<string> {
  return invoke<string>("read_image_as_data_url", { docPath, imageSrc });
}

const localImageDataUrlCache = new Map<string, string>();

export async function resolveImageDisplaySrc(
  docPath: string | null,
  imageSrc: string
): Promise<string> {
  const trimmed = imageSrc.trim();
  if (
    !trimmed ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("asset:") ||
    trimmed.startsWith("http://asset.localhost") ||
    trimmed.startsWith("https://asset.localhost")
  ) {
    return trimmed;
  }
  if (!isTauriEnv()) return trimmed;

  const cacheKey = `${docPath ?? ""}::${trimmed}`;
  const cached = localImageDataUrlCache.get(cacheKey);
  if (cached) return cached;

  try {
    // Load local images directly as base64 Data URL via Rust backend:
    // 100% reliable across Chinese paths, %20 spaces, PNG/JPEG/WebP, and Print/PDF export!
    const dataUrl = await readImageAsDataUrl(docPath, trimmed);
    localImageDataUrlCache.set(cacheKey, dataUrl);
    if (localImageDataUrlCache.size > 200) {
      const firstKey = localImageDataUrlCache.keys().next().value;
      if (firstKey) localImageDataUrlCache.delete(firstKey);
    }
    return dataUrl;
  } catch {
    try {
      const absPath = await invoke<string>("resolve_local_image_path", {
        docPath,
        imageSrc: trimmed,
      });
      return convertFileSrc(absPath);
    } catch {
      return trimmed;
    }
  }
}

export async function searchWorkspace(params: {
  rootPath: string;
  query: string;
  caseSensitive: boolean;
  useRegex: boolean;
  wholeWord: boolean;
  maxResults?: number;
}): Promise<WorkspaceSearchResult> {
  return invoke<WorkspaceSearchResult>("search_workspace", {
    rootPath: params.rootPath,
    query: params.query,
    caseSensitive: params.caseSensitive,
    useRegex: params.useRegex,
    wholeWord: params.wholeWord,
    maxResults: params.maxResults ?? 1200,
  });
}

export async function exportHtmlFile(
  path: string,
  htmlContent: string
): Promise<void> {
  return invoke<void>("export_html_file", { path, htmlContent });
}

export async function pickOpenMarkdownFiles(): Promise<string[]> {
  const selected = await open({
    multiple: true,
    filters: [
      {
        name: "Markdown 文档",
        extensions: ["md", "markdown", "mdown", "mkd", "txt"],
      },
      { name: "所有文件", extensions: ["*"] },
    ],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function pickWorkspaceFolder(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: "选择工作区文件夹",
  });
  if (!selected || Array.isArray(selected)) return null;
  return selected;
}

export async function pickSaveMarkdownPath(
  defaultPath?: string
): Promise<string | null> {
  const selected = await save({
    defaultPath: defaultPath || "未命名.md",
    filters: [
      { name: "Markdown 文档", extensions: ["md", "markdown"] },
      { name: "文本文件", extensions: ["txt"] },
    ],
  });
  return selected || null;
}

export async function pickExportHtmlPath(
  defaultName?: string
): Promise<string | null> {
  const base = (defaultName || "document").replace(/\.(md|markdown|txt)$/i, "");
  const selected = await save({
    defaultPath: `${base}.html`,
    filters: [{ name: "HTML 文件", extensions: ["html", "htm"] }],
  });
  return selected || null;
}

export async function pickImageFile(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      {
        name: "图片文件",
        extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"],
      },
    ],
  });
  if (!selected || Array.isArray(selected)) return null;
  return selected;
}

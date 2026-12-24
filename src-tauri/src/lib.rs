use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Local;
use rayon::prelude::*;
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Instant;
use tauri::{Emitter, Manager, State};
use walkdir::WalkDir;

struct StartupFiles(Mutex<Vec<String>>);

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileReadResult {
    pub path: String,
    pub name: String,
    pub content: String,
    pub size_bytes: u64,
    pub line_count: usize,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileWriteResult {
    pub path: String,
    pub size_bytes: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileTreeNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub children: Option<Vec<FileTreeNode>>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedImageResult {
    pub relative_path: String,
    pub absolute_path: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchLineMatch {
    pub line_number: usize,
    pub column: usize,
    pub match_length: usize,
    pub line_text: String,
    pub match_start_in_snippet: usize,
    pub match_end_in_snippet: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileSearchGroup {
    pub file_path: String,
    pub file_name: String,
    pub relative_path: String,
    pub matches: Vec<SearchLineMatch>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSearchResult {
    pub groups: Vec<FileSearchGroup>,
    pub total_matches: usize,
    pub files_matched: usize,
    pub files_searched: usize,
    pub elapsed_ms: u128,
    pub truncated: bool,
}

fn is_ignored_dir(name: &str) -> bool {
    matches!(
        name,
        ".git"
            | "node_modules"
            | "target"
            | "dist"
            | "build"
            | ".idea"
            | ".vscode"
            | ".next"
            | "__pycache__"
            | ".svn"
            | ".hg"
    ) || name.starts_with('.')
}

fn is_markdown_or_text_file(path: &Path) -> bool {
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) => matches!(
            ext.to_ascii_lowercase().as_str(),
            "md" | "markdown" | "mdown" | "mkd" | "mkdn" | "txt"
        ),
        None => false,
    }
}

fn is_image_file(path: &Path) -> bool {
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) => matches!(
            ext.to_ascii_lowercase().as_str(),
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "ico" | "avif"
        ),
        None => false,
    }
}

fn normalize_path_string(path: &Path) -> String {
    let s = path.to_string_lossy().to_string();
    // Strip Windows extended path prefix \\?\ if present
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        s
    }
}

#[tauri::command]
fn get_startup_files(state: State<StartupFiles>) -> Vec<String> {
    let mut files = state.0.lock().unwrap();
    std::mem::take(&mut *files)
}

#[tauri::command]
fn read_markdown_file(path: String) -> Result<FileReadResult, String> {
    let file_path = PathBuf::from(&path);
    let metadata = fs::metadata(&file_path)
        .map_err(|e| format!("无法读取文件信息 '{}': {}", path, e))?;
    let bytes = fs::read(&file_path)
        .map_err(|e| format!("无法读取文件 '{}': {}", path, e))?;

    let mut content = match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => String::from_utf8_lossy(e.as_bytes()).into_owned(),
    };

    // Strip UTF-8 BOM if present
    if content.starts_with('\u{feff}') {
        content.remove(0);
    }

    // Normalize CRLF -> LF for clean internal editing
    if content.contains("\r\n") {
        content = content.replace("\r\n", "\n");
    }

    let line_count = if content.is_empty() {
        1
    } else {
        content.bytes().filter(|&b| b == b'\n').count() + 1
    };

    let name = file_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "未命名.md".to_string());

    Ok(FileReadResult {
        path: normalize_path_string(&file_path),
        name,
        content,
        size_bytes: metadata.len(),
        line_count,
    })
}

#[tauri::command]
fn write_markdown_file(path: String, content: String) -> Result<FileWriteResult, String> {
    let file_path = PathBuf::from(&path);
    if let Some(parent) = file_path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("无法创建目录: {}", e))?;
        }
    }
    let size_bytes = content.len();
    fs::write(&file_path, content.as_bytes())
        .map_err(|e| format!("保存文件失败 '{}': {}", path, e))?;

    Ok(FileWriteResult {
        path: normalize_path_string(&file_path),
        size_bytes,
    })
}

#[tauri::command]
fn create_new_file(dir_path: String, file_name: String) -> Result<String, String> {
    let trimmed = file_name.trim();
    if trimmed.is_empty() {
        return Err("文件名不能为空".to_string());
    }
    let final_name = if trimmed.contains('.') {
        trimmed.to_string()
    } else {
        format!("{}.md", trimmed)
    };
    let target = PathBuf::from(&dir_path).join(final_name);
    if target.exists() {
        return Err("文件已存在".to_string());
    }
    fs::write(&target, b"").map_err(|e| format!("创建文件失败: {}", e))?;
    Ok(normalize_path_string(&target))
}

#[tauri::command]
fn create_new_folder(dir_path: String, folder_name: String) -> Result<String, String> {
    let trimmed = folder_name.trim();
    if trimmed.is_empty() {
        return Err("文件夹名不能为空".to_string());
    }
    let target = PathBuf::from(&dir_path).join(trimmed);
    if target.exists() {
        return Err("文件夹已存在".to_string());
    }
    fs::create_dir_all(&target).map_err(|e| format!("创建文件夹失败: {}", e))?;
    Ok(normalize_path_string(&target))
}

fn is_same_or_descendant(parent: &Path, candidate: &Path) -> bool {
    let p_norm = fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
    let c_norm = fs::canonicalize(candidate).unwrap_or_else(|_| candidate.to_path_buf());
    c_norm == p_norm || c_norm.starts_with(&p_norm)
}

fn unique_dest_path(target_dir: &Path, file_name: &str, is_dir: bool) -> PathBuf {
    let initial = target_dir.join(file_name);
    if !initial.exists() {
        return initial;
    }
    let (stem, ext) = if is_dir {
        (file_name.to_string(), String::new())
    } else {
        match file_name.rsplit_once('.') {
            Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{}", e)),
            _ => (file_name.to_string(), String::new()),
        }
    };

    let first_copy = target_dir.join(format!("{} copy{}", stem, ext));
    if !first_copy.exists() {
        return first_copy;
    }
    let mut idx = 2usize;
    loop {
        let candidate = target_dir.join(format!("{} copy {}{}", stem, idx, ext));
        if !candidate.exists() {
            return candidate;
        }
        idx += 1;
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("无法创建目标目录: {}", e))?;
    let entries = fs::read_dir(src).map_err(|e| format!("无法读取源目录: {}", e))?;
    for entry in entries.flatten() {
        let src_child = entry.path();
        let dst_child = dst.join(entry.file_name());
        if src_child.is_dir() {
            copy_dir_recursive(&src_child, &dst_child)?;
        } else {
            fs::copy(&src_child, &dst_child)
                .map_err(|e| format!("复制文件失败 '{}': {}", src_child.display(), e))?;
        }
    }
    Ok(())
}

#[tauri::command]
fn copy_entry_to_dir(source_path: String, target_dir: String) -> Result<String, String> {
    let src = PathBuf::from(&source_path);
    let dst_dir = PathBuf::from(&target_dir);
    if !src.exists() {
        return Err("源文件或文件夹不存在".to_string());
    }
    if !dst_dir.is_dir() {
        return Err("目标路径不是有效文件夹".to_string());
    }
    if src.is_dir() && is_same_or_descendant(&src, &dst_dir) {
        return Err("不能将文件夹复制到其自身或子目录中".to_string());
    }

    let name = src
        .file_name()
        .ok_or_else(|| "无法获取源文件名".to_string())?
        .to_string_lossy()
        .to_string();
    let dest = unique_dest_path(&dst_dir, &name, src.is_dir());

    if src.is_dir() {
        copy_dir_recursive(&src, &dest)?;
    } else {
        fs::copy(&src, &dest).map_err(|e| format!("复制文件失败: {}", e))?;
    }

    Ok(normalize_path_string(&dest))
}

#[tauri::command]
fn move_entry_to_dir(source_path: String, target_dir: String) -> Result<String, String> {
    let src = PathBuf::from(&source_path);
    let dst_dir = PathBuf::from(&target_dir);
    if !src.exists() {
        return Err("源文件或文件夹不存在".to_string());
    }
    if !dst_dir.is_dir() {
        return Err("目标路径不是有效文件夹".to_string());
    }
    if let Some(parent) = src.parent() {
        let p_norm = fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
        let d_norm = fs::canonicalize(&dst_dir).unwrap_or_else(|_| dst_dir.clone());
        if p_norm == d_norm {
            return Ok(normalize_path_string(&src));
        }
    }
    if src.is_dir() && is_same_or_descendant(&src, &dst_dir) {
        return Err("不能将文件夹移动到其自身或子目录中".to_string());
    }

    let name = src
        .file_name()
        .ok_or_else(|| "无法获取源文件名".to_string())?
        .to_string_lossy()
        .to_string();
    let dest = dst_dir.join(&name);
    if dest.exists() {
        return Err(format!("目标文件夹中已存在同名项 '{}'", name));
    }

    if fs::rename(&src, &dest).is_err() {
        // Cross-device fallback: copy then remove
        if src.is_dir() {
            copy_dir_recursive(&src, &dest)?;
            fs::remove_dir_all(&src).map_err(|e| format!("移除源目录失败: {}", e))?;
        } else {
            fs::copy(&src, &dest).map_err(|e| format!("移动文件失败: {}", e))?;
            fs::remove_file(&src).map_err(|e| format!("移除源文件失败: {}", e))?;
        }
    }

    Ok(normalize_path_string(&dest))
}

#[tauri::command]
fn import_external_entries(
    source_paths: Vec<String>,
    target_dir: String,
) -> Result<Vec<String>, String> {
    let dst_dir = PathBuf::from(&target_dir);
    if !dst_dir.is_dir() {
        return Err("目标路径不是有效文件夹".to_string());
    }
    let mut imported = Vec::new();
    for sp in source_paths {
        let src = PathBuf::from(&sp);
        if !src.exists() {
            continue;
        }
        if src.is_dir() && is_same_or_descendant(&src, &dst_dir) {
            continue;
        }
        let name = match src.file_name() {
            Some(n) => n.to_string_lossy().to_string(),
            None => continue,
        };
        let dest = unique_dest_path(&dst_dir, &name, src.is_dir());
        if src.is_dir() {
            copy_dir_recursive(&src, &dest)?;
        } else {
            fs::copy(&src, &dest).map_err(|e| format!("导入文件失败 '{}': {}", name, e))?;
        }
        imported.push(normalize_path_string(&dest));
    }
    Ok(imported)
}

#[tauri::command]
fn is_directory_path(path: String) -> bool {
    Path::new(&path).is_dir()
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err("路径不存在".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", normalize_path_string(&target)))
            .spawn()
            .map_err(|e| format!("无法打开资源管理器: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("无法打开 Finder: {}", e))?;
    }
    #[cfg(target_os = "linux")]
    {
        let dir = if target.is_dir() {
            target
        } else {
            target.parent().unwrap_or(&target).to_path_buf()
        };
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("无法打开文件管理器: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
fn delete_file(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if target.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| format!("删除文件夹失败: {}", e))
    } else {
        fs::remove_file(&target).map_err(|e| format!("删除文件失败: {}", e))
    }
}

#[tauri::command]
fn rename_file(old_path: String, new_name: String) -> Result<String, String> {
    let old = PathBuf::from(&old_path);
    let parent = old
        .parent()
        .ok_or_else(|| "无法获取父目录".to_string())?;
    let new_path = parent.join(new_name.trim());
    if new_path.exists() {
        return Err("目标文件名已存在".to_string());
    }
    fs::rename(&old, &new_path).map_err(|e| format!("重命名失败: {}", e))?;
    Ok(normalize_path_string(&new_path))
}

fn build_tree(dir: &Path, depth: usize, max_depth: usize) -> Vec<FileTreeNode> {
    if depth > max_depth {
        return Vec::new();
    }
    let entries = match fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(_) => return Vec::new(),
    };

    let mut dirs = Vec::new();
    let mut files = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if path.is_dir() {
            if is_ignored_dir(&name) {
                continue;
            }
            let children = build_tree(&path, depth + 1, max_depth);
            dirs.push(FileTreeNode {
                name,
                path: normalize_path_string(&path),
                is_dir: true,
                children: Some(children),
            });
        } else if is_markdown_or_text_file(&path) || is_image_file(&path) {
            files.push(FileTreeNode {
                name,
                path: normalize_path_string(&path),
                is_dir: false,
                children: None,
            });
        }
    }

    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    dirs.extend(files);
    dirs
}

#[tauri::command]
fn read_directory_tree(
    root_path: String,
    max_depth: Option<usize>,
) -> Result<Vec<FileTreeNode>, String> {
    let root = PathBuf::from(&root_path);
    if !root.is_dir() {
        return Err(format!("路径不是有效文件夹: {}", root_path));
    }
    Ok(build_tree(&root, 0, max_depth.unwrap_or(8)))
}

fn resolve_assets_dir(doc_path: Option<&str>) -> Result<(PathBuf, bool), String> {
    if let Some(dp) = doc_path {
        let p = Path::new(dp);
        if let Some(parent) = p.parent() {
            let assets = parent.join("assets");
            fs::create_dir_all(&assets)
                .map_err(|e| format!("无法创建 assets 目录: {}", e))?;
            return Ok((assets, true));
        }
    }
    let temp_assets = std::env::temp_dir().join("MarkDown-assets");
    fs::create_dir_all(&temp_assets)
        .map_err(|e| format!("无法创建临时图片目录: {}", e))?;
    Ok((temp_assets, false))
}

#[tauri::command]
fn save_image_from_base64(
    doc_path: Option<String>,
    data_base64: String,
    extension: String,
) -> Result<SavedImageResult, String> {
    let clean_b64 = match data_base64.split_once(',') {
        Some((_, b64)) => b64,
        None => data_base64.as_str(),
    };
    let bytes = BASE64
        .decode(clean_b64.trim())
        .map_err(|e| format!("图片解码失败: {}", e))?;

    let ext = extension
        .trim_start_matches('.')
        .to_ascii_lowercase();
    let ext = if ext.is_empty() { "png".to_string() } else { ext };

    let (assets_dir, is_relative_to_doc) = resolve_assets_dir(doc_path.as_deref())?;
    let stamp = Local::now().format("%Y%m%d-%H%M%S-%3f");
    let filename = format!("img-{}.{}", stamp, ext);
    let abs_path = assets_dir.join(&filename);

    fs::write(&abs_path, bytes).map_err(|e| format!("保存图片失败: {}", e))?;

    let abs_str = normalize_path_string(&abs_path);
    let rel_str = if is_relative_to_doc {
        format!("assets/{}", filename)
    } else {
        abs_str.replace('\\', "/")
    };

    Ok(SavedImageResult {
        relative_path: rel_str,
        absolute_path: abs_str,
    })
}

#[tauri::command]
fn copy_image_to_assets(
    doc_path: Option<String>,
    source_image_path: String,
) -> Result<SavedImageResult, String> {
    let src = PathBuf::from(&source_image_path);
    if !src.is_file() || !is_image_file(&src) {
        return Err("不是有效的图片文件".to_string());
    }

    let (assets_dir, is_relative_to_doc) = resolve_assets_dir(doc_path.as_deref())?;
    let orig_name = src
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "image".to_string());
    let ext = src
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_else(|| "png".to_string());

    let mut filename = format!("{}.{}", orig_name, ext);
    let mut target = assets_dir.join(&filename);
    if target.exists() {
        let stamp = Local::now().format("%Y%m%d-%H%M%S");
        filename = format!("{}-{}.{}", orig_name, stamp, ext);
        target = assets_dir.join(&filename);
    }

    fs::copy(&src, &target).map_err(|e| format!("复制图片失败: {}", e))?;

    let abs_str = normalize_path_string(&target);
    let rel_str = if is_relative_to_doc {
        format!("assets/{}", filename)
    } else {
        abs_str.replace('\\', "/")
    };

    Ok(SavedImageResult {
        relative_path: rel_str,
        absolute_path: abs_str,
    })
}

fn percent_decode_path(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let h1 = (bytes[i + 1] as char).to_digit(16);
            let h2 = (bytes[i + 2] as char).to_digit(16);
            if let (Some(a), Some(b)) = (h1, h2) {
                out.push(((a << 4) | b) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| input.to_string())
}

fn resolve_candidate_image_path(doc_path: Option<&str>, image_src: &str) -> PathBuf {
    let trimmed = image_src.trim();
    let decoded = percent_decode_path(trimmed);

    let try_paths = [decoded.as_str(), trimmed];
    for candidate_str in try_paths {
        let candidate = PathBuf::from(candidate_str);
        let resolved = if candidate.is_absolute() {
            candidate
        } else if let Some(dp) = doc_path {
            Path::new(dp)
                .parent()
                .map(|p| p.join(candidate_str))
                .unwrap_or(candidate)
        } else {
            candidate
        };
        if resolved.exists() {
            return resolved;
        }
    }

    // Fallback to decoded path relative to doc
    let fallback = PathBuf::from(&decoded);
    if fallback.is_absolute() {
        fallback
    } else if let Some(dp) = doc_path {
        Path::new(dp)
            .parent()
            .map(|p| p.join(&decoded))
            .unwrap_or(fallback)
    } else {
        fallback
    }
}

#[tauri::command]
fn read_image_as_data_url(
    doc_path: Option<String>,
    image_src: String,
) -> Result<String, String> {
    let trimmed = image_src.trim();
    if trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
        || trimmed.starts_with("data:")
    {
        return Ok(trimmed.to_string());
    }

    let resolved = resolve_candidate_image_path(doc_path.as_deref(), trimmed);

    let bytes = fs::read(&resolved)
        .map_err(|e| format!("无法读取图片 '{}': {}", resolved.display(), e))?;
    let mime = match resolved
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("bmp") => "image/bmp",
        Some("avif") => "image/avif",
        _ => "application/octet-stream",
    };

    Ok(format!("data:{};base64,{}", mime, BASE64.encode(bytes)))
}

#[tauri::command]
fn resolve_local_image_path(
    doc_path: Option<String>,
    image_src: String,
) -> Result<String, String> {
    let resolved = resolve_candidate_image_path(doc_path.as_deref(), &image_src);
    Ok(normalize_path_string(&resolved))
}

fn make_snippet(line: &str, match_start: usize, match_end: usize) -> (String, usize, usize) {
    // Convert byte offsets safely on UTF-8 char boundaries
    let chars: Vec<(usize, char)> = line.char_indices().collect();
    if chars.is_empty() {
        return (String::new(), 0, 0);
    }

    let start_char_idx = chars
        .iter()
        .position(|(b, _)| *b >= match_start)
        .unwrap_or(0);
    let end_char_idx = chars
        .iter()
        .position(|(b, _)| *b >= match_end)
        .unwrap_or(chars.len());

    let context = 42usize;
    let slice_start_char = start_char_idx.saturating_sub(context);
    let slice_end_char = (end_char_idx + context).min(chars.len());

    let prefix_ellipsis = slice_start_char > 0;
    let suffix_ellipsis = slice_end_char < chars.len();

    let byte_start = chars[slice_start_char].0;
    let byte_end = if slice_end_char < chars.len() {
        chars[slice_end_char].0
    } else {
        line.len()
    };

    let core = &line[byte_start..byte_end];
    let mut snippet = String::with_capacity(core.len() + 6);
    let mut offset_chars = 0usize;
    if prefix_ellipsis {
        snippet.push('…');
        offset_chars = 1;
    }
    snippet.push_str(core);
    if suffix_ellipsis {
        snippet.push('…');
    }

    let rel_start = (start_char_idx - slice_start_char) + offset_chars;
    let rel_end = (end_char_idx - slice_start_char) + offset_chars;
    (snippet, rel_start, rel_end)
}

#[tauri::command]
fn search_workspace(
    root_path: String,
    query: String,
    case_sensitive: bool,
    use_regex: bool,
    whole_word: bool,
    max_results: Option<usize>,
) -> Result<WorkspaceSearchResult, String> {
    let start_time = Instant::now();
    if query.is_empty() {
        return Ok(WorkspaceSearchResult {
            groups: Vec::new(),
            total_matches: 0,
            files_matched: 0,
            files_searched: 0,
            elapsed_ms: 0,
            truncated: false,
        });
    }

    let pattern = if use_regex {
        query.clone()
    } else {
        regex::escape(&query)
    };
    let final_pattern = if whole_word {
        format!(r"\b(?:{})\b", pattern)
    } else {
        pattern
    };

    let re = RegexBuilder::new(&final_pattern)
        .case_insensitive(!case_sensitive)
        .build()
        .map_err(|e| format!("搜索表达式无效: {}", e))?;

    let root = PathBuf::from(&root_path);
    if !root.is_dir() {
        return Err("无效的工作区目录".to_string());
    }

    // Collect candidate files quickly
    let mut files: Vec<PathBuf> = Vec::new();
    let walker = WalkDir::new(&root).into_iter().filter_entry(|e| {
        if e.depth() == 0 {
            return true;
        }
        if e.file_type().is_dir() {
            let name = e.file_name().to_string_lossy();
            return !is_ignored_dir(&name);
        }
        true
    });

    for entry in walker.flatten() {
        if entry.file_type().is_file() && is_markdown_or_text_file(entry.path()) {
            if let Ok(meta) = entry.metadata() {
                // Skip gigantic binary/log files > 30MB
                if meta.len() <= 30 * 1024 * 1024 {
                    files.push(entry.into_path());
                }
            }
        }
    }

    let files_searched = files.len();
    let max_per_file = 120usize;
    let limit = max_results.unwrap_or(1000);

    // Parallel full-text search across CPU cores using Rayon
    let mut groups: Vec<FileSearchGroup> = files
        .par_iter()
        .filter_map(|path| {
            let bytes = fs::read(path).ok()?;
            let text = String::from_utf8_lossy(&bytes);
            let mut matches = Vec::new();

            for (idx, raw_line) in text.lines().enumerate() {
                if matches.len() >= max_per_file {
                    break;
                }
                let line = raw_line.trim_end_matches('\r');
                for m in re.find_iter(line) {
                    if matches.len() >= max_per_file {
                        break;
                    }
                    let col_char = line[..m.start()].chars().count() + 1;
                    let len_char = line[m.start()..m.end()].chars().count();
                    let (snippet, rel_start, rel_end) = make_snippet(line, m.start(), m.end());
                    matches.push(SearchLineMatch {
                        line_number: idx + 1,
                        column: col_char,
                        match_length: len_char,
                        line_text: snippet,
                        match_start_in_snippet: rel_start,
                        match_end_in_snippet: rel_end,
                    });
                }
            }

            if matches.is_empty() {
                return None;
            }

            let file_name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            let relative_path = path
                .strip_prefix(&root)
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| file_name.clone());

            Some(FileSearchGroup {
                file_path: normalize_path_string(path),
                file_name,
                relative_path,
                matches,
            })
        })
        .collect();

    groups.sort_by(|a, b| {
        a.relative_path
            .to_lowercase()
            .cmp(&b.relative_path.to_lowercase())
    });

    let mut total_matches = 0usize;
    let mut truncated = false;
    let mut final_groups = Vec::new();

    for mut g in groups {
        if total_matches >= limit {
            truncated = true;
            break;
        }
        let remaining = limit - total_matches;
        if g.matches.len() > remaining {
            g.matches.truncate(remaining);
            truncated = true;
        }
        total_matches += g.matches.len();
        final_groups.push(g);
    }

    let files_matched = final_groups.len();
    Ok(WorkspaceSearchResult {
        groups: final_groups,
        total_matches,
        files_matched,
        files_searched,
        elapsed_ms: start_time.elapsed().as_millis(),
        truncated,
    })
}

#[tauri::command]
fn export_html_file(path: String, html_content: String) -> Result<(), String> {
    fs::write(&path, html_content.as_bytes())
        .map_err(|e| format!("导出 HTML 失败 '{}': {}", path, e))
}

fn collect_cli_file_args<I: IntoIterator<Item = String>>(args: I) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .filter(|a| {
            let p = Path::new(a);
            p.is_file() && is_markdown_or_text_file(p)
        })
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_files = collect_cli_file_args(std::env::args());

    tauri::Builder::default()
        .manage(StartupFiles(Mutex::new(initial_files)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let new_files = collect_cli_file_args(args);
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            if !new_files.is_empty() {
                let _ = app.emit("open-files", new_files);
            }
        }))
        .invoke_handler(tauri::generate_handler![
            get_startup_files,
            read_markdown_file,
            write_markdown_file,
            create_new_file,
            create_new_folder,
            copy_entry_to_dir,
            move_entry_to_dir,
            import_external_entries,
            is_directory_path,
            reveal_in_explorer,
            delete_file,
            rename_file,
            read_directory_tree,
            save_image_from_base64,
            copy_image_to_assets,
            read_image_as_data_url,
            resolve_local_image_path,
            search_workspace,
            export_html_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MarkDown application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn test_make_snippet_utf8_boundaries() {
        let line = "这是一段包含中文和 MarkDown 搜索测试关键词的长文本内容，用于验证 UTF-8 字符边界切片安全性。";
        let start = line.find("MarkDown").unwrap();
        let end = start + "MarkDown".len();
        let (snippet, rel_start, rel_end) = make_snippet(line, start, end);
        let chars: Vec<char> = snippet.chars().collect();
        let extracted: String = chars[rel_start..rel_end].iter().collect();
        assert_eq!(extracted, "MarkDown");
    }

    #[test]
    fn test_parallel_workspace_search_large_file() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("markdown-search-test-{}", nanos));
        fs::create_dir_all(&temp_dir).unwrap();

        // Generate a ~1MB Markdown file with 15,000 lines
        let mut big_content = String::with_capacity(1_100_000);
        for i in 1..=15_000 {
            if i == 7500 {
                big_content.push_str("## 特殊目标章节：MarkDown极速搜索引擎验证\n");
            } else {
                big_content.push_str(&format!(
                    "第 {} 行普通正文内容，用于测试大文件读写与多线程全文搜索性能。\n",
                    i
                ));
            }
        }
        let big_file = temp_dir.join("large_doc.md");
        fs::write(&big_file, &big_content).unwrap();

        let read_res = read_markdown_file(big_file.to_string_lossy().to_string()).unwrap();
        assert_eq!(read_res.line_count, 15_001);
        assert!(read_res.size_bytes > 800_000);

        let search_res = search_workspace(
            temp_dir.to_string_lossy().to_string(),
            "MarkDown极速搜索引擎".to_string(),
            false,
            false,
            false,
            Some(100),
        )
        .unwrap();

        assert_eq!(search_res.total_matches, 1);
        assert_eq!(search_res.groups[0].matches[0].line_number, 7500);
        assert!(search_res.elapsed_ms < 2000);

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_workspace_file_operations() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("markdown-ws-ops-{}", nanos));
        fs::create_dir_all(&root).unwrap();

        let sub = create_new_folder(root.to_string_lossy().to_string(), "sub".to_string()).unwrap();
        let note = create_new_file(root.to_string_lossy().to_string(), "demo".to_string()).unwrap();
        assert!(note.ends_with("demo.md"));

        // Copy twice into same dir -> demo copy.md, demo copy 2.md
        let c1 = copy_entry_to_dir(note.clone(), root.to_string_lossy().to_string()).unwrap();
        assert!(c1.ends_with("demo copy.md"));
        let c2 = copy_entry_to_dir(note.clone(), root.to_string_lossy().to_string()).unwrap();
        assert!(c2.ends_with("demo copy 2.md"));

        // Move c1 into sub/
        let moved = move_entry_to_dir(c1, sub.clone()).unwrap();
        assert!(Path::new(&moved).exists());

        // Self-copy guard on folder
        assert!(copy_entry_to_dir(sub.clone(), sub.clone()).is_err());

        // External import into sub/
        let imported = import_external_entries(vec![c2.clone()], sub.clone()).unwrap();
        assert_eq!(imported.len(), 1);
        assert!(Path::new(&imported[0]).exists());

        // Assets image files must appear in directory tree (Issue #6)
        let assets = create_new_folder(root.to_string_lossy().to_string(), "assets".to_string()).unwrap();
        let img_path = PathBuf::from(&assets).join("demo.png");
        fs::write(&img_path, b"PNG").unwrap();
        let tree = read_directory_tree(root.to_string_lossy().to_string(), Some(4)).unwrap();
        let assets_node = tree.iter().find(|n| n.is_dir && n.name == "assets").unwrap();
        let children = assets_node.children.as_ref().unwrap();
        assert!(
            children.iter().any(|c| !c.is_dir && c.name == "demo.png"),
            "assets/demo.png must be visible in directory tree"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_percent_decode_and_local_images() {
        assert_eq!(
            percent_decode_path("assets/Markdown%20Test%20Image%20With%20Spaces.png"),
            "assets/Markdown Test Image With Spaces.png"
        );
        let test_doc = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("markdown-compatibility-test-main")
            .join("markdown-compatibility-test.md");
        if test_doc.exists() {
            let doc_str = Some(test_doc.to_string_lossy().to_string());
            for img in [
                "assets/markdown-test-relative.png",
                "assets/Markdown%20Test%20Image%20With%20Spaces.png",
                "assets/markdown-test-jpeg.jpg",
                "assets/markdown-test-webp.webp",
                "assets/markdown-test-html.png",
                "assets/Pasted image 20261004143000.png",
            ] {
                let data_url = read_image_as_data_url(doc_str.clone(), img.to_string()).unwrap();
                assert!(
                    data_url.starts_with("data:image/"),
                    "Expected data:image/ for {}, got prefix {}",
                    img,
                    &data_url[..data_url.len().min(30)]
                );
            }
        }
    }
}


import katex from "katex";
import mermaid from "mermaid";
import { markdownToTiptapHtml } from "./markdownParser";
import { formatHours, parsePlannerConfig } from "./workPlanner";
import { isTauriEnv, readImageAsDataUrl } from "./tauriApi";
import type { ThemeId } from "../types/editor";

const THEME_EXPORT_VARS: Record<
  ThemeId,
  {
    bg: string;
    fg: string;
    muted: string;
    border: string;
    codeBg: string;
    quoteBg: string;
    accent: string;
    font: string;
  }
> = {
  github: {
    bg: "#ffffff",
    fg: "#24292f",
    muted: "#57606a",
    border: "#d0d7de",
    codeBg: "#f6f8fa",
    quoteBg: "#f6f8fa",
    accent: "#0969da",
    font: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  newsprint: {
    bg: "#f9f8f4",
    fg: "#2c2a28",
    muted: "#6b6660",
    border: "#dcd7cc",
    codeBg: "#f0ede4",
    quoteBg: "#f3f0e8",
    accent: "#7a4e2d",
    font: 'Georgia, "Noto Serif SC", "Songti SC", "SimSun", serif',
  },
  sepia: {
    bg: "#f5efe0",
    fg: "#3d3122",
    muted: "#7c6a54",
    border: "#ded2bc",
    codeBg: "#ebe2ce",
    quoteBg: "#efe6d4",
    accent: "#9c5a20",
    font: '"PingFang SC", "Microsoft YaHei", -apple-system, sans-serif',
  },
  night: {
    bg: "#161920",
    fg: "#e2e6ee",
    muted: "#95a0b3",
    border: "#2c3342",
    codeBg: "#1f2430",
    quoteBg: "#1d222e",
    accent: "#60a5fa",
    font: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
};

export async function buildStandaloneHtml(params: {
  title: string;
  markdown: string;
  theme: ThemeId;
  docPath: string | null;
}): Promise<string> {
  const { title, markdown, theme, docPath } = params;
  const v = THEME_EXPORT_VARS[theme];

  const rawHtml = markdownToTiptapHtml(markdown);
  const container = document.createElement("div");
  container.innerHTML = rawHtml;

  // Remove hidden comments & sanitized scripts from exported HTML
  container
    .querySelectorAll(
      '[data-type="html-comment"], [data-type="html-comment-inline"]'
    )
    .forEach((el) => el.remove());

  // Render Front Matter nicely
  container.querySelectorAll('[data-type="front-matter"]').forEach((el) => {
    const yaml = el.getAttribute("data-yaml") || "";
    const details = document.createElement("details");
    details.className = "front-matter-export";
    details.innerHTML = `<summary>YAML Front Matter</summary><pre></pre>`;
    const pre = details.querySelector("pre");
    if (pre) pre.textContent = yaml;
    el.replaceWith(details);
  });

  // Render Callouts nicely
  container.querySelectorAll('[data-type="callout-block"]').forEach((el) => {
    const type = (el.getAttribute("data-callout-type") || "note").toUpperCase();
    const customTitle = el.getAttribute("data-title") || type;
    const header = document.createElement("div");
    header.className = "callout-export-title";
    header.textContent = customTitle;
    el.className = `callout-export callout-${type.toLowerCase()}`;
    el.prepend(header);
  });

  // Render <details> blocks natively
  container.querySelectorAll('[data-type="details-block"]').forEach((el) => {
    const summaryText = el.getAttribute("data-summary") || "详情";
    const details = document.createElement("details");
    details.open = true;
    const summary = document.createElement("summary");
    summary.textContent = summaryText;
    details.append(summary);
    while (el.firstChild) details.append(el.firstChild);
    el.replaceWith(details);
  });

  // Render Footnote refs & defs
  container.querySelectorAll('[data-type="footnote-ref"]').forEach((el) => {
    const id = el.getAttribute("data-id") || "1";
    el.outerHTML = `<sup><a href="#fn-${encodeURIComponent(id)}">[${id}]</a></sup>`;
  });
  container.querySelectorAll('[data-type="footnote-def"]').forEach((el) => {
    const id = el.getAttribute("data-id") || "1";
    el.setAttribute("id", `fn-${id}`);
    el.className = "footnote-def-export";
    const badge = document.createElement("strong");
    badge.textContent = `[^${id}] `;
    el.prepend(badge);
  });

  // Render Wiki links, tags, block IDs
  container.querySelectorAll('[data-type="wiki-link"]').forEach((el) => {
    const target = el.getAttribute("data-target") || "";
    const alias = el.getAttribute("data-alias") || target;
    el.className = "wiki-export";
    el.textContent = alias;
  });
  container.querySelectorAll('[data-type="obsidian-tag"]').forEach((el) => {
    const tag = el.getAttribute("data-tag") || "";
    el.className = "tag-export";
    el.textContent = `#${tag}`;
  });
  container.querySelectorAll('[data-type="block-id"]').forEach((el) => {
    const id = el.getAttribute("data-id") || "";
    el.className = "block-id-export";
    el.textContent = `^${id}`;
  });
  container.querySelectorAll('[data-type="priority-badge"]').forEach((el) => {
    const level = (el.getAttribute("data-level") || "P1").toUpperCase();
    const labelMap: Record<string, string> = {
      P0: "P0 紧急",
      P1: "P1 高",
      P2: "P2 中",
      P3: "P3 低",
    };
    el.className = `priority-export priority-${level.toLowerCase()}`;
    el.textContent = labelMap[level] || level;
  });
  container.querySelectorAll('[data-type="ddl-badge"]').forEach((el) => {
    const date = el.getAttribute("data-date") || "";
    el.className = "ddl-export";
    el.textContent = `DDL ${date}`;
  });
  container.querySelectorAll('[data-type="todo-planner"]').forEach((el) => {
    const raw = el.getAttribute("data-config") || "{}";
    const cfg = parsePlannerConfig(raw);
    const wrap = document.createElement("div");

    const taskRows = cfg.tasks
      .map(
        (t) =>
          `<tr><td>${t.completed ? "☑" : "☐"}</td><td>${t.inserted ? "⚡ " : ""}${t.title
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")}</td><td>${t.priority}</td><td>${t.ddl || "无 DDL（待定）"}</td><td>${formatHours(t.hours)}</td></tr>`
      )
      .join("");
    const taskTableHtml = `<table><thead><tr><th>完成</th><th>任务内容</th><th>优先级</th><th>截止日期 (DDL)</th><th>预计工作量</th></tr></thead><tbody>${taskRows}</tbody></table>`;

    const scheduledRows = (cfg.scheduledTasks || [])
      .filter((st) => st.title.trim())
      .map(
        (st) =>
          `<tr><td>${st.completed ? "☑" : "☐"}</td><td>⏰ ${st.title
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")}</td><td>${st.date}</td><td>${st.startTime}–${st.endTime}</td></tr>`
      )
      .join("");
    const scheduledHtml = scheduledRows
      ? `<h3 style="margin-top:24px;">⏰ 定点任务</h3><table><thead><tr><th>完成</th><th>任务内容</th><th>指定日期</th><th>指定时段</th></tr></thead><tbody>${scheduledRows}</tbody></table>`
      : "";

    const fixedRows = (cfg.fixedTasks || [])
      .filter((f) => f.enabled && f.title.trim())
      .map(
        (f) =>
          `<tr><td>📌 ${f.title
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")}</td><td>${f.startTime}–${f.endTime}</td></tr>`
      )
      .join("");
    const fixedHtml = fixedRows
      ? `<h3 style="margin-top:24px;">📌 固定周期日程</h3><table><thead><tr><th>固定事项</th><th>固定时段</th></tr></thead><tbody>${fixedRows}</tbody></table>`
      : "";

    wrap.innerHTML = `${taskTableHtml}${scheduledHtml}${fixedHtml}`;
    el.replaceWith(wrap);
  });

  // Render inline KaTeX
  container.querySelectorAll('[data-type="math-inline"]').forEach((el) => {
    const latex = el.getAttribute("data-latex") || "";
    try {
      el.innerHTML = katex.renderToString(latex, {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      el.textContent = `$${latex}$`;
    }
  });

  // Render block KaTeX
  container.querySelectorAll('[data-type="math-block"]').forEach((el) => {
    const latex = el.getAttribute("data-latex") || "";
    el.setAttribute("class", "math-block");
    try {
      el.innerHTML = katex.renderToString(latex, {
        displayMode: true,
        throwOnError: false,
      });
    } catch {
      el.textContent = `$$${latex}$$`;
    }
  });

  // Render Mermaid SVGs sequentially
  const mermaidNodes = Array.from(
    container.querySelectorAll('[data-type="mermaid-block"]')
  );
  if (mermaidNodes.length > 0) {
    mermaid.initialize({
      startOnLoad: false,
      theme: theme === "night" ? "dark" : "default",
      securityLevel: "loose",
    });
    for (let i = 0; i < mermaidNodes.length; i++) {
      const node = mermaidNodes[i];
      const code = node.getAttribute("data-code") || "";
      node.setAttribute("class", "mermaid-export");
      try {
        const { svg } = await mermaid.render(`export-mmd-${Date.now()}-${i}`, code);
        node.innerHTML = svg;
      } catch {
        node.innerHTML = `<pre><code>${code}</code></pre>`;
      }
    }
  }

  // Embed local images as base64 data URLs when running in Tauri
  if (isTauriEnv()) {
    const imgs = Array.from(container.querySelectorAll("img"));
    for (const img of imgs) {
      const mdSrc =
        img.getAttribute("data-md-src") || img.getAttribute("src") || "";
      if (
        mdSrc &&
        !mdSrc.startsWith("http://") &&
        !mdSrc.startsWith("https://") &&
        !mdSrc.startsWith("data:")
      ) {
        try {
          const dataUrl = await readImageAsDataUrl(docPath, mdSrc);
          img.setAttribute("src", dataUrl);
        } catch {
          // keep original path if missing
        }
      }
    }
  }

  // Respect image alignment (data-align="left|center|right") in exported HTML
  container.querySelectorAll("img[data-align]").forEach((img) => {
    const align = img.getAttribute("data-align");
    if (align === "left" || align === "center" || align === "right") {
      const wrap = document.createElement("p");
      wrap.style.textAlign = align;
      img.replaceWith(wrap);
      wrap.append(img);
    }
  });

  // Apply O(1) table column alignments (data-col-aligns) & custom column widths (data-col-widths)
  container.querySelectorAll("table[data-col-aligns], table[data-col-widths]").forEach((tbl) => {
    const rawAligns = tbl.getAttribute("data-col-aligns") || "";
    const aligns = rawAligns ? rawAligns.split(",").map((s) => s.trim().toLowerCase()) : [];
    const rawWidths = tbl.getAttribute("data-col-widths") || "";
    const widths = rawWidths
      ? rawWidths.split(",").map((s) => Math.round(Number(s.trim()))).filter((n) => n >= 36)
      : [];

    if (widths.length > 0) {
      const total = widths.reduce((a, b) => a + b, 0);
      (tbl as HTMLElement).style.width = `${total}px`;
      (tbl as HTMLElement).style.tableLayout = "fixed";
      const cg = document.createElement("colgroup");
      widths.forEach((w) => {
        const col = document.createElement("col");
        col.style.width = `${w}px`;
        cg.appendChild(col);
      });
      tbl.prepend(cg);
    }

    if (aligns.length > 0) {
      tbl.querySelectorAll("tr").forEach((tr) => {
        Array.from(tr.children).forEach((cell, idx) => {
          const a = aligns[idx];
          if (
            (a === "left" || a === "center" || a === "right") &&
            !cell.getAttribute("data-align") &&
            !(cell as HTMLElement).style.textAlign
          ) {
            (cell as HTMLElement).style.textAlign = a;
          }
        });
      });
    }
  });

  // Render task list checkboxes neatly
  container.querySelectorAll('li[data-type="taskItem"]').forEach((li) => {
    const checked = li.getAttribute("data-checked") === "true";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.disabled = true;
    if (checked) checkbox.setAttribute("checked", "checked");
    checkbox.style.marginRight = "8px";
    const firstP = li.querySelector(":scope > p");
    if (firstP) {
      firstP.prepend(checkbox);
    } else {
      li.prepend(checkbox);
    }
  });

  const safeTitle = title
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeTitle}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.21/dist/katex.min.css" />
<style>
  :root { color-scheme: ${theme === "night" ? "dark" : "light"}; }
  body {
    margin: 0;
    padding: 40px 24px 80px;
    background: ${v.bg};
    color: ${v.fg};
    font-family: ${v.font};
    font-size: 16px;
    line-height: 1.75;
  }
  main { max-width: 840px; margin: 0 auto; }
  h1, h2, h3, h4, h5, h6 { margin: 1.5em 0 0.6em; line-height: 1.35; font-weight: 700; }
  h1 { font-size: 2em; padding-bottom: 0.3em; border-bottom: 1px solid ${v.border}; }
  h2 { font-size: 1.55em; padding-bottom: 0.25em; border-bottom: 1px solid ${v.border}; }
  h3 { font-size: 1.25em; }
  p { margin: 0.85em 0; }
  a { color: ${v.accent}; text-decoration: none; }
  a:hover { text-decoration: underline; }
  code {
    background: ${v.codeBg};
    padding: 0.15em 0.4em;
    border-radius: 4px;
    font-family: "Cascadia Code", "JetBrains Mono", Consolas, monospace;
    font-size: 0.9em;
  }
  pre {
    background: ${v.codeBg};
    border: 1px solid ${v.border};
    border-radius: 8px;
    padding: 14px 18px;
    overflow-x: auto;
    line-height: 1.55;
  }
  pre code { background: transparent; padding: 0; }
  kbd {
    padding: 2px 6px;
    border: 1px solid ${v.border};
    border-bottom-width: 2px;
    border-radius: 5px;
    background: ${v.codeBg};
    font-size: 0.84em;
  }
  blockquote {
    margin: 1em 0;
    padding: 0.6em 1em;
    border-left: 4px solid ${v.accent};
    background: ${v.quoteBg};
    color: ${v.muted};
    border-radius: 0 6px 6px 0;
  }
  .callout-export {
    margin: 1em 0;
    padding: 10px 14px;
    border-left: 4px solid ${v.accent};
    background: ${v.quoteBg};
    border-radius: 6px;
  }
  .callout-export-title { font-weight: 700; color: ${v.accent}; margin-bottom: 4px; }
  details {
    margin: 1em 0;
    padding: 8px 14px;
    border: 1px solid ${v.border};
    border-radius: 8px;
    background: ${v.codeBg};
  }
  details summary { font-weight: 600; cursor: pointer; }
  dl dt { font-weight: 700; margin-top: 0.8em; }
  dl dd { margin: 0.25em 0 0.7em 1.5em; padding-left: 0.8em; border-left: 2px solid ${v.border}; color: ${v.muted}; }
  .footnote-def-export { font-size: 0.92em; padding: 6px 10px; border-left: 3px solid ${v.border}; background: ${v.codeBg}; margin: 0.5em 0; }
  .wiki-export, .tag-export { background: rgba(9, 105, 218, 0.12); color: ${v.accent}; padding: 1px 6px; border-radius: 5px; font-size: 0.9em; }
  .block-id-export { font-family: Consolas, monospace; font-size: 0.78em; color: ${v.muted}; }
  .priority-export { display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 0.8em; font-weight: 600; }
  .priority-p0 { background: rgba(220, 38, 38, 0.14); color: #dc2626; }
  .priority-p1 { background: rgba(234, 88, 12, 0.14); color: #ea580c; }
  .priority-p2 { background: rgba(37, 99, 235, 0.14); color: #2563eb; }
  .priority-p3 { background: rgba(100, 116, 139, 0.15); color: #64748b; }
  .ddl-export { display: inline-block; padding: 1px 7px; border-radius: 5px; font-size: 0.82em; background: rgba(9, 105, 218, 0.1); color: ${v.accent}; font-family: Consolas, monospace; }
  table { border-collapse: collapse; width: 100%; max-width: 100%; margin: 1.2em 0; }
  table[data-table-align]:not([data-col-widths]) { width: auto; max-width: 100%; }
  table[data-table-align="left"] { margin-left: 0; margin-right: auto; }
  table[data-table-align="center"] { margin-left: auto; margin-right: auto; }
  table[data-table-align="right"] { margin-left: auto; margin-right: 0; }
  th, td { border: 1px solid ${v.border}; padding: 8px 10px; vertical-align: middle; word-break: break-word; overflow-wrap: anywhere; }
  th { background: ${v.codeBg}; font-weight: 600; }
  img { max-width: 100%; border-radius: 6px; }
  hr { border: none; border-top: 1px solid ${v.border}; margin: 2em 0; }
  ul[data-type="taskList"] { list-style: none; padding-left: 4px; }
  mark { background: rgba(250, 204, 21, 0.38); padding: 0 3px; border-radius: 3px; }
  .math-block { margin: 1.2em 0; text-align: center; overflow-x: auto; }
  .mermaid-export { margin: 1.2em 0; display: flex; justify-content: center; }
  @media print {
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { padding: 0; background: #fff; color: #000; }
  }
</style>
</head>
<body>
<main>
${container.innerHTML}
</main>
</body>
</html>`;
}

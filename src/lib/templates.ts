import {
  buildOrUpdatePlannerMarkdown,
  createDefaultPlannerConfig,
} from "./workPlanner";

export type TemplateId = "todo-planner";

export interface DocumentTemplateMeta {
  id: TemplateId;
  name: string;
  description: string;
}

export const DOCUMENT_TEMPLATES: DocumentTemplateMeta[] = [
  {
    id: "todo-planner",
    name: "待办事项与工作排期",
    description: "上方每日可勾选待办 + 中间时段日程表 + 下方下拉式任务总表",
  },
];

export function buildDocumentTemplate(templateId: TemplateId): {
  title: string;
  content: string;
} {
  const today = new Date();
  const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  switch (templateId) {
    case "todo-planner":
    default: {
      const cfg = createDefaultPlannerConfig(dateStr);
      const { markdown } = buildOrUpdatePlannerMarkdown(cfg, undefined, dateStr);
      return {
        title: `待办事项-${dateStr}.md`,
        content: markdown,
      };
    }
  }
}

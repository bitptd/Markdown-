function formatDateOffset(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildTodoDocumentTemplate(): string {
  const today = formatDateOffset(0);
  const tomorrow = formatDateOffset(1);
  const in3Days = formatDateOffset(3);
  const nextWeek = formatDateOffset(7);

  return `# 待办事项清单 (${today})

> [!TIP] 快捷交互说明
> - **优先级徽章**：输入 \`[P0]\` / \`[P1]\` / \`[P2]\` / \`[P3]\` 自动渲染，**点击徽章**可直接循环切换优先级。
> - **截止日期 (DDL)**：输入 \`@ddl(YYYY-MM-DD)\` 自动显示倒计时与逾期提醒，**点击日期**可直接弹出日历修改。
> - **类 Excel 表格**：点进下方表格后，顶部会出现「增删行列/对齐」工具条；按 \`Enter\` 进入下一行（末行自动增行）、\`Shift+Enter\` 格内换行、\`Tab\` 进入右侧单元格、方向键可移出表格。

## 今日聚焦

- [ ] [P0] @ddl(${today}) 完成核心紧急任务（点击优先级或日期可直接修改）
- [ ] [P1] @ddl(${tomorrow}) 推进本周重点开发/文档事项
- [ ] [P2] @ddl(${in3Days}) 整理待跟进的常规事项
- [x] [P3] @ddl(${today}) 创建本期待办事项清单

## 任务排期总表

| 状态 | 待办事项 | 优先级 | 截止日期 (DDL) | 备注 |
| :---: | :--- | :---: | :---: | :--- |
| 进行中 | 核心功能交付 | [P0] | @ddl(${today}) | 最高优先级，今日内闭环 |
| 待开始 | 方案评审与文档更新 | [P1] | @ddl(${tomorrow}) | 需提前同步相关同事 |
| 待开始 | 性能优化与细节打磨 | [P2] | @ddl(${in3Days}) | 视主线进度安排 |
| 规划中 | 长期技术债清理 | [P3] | @ddl(${nextWeek}) | 低优先级，空余时间处理 |

## 复盘与备忘

- 
`;
}

export function buildTodoTableSnippet(): string {
  const today = formatDateOffset(0);
  const tomorrow = formatDateOffset(1);
  const in3Days = formatDateOffset(3);

  return `| 状态 | 待办事项 | 优先级 | 截止日期 (DDL) | 备注 |
| :---: | :--- | :---: | :---: | :--- |
| 待开始 | 紧急待办任务 | [P0] | @ddl(${today}) |  |
| 待开始 | 重要跟进事项 | [P1] | @ddl(${tomorrow}) |  |
| 待开始 | 常规计划事项 | [P2] | @ddl(${in3Days}) |  |`;
}

export function buildTodoChecklistSnippet(): string {
  const today = formatDateOffset(0);
  const tomorrow = formatDateOffset(1);
  const in3Days = formatDateOffset(3);

  return `- [ ] [P0] @ddl(${today}) 紧急待办任务
- [ ] [P1] @ddl(${tomorrow}) 高优先级任务
- [ ] [P2] @ddl(${in3Days}) 中优先级任务`;
}

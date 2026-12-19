// Phase-specific compact clauses for the plan gate system prompt section.
export const PLAN_PENDING_TEXT = '计划审批卡等待用户回答；停止调用任何工具，简短说明并等待用户点击批准/修改，不要提前起草确认或执行命令。';

export const PLAN_APPROVED_TEXT = '计划已获批，但任务卡尚未确认。下一步 `task action=file` 落卡并 `task action=propose` 等任务卡确认；在此之前仍不得写文件或运行 shell / `run_code` 副作用。';

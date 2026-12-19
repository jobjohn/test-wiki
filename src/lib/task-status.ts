export const TASK_COLUMNS = { todo: "未着手", doing: "進行中", done: "完了" } as const;
export type TaskStatus = keyof typeof TASK_COLUMNS;
export const TASK_STATUSES = Object.keys(TASK_COLUMNS) as TaskStatus[];

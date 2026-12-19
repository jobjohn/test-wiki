import { z } from "zod";
import { all, get, run, transaction } from "./db";
import { NotFoundError, StaleError, ValidationError } from "./errors";
import { TASK_STATUSES, type TaskStatus } from "./task-status";

export interface TaskProject {
  id: number;
  name: string;
  projectKey: string;
  description: string;
  nextCardNumber: number;
  version: number;
}

export interface TaskBoard {
  id: number;
  projectId: number;
  projectName: string;
  projectKey: string;
  name: string;
  version: number;
}

export interface TaskBoardSummary extends TaskBoard {
  todoCount: number;
  doingCount: number;
  doneCount: number;
}

export interface TaskProjectSummary extends TaskProject {
  boards: TaskBoardSummary[];
  todoCount: number;
  doingCount: number;
  doneCount: number;
}

export interface TaskCard {
  id: number;
  cardNumber: number;
  taskKey: string;
  title: string;
  description: string;
  status: TaskStatus;
  assigneeId: number | null;
  assigneeName: string | null;
  pageId: number | null;
  pageTitle: string | null;
  dueDate: string | null;
  version: number;
}

export interface BoardUpdateResult {
  projectId: number;
  boardId?: number;
}

const PROJECT_SELECT = `
  SELECT id, name, project_key AS projectKey, description, next_card_number AS nextCardNumber, version
  FROM task_projects
`;

export const listProjects = () => all<TaskProject>(`${PROJECT_SELECT} ORDER BY name, id`).map((row) => ({ ...row }));

export function getProject(id: number): TaskProject | undefined {
  const row = get<TaskProject>(`${PROJECT_SELECT} WHERE id = ?`, id);
  return row && { ...row };
}

export function listBoards(projectId?: number): TaskBoard[] {
  const base = `
    SELECT b.id, b.project_id AS projectId, p.name AS projectName, p.project_key AS projectKey, b.name, b.version
    FROM task_boards b
    JOIN task_projects p ON p.id = b.project_id
  `;
  const rows =
    projectId !== undefined
      ? all<TaskBoard>(`${base} WHERE b.project_id = ? ORDER BY b.name, b.id`, projectId)
      : all<TaskBoard>(`${base} ORDER BY p.name, b.name, b.id`);
  return rows.map((row) => ({ ...row }));
}

export function listBoardSummaries(projectId?: number): TaskBoardSummary[] {
  const where = projectId !== undefined ? "WHERE b.project_id = ?" : "";
  const sql = `
    SELECT b.id, b.project_id AS projectId, p.name AS projectName, p.project_key AS projectKey, b.name, b.version,
      COALESCE(SUM(CASE WHEN c.status = 'todo' THEN 1 ELSE 0 END), 0) AS todoCount,
      COALESCE(SUM(CASE WHEN c.status = 'doing' THEN 1 ELSE 0 END), 0) AS doingCount,
      COALESCE(SUM(CASE WHEN c.status = 'done' THEN 1 ELSE 0 END), 0) AS doneCount
    FROM task_boards b
    JOIN task_projects p ON p.id = b.project_id
    LEFT JOIN task_cards c ON c.board_id = b.id
    ${where}
    GROUP BY b.id
    ORDER BY b.name, b.id
  `;
  const rows = projectId !== undefined ? all<TaskBoardSummary>(sql, projectId) : all<TaskBoardSummary>(sql);
  return rows.map((row) => ({ ...row }));
}

export function listProjectSummaries(): TaskProjectSummary[] {
  const projects = listProjects();
  const boards = listBoardSummaries();
  const byProject = new Map<number, TaskBoardSummary[]>();
  for (const board of boards) {
    const list = byProject.get(board.projectId);
    if (list) list.push(board);
    else byProject.set(board.projectId, [board]);
  }
  return projects.map((project) => {
    const projectBoards = byProject.get(project.id) ?? [];
    let todoCount = 0;
    let doingCount = 0;
    let doneCount = 0;
    for (const board of projectBoards) {
      todoCount += board.todoCount;
      doingCount += board.doingCount;
      doneCount += board.doneCount;
    }
    return { ...project, boards: projectBoards, todoCount, doingCount, doneCount };
  });
}

export function getBoard(id: number): TaskBoard | undefined {
  const row = get<TaskBoard>(
    `SELECT b.id, b.project_id AS projectId, p.name AS projectName, p.project_key AS projectKey, b.name, b.version
     FROM task_boards b
     JOIN task_projects p ON p.id = b.project_id
     WHERE b.id = ?`,
    id,
  );
  return row && { ...row };
}

export function listCards(boardId: number): TaskCard[] {
  return all<Omit<TaskCard, "taskKey"> & { projectKey: string }>(
    `SELECT c.id, c.card_number AS cardNumber, p.project_key AS projectKey,
       c.title, c.description, c.status, c.version, c.due_date AS dueDate,
       c.assignee_id AS assigneeId,
       COALESCE(NULLIF(u.display_name, ''), substr(u.email, 1, instr(u.email, '@') - 1)) AS assigneeName,
       c.page_id AS pageId, pg.title AS pageTitle
     FROM task_cards c
     JOIN task_boards b ON b.id = c.board_id
     JOIN task_projects p ON p.id = b.project_id
     LEFT JOIN users u ON u.id = c.assignee_id
     LEFT JOIN pages pg ON pg.id = c.page_id
     WHERE c.board_id = ?
     ORDER BY c.position, c.id`,
    boardId,
  ).map(({ projectKey, ...row }) => ({
    ...row,
    taskKey: `${projectKey}-${row.cardNumber}`,
  }));
}

const id = z.number().int().positive();
const version = z.number().int().nonnegative();
const name = z.string().trim().min(1, "名前またはタイトルを入力してください。").max(160, "160文字以内で入力してください。");
const projectKey = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^[A-Z][A-Z0-9]{1,9}$/, "プロジェクトキーは英字で始まる 2〜10 文字の英数字で入力してください。"));
const projectDescription = z.string().max(1000, "説明は1000文字以内で入力してください。");
const status = z.enum(TASK_STATUSES);
const cardInput = z.object({
  title: name,
  description: z.string().max(10000, "説明は10000文字以内で入力してください。"),
  dueDate: z.iso.date("期限の日付を確認してください。").nullable(),
  assigneeId: id.nullable(),
  pageId: id.nullable(),
});
const target = { boardId: id, cardId: id, version };
const command = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("createProject"), name, projectKey, description: projectDescription }),
  z.object({ kind: z.literal("editProject"), projectId: id, version, name, projectKey, description: projectDescription }),
  z.object({ kind: z.literal("deleteProject"), projectId: id, version }),
  z.object({ kind: z.literal("createBoard"), projectId: id, name }),
  z.object({ kind: z.literal("renameBoard"), boardId: id, version, name }),
  z.object({ kind: z.literal("deleteBoard"), boardId: id, version }),
  z.object({ kind: z.literal("createCard"), boardId: id, status, card: cardInput }),
  z.object({ kind: z.literal("editCard"), ...target, card: cardInput }),
  z.object({ kind: z.literal("deleteCard"), ...target }),
  z.object({ kind: z.literal("moveCard"), ...target, status, beforeId: id.nullable() }),
]);

export type BoardCommand = z.input<typeof command>;

function checkVersion(record: { version: number } | undefined, expected: number) {
  if (!record) throw new NotFoundError();
  if (record.version !== expected) throw new StaleError();
}

const DUPLICATE_KEY_MESSAGE = "このプロジェクトキーは既に使われています。";

function withProjectKeyUnique<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    const sqlite = error as { errcode?: number; message?: string };
    if (sqlite.errcode === 2067 && sqlite.message?.includes("project_key")) {
      throw new ValidationError(DUPLICATE_KEY_MESSAGE);
    }
    throw error;
  }
}

export function updateBoard(input: BoardCommand): BoardUpdateResult {
  const parsed = command.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError([
      ...new Set(
        parsed.error.issues.map((issue) => {
          if (issue.code === "too_small" || issue.code === "too_big" || issue.code === "invalid_format") return issue.message;
          return "入力内容を確認してください。";
        }),
      ),
    ]);
  }
  const data = parsed.data;
  return withProjectKeyUnique(() =>
    transaction(() => {
      if (data.kind === "createProject") {
        if (get("SELECT 1 FROM task_projects WHERE project_key = ? LIMIT 1", data.projectKey)) {
          throw new ValidationError(DUPLICATE_KEY_MESSAGE);
        }
        const projectId = run(
          "INSERT INTO task_projects(name, project_key, description) VALUES (?, ?, ?)",
          data.name,
          data.projectKey,
          data.description,
        ).lastInsertRowid;
        return { projectId };
      }

      if (data.kind === "editProject" || data.kind === "deleteProject") {
        const project = getProject(data.projectId);
        checkVersion(project, data.version);
        if (data.kind === "editProject") {
          if (get("SELECT 1 FROM task_projects WHERE project_key = ? AND id <> ? LIMIT 1", data.projectKey, data.projectId)) {
            throw new ValidationError(DUPLICATE_KEY_MESSAGE);
          }
          run(
            "UPDATE task_projects SET name = ?, project_key = ?, description = ?, version = version + 1 WHERE id = ?",
            data.name,
            data.projectKey,
            data.description,
            data.projectId,
          );
        } else {
          if (get("SELECT 1 FROM task_boards WHERE project_id = ? LIMIT 1", data.projectId)) {
            throw new ValidationError("ボードが残っているプロジェクトは削除できません。");
          }
          run("DELETE FROM task_projects WHERE id = ?", data.projectId);
        }
        return { projectId: data.projectId };
      }

      if (data.kind === "createBoard") {
        const project = getProject(data.projectId);
        if (!project) throw new NotFoundError();
        const boardId = run("INSERT INTO task_boards(project_id, name) VALUES (?, ?)", data.projectId, data.name).lastInsertRowid;
        return { projectId: data.projectId, boardId };
      }

      const { boardId } = data;
      const board = getBoard(boardId);
      if (!board) throw new NotFoundError();
      if (data.kind === "renameBoard" || data.kind === "deleteBoard") {
        checkVersion(board, data.version);
        if (data.kind === "renameBoard") {
          run("UPDATE task_boards SET name = ?, version = version + 1 WHERE id = ?", data.name, boardId);
        } else {
          if (get("SELECT 1 FROM task_cards WHERE board_id = ? LIMIT 1", boardId)) {
            throw new ValidationError("カードが残っているボードは削除できません。");
          }
          run("DELETE FROM task_boards WHERE id = ?", boardId);
        }
        return { projectId: board.projectId, boardId };
      }

      const card =
        "cardId" in data
          ? get<{ version: number; assignee_id: number | null }>(
              "SELECT version, assignee_id FROM task_cards WHERE id = ? AND board_id = ?",
              data.cardId,
              boardId,
            )
          : undefined;
      if ("cardId" in data) checkVersion(card, data.version);

      if (data.kind === "createCard" || data.kind === "editCard") {
        const { title, description, dueDate, assigneeId, pageId } = data.card;
        if (
          assigneeId !== null &&
          assigneeId !== card?.assignee_id &&
          !get("SELECT 1 FROM users WHERE id = ? AND status = 'active'", assigneeId)
        ) {
          throw new ValidationError("有効な担当者を選択してください。");
        }
        if (pageId !== null && !get("SELECT 1 FROM pages WHERE id = ?", pageId)) {
          throw new ValidationError("関連Wikiページが見つかりません。");
        }
        if (data.kind === "createCard") {
          const project = get<{ next_card_number: number }>("SELECT next_card_number FROM task_projects WHERE id = ?", board.projectId);
          if (!project) throw new NotFoundError();
          const cardNumber = project.next_card_number;
          run("UPDATE task_projects SET next_card_number = next_card_number + 1 WHERE id = ?", board.projectId);
          run(
            `INSERT INTO task_cards(board_id, card_number, title, description, due_date, assignee_id, page_id, status, position)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM task_cards WHERE board_id = ? AND status = ?))`,
            boardId,
            cardNumber,
            title,
            description,
            dueDate,
            assigneeId,
            pageId,
            data.status,
            boardId,
            data.status,
          );
        } else {
          run(
            `UPDATE task_cards SET title = ?, description = ?, due_date = ?, assignee_id = ?, page_id = ?, version = version + 1 WHERE id = ?`,
            title,
            description,
            dueDate,
            assigneeId,
            pageId,
            data.cardId,
          );
        }
      } else if (data.kind === "deleteCard") {
        run("DELETE FROM task_cards WHERE id = ?", data.cardId);
      } else {
        const order = all<{ id: number }>(
          `SELECT id FROM task_cards WHERE board_id = ? AND status = ? AND id <> ? ORDER BY position, id`,
          boardId,
          data.status,
          data.cardId,
        ).map(({ id }) => id);
        const index = data.beforeId === null ? order.length : order.indexOf(data.beforeId);
        if (index < 0) throw new StaleError();
        order.splice(index, 0, data.cardId);
        run("UPDATE task_cards SET status = ?, version = version + 1 WHERE id = ?", data.status, data.cardId);
        order.forEach((cardId, position) => run("UPDATE task_cards SET position = ? WHERE id = ? AND position <> ?", position, cardId, position));
      }
      return { projectId: board.projectId, boardId };
    }),
  );
}

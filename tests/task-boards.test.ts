import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { run } from "@/lib/db";
import { NotFoundError, StaleError, ValidationError } from "@/lib/errors";
import { backfillTaskProjectsAndNumbers, MIGRATIONS } from "@/lib/migrations";
import { getProject, listBoardSummaries, listCards, listProjectSummaries, updateBoard } from "@/lib/task-boards";

const fields = { title: "調べる", description: "", assigneeId: null, pageId: null, dueDate: null };

it("既存ページを残したままボードを追加する", () => {
  const db = new DatabaseSync(":memory:");
  const index = MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE task_boards"));
  expect(index).toBeGreaterThanOrEqual(0);
  for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
  db.exec("INSERT INTO pages (title, title_key, created_at, updated_at) VALUES ('P', 'p', 't', 't')");
  db.exec(MIGRATIONS[index]);
  expect(db.prepare("SELECT title FROM pages").get()?.title).toBe("P");
  expect(db.prepare("SELECT COUNT(*) AS n FROM task_boards").get()?.n).toBe(0);
  db.close();
});

it("旧スキーマの既存ボードとカードを既定プロジェクトへ移行し、連番を振る", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const index = MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE task_projects"));
  expect(index).toBeGreaterThanOrEqual(0);
  for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
  const b1 = Number(db.prepare("INSERT INTO task_boards (name) VALUES ('旧ボード1')").run().lastInsertRowid);
  const b2 = Number(db.prepare("INSERT INTO task_boards (name) VALUES ('旧ボード2')").run().lastInsertRowid);
  db.prepare("INSERT INTO task_cards (board_id, title, description, status, position) VALUES (?, 'C1', '', 'todo', 0)").run(b1);
  db.prepare("INSERT INTO task_cards (board_id, title, description, status, position) VALUES (?, 'C2', '', 'doing', 0)").run(b2);
  db.prepare("INSERT INTO task_cards (board_id, title, description, status, position) VALUES (?, 'C3', '', 'done', 0)").run(b1);

  db.exec(MIGRATIONS[index]);
  backfillTaskProjectsAndNumbers(db);

  const projects = db.prepare("SELECT id, name, project_key, next_card_number FROM task_projects").all();
  expect(projects).toEqual([{ id: 1, name: "一般", project_key: "TASK", next_card_number: 4 }]);
  const boards = db.prepare("SELECT id, project_id FROM task_boards ORDER BY id").all();
  expect(boards).toEqual([
    { id: b1, project_id: 1 },
    { id: b2, project_id: 1 },
  ]);
  const cards = db.prepare("SELECT title, card_number FROM task_cards ORDER BY id").all();
  expect(cards).toEqual([
    { title: "C1", card_number: 1 },
    { title: "C2", card_number: 2 },
    { title: "C3", card_number: 3 },
  ]);
  db.close();
});

it("既存ボードが 0 件の DB では既定プロジェクトを作成しない", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const index = MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE task_projects"));
  for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
  db.exec(MIGRATIONS[index]);
  backfillTaskProjectsAndNumbers(db);
  expect(db.prepare("SELECT COUNT(*) AS n FROM task_projects").get()?.n).toBe(0);
  db.close();
});

it("列間と列内の順序を保存し、古い変更と別ボードへの移動を拒否する", () => {
  const { projectId } = updateBoard({ kind: "createProject", name: "開発", projectKey: "dev", description: "" });
  const { boardId } = updateBoard({ kind: "createBoard", projectId, name: "作業" });
  const { boardId: otherBoard } = updateBoard({ kind: "createBoard", projectId, name: "別チーム" });
  expect(boardId).toBeDefined();
  expect(otherBoard).toBeDefined();
  for (const title of ["A", "B", "C"]) updateBoard({ kind: "createCard", boardId: boardId!, status: "todo", card: { ...fields, title } });
  const [a, b, c] = listCards(boardId!);
  const move = { kind: "moveCard", boardId: boardId!, cardId: c.id, version: c.version, status: "todo", beforeId: a.id } as const;
  updateBoard(move);
  expect(listCards(boardId!).map((card) => card.title)).toEqual(["C", "A", "B"]);
  expect(() => updateBoard(move)).toThrow(StaleError);
  expect(() => updateBoard({ ...move, boardId: otherBoard! })).toThrow(NotFoundError);
  updateBoard({ ...move, cardId: b.id, version: b.version, status: "doing", beforeId: null });
  expect(listCards(boardId!).find((card) => card.id === b.id)?.status).toBe("doing");
  expect(() => updateBoard({ ...move, cardId: a.id, version: a.version, beforeId: b.id })).toThrow(StaleError);
  expect(() => updateBoard({ kind: "deleteBoard", boardId: boardId!, version: 0 })).toThrow(ValidationError);
});

it("プロジェクト単位で連番を採番し、削除後も再利用せず、キー変更に追従する", () => {
  const { projectId } = updateBoard({ kind: "createProject", name: "Wiki 開発", projectKey: "wiki", description: "本体" });
  expect(getProject(projectId)?.projectKey).toBe("WIKI");
  expect(() => updateBoard({ kind: "createProject", name: "重複", projectKey: "WiKi", description: "" })).toThrow(ValidationError);
  expect(() => updateBoard({ kind: "createProject", name: "不正", projectKey: "1ABC", description: "" })).toThrow(ValidationError);
  expect(() => updateBoard({ kind: "createProject", name: "短すぎ", projectKey: "A", description: "" })).toThrow(ValidationError);

  const { boardId: board1 } = updateBoard({ kind: "createBoard", projectId, name: "スプリント 1" });
  const { boardId: board2 } = updateBoard({ kind: "createBoard", projectId, name: "スプリント 2" });
  expect(() => updateBoard({ kind: "deleteProject", projectId, version: 0 })).toThrow(ValidationError);

  updateBoard({ kind: "createCard", boardId: board1!, status: "todo", card: { ...fields, title: "T1" } });
  updateBoard({ kind: "createCard", boardId: board2!, status: "todo", card: { ...fields, title: "T2" } });
  const [c1] = listCards(board1!);
  const [c2] = listCards(board2!);
  expect(c1.taskKey).toBe("WIKI-1");
  expect(c2.taskKey).toBe("WIKI-2");

  // カードを削除しても番号は再利用されない
  updateBoard({ kind: "deleteCard", boardId: board2!, cardId: c2.id, version: c2.version });
  updateBoard({ kind: "createCard", boardId: board1!, status: "todo", card: { ...fields, title: "T3" } });
  expect(listCards(board1!).map((card) => card.taskKey)).toEqual(["WIKI-1", "WIKI-3"]);

  // プロジェクトキー変更時に表示用の taskKey が追従する
  updateBoard({ kind: "editProject", projectId, version: 0, name: "Wiki 改", projectKey: "wk2", description: "更新" });
  expect(listCards(board1!).map((card) => card.taskKey)).toEqual(["WK2-1", "WK2-3"]);

  // ボードをすべて削除すればプロジェクトも削除できる
  const { projectId: emptyProject } = updateBoard({ kind: "createProject", name: "空プロジェクト", projectKey: "EMPTY", description: "" });
  updateBoard({ kind: "deleteProject", projectId: emptyProject, version: 0 });
  expect(getProject(emptyProject)).toBeUndefined();
});

it("ユーザーとページを削除してもカードを保持する", () => {
  const { projectId } = updateBoard({ kind: "createProject", name: "参照プロジェクト", projectKey: "REF", description: "" });
  const { boardId } = updateBoard({ kind: "createBoard", projectId, name: "参照テスト" });
  const assigneeId = run(
    "INSERT INTO users (email, email_key, password_hash, created_at, updated_at) VALUES ('task@example.com', 'task@example.com', 'x', 't', 't')",
  ).lastInsertRowid;
  const pageId = run("INSERT INTO pages (title, title_key, created_at, updated_at) VALUES ('Task page', 'task page', 't', 't')").lastInsertRowid;
  updateBoard({ kind: "createCard", boardId: boardId!, status: "todo", card: { ...fields, assigneeId, pageId } });
  run("DELETE FROM users WHERE id = ?", assigneeId);
  run("DELETE FROM pages WHERE id = ?", pageId);
  expect(listCards(boardId!)).toEqual([
    expect.objectContaining({ title: fields.title, assigneeId: null, pageId: null, cardNumber: 1, taskKey: "REF-1" }),
  ]);
});

it("プロジェクトとボード一覧のステータス別件数を集計する", () => {
  const { projectId } = updateBoard({ kind: "createProject", name: "集計プロジェクト", projectKey: "SUM", description: "" });
  const { boardId: emptyId } = updateBoard({ kind: "createBoard", projectId, name: "空のボード" });
  const { boardId: activeId } = updateBoard({ kind: "createBoard", projectId, name: "集計テスト" });
  updateBoard({ kind: "createCard", boardId: activeId!, status: "todo", card: { ...fields, title: "T1" } });
  updateBoard({ kind: "createCard", boardId: activeId!, status: "todo", card: { ...fields, title: "T2" } });
  updateBoard({ kind: "createCard", boardId: activeId!, status: "doing", card: { ...fields, title: "D1" } });
  updateBoard({ kind: "createCard", boardId: activeId!, status: "done", card: { ...fields, title: "Done1" } });
  updateBoard({ kind: "createCard", boardId: activeId!, status: "done", card: { ...fields, title: "Done2" } });
  updateBoard({ kind: "createCard", boardId: activeId!, status: "done", card: { ...fields, title: "Done3" } });

  const summaries = listBoardSummaries(projectId);
  expect(summaries.find((b) => b.id === emptyId)).toEqual({
    id: emptyId,
    projectId,
    projectName: "集計プロジェクト",
    projectKey: "SUM",
    name: "空のボード",
    version: 0,
    todoCount: 0,
    doingCount: 0,
    doneCount: 0,
  });
  expect(summaries.find((b) => b.id === activeId)).toEqual({
    id: activeId,
    projectId,
    projectName: "集計プロジェクト",
    projectKey: "SUM",
    name: "集計テスト",
    version: 0,
    todoCount: 2,
    doingCount: 1,
    doneCount: 3,
  });

  const projectSummary = listProjectSummaries().find((p) => p.id === projectId);
  expect(projectSummary).toMatchObject({
    id: projectId,
    name: "集計プロジェクト",
    projectKey: "SUM",
    todoCount: 2,
    doingCount: 1,
    doneCount: 3,
  });
  expect(projectSummary?.boards).toHaveLength(2);
});

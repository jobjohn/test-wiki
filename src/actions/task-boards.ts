"use server";

import { revalidatePath } from "next/cache";
import { guardAction } from "@/lib/access";
import { NotFoundError, StaleError, ValidationError } from "@/lib/errors";
import { updateBoard, type BoardCommand } from "@/lib/task-boards";

export async function updateBoardAction(command: BoardCommand) {
  const access = await guardAction("edit");
  if ("error" in access) return { error: access.error };
  try {
    const result = updateBoard(command);
    revalidatePath("/boards");
    revalidatePath(`/boards/projects/${result.projectId}`);
    if (result.boardId) revalidatePath(`/boards/${result.boardId}`);
    if (command.kind === "editProject") revalidatePath("/boards", "layout");
    return result;
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.messages.join(" ") };
    if (error instanceof NotFoundError) return { error: "プロジェクト・ボードまたはカードが見つかりません。", refresh: true };
    if (error instanceof StaleError) return { error: "他のユーザーが先に更新しました。最新の状態を確認してから、もう一度操作してください。", refresh: true };
    throw error;
  }
}

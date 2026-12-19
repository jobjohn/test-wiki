import { Kanban, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SimpleBreadcrumb } from "@/components/Breadcrumbs";
import { PageTitle } from "@/components/PageTitle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { canViewPrivateContent, requireUser } from "@/lib/access";
import { todayIsoDate } from "@/lib/format";
import { listPageOutlines } from "@/lib/pages";
import { parseId } from "@/lib/params";
import { getBoard, listCards } from "@/lib/task-boards";
import { canEdit, listUsers } from "@/lib/users";
import { BoardNameDialog, DeleteDialog, TaskColumns } from "../board-controls";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const board = /^\d+$/.test(id) && (await canViewPrivateContent()) ? getBoard(Number(id)) : undefined;
  return { title: board ? `${board.name} | ${board.projectName}` : "タスクボード" };
}

export default async function BoardPage({ params }: Props) {
  const { user } = await requireUser();
  const board = getBoard(parseId((await params).id));
  if (!board) notFound();
  const cards = listCards(board.id);
  const editable = canEdit(user);
  const people = editable ? listUsers().filter(canEdit).map(({ id, name }) => ({ id, label: name })) : [];
  const pages = editable ? listPageOutlines().map(({ id, title }) => ({ id, label: title })) : [];

  const total = cards.length;
  const todoCount = cards.filter((c) => c.status === "todo").length;
  const doingCount = cards.filter((c) => c.status === "doing").length;
  const doneCount = cards.filter((c) => c.status === "done").length;
  const donePct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
  const doingPct = total > 0 ? Math.round((doingCount / total) * 100) : 0;

  return (
    <div className="grid gap-5">
      <header className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <SimpleBreadcrumb
            items={[
              { href: "/boards", label: "タスクボード" },
              { href: `/boards/projects/${board.projectId}`, label: board.projectName },
            ]}
            className="mb-0"
          />
          {total > 0 && (
            <p className="ml-auto tabular-nums">
              全 {total} 件・完了 {doneCount} 件（{donePct}%）
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <Badge variant="highlight" className="font-mono">
              {board.projectKey}
            </Badge>
            <PageTitle icon={Kanban} className="min-w-0 break-words">
              {board.name}
            </PageTitle>
          </div>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <BoardNameDialog board={board} />
              {cards.length === 0 && (
                <DeleteDialog
                  label="ボードを削除"
                  name={board.name}
                  command={{ kind: "deleteBoard", boardId: board.id, version: board.version }}
                  trigger={
                    <Button variant="destructive">
                      <Trash2 aria-hidden />
                      ボードを削除
                    </Button>
                  }
                />
              )}
            </div>
          )}
        </div>

        {total > 0 && (
          <div className="grid gap-1.5 rounded-xl border border-border/70 bg-muted/35 px-3.5 py-2.5">
            <div
              className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="ボード全体の進捗"
              aria-valuenow={donePct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              {doneCount > 0 && <div className="h-full bg-success transition-all" style={{ width: `${donePct}%` }} />}
              {doingCount > 0 && <div className="h-full bg-status-doing transition-all" style={{ width: `${doingPct}%` }} />}
            </div>
            <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-muted-foreground/45" aria-hidden />
                <dt>未着手</dt>
                <dd className="font-medium text-foreground">{todoCount}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-status-doing" aria-hidden />
                <dt>進行中</dt>
                <dd className="font-medium text-foreground">{doingCount}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-success" aria-hidden />
                <dt>完了</dt>
                <dd className="font-medium text-foreground">{doneCount}</dd>
              </div>
            </dl>
          </div>
        )}
      </header>

      <TaskColumns boardId={board.id} cards={cards} editable={editable} people={people} pages={pages} today={todayIsoDate()} />
    </div>
  );
}

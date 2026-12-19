import { FolderKanban, Kanban, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SimpleBreadcrumb } from "@/components/Breadcrumbs";
import { PageTitle } from "@/components/PageTitle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { canViewPrivateContent, requireUser } from "@/lib/access";
import { parseId } from "@/lib/params";
import { getProject, listBoardSummaries } from "@/lib/task-boards";
import { canEdit } from "@/lib/users";
import { BoardCardGrid } from "../../board-card-grid";
import { BoardNameDialog, DeleteDialog, ProjectDialog } from "../../board-controls";

type Props = { params: Promise<{ projectId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { projectId } = await params;
  const project = /^\d+$/.test(projectId) && (await canViewPrivateContent()) ? getProject(Number(projectId)) : undefined;
  return { title: project ? `[${project.projectKey}] ${project.name}` : "タスクボード" };
}

export default async function ProjectPage({ params }: Props) {
  const { user } = await requireUser();
  const project = getProject(parseId((await params).projectId));
  if (!project) notFound();
  const boards = listBoardSummaries(project.id);
  const editable = canEdit(user);

  let todoCount = 0;
  let doingCount = 0;
  let doneCount = 0;
  for (const board of boards) {
    todoCount += board.todoCount;
    doingCount += board.doingCount;
    doneCount += board.doneCount;
  }
  const total = todoCount + doingCount + doneCount;
  const donePct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
  const doingPct = total > 0 ? Math.round((doingCount / total) * 100) : 0;

  return (
    <div className="grid gap-6">
      <header className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <SimpleBreadcrumb items={[{ href: "/boards", label: "タスクボード" }]} className="mb-0" />
          <p className="ml-auto tabular-nums">
            {boards.length} ボード
            {total > 0 && `・完了 ${doneCount} / ${total} 件（${donePct}%）`}
          </p>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant="highlight" className="font-mono">
                {project.projectKey}
              </Badge>
              <PageTitle icon={FolderKanban} className="min-w-0 break-words">
                {project.name}
              </PageTitle>
            </div>
            {project.description && <p className="text-sm text-muted-foreground break-words">{project.description}</p>}
          </div>

          {editable && (
            <div className="flex flex-wrap gap-2">
              {boards.length > 0 && <BoardNameDialog projectId={project.id} />}
              <ProjectDialog project={project} />
              {boards.length === 0 && (
                <DeleteDialog
                  label="プロジェクトを削除"
                  name={project.name}
                  command={{ kind: "deleteProject", projectId: project.id, version: project.version }}
                  trigger={
                    <Button variant="destructive">
                      <Trash2 aria-hidden />
                      プロジェクトを削除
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
              aria-label="プロジェクト全体の進捗"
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

      {boards.length ? (
        <BoardCardGrid boards={boards} headingLevel="h2" />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Kanban aria-hidden />
            </EmptyMedia>
            <EmptyTitle>ボードがありません</EmptyTitle>
            <EmptyDescription>
              新しいタスクボードを作成して、作業カードを「未着手」「進行中」「完了」で管理しましょう。
            </EmptyDescription>
          </EmptyHeader>
          {editable && (
            <EmptyContent>
              <BoardNameDialog projectId={project.id} />
            </EmptyContent>
          )}
        </Empty>
      )}
    </div>
  );
}

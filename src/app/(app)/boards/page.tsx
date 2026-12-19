import { ArrowRight, FolderKanban, Kanban, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageTitle } from "@/components/PageTitle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { requireUser } from "@/lib/access";
import { listProjectSummaries } from "@/lib/task-boards";
import { canEdit } from "@/lib/users";
import { BoardCardGrid } from "./board-card-grid";
import { BoardNameDialog, ProjectDialog } from "./board-controls";

export const metadata: Metadata = { title: "タスクボード" };

export default async function BoardsPage() {
  const { user } = await requireUser();
  const projects = listProjectSummaries();
  const editable = canEdit(user);

  return (
    <div className="grid gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-1">
          <PageTitle icon={Kanban}>タスクボード</PageTitle>
          <p className="text-sm text-muted-foreground">プロジェクトごとにタスクボードと作業番号（例: WIKI-1）を整理・追跡できます</p>
        </div>
        {editable && projects.length > 0 && <ProjectDialog />}
      </header>

      {projects.length ? (
        <div className="grid gap-6">
          {projects.map((project) => {
            const totalTasks = project.todoCount + project.doingCount + project.doneCount;
            return (
              <section
                key={project.id}
                aria-labelledby={`project-${project.id}`}
                className="overflow-hidden rounded-xl border border-border/80 bg-muted/25"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 bg-background/70 px-4 py-3.5 dark:bg-card/40">
                  <div className="grid min-w-0 flex-1 gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <FolderKanban className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <Badge variant="highlight" className="font-mono">
                        {project.projectKey}
                      </Badge>
                      <h2 id={`project-${project.id}`} className="min-w-0 text-base leading-snug font-semibold break-words">
                        <Link
                          href={`/boards/projects/${project.id}`}
                          className="inline-flex items-center gap-1 transition-colors hover:text-link hover:underline"
                        >
                          {project.name}
                          <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        </Link>
                      </h2>
                    </div>
                    {project.description && <p className="text-sm text-muted-foreground break-words">{project.description}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {project.boards.length} ボード
                      {totalTasks > 0 && `・完了 ${project.doneCount} / ${totalTasks} 件`}
                    </span>
                    {editable && (
                      <BoardNameDialog
                        projectId={project.id}
                        trigger={
                          <Button variant="outline" size="sm">
                            <Plus aria-hidden />
                            ボードを作成
                          </Button>
                        }
                      />
                    )}
                  </div>
                </div>

                <div className="p-4">
                  {project.boards.length ? (
                    <BoardCardGrid boards={project.boards} headingLevel="h3" />
                  ) : (
                    <p className="text-sm text-muted-foreground">このプロジェクトにはまだボードがありません。</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FolderKanban aria-hidden />
            </EmptyMedia>
            <EmptyTitle>プロジェクトがありません</EmptyTitle>
            <EmptyDescription>まずプロジェクトを作成し、その配下にタスクボードを追加しましょう。</EmptyDescription>
          </EmptyHeader>
          {editable && (
            <EmptyContent>
              <ProjectDialog />
            </EmptyContent>
          )}
        </Empty>
      )}
    </div>
  );
}

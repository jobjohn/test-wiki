import { ArrowRight, Kanban } from "lucide-react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import type { TaskBoardSummary } from "@/lib/task-boards";

export function BoardCardGrid({ boards, headingLevel = "h2" }: { boards: TaskBoardSummary[]; headingLevel?: "h2" | "h3" }) {
  const Heading = headingLevel;
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {boards.map((board) => {
        const total = board.todoCount + board.doingCount + board.doneCount;
        const donePct = total > 0 ? Math.round((board.doneCount / total) * 100) : 0;
        const doingPct = total > 0 ? Math.round((board.doingCount / total) * 100) : 0;
        return (
          <li key={board.id} className="min-w-0">
            <Link
              href={`/boards/${board.id}`}
              className="group block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card size="sm" className="h-full transition-shadow group-hover:shadow-sm group-hover:ring-foreground/20">
                <CardContent className="flex h-full flex-col gap-4">
                  <div className="flex items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-highlight/15 text-highlight-text">
                      <Kanban className="size-4" aria-hidden />
                    </span>
                    <Heading className="min-w-0 flex-1 pt-1 text-base leading-snug font-semibold break-words transition-colors group-hover:text-link">
                      {board.name}
                    </Heading>
                    <ArrowRight
                      className="mt-1.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      aria-hidden
                    />
                  </div>

                  <div className="mt-auto grid gap-2.5">
                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>{total > 0 ? `完了 ${board.doneCount} / ${total} 件` : "カードなし"}</span>
                        {total > 0 && <span className="font-medium tabular-nums text-foreground">{donePct}%</span>}
                      </div>
                      <div
                        className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
                        role="progressbar"
                        aria-label={`${board.name}の進捗`}
                        aria-valuenow={donePct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        {board.doneCount > 0 && <div className="h-full bg-success" style={{ width: `${donePct}%` }} />}
                        {board.doingCount > 0 && <div className="h-full bg-status-doing" style={{ width: `${doingPct}%` }} />}
                      </div>
                    </div>

                    <dl className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                      <div className="flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-muted-foreground/45" aria-hidden />
                        <dt>未着手</dt>
                        <dd className="font-medium text-foreground">{board.todoCount}</dd>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-status-doing" aria-hidden />
                        <dt>進行中</dt>
                        <dd className="font-medium text-foreground">{board.doingCount}</dd>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-success" aria-hidden />
                        <dt>完了</dt>
                        <dd className="font-medium text-foreground">{board.doneCount}</dd>
                      </div>
                    </dl>
                  </div>
                </CardContent>
              </Card>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

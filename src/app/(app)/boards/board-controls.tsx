"use client";

import {
  ArrowRightLeft,
  Calendar,
  CalendarClock,
  CircleCheck,
  CircleDashed,
  CircleDot,
  FileText,
  GripVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { updateBoardAction } from "@/actions/task-boards";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { BoardCommand, TaskBoard, TaskCard, TaskProject } from "@/lib/task-boards";
import { TASK_COLUMNS, TASK_STATUSES, type TaskStatus } from "@/lib/task-status";
import { cn } from "@/lib/utils";

type Choice = { id: number; label: string };

const STATUS_STYLE: Record<
  TaskStatus,
  {
    icon: typeof CircleDashed;
    topBar: string;
    iconText: string;
    countBadge: string;
    cardStripe: string;
  }
> = {
  todo: {
    icon: CircleDashed,
    topBar: "bg-muted-foreground/35",
    iconText: "text-muted-foreground",
    countBadge: "bg-muted text-muted-foreground",
    cardStripe: "bg-muted-foreground/45",
  },
  doing: {
    icon: CircleDot,
    topBar: "bg-status-doing",
    iconText: "text-status-doing",
    countBadge: "bg-status-doing/15 text-status-doing",
    cardStripe: "bg-status-doing",
  },
  done: {
    icon: CircleCheck,
    topBar: "bg-success",
    iconText: "text-success",
    countBadge: "bg-success/15 text-success",
    cardStripe: "bg-success",
  },
};

function initialOf(name: string): string {
  const trimmed = name.trim();
  return trimmed ? Array.from(trimmed)[0].toUpperCase() : "?";
}

function useBoardAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const busy = useRef(false);

  function execute(command: BoardCommand, onSuccess?: () => void, notify = false) {
    if (busy.current) return;
    busy.current = true;
    setError("");
    startTransition(async () => {
      try {
        const result = await updateBoardAction(command);
        if ("error" in result && result.error) {
          if (notify) toast.error(result.error);
          else setError(result.error);
          if (result.refresh) router.refresh();
          return;
        }
        if ("projectId" in result) {
          if (command.kind === "createProject") router.push(`/boards/projects/${result.projectId}`);
          if (command.kind === "deleteProject") router.push("/boards");
          if (command.kind === "createBoard" && result.boardId) router.push(`/boards/${result.boardId}`);
          if (command.kind === "deleteBoard") router.push(`/boards/projects/${result.projectId}`);
        }
        onSuccess?.();
        if (notify) toast.success("カードを移動しました。");
      } catch {
        const message = "操作を確認できませんでした。最新の状態を確認してください。";
        if (notify) toast.error(message);
        else setError(message);
        router.refresh();
      } finally {
        busy.current = false;
      }
    });
  }

  return { pending, error, execute, setError };
}

export function ProjectDialog({ project, trigger }: { project?: TaskProject; trigger?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { pending, error, execute, setError } = useBoardAction();
  const label = project ? "プロジェクトを編集" : "プロジェクトを作成";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = {
      name: String(data.get("name") ?? ""),
      projectKey: String(data.get("projectKey") ?? ""),
      description: String(data.get("description") ?? ""),
    };
    execute(
      project
        ? { kind: "editProject", projectId: project.id, version: project.version, ...fields }
        : { kind: "createProject", ...fields },
      () => setOpen(false),
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setError("");
          setOpen(next);
        }
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant={project ? "outline" : "default"}>
            {project ? <Pencil aria-hidden /> : <Plus aria-hidden />}
            {label}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>タスクボードをまとめるプロジェクトと、タスク No に使うキーを設定します。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <Label className="grid gap-2">
            プロジェクト名
            <Input name="name" required maxLength={160} defaultValue={project?.name} placeholder="例: 社内 Wiki 開発" />
          </Label>
          <div className="grid gap-2">
            <Label className="grid gap-2">
              プロジェクトキー
              <Input
                name="projectKey"
                required
                minLength={2}
                maxLength={10}
                pattern="[A-Za-z][A-Za-z0-9]{1,9}"
                defaultValue={project?.projectKey}
                placeholder="例: WIKI"
                className="font-mono uppercase"
              />
            </Label>
            <p className="text-xs text-muted-foreground">英字で始まる 2〜10 文字の英数字。タスク No は「WIKI-1」のように採番されます。</p>
          </div>
          <Label className="grid gap-2">
            説明
            <Textarea name="description" maxLength={1000} rows={3} defaultValue={project?.description} placeholder="任意" />
          </Label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button disabled={pending}>保存</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BoardNameDialog({
  projectId,
  board,
  trigger,
}: {
  projectId?: number;
  board?: TaskBoard;
  trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { pending, error, execute, setError } = useBoardAction();
  const label = board ? "ボード名を変更" : "ボードを作成";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "");
    if (board) {
      execute({ kind: "renameBoard", boardId: board.id, version: board.version, name }, () => setOpen(false));
    } else if (projectId !== undefined) {
      execute({ kind: "createBoard", projectId, name }, () => setOpen(false));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setError("");
          setOpen(next);
        }
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant={board ? "outline" : "default"}>
            {board ? <Pencil aria-hidden /> : <Plus aria-hidden />}
            {label}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>ボードの名前を入力してください。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <Label className="grid gap-2">
            ボード名
            <Input name="name" required maxLength={160} defaultValue={board?.name} />
          </Label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button disabled={pending}>保存</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteDialog({
  label,
  name,
  command,
  trigger,
}: {
  label: string;
  name: string;
  command: Extract<BoardCommand, { kind: "deleteProject" | "deleteBoard" | "deleteCard" }>;
  trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { pending, error, execute, setError } = useBoardAction();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setError("");
          setOpen(next);
        }
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm">
            {label}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>「{name}」を削除します。削除後は復元できません。</DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>
            キャンセル
          </Button>
          <Button variant="destructive" disabled={pending} onClick={() => execute(command, () => setOpen(false))}>
            削除する
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CardDialog({
  boardId,
  status,
  card,
  people,
  pages,
  trigger,
}: {
  boardId: number;
  status: TaskStatus;
  card?: TaskCard;
  people: Choice[];
  pages: Choice[];
  trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { pending, error, execute, setError } = useBoardAction();
  const label = card ? "カードを編集" : "カードを追加";
  const retainedAssignee = card?.assigneeId && !people.some(({ id }) => id === card.assigneeId);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = {
      title: String(data.get("title")),
      description: String(data.get("description")),
      assigneeId: Number(data.get("assigneeId")) || null,
      pageId: Number(data.get("pageId")) || null,
      dueDate: String(data.get("dueDate")) || null,
    };
    execute(
      card
        ? { kind: "editCard", boardId, cardId: card.id, version: card.version, card: fields }
        : { kind: "createCard", boardId, status, card: fields },
      () => setOpen(false),
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setError("");
          setOpen(next);
        }
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm">
            {label}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>{card ? `${card.taskKey}・${TASK_COLUMNS[status]}のカード` : `${TASK_COLUMNS[status]}のカード`}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          <Label className="grid gap-2">
            タイトル
            <Input name="title" required maxLength={160} defaultValue={card?.title} />
          </Label>
          <Label className="grid gap-2">
            説明
            <Textarea name="description" maxLength={10000} rows={4} defaultValue={card?.description} />
          </Label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Label className="grid gap-2">
              担当者
              <NativeSelect name="assigneeId" defaultValue={card?.assigneeId ?? ""} className="w-full">
                <NativeSelectOption value="">未割り当て</NativeSelectOption>
                {retainedAssignee && <NativeSelectOption value={card.assigneeId!}>{card.assigneeName}（無効）</NativeSelectOption>}
                {people.map(({ id, label }) => (
                  <NativeSelectOption key={id} value={id}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Label>
            <Label className="grid gap-2">
              期限
              <Input name="dueDate" type="date" defaultValue={card?.dueDate ?? ""} />
            </Label>
          </div>
          <Label className="grid gap-2">
            関連Wikiページ
            <NativeSelect name="pageId" defaultValue={card?.pageId ?? ""} className="w-full">
              <NativeSelectOption value="">指定なし</NativeSelectOption>
              {pages.map(({ id, label }) => (
                <NativeSelectOption key={id} value={id}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button disabled={pending}>保存</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DueDateBadge({ dueDate, status, today }: { dueDate: string; status: TaskStatus; today: string }) {
  if (status !== "done" && dueDate < today) {
    return (
      <Badge variant="destructive" title="期限切れ" className="dark:bg-destructive/15">
        <CalendarClock aria-hidden />
        <time dateTime={dueDate}>{dueDate}</time>
      </Badge>
    );
  }
  if (status !== "done" && dueDate === today) {
    return (
      <Badge variant="outline" className="border-transparent bg-warning/15 text-warning" title="本日期限">
        <CalendarClock aria-hidden />
        <time dateTime={dueDate}>{dueDate}</time>
      </Badge>
    );
  }
  return (
    <Badge variant="secondary">
      <Calendar aria-hidden />
      <time dateTime={dueDate}>{dueDate}</time>
    </Badge>
  );
}

export function TaskColumns({
  boardId,
  cards,
  editable,
  people,
  pages,
  today,
}: {
  boardId: number;
  cards: TaskCard[];
  editable: boolean;
  people: Choice[];
  pages: Choice[];
  today: string;
}) {
  const [dragging, setDragging] = useState<TaskCard | null>(null);
  const [dropZone, setDropZone] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const { pending, execute } = useBoardAction();

  const assigneeOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of people) map.set(p.id, p.label);
    for (const c of cards) {
      if (c.assigneeId !== null && c.assigneeName && !map.has(c.assigneeId)) map.set(c.assigneeId, c.assigneeName);
    }
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [people, cards]);

  const normalizedQuery = query.trim().toLowerCase();
  const isFiltering = normalizedQuery !== "" || assigneeFilter !== "";

  const filteredCards = useMemo(() => {
    if (!isFiltering) return cards;
    return cards.filter((card) => {
      if (assigneeFilter === "unassigned" && card.assigneeId !== null) return false;
      if (assigneeFilter && assigneeFilter !== "unassigned" && String(card.assigneeId ?? "") !== assigneeFilter) return false;
      if (normalizedQuery) {
        const haystack = [
          card.taskKey,
          String(card.cardNumber),
          card.title,
          card.description,
          card.assigneeName ?? "",
          card.pageTitle ?? "",
        ]
          .join("\n")
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [cards, isFiltering, assigneeFilter, normalizedQuery]);

  function move(card: TaskCard, status: TaskStatus, beforeId: number | null) {
    execute({ kind: "moveCard", boardId, cardId: card.id, version: card.version, status, beforeId }, undefined, true);
  }

  function dropProps(status: TaskStatus, beforeId: number | null) {
    const zone = `${status}:${beforeId ?? "end"}`;
    return {
      onDragOver(event: React.DragEvent) {
        if (!dragging || pending) return;
        event.stopPropagation();
        if (dragging.id === beforeId) {
          setDropZone(null);
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropZone(zone);
      },
      onDragLeave(event: React.DragEvent) {
        event.stopPropagation();
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropZone(null);
      },
      onDrop(event: React.DragEvent) {
        if (!dragging || pending) return;
        event.stopPropagation();
        event.preventDefault();
        if (dragging.id === beforeId) return;
        move(dragging, status, beforeId);
        setDragging(null);
        setDropZone(null);
      },
      "data-drop-active": dropZone === zone || undefined,
    };
  }

  return (
    <div className="grid gap-4">
      {cards.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="No やタイトルで検索…"
              aria-label="カードを検索"
              className="pl-8"
            />
          </div>
          <NativeSelect
            aria-label="担当者で絞り込み"
            value={assigneeFilter}
            onChange={(event) => setAssigneeFilter(event.target.value)}
            className="w-full sm:w-44"
          >
            <NativeSelectOption value="">すべての担当者</NativeSelectOption>
            <NativeSelectOption value="unassigned">未割り当て</NativeSelectOption>
            {assigneeOptions.map(({ id, label }) => (
              <NativeSelectOption key={id} value={String(id)}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {isFiltering && (
            <>
              <span className="text-xs text-muted-foreground tabular-nums">
                {filteredCards.length} / {cards.length} 件表示
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setAssigneeFilter("");
                }}
              >
                <X aria-hidden />
                クリア
              </Button>
            </>
          )}
        </div>
      )}

      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        {TASK_STATUSES.map((status) => {
          const style = STATUS_STYLE[status];
          const StatusIcon = style.icon;
          const allColumn = cards.filter((card) => card.status === status);
          const column = filteredCards.filter((card) => card.status === status);
          return (
            <section
              key={status}
              aria-labelledby={`task-${status}`}
              {...dropProps(status, null)}
              className="flex min-h-[24rem] min-w-0 flex-col overflow-hidden rounded-xl border border-border/80 bg-muted/50 transition-colors data-[drop-active=true]:border-primary data-[drop-active=true]:bg-primary/5 data-[drop-active=true]:ring-2 data-[drop-active=true]:ring-primary/30 dark:bg-muted/30"
            >
              <div className={cn("h-1 w-full shrink-0", style.topBar)} aria-hidden />
              <header className="flex items-center justify-between gap-2 border-b border-border/60 bg-background/60 px-3.5 py-2.5 dark:bg-card/40">
                <h2 id={`task-${status}`} className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                  <StatusIcon className={cn("size-4 shrink-0", style.iconText)} aria-hidden />
                  <span className="truncate">{TASK_COLUMNS[status]}</span>
                  <span
                    className={cn(
                      "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-medium tabular-nums",
                      style.countBadge,
                    )}
                  >
                    {column.length}
                  </span>
                </h2>
              </header>

              <div className="flex flex-1 flex-col p-2.5">
                {column.length > 0 ? (
                  <ul className="flex flex-col gap-2.5">
                    {column.map((card) => {
                      const fullIndex = allColumn.findIndex((item) => item.id === card.id);
                      const isDragging = dragging?.id === card.id;
                      const hasChips = Boolean(card.dueDate || card.pageTitle);
                      const showFooter = Boolean(card.assigneeName || editable);
                      return (
                        <li
                          key={card.id}
                          {...dropProps(status, card.id)}
                          className={cn(
                            "relative list-none rounded-xl transition-opacity before:pointer-events-none data-[drop-active=true]:ring-2 data-[drop-active=true]:ring-primary/30 data-[drop-active=true]:before:absolute data-[drop-active=true]:before:inset-x-1 data-[drop-active=true]:before:-top-1.5 data-[drop-active=true]:before:h-1 data-[drop-active=true]:before:rounded-full data-[drop-active=true]:before:bg-primary",
                            isDragging && "opacity-40",
                          )}
                          draggable={editable && !pending}
                          onDragStart={(event) => {
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", String(card.id));
                            setDragging(card);
                          }}
                          onDragEnd={() => {
                            setDragging(null);
                            setDropZone(null);
                          }}
                        >
                          <Card
                            size="sm"
                            className={cn(
                              "relative gap-0 overflow-hidden rounded-xl bg-card py-0 shadow-xs ring-1 ring-border/90 transition-shadow hover:shadow-sm hover:ring-foreground/20",
                              editable && !pending && "cursor-grab active:cursor-grabbing",
                            )}
                          >
                            <span className={cn("pointer-events-none absolute inset-y-0 left-0 w-1", style.cardStripe)} aria-hidden />
                            <CardContent className="grid gap-1.5 py-2.5 pr-3 pl-3.5">
                              <div className="flex items-center gap-1.5">
                                {editable && (
                                  <GripVertical className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />
                                )}
                                <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] leading-none font-medium tracking-wide text-muted-foreground tabular-nums">
                                  {card.taskKey}
                                </span>
                              </div>

                              <h3
                                className={cn(
                                  "min-w-0 text-sm leading-snug font-medium break-words",
                                  status === "done" && "text-muted-foreground line-through",
                                )}
                              >
                                {card.title}
                              </h3>

                              {card.description && (
                                <p className="line-clamp-3 text-xs leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
                                  {card.description}
                                </p>
                              )}

                              {hasChips && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  {card.dueDate && <DueDateBadge dueDate={card.dueDate} status={status} today={today} />}
                                  {card.pageTitle && (
                                    <Link
                                      href={`/pages/${card.pageId}`}
                                      className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/70 bg-muted/50 px-1.5 py-0.5 text-xs text-link transition-colors hover:bg-accent"
                                    >
                                      <FileText className="size-3 shrink-0" aria-hidden />
                                      <span className="truncate">{card.pageTitle}</span>
                                    </Link>
                                  )}
                                </div>
                              )}
                            </CardContent>

                            {showFooter && (
                              <div className="flex items-center justify-between gap-2 border-t border-border/50 py-1.5 pr-2 pl-3.5">
                                {card.assigneeName ? (
                                  <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                                    <Avatar size="sm" className="size-5">
                                      <AvatarFallback className="bg-highlight/15 text-[10px] font-semibold text-highlight-text">
                                        {initialOf(card.assigneeName)}
                                      </AvatarFallback>
                                    </Avatar>
                                    <span className="truncate">{card.assigneeName}</span>
                                  </span>
                                ) : (
                                  <span aria-hidden />
                                )}
                                {editable && (
                                  <div className="flex shrink-0 items-center gap-0.5">
                                    <CardDialog
                                      boardId={boardId}
                                      status={status}
                                      card={card}
                                      people={people}
                                      pages={pages}
                                      trigger={
                                        <Button
                                          variant="ghost"
                                          size="icon-xs"
                                          aria-label="カードを編集"
                                          title="カードを編集"
                                          className="text-muted-foreground hover:text-foreground"
                                        >
                                          <Pencil aria-hidden />
                                        </Button>
                                      }
                                    />
                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          size="icon-xs"
                                          disabled={pending}
                                          aria-label="移動"
                                          title="移動"
                                          className="text-muted-foreground hover:text-foreground"
                                        >
                                          <ArrowRightLeft aria-hidden />
                                        </Button>
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent align="end">
                                        {TASK_STATUSES.filter((destination) => destination !== status).map((destination) => (
                                          <DropdownMenuItem key={destination} onSelect={() => move(card, destination, null)}>
                                            {TASK_COLUMNS[destination]}へ移動
                                          </DropdownMenuItem>
                                        ))}
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                          disabled={fullIndex <= 0}
                                          onSelect={() => move(card, status, allColumn[fullIndex - 1].id)}
                                        >
                                          上に移動
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          disabled={fullIndex < 0 || fullIndex >= allColumn.length - 1}
                                          onSelect={() => move(card, status, allColumn[fullIndex + 2]?.id ?? null)}
                                        >
                                          下に移動
                                        </DropdownMenuItem>
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                    <DeleteDialog
                                      label="カードを削除"
                                      name={`${card.taskKey} ${card.title}`}
                                      command={{ kind: "deleteCard", boardId, cardId: card.id, version: card.version }}
                                      trigger={
                                        <Button
                                          variant="ghost"
                                          size="icon-xs"
                                          aria-label="カードを削除"
                                          title="カードを削除"
                                          className="text-muted-foreground hover:text-destructive"
                                        >
                                          <Trash2 aria-hidden />
                                        </Button>
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                          </Card>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border/70 px-4 py-8 text-center">
                    <p className="text-xs text-muted-foreground">
                      {isFiltering ? "一致するカードがありません" : editable ? "カードをドラッグするか、下から追加できます" : "カードがありません。"}
                    </p>
                  </div>
                )}
              </div>

              {editable && (
                <div className="border-t border-border/50 p-2">
                  <CardDialog
                    boardId={boardId}
                    status={status}
                    people={people}
                    pages={pages}
                    trigger={
                      <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground hover:text-foreground">
                        <Plus aria-hidden />
                        カードを追加
                      </Button>
                    }
                  />
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

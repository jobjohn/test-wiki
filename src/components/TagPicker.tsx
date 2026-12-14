"use client";

import { Check, Plus, Search, Tag as TagIcon, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { normalizeTags } from "@/lib/front-matter";
import { cn } from "@/lib/utils";

const keyOf = (value: string) => value.trim().normalize("NFKC").toLowerCase();

/**
 * タグの複数選択。枠のない入力欄にフォーカスすると既存のタグ候補と検索窓が自動で開き、
 * 候補から選ぶか、名前を入力して Enter で追加する。
 * 選んだタグは name の hidden 入力に、カンマ区切りで入る（Wiki ページのタグ入力と同じ形式）。
 */
export function TagPicker({
  name,
  value,
  onChange,
  suggestions,
  id,
  compact = false,
}: {
  name: string;
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions: string[];
  id?: string;
  compact?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pointerDownInsideRef = useRef(false);

  const selected = new Set(value.map(keyOf));
  const allOptions = [...suggestions, ...value.filter((v) => !suggestions.some((s) => keyOf(s) === keyOf(v)))];
  const query = search.trim() || draft.trim();
  const queryKey = keyOf(query);
  const filteredOptions = queryKey ? allOptions.filter((s) => keyOf(s).includes(queryKey)) : allOptions;
  const creatable = query ? normalizeTags([query]).filter((n) => !allOptions.some((s) => keyOf(s) === keyOf(n))) : [];
  const showPopover = open && (allOptions.length > 0 || creatable.length > 0);

  const add = (raw: string) => {
    const names = normalizeTags([raw]);
    if (!names.length) return;
    const next = [...value];
    for (const n of names) {
      const known = allOptions.find((s) => keyOf(s) === keyOf(n)) ?? n;
      if (!next.some((t) => keyOf(t) === keyOf(known))) next.push(known);
    }
    onChange(next);
    setDraft("");
  };

  const remove = (tag: string) => onChange(value.filter((t) => keyOf(t) !== keyOf(tag)));
  const toggle = (tag: string, on: boolean) => (on ? add(tag) : remove(tag));

  const latestDraftRef = useRef(draft);
  const latestAddRef = useRef(add);
  useEffect(() => {
    latestDraftRef.current = draft;
    latestAddRef.current = add;
  });

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current?.contains(event.target as Node)) return;
      if (latestDraftRef.current.trim()) latestAddRef.current(latestDraftRef.current);
      setOpen(false);
      setSearch("");
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const closePopover = () => {
    setOpen(false);
    setSearch("");
  };

  const tagChips = value.length > 0 && (
    <ul className="flex flex-wrap items-center gap-1.5" aria-label="選択中のタグ">
      {value.map((tag) => (
        <li key={tag}>
          <Badge variant="highlight" asChild>
            <button type="button" onClick={() => remove(tag)} aria-label={`タグ「${tag}」を外す`}>
              <TagIcon aria-hidden />
              {tag}
              <X aria-hidden />
            </button>
          </Badge>
        </li>
      ))}
    </ul>
  );

  return (
    <div
      ref={containerRef}
      className="flex flex-wrap items-center gap-1.5"
      onPointerDown={() => {
        pointerDownInsideRef.current = true;
        const controller = new AbortController();
        const reset = () => {
          pointerDownInsideRef.current = false;
          controller.abort();
        };
        window.addEventListener("pointerup", reset, { signal: controller.signal });
        window.addEventListener("pointercancel", reset, { signal: controller.signal });
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          closePopover();
          inputRef.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (pointerDownInsideRef.current) return;
        if (containerRef.current?.contains(e.relatedTarget as Node | null)) return;
        if (draft.trim()) add(draft);
        closePopover();
      }}
    >
      <input type="hidden" name={name} value={value.join(", ")} />
      {tagChips}
      <div className="relative min-w-32 flex-1">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={showPopover}
          aria-controls={showPopover ? listboxId : undefined}
          aria-autocomplete="list"
          value={draft}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setDraft(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === ",") && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (draft.trim()) add(draft);
            } else if (e.key === "Backspace" && !draft && value.length) {
              remove(value[value.length - 1]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              closePopover();
            } else if (e.key === "ArrowDown" && allOptions.length > 0) {
              e.preventDefault();
              setOpen(true);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }
          }}
          placeholder="タグを追加..."
          autoComplete="off"
          className={cn(
            "w-full border-0 bg-transparent px-1 text-foreground shadow-none outline-none placeholder:text-muted-foreground/70 focus:ring-0 focus:outline-none",
            compact ? "h-7 text-xs" : "h-8 text-sm",
          )}
        />

        {showPopover && (
          <div className="absolute top-full left-0 z-50 mt-1.5 w-64 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-md">
            <div className="flex items-center gap-2 border-b px-2.5 py-2">
              <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                aria-label="タグ候補を検索"
                placeholder="タグを検索..."
                autoComplete="off"
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    const exact = filteredOptions.find((s) => keyOf(s) === keyOf(search));
                    if (exact) {
                      toggle(exact, !selected.has(keyOf(exact)));
                      setSearch("");
                    } else if (filteredOptions.length === 1 && search.trim()) {
                      const only = filteredOptions[0];
                      toggle(only, !selected.has(keyOf(only)));
                      setSearch("");
                    } else if (creatable.length > 0) {
                      add(creatable.join(" "));
                      setSearch("");
                    }
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    closePopover();
                    inputRef.current?.focus();
                  }
                }}
                className="w-full border-0 bg-transparent text-xs text-foreground shadow-none outline-none placeholder:text-muted-foreground focus:ring-0 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    searchInputRef.current?.focus();
                  }}
                  aria-label="検索をクリア"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              )}
            </div>

            <div id={listboxId} role="listbox" aria-label="タグの候補" aria-multiselectable="true" className="max-h-56 overflow-y-auto p-1">
              {filteredOptions.map((s) => {
                const isSelected = selected.has(keyOf(s));
                return (
                  <button
                    key={s}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => toggle(s, !isSelected)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground",
                      isSelected && "font-medium",
                    )}
                  >
                    <Check className={cn("size-3.5 shrink-0 text-primary", !isSelected && "opacity-0")} aria-hidden />
                    <span className="truncate">{s}</span>
                  </button>
                );
              })}

              {creatable.length > 0 && (
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => {
                    add(creatable.join(" "));
                    setSearch("");
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-primary transition-colors hover:bg-accent"
                >
                  <Plus className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">「{creatable.join(", ")}」を追加</span>
                </button>
              )}
            </div>

            {filteredOptions.length === 0 && creatable.length === 0 && (
              <p className="px-2 pb-3 text-center text-xs text-muted-foreground">一致するタグはありません</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { Annotation, EditorSelection, EditorState, type Range, type StateCommand } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  placeholder as placeholderExt,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import type { MarkdownConfig } from "@lezer/markdown";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";

export interface MarkdownEditorHandle {
  /** カーソル位置（選択範囲を置き換えて）に、前後を改行で区切った文字列を入れる */
  insertBlock(text: string): void;
  focus(): void;
}

/** 貼り付け・ドロップされたデータからファイルを取り出す（スクリーンショットは files が空で items にだけ入ることがある） */
export function filesFromTransfer(data: DataTransfer | null): File[] {
  if (!data) return [];
  if (data.files.length) return [...data.files];
  return [...data.items].flatMap((item) => {
    const file = item.kind === "file" ? item.getAsFile() : null;
    return file ? [file] : [];
  });
}

// ネストの深さごとに記号を変える（表示側の disc → circle → square と同じ順）
const BULLETS = ["•", "◦", "▪"];

class BulletWidget extends WidgetType {
  constructor(readonly depth: number) {
    super();
  }
  eq(other: BulletWidget) {
    return other.depth === this.depth;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-lp-bullet";
    span.textContent = BULLETS[this.depth % BULLETS.length];
    return span;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = this.checked;
    box.className = "cm-lp-task";
    box.setAttribute("aria-label", this.checked ? "完了したタスク" : "未完了のタスク");
    box.addEventListener("mousedown", (e) => e.preventDefault());
    box.addEventListener("click", (e) => {
      e.preventDefault();
      const from = view.posAtDOM(box);
      view.dispatch({ changes: { from, to: from + 3, insert: this.checked ? "[ ]" : "[x]" } });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt;
  }
  toDOM() {
    const img = document.createElement("img");
    img.src = this.src;
    img.alt = this.alt;
    img.className = "cm-lp-image";
    return img;
  }
}

class HiddenWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    return document.createElement("span");
  }
}

/** 外から渡された値を反映した変更の印。送り返すと、その間に進んだ別の更新（アップロード完了など）を古い内容で上書きしてしまう */
const fromProps = Annotation.define<boolean>();

/** 先頭の --- で囲んだ front matter（tags などの付帯情報）を 1 つのブロックとして読む（見出しや区切り線と誤読しない） */
const frontMatter: MarkdownConfig = {
  defineNodes: [{ name: "FrontMatter", block: true, style: t.meta }],
  parseBlock: [
    {
      name: "FrontMatter",
      before: "HorizontalRule",
      parse(cx, line) {
        if (cx.lineStart !== 0 || !/^---[ \t]*$/.test(line.text)) return false;
        while (cx.nextLine()) {
          if (/^(?:---|\.\.\.)[ \t]*$/.test(line.text)) {
            cx.nextLine();
            cx.addElement(cx.elt("FrontMatter", 0, cx.prevLineEnd()));
            return true;
          }
        }
        // 閉じる --- がないまま最後まで来たときも、そこまでを front matter とする（編集中の一時的な状態）
        cx.addElement(cx.elt("FrontMatter", 0, cx.prevLineEnd()));
        return true;
      },
    },
  ],
};

const hide = Decoration.replace({});
const bullets = BULLETS.map((_, depth) => Decoration.replace({ widget: new BulletWidget(depth) }));
const IMAGE_RE = /^!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?/;
const WIKILINK_RE = /\[\[([^[\]|\n]+)(\|[^[\]\n]+)?\]\]/g;
const SAFE_SRC = /^(https?:\/\/|\/(?!\/))/i;

/** カーソルのない行は Markdown の記号を隠し、見たままの表示にする（Obsidian のライブプレビューと同じ考え方） */
function buildDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const active = new Set<number>();
  if (view.hasFocus) {
    for (const r of state.selection.ranges) {
      for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) active.add(n);
    }
  }
  // 見出し・引用・箇条書きの記号は、カーソルのある行だけ出す
  const isActive = (pos: number) => active.has(doc.lineAt(pos).number);
  // 太字・リンクなど行の中の飾りは、カーソルがその内側にあるときだけ記号を出す（閉じた直後から見た目が反映される）
  const isEditing = (from: number, to: number) => view.hasFocus && state.selection.ranges.some((r) => r.from < to && r.to > from);
  const decos: Range<Decoration>[] = [];
  const lineClass = (from: number, to: number, cls: string) => {
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
      decos.push(Decoration.line({ class: cls }).range(doc.line(n).from));
    }
  };
  // 記号の直後の空白 1 つまで一緒に隠す（"## " や "> "）
  const hideWithSpace = (from: number, to: number) => {
    const end = to < doc.length && doc.sliceString(to, to + 1) === " " ? to + 1 : to;
    if (end > from) decos.push(hide.range(from, end));
  };

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const name = node.name;
        const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name);
        if (name === "FrontMatter") {
          lineClass(node.from, node.to, "cm-lp-frontmatter");
          return false;
        }
        if (heading) lineClass(node.from, node.from, `cm-lp-h${heading[1]}`);
        else if (name === "Blockquote") lineClass(node.from, node.to, "cm-lp-quote");
        else if (name === "FencedCode") {
          lineClass(node.from, node.to, "cm-lp-codeblock");
          return false;
        } else if (name === "InlineCode") decos.push(Decoration.mark({ class: "cm-lp-inline-code" }).range(node.from, node.to));

        const parent = node.node.parent;
        switch (name) {
          case "EmphasisMark":
          case "StrikethroughMark":
          case "CodeMark":
            if (parent && !isEditing(parent.from, parent.to)) decos.push(hide.range(node.from, node.to));
            return;
          case "LinkMark":
          case "URL":
          case "LinkTitle":
            if (parent?.name === "Link" && !isEditing(parent.from, parent.to)) decos.push(hide.range(node.from, node.to));
            return;
          case "Image": {
            const m = IMAGE_RE.exec(doc.sliceString(node.from, node.to));
            if (m && SAFE_SRC.test(m[2]) && !isActive(node.from)) {
              decos.push(Decoration.replace({ widget: new ImageWidget(m[2], m[1]) }).range(node.from, node.to));
              return false;
            }
            return;
          }
        }

        if (isActive(node.from)) return;
        switch (name) {
          case "HeaderMark":
          case "QuoteMark":
            hideWithSpace(node.from, node.to);
            break;
          case "HorizontalRule":
            lineClass(node.from, node.from, "cm-lp-hr");
            decos.push(Decoration.replace({ widget: new HiddenWidget() }).range(node.from, node.to));
            break;
          case "ListMark":
            if (node.node.parent?.parent?.name === "BulletList") {
              // タスクのときは箇条書きの点も出さず、チェックボックスだけにする
              const isTask = node.node.nextSibling?.name === "Task";
              if (isTask) hideWithSpace(node.from, node.to);
              else {
                let depth = 0;
                for (let p = node.node.parent?.parent?.parent; p; p = p.parent) if (p.name === "BulletList" || p.name === "OrderedList") depth++;
                decos.push(bullets[depth % bullets.length].range(node.from, node.to));
              }
            }
            break;
          case "TaskMarker": {
            const checked = /x/i.test(doc.sliceString(node.from, node.to));
            decos.push(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(node.from, node.to));
            break;
          }
        }
      },
    });

    // [[ページ名]] / [[ページ名|表示名]]（コードの中は対象外）
    const text = doc.sliceString(from, to);
    for (const m of text.matchAll(WIKILINK_RE)) {
      const start = from + m.index;
      const end = start + m[0].length;
      const inner = syntaxTree(state).resolveInner(start, 1);
      if (/Code/.test(inner.name)) continue;
      decos.push(Decoration.mark({ class: "cm-lp-wikilink" }).range(start, end));
      if (isEditing(start, end)) continue;
      const labelStart = m[2] ? start + 2 + m[1].length + 1 : start + 2;
      decos.push(hide.range(start, labelStart), hide.range(end - 2, end));
    }
  }
  return Decoration.set(decos, true);
}

const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const highlight = HighlightStyle.define([
  { tag: t.heading1, fontSize: "1.6em", fontWeight: "700" },
  { tag: t.heading2, fontSize: "1.35em", fontWeight: "700" },
  { tag: t.heading3, fontSize: "1.15em", fontWeight: "700" },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.link, color: "var(--link)", textDecoration: "underline" },
  { tag: t.url, color: "var(--muted-foreground)" },
  { tag: t.monospace, fontFamily: "var(--font-mono)" },
  { tag: t.quote, color: "var(--muted-foreground)" },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: "var(--muted-foreground)" },
]);

const theme = EditorView.theme({
  "&": { fontSize: "inherit", height: "100%" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.7", overflow: "auto" },
  ".cm-content": { padding: "0.75rem 0", caretColor: "var(--foreground)" },
  ".cm-line": { padding: "0 0.875rem" },
  ".cm-cursor": { borderLeftColor: "var(--foreground)" },
  ".cm-placeholder": { color: "var(--muted-foreground)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "color-mix(in srgb, var(--primary) 25%, transparent)" },
  ".cm-lp-h1, .cm-lp-h2": { paddingTop: "0.4em", paddingBottom: "0.15em", borderBottom: "1px solid var(--border)" },
  ".cm-lp-h3, .cm-lp-h4, .cm-lp-h5, .cm-lp-h6": { paddingTop: "0.3em" },
  ".cm-lp-quote": { borderLeft: "4px solid var(--primary)", background: "var(--accent)", color: "var(--muted-foreground)" },
  ".cm-lp-frontmatter": { fontFamily: "var(--font-mono)", fontSize: "0.85em", color: "var(--muted-foreground)", background: "var(--muted)" },
  ".cm-lp-codeblock": { fontFamily: "var(--font-mono)", fontSize: "0.88em", background: "var(--muted)" },
  ".cm-lp-inline-code": { fontFamily: "var(--font-mono)", fontSize: "0.88em", padding: "0.1em 0.3em", background: "var(--muted)", borderRadius: "4px" },
  ".cm-lp-wikilink": { color: "var(--link)", borderBottom: "1px solid color-mix(in srgb, var(--link) 45%, transparent)" },
  ".cm-lp-hr": { position: "relative" },
  ".cm-lp-hr::after": { content: '""', position: "absolute", left: "0.875rem", right: "0.875rem", top: "50%", borderTop: "1px solid var(--border)" },
  ".cm-lp-bullet": { display: "inline-block", width: "1ch", color: "var(--muted-foreground)" },
  ".cm-lp-task": { margin: "0 0.4em 0 0", verticalAlign: "-0.1em", accentColor: "var(--primary)", cursor: "pointer" },
  ".cm-lp-image": { display: "block", maxWidth: "100%", maxHeight: "24rem", borderRadius: "4px", margin: "0.25rem 0" },
});

/** 選択範囲を記号で挟む（もう挟まれていれば外す） */
const wrapWith =
  (mark: string): StateCommand =>
  ({ state, dispatch }) => {
    const n = mark.length;
    dispatch(
      state.update(
        state.changeByRange((r) => {
          const before = r.from >= n ? state.sliceDoc(r.from - n, r.from) : "";
          const after = state.sliceDoc(r.to, r.to + n);
          if (before === mark && after === mark) {
            return {
              changes: [
                { from: r.from - n, to: r.from },
                { from: r.to, to: r.to + n },
              ],
              range: EditorSelection.range(r.from - n, r.to - n),
            };
          }
          return {
            changes: [
              { from: r.from, insert: mark },
              { from: r.to, insert: mark },
            ],
            range: EditorSelection.range(r.from + n, r.to + n),
          };
        }),
        { userEvent: "input" },
      ),
    );
    return true;
  };

const LIST_ITEM_RE = /^(\s*)([-*+]|\d+[.)])(\s+)/;

/** 選択範囲の行のうちリストの行を返す（同じ行は 1 回だけ） */
const listLines = (state: EditorState) => {
  const lines = new Map<number, { from: number; text: string }>();
  for (const r of state.selection.ranges) {
    for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) {
      const line = state.doc.line(n);
      if (LIST_ITEM_RE.test(line.text)) lines.set(n, line);
    }
  }
  return [...lines.values()];
};

// 子の項目は親の記号の幅だけ下げる（"- " なら 2、"1. " なら 3）
const nestWidth = (text: string) => {
  const m = LIST_ITEM_RE.exec(text)!;
  return m[2].length + 1;
};

/** リストの行で Tab を押すと一段ネストする */
const nestListItem: StateCommand = ({ state, dispatch }) => {
  const lines = listLines(state);
  if (!lines.length) return false;
  dispatch(state.update({ changes: lines.map((l) => ({ from: l.from, insert: " ".repeat(nestWidth(l.text)) })), userEvent: "input.indent" }));
  return true;
};

/** リストの行で Shift + Tab を押すと一段戻す */
const unnestListItem: StateCommand = ({ state, dispatch }) => {
  const lines = listLines(state);
  if (!lines.length) return false;
  const changes = lines.flatMap((l) => {
    const indent = LIST_ITEM_RE.exec(l.text)![1].length;
    const remove = Math.min(indent, nestWidth(l.text));
    return remove ? [{ from: l.from, to: l.from + remove }] : [];
  });
  // 一番外側のリストは、そのまま既定の動き（フォーカス移動）にしないよう何もしない
  if (changes.length) dispatch(state.update({ changes, userEvent: "delete.dedent" }));
  return true;
};

/** 選択していないときの Tab は空白 2 つ（選択中は既定どおりフォーカス移動にして、キーボード操作で抜け出せるようにする） */
const insertIndent: StateCommand = ({ state, dispatch }) => {
  if (!state.selection.ranges.every((r) => r.empty)) return false;
  dispatch(state.update(state.replaceSelection("  "), { scrollIntoView: true, userEvent: "input" }));
  return true;
};

export function MarkdownEditor({
  ref,
  id,
  value,
  onChange,
  onFiles,
  onDragActive,
  placeholder,
  ariaLabel,
  className,
}: {
  ref?: Ref<MarkdownEditorHandle>;
  id: string;
  value: string;
  onChange: (value: string) => void;
  onFiles: (files: File[]) => void;
  onDragActive?: (active: boolean) => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const callbacks = useRef({ onChange, onFiles, onDragActive });
  useEffect(() => {
    callbacks.current = { onChange, onFiles, onDragActive };
  });
  const initialValue = useRef(value);

  useEffect(() => {
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: initialValue.current,
        extensions: [
          history(),
          keymap.of([
            { key: "Mod-b", run: wrapWith("**") },
            { key: "Mod-i", run: wrapWith("*") },
            { key: "Tab", run: nestListItem },
            { key: "Shift-Tab", run: unnestListItem },
            { key: "Tab", run: insertIndent },
            ...markdownKeymap,
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          markdown({ base: markdownLanguage, addKeymap: false, extensions: [frontMatter] }),
          syntaxHighlighting(highlight),
          livePreview,
          theme,
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ id, "aria-label": ariaLabel }),
          placeholder ? placeholderExt(placeholder) : [],
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((tr) => tr.annotation(fromProps))) callbacks.current.onChange(u.state.doc.toString());
          }),
          EditorView.domEventHandlers({
            paste(event) {
              const files = filesFromTransfer(event.clipboardData);
              if (!files.length) return false;
              event.preventDefault();
              callbacks.current.onFiles(files);
              return true;
            },
            dragover(event) {
              if (!event.dataTransfer?.types.includes("Files")) return false;
              event.preventDefault();
              callbacks.current.onDragActive?.(true);
              return true;
            },
            dragleave(event, view) {
              if (!view.dom.contains(event.relatedTarget as Node | null)) callbacks.current.onDragActive?.(false);
              return false;
            },
            drop(event, view) {
              callbacks.current.onDragActive?.(false);
              const files = filesFromTransfer(event.dataTransfer);
              if (!files.length) return false;
              event.preventDefault();
              // ドロップした位置に入るよう、先にカーソルを動かす
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos !== null) view.dispatch({ selection: { anchor: pos } });
              callbacks.current.onFiles(files);
              return true;
            },
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // id・placeholder・ariaLabel は固定で使う
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 外から値が変わったとき（下書きの復元・アップロード完了など）は、違う部分だけ置き換えてカーソルを保つ
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    let start = 0;
    while (start < current.length && start < value.length && current[start] === value[start]) start++;
    let endCur = current.length;
    let endNew = value.length;
    while (endCur > start && endNew > start && current[endCur - 1] === value[endNew - 1]) {
      endCur--;
      endNew--;
    }
    view.dispatch({ changes: { from: start, to: endCur, insert: value.slice(start, endNew) }, annotations: fromProps.of(true) });
  }, [value]);

  useImperativeHandle(
    ref,
    () => ({
      insertBlock(text) {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        const before = view.state.sliceDoc(0, from);
        const prefix = before && !before.endsWith("\n") ? "\n" : "";
        const insert = `${prefix}${text}\n`;
        view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: "input" });
      },
      focus() {
        viewRef.current?.focus();
      },
    }),
    [],
  );

  return <div ref={hostRef} data-slot="markdown-editor" className={className} />;
}

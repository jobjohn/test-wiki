import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { MarkdownEditor } from "./MarkdownEditor";

const SAMPLE = [
  "# 見出し 1",
  "",
  "**太字** と *斜体* と ~~取り消し~~ と `コード`。",
  "",
  "- 箇条書き",
  "- [ ] 未完了のタスク",
  "- [x] 完了したタスク",
  "",
  "> 引用文",
  "",
  "[[ページ名]] と [[ページ名|表示名]] と [リンク](https://example.com)",
  "",
  "---",
  "",
  "```ts",
  "const value = 1;",
  "```",
].join("\n");

function Controlled({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <MarkdownEditor
      id="body"
      ariaLabel="本文（Markdown）"
      value={value}
      onChange={setValue}
      onFiles={() => {}}
      placeholder="Markdown で記述できます。"
      className="h-96 rounded-lg border"
    />
  );
}

const meta = {
  title: "Forms/MarkdownEditor",
  component: Controlled,
  tags: ["autodocs"],
} satisfies Meta<typeof Controlled>;
export default meta;
type Story = StoryObj<typeof meta>;

/** カーソルのない行は記号を隠して見たまま表示する */
export const LivePreview: Story = { args: { initial: SAMPLE } };
export const Empty: Story = { args: { initial: "" } };

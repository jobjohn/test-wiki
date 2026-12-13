import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Clock, History, User } from "lucide-react";
import { PageDetail } from "./PageDetail";
import { Tags } from "./Tags";
import { Toc } from "./Toc";

const meta = {
  title: "Pages/PageDetail",
  component: PageDetail,
  tags: ["autodocs"],
  args: {
    pageId: 1,
    title: "認証 API 仕様",
    renderedBody: (
      <div className="markdown-body">
        <h1 id="overview">概要</h1>
        <p>ログイン API の仕様です。</p>
        <h2 id="endpoint">エンドポイント</h2>
        <p>POST /api/login</p>
        <h2 id="errors">エラー</h2>
        <p>401 Unauthorized</p>
      </div>
    ),
    initialForm: {
      title: "認証 API 仕様",
      body: "---\ntags:\n  - API\n  - 認証\n---\n# 概要\n\nログイン API の仕様です。\n\n## エンドポイント\n\nPOST /api/login\n\n## エラー\n\n401 Unauthorized\n",
      folderId: "",
      position: "",
      tags: "API, 認証",
      lockVersion: 1,
    },
    tagSuggestions: ["API", "認証", "手順書"],
    editable: true,
    likes: { count: 3, liked: false },
    canLike: true,
    metaItems: (
      <>
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3.5" aria-hidden /> 最終更新 2026/12/13 12:41
        </span>
        <span className="inline-flex items-center gap-1">
          <History className="size-3.5" aria-hidden /> v0.1.6
        </span>
        <span className="inline-flex items-center gap-1">
          <User className="size-3.5" aria-hidden /> Wiki 管理者
        </span>
      </>
    ),
    tagsNode: (
      <Tags
        tags={[
          { id: 1, name: "API" },
          { id: 2, name: "認証" },
        ]}
      />
    ),
    tocNode: (
      <Toc
        items={[
          { id: "overview", text: "概要", level: 1 },
          { id: "endpoint", text: "エンドポイント", level: 2 },
          { id: "errors", text: "エラー", level: 2 },
        ]}
      />
    ),
  },
} satisfies Meta<typeof PageDetail>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Editable: Story = {};
export const ReadOnly: Story = { args: { editable: false } };

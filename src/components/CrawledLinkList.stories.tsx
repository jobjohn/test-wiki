import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { CrawledLinkList } from "./CrawledLinkList";

const meta = {
  title: "Components/CrawledLinkList",
  component: CrawledLinkList,
  tags: ["autodocs"],
  args: {
    editable: true,
    tagSuggestions: ["開発", "レシピ", "ドキュメント"],
    links: [
      {
        url: "https://nextjs.org/docs",
        normalizedUrl: "https://nextjs.org/docs",
        title: "Next.js 公式ドキュメント",
        pages: [{ id: 1, title: "フロントエンド設計" }],
        tags: [{ id: 1, name: "開発" }],
      },
      {
        url: "https://www.men-to-choujin.com/entry/konbusui-tukemen",
        normalizedUrl: "https://www.men-to-choujin.com/entry/konbusui-tukemen",
        title: "昆布水つけ麺の作りかた",
        pages: [
          { id: 2, title: "ラーメンメモ" },
          { id: 3, title: "週末レシピ" },
        ],
        tags: [{ id: 2, name: "レシピ" }],
      },
    ],
  },
} satisfies Meta<typeof CrawledLinkList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const ReadOnly: Story = { args: { editable: false } };

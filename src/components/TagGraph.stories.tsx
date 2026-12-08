import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { TagGraph } from "./TagGraph";

const meta = {
  title: "Pages/TagGraph",
  component: TagGraph,
  tags: ["autodocs"],
} satisfies Meta<typeof TagGraph>;
export default meta;
type Story = StoryObj<typeof meta>;

const page = (id: number, label: string) => ({ id: `p${id}`, label, kind: "page" as const, href: `/pages/${id}` });
const tag = (id: number, label: string) => ({ id: `t${id}`, label: `#${label}`, kind: "tag" as const, href: `/tags/${label}` });

export const Default: Story = {
  args: {
    data: {
      nodes: [page(1, "はじめに"), page(2, "セットアップ"), page(3, "運用手順"), page(4, "FAQ"), tag(1, "入門"), tag(2, "運用")],
      links: [
        ["p1", "t1"],
        ["p2", "t1"],
        ["p3", "t2"],
        ["p4", "t2"],
        ["p1", "p2"],
        ["p3", "p4"],
      ],
    },
  },
};

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { TagExplorer, type TagExplorerGroup } from "./TagExplorer";

const groups: TagExplorerGroup[] = [
  {
    folderId: 1,
    folderName: "人間関係",
    tags: [
      { id: 1, name: "1課", count: 2 },
      { id: 2, name: "女", count: 3 },
    ],
    graph: {
      nodes: [
        { id: "p1", label: "岡部美緒", kind: "page", href: "/pages/1" },
        { id: "p2", label: "石井理沙", kind: "page", href: "/pages/2" },
        { id: "t1", label: "#1課", kind: "tag", href: "/tags/1%E8%AA%B2?folder=1" },
        { id: "t2", label: "#女", kind: "tag", href: "/tags/%E5%A5%B3?folder=1" },
      ],
      links: [
        ["p1", "t1"],
        ["p1", "t2"],
        ["p2", "t2"],
      ],
    },
  },
  {
    folderId: 2,
    folderName: "開発",
    tags: [{ id: 3, name: "Next.js", count: 1 }],
    graph: {
      nodes: [
        { id: "p3", label: "設計メモ", kind: "page", href: "/pages/3" },
        { id: "t3", label: "#Next.js", kind: "tag", href: "/tags/Next.js?folder=2" },
      ],
      links: [["p3", "t3"]],
    },
  },
];

const meta = {
  title: "Pages/TagExplorer",
  component: TagExplorer,
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
  args: {
    groups,
    allGraph: {
      nodes: [...groups[0].graph.nodes, ...groups[1].graph.nodes],
      links: [...groups[0].graph.links, ...groups[1].graph.links],
    },
  },
} satisfies Meta<typeof TagExplorer>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const AllSelected: Story = { args: { initialFolder: "all" } };

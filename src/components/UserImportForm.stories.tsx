import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { UserImportForm } from "./UserImportForm";

const meta = {
  title: "Forms/UserImportForm",
  component: UserImportForm,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UserImportForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { maxRows: 200 } };

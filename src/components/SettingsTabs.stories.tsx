import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SettingsTabs } from "./SettingsTabs";

const meta = {
  title: "Components/SettingsTabs",
  component: SettingsTabs,
  tags: ["autodocs"],
  args: { active: "general", isAdmin: true },
} satisfies Meta<typeof SettingsTabs>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AdminGeneral: Story = { args: { active: "general", isAdmin: true } };
export const AdminUsers: Story = { args: { active: "admin", isAdmin: true } };
export const AdminAccount: Story = { args: { active: "account", isAdmin: true } };
export const GeneralUser: Story = { args: { active: "account", isAdmin: false } };

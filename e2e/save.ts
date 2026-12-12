import { expect, type Page } from "@playwright/test";

/** 編集画面で保存する（保存ボタン → ダイアログの保存）。保存しても編集画面に留まるので、完了の通知まで待つ */
export async function savePage(page: Page, options: { summary?: string } = {}) {
  await page.getByRole("button", { name: "保存" }).click();
  const dialog = page.getByRole("dialog");
  if (options.summary !== undefined) await dialog.locator("#summary").fill(options.summary);
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/を作成しました。|を更新しました。/).last()).toBeVisible();
}

/** 保存してから、保存したページの表示へ移る（「キャンセル」は保存済みのページへ戻る） */
export async function saveAndOpenPage(page: Page, options: { summary?: string } = {}) {
  await savePage(page, options);
  await page.getByRole("link", { name: "キャンセル" }).click();
  await page.waitForURL(/\/pages\/\d+$/);
}

import { expect, test } from "@playwright/test";
import { login } from "./auth";

function assertAtLeast44(box: { width: number; height: number } | null) {
  expect(box).not.toBeNull();
  // 44px がサブピクセルで 43.999… になることがある
  expect(Math.round(box!.width)).toBeGreaterThanOrEqual(44);
  expect(Math.round(box!.height)).toBeGreaterThanOrEqual(44);
}

test.describe("狭い画面のタップ領域", () => {
  test("フォルダの開閉とサイドバー・ヘッダーのアイコンは 44px 以上", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    const menu = page.getByRole("button", { name: "メニュー", exact: true });
    assertAtLeast44(await menu.boundingBox());

    await menu.click();
    assertAtLeast44(await page.getByRole("button", { name: "ユーザーメニュー" }).boundingBox());
    // ほかのテストで作ったフォルダもあるので、先頭のフォルダで測る
    const toggle = page.getByRole("button", { name: /を(開く|閉じる)$/ }).first();
    await expect(toggle).toBeVisible();
    assertAtLeast44(await toggle.boundingBox());
    assertAtLeast44(await page.getByRole("link", { name: "新しいフォルダ" }).boundingBox());
    assertAtLeast44(await page.getByRole("link", { name: "新しいページ" }).boundingBox());
  });
});

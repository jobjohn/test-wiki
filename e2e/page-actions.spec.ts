import { expect, test } from "@playwright/test";
import { login } from "./auth";
import { saveAndOpenPage } from "./save";

test.describe("記事の操作メニュー", () => {
  test("狭い画面では操作がメニューに入り、本文が第一画面に出る", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    await page.goto("/pages/new");
    await page.locator("#title").fill("第一画面の本文");
    await page.locator("#body").fill("ここが本文の書き出しです。");
    await saveAndOpenPage(page);

    const body = page.locator("article .markdown-body");
    await expect(body).toBeVisible();
    const top = await body.evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeLessThan(450);
    await expect(body).toBeInViewport();

    await expect(page.getByRole("link", { name: "履歴" })).toHaveCount(0);
    // 編集ボタンはいいね!の右に直接表示され、「…」メニューには入れない
    const likeBox = (await page.getByRole("button", { name: /^いいね!/ }).boundingBox())!;
    const editBox = (await page.getByRole("button", { name: "編集", exact: true }).boundingBox())!;
    expect(editBox.x).toBeGreaterThan(likeBox.x);

    await page.getByRole("button", { name: "ページの操作" }).click();
    await expect(page.getByRole("menuitem", { name: "編集" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "履歴" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Markdown" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "ゴミ箱に移動" })).toBeVisible();
  });
});

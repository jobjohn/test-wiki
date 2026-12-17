import { expect, test, type Page } from "@playwright/test";
import { login } from "./auth";

async function fontSize(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => getComputedStyle(el).fontSize);
}

test.describe("NativeSelect の文字サイズ", () => {
  test("狭い画面は 16px、デスクトップは 14px（アカウントの select を含む）", async ({ page }) => {
    await login(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/account");
    const selects = page.locator("select");
    await expect(selects).toHaveCount(2);
    expect(await fontSize(page, "#token-scope")).toBe("16px");
    expect(await fontSize(page, "#token-expiry")).toBe("16px");

    // 編集画面のフォルダ選択はなくなったので、アカウント画面の select で確かめる
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/account");
    expect(await fontSize(page, "#token-scope")).toBe("14px");
    expect(await fontSize(page, "#token-expiry")).toBe("14px");
  });
});

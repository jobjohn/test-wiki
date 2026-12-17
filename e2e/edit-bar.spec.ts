import { expect, test } from "@playwright/test";
import { login } from "./auth";

test.describe("編集画面の保存ボタン", () => {
  test("狭い画面でも右上の保存が画面内に残り、本文欄がスクロールする", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    await page.goto("/pages/new");
    await page.locator("#body").waitFor();

    const long = `${"長い本文の行です。\n".repeat(80)}末尾`;
    await page.locator("#body").fill(long);

    const save = page.getByRole("button", { name: "保存" });
    const cancel = page.getByRole("link", { name: "キャンセル" });
    await expect(save).toBeInViewport();
    await expect(cancel).toBeInViewport();

    const metrics = await page.evaluate(() => {
      // 本文は CodeMirror なので、スクロールするのは本文を包む .cm-scroller
      const scroller = document.querySelector("#body")!.closest(".cm-scroller") as HTMLElement;
      return {
        scrollHeight: scroller.scrollHeight,
        clientHeight: scroller.clientHeight,
        textBottom: scroller.getBoundingClientRect().bottom,
        pageScroll: document.documentElement.scrollHeight,
      };
    });

    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
    expect(metrics.textBottom).toBeLessThanOrEqual(844);
    expect(metrics.pageScroll).toBeLessThanOrEqual(844 + 2);
  });
});

import { expect, test, type Page } from "@playwright/test";

const EMAIL = "e2e@example.com";
const PASSWORD = "e2e-password-123";

async function login(page: Page) {
  await page.goto("/login");
  await page.locator("#email").fill(EMAIL);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "ログイン", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  // ログイン直後は / を経由して /setup へ移る。途中の URL で判定すると初期設定を飛ばす
  if (!page.url().includes("/setup")) {
    await page.waitForURL(/\/setup/, { timeout: 3000 }).catch(() => {});
  }
  if (page.url().includes("/setup")) {
    await page.locator("#wikiName").fill("E2E テスト Wiki");
    if (await page.locator("#passwordConfirmation").isVisible()) {
      await page.locator("#password").fill(PASSWORD);
      await page.locator("#passwordConfirmation").fill(PASSWORD);
    }
    await page.getByRole("button", { name: "設定を完了して始める" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/setup"));
  }
}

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

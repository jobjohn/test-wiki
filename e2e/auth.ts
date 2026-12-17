import fs from "node:fs";
import path from "node:path";
import type { Cookie, Page } from "@playwright/test";

export const E2E_ADMIN_EMAIL = "e2e@example.com";
export const E2E_ADMIN_PASSWORD = "e2e-password-123";
export const E2E_WIKI_NAME = "E2E テスト Wiki";

const authCachePath = () => {
  const dir = process.env.WIKI_E2E_DATA_DIR;
  return dir ? path.join(dir, "e2e-admin-cookies.json") : null;
};

/**
 * 管理者でログインし、未完了なら初期設定も済ませる。
 * 2 回目以降は保存したセッション Cookie を再利用することで、ログイン回数制限の消費と待ち時間を省く。
 */
export async function login(page: Page) {
  const cacheFile = authCachePath();
  if (cacheFile && fs.existsSync(cacheFile)) {
    try {
      const cookies = JSON.parse(fs.readFileSync(cacheFile, "utf8")) as Cookie[];
      if (cookies.length) {
        await page.context().addCookies(cookies);
        await page.goto("/");
        const pathname = new URL(page.url()).pathname;
        if (!pathname.startsWith("/login") && !pathname.startsWith("/setup")) return;
      }
    } catch {
      // キャッシュ読込に失敗したら通常ログインへフォールバックする
    }
  }

  await page.goto("/login");
  await page.locator("#email").fill(E2E_ADMIN_EMAIL);
  await page.locator("#password").fill(E2E_ADMIN_PASSWORD);
  await page.getByRole("button", { name: "ログイン", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));

  // ログイン直後は / を経由して /setup へ移ることがあるため、setup 画面が出たら初期設定を完了する
  if (!page.url().includes("/setup")) {
    await page.waitForURL(/\/setup/, { timeout: 2000 }).catch(() => {});
  }
  if (page.url().includes("/setup")) {
    await page.locator("#wikiName").fill(E2E_WIKI_NAME);
    if (await page.locator("#passwordConfirmation").isVisible()) {
      await page.locator("#password").fill(E2E_ADMIN_PASSWORD);
      await page.locator("#passwordConfirmation").fill(E2E_ADMIN_PASSWORD);
    }
    await page.getByRole("button", { name: "設定を完了して始める" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/setup"));
  }

  if (cacheFile) {
    const cookies = await page.context().cookies();
    fs.writeFileSync(cacheFile, JSON.stringify(cookies), "utf8");
  }
}

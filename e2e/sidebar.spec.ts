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

test("サイドバーはドラッグで幅を変え、細くするとアイコン表示になる", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page);
  await page.goto("/");

  const sidebar = page.locator("[data-slot=sidebar]");
  const container = page.locator("[data-slot=sidebar-container]");
  const rail = page.getByRole("separator", { name: "サイドバーの幅" });
  const drag = async (toX: number) => {
    const box = (await rail.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(toX, y, { steps: 5 });
    await page.mouse.up();
  };

  await expect(sidebar).toHaveAttribute("data-state", "expanded");
  await drag(360);
  await expect.poll(async () => Math.round((await container.boundingBox())!.width)).toBe(360);

  // 幅は Cookie に残り、読み込み直しても変わらない
  await page.reload();
  await expect.poll(async () => Math.round((await container.boundingBox())!.width)).toBe(360);

  // 細くするとアイコン表示。ツリーは隠れ、ナビゲーションはアイコンだけ残る
  await drag(60);
  await expect(sidebar).toHaveAttribute("data-state", "collapsed");
  await expect(page.getByText("まだページがありません。").or(page.locator("[data-sidebar=group-label]"))).toBeHidden();
  await expect(page.getByRole("link", { name: "最近の更新" })).toBeVisible();
  await page.reload();
  await expect(sidebar).toHaveAttribute("data-state", "collapsed");

  // クリックで元の幅に戻る
  await rail.click();
  await expect(sidebar).toHaveAttribute("data-state", "expanded");
  await expect.poll(async () => Math.round((await container.boundingBox())!.width)).toBe(360);

  // キーボードでも幅を変えられる
  await rail.focus();
  await page.keyboard.press("ArrowRight");
  await expect(rail).toHaveAttribute("aria-valuenow", "376");
});

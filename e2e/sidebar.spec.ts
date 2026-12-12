import { expect, test, type Page } from "@playwright/test";
import { saveAndOpenPage } from "./save";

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

test("フォルダにホバーすると作成ボタンが出て、ページやフォルダをドラッグで移動できる", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page);
  const stamp = Date.now().toString(36);
  const folderA = `移動先A-${stamp}`;
  const folderB = `移動するB-${stamp}`;
  const pageTitle = `移動するページ-${stamp}`;
  const sidebar = page.locator("[data-slot=sidebar]");

  for (const name of [folderA, folderB]) {
    await page.goto("/folders/new");
    await page.locator("#name").fill(name);
    await page.getByRole("button", { name: "保存" }).click();
    await page.waitForURL(/\/folders\/\d+$/);
  }
  await page.goto("/pages/new");
  await page.locator("#title").fill(pageTitle);
  await page.locator("#body").fill("ドラッグで移動する");
  await saveAndOpenPage(page);

  // 作成ボタンはホバーしたときだけ見える
  const folderRow = sidebar.getByRole("listitem").filter({ has: page.getByRole("link", { name: folderA, exact: true }) });
  const createPage = folderRow.getByRole("link", { name: `${folderA}にページを作成` });
  await expect(createPage).toHaveCSS("opacity", "0");
  await folderRow.getByRole("link", { name: folderA, exact: true }).hover();
  await expect(createPage).toHaveCSS("opacity", "1");
  await expect(folderRow.getByRole("link", { name: `${folderA}にフォルダを作成` })).toHaveCSS("opacity", "1");

  // ページをフォルダ A へ
  await sidebar.getByRole("link", { name: pageTitle, exact: true }).dragTo(sidebar.getByRole("link", { name: folderA, exact: true }));
  await expect(folderRow.getByRole("link", { name: pageTitle, exact: true })).toBeVisible();

  // フォルダ B をフォルダ A の中へ
  await sidebar.getByRole("link", { name: folderB, exact: true }).dragTo(sidebar.getByRole("link", { name: folderA, exact: true }));
  await expect(folderRow.getByRole("link", { name: folderB, exact: true })).toBeVisible();

  // ページをトップ（「ページ」の見出し）へ戻す
  await sidebar.getByRole("link", { name: pageTitle, exact: true }).dragTo(sidebar.getByText("ページ", { exact: true }));
  await expect(folderRow.getByRole("link", { name: pageTitle, exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole("link", { name: pageTitle, exact: true })).toBeVisible();
});

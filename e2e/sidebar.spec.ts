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

test("アクティブなフォルダに作成でき、ページやフォルダをドラッグで移動できる", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page);
  const stamp = Date.now().toString(36);
  const folderA = `移動先A-${stamp}`;
  const folderB = `移動するB-${stamp}`;
  const pageTitle = `移動するページ-${stamp}`;
  const sidebar = page.locator("[data-slot=sidebar]");

  let folderAId = "";
  for (const name of [folderA, folderB]) {
    await page.goto("/folders/new");
    await page.locator("#name").fill(name);
    await page.getByRole("button", { name: "保存" }).click();
    await page.waitForURL(/\/folders\/\d+$/);
    if (name === folderA) folderAId = new URL(page.url()).pathname.split("/").pop() ?? "";
  }
  await page.goto("/pages/new");
  await page.locator("#title").fill(pageTitle);
  await page.locator("#body").fill("ドラッグで移動する");
  await saveAndOpenPage(page);

  // 各フォルダ行に作成ボタンは出ず、開いているフォルダがページ欄の作成先になる
  const folderRow = sidebar.getByRole("listitem").filter({ has: page.getByRole("link", { name: folderA, exact: true }) });
  await expect(folderRow.getByRole("link", { name: `${folderA}にページを作成` })).toHaveCount(0);
  await expect(folderRow.getByRole("link", { name: `${folderA}にフォルダを作成` })).toHaveCount(0);

  await folderRow.getByRole("link", { name: folderA, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/folders/${folderAId}$`));
  await expect(sidebar.getByRole("link", { name: "新しいフォルダ" })).toHaveAttribute("href", `/folders/new?parent_id=${folderAId}`);
  await expect(sidebar.getByRole("link", { name: "新しいページ" })).toHaveAttribute("href", `/pages/new?folder_id=${folderAId}`);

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

  // 親フォルダを自分の子フォルダ（フォルダ B）へは移動できない
  await sidebar.getByRole("link", { name: folderA, exact: true }).dragTo(folderRow.getByRole("link", { name: folderB, exact: true }));
  await expect(folderRow.getByRole("link", { name: folderB, exact: true })).toBeVisible();
});

test("サイドバーのページを右クリックしてタイトル変更・編集・削除ができる", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page);
  const stamp = Date.now().toString(36);
  const initialTitle = `右クリック元-${stamp}`;
  const renamedTitle = `右クリック後-${stamp}`;
  const sidebar = page.locator("[data-slot=sidebar]");

  await page.goto("/pages/new");
  await page.locator("#title").fill(initialTitle);
  await page.locator("#body").fill("右クリックメニューのテスト");
  await saveAndOpenPage(page);
  const pageId = new URL(page.url()).pathname.split("/").pop() ?? "";

  // 1. タイトル変更
  await sidebar.getByRole("link", { name: initialTitle, exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "タイトル変更" }).click();
  const renameDialog = page.getByRole("dialog");
  await expect(renameDialog).toBeVisible();
  await renameDialog.locator("#sidebar-rename-title").fill(renamedTitle);
  await renameDialog.getByRole("button", { name: "変更する" }).click();
  await expect(renameDialog).toBeHidden();
  await expect(sidebar.getByRole("link", { name: renamedTitle, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: renamedTitle })).toBeVisible();

  // 2. 編集
  await sidebar.getByRole("link", { name: renamedTitle, exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集" }).click();
  await page.waitForURL(new RegExp(`/pages/${pageId}/edit$`));
  await expect(page.locator("#title")).toHaveValue(renamedTitle);

  // 3. 削除（閲覧中のページを削除するとトップへ戻る）
  await page.goto(`/pages/${pageId}`);
  await sidebar.getByRole("link", { name: renamedTitle, exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "削除" }).click();
  const deleteDialog = page.getByRole("alertdialog");
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole("button", { name: "削除する" }).click();
  await expect(deleteDialog).toBeHidden();
  await page.waitForURL(/\/$/);
  await expect(sidebar.getByRole("link", { name: renamedTitle, exact: true })).toHaveCount(0);
});

import { expect, test } from "@playwright/test";
import { login } from "./auth";
import { saveAndOpenPage } from "./save";

test.describe("リンク集とページ内リンクの自動収集", () => {
  test("Markdown ページ内の外部リンクが自動収集され、検索・登録・編集・削除できる", async ({ page }) => {
    await login(page);
    const stamp = Date.now().toString(36);
    const tag = `リンクタグ-${stamp}`;
    const crawlTitle = `自動収集ガイド-${stamp}`;
    const crawlUrl = `https://crawl-${stamp}.example.com/docs`;
    const editedTitle = `編集後ガイド-${stamp}`;

    // 1. 外部リンクを含む Wiki ページを作成
    await page.goto("/pages/new");
    await page.locator("#title").fill(`外部リンク参照ページ-${stamp}`);
    await page.locator("#tags").fill(tag);
    await page.locator("#tags").press("Enter");
    await page.locator("#body").fill(`参考資料: [${crawlTitle}](${crawlUrl})`);
    await saveAndOpenPage(page);

    // 2. /bookmarks に自動収集されたリンクが表示され、検索・タグ絞り込みできる
    await page.goto("/bookmarks");
    await expect(page.getByRole("heading", { level: 2, name: /ページ内のリンク/ })).toBeVisible();
    await expect(page.getByRole("link", { name: crawlTitle, exact: true })).toBeVisible();

    const searchInput = page.getByRole("searchbox", { name: "リンクを検索" });
    await searchInput.fill(crawlTitle);
    await searchInput.press("Enter");
    await expect(page).toHaveURL(new RegExp(`q=${encodeURIComponent(crawlTitle)}`));
    await expect(page.getByRole("link", { name: crawlTitle, exact: true })).toBeVisible();

    // 3. 自動収集リンクからワンクリックでリンク集へ正式登録する
    await page.getByRole("button", { name: `「${crawlTitle}」をリンク集に登録` }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("#bookmark-url")).toHaveValue(crawlUrl);
    await expect(dialog.locator("#bookmark-title")).toHaveValue(crawlTitle);
    await dialog.getByRole("button", { name: "リンクを追加" }).click();
    await expect(dialog).toBeHidden();

    // 登録済みリンクへ移り、自動収集側からは消える（重複排除）
    await expect(page.getByRole("heading", { level: 2, name: /登録済みリンク/ })).toBeVisible();
    await expect(page.getByRole("link", { name: crawlTitle, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: `「${crawlTitle}」をリンク集に登録` })).toHaveCount(0);

    // 4. 登録済みリンクを編集し、詳細画面・変更履歴を確認する
    await page.getByRole("button", { name: `「${crawlTitle}」の操作` }).click();
    await page.getByRole("menuitem", { name: "編集" }).click();
    await expect(dialog).toBeVisible();
    await dialog.locator("#bookmark-title").fill(editedTitle);
    await dialog.getByRole("button", { name: "保存" }).click();
    await expect(dialog).toBeHidden();

    // 検索条件を外して編集後のタイトルを確認
    await page.goto("/bookmarks");
    await expect(page.getByRole("link", { name: editedTitle, exact: true })).toBeVisible();

    await page.getByRole("button", { name: `「${editedTitle}」の操作` }).click();
    await page.getByRole("menuitem", { name: "詳細" }).click();
    await page.waitForURL(/\/bookmarks\/\d+$/);
    await expect(page.getByRole("heading", { level: 1, name: editedTitle })).toBeVisible();
    const detailUrl = page.url();

    await page.goto(`${detailUrl}/revisions`);
    await expect(page.getByText("第2版")).toBeVisible();
    await expect(page.getByText("第1版")).toBeVisible();

    // 5. リンクをゴミ箱へ移動する
    await page.goto("/bookmarks");
    await page.getByRole("button", { name: `「${editedTitle}」の操作` }).click();
    await page.getByRole("menuitem", { name: "ゴミ箱に移動" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "ゴミ箱に移動する" }).click();
    await expect(confirm).toBeHidden();
    await expect(page.getByRole("link", { name: editedTitle, exact: true })).toHaveCount(0);
  });
});

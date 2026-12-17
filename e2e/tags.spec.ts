import { expect, test } from "@playwright/test";
import { login } from "./auth";
import { saveAndOpenPage } from "./save";

test.describe("フォルダ別タグとタグ詳細の絞り込み", () => {
  test("ルートフォルダ別にタグを切り替え、選択を記憶し、タグ詳細でフォルダ絞り込みを解除できる", async ({ page }) => {
    await login(page);
    const stamp = Date.now().toString(36);
    const folderA = `タグAフォルダ-${stamp}`;
    const folderB = `タグBフォルダ-${stamp}`;
    const sharedTag = `共通タグ-${stamp}`;
    const onlyATag = `A専用タグ-${stamp}`;
    const pageA = `A配下ページ-${stamp}`;
    const pageB = `B配下ページ-${stamp}`;

    let folderAId = "";
    let folderBId = "";
    for (const name of [folderA, folderB]) {
      await page.goto("/folders/new");
      await page.locator("#name").fill(name);
      await page.getByRole("button", { name: "保存" }).click();
      await page.waitForURL(/\/folders\/\d+$/);
      const id = new URL(page.url()).pathname.split("/").pop() ?? "";
      if (name === folderA) folderAId = id;
      else folderBId = id;
    }

    // フォルダ A 配下に共通タグ + A専用タグのページを作成
    await page.goto(`/pages/new?folder_id=${folderAId}`);
    await page.locator("#title").fill(pageA);
    for (const t of [sharedTag, onlyATag]) {
      await page.locator("#tags").fill(t);
      await page.locator("#tags").press("Enter");
    }
    await page.locator("#body").fill("フォルダ A の内容");
    await saveAndOpenPage(page);

    // フォルダ B 配下に共通タグだけのページを作成
    await page.goto(`/pages/new?folder_id=${folderBId}`);
    await page.locator("#title").fill(pageB);
    await page.locator("#tags").fill(sharedTag);
    await page.locator("#tags").press("Enter");
    await page.locator("#body").fill("フォルダ B の内容");
    await saveAndOpenPage(page);

    // /tags?folder=<folderAId> で開くと A のタグが表示される
    await page.goto(`/tags?folder=${folderAId}`);
    await expect(page.getByRole("link", { name: new RegExp(`${onlyATag}\\s+1`) })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(`${sharedTag}\\s+1`) })).toBeVisible();

    // ドロップダウンでフォルダ B へ切り替えると A 専用タグは消え、URL クエリと localStorage が更新される
    await page.getByRole("button", { name: new RegExp(`ルートフォルダ:.*${folderA}`) }).click();
    await page.getByRole("menuitemradio", { name: new RegExp(folderB) }).click();
    await expect(page).toHaveURL(new RegExp(`folder=${folderBId}`));
    await expect(page.getByRole("link", { name: new RegExp(`${onlyATag}`) })).toHaveCount(0);
    await expect(page.getByRole("link", { name: new RegExp(`${sharedTag}\\s+1`) })).toBeVisible();

    // /tags をクエリなしで開き直しても、最後に選択したフォルダ B が記憶されている
    await page.goto("/tags");
    await expect(page.getByRole("button", { name: new RegExp(`ルートフォルダ:.*${folderB}`) })).toBeVisible();

    // フォルダ B の共通タグリンクを開くと、フォルダ B のページだけが表示され、解除すると両方のページが表示される
    await page.getByRole("link", { name: new RegExp(`${sharedTag}\\s+1`) }).click();
    await page.waitForURL(new RegExp(`/tags/.*\\?folder=${folderBId}$`));
    await expect(page.getByRole("main").getByRole("link", { name: pageB })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: pageA })).toHaveCount(0);

    await page.getByRole("link", { name: "すべてのフォルダを表示" }).click();
    await expect(page.getByRole("main").getByRole("link", { name: pageA })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: pageB })).toBeVisible();
  });
});

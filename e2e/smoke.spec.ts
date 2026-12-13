import { expect, test, type Page } from "@playwright/test";
import { saveAndOpenPage } from "./save";

const EMAIL = "e2e@example.com";
const PASSWORD = "e2e-password-123";
const WIKI_NAME = "E2E テスト Wiki";
const TITLE = "E2E スモークページ";
const KEYWORD = "スモークテスト用のキーワードxyz";

// 順番に依存するテストなので、ページの ID は後続のテストへ持ち越す
let pageId = "";
// ログイン状態を引き継ぐため、テスト間で同じブラウザのタブを使い回す
let page: Page;
// CSP で止められたスクリプト・スタイルなどがあれば記録する
const cspViolations: string[] = [];

async function expectLoginPage(page: Page) {
  await expect(page).toHaveURL(/\/login/);
  await expect(page.locator("#email")).toBeVisible();
}

test.describe.serial("スモークテスト", () => {
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    page.on("console", (message) => {
      if (/Content Security Policy/i.test(message.text())) cspViolations.push(message.text());
    });
  });
  test.afterAll(async () => {
    await page.close();
  });

  test("ログインして初期設定を済ませ、ホームが開く", async () => {
    await page.goto("/");
    await expectLoginPage(page);

    await page.locator("#email").fill(EMAIL);
    await page.locator("#password").fill(PASSWORD);
    await page.getByRole("button", { name: "ログイン", exact: true }).click();

    // このファイルより前のテストが初期設定を済ませていることがある。まだならここで済ませる
    const wikiName = page.locator("#wikiName");
    const needsSetup = await wikiName.waitFor({ state: "visible", timeout: 3000 }).then(() => true).catch(() => false);
    if (needsSetup) {
      await wikiName.fill(WIKI_NAME);
      // 初期パスワードの変更欄が出る場合は埋める
      if (await page.locator("#passwordConfirmation").isVisible()) {
        await page.locator("#password").fill(PASSWORD);
        await page.locator("#passwordConfirmation").fill(PASSWORD);
      }
      await page.getByRole("button", { name: "設定を完了して始める" }).click();
    }

    await expect(page.getByRole("heading", { level: 1, name: WIKI_NAME })).toBeVisible();
  });

  test("画面に nonce 付きの CSP が付き、クライアントの JavaScript が動く", async () => {
    const response = await page.goto("/");
    const csp = response?.headers()["content-security-policy"] ?? "";
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    // ユーザーメニュー（クライアントコンポーネント）が開ければ、ハイドレーションできている
    await page.getByRole("button", { name: "ユーザーメニュー" }).click();
    await expect(page.getByRole("menuitem", { name: "ログアウト" })).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("ページを作成し、検索し、編集して履歴に 2 版が残る", async () => {
    await page.goto("/pages/new");
    await page.locator("#title").fill(TITLE);
    await page.locator("#body").fill(`これは ${KEYWORD} を含む本文です。`);
    // タグは本文先頭の front matter（tags: ...）に入る
    await page.locator("#tags").fill("e2e");
    await page.locator("#tags").press("Enter");
    await expect(page.locator('input[type="hidden"][name="body"]')).toHaveValue(`---\ntags:\n  - e2e\n---\nこれは ${KEYWORD} を含む本文です。`);
    await saveAndOpenPage(page);

    await expect(page).toHaveURL(/\/pages\/\d+$/);
    pageId = new URL(page.url()).pathname.split("/").pop() ?? "";
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await expect(page.getByText(KEYWORD)).toBeVisible();

    // タイトルと一致しないキーワードで検索する（完全一致だと直接ページへ移動するため）
    await page.goto(`/search?q=${encodeURIComponent(KEYWORD)}`);
    await expect(page.getByRole("main").getByRole("link", { name: TITLE })).toBeVisible();

    await page.goto(`/pages/${pageId}/edit`);
    await page.locator("#body").fill(`編集後の本文です。${KEYWORD}`);
    // 要約・表示順・版番号は、保存ボタンで開くダイアログで指定する
    await page.getByRole("button", { name: "保存" }).click();
    // 既定の表示順（0）は「お任せ」として空欄で表示される
    await expect(page.locator("#position")).toHaveValue("");
    await expect(page.locator("#position")).toHaveAttribute("placeholder", "お任せ（タイトル順）");
    await expect(page.locator("#bump")).toHaveValue("patch");
    await page.locator("#summary").fill("E2E で編集");
    await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
    // 保存しても編集画面に留まる。キャンセルで保存済みのページへ戻る
    await expect(page.getByText("ページを更新しました。")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/pages/${pageId}/edit$`));
    await page.getByRole("link", { name: "キャンセル" }).click();
    await expect(page).toHaveURL(new RegExp(`/pages/${pageId}$`));
    await expect(page.getByText("編集後の本文です。")).toBeVisible();

    await page.goto(`/pages/${pageId}/revisions`);
    await expect(page.getByRole("link", { name: /^v\d+\.\d+\.\d+$/ })).toHaveCount(2);
  });

  test("ページにいいね!を付けて外せ、再読み込みしても数が残る", async () => {
    await page.goto(`/pages/${pageId}`);
    const like = page.getByRole("button", { name: /^いいね!/ });
    await expect(like).toHaveAttribute("aria-pressed", "false");
    await expect(like.getByTestId("like-count")).toHaveText("0");

    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await expect(like.getByTestId("like-count")).toHaveText("1");
    await page.reload();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await expect(like.getByTestId("like-count")).toHaveText("1");

    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "false");
    await page.reload();
    await expect(like.getByTestId("like-count")).toHaveText("0");
  });

  test("ログアウトすると、ページを開いてもログイン画面に戻される", async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "ユーザーメニュー" }).click();
    await page.getByRole("menuitem", { name: "ログアウト" }).click();
    await expectLoginPage(page);

    await page.goto(`/pages/${pageId}`);
    await expectLoginPage(page);
  });

  test("ページを削除するとゴミ箱に移り、復元すると元の URL に戻る", async () => {
    await page.goto("/login");
    await page.locator("#email").fill(EMAIL);
    await page.locator("#password").fill(PASSWORD);
    await page.getByRole("button", { name: "ログイン", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: WIKI_NAME })).toBeVisible();

    await page.goto(`/pages/${pageId}`);
    await page.getByRole("button", { name: "ページの操作" }).click();
    await page.getByRole("menuitem", { name: "ゴミ箱に移動" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "ゴミ箱に移動する" }).click();
    await expect(page.getByText(`ページ「${TITLE}」をゴミ箱に移動しました`)).toBeVisible();

    // 元の URL は開けなくなる
    expect((await page.goto(`/pages/${pageId}`))?.status()).toBe(404);

    await page.goto("/trash");
    await expect(page.getByRole("heading", { level: 1, name: "ゴミ箱" })).toBeVisible();
    const row = page.getByRole("row", { name: new RegExp(TITLE) });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "復元" }).click();

    await expect(page.getByText(`ページ「${TITLE}」を元に戻しました`)).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(TITLE) })).toHaveCount(0);

    await page.goto(`/pages/${pageId}`);
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await page.goto(`/pages/${pageId}/revisions`);
    await expect(page.getByRole("link", { name: /^v\d+\.\d+\.\d+$/ })).toHaveCount(2);
  });

  test("設定ボタンから一般・管理者・アカウントをタブで切り替えられ、MCP は汎用手順とトークン発行が分かれている", async () => {
    await page.goto("/");
    await page.locator('[data-sidebar="footer"]').getByRole("link", { name: "設定", exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    const tabNav = page.getByRole("navigation", { name: "設定の切り替え" });
    await expect(tabNav.getByRole("link", { name: "一般" })).toHaveAttribute("aria-current", "page");
    await expect(tabNav.getByRole("link", { name: "管理者" })).toBeVisible();
    await expect(tabNav.getByRole("link", { name: "アカウント" })).toBeVisible();
    const generalBox = (await tabNav.boundingBox())!;

    await tabNav.getByRole("link", { name: "管理者" }).click();
    await expect(page).toHaveURL(/\/users$/);
    await expect(page.getByRole("heading", { level: 2, name: "ユーザー管理" })).toBeVisible();
    const adminBox = (await tabNav.boundingBox())!;
    expect(Math.round(adminBox.y)).toBe(Math.round(generalBox.y));
    expect(Math.round(adminBox.height)).toBe(Math.round(generalBox.height));

    await tabNav.getByRole("link", { name: "アカウント" }).click();
    await expect(page).toHaveURL(/\/account$/);
    const accountBox = (await tabNav.boundingBox())!;
    expect(Math.round(accountBox.y)).toBe(Math.round(generalBox.y));
    expect(Math.round(accountBox.height)).toBe(Math.round(generalBox.height));
    await expect(page.getByText("アクセストークン発行・管理")).toBeVisible();
    await expect(page.getByText("MCP の設定方法")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Streamable HTTP" })).toBeVisible();
    await expect(page.getByText("AI にセットアップさせるプロンプト")).toBeVisible();
    await expect(page.getByRole("button", { name: "プロンプトをコピー" })).toBeVisible();
    await page.getByRole("tab", { name: "stdio（HTTP ブリッジ）" }).click();
    await expect(page.getByRole("tabpanel")).toContainText("mcp-remote");
    await expect(page.getByRole("tabpanel")).toContainText("--allow-http");
    await expect(page.getByRole("main")).not.toContainText("claude mcp add");
  });

  test("CSP の違反がない", async () => {
    expect(cspViolations).toEqual([]);
  });
});

import { expect, test, type Page } from "@playwright/test";
import { saveAndOpenPage, savePage } from "./save";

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

test.describe("編集画面の離脱確認と保存操作", () => {
  test("要約だけの変更でも離脱確認ダイアログが出る", async ({ page }) => {
    await login(page);
    await page.goto("/pages/new");
    await page.locator("#title").fill("要約だけのページ");
    await page.locator("#body").fill("本文は保存する");
    await saveAndOpenPage(page);
    const id = new URL(page.url()).pathname.split("/").pop() ?? "";

    await page.goto(`/pages/${id}/edit`);
    await page.getByRole("button", { name: "保存" }).click();
    await page.locator("#summary").fill("要約だけ変えた");
    await page.keyboard.press("Escape");

    // ブラウザ標準の confirm ではなく、独自の AlertDialog が開く
    let nativeDialog = false;
    page.on("dialog", async (dialog) => {
      nativeDialog = true;
      await dialog.dismiss();
    });
    await page.getByRole("link", { name: "キャンセル" }).click();
    const leaveDialog = page.getByRole("alertdialog");
    await expect(leaveDialog).toBeVisible();
    await expect(leaveDialog).toContainText("保存していない変更");
    expect(nativeDialog).toBe(false);

    await leaveDialog.getByRole("button", { name: "編集を続ける" }).click();
    await expect(leaveDialog).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/pages/${id}/edit$`));

    // 「ページを離れる」を選ぶと遷移できる
    await page.getByRole("link", { name: "キャンセル" }).click();
    await expect(leaveDialog).toBeVisible();
    await leaveDialog.getByRole("button", { name: "ページを離れる" }).click();
    await page.waitForURL(new RegExp(`/pages/${id}$`));
    expect(nativeDialog).toBe(false);
  });

  test("Ctrl+S も保存ボタンと同じくダイアログを通り、ページ遷移せずに続けて編集・再保存できる", async ({ page }) => {
    await login(page);
    await page.goto("/pages/new");
    await page.locator("#title").fill("ショートカット保存ページ");
    await page.locator("#body").fill("最初の本文");

    // 1 回目の Ctrl+S でダイアログが開き、もう一度押すと保存する
    await page.locator("#body").focus();
    await page.keyboard.press("Control+s");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator("#summary").fill("初回保存");
    await page.keyboard.press("Control+s");
    await expect(page.getByText("ページ「ショートカット保存ページ」を作成しました。")).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/pages\/new$/);
    await expect(page.locator('input[type="hidden"][name="summary"]')).toHaveValue("");

    // 同じ画面から 2 回目の保存で更新でき、重複エラーにもならない
    await page.locator("#body").fill("2 回目の本文");
    await page.keyboard.press("Control+s");
    await dialog.getByRole("button", { name: "保存" }).click();
    await expect(page.getByText("ページを更新しました。")).toBeVisible();
    await expect(page).toHaveURL(/\/pages\/new$/);

    // 保存直後は未保存扱いにならず、離脱確認なしで保存済みページへ移れる
    await page.getByRole("link", { name: "キャンセル" }).click();
    await page.waitForURL(/\/pages\/\d+$/);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.getByText("2 回目の本文")).toBeVisible();
    const id = new URL(page.url()).pathname.split("/").pop() ?? "";

    // 編集画面でも複数回続けて保存できる（lockVersion も進む）。保存ボタンでも同じく画面に留まる
    await page.goto(`/pages/${id}/edit`);
    await page.locator("#body").fill("編集画面で 1 回目");
    await page.locator("#body").focus();
    await page.keyboard.press("Control+s");
    await page.keyboard.press("Control+s");
    await expect(page.getByText("ページを更新しました。")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/pages/${id}/edit$`));

    await page.locator("#body").fill("保存ボタンで確定");
    await savePage(page);
    await expect(page).toHaveURL(new RegExp(`/pages/${id}/edit$`));
    await page.getByRole("link", { name: "キャンセル" }).click();
    await page.waitForURL(new RegExp(`/pages/${id}$`));
    await expect(page.getByText("保存ボタンで確定")).toBeVisible();
  });

  test("入力欄で Enter を押しても保存やページ遷移しない", async ({ page }) => {
    await login(page);
    await page.goto("/pages/new");
    await page.locator("#title").fill("Enterでは保存しないページ");
    await page.locator("#tags").fill("テスト");
    for (const selector of ["#title", "#tags"]) {
      await page.locator(selector).focus();
      await page.keyboard.press("Enter");
    }
    // 保存ダイアログの入力欄でも、Enter だけでは保存しない
    await page.getByRole("button", { name: "保存" }).click();
    await page.locator("#position").fill("1");
    await page.locator("#summary").fill("メモ");
    for (const selector of ["#position", "#summary"]) {
      await page.locator(selector).focus();
      await page.keyboard.press("Enter");
    }

    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/pages\/new$/);
    await expect(page.getByText("Enterでは保存しないページを作成しました")).toBeHidden();
    await expect(page.getByRole("link", { name: "Enterでは保存しないページ" })).toHaveCount(0);
  });
});

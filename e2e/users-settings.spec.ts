import { expect, test } from "@playwright/test";
import { login } from "./auth";

test.describe("CSV ユーザー一括登録と設定画面の権限制御", () => {
  test("CSV で一般ユーザーを登録し、一般ユーザーでは設定タブが制限され、管理者は一般設定を保存できる", async ({ browser, page }) => {
    await login(page);
    const stamp = Date.now().toString(36);
    const generalEmail = `csv-user-${stamp}@example.com`;
    const initialPass = "initial-pass-123";
    const newPass = "changed-pass-456";

    // 1. 管理者として CSV から一般ユーザーを一括登録
    await page.goto("/users/import");
    const csv = `email,displayName,role,password\n${generalEmail},CSV 一般ユーザー,general,${initialPass}\n`;
    await page.locator("#file").setInputFiles({
      name: "users.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
    });
    await page.getByRole("button", { name: "登録", exact: true }).click();
    await page.waitForURL(/\/users$/);
    await expect(page.getByText("ユーザーを 1 人登録しました。")).toBeVisible();
    await expect(page.getByText(generalEmail)).toBeVisible();

    // 2. 登録した一般ユーザーで別コンテキストからログイン（初回パスワード変更を完了）
    const userContext = await browser.newContext();
    try {
      const userPage = await userContext.newPage();
      await userPage.goto("/login");
      await userPage.locator("#email").fill(generalEmail);
      await userPage.locator("#password").fill(initialPass);
      await userPage.getByRole("button", { name: "ログイン", exact: true }).click();
      await userPage.waitForURL(/\/account\/password/);

      await userPage.locator("#currentPassword").fill(initialPass);
      await userPage.locator("#password").fill(newPass);
      await userPage.locator("#passwordConfirmation").fill(newPass);
      await userPage.getByRole("button", { name: "変更する" }).click();
      await userPage.waitForURL(/\/account$/);

      // 一般ユーザーには「一般」「管理者」のタブ切り替えバーが出ない
      await expect(userPage.getByRole("navigation", { name: "設定の切り替え" })).toHaveCount(0);

      // 一般ユーザーが /settings へ直接アクセスすると /account へリダイレクトされる
      await userPage.goto("/settings");
      await expect(userPage).toHaveURL(/\/account$/);
    } finally {
      await userContext.close();
    }

    // 3. 管理者として一般設定（Wiki の説明）を保存し、ホーム画面に反映されることを確認する
    await page.goto("/settings");
    const description = `E2E 説明文-${stamp}`;
    await page.locator("#description").fill(description);
    await page.getByRole("button", { name: "設定を保存", exact: true }).click();
    await expect(page.getByText("設定を保存しました。")).toBeVisible();
    await expect(page.locator("#description")).toHaveValue(description);

    await page.goto("/");
    await expect(page.getByText(description)).toBeVisible();
  });
});

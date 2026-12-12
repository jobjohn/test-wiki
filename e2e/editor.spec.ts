import { expect, test, type Page } from "@playwright/test";

const EMAIL = "e2e@example.com";
const PASSWORD = "e2e-password-123";

/** ログインする（このファイルだけを実行したときは、初期設定も済ませる） */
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

test.describe("本文の見たまま編集", () => {
  // ログイン回数の制限（IP ごとに 3 分で 10 回）にかからないよう、1 回ログインしたページを使い回す
  test.describe.configure({ mode: "serial" });
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await login(page);
  });
  test.afterAll(async () => {
    await page.close();
  });

  test("太字やリンクは、改行しなくても閉じた時点で記号が隠れる", async () => {
    await page.goto("/pages/new");
    const body = page.locator("#body");
    await body.click();
    await page.keyboard.type("前 **太字** と [[ページ名]] 後");
    // カーソルは行末（飾りの外）にあるので、記号は見えず中身だけが残る
    await expect(body).toHaveText("前 太字 と ページ名 後");
    await expect(body.locator(".cm-lp-wikilink")).toHaveText("ページ名");
    await expect(page.locator('input[type="hidden"][name="body"]')).toHaveValue("前 **太字** と [[ページ名]] 後");

    // 飾りの内側にカーソルを戻すと、記号を出して編集できる
    for (let i = 0; i < "]] 後".length + 2; i++) await page.keyboard.press("ArrowLeft");
    await expect(body).toContainText("[[ページ名]]");
  });

  test("タグを追加・削除すると、本文先頭の front matter（tags: ...）が書き換わる", async () => {
    await page.goto("/pages/new");
    await page.locator("#body").click();
    await page.keyboard.type("本文");
    for (const name of ["hoge", "fuga", "piyo"]) {
      await page.locator("#tags").fill(name);
      await page.locator("#tags").press("Enter");
    }
    const hidden = page.locator('input[type="hidden"][name="body"]');
    await expect(hidden).toHaveValue("---\ntags: hoge fuga piyo\n---\n本文");
    // エディタでは見出しや区切り線ではなく、front matter として表示する
    await expect(page.locator(".cm-lp-frontmatter")).toHaveCount(3);
    await expect(page.locator(".cm-lp-h2")).toHaveCount(0);

    await page.getByRole("button", { name: "タグ「fuga」を外す" }).click();
    await expect(hidden).toHaveValue("---\ntags: hoge piyo\n---\n本文");
    // 本文の front matter を直接書き換えても、タグの表示に反映される
    await page.locator("#body").click();
    await page.keyboard.press("ControlOrMeta+Home");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await page.keyboard.type(" foo");
    await expect(page.getByRole("button", { name: "タグ「foo」を外す" })).toBeVisible();
  });

  test("リストの行で Tab を押すとネストし、Shift+Tab で戻る", async () => {
    await page.goto("/pages/new");
    await page.locator("#body").click();
    await page.keyboard.type("- 親");
    await page.keyboard.press("Enter");
    await page.keyboard.type("子");
    await page.keyboard.press("Tab");
    const hidden = page.locator('input[type="hidden"][name="body"]');
    await expect(hidden).toHaveValue("- 親\n  - 子");
    await page.keyboard.press("Shift+Tab");
    await expect(hidden).toHaveValue("- 親\n- 子");
    // フォーカスは本文に残る
    await expect(page.locator("#body")).toBeFocused();
  });

  test("タイトル欄の右のボタンで編集とプレビューを切り替える", async () => {
    await page.goto("/pages/new");
    await expect(page.locator("#title")).toHaveAttribute("placeholder", "新しいページ");
    await page.locator("#body").click();
    await page.keyboard.type("# 見出し");
    await page.getByRole("button", { name: "プレビュー" }).click();
    await expect(page.getByRole("button", { name: "プレビュー" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".markdown-body h1")).toHaveText("見出し");
    await page.getByRole("button", { name: "編集" }).click();
    await expect(page.locator("#body")).toBeVisible();
  });

  test("本文に画像を貼り付けると、アップロードして画像として表示する", async () => {
    await page.goto("/pages/new");
    const body = page.locator("#body");
    await body.click();
    // 1x1 の PNG を、スクリーンショットの貼り付けと同じく名前 image.png で 2 回続けて貼る
    await body.evaluate((el) => {
      const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
      for (let i = 0; i < 2; i++) {
        const data = new DataTransfer();
        data.items.add(new File([png], "image.png", { type: "image/png" }));
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }
    });
    const hidden = page.locator('input[type="hidden"][name="body"]');
    await expect(hidden).toHaveValue(/^!\[[^\]]*\]\([^)]+\)\n!\[[^\]]*\]\([^)]+\)\n$/);
    // カーソルのない行では画像そのものを表示する
    await page.locator("#title").click();
    await expect(page.locator(".cm-lp-image")).toHaveCount(2);
  });
});

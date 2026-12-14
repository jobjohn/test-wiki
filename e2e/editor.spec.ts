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

    // Cmd/Ctrl+B で太字にしてもサイドバーが開閉されない
    const sidebar = page.locator("[data-slot=sidebar]");
    const beforeState = await sidebar.getAttribute("data-state");
    await page.keyboard.press("ControlOrMeta+b");
    await expect(sidebar).toHaveAttribute("data-state", beforeState ?? "expanded");
  });

  test("タグを追加・削除すると、エディタ本文に生の front matter を出さずに送信値へ反映される", async () => {
    await page.goto("/pages/new");
    await page.locator("#body").click();
    await page.keyboard.type("本文");
    for (const name of ["hoge", "fuga", "piyo"]) {
      await page.locator("#tags").fill(name);
      await page.locator("#tags").press("Enter");
    }
    const hidden = page.locator('input[type="hidden"][name="body"]');
    await expect(hidden).toHaveValue("---\ntags:\n  - hoge\n  - fuga\n  - piyo\n---\n本文");
    // エディタ欄には生の front matter（--- / tags:）を出さず、本文だけを表示する
    await expect(page.locator("#body")).toHaveText("本文");
    await expect(page.locator(".cm-lp-frontmatter")).toHaveCount(0);

    await page.getByRole("button", { name: "タグ「fuga」を外す" }).click();
    await expect(hidden).toHaveValue("---\ntags:\n  - hoge\n  - piyo\n---\n本文");
    await expect(page.locator("#body")).toHaveText("本文");

    // 候補の一覧ボタンはなく、タグ入力欄をクリックすると候補と検索窓が自動で出る
    await expect(page.getByRole("button", { name: "タグを選択" })).toHaveCount(0);
    await page.locator("#tags").click();
    const searchBox = page.getByRole("textbox", { name: "タグ候補を検索" });
    await expect(searchBox).toBeVisible();
    await searchBox.fill("pi");
    await expect(page.getByRole("option", { name: "piyo" })).toBeVisible();
    await expect(page.getByRole("option", { name: "hoge" })).toHaveCount(0);
    await page.getByRole("option", { name: "piyo" }).click();
    await expect(hidden).toHaveValue("---\ntags:\n  - hoge\n---\n本文");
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

  test("タイトル・ファイル添付・ヒントが画面上部のヘッダ領域にまとまっている", async () => {
    await page.goto("/pages/new");
    await expect(page.locator("#title")).toHaveAttribute("placeholder", "新しいページ");

    // タイトル・ファイル添付・ヒントが本文より上のヘッダ領域にまとまっている
    const attachBox = (await page.getByText("ファイル添付").boundingBox())!;
    const bodyBox = (await page.locator("#body").boundingBox())!;
    expect(attachBox.y + attachBox.height).toBeLessThanOrEqual(bodyBox.y);
    await expect(page.getByRole("button", { name: "プレビュー" })).toHaveCount(0);

    // [i] ボタンで書き方のヒントを表示できる
    await page.getByRole("button", { name: "書き方のヒント" }).click();
    await expect(page.getByRole("tooltip")).toContainText("Ctrl/⌘ + S で保存");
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

    // 画像の行へカーソルを戻すと生の Markdown が現れて再編集できる
    await body.click();
    await page.keyboard.press("ControlOrMeta+Home");
    await expect(body).toContainText("![image.png](");
  });

  test("記事の閲覧画面からページ遷移せずにシームレスに編集・保存し、閲覧へ戻れる", async () => {
    await page.goto("/pages/new");
    await page.locator("#title").fill("シームレス編集テスト");
    await page.locator("#body").fill("# 見出し1\n\n元の本文\n\n## 見出し2\n\n内容\n\n## 見出し3\n\n末尾");
    await page.getByRole("button", { name: "保存" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
    await expect(page.getByText("ページ「シームレス編集テスト」を作成しました。")).toBeVisible();
    await page.getByRole("link", { name: "キャンセル" }).click();
    await page.waitForURL(/\/pages\/\d+$/);
    const viewUrl = page.url();

    // 閲覧画面で「編集」を押すと URL を変えずにそのままインライン編集へ切り替わる
    await expect(page.getByRole("heading", { level: 1, name: "シームレス編集テスト" })).toBeVisible();
    await page.getByRole("button", { name: "編集", exact: true }).click();
    await expect(page).toHaveURL(viewUrl);
    await expect(page.locator("#title")).toHaveValue("シームレス編集テスト");
    await expect(page.locator("#body")).toBeVisible();
    // 目次もそのまま残る
    await expect(page.getByRole("navigation", { name: "目次" })).toBeVisible();
    // 変更前は「閲覧に戻る」が出て、「保存」は出ない
    await expect(page.getByRole("button", { name: "閲覧に戻る" })).toBeVisible();
    await expect(page.getByRole("button", { name: "保存" })).toHaveCount(0);

    // 編集すると「保存」へ切り替わり、保存すると自動的に閲覧モードへ戻る
    await page.locator("#body").fill("# 見出し1\n\nインラインで更新した本文\n\n## 見出し2\n\n内容\n\n## 見出し3\n\n末尾");
    await expect(page.getByRole("button", { name: "保存" })).toBeVisible();
    await expect(page.getByRole("button", { name: "閲覧に戻る" })).toHaveCount(0);
    await page.getByRole("button", { name: "保存" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
    await expect(page.getByText("ページを更新しました。")).toBeVisible();
    await expect(page).toHaveURL(viewUrl);
    await expect(page.locator("article .markdown-body")).toContainText("インラインで更新した本文");
    await expect(page.getByRole("button", { name: "編集", exact: true })).toBeVisible();

    // 未保存の変更がある状態で別ページへ移ろうとすると独自ダイアログが出る
    await page.getByRole("button", { name: "編集", exact: true }).click();
    await page.locator("#body").fill("# 見出し1\n\n未保存の変更");
    await page.getByRole("link", { name: "ホーム", exact: true }).first().click();
    const alertDialog = page.getByRole("alertdialog");
    await expect(alertDialog).toBeVisible();
    await alertDialog.getByRole("button", { name: "編集を続ける" }).click();
    await expect(alertDialog).toBeHidden();
    await expect(page).toHaveURL(viewUrl);

    // 未保存の変更がある状態から「キャンセル」→確認ダイアログで破棄して閲覧に戻れる
    await page.getByRole("button", { name: "キャンセル", exact: true }).click();
    await expect(alertDialog).toBeVisible();
    await alertDialog.getByRole("button", { name: "閲覧に戻る" }).click();
    await expect(alertDialog).toBeHidden();
    await expect(page.getByRole("button", { name: "編集", exact: true })).toBeVisible();
    await expect(page.locator("article .markdown-body")).toContainText("インラインで更新した本文");
  });
});

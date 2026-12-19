import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { login } from "./auth";

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.evaluate(async (nextTheme) => {
    document.documentElement.dataset.theme = nextTheme;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
  }, theme);
}

async function expectNoA11yViolations(page: Page, contextLabel: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const summary = violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => `${n.target.join(" ")} — ${n.failureSummary?.split("\n").pop()?.trim()}`).join("\n  ")}`,
  );
  expect(summary, `${contextLabel} (${page.url()})`).toEqual([]);
}

async function createProject(page: Page, name: string, key: string, description = "") {
  await page.goto("/boards");
  await page.getByRole("button", { name: "プロジェクトを作成" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "プロジェクト名", exact: true }).fill(name);
  await dialog.getByRole("textbox", { name: "プロジェクトキー", exact: true }).fill(key);
  if (description) await dialog.getByRole("textbox", { name: "説明", exact: true }).fill(description);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(/\/boards\/projects\/\d+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  return page.url();
}

test("プロジェクト・ボード・連番カードを編集し、ドラッグとメニューで移動できる", async ({ page }) => {
  await login(page);
  const projectUrl = await createProject(page, "開発プロジェクト", "dev", "機能開発のタスク");
  await expect(page.getByText("DEV", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "プロジェクトを編集" }).click();
  const editDialog = page.getByRole("dialog");
  await editDialog.getByRole("textbox", { name: "プロジェクト名", exact: true }).fill("更新プロジェクト");
  await editDialog.getByRole("textbox", { name: "プロジェクトキー", exact: true }).fill("ops");
  await editDialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("heading", { name: "更新プロジェクト" })).toBeVisible();
  await expect(page.getByText("OPS", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "ボードを作成" }).click();
  await page.getByRole("textbox", { name: "ボード名", exact: true }).fill("作業計画");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("heading", { name: "作業計画" })).toBeVisible();

  await page.getByRole("button", { name: "ボード名を変更" }).click();
  await page.getByRole("textbox", { name: "ボード名", exact: true }).fill("更新した作業計画");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("heading", { name: "更新した作業計画" })).toBeVisible();

  const todo = page.getByRole("region", { name: /未着手/ });
  const doing = page.getByRole("region", { name: /進行中/ });
  const done = page.getByRole("region", { name: /完了/ });
  await todo.getByRole("button", { name: "カードを追加" }).click();
  await page.getByRole("textbox", { name: "タイトル", exact: true }).fill("レビュー");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(todo.getByText("OPS-1", { exact: true })).toBeVisible();

  await todo.getByRole("button", { name: "カードを編集" }).click();
  await page.getByRole("textbox", { name: "説明", exact: true }).fill("確認する");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(todo.getByText("確認する")).toBeVisible();

  await todo.getByRole("heading", { name: "レビュー" }).dragTo(doing.getByRole("heading", { name: /進行中/ }), { timeout: 5000 });
  await expect(doing.getByRole("heading", { name: "レビュー" })).toBeVisible();
  await doing.getByRole("button", { name: "移動", exact: true }).click();
  await page.getByRole("menuitem", { name: "完了へ移動" }).press("Enter");
  await expect(done.getByRole("heading", { name: "レビュー" })).toBeVisible();
  await page.reload();
  await expect(done.getByRole("heading", { name: "レビュー" })).toBeVisible();
  await expect(done.getByText("OPS-1", { exact: true })).toBeVisible();

  // カード削除後は次の番号（OPS-2）から採番され、再利用されない
  await done.getByRole("button", { name: "カードを削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(done.getByRole("heading", { name: "レビュー" })).toHaveCount(0);

  await todo.getByRole("button", { name: "カードを追加" }).click();
  await page.getByRole("textbox", { name: "タイトル", exact: true }).fill("次タスク");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(todo.getByText("OPS-2", { exact: true })).toBeVisible();

  // 別ボードを作成してもプロジェクト内で連番が継続する
  await page.goto(projectUrl);
  await page.getByRole("button", { name: "ボードを作成" }).click();
  await page.getByRole("textbox", { name: "ボード名", exact: true }).fill("別ボード");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("heading", { name: "別ボード" })).toBeVisible();

  await todo.getByRole("button", { name: "カードを追加" }).click();
  await page.getByRole("textbox", { name: "タイトル", exact: true }).fill("別ボードのタスク");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(todo.getByText("OPS-3", { exact: true })).toBeVisible();

  // 後始末（別ボード → 最初のボード → プロジェクト）
  await todo.getByRole("button", { name: "カードを削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await page.getByRole("button", { name: "ボードを削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page).toHaveURL(projectUrl);
  await expect(page.getByRole("link", { name: /別ボード/ })).toHaveCount(0);

  await page.getByRole("link", { name: /更新した作業計画/ }).click();
  await todo.getByRole("button", { name: "カードを削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await page.getByRole("button", { name: "ボードを削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page).toHaveURL(projectUrl);

  await page.getByRole("button", { name: "プロジェクトを削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page).toHaveURL(/\/boards$/);
  await expect(page.getByRole("link", { name: "更新プロジェクト" })).toHaveCount(0);
});

test("一覧サマリー・No絞り込み・ライト/ダークのアクセシビリティを満たす", async ({ page }) => {
  await login(page);
  const projectUrl = await createProject(page, "UI検証プロジェクト", "ui", "デザインとアクセシビリティの確認");

  await page.getByRole("button", { name: "ボードを作成" }).click();
  await page.getByRole("textbox", { name: "ボード名", exact: true }).fill("UI検証ボード");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(/\/boards\/\d+$/);
  const boardUrl = page.url();

  const todo = page.getByRole("region", { name: /未着手/ });
  const doing = page.getByRole("region", { name: /進行中/ });
  const done = page.getByRole("region", { name: /完了/ });

  await todo.getByRole("button", { name: "カードを追加" }).click();
  await page.getByRole("textbox", { name: "タイトル", exact: true }).fill("期限切れタスク");
  await page.getByRole("textbox", { name: "説明", exact: true }).fill("優先対応");
  await page.getByLabel("期限").fill("2020-01-01");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(todo.getByText("UI-1", { exact: true })).toBeVisible();

  await doing.getByRole("button", { name: "カードを追加" }).click();
  await page.getByRole("textbox", { name: "タイトル", exact: true }).fill("進行中タスク");
  await page.getByRole("dialog").getByLabel("担当者").selectOption({ index: 1 });
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(doing.getByText("UI-2", { exact: true })).toBeVisible();

  await done.getByRole("button", { name: "カードを追加" }).click();
  await page.getByRole("textbox", { name: "タイトル", exact: true }).fill("完了済みタスク");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(done.getByText("UI-3", { exact: true })).toBeVisible();

  // タスク No での検索と担当者絞り込み
  await page.getByRole("searchbox", { name: "カードを検索" }).fill("UI-1");
  await expect(todo.getByRole("heading", { name: "期限切れタスク" })).toBeVisible();
  await expect(doing.getByRole("heading", { name: "進行中タスク" })).toHaveCount(0);
  await page.getByRole("button", { name: "クリア" }).click();
  await expect(doing.getByRole("heading", { name: "進行中タスク" })).toBeVisible();

  await page.getByRole("combobox", { name: "担当者で絞り込み" }).selectOption("unassigned");
  await expect(todo.getByRole("heading", { name: "期限切れタスク" })).toBeVisible();
  await expect(doing.getByRole("heading", { name: "進行中タスク" })).toHaveCount(0);
  await page.getByRole("button", { name: "クリア" }).click();

  // ライト・ダークのアクセシビリティ（ボード詳細・プロジェクト詳細・一覧）
  await setTheme(page, "light");
  await expectNoA11yViolations(page, "board detail light");
  await setTheme(page, "dark");
  await expectNoA11yViolations(page, "board detail dark");

  await page.goto(projectUrl);
  const projectBoardCard = page.getByRole("link", { name: /UI検証ボード/ });
  await expect(projectBoardCard).toContainText("完了 1 / 3 件");
  await expect(projectBoardCard).toContainText("33%");
  await setTheme(page, "light");
  await expectNoA11yViolations(page, "project detail light");
  await setTheme(page, "dark");
  await expectNoA11yViolations(page, "project detail dark");

  await page.goto("/boards");
  await expect(page.getByRole("heading", { name: "UI検証プロジェクト" })).toBeVisible();
  await expect(page.getByRole("link", { name: /UI検証ボード/ })).toContainText("完了 1 / 3 件");
  await setTheme(page, "light");
  await expectNoA11yViolations(page, "boards list light");
  await setTheme(page, "dark");
  await expectNoA11yViolations(page, "boards list dark");

  // 後始末
  await page.goto(boardUrl);
  for (const title of ["期限切れタスク", "進行中タスク", "完了済みタスク"]) {
    const item = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title }) });
    await item.getByRole("button", { name: "カードを削除" }).click();
    await page.getByRole("button", { name: "削除する" }).click();
    await expect(page.getByRole("heading", { name: title })).toHaveCount(0);
  }
  await page.getByRole("button", { name: "ボードを削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page).toHaveURL(projectUrl);
  await page.getByRole("button", { name: "プロジェクトを削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page).toHaveURL(/\/boards$/);
});

test("Wikiを公開してもゲストにはプロジェクトとボードを公開しない", async ({ page, browser }) => {
  await login(page);
  const projectUrl = await createProject(page, "社内プロジェクト", "sec");
  await page.getByRole("button", { name: "ボードを作成" }).click();
  await page.getByRole("textbox", { name: "ボード名", exact: true }).fill("社内のボード");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("heading", { name: "社内のボード" })).toBeVisible();
  const boardUrl = page.url();

  await page.goto("/settings");
  const publicRead = page.locator("#publicRead");
  const wasPublic = (await publicRead.getAttribute("aria-checked")) === "true";
  const save = page.getByRole("button", { name: "設定を保存" });
  if (!wasPublic) await publicRead.click();
  await save.click();
  await expect(page.getByText("設定を保存しました。", { exact: true })).toBeVisible();
  const guest = await browser.newPage();
  try {
    await guest.goto(new URL("/", boardUrl).href);
    await expect(guest).toHaveURL(new URL("/", boardUrl).href);
    await expect(guest.getByRole("link", { name: "タスクボード", exact: true })).toHaveCount(0);
    for (const url of [new URL("/boards", boardUrl).href, projectUrl, boardUrl]) {
      await guest.goto(url);
      await expect(guest).toHaveURL(/\/login(?:\?|$)/);
      await expect(guest.getByText("社内プロジェクト", { exact: true })).toHaveCount(0);
      await expect(guest.getByText("社内のボード", { exact: true })).toHaveCount(0);
    }
  } finally {
    await guest.close();
    if (!wasPublic) {
      await publicRead.click();
      await save.click();
      await expect(page.getByText("設定を保存しました。", { exact: true })).toBeVisible();
    }
  }
});

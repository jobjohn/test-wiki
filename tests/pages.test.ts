import { describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { StaleError, ValidationError } from "@/lib/errors";
import { createFolder } from "@/lib/folders";
import {
  backlinksFor,
  createPage,
  deletePage,
  findPageByTitle,
  findTagByName,
  getPage,
  getRevision,
  latestRevision,
  listRevisions,
  listTagNames,
  listTagsByRootFolder,
  listTagsWithCounts,
  nextVersion,
  pagesForTagInRootFolder,
  restoreDescription,
  restoreRevision,
  restoreScope,
  searchPages,
  tagGraph,
  tagGraphsByRootFolder,
  tagList,
  updatePage,
  type PageInput,
} from "@/lib/pages";
import { createUser } from "@/lib/users";
import { renameWikiLinks } from "@/lib/wikilinks";

const input = (overrides: Partial<PageInput> = {}): PageInput => ({
  title: "無題",
  body: "",
  folderId: null,
  position: 0,
  tags: "",
  userId: null,
  ...overrides,
});

describe("ページと履歴", () => {
  it("作成時と本文・タイトル・タグ・フォルダの変更時に版を記録し、表示順だけの変更では記録しない", () => {
    getDb();
    const userId = createUser({ email: "author@example.com", displayName: "編集 太郎", role: "general", password: "password123" });
    const id = createPage(input({ title: "履歴テスト", body: "one", summary: "作成", userId }));
    expect(listRevisions(id).map((r) => r.number)).toEqual([1]);

    let page = getPage(id)!;
    updatePage(id, input({ title: "履歴テスト", body: "two", summary: "更新", userId }), page.lockVersion);
    expect(listRevisions(id).map((r) => r.number)).toEqual([2, 1]);
    expect(latestRevision(id)).toMatchObject({ summary: "更新", userName: "編集 太郎" });

    page = getPage(id)!;
    updatePage(id, input({ title: "履歴テスト", body: "two", position: 5, userId }), page.lockVersion);
    expect(listRevisions(id)).toHaveLength(2);
    expect(getPage(id)?.position).toBe(5);

    const folder = createFolder({ name: "版のフォルダ", parentId: null, position: 0 });
    updatePage(id, input({ title: "履歴テスト", body: "two", position: 5, tags: "b, A", userId }), getPage(id)!.lockVersion);
    expect(latestRevision(id)).toMatchObject({ number: 3, tags: "A, b", folderId: null });
    updatePage(id, input({ title: "履歴テスト", body: "two", position: 5, tags: "A, b", folderId: folder, userId }), getPage(id)!.lockVersion);
    expect(latestRevision(id)).toMatchObject({ number: 4, tags: "A, b", folderId: folder });
    // タグの並びだけ違っても同じタグなら記録しない
    updatePage(id, input({ title: "履歴テスト", body: "two", position: 5, tags: "b, a", folderId: folder, userId }), getPage(id)!.lockVersion);
    expect(listRevisions(id)).toHaveLength(4);
  });

  it("版番号は 0.1.0 から始まり、保存時に選んだ上げ方（既定はパッチ）で上がる", () => {
    expect(nextVersion(undefined)).toBe("0.1.0");
    expect(nextVersion("1.2.3")).toBe("1.2.4");
    expect(nextVersion("1.2.3", "minor")).toBe("1.3.0");
    expect(nextVersion("1.2.3", "major")).toBe("2.0.0");

    const id = createPage(input({ title: "版番号", body: "1" }));
    const save = (body: string, bump?: PageInput["bump"]) => updatePage(id, input({ title: "版番号", body, bump }), getPage(id)!.lockVersion);
    save("2");
    save("3", "minor");
    save("4", "major");
    save("5");
    expect(listRevisions(id).map((r) => r.version)).toEqual(["1.0.1", "1.0.0", "0.2.0", "0.1.1", "0.1.0"]);
  });

  it("改行コードを LF にそろえる", () => {
    const id = createPage(input({ title: "改行", body: "a\r\nb\rc" }));
    expect(getPage(id)?.body).toBe("a\nb\nc");
  });

  it("タイトルは大文字小文字・全角半角を区別せず一意", () => {
    createPage(input({ title: "Guide Page" }));
    expect(() => createPage(input({ title: "guide  page" }))).toThrow(/同じタイトル/);
    expect(() => createPage(input({ title: "ＧＵＩＤＥ　ＰＡＧＥ" }))).toThrow(/同じタイトル/);
    expect(findPageByTitle("GUIDE PAGE")?.title).toBe("Guide Page");
  });

  it("一意インデックスでの衝突（検証をすり抜けた別プロセスとの競合）も検証エラーとして返す", () => {
    createPage(input({ title: "競合タイトル" }));
    const id = createPage(input({ title: "別タイトル" }));
    const db = getDb();
    const original = db.prepare.bind(db);
    // 別プロセスが検証の後に同じタイトルで保存した状況を再現するため、
    // 検証の SELECT だけを「衝突なし」に見せかけ、INSERT・UPDATE は本物の一意インデックスにぶつける
    const spy = vi.spyOn(db, "prepare").mockImplementation((sql: string) =>
      sql === "SELECT id FROM pages WHERE title_key = ?" ? original("SELECT NULL AS id WHERE ? IS NULL") : original(sql),
    );
    try {
      let caught: unknown;
      try {
        updatePage(id, input({ title: "競合タイトル" }), getPage(id)!.lockVersion);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ValidationError);
      expect((caught as ValidationError).messages).toEqual(["同じタイトルのページが既にあります"]);
      expect(() => createPage(input({ title: "競合タイトル" }))).toThrow(ValidationError);
    } finally {
      spy.mockRestore();
    }
    expect(getPage(id)!.title).toBe("別タイトル");
  });

  it("入力を検証する", () => {
    expect(() => createPage(input({ title: "  " }))).toThrow(ValidationError);
    expect(() => createPage(input({ title: "x".repeat(201) }))).toThrow(ValidationError);
    expect(() => createPage(input({ title: "存在しないフォルダ", folderId: 99999 }))).toThrow(/フォルダが存在しません/);
  });

  it("古い lock_version での更新は競合として拒否する", () => {
    const id = createPage(input({ title: "競合", body: "base" }));
    const stale = getPage(id)!.lockVersion;
    updatePage(id, input({ title: "競合", body: "someone else" }), stale);
    expect(() => updatePage(id, input({ title: "競合", body: "mine" }), stale)).toThrow(StaleError);
    expect(getPage(id)?.body).toBe("someone else");
  });

  it("過去の版に戻すと新しい版として保存される", () => {
    const id = createPage(input({ title: "復元", body: "v1" }));
    updatePage(id, input({ title: "復元", body: "v2" }), getPage(id)!.lockVersion);
    restoreRevision(id, 1, null);
    expect(getPage(id)?.body).toBe("v1");
    expect(latestRevision(id)).toMatchObject({ number: 3, version: "0.1.2", summary: "v0.1.0 に復元" });
    expect(getRevision(id, 2)?.body).toBe("v2");
  });

  it("版に記録したタグとフォルダも戻す", () => {
    const folder = createFolder({ name: "復元元フォルダ", parentId: null, position: 0 });
    const id = createPage(input({ title: "タグ復元", body: "v1", tags: "古いタグ", folderId: folder }));
    updatePage(id, input({ title: "タグ復元", body: "v2", tags: "新しいタグ" }), getPage(id)!.lockVersion);
    expect(restoreScope(getRevision(id, 1)!)).toBe("full");
    restoreRevision(id, 1, null);
    expect(getPage(id)).toMatchObject({ body: "---\ntags:\n  - 古いタグ\n---\nv1", folderId: folder });
    expect(tagList(id)).toBe("古いタグ");
    expect(latestRevision(id)).toMatchObject({ number: 3, tags: "古いタグ", folderId: folder });
  });

  it("記録したフォルダが消えていれば、フォルダは今のままでタイトル・本文・タグを戻す", () => {
    const folder = createFolder({ name: "消えるフォルダ", parentId: null, position: 0 });
    const id = createPage(input({ title: "フォルダ消失", body: "v1", tags: "t1", folderId: folder }));
    updatePage(id, input({ title: "フォルダ消失", body: "v2", tags: "t2" }), getPage(id)!.lockVersion);
    getDb().prepare("DELETE FROM folders WHERE id = ?").run(folder);
    expect(restoreScope(getRevision(id, 1)!)).toBe("folderMissing");
    restoreRevision(id, 1, null);
    expect(getPage(id)).toMatchObject({ body: "---\ntags:\n  - t1\n---\nv1", folderId: null });
    expect(tagList(id)).toBe("t1");
  });

  it("タグとフォルダを記録する前の古い版は、タイトルと本文だけを戻す", () => {
    const folder = createFolder({ name: "今のフォルダ", parentId: null, position: 0 });
    const id = createPage(input({ title: "古い版", body: "v1", tags: "昔のタグ" }));
    updatePage(id, input({ title: "古い版（改）", body: "v2", tags: "今のタグ", folderId: folder }), getPage(id)!.lockVersion);
    // マイグレーション前に作られた版を再現する
    getDb().prepare("UPDATE revisions SET tags = NULL, folder_id = NULL WHERE page_id = ? AND number = 1").run(id);
    expect(getRevision(id, 1)).toMatchObject({ tags: null, folderId: null });
    expect(restoreScope(getRevision(id, 1)!)).toBe("titleAndBody");
    expect(restoreDescription("titleAndBody")).toMatch(/タイトルと本文だけ/);
    restoreRevision(id, 1, null);
    // タグは今のまま（本文の front matter も今のタグに合わせる）
    expect(getPage(id)).toMatchObject({ title: "古い版", body: "---\ntags:\n  - 今のタグ\n---\nv1", folderId: folder });
    expect(tagList(id)).toBe("今のタグ");
  });

  it("削除すると履歴も消え、使われなくなったタグも消える", () => {
    const id = createPage(input({ title: "削除対象", tags: "消えるタグ" }));
    expect(findTagByName("消えるタグ")).toBeDefined();
    deletePage(id);
    expect(getPage(id)).toBeUndefined();
    expect(listRevisions(id)).toEqual([]);
    expect(findTagByName("消えるタグ")).toBeUndefined();
  });
});

describe("タグ", () => {
  it("カンマ・読点・空白区切りで、大文字小文字を区別せず再利用する", () => {
    const id = createPage(input({ title: "タグ付き", tags: "Ruby, rails　手順書、ruby a/b" }));
    expect(tagList(id).split(", ").sort()).toEqual(["Ruby", "a/b", "rails", "手順書"].sort());
    const other = createPage(input({ title: "別のページ", tags: "RUBY" }));
    expect(findTagByName("ruby")?.name).toBe("Ruby");
    expect(tagList(other)).toBe("Ruby");
    expect(listTagNames()).toContain("手順書");
    expect(listTagsWithCounts().find((t) => t.name === "Ruby")?.count).toBe(2);
  });

  it("更新でタグを付け替えられる", () => {
    const id = createPage(input({ title: "付け替え", tags: "a1, b1" }));
    updatePage(id, input({ title: "付け替え", tags: "b1, c1" }), getPage(id)!.lockVersion);
    expect(tagList(id)).toBe("b1, c1");
  });
});

describe("検索とリンク", () => {
  it("空白区切りの全キーワードをタイトルか本文から探す（% や _ は文字として扱う）", () => {
    createPage(input({ title: "Docker 手順", body: "compose で起動" }));
    createPage(input({ title: "Other", body: "docker だけ" }));
    createPage(input({ title: "割合", body: "達成率は 100% です_" }));

    expect(searchPages("docker compose", 10, 0).pages.map((p) => p.title)).toEqual(["Docker 手順"]);
    expect(searchPages("DOCKER", 10, 0).total).toBe(2);
    expect(searchPages("100%", 10, 0).pages.map((p) => p.title)).toEqual(["割合"]);
    expect(searchPages("%", 10, 0).total).toBe(1);
    expect(searchPages("Docker", 10, 0).pages[0].title).toBe("Docker 手順");
  });

  it("このページへ [[リンク]] しているページを探す（コード内は除く）", () => {
    const target = createPage(input({ title: "リンク先" }));
    createPage(input({ title: "リンク元", body: "詳しくは [[リンク先]] を参照" }));
    createPage(input({ title: "別名リンク", body: "[[リンク先|こちら]]" }));
    createPage(input({ title: "コード内", body: "`[[リンク先]]`" }));
    createPage(input({ title: "無関係", body: "[[リンク先2]]" }));
    expect(backlinksFor(getPage(target)!).map((p) => p.title)).toEqual(["リンク元", "別名リンク"].sort((a, b) => a.localeCompare(b, "ja")));
  });

  it("フォルダに入れられる", () => {
    const folder = createFolder({ name: "ページ用", parentId: null, position: 0 });
    const id = createPage(input({ title: "フォルダ内", folderId: folder }));
    expect(getPage(id)?.folderId).toBe(folder);
  });
});

describe("改名とリンクの書き換え", () => {
  it("[[旧名]] を keyOf と同じ規則で照合し、表示名とコード内はそのまま残す", () => {
    const body = "[[Old  Name]] [[ｏｌｄ name|こちら]] [[old name2]] `[[old name]]`\n```\n[[old name]]\n```\n[[ old name ]]";
    expect(renameWikiLinks(body, "Old Name", "新しい名前")).toBe(
      "[[新しい名前]] [[新しい名前|こちら]] [[old name2]] `[[old name]]`\n```\n[[old name]]\n```\n[[新しい名前]]",
    );
    // Wiki リンクで書けないタイトルには書き換えない
    expect(renameWikiLinks("[[old name]]", "old name", "a|b")).toBe("[[old name]]");
  });

  it("改名すると他のページのリンクを同じトランザクションで書き換え、版とリンクの索引も更新する", () => {
    const userId = createUser({ email: "renamer@example.com", displayName: "改名 花子", role: "general", password: "password123" });
    const target = createPage(input({ title: "改名前" }));
    const source = createPage(input({ title: "改名リンク元", body: "[[改名前]] と [[改名前|別名]]", tags: "残るタグ" }));
    const untouched = createPage(input({ title: "改名無関係", body: "[[改名前2]]" }));
    const sourceLock = getPage(source)!.lockVersion;

    const result = updatePage(target, input({ title: "改名後", userId }), getPage(target)!.lockVersion);
    expect(result).toEqual({ relinkedPages: 1 });
    expect(getPage(source)!.body).toBe("---\ntags:\n  - 残るタグ\n---\n[[改名後]] と [[改名後|別名]]");
    expect(getPage(source)!.lockVersion).toBe(sourceLock + 1);
    expect(tagList(source)).toBe("残るタグ");
    expect(latestRevision(source)).toMatchObject({ number: 2, userName: "改名 花子", summary: "「改名前」→「改名後」の改名に合わせてリンクを更新" });
    expect(backlinksFor(getPage(target)!).map((p) => p.title)).toEqual(["改名リンク元"]);
    expect(getPage(untouched)!.body).toBe("[[改名前2]]");
    expect(listRevisions(untouched)).toHaveLength(1);

    // 大文字小文字だけの変更はリンクが切れないので書き換えない
    const latin = createPage(input({ title: "Case Page" }));
    const linker = createPage(input({ title: "Case Linker", body: "[[case page]]" }));
    expect(updatePage(latin, input({ title: "CASE PAGE" }), getPage(latin)!.lockVersion)).toEqual({ relinkedPages: 0 });
    expect(getPage(linker)!.body).toBe("[[case page]]");
  });

  it("リンク元の書き換えに失敗すると改名ごと取り消す", () => {
    const target = createPage(input({ title: "取り消し前" }));
    const source = createPage(input({ title: "取り消しリンク元", body: "[[取り消し前]]" }));
    getDb().exec(
      `CREATE TEMP TRIGGER fail_relink BEFORE UPDATE OF body ON pages WHEN new.id = ${source} BEGIN SELECT RAISE(ABORT, 'boom'); END`,
    );
    try {
      expect(() => updatePage(target, input({ title: "取り消し後" }), getPage(target)!.lockVersion)).toThrow(/boom/);
    } finally {
      getDb().exec("DROP TRIGGER fail_relink");
    }
    expect(getPage(target)!.title).toBe("取り消し前");
    expect(getPage(source)!.body).toBe("[[取り消し前]]");
  });

  it("改名時に自身の本文内にある自己リンクも新しいタイトルへ書き換える", () => {
    const id = createPage(input({ title: "自己リンク旧", body: "詳しくは [[自己リンク旧]] または [[自己リンク旧|ここ]]" }));
    const res = updatePage(id, input({ title: "自己リンク新", body: getPage(id)!.body }), getPage(id)!.lockVersion);
    expect(res).toEqual({ relinkedPages: 0 });
    expect(getPage(id)!.body).toBe("詳しくは [[自己リンク新]] または [[自己リンク新|ここ]]");
  });
});

describe("タグのグラフ", () => {
  it("ページとタグを点に、タグ付けと Wiki リンクを線にする", () => {
    const a = createPage(input({ title: "グラフA", body: "[[グラフB]] と [[存在しないページ]] と [[グラフA]]", tags: "グラフ用" }));
    const b = createPage(input({ title: "グラフB", body: "" }));
    const tag = findTagByName("グラフ用")!;
    const { nodes, links } = tagGraph();
    expect(nodes).toContainEqual({ id: `p${a}`, label: "グラフA", kind: "page", href: `/pages/${a}` });
    expect(nodes).toContainEqual({ id: `t${tag.id}`, label: "#グラフ用", kind: "tag", href: "/tags/%E3%82%B0%E3%83%A9%E3%83%95%E7%94%A8" });
    expect(links).toContainEqual([`p${a}`, `t${tag.id}`]);
    expect(links).toContainEqual([`p${a}`, `p${b}`]);
    // 存在しないページと自分自身へのリンクは線にしない
    expect(links.filter(([s]) => s === `p${a}`)).toHaveLength(2);
  });

  it("ルートフォルダ単位でタグ一覧・グラフ・ページ絞り込みをまとめる（サブフォルダはルートフォルダへ集約）", () => {
    const rootA = createFolder({ name: "ルートA", parentId: null, position: 1 });
    const subA = createFolder({ name: "サブA", parentId: rootA, position: 0 });
    const rootB = createFolder({ name: "ルートB", parentId: null, position: 2 });

    const pA1 = createPage(input({ title: "A直下", folderId: rootA, body: "[[Aサブ]]", tags: "共通, A専用" }));
    const pA2 = createPage(input({ title: "Aサブ", folderId: subA, body: "[[B直下]]", tags: "共通" }));
    const pB1 = createPage(input({ title: "B直下", folderId: rootB, body: "", tags: "共通, B専用" }));
    const pRoot = createPage(input({ title: "フォルダなし", folderId: null, body: "", tags: "直下タグ" }));

    const grouped = listTagsByRootFolder();
    const gA = grouped.find((g) => g.folderId === rootA);
    const gB = grouped.find((g) => g.folderId === rootB);
    const gRoot = grouped.find((g) => g.folderId === null);
    expect(gA?.folderName).toBe("ルートA");
    expect(gA?.tags.map((t) => [t.name, t.count])).toEqual([
      ["A専用", 1],
      ["共通", 2],
    ]);
    expect(gB?.tags.map((t) => [t.name, t.count])).toEqual([
      ["B専用", 1],
      ["共通", 1],
    ]);
    expect(gRoot?.folderName).toBe("ルート直下");
    expect(gRoot?.tags.map((t) => [t.name, t.count])).toContainEqual(["直下タグ", 1]);

    // グラフもルートフォルダ配下のページ・タグ・リンクだけに分離される
    const graphs = tagGraphsByRootFolder();
    const graphA = graphs.find((g) => g.folderId === rootA)!;
    const nodeIdsA = graphA.graph.nodes.map((n) => n.id);
    expect(nodeIdsA).toContain(`p${pA1}`);
    expect(nodeIdsA).toContain(`p${pA2}`);
    expect(nodeIdsA).not.toContain(`p${pB1}`);
    expect(nodeIdsA).not.toContain(`p${pRoot}`);
    expect(graphA.graph.links).toContainEqual([`p${pA1}`, `p${pA2}`]);
    expect(graphA.graph.links).not.toContainEqual([`p${pA2}`, `p${pB1}`]);

    // ルートフォルダ単位のタグ絞り込み
    const sharedTag = findTagByName("共通")!;
    expect(pagesForTagInRootFolder(sharedTag.id, rootA).map((p) => p.title)).toEqual(["Aサブ", "A直下"]);
    expect(pagesForTagInRootFolder(sharedTag.id, rootB).map((p) => p.title)).toEqual(["B直下"]);
    expect(pagesForTagInRootFolder(findTagByName("直下タグ")!.id, null).map((p) => p.title)).toEqual(["フォルダなし"]);
  });
});

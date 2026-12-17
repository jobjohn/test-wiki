import { all, get, getDb, run, transaction } from "./db";
import { NotFoundError, StaleError, ValidationError } from "./errors";
import { listFolders, selfAndDescendantIds } from "./folders";
import { escapeLike, keyOf, normalizeBody, now, parseTagList, squish } from "./text";
import { frontMatterTags, hasLegacyFrontMatterTags, setFrontMatterTags, tagHref } from "./front-matter";
import { writePageExternalLinks } from "./page-external-links";
import { writePageLinks } from "./page-links";
import { renameWikiLinks } from "./wikilinks";

export const TITLE_MAX_LENGTH = 200;

export interface Page {
  id: number;
  title: string;
  body: string;
  folderId: number | null;
  position: number;
  lockVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface Tag {
  id: number;
  name: string;
}

export type RevisionSource = "mcp" | null;

export const VERSION_BUMPS = ["patch", "minor", "major"] as const;
export type VersionBump = (typeof VERSION_BUMPS)[number];

/** 次の版番号（major.minor.patch）。最初の版は 0.1.0 */
export function nextVersion(previous: string | undefined, bump: VersionBump = "patch"): string {
  if (!previous) return "0.1.0";
  const [major, minor, patch] = previous.split(".").map(Number);
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export interface Revision {
  id: number;
  pageId: number;
  /** 通し番号（URL に使う） */
  number: number;
  /** 表示用の版番号（major.minor.patch） */
  version: string;
  title: string;
  body: string;
  summary: string | null;
  /** 書き込み元。null は画面、"mcp" は MCP 経由 */
  source: RevisionSource;
  /** この版のタグ（", " 区切り）。null はタグとフォルダを記録する前の古い版 */
  tags: string | null;
  /** この版のフォルダ（tags が null の版では意味を持たない） */
  folderId: number | null;
  createdAt: string;
  userId: number | null;
  userName: string | null;
}

interface PageRow {
  id: number;
  title: string;
  body: string;
  folder_id: number | null;
  position: number;
  lock_version: number;
  created_at: string;
  updated_at: string;
}

const mapPage = (row: PageRow): Page => ({
  id: row.id,
  title: row.title,
  body: row.body,
  folderId: row.folder_id,
  position: row.position,
  lockVersion: row.lock_version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const getPage = (id: number): Page | undefined => {
  const row = get<PageRow>("SELECT * FROM pages WHERE id = ?", id);
  return row && mapPage(row);
};

export const findPageByTitle = (title: string): Page | undefined => {
  const row = get<PageRow>("SELECT * FROM pages WHERE title_key = ?", keyOf(title));
  return row && mapPage(row);
};

export const countPages = (): number => get<{ n: number }>("SELECT COUNT(*) AS n FROM pages")!.n;

export const listRecentPages = (limit: number): Page[] =>
  all<PageRow>("SELECT * FROM pages ORDER BY updated_at DESC, id DESC LIMIT ?", limit).map(mapPage);

export const listPagesInFolder = (folderId: number | null): Page[] =>
  all<PageRow>(
    folderId === null
      ? "SELECT * FROM pages WHERE folder_id IS NULL ORDER BY position, title_key"
      : "SELECT * FROM pages WHERE folder_id = ? ORDER BY position, title_key",
    ...(folderId === null ? [] : [folderId]),
  ).map(mapPage);

/** サイドバー用: 全ページの (id, title, folderId) */
export const listPageOutlines = (): { id: number; title: string; folderId: number | null }[] =>
  all<{ id: number; title: string; folder_id: number | null }>("SELECT id, title, folder_id FROM pages ORDER BY position, title_key").map((r) => ({
    id: r.id,
    title: r.title,
    folderId: r.folder_id,
  }));

/** タイトルキー → ページ ID（Wiki リンクの解決用） */
export function pageIdsByTitle(titles: string[]): Map<string, number> {
  const keys = [...new Set(titles.map(keyOf))];
  const map = new Map<string, number>();
  for (let i = 0; i < keys.length; i += 500) {
    const chunk = keys.slice(i, i + 500);
    const rows = all<{ id: number; title_key: string }>(
      `SELECT id, title_key FROM pages WHERE title_key IN (${chunk.map(() => "?").join(",")})`,
      ...chunk,
    );
    for (const row of rows) map.set(row.title_key, row.id);
  }
  return map;
}

// ---- タグ ----

export function tagsForPages(pageIds: number[]): Map<number, Tag[]> {
  const map = new Map<number, Tag[]>();
  for (let i = 0; i < pageIds.length; i += 500) {
    const chunk = pageIds.slice(i, i + 500);
    const rows = all<{ page_id: number; id: number; name: string }>(
      `SELECT tg.page_id, t.id, t.name FROM taggings tg JOIN tags t ON t.id = tg.tag_id
       WHERE tg.page_id IN (${chunk.map(() => "?").join(",")}) ORDER BY t.name_key`,
      ...chunk,
    );
    for (const row of rows) map.set(row.page_id, [...(map.get(row.page_id) ?? []), { id: row.id, name: row.name }]);
  }
  return map;
}

export const tagsForPage = (pageId: number): Tag[] => tagsForPages([pageId]).get(pageId) ?? [];

export const tagList = (pageId: number): string =>
  tagsForPage(pageId)
    .map((t) => t.name)
    .join(", ");

export const listTagNames = (): string[] => all<{ name: string }>("SELECT name FROM tags ORDER BY name_key").map((t) => t.name);

export const listTagsWithCounts = (): (Tag & { count: number })[] =>
  all<{ id: number; name: string; count: number }>(
    `SELECT t.id, t.name, COUNT(tg.page_id) AS count FROM tags t JOIN taggings tg ON tg.tag_id = t.id
     GROUP BY t.id ORDER BY t.name_key`,
  );

export const findTagByName = (name: string): Tag | undefined => get<Tag>("SELECT id, name FROM tags WHERE name_key = ?", keyOf(name));

export const pagesForTag = (tagId: number): Page[] =>
  all<PageRow>("SELECT p.* FROM pages p JOIN taggings tg ON tg.page_id = p.id WHERE tg.tag_id = ? ORDER BY p.title_key", tagId).map(mapPage);

/** 指定したルートフォルダ配下（folderId === null はルート直下）にある、指定タグのページ一覧 */
export function pagesForTagInRootFolder(tagId: number, rootFolderId: number | null): Page[] {
  if (rootFolderId === null) {
    return all<PageRow>(
      "SELECT p.* FROM pages p JOIN taggings tg ON tg.page_id = p.id WHERE tg.tag_id = ? AND p.folder_id IS NULL ORDER BY p.title_key",
      tagId,
    ).map(mapPage);
  }
  const folderIds = selfAndDescendantIds(rootFolderId);
  return all<PageRow>(
    `SELECT p.* FROM pages p JOIN taggings tg ON tg.page_id = p.id
     WHERE tg.tag_id = ? AND p.folder_id IN (${folderIds.map(() => "?").join(",")})
     ORDER BY p.title_key`,
    tagId,
    ...folderIds,
  ).map(mapPage);
}

export interface TagGraphData {
  nodes: { id: string; label: string; kind: "page" | "tag"; href: string }[];
  links: [string, string][];
}

export interface RootFolderTags {
  /** ルートフォルダ ID（ルート直下ページは null） */
  folderId: number | null;
  /** ルートフォルダ名（ルート直下ページは「ルート直下」） */
  folderName: string;
  /** このルートフォルダ配下で使われているタグと件数 */
  tags: (Tag & { count: number })[];
}

export interface RootFolderTagGraph extends RootFolderTags {
  /** このルートフォルダ配下のページ・タグ・リンクだけで構成したグラフ */
  graph: TagGraphData;
}

/** フォルダ ID → 最上位（ルート）フォルダ ID の対応表を作る */
function buildRootFolderMap() {
  const folders = listFolders();
  const byId = new Map(folders.map((f) => [f.id, f]));
  const rootFolders = folders.filter((f) => f.parentId === null);
  const rootOf = (folderId: number | null): number | null => {
    if (folderId === null) return null;
    let current = byId.get(folderId);
    const seen = new Set<number>();
    while (current && current.parentId !== null && !seen.has(current.id)) {
      seen.add(current.id);
      const parent = byId.get(current.parentId);
      if (!parent) break;
      current = parent;
    }
    return current?.id ?? null;
  };
  return { rootFolders, rootOf };
}

/** タグのあるルートフォルダごとに、その配下のタグと件数をまとめて返す */
export function listTagsByRootFolder(): RootFolderTags[] {
  const { rootFolders, rootOf } = buildRootFolderMap();
  const rows = all<{ folder_id: number | null; tag_id: number; name: string; name_key: string }>(
    `SELECT p.folder_id, t.id AS tag_id, t.name, t.name_key
     FROM taggings tg
     JOIN pages p ON p.id = tg.page_id
     JOIN tags t ON t.id = tg.tag_id`,
  );

  const grouped = new Map<number | null, Map<number, { id: number; name: string; nameKey: string; count: number }>>();
  for (const row of rows) {
    const rootId = rootOf(row.folder_id);
    const bucket = grouped.get(rootId) ?? new Map();
    const existing = bucket.get(row.tag_id);
    if (existing) existing.count++;
    else bucket.set(row.tag_id, { id: row.tag_id, name: row.name, nameKey: row.name_key, count: 1 });
    grouped.set(rootId, bucket);
  }

  const toList = (bucket: Map<number, { id: number; name: string; nameKey: string; count: number }>) =>
    [...bucket.values()]
      .sort((a, b) => a.nameKey.localeCompare(b.nameKey))
      .map(({ id, name, count }) => ({ id, name, count }));

  const result: RootFolderTags[] = [];
  for (const folder of rootFolders) {
    const bucket = grouped.get(folder.id);
    if (bucket?.size) result.push({ folderId: folder.id, folderName: folder.name, tags: toList(bucket) });
  }
  const uncategorized = grouped.get(null);
  if (uncategorized?.size) result.push({ folderId: null, folderName: "ルート直下", tags: toList(uncategorized) });
  return result;
}

/** ルートフォルダ別のタグ・3D グラフ一覧と全体 3D グラフを 1 回の取得でまとめて組み立てる */
export function tagExplorerData(): { groups: RootFolderTagGraph[]; allGraph: TagGraphData } {
  const { rootFolders, rootOf } = buildRootFolderMap();
  const pages = all<{ id: number; title: string; folder_id: number | null }>("SELECT id, title, folder_id FROM pages");
  const tagRows = all<{ page_id: number; tag_id: number; name: string; name_key: string }>(
    `SELECT tg.page_id, t.id AS tag_id, t.name, t.name_key
     FROM taggings tg
     JOIN tags t ON t.id = tg.tag_id`,
  );

  const pageRoot = new Map<number, number | null>();
  const pagesByRoot = new Map<number | null, { id: number; title: string }[]>();
  for (const p of pages) {
    const rootId = rootOf(p.folder_id);
    pageRoot.set(p.id, rootId);
    const list = pagesByRoot.get(rootId);
    if (list) list.push({ id: p.id, title: p.title });
    else pagesByRoot.set(rootId, [{ id: p.id, title: p.title }]);
  }

  const groupedTags = new Map<number | null, Map<number, { id: number; name: string; nameKey: string; count: number }>>();
  const allTags = new Map<number, { id: number; name: string; nameKey: string }>();
  const tagLinksByRoot = new Map<number | null, [string, string][]>();
  const allTagLinks: [string, string][] = [];

  for (const row of tagRows) {
    const rootId = pageRoot.get(row.page_id) ?? null;
    let bucket = groupedTags.get(rootId);
    if (!bucket) {
      bucket = new Map();
      groupedTags.set(rootId, bucket);
    }
    const existing = bucket.get(row.tag_id);
    if (existing) existing.count++;
    else bucket.set(row.tag_id, { id: row.tag_id, name: row.name, nameKey: row.name_key, count: 1 });

    if (!allTags.has(row.tag_id)) allTags.set(row.tag_id, { id: row.tag_id, name: row.name, nameKey: row.name_key });

    const edge: [string, string] = [`p${row.page_id}`, `t${row.tag_id}`];
    allTagLinks.push(edge);
    const links = tagLinksByRoot.get(rootId);
    if (links) links.push(edge);
    else tagLinksByRoot.set(rootId, [edge]);
  }

  if (!allTags.size) {
    return { groups: [], allGraph: { nodes: [], links: [] } };
  }

  const wikiLinks = all<{ source_id: number; target_id: number }>(
    "SELECT DISTINCT l.source_id, p.id AS target_id FROM page_links l JOIN pages p ON p.title_key = l.target_key WHERE p.id != l.source_id",
  );
  const wikiLinksByRoot = new Map<number | null, [string, string][]>();
  const allWikiLinks: [string, string][] = [];
  for (const l of wikiLinks) {
    const edge: [string, string] = [`p${l.source_id}`, `p${l.target_id}`];
    allWikiLinks.push(edge);
    const sourceRoot = pageRoot.get(l.source_id) ?? null;
    if (sourceRoot === (pageRoot.get(l.target_id) ?? null)) {
      const links = wikiLinksByRoot.get(sourceRoot);
      if (links) links.push(edge);
      else wikiLinksByRoot.set(sourceRoot, [edge]);
    }
  }

  const toTagList = (bucket: Map<number, { id: number; name: string; nameKey: string; count: number }>) =>
    [...bucket.values()]
      .sort((a, b) => a.nameKey.localeCompare(b.nameKey))
      .map(({ id, name, count }) => ({ id, name, count }));

  const buildGroup = (folderId: number | null, folderName: string): RootFolderTagGraph | null => {
    const bucket = groupedTags.get(folderId);
    if (!bucket?.size) return null;
    const tags = toTagList(bucket);
    const groupPages = pagesByRoot.get(folderId) ?? [];
    const folderQuery = `?folder=${folderId === null ? "root" : folderId}`;
    return {
      folderId,
      folderName,
      tags,
      graph: {
        nodes: [
          ...groupPages.map((p) => ({ id: `p${p.id}`, label: p.title, kind: "page" as const, href: `/pages/${p.id}` })),
          ...tags.map((t) => ({ id: `t${t.id}`, label: `#${t.name}`, kind: "tag" as const, href: `${tagHref(t.name)}${folderQuery}` })),
        ],
        links: [...(tagLinksByRoot.get(folderId) ?? []), ...(wikiLinksByRoot.get(folderId) ?? [])],
      },
    };
  };

  const groups: RootFolderTagGraph[] = [];
  for (const folder of rootFolders) {
    const g = buildGroup(folder.id, folder.name);
    if (g) groups.push(g);
  }
  const uncategorized = buildGroup(null, "ルート直下");
  if (uncategorized) groups.push(uncategorized);

  const sortedAllTags = [...allTags.values()].sort((a, b) => a.nameKey.localeCompare(b.nameKey));
  const allGraph: TagGraphData = {
    nodes: [
      ...pages.map((p) => ({ id: `p${p.id}`, label: p.title, kind: "page" as const, href: `/pages/${p.id}` })),
      ...sortedAllTags.map((t) => ({ id: `t${t.id}`, label: `#${t.name}`, kind: "tag" as const, href: tagHref(t.name) })),
    ],
    links: [...allTagLinks, ...allWikiLinks],
  };

  return { groups, allGraph };
}

/** ルートフォルダごとに、配下のページとタグだけで組んだ 3D グラフとタグ一覧を返す */
export function tagGraphsByRootFolder(): RootFolderTagGraph[] {
  return tagExplorerData().groups;
}

/** タグのグラフ表示用: ページとタグを点、タグ付けとページ間の Wiki リンクを線にする */
export function tagGraph(): TagGraphData {
  const pages = all<{ id: number; title: string }>("SELECT id, title FROM pages");
  const tags = listTagsWithCounts();
  const taggings = all<{ page_id: number; tag_id: number }>("SELECT page_id, tag_id FROM taggings");
  const wikiLinks = all<{ source_id: number; target_id: number }>(
    "SELECT DISTINCT l.source_id, p.id AS target_id FROM page_links l JOIN pages p ON p.title_key = l.target_key WHERE p.id != l.source_id",
  );
  return {
    nodes: [
      ...pages.map((p) => ({ id: `p${p.id}`, label: p.title, kind: "page" as const, href: `/pages/${p.id}` })),
      ...tags.map((t) => ({ id: `t${t.id}`, label: `#${t.name}`, kind: "tag" as const, href: tagHref(t.name) })),
    ],
    links: [
      ...taggings.map((t): [string, string] => [`p${t.page_id}`, `t${t.tag_id}`]),
      ...wikiLinks.map((l): [string, string] => [`p${l.source_id}`, `p${l.target_id}`]),
    ],
  };
}

/** どこからも使われていないタグを消す（Wiki ページとリンク集で共有している） */
export function deleteUnusedTags() {
  run(
    "DELETE FROM tags WHERE NOT EXISTS (SELECT 1 FROM taggings WHERE tag_id = tags.id) AND NOT EXISTS (SELECT 1 FROM bookmark_taggings WHERE tag_id = tags.id)",
  );
}

/** タグ名からタグ ID を得る（なければ作る） */
export function ensureTag(name: string): number {
  run("INSERT INTO tags (name, name_key) VALUES (?, ?) ON CONFLICT(name_key) DO NOTHING", name, keyOf(name));
  return get<{ id: number }>("SELECT id FROM tags WHERE name_key = ?", keyOf(name))!.id;
}

function replaceTags(pageId: number, names: string[]) {
  run("DELETE FROM taggings WHERE page_id = ?", pageId);
  for (const name of names) {
    run("INSERT OR IGNORE INTO taggings (page_id, tag_id) VALUES (?, ?)", pageId, ensureTag(name));
  }
  deleteUnusedTags();
}

// ---- 作成・更新・削除 ----

export interface PageInput {
  title: string;
  body: string;
  folderId: number | null;
  position: number;
  /**
   * タグ（カンマ・空白区切り）。ページのタグは本文先頭の front matter（tags: a b c）が正で、
   * 指定したときだけ本文の front matter をこの内容に書き換える（MCP など、本文と別にタグを送るとき）
   */
  tags?: string;
  summary?: string;
  /** 版番号の上げ方（既定はパッチ）。作成時は使わない（最初の版は 0.1.0） */
  bump?: VersionBump;
  userId: number | null;
  /** MCP 経由の書き込みなら "mcp"（履歴に残す）。画面からは指定しない */
  source?: "mcp";
}

const TITLE_CLASH = "同じタイトルのページが既にあります";

/**
 * タイトルの一意制約違反を検証エラーに変える。
 * 検証はトランザクション内で行うが、別プロセス（スクリプトなど）との競合では一意インデックスが最後の砦になる
 */
function withTitleClashAsValidation<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    const sqlite = error as { errcode?: number; message?: string };
    // 2067 = SQLITE_CONSTRAINT_UNIQUE
    if (sqlite.errcode === 2067 && sqlite.message?.includes("pages.title_key")) throw new ValidationError([TITLE_CLASH]);
    throw error;
  }
}

function validate(input: PageInput, id?: number) {
  const errors: string[] = [];
  const title = squish(input.title);
  if (!title) errors.push("タイトルを入力してください");
  if (title.length > TITLE_MAX_LENGTH) errors.push(`タイトルは ${TITLE_MAX_LENGTH} 文字以内にしてください`);
  if (title) {
    const clash = get<{ id: number }>("SELECT id FROM pages WHERE title_key = ?", keyOf(title));
    if (clash && clash.id !== id) errors.push(TITLE_CLASH);
  }
  if (input.folderId !== null && !get("SELECT 1 FROM folders WHERE id = ?", input.folderId)) errors.push("フォルダが存在しません");
  if (!Number.isInteger(input.position)) errors.push("表示順は整数で指定してください");
  if (errors.length) throw new ValidationError(errors);
  return title;
}

/** 版を記録する。タグはタグ付けを保存した後の内容（tagList）を記録するので、replaceTags の後に呼ぶ */
function recordRevision(pageId: number, title: string, body: string, summary: string | undefined, userId: number | null, source: RevisionSource = null, bump: VersionBump = "patch") {
  const last = get<{ number: number; version: string }>("SELECT number, version FROM revisions WHERE page_id = ? ORDER BY number DESC LIMIT 1", pageId);
  const next = (last?.number ?? 0) + 1;
  const { folder_id } = get<{ folder_id: number | null }>("SELECT folder_id FROM pages WHERE id = ?", pageId)!;
  run(
    "INSERT INTO revisions (page_id, user_id, number, version, title, body, summary, source, tags, folder_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    pageId,
    userId,
    next,
    nextVersion(last?.version, bump),
    title,
    body,
    summary?.trim() ? summary.trim().slice(0, 200) : null,
    source,
    tagList(pageId),
    folder_id,
    now(),
  );
}

/**
 * 本文とタグをそろえる。タグを指定されたら front matter に書き込み、本文の front matter からタグ一覧を作る。
 * 並びだけ違う同じタグなら、今の並び（本文、なければ保存済みの本文の front matter）を保つ
 */
function bodyWithTags(data: PageInput, currentBody?: string): { body: string; tags: string[] } {
  let body = normalizeBody(data.body);
  if (data.tags !== undefined) {
    const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((n) => b.some((m) => keyOf(m) === keyOf(n)));
    const own = frontMatterTags(body);
    const reference = own ?? (currentBody === undefined ? null : frontMatterTags(currentBody)) ?? [];
    const next = parseTagList(data.tags);
    const tags = sameSet(next, reference) ? reference : next;
    if (!own || !sameSet(tags, own) || tags.some((t, i) => t !== own[i]) || hasLegacyFrontMatterTags(body)) {
      body = setFrontMatterTags(body, tags);
    }
  }
  return { body, tags: frontMatterTags(body) ?? [] };
}

export function createPage(data: PageInput): number {
  const { body, tags } = bodyWithTags(data);
  return withTitleClashAsValidation(() =>
    transaction(() => {
      const title = validate(data);
      const timestamp = now();
      const id = run(
        "INSERT INTO pages (title, title_key, body, folder_id, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        title,
        keyOf(title),
        body,
        data.folderId,
        data.position,
        timestamp,
        timestamp,
      ).lastInsertRowid;
      replaceTags(id, tags);
      recordRevision(id, title, body, data.summary || "作成", data.userId, data.source ?? null);
      writePageLinks(getDb(), id, body);
      writePageExternalLinks(getDb(), id, body);
      return id;
    }),
  );
}

/**
 * 改名したページへの [[旧タイトル]] リンクを、他のページの本文で新しいタイトルに書き換える。
 * 書き換えたページには版を残し、編集中の人とは楽観ロックでぶつかるよう lock_version も進める。
 * 戻り値は書き換えたページ数
 */
function relinkRenamedPage(pageId: number, oldTitle: string, newTitle: string, userId: number | null, source: RevisionSource): number {
  const sources = all<{ id: number; title: string; body: string }>(
    "SELECT p.id, p.title, p.body FROM pages p JOIN page_links l ON l.source_id = p.id WHERE l.target_key = ? AND p.id != ?",
    keyOf(oldTitle),
    pageId,
  );
  let count = 0;
  for (const page of sources) {
    const body = renameWikiLinks(page.body, oldTitle, newTitle);
    if (body === page.body) continue;
    run("UPDATE pages SET body = ?, lock_version = lock_version + 1, updated_at = ? WHERE id = ?", body, now(), page.id);
    recordRevision(page.id, page.title, body, `「${oldTitle}」→「${newTitle}」の改名に合わせてリンクを更新`, userId, source);
    writePageLinks(getDb(), page.id, body);
    count++;
  }
  return count;
}

/**
 * 更新する。lockVersion が最新でなければ StaleError（他の人が先に保存している）。
 * 改名したときは、他のページの [[旧タイトル]] リンクも同じトランザクションで書き換え、その件数を返す
 */
export function updatePage(id: number, data: PageInput, lockVersion: number): { relinkedPages: number } {
  return withTitleClashAsValidation(() =>
    transaction(() => {
      const current = getPage(id);
      if (!current) throw new NotFoundError("page not found");
      const { body, tags } = bodyWithTags(data, current.body);
      const title = validate(data, id);
      const renamed = keyOf(title) !== keyOf(current.title);
      // ページ自身が [[旧タイトル]] へ自己リンクしていた場合も新しいタイトルへ合わせる
      const finalBody = renamed ? renameWikiLinks(body, current.title, title) : body;
      const result = run(
        `UPDATE pages SET title = ?, title_key = ?, body = ?, folder_id = ?, position = ?, lock_version = lock_version + 1, updated_at = ?
         WHERE id = ? AND lock_version = ?`,
        title,
        keyOf(title),
        finalBody,
        data.folderId,
        data.position,
        now(),
        id,
        lockVersion,
      );
      if (result.changes === 0) throw new StaleError();
      const previousTags = tagList(id);
      replaceTags(id, tags);
      // 表示順だけの変更では版を残さない
      const changed = title !== current.title || finalBody !== current.body || tagList(id) !== previousTags || data.folderId !== current.folderId;
      if (changed) recordRevision(id, title, finalBody, data.summary, data.userId, data.source ?? null, data.bump);
      if (finalBody !== current.body) {
        writePageLinks(getDb(), id, finalBody);
        writePageExternalLinks(getDb(), id, finalBody);
      }
      return { relinkedPages: renamed ? relinkRenamedPage(id, current.title, title, data.userId, data.source ?? null) : 0 };
    }),
  );
}

export function deletePage(id: number) {
  transaction(() => {
    run("DELETE FROM pages WHERE id = ?", id);
    deleteUnusedTags();
  });
}

// ---- 履歴 ----

interface RevisionRow {
  id: number;
  page_id: number;
  number: number;
  version: string;
  title: string;
  body: string;
  summary: string | null;
  source: string | null;
  tags: string | null;
  folder_id: number | null;
  created_at: string;
  user_id: number | null;
  user_name: string | null;
}

const REVISION_SELECT = `SELECT r.*, COALESCE(u.display_name, u.email) AS user_name FROM revisions r LEFT JOIN users u ON u.id = r.user_id`;

const mapRevision = (row: RevisionRow): Revision => ({
  id: row.id,
  pageId: row.page_id,
  number: row.number,
  version: row.version,
  title: row.title,
  body: row.body,
  summary: row.summary,
  source: row.source === "mcp" ? "mcp" : null,
  tags: row.tags,
  folderId: row.folder_id,
  createdAt: row.created_at,
  userId: row.user_id,
  userName: row.user_name,
});

export const listRevisions = (pageId: number): Revision[] =>
  all<RevisionRow>(`${REVISION_SELECT} WHERE r.page_id = ? ORDER BY r.number DESC`, pageId).map(mapRevision);

export const getRevision = (pageId: number, number: number): Revision | undefined => {
  const row = get<RevisionRow>(`${REVISION_SELECT} WHERE r.page_id = ? AND r.number = ?`, pageId, number);
  return row && mapRevision(row);
};

export const latestRevision = (pageId: number): Revision | undefined => {
  const row = get<RevisionRow>(`${REVISION_SELECT} WHERE r.page_id = ? ORDER BY r.number DESC LIMIT 1`, pageId);
  return row && mapRevision(row);
};

export const recentRevisions = (limit: number, offset: number): (Revision & { pageTitle: string })[] =>
  all<RevisionRow & { page_title: string }>(
    `SELECT r.*, COALESCE(u.display_name, u.email) AS user_name, p.title AS page_title
     FROM revisions r JOIN pages p ON p.id = r.page_id LEFT JOIN users u ON u.id = r.user_id
     ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    limit,
    offset,
  ).map((row) => ({ ...mapRevision(row), pageTitle: row.page_title }));

export type RestoreScope =
  /** タイトル・本文・タグ・フォルダを戻す */
  | "full"
  /** タイトル・本文・タグを戻す（記録したフォルダが削除済みのため、フォルダは今のまま） */
  | "folderMissing"
  /** タイトルと本文だけを戻す（タグとフォルダを記録する前の古い版） */
  | "titleAndBody";

/** この版に戻したときに、どこまで戻せるか */
export function restoreScope(revision: Revision): RestoreScope {
  if (revision.tags === null) return "titleAndBody";
  if (revision.folderId !== null && !get("SELECT 1 FROM folders WHERE id = ?", revision.folderId)) return "folderMissing";
  return "full";
}

/** 「この版に戻す」の確認文 */
export function restoreDescription(scope: RestoreScope): string {
  const base = "この版の内容に戻します。現在の内容は履歴に残り、戻した内容が新しい版として保存されます。";
  if (scope === "titleAndBody") return `${base}この版はタグとフォルダを記録する前の版のため、タイトルと本文だけを戻します（タグとフォルダは今のまま）。`;
  if (scope === "folderMissing") return `${base}この版のフォルダは削除されているため、フォルダは今のままにします。`;
  return `${base}タイトル・本文・タグ・フォルダを戻します。`;
}

/** 過去の版の内容に戻す（新しい版として保存される）。タグとフォルダは、版に記録があれば戻す */
export function restoreRevision(pageId: number, number: number, userId: number | null) {
  return transaction(() => {
    const page = getPage(pageId);
    const revision = getRevision(pageId, number);
    if (!page || !revision) throw new NotFoundError("revision not found");
    const scope = restoreScope(revision);
    const result = updatePage(
      pageId,
      {
        title: revision.title,
        body: revision.body,
        folderId: scope === "full" ? revision.folderId : page.folderId,
        position: page.position,
        tags: scope === "titleAndBody" ? tagList(pageId) : revision.tags!,
        summary: `v${revision.version} に復元`,
        userId,
      },
      page.lockVersion,
    );
    return { ...result, version: revision.version };
  });
}

// ---- 検索・リンク ----

/** FTS5 の trigram は 3 文字以上の語だけを索引で探せる。短い語は LIKE で探す */
const FTS_MIN_LENGTH = 3;
const ftsPhrase = (term: string) => `"${term.replace(/"/g, '""')}"`;

function searchClause(query: string): { where: string; params: string[] } {
  const terms = query
    .split(/[\s　]+/)
    .filter(Boolean)
    .slice(0, 10);
  const indexed = terms.filter((t) => [...t].length >= FTS_MIN_LENGTH);
  const short = terms.filter((t) => [...t].length < FTS_MIN_LENGTH);
  const clauses: string[] = [];
  const params: string[] = [];
  if (indexed.length) {
    clauses.push("p.id IN (SELECT rowid FROM pages_fts WHERE pages_fts MATCH ?)");
    params.push(indexed.map(ftsPhrase).join(" AND "));
  }
  for (const term of short) {
    clauses.push("(p.title LIKE ? ESCAPE '\\' OR p.body LIKE ? ESCAPE '\\')");
    params.push(`%${escapeLike(term)}%`, `%${escapeLike(term)}%`);
  }
  return { where: clauses.join(" AND ") || "0", params };
}

/** 空白区切りの全キーワードを含むページ（タイトル一致を先頭に） */
export function searchPages(query: string, limit: number, offset: number): { pages: Page[]; total: number } {
  const { where, params } = searchClause(query);
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n FROM pages p WHERE ${where}`, ...params)!.n;
  const rows = all<PageRow>(
    `SELECT p.* FROM pages p WHERE ${where}
     ORDER BY CASE WHEN p.title LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, p.updated_at DESC LIMIT ? OFFSET ?`,
    ...params,
    `%${escapeLike(query.trim())}%`,
    limit,
    offset,
  );
  return { pages: rows.map(mapPage), total };
}

/** このページへ [[リンク]] しているページ */
export function backlinksFor(page: Page): { id: number; title: string }[] {
  return all<{ id: number; title: string }>(
    `SELECT p.id, p.title FROM page_links l JOIN pages p ON p.id = l.source_id
     WHERE l.target_key = ? AND p.id != ?`,
    keyOf(page.title),
    page.id,
  ).sort((a, b) => a.title.localeCompare(b.title, "ja"));
}

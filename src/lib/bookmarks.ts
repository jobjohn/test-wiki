import { all, get, run, transaction } from "./db";
import { NotFoundError, StaleError, ValidationError } from "./errors";
import { deleteUnusedTags, ensureTag, tagsForPages, type Tag } from "./pages";
import {
  BOOKMARK_DESCRIPTION_MAX_LENGTH,
  BOOKMARK_TAGS_MAX,
  BOOKMARK_TITLE_MAX_LENGTH,
  type BookmarkSort,
  displayDomain,
  isValidFavicon,
  normalizeUrl,
  parseHttpUrl,
} from "./bookmark-utils";
import { escapeLike, keyOf, normalizeBody, now, parseTagList, squish } from "./text";

export interface Bookmark {
  id: number;
  title: string;
  url: string;
  descriptionMd: string;
  faviconUrl: string | null;
  lockVersion: number;
  createdBy: number | null;
  createdByName: string | null;
  updatedBy: number | null;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
  tags: Tag[];
}

interface BookmarkRow {
  id: number;
  title: string;
  url: string;
  description_md: string;
  favicon_url: string | null;
  lock_version: number;
  created_by: number | null;
  created_by_name: string | null;
  updated_by: number | null;
  updated_by_name: string | null;
  created_at: string;
  updated_at: string;
}

const SELECT = `SELECT b.id, b.title, b.url, b.description_md, b.favicon_url, b.lock_version, b.created_by, b.updated_by, b.created_at, b.updated_at,
  COALESCE(cu.display_name, cu.email) AS created_by_name, COALESCE(uu.display_name, uu.email) AS updated_by_name
  FROM bookmarks b LEFT JOIN users cu ON cu.id = b.created_by LEFT JOIN users uu ON uu.id = b.updated_by`;

const mapBookmark = (row: BookmarkRow, tags: Tag[]): Bookmark => ({
  id: row.id,
  title: row.title,
  url: row.url,
  descriptionMd: row.description_md,
  faviconUrl: row.favicon_url,
  lockVersion: row.lock_version,
  createdBy: row.created_by,
  createdByName: row.created_by_name,
  updatedBy: row.updated_by,
  updatedByName: row.updated_by_name,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  tags,
});

function tagsForBookmarks(ids: number[]): Map<number, Tag[]> {
  const map = new Map<number, Tag[]>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = all<{ bookmark_id: number; id: number; name: string }>(
      `SELECT bt.bookmark_id, t.id, t.name FROM bookmark_taggings bt JOIN tags t ON t.id = bt.tag_id
       WHERE bt.bookmark_id IN (${chunk.map(() => "?").join(",")}) ORDER BY t.name_key`,
      ...chunk,
    );
    for (const row of rows) map.set(row.bookmark_id, [...(map.get(row.bookmark_id) ?? []), { id: row.id, name: row.name }]);
  }
  return map;
}

const withTags = (rows: BookmarkRow[]): Bookmark[] => {
  const tags = tagsForBookmarks(rows.map((r) => r.id));
  return rows.map((row) => mapBookmark(row, tags.get(row.id) ?? []));
};

// ---- 取得 ----

export const getBookmark = (id: number): Bookmark | undefined => {
  const row = get<BookmarkRow>(`${SELECT} WHERE b.id = ?`, id);
  return row && withTags([row])[0];
};

/** 同じ URL（正規化後）のリンク。excludeId は編集中のリンク自身 */
export function findBookmarkByUrl(url: string, excludeId?: number): { id: number; title: string } | undefined {
  const parsed = parseHttpUrl(url);
  if (!parsed) return undefined;
  const row = get<{ id: number; title: string }>("SELECT id, title FROM bookmarks WHERE normalized_url = ?", normalizeUrl(parsed));
  return row && row.id !== excludeId ? { id: row.id, title: row.title } : undefined;
}

export const countBookmarks = (): number => get<{ n: number }>("SELECT COUNT(*) AS n FROM bookmarks")!.n;

export interface BookmarkQuery {
  query?: string;
  tag?: string;
  sort?: BookmarkSort;
  limit: number;
  offset: number;
}

const ORDER: Record<BookmarkSort, string> = {
  new: "b.created_at DESC, b.id DESC",
  updated: "b.updated_at DESC, b.id DESC",
  title: "b.title_key, b.id",
};

/**
 * 一覧・検索。キーワードは空白区切りで AND、それぞれタイトル・URL・説明のどれかに含まれるもの
 * （英字の大文字小文字は区別しない）。タグは名前で絞り込む。
 */
export function listBookmarks({ query = "", tag = "", sort = "new", limit, offset }: BookmarkQuery): { bookmarks: Bookmark[]; total: number } {
  const where: string[] = [];
  const params: (string | number)[] = [];
  for (const term of query.split(/[\s　]+/).filter(Boolean).slice(0, 10)) {
    where.push("(b.title LIKE ? ESCAPE '\\' OR b.url LIKE ? ESCAPE '\\' OR b.description_md LIKE ? ESCAPE '\\')");
    const like = `%${escapeLike(term)}%`;
    params.push(like, like, like);
  }
  if (tag.trim()) {
    where.push("EXISTS (SELECT 1 FROM bookmark_taggings bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = b.id AND t.name_key = ?)");
    params.push(keyOf(tag));
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n FROM bookmarks b ${clause}`, ...params)!.n;
  const rows = all<BookmarkRow>(`${SELECT} ${clause} ORDER BY ${ORDER[sort]} LIMIT ? OFFSET ?`, ...params, limit, offset);
  return { bookmarks: withTags(rows), total };
}

/** リンク集で使われているタグ（絞り込みの候補）。画面の部品へ渡すため、普通のオブジェクトにする */
export const listBookmarkTags = (): (Tag & { count: number })[] =>
  all<{ id: number; name: string; count: number }>(
    `SELECT t.id, t.name, COUNT(bt.bookmark_id) AS count FROM tags t JOIN bookmark_taggings bt ON bt.tag_id = t.id
     GROUP BY t.id ORDER BY t.name_key`,
  ).map(({ id, name, count }) => ({ id, name, count }));

export interface CrawledLink {
  url: string;
  normalizedUrl: string;
  title: string;
  pages: { id: number; title: string }[];
  tags: Tag[];
  updatedAt: string;
}

/**
 * 索引テーブル（page_external_links）から、Wiki ページ内の外部リンクを集約して一覧化する。
 * すでにリンク集へ手動登録済みの URL（正規化後が一致するもの）は重複させない。
 */
export function listCrawledLinks({
  query = "",
  tag = "",
  sort = "new",
  limit,
  offset = 0,
}: {
  query?: string;
  tag?: string;
  sort?: BookmarkSort;
  limit?: number;
  offset?: number;
} = {}): { links: CrawledLink[]; total: number; totalAll: number; tags: Tag[] } {
  const rows = all<{
    page_id: number;
    normalized_url: string;
    url: string;
    label: string;
    page_title: string;
    updated_at: string;
  }>(
    `SELECT pel.page_id, pel.normalized_url, pel.url, pel.label, p.title AS page_title, p.updated_at
     FROM page_external_links pel
     JOIN pages p ON p.id = pel.page_id
     WHERE NOT EXISTS (SELECT 1 FROM bookmarks b WHERE b.normalized_url = pel.normalized_url)
     ORDER BY p.updated_at DESC, p.id DESC`,
  );
  if (!rows.length) return { links: [], total: 0, totalAll: 0, tags: [] };

  const pageIds = [...new Set(rows.map((r) => r.page_id))];
  const pageTags = tagsForPages(pageIds);
  const byUrl = new Map<
    string,
    {
      url: string;
      normalizedUrl: string;
      label: string;
      pages: { id: number; title: string }[];
      pageIdSet: Set<number>;
      tagMap: Map<number, Tag>;
      updatedAt: string;
    }
  >();

  for (const row of rows) {
    let entry = byUrl.get(row.normalized_url);
    if (!entry) {
      entry = {
        url: row.url,
        normalizedUrl: row.normalized_url,
        label: row.label,
        pages: [],
        pageIdSet: new Set(),
        tagMap: new Map(),
        updatedAt: row.updated_at,
      };
      byUrl.set(row.normalized_url, entry);
    } else {
      if (!entry.label && row.label) entry.label = row.label;
      if (row.updated_at > entry.updatedAt) entry.updatedAt = row.updated_at;
    }
    if (!entry.pageIdSet.has(row.page_id)) {
      entry.pageIdSet.add(row.page_id);
      entry.pages.push({ id: row.page_id, title: row.page_title });
    }
    for (const t of pageTags.get(row.page_id) ?? []) entry.tagMap.set(t.id, t);
  }

  const allLinks: CrawledLink[] = [...byUrl.values()].map((entry) => ({
    url: entry.url,
    normalizedUrl: entry.normalizedUrl,
    title: entry.label || displayDomain(entry.url),
    pages: entry.pages,
    tags: [...entry.tagMap.values()].sort((a, b) => keyOf(a.name).localeCompare(keyOf(b.name))),
    updatedAt: entry.updatedAt,
  }));

  const allTagMap = new Map<number, Tag>();
  for (const link of allLinks) for (const t of link.tags) allTagMap.set(t.id, t);
  const availableTags = [...allTagMap.values()].sort((a, b) => keyOf(a.name).localeCompare(keyOf(b.name)));

  const terms = query
    .split(/[\s　]+/)
    .filter(Boolean)
    .slice(0, 10)
    .map(keyOf);
  const tagKey = tag.trim() ? keyOf(tag) : "";

  const filtered = allLinks.filter((link) => {
    if (tagKey && !link.tags.some((t) => keyOf(t.name) === tagKey)) return false;
    if (!terms.length) return true;
    const haystack = keyOf(`${link.title} ${link.url} ${link.pages.map((p) => p.title).join(" ")}`);
    return terms.every((term) => haystack.includes(term));
  });

  filtered.sort((a, b) => {
    if (sort === "title") return keyOf(a.title).localeCompare(keyOf(b.title)) || a.url.localeCompare(b.url);
    return b.updatedAt.localeCompare(a.updatedAt) || keyOf(a.title).localeCompare(keyOf(b.title));
  });

  const paged = limit !== undefined ? filtered.slice(offset, offset + limit) : filtered;
  return { links: paged, total: filtered.length, totalAll: allLinks.length, tags: availableTags };
}

// ---- 作成・更新・削除 ----

export interface BookmarkInput {
  url: string;
  title: string;
  descriptionMd: string;
  tags: string;
  /** 自動取得したファビコン（data: URI）。空なら保存しない */
  faviconUrl: string;
  userId: number | null;
  /** 書き込み元。MCP 経由なら "mcp"（画面からは省略 = NULL） */
  source?: "mcp";
  /** 版の要約。省略すると、作成は「作成」、更新は空 */
  summary?: string;
}

function validate(input: BookmarkInput, id?: number) {
  const errors: string[] = [];
  const url = parseHttpUrl(input.url);
  if (!input.url.trim()) errors.push("URL を入力してください");
  else if (!url) errors.push("URL は http:// または https:// で始まる正しい形式で入力してください");
  const title = squish(input.title);
  if (!title) errors.push("タイトルを入力してください");
  if (title.length > BOOKMARK_TITLE_MAX_LENGTH) errors.push(`タイトルは ${BOOKMARK_TITLE_MAX_LENGTH} 文字以内にしてください`);
  const descriptionMd = normalizeBody(input.descriptionMd).trim();
  if (descriptionMd.length > BOOKMARK_DESCRIPTION_MAX_LENGTH) errors.push(`説明は ${BOOKMARK_DESCRIPTION_MAX_LENGTH} 文字以内にしてください`);
  const tags = parseTagList(input.tags);
  if (tags.length > BOOKMARK_TAGS_MAX) errors.push(`タグは ${BOOKMARK_TAGS_MAX} 個までにしてください`);
  const normalizedUrl = url ? normalizeUrl(url) : "";
  if (url) {
    const clash = get<{ id: number; title: string }>("SELECT id, title FROM bookmarks WHERE normalized_url = ?", normalizedUrl);
    if (clash && clash.id !== id) errors.push(`この URL は「${clash.title}」として登録済みです`);
  }
  if (errors.length) throw new ValidationError(errors);
  const faviconUrl = input.faviconUrl && isValidFavicon(input.faviconUrl) ? input.faviconUrl : null;
  return { url: url!.href, normalizedUrl, title, descriptionMd, tags, faviconUrl };
}

function replaceBookmarkTags(bookmarkId: number, names: string[]) {
  run("DELETE FROM bookmark_taggings WHERE bookmark_id = ?", bookmarkId);
  for (const name of names) run("INSERT OR IGNORE INTO bookmark_taggings (bookmark_id, tag_id) VALUES (?, ?)", bookmarkId, ensureTag(name));
  deleteUnusedTags();
}

/** 今のタグ名（カンマ区切り。名前順）。版の保存と比較に使う */
const currentTagNames = (bookmarkId: number): string =>
  all<{ name: string }>(
    "SELECT t.name FROM bookmark_taggings bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = ? ORDER BY t.name_key",
    bookmarkId,
  )
    .map((t) => t.name)
    .join(",");

/** タグの集合として同じか（順序・大文字小文字の違いは無視する） */
const tagSetKey = (tags: string): string =>
  tags
    .split(",")
    .filter(Boolean)
    .map(keyOf)
    .sort()
    .join(",");
const sameTags = (a: string, b: string): boolean => tagSetKey(a) === tagSetKey(b);

/**
 * リンクの今の内容を新しい版として保存する。直前の版と内容（タイトル・URL・説明・タグ）が同じなら何もしない
 * （作成時や、古いデータで版がまだ無いときは必ず保存する）。呼び出し元のトランザクション内で使う。
 */
function recordBookmarkRevision(bookmarkId: number, input: Pick<BookmarkInput, "userId" | "source">, summary: string | null) {
  const current = get<{ title: string; url: string; description_md: string }>("SELECT title, url, description_md FROM bookmarks WHERE id = ?", bookmarkId)!;
  const tags = currentTagNames(bookmarkId);
  const latest = get<{ number: number; title: string; url: string; description_md: string; tags: string }>(
    "SELECT number, title, url, description_md, tags FROM bookmark_revisions WHERE bookmark_id = ? ORDER BY number DESC LIMIT 1",
    bookmarkId,
  );
  if (latest && latest.title === current.title && latest.url === current.url && latest.description_md === current.description_md && sameTags(latest.tags, tags)) return;
  run(
    `INSERT INTO bookmark_revisions (bookmark_id, number, title, url, description_md, tags, user_id, source, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    bookmarkId,
    (latest?.number ?? 0) + 1,
    current.title,
    current.url,
    current.description_md,
    tags,
    input.userId,
    input.source ?? null,
    summary || null,
    now(),
  );
}

function withUrlClashAsValidation<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    const sqlite = error as { errcode?: number; message?: string };
    if (sqlite.errcode === 2067 && sqlite.message?.includes("bookmarks.normalized_url")) {
      throw new ValidationError(["この URL は既に登録されています"]);
    }
    throw error;
  }
}

export function createBookmark(input: BookmarkInput): number {
  return withUrlClashAsValidation(() =>
    transaction(() => {
      const data = validate(input);
      const timestamp = now();
      const id = run(
        `INSERT INTO bookmarks (title, title_key, url, normalized_url, description_md, favicon_url, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        data.title,
        keyOf(data.title),
        data.url,
        data.normalizedUrl,
        data.descriptionMd,
        data.faviconUrl,
        input.userId,
        input.userId,
        timestamp,
        timestamp,
      ).lastInsertRowid;
      replaceBookmarkTags(id, data.tags);
      recordBookmarkRevision(id, input, input.summary ?? "作成");
      return id;
    }),
  );
}

/** 更新する。lockVersion を指定した場合、最新の版と一致しなければ StaleError（他の人が先に更新している） */
export function updateBookmark(id: number, input: BookmarkInput, lockVersion?: number) {
  withUrlClashAsValidation(() =>
    transaction(() => {
      if (!get("SELECT 1 FROM bookmarks WHERE id = ?", id)) throw new NotFoundError("bookmark not found");
      const data = validate(input, id);
      const result =
        lockVersion === undefined
          ? run(
              `UPDATE bookmarks SET title = ?, title_key = ?, url = ?, normalized_url = ?, description_md = ?, favicon_url = ?, lock_version = lock_version + 1, updated_by = ?, updated_at = ?
               WHERE id = ?`,
              data.title,
              keyOf(data.title),
              data.url,
              data.normalizedUrl,
              data.descriptionMd,
              data.faviconUrl,
              input.userId,
              now(),
              id,
            )
          : run(
              `UPDATE bookmarks SET title = ?, title_key = ?, url = ?, normalized_url = ?, description_md = ?, favicon_url = ?, lock_version = lock_version + 1, updated_by = ?, updated_at = ?
               WHERE id = ? AND lock_version = ?`,
              data.title,
              keyOf(data.title),
              data.url,
              data.normalizedUrl,
              data.descriptionMd,
              data.faviconUrl,
              input.userId,
              now(),
              id,
              lockVersion,
            );
      if (result.changes === 0) throw new StaleError();
      replaceBookmarkTags(id, data.tags);
      recordBookmarkRevision(id, input, input.summary ?? null);
    }),
  );
}

/** 削除する（Wiki の他のデータと同じく、行ごと削除する） */
export function deleteBookmark(id: number) {
  transaction(() => {
    if (!get("SELECT 1 FROM bookmarks WHERE id = ?", id)) throw new NotFoundError("bookmark not found");
    run("DELETE FROM bookmarks WHERE id = ?", id);
    deleteUnusedTags();
  });
}

// ---- 変更履歴 ----

export interface BookmarkRevision {
  id: number;
  bookmarkId: number;
  number: number;
  title: string;
  url: string;
  descriptionMd: string;
  tags: string[];
  userId: number | null;
  userName: string | null;
  source: string | null;
  summary: string | null;
  createdAt: string;
}

interface BookmarkRevisionRow {
  id: number;
  bookmark_id: number;
  number: number;
  title: string;
  url: string;
  description_md: string;
  tags: string;
  user_id: number | null;
  user_name: string | null;
  source: string | null;
  summary: string | null;
  created_at: string;
}

const REVISION_SELECT = `SELECT r.*, COALESCE(u.display_name, u.email) AS user_name FROM bookmark_revisions r LEFT JOIN users u ON u.id = r.user_id`;

// 画面の部品へ渡せるよう、node:sqlite の行は普通のオブジェクトに詰め替える
const mapRevision = (row: BookmarkRevisionRow): BookmarkRevision => ({
  id: row.id,
  bookmarkId: row.bookmark_id,
  number: row.number,
  title: row.title,
  url: row.url,
  descriptionMd: row.description_md,
  tags: row.tags.split(",").filter(Boolean),
  userId: row.user_id,
  userName: row.user_name,
  source: row.source,
  summary: row.summary,
  createdAt: row.created_at,
});

/** 新しい版から順に返す */
export const listBookmarkRevisions = (bookmarkId: number): BookmarkRevision[] =>
  all<BookmarkRevisionRow>(`${REVISION_SELECT} WHERE r.bookmark_id = ? ORDER BY r.number DESC`, bookmarkId).map(mapRevision);

export const getBookmarkRevision = (bookmarkId: number, number: number): BookmarkRevision | undefined => {
  const row = get<BookmarkRevisionRow>(`${REVISION_SELECT} WHERE r.bookmark_id = ? AND r.number = ?`, bookmarkId, number);
  return row && mapRevision(row);
};

/** 過去の版の内容に戻す（新しい版として保存される）。URL が他のリンクと重複するときは ValidationError。変更があれば true、既に同じ内容なら false */
export function restoreBookmarkRevision(bookmarkId: number, number: number, userId: number | null): boolean {
  return transaction(() => {
    const bookmark = getBookmark(bookmarkId);
    const revision = getBookmarkRevision(bookmarkId, number);
    if (!bookmark || !revision) throw new NotFoundError("revision not found");
    // 今の内容と同じなら何もしない（版も更新日時・更新者も変えない）
    if (
      revision.url === bookmark.url &&
      revision.title === bookmark.title &&
      revision.descriptionMd === bookmark.descriptionMd &&
      sameTags(revision.tags.join(","), bookmark.tags.map((t) => t.name).join(","))
    )
      return false;
    updateBookmark(
      bookmarkId,
      {
        url: revision.url,
        title: revision.title,
        descriptionMd: revision.descriptionMd,
        tags: revision.tags.join(","),
        // URL が変わるなら、今のサイトのファビコンは合わないので外す
        faviconUrl: revision.url === bookmark.url ? (bookmark.faviconUrl ?? "") : "",
        userId,
        summary: `第${revision.number}版に復元`,
      },
      bookmark.lockVersion,
    );
    return true;
  });
}

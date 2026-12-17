import type { DatabaseSync } from "node:sqlite";
import { extractMarkdownLinks } from "./markdown-links";

/**
 * ページ本文中の外部リンク（http / https）を page_external_links に書き直す。
 * ページの削除（ゴミ箱移動を含む）は外部キーの ON DELETE CASCADE で自動削除される。
 */
export function writePageExternalLinks(db: DatabaseSync, pageId: number, body: string) {
  db.prepare("DELETE FROM page_external_links WHERE page_id = ?").run(pageId);
  const links = extractMarkdownLinks(body);
  if (!links.length) return;
  const insert = db.prepare("INSERT INTO page_external_links (page_id, normalized_url, url, label) VALUES (?, ?, ?, ?)");
  for (const link of links) insert.run(pageId, link.normalizedUrl, link.url, link.label);
}

/** すべてのページの外部リンク索引を作り直す（マイグレーション時） */
export function rebuildPageExternalLinks(db: DatabaseSync) {
  db.exec("DELETE FROM page_external_links");
  for (const page of db.prepare("SELECT id, body FROM pages").all() as { id: number; body: string }[]) {
    writePageExternalLinks(db, page.id, page.body);
  }
}

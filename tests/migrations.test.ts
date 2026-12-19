import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATION_BACKFILLS, MIGRATIONS } from "@/lib/migrations";

describe("マイグレーション", () => {
  it("ユーザー名のユーザーをメールアドレスに、編集者・閲覧者を一般に移行し、全員を有効にする", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(MIGRATIONS[0]);
    db.exec(MIGRATIONS[1]);
    const insert = db.prepare(
      "INSERT INTO users (username, username_key, password_hash, role, created_at, updated_at) VALUES (?, ?, 'x', ?, 't', 't')",
    );
    insert.run("wikiadmin", "wikiadmin", "admin");
    insert.run("Taro", "taro", "editor");
    insert.run("hana@example.org", "hana@example.org", "viewer");

    for (const sql of MIGRATIONS.slice(2)) db.exec(sql);

    const rows = db.prepare("SELECT email, email_key, role, status FROM users ORDER BY id").all();
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { email: "admin@example.com", email_key: "admin@example.com", role: "admin", status: "active" },
      { email: "Taro@example.com", email_key: "taro@example.com", role: "general", status: "active" },
      { email: "hana@example.org", email_key: "hana@example.org", role: "general", status: "active" },
    ]);
    // メールアドレスは大文字・小文字を区別せず一意
    expect(() =>
      db.prepare("INSERT INTO users (email, email_key, password_hash, created_at, updated_at) VALUES ('X', 'taro@example.com', 'x', 't', 't')").run(),
    ).toThrow(/UNIQUE/);
  });

  it("既存のデータベースにリンク集のテーブルを追加し、同じ URL・同じタグの重複を防ぐ", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    for (const sql of MIGRATIONS.slice(0, 3)) db.exec(sql);
    db.prepare("INSERT INTO tags (name, name_key) VALUES ('開発', '開発')").run();
    for (const sql of MIGRATIONS.slice(3)) db.exec(sql);

    const insert = db.prepare(
      "INSERT INTO bookmarks (title, title_key, url, normalized_url, created_at, updated_at) VALUES ('A', 'a', 'https://a.example/', 'https://a.example', 't', 't')",
    );
    const id = Number(insert.run().lastInsertRowid);
    expect(() => insert.run()).toThrow(/UNIQUE/);
    db.prepare("INSERT INTO bookmark_taggings (bookmark_id, tag_id) VALUES (?, 1)").run(id);
    expect(() => db.prepare("INSERT INTO bookmark_taggings (bookmark_id, tag_id) VALUES (?, 1)").run(id)).toThrow(/UNIQUE|PRIMARY/);
    // リンクを消すと、タグ付けも消える
    db.prepare("DELETE FROM bookmarks WHERE id = ?").run(id);
    expect(db.prepare("SELECT COUNT(*) AS n FROM bookmark_taggings").get()).toEqual(expect.objectContaining({ n: 0 }));
  });

  it("既存のデータベースにゴミ箱のテーブルを追加し、同じ項目の二重退避を防ぐ", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    const trashIndex = MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE trash_items"));
    expect(trashIndex).toBeGreaterThanOrEqual(0);
    for (const sql of MIGRATIONS.slice(0, trashIndex)) db.exec(sql);
    db.prepare("INSERT INTO users (email, email_key, password_hash, created_at, updated_at) VALUES ('a@example.com', 'a@example.com', 'x', 't', 't')").run();
    db.prepare("INSERT INTO pages (title, title_key, created_at, updated_at) VALUES ('P', 'p', 't', 't')").run();

    db.exec(MIGRATIONS[trashIndex]);

    // 既存のデータはそのまま
    expect(db.prepare("SELECT COUNT(*) AS n FROM pages").get()).toEqual(expect.objectContaining({ n: 1 }));
    const insert = db.prepare("INSERT INTO trash_items (kind, item_id, title, payload, deleted_by, deleted_at) VALUES (?, ?, 'T', '{}', 1, 't')");
    insert.run("page", 5);
    insert.run("bookmark", 5);
    expect(() => insert.run("page", 5)).toThrow(/UNIQUE/);
    // 削除した人のユーザーを消しても、ゴミ箱の項目は残る
    db.prepare("DELETE FROM users WHERE id = 1").run();
    expect(db.prepare("SELECT deleted_by FROM trash_items WHERE kind = 'page'").get()).toEqual(expect.objectContaining({ deleted_by: null }));
  });

  it("既存のデータベースに MCP 書き込みの設定・版の書き込み元・監査ログを追加する（既存の行は壊さない）", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    const index = MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE api_write_logs"));
    expect(index).toBeGreaterThanOrEqual(0);
    // ゴミ箱のマイグレーションより後ろにあること（この後にマイグレーションが増えても壊れない）
    expect(index).toBeGreaterThan(MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE trash_items")));
    for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
    db.prepare("INSERT INTO settings (id) VALUES (1)").run();
    db.prepare("INSERT INTO users (email, email_key, password_hash, created_at, updated_at) VALUES ('a@example.com', 'a@example.com', 'x', 't', 't')").run();
    db.prepare("INSERT INTO pages (title, title_key, created_at, updated_at) VALUES ('P', 'p', 't', 't')").run();
    db.prepare("INSERT INTO revisions (page_id, number, title, body, created_at) VALUES (1, 1, 'P', '', 't')").run();

    db.exec(MIGRATIONS[index]);

    // 既存の設定は書き込み無効、既存の版は画面からのもの
    expect(db.prepare("SELECT mcp_write_enabled FROM settings WHERE id = 1").get()).toEqual(expect.objectContaining({ mcp_write_enabled: 0 }));
    expect(db.prepare("SELECT source FROM revisions").get()).toEqual(expect.objectContaining({ source: null }));
    // api_token_id は外部キーではないので、トークンがなくても記録できる。ユーザーを消してもログは残る
    db.prepare(
      "INSERT INTO api_write_logs (api_token_id, token_name, user_id, tool, target_kind, target_id, created_at) VALUES (99, 'T', 1, 'create_page', 'page', 1, 't')",
    ).run();
    db.prepare("DELETE FROM users WHERE id = 1").run();
    expect(db.prepare("SELECT user_id FROM api_write_logs").get()).toEqual(expect.objectContaining({ user_id: null }));
  });

  it("既存のリンクがあるデータベースにリンクの変更履歴を追加すると、今の内容が第 1 版になる", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    const index = MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE bookmark_revisions"));
    expect(index).toBeGreaterThan(MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE api_write_logs")));
    for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
    db.prepare("INSERT INTO users (email, email_key, password_hash, created_at, updated_at) VALUES ('a@example.com', 'a@example.com', 'x', 't', 't')").run();
    db.prepare(
      "INSERT INTO bookmarks (title, title_key, url, normalized_url, description_md, created_by, updated_by, created_at, updated_at) VALUES ('B', 'b', 'https://e.com/', 'e.com', '説明', 1, 1, 'c', 'u')",
    ).run();
    db.prepare("INSERT INTO tags (name, name_key) VALUES ('t1', 't1'), ('t2', 't2')").run();
    db.prepare("INSERT INTO bookmark_taggings (bookmark_id, tag_id) VALUES (1, 1), (1, 2)").run();

    db.exec(MIGRATIONS[index]);

    expect(db.prepare("SELECT number, title, url, description_md, tags, user_id, source, summary, created_at FROM bookmark_revisions").all()).toEqual([
      expect.objectContaining({ number: 1, title: "B", url: "https://e.com/", description_md: "説明", tags: "t1,t2", user_id: 1, source: null, created_at: "u" }),
    ]);
  });

  it("ページの版番号を足し、既存の第 N 版を 0.1.(N-1) にする", () => {
    const db = new DatabaseSync(":memory:");
    const index = MIGRATIONS.findIndex((sql) => sql.includes("ADD COLUMN version"));
    expect(index).toBeGreaterThan(MIGRATIONS.findIndex((sql) => sql.includes("ADD COLUMN lock_version")));
    for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
    db.prepare("INSERT INTO pages (title, title_key, created_at, updated_at) VALUES ('P', 'p', 't', 't')").run();
    db.prepare("INSERT INTO revisions (page_id, number, title, body, created_at) VALUES (1, 1, 'P', '', 't'), (1, 2, 'P', '', 't'), (1, 3, 'P', '', 't')").run();

    db.exec(MIGRATIONS[index]);

    expect(db.prepare("SELECT version FROM revisions ORDER BY number").all().map((r) => r.version)).toEqual(["0.1.0", "0.1.1", "0.1.2"]);
  });

  it("版にタグとフォルダの列を足す。既存の版は NULL（記録前の版）のまま残す", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    const index = MIGRATIONS.findIndex((sql) => sql.includes("ALTER TABLE revisions ADD COLUMN tags"));
    expect(index).toBeGreaterThan(MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE page_likes")));
    for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
    db.prepare("INSERT INTO pages (title, title_key, created_at, updated_at) VALUES ('P', 'p', 't', 't')").run();
    db.prepare("INSERT INTO revisions (page_id, number, title, body, created_at) VALUES (1, 1, 'P', '本文', 't')").run();

    db.exec(MIGRATIONS[index]);

    expect({ ...db.prepare("SELECT title, body, tags, folder_id FROM revisions").get() }).toEqual({ title: "P", body: "本文", tags: null, folder_id: null });
  });

  it("ファイルに URL 用の鍵の列を足し、既存のファイルへ重ならない鍵を割り当てる（他の値は変えない）", () => {
    const db = new DatabaseSync(":memory:");
    const keyIndex = MIGRATIONS.findIndex((sql) => sql.includes("ADD COLUMN access_key"));
    expect(keyIndex).toBeGreaterThanOrEqual(0);
    for (const sql of MIGRATIONS.slice(0, keyIndex)) db.exec(sql);
    const insert = db.prepare("INSERT INTO uploads (filename, content_type, byte_size, storage_key, created_at) VALUES (?, 'text/plain', 1, ?, 't')");
    insert.run("a.txt", "k1");
    insert.run("b.txt", "k2");
    const before = db.prepare("SELECT id, filename, content_type, byte_size, storage_key, user_id, created_at FROM uploads ORDER BY id").all();

    db.exec(MIGRATIONS[keyIndex]);
    MIGRATION_BACKFILLS[keyIndex](db);

    const rows = db.prepare("SELECT * FROM uploads ORDER BY id").all() as { access_key: string }[];
    expect(rows.map(({ access_key: _key, ...rest }) => rest)).toEqual(before);
    for (const row of rows) expect(row.access_key).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(new Set(rows.map((r) => r.access_key)).size).toBe(2);
    // 2 回目の実行では、割り当て済みの鍵を変えない
    MIGRATION_BACKFILLS[keyIndex](db);
    expect((db.prepare("SELECT access_key FROM uploads ORDER BY id").all() as { access_key: string }[]).map((r) => r.access_key)).toEqual(rows.map((r) => r.access_key));
    // 鍵は重複できない（未割り当ての NULL は複数あってよい）
    expect(() => db.prepare("UPDATE uploads SET access_key = ? WHERE id = 2").run(rows[0].access_key)).toThrow(/UNIQUE/);
  });

  it("セッションに最終利用日時の列を足す（既存のセッションはそのまま使え、値は変えない）", () => {
    const db = new DatabaseSync(":memory:");
    const index = MIGRATIONS.findIndex((sql) => sql.includes("ADD COLUMN last_seen_at"));
    expect(index).toBeGreaterThanOrEqual(0);
    for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
    db.exec("PRAGMA foreign_keys = OFF"); // ユーザーの行は用意しない
    db.exec("INSERT INTO sessions (id, user_id, pending_mfa, created_at, expires_at) VALUES ('s1', 1, 0, '2026-01-01T00:00:00.000Z', '2026-01-15T00:00:00.000Z')");
    const before = db.prepare("SELECT * FROM sessions").all();

    db.exec(MIGRATIONS[index]);
    expect(MIGRATION_BACKFILLS[index]).toBeUndefined();
    expect(db.prepare("SELECT * FROM sessions").all()).toEqual(before.map((row) => ({ ...row, last_seen_at: null })));
  });

  it("セッション期限切れ用の索引と、リンク集の lock_version 列を足す", () => {
    const db = new DatabaseSync(":memory:");
    const index = MIGRATIONS.findIndex((sql) => sql.includes("index_sessions_on_expires_at"));
    expect(index).toBeGreaterThanOrEqual(0);
    for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
    db.exec(
      "INSERT INTO bookmarks (title, title_key, url, normalized_url, created_at, updated_at) VALUES ('B', 'b', 'https://b.example/', 'https://b.example', 't', 't')",
    );

    db.exec(MIGRATIONS[index]);
    expect(db.prepare("SELECT lock_version FROM bookmarks").get()).toEqual(expect.objectContaining({ lock_version: 0 }));
    const idx = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'index_sessions_on_expires_at'").get();
    expect(idx).toBeDefined();
  });

  it("移行は追加の順に並ぶ（版のタグ・フォルダ → ファイルの鍵 → セッションの最終利用日時 → セッション索引とリンクの楽観ロック → ページの版番号）", () => {
    const at = (needle: string) => MIGRATIONS.findIndex((sql) => sql.includes(needle));
    const order = [
      at("ALTER TABLE revisions ADD COLUMN tags"),
      at("ADD COLUMN access_key"),
      at("ADD COLUMN last_seen_at"),
      at("index_sessions_on_expires_at"),
      at("ADD COLUMN version"),
    ];
    expect(order[0]).toBeGreaterThanOrEqual(0);
    expect(order).toEqual([0, 1, 2, 3, 4].map((offset) => order[0] + offset));
  });

  it("obsidian-tags-front-matter 移行で旧形式（tags: a b）を Obsidian YAML リストへ変換し、既存 Obsidian 形式は保つ", () => {
    const db = new DatabaseSync(":memory:");
    const index = MIGRATIONS.findIndex((sql) => sql.includes("obsidian-tags-front-matter"));
    expect(index).toBeGreaterThan(MIGRATIONS.findIndex((sql) => sql.includes("tags-front-matter")));
    for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
    const ts = "2026-04-15T00:00:00.000Z";
    db.prepare("INSERT INTO pages (title, title_key, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      "旧形式",
      "旧形式",
      "---\ntitle: old\ntags: 女 1課\n---\n本文",
      ts,
      ts,
    );
    const obsidianBody = '---\ntitle: "つけ麺"\ntags:\n  - "recipe"\n---\n本文';
    db.prepare("INSERT INTO pages (title, title_key, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      "Obsidian",
      "obsidian",
      obsidianBody,
      ts,
      ts,
    );
    db.exec(MIGRATIONS[index]);
    MIGRATION_BACKFILLS[index]?.(db);
    const legacy = db.prepare("SELECT body FROM pages WHERE title = ?").get("旧形式") as { body: string };
    const obsidian = db.prepare("SELECT body FROM pages WHERE title = ?").get("Obsidian") as { body: string };
    expect(legacy.body).toBe("---\ntitle: old\ntags:\n  - 女\n  - 1課\n---\n本文");
    expect(obsidian.body).toBe(obsidianBody);
  });

  it("フォルダ・アップロード・リビジョン参照用の索引を追加する", () => {
    const db = new DatabaseSync(":memory:");
    const index = MIGRATIONS.findIndex((sql) => sql.includes("index_folders_on_parent_id"));
    expect(index).toBeGreaterThan(MIGRATIONS.findIndex((sql) => sql.includes("obsidian-tags-front-matter")));
    for (const sql of MIGRATIONS.slice(0, index + 1)) db.exec(sql);
    const names = (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ('index_folders_on_parent_id', 'index_uploads_on_created_at_id', 'index_revisions_on_user_id')")
        .all() as { name: string }[]
    )
      .map((r) => r.name)
      .sort();
    expect(names).toEqual(["index_folders_on_parent_id", "index_revisions_on_user_id", "index_uploads_on_created_at_id"]);
  });

  it("ページ内外部リンクの索引テーブルを追加し、既存ページの Markdown から自動バックフィルする", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    const index = MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE page_external_links"));
    expect(index).toBeGreaterThanOrEqual(0);
    for (const sql of MIGRATIONS.slice(0, index)) db.exec(sql);
    const ts = "2026-04-15T00:00:00.000Z";
    db.prepare("INSERT INTO pages (title, title_key, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      "既存ページ",
      "既存ページ",
      "参考: [公式サイト](https://backfill.example.com/guide/) と `https://code.example.com/`",
      ts,
      ts,
    );

    db.exec(MIGRATIONS[index]);
    MIGRATION_BACKFILLS[index]?.(db);

    const rows = db.prepare("SELECT page_id, normalized_url, label FROM page_external_links").all();
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { page_id: 1, normalized_url: "https://backfill.example.com/guide", label: "公式サイト" },
    ]);
    // ページを消すと外部キー CASCADE で索引も消える
    db.prepare("DELETE FROM pages WHERE id = 1").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM page_external_links").get()).toEqual(expect.objectContaining({ n: 0 }));
  });
});

import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import {
  formatYamlScalar,
  frontMatterTags,
  hasLegacyFrontMatterTags,
  joinFrontMatter,
  setFrontMatterTags,
  splitFrontMatter,
  stripFrontMatter,
  tagHref,
} from "@/lib/front-matter";
import { renderMarkdown } from "@/lib/markdown";
import { createPage, getPage, tagList, updatePage } from "@/lib/pages";

describe("Obsidian 互換 front matter", () => {
  it("Obsidian の標準 YAML リスト・フロー配列・旧形式を読み取れる", () => {
    // Obsidian Web Clipper などが出力するフル front matter
    const obsidianNote = [
      "---",
      'title: "【レシピ】昆布水つけ麺の作りかた【丹波黒鶏】"',
      'category: "レシピ"',
      "tags:",
      '  - "clippings"',
      '  - "recipe"',
      '  - "cooking"',
      '  - "ramen"',
      '  - "tsukemen"',
      '  - "レシピ"',
      '  - "料理"',
      "created: 2026-04-15",
      "published: 2025-05-06",
      'source: "https://www.men-to-choujin.com/entry/konbusui-tukemen"',
      "author:",
      '  - "[[こむぎ]]"',
      'description: "どうも！こむぎです！"',
      "---",
      "本文",
    ].join("\n");
    expect(frontMatterTags(obsidianNote)).toEqual(["clippings", "recipe", "cooking", "ramen", "tsukemen", "レシピ", "料理"]);
    expect(hasLegacyFrontMatterTags(obsidianNote)).toBe(false);

    // ブロックリスト（インデントなし・クォート各種・# 接頭辞・ネストタグ・コメント・空行）
    expect(
      frontMatterTags(
        [
          "---",
          "tags: # inline comment",
          "- plain",
          "  # group comment",
          '  - "#hashed"',
          "  - 'it''s-tag'",
          "  - inbox/to-read # trailing comment",
          "",
          '  - "a\\"b"',
          "other: 1",
          "---",
          "本文",
        ].join("\n"),
      ),
    ).toEqual(["plain", "hashed", "it's-tag", "inbox/to-read", 'a"b']);

    // フロー配列（単一行・複数行・空配列）
    expect(frontMatterTags('---\ntitle: x\ntags: [a, "b", \'c\']\n---\n')).toEqual(["a", "b", "c"]);
    expect(frontMatterTags('---\ntags: [\n  "clippings", # comment\n  "recipe",\n]\n---\n')).toEqual(["clippings", "recipe"]);
    expect(frontMatterTags("---\ntags: []\n---\n")).toEqual([]);
    expect(frontMatterTags("---\ntags:\nother: 1\n---\n")).toEqual([]);
    expect(frontMatterTags("---\ntags: null\n---\n")).toEqual([]);

    // 大文字小文字の揺れ（Tags:）・非推奨の単数形（tag:）・旧形式（tags: a b c）
    expect(frontMatterTags("---\nTags:\n  - A\n---\n")).toEqual(["A"]);
    expect(frontMatterTags("---\ntag:\n  - legacy\n---\n")).toEqual(["legacy"]);
    expect(hasLegacyFrontMatterTags("---\ntag:\n  - legacy\n---\n")).toBe(true);
    expect(frontMatterTags("---\ntags: hoge fuga piyo\n---\n本文")).toEqual(["hoge", "fuga", "piyo"]);
    expect(hasLegacyFrontMatterTags("---\ntags: hoge fuga piyo\n---\n本文")).toBe(true);

    // ネストされたオブジェクト内の tags は無視し、トップレベルのみ対象とする
    expect(frontMatterTags("---\nmeta:\n  tags:\n    - nested\n---\n本文")).toBeNull();
    expect(frontMatterTags("---\ntitle: x\n---\n本文")).toBeNull();
    expect(frontMatterTags("本文だけ\n---\ntags:\n  - a\n---")).toBeNull();
  });

  it("区切り文字（--- / ... / UTF-8 BOM / CRLF / 行中の --- / 空の front matter）を正しく扱う", () => {
    expect(splitFrontMatter("\uFEFF---\r\ntags:\r\n  - a\r\n---\r\n本文")).toEqual({ yaml: "tags:\n  - a", content: "本文" });
    expect(splitFrontMatter("---  \ntags:\n  - a\n...  \n本文")).toEqual({ yaml: "tags:\n  - a", content: "本文" });
    expect(splitFrontMatter("---\n---\n本文")).toEqual({ yaml: "", content: "本文" });
    // 値の中に --- があっても途中で閉じない
    expect(splitFrontMatter("---\ntitle: foo---\ntags:\n  - a\n---\n本文")).toEqual({
      yaml: "title: foo---\ntags:\n  - a",
      content: "本文",
    });
    expect(joinFrontMatter("", "本文")).toBe("---\n---\n本文");
    expect(joinFrontMatter("title: x", "本文")).toBe("---\ntitle: x\n---\n本文");
    expect(joinFrontMatter(null, "本文")).toBe("本文");
  });

  it("YAML 1.1 / 1.2・Obsidian で型が変わったり壊れたりする値だけを安全にクォートする", () => {
    expect(formatYamlScalar("recipe")).toBe("recipe");
    expect(formatYamlScalar("レシピ")).toBe("レシピ");
    expect(formatYamlScalar("1課")).toBe("1課");
    expect(formatYamlScalar("inbox/to-read")).toBe("inbox/to-read");
    expect(formatYamlScalar("true")).toBe('"true"');
    expect(formatYamlScalar("null")).toBe('"null"');
    expect(formatYamlScalar("yes")).toBe('"yes"');
    expect(formatYamlScalar("1984")).toBe('"1984"');
    expect(formatYamlScalar("2026-04-15")).toBe('"2026-04-15"');
    expect(formatYamlScalar("[[こむぎ]]")).toBe('"[[こむぎ]]"');
    expect(formatYamlScalar("-dash")).toBe('"-dash"');
    expect(formatYamlScalar("a: b")).toBe('"a: b"');
    expect(formatYamlScalar('a"b\\c')).toBe('"a\\"b\\\\c"');
  });

  it("書き換えは Obsidian 標準の YAML ブロックリスト形式で行い、ほかの項目やコメントをそのまま残す", () => {
    expect(setFrontMatterTags("本文", ["a", "b"])).toBe("---\ntags:\n  - a\n  - b\n---\n本文");
    expect(setFrontMatterTags("---\ntitle: x\ntags: a\n---\n本文", ["a", "c"])).toBe("---\ntitle: x\ntags:\n  - a\n  - c\n---\n本文");
    expect(setFrontMatterTags("---\ntags:\n  - a\ntitle: x\n---\n本文", ["z"])).toBe("---\ntags:\n  - z\ntitle: x\n---\n本文");
    // 複数行フロー配列やインデントなしのブロックリスト、コメント直前も壊さず置換する
    expect(setFrontMatterTags('---\ntags: [\n  "a",\n  "b"\n]\n# next\ncreated: 2026-04-15\n---\n本文', ["c"])).toBe(
      "---\ntags:\n  - c\n# next\ncreated: 2026-04-15\n---\n本文",
    );
    expect(setFrontMatterTags("---\ntags:\n- a\n# keep\ncreated: 2026-04-15\n---\n本文", ["b"])).toBe(
      "---\ntags:\n  - b\n# keep\ncreated: 2026-04-15\n---\n本文",
    );
    // 非推奨の tag: は正規の tags: に移行する
    expect(setFrontMatterTags("---\ntag: old\n---\n本文", ["new"])).toBe("---\ntags:\n  - new\n---\n本文");
    // 空にすると tags を消し、ほかに項目がなければ front matter ごと消す
    expect(setFrontMatterTags("---\ntitle: x\ntags:\n  - a\n---\n本文", [])).toBe("---\ntitle: x\n---\n本文");
    expect(setFrontMatterTags("---\ntags:\n  - a\n---\n本文", [])).toBe("本文");
    // 先頭の # を外し、ネストタグの / は正規化して残す・重複はそろえる
    expect(setFrontMatterTags("", ["#a b", "A", "/c//d/", "1984"])).toBe('---\ntags:\n  - a\n  - b\n  - c/d\n  - "1984"\n---\n');
    expect(tagHref("inbox/to-read")).toBe("/tags/inbox/to-read");
    expect(tagHref("料理/ラーメン")).toBe("/tags/%E6%96%99%E7%90%86/%E3%83%A9%E3%83%BC%E3%83%A1%E3%83%B3");
  });

  it("表示では front matter を出さない", () => {
    getDb();
    expect(stripFrontMatter("---\ntags:\n  - a\n---\n# 見出し")).toBe("# 見出し");
    const html = renderMarkdown("---\ntags:\n  - secret-tag\n---\n本文です");
    expect(html).toContain("本文です");
    expect(html).not.toContain("secret-tag");
  });

  it("ページのタグは本文の front matter から作り、タグ保存時に旧形式も Obsidian 形式へそろえる", () => {
    const obsidianBody = [
      "---",
      'title: "つけ麺"',
      "tags:",
      '  - "recipe"',
      '  - "料理"',
      "created: 2026-04-15",
      "---",
      "本文",
    ].join("\n");
    const id = createPage({ title: "Obsidian のページ", body: obsidianBody, folderId: null, position: 0, userId: null });
    expect(tagList(id).split(", ").sort()).toEqual(["recipe", "料理"]);
    // すでに Obsidian 形式ならクォートスタイルを含めて元のまま保つ
    expect(getPage(id)!.body).toBe(obsidianBody);

    // 旧形式で保存されていたページも、tags 付きで更新すれば Obsidian 形式になる
    const legacyId = createPage({ title: "旧形式ページ", body: "---\ntags: 甲 乙\n---\n本文", folderId: null, position: 0, userId: null });
    expect(tagList(legacyId).split(", ").sort()).toEqual(["乙", "甲"]);
    updatePage(
      legacyId,
      { title: "旧形式ページ", body: getPage(legacyId)!.body, folderId: null, position: 0, tags: "甲, 乙", userId: null },
      getPage(legacyId)!.lockVersion,
    );
    expect(getPage(legacyId)!.body).toBe("---\ntags:\n  - 甲\n  - 乙\n---\n本文");
  });
});

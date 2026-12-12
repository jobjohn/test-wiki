import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { frontMatterTags, setFrontMatterTags, stripFrontMatter } from "@/lib/front-matter";
import { renderMarkdown } from "@/lib/markdown";
import { createPage, getPage, tagList } from "@/lib/pages";

describe("front matter のタグ", () => {
  it("tags: a b c を読み、YAML の配列や並びの書き方も受け付ける", () => {
    expect(frontMatterTags("---\ntags: hoge fuga piyo\n---\n本文")).toEqual(["hoge", "fuga", "piyo"]);
    expect(frontMatterTags("---\ntitle: x\ntags: [a, \"b\"]\n---\n")).toEqual(["a", "b"]);
    expect(frontMatterTags("---\ntags:\n  - a\n  - b\nother: 1\n---\n")).toEqual(["a", "b"]);
    expect(frontMatterTags("---\ntitle: x\n---\n本文")).toBeNull();
    expect(frontMatterTags("本文だけ\n---\ntags: a\n---")).toBeNull();
  });

  it("書き換えは tags の行だけを変え、ほかの項目と本文はそのまま残す", () => {
    expect(setFrontMatterTags("本文", ["a", "b"])).toBe("---\ntags: a b\n---\n本文");
    expect(setFrontMatterTags("---\ntitle: x\ntags: a\n---\n本文", ["a", "c"])).toBe("---\ntitle: x\ntags: a c\n---\n本文");
    expect(setFrontMatterTags("---\ntags:\n  - a\ntitle: x\n---\n本文", ["z"])).toBe("---\ntags: z\ntitle: x\n---\n本文");
    // 空にすると tags を消し、ほかに項目がなければ front matter ごと消す
    expect(setFrontMatterTags("---\ntitle: x\ntags: a\n---\n本文", [])).toBe("---\ntitle: x\n---\n本文");
    expect(setFrontMatterTags("---\ntags: a\n---\n本文", [])).toBe("本文");
    // 区切り文字やスラッシュを含む名前、重複はそろえる
    expect(setFrontMatterTags("", ["a b", "A", "c/d"])).toBe("---\ntags: a b cd\n---\n");
  });

  it("表示では front matter を出さない", () => {
    getDb();
    expect(stripFrontMatter("---\ntags: a\n---\n# 見出し")).toBe("# 見出し");
    const html = renderMarkdown("---\ntags: secret-tag\n---\n本文です");
    expect(html).toContain("本文です");
    expect(html).not.toContain("secret-tag");
  });

  it("ページのタグは本文の front matter から作る", () => {
    const id = createPage({ title: "front matter のページ", body: "---\ntags: 甲 乙\n---\n本文", folderId: null, position: 0, userId: null });
    expect(tagList(id).split(", ").sort()).toEqual(["乙", "甲"]);
    expect(getPage(id)!.body).toBe("---\ntags: 甲 乙\n---\n本文");
  });
});

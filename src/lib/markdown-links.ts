import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { normalizeUrl, parseHttpUrl } from "./bookmark-utils";
import { stripFrontMatter } from "./front-matter";
import { squish } from "./text";

export interface ExtractedMarkdownLink {
  url: string;
  normalizedUrl: string;
  /** リンクの表示テキスト（裸 URL のように URL と同じ場合は空文字） */
  label: string;
}

interface MdNode {
  type: string;
  url?: string;
  title?: string | null;
  value?: string;
  alt?: string;
  identifier?: string;
  children?: MdNode[];
}

const parser = unified().use(remarkParse).use(remarkGfm);

/** Markdown ノード配下のプレーンテキストを連結して取り出す */
function textOf(node: MdNode): string {
  if (node.type === "text" || node.type === "inlineCode") return node.value ?? "";
  if (node.type === "image") return node.alt ?? "";
  if (node.children) return node.children.map(textOf).join("");
  return "";
}

const isSameAsUrl = (label: string, rawUrl: string, normalizedUrl: string) => {
  if (!label) return true;
  if (label === rawUrl) return true;
  const parsed = parseHttpUrl(label);
  return parsed !== null && normalizeUrl(parsed) === normalizedUrl;
};

/**
 * Markdown 本文（front matter・コードブロック・インラインコード・画像を除く）から、
 * http / https のリンクを抽出する。通常の `[文字](URL)`・参照リンク `[文字][id]`・自動リンクに対応する。
 */
export function extractMarkdownLinks(markdown: string): ExtractedMarkdownLink[] {
  const source = stripFrontMatter(markdown);
  if (!source.includes("http://") && !source.includes("https://")) return [];

  const tree = parser.parse(source) as unknown as MdNode;
  const definitions = new Map<string, { url: string; title?: string | null }>();

  visit(tree, "definition", (node: MdNode) => {
    if (node.identifier && node.url) {
      definitions.set(node.identifier.toLowerCase(), { url: node.url, title: node.title });
    }
  });

  const found = new Map<string, ExtractedMarkdownLink>();

  const record = (rawUrl: string | undefined, rawLabel: string, fallbackTitle?: string | null) => {
    if (!rawUrl) return;
    const parsed = parseHttpUrl(rawUrl);
    if (!parsed) return;
    const normalized = normalizeUrl(parsed);
    const cleaned = squish(rawLabel);
    const titleHint = fallbackTitle ? squish(fallbackTitle) : "";
    const label = !isSameAsUrl(cleaned, rawUrl, normalized) ? cleaned : titleHint;

    const existing = found.get(normalized);
    if (!existing) {
      found.set(normalized, { url: rawUrl.trim(), normalizedUrl: normalized, label });
    } else if (!existing.label && label) {
      existing.label = label;
    }
  };

  visit(tree, (node: MdNode) => {
    if (node.type === "link") {
      record(node.url, textOf(node), node.title);
    } else if (node.type === "linkReference" && node.identifier) {
      const def = definitions.get(node.identifier.toLowerCase());
      if (def) record(def.url, textOf(node), def.title);
    }
  });

  return [...found.values()];
}

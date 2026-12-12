// 本文先頭の front matter（YAML）を読み書きする。ページのタグは `tags: hoge fuga piyo` の形でここに置き、本文だけで完結させる。
// ブラウザ（編集画面）とサーバーの両方から使うので、ほかのモジュールに依存しない。

const FRONT_MATTER_RE = /^---\n([\s\S]*?)\n?---[ \t]*(?:\n|$)/;
const TAGS_KEY_RE = /^tags:[ \t]*(.*)$/;
const LIST_ITEM_RE = /^[ \t]+-[ \t]*(.*)$/;

const keyOf = (value: string) => value.trim().normalize("NFKC").toLowerCase();
const unquote = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, "$2");

/** front matter の中身（区切りの --- を除く）と、その後の本文に分ける。front matter がなければ yaml は null */
export function splitFrontMatter(body: string): { yaml: string | null; content: string } {
  const m = FRONT_MATTER_RE.exec(body.replace(/\r\n?/g, "\n"));
  if (!m) return { yaml: null, content: body };
  return { yaml: m[1], content: body.replace(/\r\n?/g, "\n").slice(m[0].length) };
}

/** 表示用に front matter を取り除く */
export const stripFrontMatter = (body: string) => splitFrontMatter(body).content;

/** タグ名をそろえる（区切り文字と / は使えない・50 文字まで・大文字小文字や全角半角の違いは同じタグ） */
export function normalizeTags(names: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names.flatMap((n) => n.split(/[,、，\s　]+/))) {
    const name = raw.replace(/\//g, "").trim().slice(0, 50);
    if (name && !seen.has(keyOf(name))) {
      seen.add(keyOf(name));
      result.push(name);
    }
  }
  return result;
}

/** front matter の tags を読む。`tags: a b c` のほか、YAML の `[a, b]` や `- a` の並びも受け付ける。tags がなければ null */
export function frontMatterTags(body: string): string[] | null {
  const { yaml } = splitFrontMatter(body);
  if (yaml === null) return null;
  const lines = yaml.split("\n");
  const at = lines.findIndex((line) => TAGS_KEY_RE.test(line));
  if (at < 0) return null;
  const inline = TAGS_KEY_RE.exec(lines[at])![1].trim();
  if (inline) return normalizeTags(inline.replace(/^\[|\]$/g, "").split(/[,\s　]+/).map(unquote));
  const items: string[] = [];
  for (const line of lines.slice(at + 1)) {
    const item = LIST_ITEM_RE.exec(line);
    if (!item) break;
    items.push(unquote(item[1]));
  }
  return normalizeTags(items);
}

/** front matter の tags を書き換える（なければ作る）。空にすると tags を消し、ほかの項目もなければ front matter ごと消す */
export function setFrontMatterTags(body: string, tags: string[]): string {
  const names = normalizeTags(tags);
  const line = names.length ? `tags: ${names.join(" ")}` : null;
  const { yaml, content } = splitFrontMatter(body);
  if (yaml === null) return line ? `---\n${line}\n---\n${body}` : body;

  const lines = yaml.split("\n");
  const at = lines.findIndex((l) => TAGS_KEY_RE.test(l));
  if (at < 0) {
    if (line) lines.push(line);
  } else {
    let end = at + 1;
    if (!TAGS_KEY_RE.exec(lines[at])![1].trim()) while (end < lines.length && LIST_ITEM_RE.test(lines[end])) end++;
    lines.splice(at, end - at, ...(line ? [line] : []));
  }
  const rest = lines.join("\n");
  return rest.trim() ? `---\n${rest}\n---\n${content}` : content;
}

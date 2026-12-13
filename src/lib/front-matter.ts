// 本文先頭の front matter（Obsidian 互換 YAML Properties）を読み書きする。
// タグは Obsidian 標準の YAML ブロックリスト形式（tags:\n  - ...）で保存し、本文だけで完結させる。
// ブラウザ（編集画面）とサーバーの両方から使うので、ほかのモジュールに依存しない。

// 先頭（任意の UTF-8 BOM の直後）の --- から、行頭の --- または ... までを front matter として切り出す
const FRONT_MATTER_RE = /^\uFEFF?---[ \t]*\n(?:([\s\S]*?)\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/;
const TAGS_KEY_RE = /^("tags"|'tags'|tags|"tag"|'tag'|tag)[ \t]*:(.*)$/i;
const BLOCK_ITEM_RE = /^[ \t]*-(?:[ \t]+(.*)|[ \t]*)$/;
const BLANK_OR_COMMENT_RE = /^[ \t]*(?:#.*)?$/;

const YAML_BOOL_OR_NULL_RE = /^(?:null|~|true|false|yes|no|on|off)$/i;
const YAML_NUMBER_RE =
  /^[+-]?(?:0x[0-9a-f_]+|0o[0-7_]+|0b[01_]+|\d[\d_]*(?:\.[\d_]*)?(?:e[+-]?\d+)?|\.\d[\d_]*(?:e[+-]?\d+)?|\.(?:inf|nan)|(?:\d+:)+\d+(?:\.\d+)?)$/i;
const YAML_DATE_RE = /^\d{4}-\d{1,2}-\d{1,2}(?:[Tt ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{1,2}(?::?\d{2})?)?)?$/;

const keyOf = (value: string) => value.trim().normalize("NFKC").toLowerCase();

/** ダブルクォート YAML 文字列を先頭から 1 つ読む（YAML 1.2 のエスケープに対応） */
function readDoubleQuoted(text: string, start: number): { value: string; end: number } | null {
  if (text[start] !== '"') return null;
  let out = "";
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') return { value: out, end: i + 1 };
    if (ch === "\\") {
      const next = text[i + 1];
      if (next === undefined) return null;
      i += 2;
      switch (next) {
        case "0":
          out += "\0";
          break;
        case "a":
          out += "\x07";
          break;
        case "b":
          out += "\b";
          break;
        case "t":
        case "\t":
          out += "\t";
          break;
        case "n":
          out += "\n";
          break;
        case "v":
          out += "\v";
          break;
        case "f":
          out += "\f";
          break;
        case "r":
          out += "\r";
          break;
        case "e":
          out += "\x1b";
          break;
        case " ":
        case '"':
        case "/":
        case "\\":
          out += next;
          break;
        case "x": {
          const hex = text.slice(i, i + 2);
          if (/^[0-9a-fA-F]{2}$/.test(hex)) {
            out += String.fromCodePoint(parseInt(hex, 16));
            i += 2;
          } else {
            out += "x";
          }
          break;
        }
        case "u": {
          const hex = text.slice(i, i + 4);
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            out += String.fromCodePoint(parseInt(hex, 16));
            i += 4;
          } else {
            out += "u";
          }
          break;
        }
        case "U": {
          const hex = text.slice(i, i + 8);
          if (/^[0-9a-fA-F]{8}$/.test(hex)) {
            const cp = parseInt(hex, 16);
            out += cp <= 0x10ffff ? String.fromCodePoint(cp) : hex;
            i += 8;
          } else {
            out += "U";
          }
          break;
        }
        default:
          out += next;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return null;
}

/** シングルクォート YAML 文字列を先頭から 1 つ読む（'' を ' として解釈） */
function readSingleQuoted(text: string, start: number): { value: string; end: number } | null {
  if (text[start] !== "'") return null;
  let out = "";
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "'") {
      if (text[i + 1] === "'") {
        out += "'";
        i += 2;
        continue;
      }
      return { value: out, end: i + 1 };
    }
    out += text[i];
    i++;
  }
  return null;
}

/** クォート外の YAML インラインコメント（空白に続く # 以降）を除く */
function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDouble) {
      if (ch === "\\") {
        i++;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'") {
        if (line[i + 1] === "'") i++;
        else inSingle = false;
      }
      continue;
    }
    if (ch === '"') {
      inDouble = true;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === "#" && (i === 0 || line[i - 1] === " " || line[i - 1] === "\t")) {
      return line.slice(0, i);
    }
  }
  return line;
}

/** YAML スカラー（クォートあり・なし・コメント・null）を文字列として読む。空や null は null */
function parseYamlScalar(raw: string): string | null {
  const trimmed = raw.trimStart();
  if (!trimmed || trimmed.startsWith("#")) return null;
  if (trimmed.startsWith('"')) {
    const parsed = readDoubleQuoted(trimmed, 0);
    if (parsed) return parsed.value;
  }
  if (trimmed.startsWith("'")) {
    const parsed = readSingleQuoted(trimmed, 0);
    if (parsed) return parsed.value;
  }
  const plain = stripInlineComment(trimmed).trim();
  if (!plain || /^(?:null|~)$/i.test(plain)) return null;
  return plain;
}

/** YAML フロー配列（[a, "b", 'c']、複数行も可）を読む */
function parseFlowSequence(text: string): { items: string[]; closed: boolean } {
  const items: string[] = [];
  let i = text.indexOf("[");
  if (i < 0) return { items, closed: false };
  i++;
  let tokenStart = i;
  let inSingle = false;
  let inDouble = false;

  const pushToken = (end: number) => {
    const slice = text.slice(tokenStart, end).trim();
    if (!slice) return;
    const value = parseYamlScalar(slice);
    if (value !== null) items.push(value);
  };

  while (i < text.length) {
    const ch = text[i];
    if (inDouble) {
      if (ch === "\\") i++;
      else if (ch === '"') inDouble = false;
      i++;
      continue;
    }
    if (inSingle) {
      if (ch === "'") {
        if (text[i + 1] === "'") i++;
        else inSingle = false;
      }
      i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === ",") {
      pushToken(i);
      tokenStart = i + 1;
    } else if (ch === "]") {
      pushToken(i);
      return { items, closed: true };
    }
    i++;
  }
  pushToken(text.length);
  return { items, closed: false };
}

/** YAML 1.1 / 1.2 と Obsidian Properties で安全に文字列として解釈されるよう、必要な値だけダブルクォートする */
export function formatYamlScalar(value: string): string {
  const needsQuotes =
    value === "" ||
    /^\s|\s$/.test(value) ||
    /[\u0000-\u001f\u007f-\u009f]/.test(value) ||
    /^[-?:,[\]{}#&*!|>'"%@`]/.test(value) ||
    /:(?:\s|$)/.test(value) ||
    /\s#/.test(value) ||
    /[[\]{},\\"]/.test(value) ||
    YAML_BOOL_OR_NULL_RE.test(value) ||
    YAML_NUMBER_RE.test(value) ||
    YAML_DATE_RE.test(value);

  if (!needsQuotes) return value;
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

type TagEntry = {
  start: number;
  end: number;
  tags: string[];
  canonicalKey: boolean;
  /** Obsidian Properties で非推奨な旧形式（単数 `tag:` やスカラー `tags: a b`）かどうか */
  legacy: boolean;
};

/** front matter の行配列からトップレベルの tags / tag エントリをすべて見つける */
function findTagEntries(lines: string[]): TagEntry[] {
  const entries: TagEntry[] = [];
  let i = 0;
  while (i < lines.length) {
    const match = TAGS_KEY_RE.exec(lines[i]);
    if (!match) {
      i++;
      continue;
    }
    const rawKey = match[1].replace(/^["']|["']$/g, "").toLowerCase();
    const canonicalKey = rawKey === "tags";
    const rest = stripInlineComment(match[2]).trim();

    if (rest.startsWith("[")) {
      let end = i + 1;
      let combined = rest;
      let parsed = parseFlowSequence(combined);
      while (!parsed.closed && end < lines.length) {
        combined += `\n${stripInlineComment(lines[end])}`;
        end++;
        parsed = parseFlowSequence(combined);
      }
      entries.push({ start: i, end, tags: normalizeTags(parsed.items), canonicalKey, legacy: !canonicalKey });
      i = end;
      continue;
    }

    if (!rest) {
      const items: string[] = [];
      let j = i + 1;
      let lastItemEnd = i + 1;
      while (j < lines.length) {
        if (BLANK_OR_COMMENT_RE.test(lines[j])) {
          j++;
          continue;
        }
        const item = BLOCK_ITEM_RE.exec(lines[j]);
        if (!item) break;
        const value = parseYamlScalar(item[1] ?? "");
        if (value !== null) items.push(value);
        j++;
        lastItemEnd = j;
      }
      entries.push({ start: i, end: lastItemEnd, tags: normalizeTags(items), canonicalKey, legacy: !canonicalKey });
      i = lastItemEnd;
      continue;
    }

    const scalar = parseYamlScalar(rest);
    if (scalar === null) {
      entries.push({ start: i, end: i + 1, tags: [], canonicalKey, legacy: !canonicalKey });
    } else {
      entries.push({ start: i, end: i + 1, tags: normalizeTags([scalar]), canonicalKey, legacy: true });
    }
    i++;
  }
  return entries;
}

/** front matter の中身（区切りの --- を除く）と、その後の本文に分ける。front matter がなければ yaml は null */
export function splitFrontMatter(body: string): { yaml: string | null; content: string } {
  const normalized = body.replace(/\r\n?/g, "\n");
  const m = FRONT_MATTER_RE.exec(normalized);
  if (!m) return { yaml: null, content: body };
  return { yaml: m[1] ?? "", content: normalized.slice(m[0].length) };
}

/** front matter と本文を再び結合する */
export function joinFrontMatter(yaml: string | null, content: string): string {
  if (yaml === null) return content;
  return yaml === "" ? `---\n---\n${content}` : `---\n${yaml}\n---\n${content}`;
}

/** 表示用に front matter を取り除く */
export const stripFrontMatter = (body: string) => splitFrontMatter(body).content;

/** タグページの URL を組み立てる（ネストタグ a/b もそのままパスにする） */
export const tagHref = (name: string) => `/tags/${name.split("/").map(encodeURIComponent).join("/")}`;

/** タグ名をそろえる（先頭の # を除き、ネストタグの / は許可・50 文字まで・大文字小文字や全角半角の違いは同じタグ） */
export function normalizeTags(names: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names.flatMap((n) => n.split(/[,、，\s　]+/))) {
    const name = raw
      .trim()
      .replace(/^#+/, "")
      .replace(/\/+/g, "/")
      .replace(/^\/|\/$/g, "")
      .slice(0, 50)
      .replace(/\/+$/, "");
    if (name && !seen.has(keyOf(name))) {
      seen.add(keyOf(name));
      result.push(name);
    }
  }
  return result;
}

/** front matter の tags を読む。Obsidian の YAML リスト（ブロック / フロー）のほか、旧形式の `tags: a b` や `tag:` も受け付ける。tags がなければ null */
export function frontMatterTags(body: string): string[] | null {
  const { yaml } = splitFrontMatter(body);
  if (yaml === null) return null;
  const entries = findTagEntries(yaml === "" ? [] : yaml.split("\n"));
  if (!entries.length) return null;
  const primary = entries.find((e) => e.canonicalKey) ?? entries[0];
  return primary.tags;
}

/** front matter の tags が Obsidian で非推奨な旧形式（`tags: a b` や `tag:`、重複キー）かどうか */
export function hasLegacyFrontMatterTags(body: string): boolean {
  const { yaml } = splitFrontMatter(body);
  if (yaml === null) return false;
  const entries = findTagEntries(yaml === "" ? [] : yaml.split("\n"));
  return entries.length > 1 || entries.some((e) => e.legacy);
}

/** front matter の tags を Obsidian 標準の YAML リスト形式で書き換える（なければ作る）。空にすると tags を消し、ほかの項目もなければ front matter ごと消す */
export function setFrontMatterTags(body: string, tags: string[]): string {
  const names = normalizeTags(tags);
  const blockLines = names.length ? ["tags:", ...names.map((name) => `  - ${formatYamlScalar(name)}`)] : [];
  const { yaml, content } = splitFrontMatter(body);
  if (yaml === null) return blockLines.length ? `---\n${blockLines.join("\n")}\n---\n${body}` : body;

  const lines = yaml === "" ? [] : yaml.split("\n");
  const entries = findTagEntries(lines);
  if (!entries.length) {
    if (blockLines.length) lines.push(...blockLines);
  } else {
    const primary = entries.find((e) => e.canonicalKey) ?? entries[0];
    // 後ろから差し替えることで、複数の tags / tag エントリがあっても添字がずれない
    for (const entry of [...entries].reverse()) {
      lines.splice(entry.start, entry.end - entry.start, ...(entry === primary ? blockLines : []));
    }
  }
  const rest = lines.join("\n");
  return rest.trim() ? `---\n${rest}\n---\n${content}` : content;
}

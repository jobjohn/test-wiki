import { normalizeTags } from "./front-matter";

/** 連続する空白（全角含む）を 1 つにして前後を除く */
export function squish(value: string): string {
  return value.replace(/[\s　]+/g, " ").trim();
}

/** 大文字小文字・全角半角を区別しない比較用のキー */
export function keyOf(value: string): string {
  return squish(value).normalize("NFKC").toLowerCase();
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function normalizeBody(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

export function now(): string {
  return new Date().toISOString();
}

/** カンマ・読点・空白区切りのタグ入力を分解する */
export function parseTagList(value: string): string[] {
  return normalizeTags([value]);
}

/** RFC 5987（Content-Disposition の filename*）および Markdown URL 用のパーセントエンコード */
export function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

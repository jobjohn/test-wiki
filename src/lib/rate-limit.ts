import { headers } from "next/headers";
import { trustProxy } from "./env";
import { keyOf } from "./text";

interface Bucket {
  timestamps: number[];
  expiresAt: number;
}

const MAX_BUCKETS_PER_NAMESPACE = 5000;
const namespaces = new Map<string, Map<string, Bucket>>();

function namespaceOf(key: string): string {
  const idx = key.indexOf(":");
  return idx > 0 ? key.slice(0, idx) : "default";
}

function bucketsFor(key: string): Map<string, Bucket> {
  const ns = namespaceOf(key);
  let map = namespaces.get(ns);
  if (!map) {
    map = new Map();
    namespaces.set(ns, map);
  }
  return map;
}

/**
 * 接続元 IP（信頼できる場合だけ）。
 * X-Forwarded-For は利用者が自由に付けられるため、TRUST_PROXY=true のときだけ使う。
 * その場合も、手前のリバースプロキシが末尾に追記した値（右端）を採用する（左側は利用者が偽装できる）。
 * 信頼しない場合は null（IP 単位の制限はかけない）。
 */
export function clientIpFrom(h: Pick<Headers, "get">, trusted = trustProxy()): string | null {
  if (!trusted) return null;
  const forwarded = h.get("x-forwarded-for")?.split(",").map((v) => v.trim()).filter(Boolean);
  return forwarded?.at(-1) || h.get("x-real-ip")?.trim() || null;
}

export async function clientIp(): Promise<string | null> {
  return clientIpFrom(await headers());
}

export const LOGIN_IP_LIMIT = { limit: 10, windowMs: 3 * 60_000 };
/** IP が分かるときのメールアドレス単位の上限。1 つの IP からの上限（10 分で約 40 回）より大きくし、単独の攻撃者に他人をロックさせない */
export const LOGIN_USER_LIMIT_WITH_IP = { limit: 60, windowMs: 10 * 60_000 };
/** IP が分からないときのメールアドレス単位の上限（総当たり対策の最後の砦） */
export const LOGIN_USER_LIMIT = { limit: 20, windowMs: 10 * 60_000 };

/** ログイン試行を許可するか。IP が信頼できればまず IP 単位で制限し、メールアドレス単位の制限はゆるめる */
export function allowLoginAttempt(ip: string | null, email: string, at = Date.now()): boolean {
  const user = `login-user:${keyOf(email)}`;
  if (ip === null) return allowAttempt(user, LOGIN_USER_LIMIT.limit, LOGIN_USER_LIMIT.windowMs, at);
  return (
    allowAttempt(`login:${ip}`, LOGIN_IP_LIMIT.limit, LOGIN_IP_LIMIT.windowMs, at) &&
    allowAttempt(user, LOGIN_USER_LIMIT_WITH_IP.limit, LOGIN_USER_LIMIT_WITH_IP.windowMs, at)
  );
}

/** 一定時間内の試行回数を制限する（メモリ内・プロセス単位）。超過したら false */
export function allowAttempt(key: string, limit: number, windowMs: number, at = Date.now()): boolean {
  const buckets = bucketsFor(key);
  const existing = buckets.get(key);
  const recent = (existing?.timestamps ?? []).filter((t) => t > at - windowMs);
  if (recent.length >= limit) {
    buckets.delete(key);
    buckets.set(key, { timestamps: recent, expiresAt: recent[recent.length - 1] + windowMs });
    return false;
  }
  if (!existing && buckets.size >= MAX_BUCKETS_PER_NAMESPACE) {
    for (const [k, entry] of buckets) {
      if (entry.expiresAt <= at) buckets.delete(k);
    }
    // 掃除してもなお上限に達している場合は、既存キーを追い出して制限を無効化しないよう新規キーを拒否する（フェイルクローズ）
    if (buckets.size >= MAX_BUCKETS_PER_NAMESPACE) return false;
  }
  recent.push(at);
  buckets.delete(key);
  buckets.set(key, { timestamps: recent, expiresAt: at + windowMs });
  return true;
}

export function resetAttempts(key: string) {
  namespaces.get(namespaceOf(key))?.delete(key);
}

import { afterEach, describe, expect, it } from "vitest";
import {
  allowAttempt,
  allowLoginAttempt,
  clientIpFrom,
  LOGIN_IP_LIMIT,
  LOGIN_USER_LIMIT,
  LOGIN_USER_LIMIT_WITH_IP,
  resetAttempts,
} from "@/lib/rate-limit";
import { trustProxy } from "@/lib/env";

const headersOf = (init: Record<string, string>) => new Headers(init);

describe("接続元 IP", () => {
  afterEach(() => {
    delete process.env.TRUST_PROXY;
  });

  it("TRUST_PROXY が無ければ X-Forwarded-For を使わない", () => {
    expect(clientIpFrom(headersOf({ "x-forwarded-for": "1.2.3.4" }), false)).toBeNull();
    expect(clientIpFrom(headersOf({ "x-real-ip": "1.2.3.4" }), false)).toBeNull();
  });

  it("TRUST_PROXY=true ならプロキシが追記した右端の値を使う（左側は偽装できる）", () => {
    expect(clientIpFrom(headersOf({ "x-forwarded-for": "6.6.6.6, 203.0.113.5" }), true)).toBe("203.0.113.5");
    expect(clientIpFrom(headersOf({ "x-forwarded-for": " 203.0.113.5 " }), true)).toBe("203.0.113.5");
    expect(clientIpFrom(headersOf({ "x-real-ip": "198.51.100.7" }), true)).toBe("198.51.100.7");
    expect(clientIpFrom(headersOf({}), true)).toBeNull();
  });

  it("環境変数 TRUST_PROXY は true のときだけ有効", () => {
    expect(trustProxy()).toBe(false);
    process.env.TRUST_PROXY = "1";
    expect(trustProxy()).toBe(false);
    process.env.TRUST_PROXY = "true";
    expect(trustProxy()).toBe(true);
  });
});

describe("ログイン試行の制限", () => {
  const at = 1_000_000_000;
  afterEach(() => {
    for (const k of ["login-user:victim@example.com", "login:6.6.6.6", "login:7.7.7.7", "login-user:a@example.com"])
      resetAttempts(k);
  });

  it("IP が分からなければメールアドレス単位で制限する", () => {
    for (let i = 0; i < LOGIN_USER_LIMIT.limit; i++) expect(allowLoginAttempt(null, "victim@example.com", at + i)).toBe(true);
    expect(allowLoginAttempt(null, "victim@example.com", at + 100)).toBe(false);
    expect(allowLoginAttempt(null, "VICTIM@example.com", at + 100)).toBe(false);
    expect(allowLoginAttempt(null, "victim@example.com", at + LOGIN_USER_LIMIT.windowMs + 100)).toBe(true);
  });

  it("IP が分かれば IP 単位で止まり、1 つの IP から他人をロックできない", () => {
    let t = at;
    // 1 つの IP から窓をまたいで試し続けても、IP の上限で止まりメールアドレスの上限には届かない
    for (let w = 0; w * LOGIN_IP_LIMIT.windowMs < LOGIN_USER_LIMIT_WITH_IP.windowMs; w++) {
      t = at + w * (LOGIN_IP_LIMIT.windowMs + 1);
      for (let i = 0; i < LOGIN_IP_LIMIT.limit; i++) expect(allowLoginAttempt("6.6.6.6", "victim@example.com", t + i)).toBe(true);
      expect(allowLoginAttempt("6.6.6.6", "victim@example.com", t + 50)).toBe(false);
    }
    // 本人は別の IP からログインを試せる
    expect(allowLoginAttempt("7.7.7.7", "victim@example.com", t + 60)).toBe(true);
  });

  it("IP が分かっても、多数の IP からの総当たりはメールアドレス単位で止まる", () => {
    for (let i = 0; i < LOGIN_USER_LIMIT_WITH_IP.limit; i++)
      expect(allowLoginAttempt(`10.0.${Math.floor(i / 250)}.${i % 250}`, "a@example.com", at + i)).toBe(true);
    expect(allowLoginAttempt("10.9.9.9", "a@example.com", at + 1000)).toBe(false);
  });

  it("バケット掃除で、短い窓の呼び出しが長い窓の制限を消さない", () => {
    const longKey = "long-window-victim";
    const start = 2_000_000_000;
    // 長い窓（10 分）で上限まで消費させる
    expect(allowAttempt(longKey, 2, 10 * 60_000, start)).toBe(true);
    expect(allowAttempt(longKey, 2, 10 * 60_000, start + 1)).toBe(true);
    expect(allowAttempt(longKey, 2, 10 * 60_000, start + 2)).toBe(false);

    // 上限直前まで短い窓（1 秒）のキーをためておく
    for (let i = 0; i < 4990; i++) allowAttempt(`short-expired-${i}`, 1, 1000, start);
    // 2 分後に短い窓（1 分）の呼び出しで 5000 件超の掃除を発火させる
    const later = start + 2 * 60_000;
    for (let i = 0; i < 20; i++) allowAttempt(`short-trigger-${i}`, 1, 60_000, later);
    // 長い窓はまだ 8 分残っているので拒否されたまま
    expect(allowAttempt(longKey, 2, 10 * 60_000, later + 1)).toBe(false);
    resetAttempts(longKey);
    for (let i = 0; i < 20; i++) resetAttempts(`short-trigger-${i}`);
  });

  it("別の名前空間を大量に埋めても既存キーや他名前空間の制限を追い出さない", () => {
    const start = 3_000_000_000;
    const victimKey = "mfa:victim-user";
    expect(allowAttempt(victimKey, 1, 10 * 60_000, start)).toBe(true);
    expect(allowAttempt(victimKey, 1, 10 * 60_000, start + 1)).toBe(false);

    // 別名前空間（login-user）を上限まで埋める
    for (let i = 0; i < 5000; i++) expect(allowAttempt(`login-user:flood-${i}@example.com`, 1, 10 * 60_000, start + 2)).toBe(true);
    // 同じ名前空間で上限を超えた新規キーはフェイルクローズで拒否され、既存キーも追い出されない
    expect(allowAttempt("login-user:overflow@example.com", 1, 10 * 60_000, start + 3)).toBe(false);
    expect(allowAttempt("login-user:flood-0@example.com", 1, 10 * 60_000, start + 4)).toBe(false);
    // 他名前空間（mfa）の制限も影響を受けない
    expect(allowAttempt(victimKey, 1, 10 * 60_000, start + 5)).toBe(false);

    resetAttempts(victimKey);
    for (let i = 0; i < 5000; i++) resetAttempts(`login-user:flood-${i}@example.com`);
  });
});

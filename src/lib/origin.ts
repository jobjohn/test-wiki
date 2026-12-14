import { isSecure, trustProxy } from "./env";

function forwardedHost(headers: Headers): string | null {
  if (!trustProxy()) return null;
  return headers.get("x-forwarded-host")?.split(",")[0]?.trim() || null;
}

function forwardedProto(headers: Headers): "http" | "https" | null {
  if (!trustProxy()) return null;
  const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  return proto === "http" || proto === "https" ? proto : null;
}

function effectiveHost(headers: Headers): string | null {
  return forwardedHost(headers) ?? headers.get("host")?.trim() ?? null;
}

function normalizeHost(host: string, protocol: "http:" | "https:"): string | null {
  try {
    return new URL(`${protocol}//${host}`).host;
  } catch {
    return null;
  }
}

function matchesOwnOrigin(request: Request, origin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;

  const host = effectiveHost(request.headers);
  const normalizedHost = host ? normalizeHost(host, parsed.protocol) : null;
  if (!normalizedHost || parsed.host !== normalizedHost) return false;

  const proto = forwardedProto(request.headers);
  if (proto) return parsed.protocol === `${proto}:`;
  if (isSecure()) return parsed.protocol === "https:";
  // TRUST_PROXY=true で X-Forwarded-Host だけ渡され X-Forwarded-Proto が無い構成は http/https を許容する
  if (forwardedHost(request.headers)) return true;

  try {
    return parsed.protocol === new URL(request.url).protocol;
  } catch {
    return true;
  }
}

/** POST などの Route Handler で、別サイトからのリクエスト（CSRF）を拒否する */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  return matchesOwnOrigin(request, origin);
}

/** リバースプロキシの背後（TRUST_PROXY=true）でも、利用者から見えているオリジン（例: https://wiki.example.com）を返す */
export function requestOrigin(headers: Headers, fallbackUrl?: string): string {
  const fallback = fallbackUrl ? new URL(fallbackUrl).origin : "http://localhost:3000";
  const host = effectiveHost(headers);
  if (!host) return fallback;
  const proto =
    forwardedProto(headers) ??
    (isSecure() ? "https" : fallbackUrl ? new URL(fallbackUrl).protocol.replace(":", "") : "http");
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return fallback;
  }
}

/** Origin ヘッダーがあるとき、自サイトのものか（ヘッダーがなければ true。ブラウザ以外のクライアント用） */
export function isOwnOriginIfPresent(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  return matchesOwnOrigin(request, origin);
}

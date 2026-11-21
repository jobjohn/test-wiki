import { canAccessRoute } from "@/lib/access";
import { isSameOrigin } from "@/lib/origin";
import { renderMarkdown } from "@/lib/markdown";
import { readLimited } from "@/lib/request";

export const dynamic = "force-dynamic";
const MAX_BODY = 2 * 1024 * 1024;

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "不正なリクエストです。" }, { status: 403 });
  const access = await canAccessRoute("edit");
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status });

  const text = await readLimited(request, MAX_BODY);
  if (text === null) return Response.json({ error: "本文が大きすぎます。" }, { status: 413 });
  let body = "";
  try {
    body = String((JSON.parse(text) as { body?: unknown }).body ?? "");
  } catch {
    return Response.json({ error: "不正なリクエストです。" }, { status: 400 });
  }
  return Response.json({ html: renderMarkdown(body) }, { headers: { "Cache-Control": "no-store" } });
}

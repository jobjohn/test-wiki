import { canAccessRoute } from "@/lib/access";
import { getPage } from "@/lib/pages";
import { encodeRfc5987 } from "@/lib/text";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await canAccessRoute("read");
  if (!access.ok) return new Response(access.status === 401 ? "Unauthorized" : "Forbidden", { status: access.status });

  const { id } = await params;
  const page = /^\d+$/.test(id) ? getPage(Number(id)) : undefined;
  if (!page) return new Response("Not Found", { status: 404 });

  const disposition = new URL(request.url).searchParams.has("download") ? "attachment" : "inline";
  return new Response(page.body, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeRfc5987(`${page.title}.md`)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

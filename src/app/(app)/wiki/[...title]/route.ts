import { canAccessRoute } from "@/lib/access";
import { findPageByTitle } from "@/lib/pages";
import { safeDecode } from "@/lib/params";

export const dynamic = "force-dynamic";

const redirectTo = (location: string) => new Response(null, { status: 307, headers: { Location: location } });

/** /wiki/ページ名 でタイトルからページを開く。存在しなければ作成画面へ */
export async function GET(_request: Request, { params }: { params: Promise<{ title: string[] }> }) {
  const access = await canAccessRoute("read");
  if (!access.ok) return redirectTo(access.redirectTo ?? "/login");

  const title = (await params).title.map(safeDecode).join("/");
  const page = findPageByTitle(title);
  return redirectTo(page ? `/pages/${page.id}` : `/pages/new?title=${encodeURIComponent(title)}`);
}

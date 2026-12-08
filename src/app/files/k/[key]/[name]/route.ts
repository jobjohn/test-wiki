import { canAccessRoute } from "@/lib/access";
import { uploadResponse } from "@/lib/file-response";
import { getUploadByAccessKey } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/** 推測できない鍵の URL（/files/k/<鍵>/<名前>）。新しく貼るリンクはこちらを使う */
export async function GET(request: Request, { params }: { params: Promise<{ key: string; name: string }> }) {
  const access = await canAccessRoute("read");
  if (!access.ok) return new Response(access.status === 401 ? "Unauthorized" : "Forbidden", { status: access.status });

  const { key } = await params;
  const upload = getUploadByAccessKey(key);
  if (!upload) return new Response("Not Found", { status: 404 });

  return uploadResponse(upload, request.headers.get("range"));
}

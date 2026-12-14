import { canAccessRoute } from "@/lib/access";
import { ValidationError } from "@/lib/errors";
import { isSameOrigin } from "@/lib/origin";
import { allowAttempt } from "@/lib/rate-limit";
import { MAX_UPLOAD_SIZE, storeUpload, storeUploadStream, uploadMarkdown, uploadPath, type Upload } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/** 本体をそのまま送る形式で、ファイル名を入れるヘッダー（encodeURIComponent した値） */
const FILENAME_HEADER = "x-file-name";
const UPLOAD_RATE_LIMIT = 60;
const UPLOAD_RATE_WINDOW_MS = 60_000;

const decodeFilename = (value: string | null) => {
  try {
    return value ? decodeURIComponent(value) : "";
  } catch {
    return "";
  }
};

class BodyTooLargeError extends Error {}

function limitStream(body: ReadableStream<Uint8Array>, maxBytes: number): ReadableStream<Uint8Array> {
  let received = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > maxBytes) {
          controller.error(new BodyTooLargeError());
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
}

/**
 * ファイルを受け取って保存する。
 * - 画面からは、ファイルの中身をそのまま本文として送る（ファイル名は X-File-Name ヘッダー）。少しずつディスクへ書くので、全体をメモリに載せない
 * - 以前からの multipart/form-data（file フィールド）も受け付ける（Content-Length が無い場合でも上限を超えて読み込まない）
 * このパスは proxy の対象外にしてある（proxy を通すと本文が 10MB で切り詰められるため。next.config / src/proxy.ts 参照）
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "不正なリクエストです。" }, { status: 403 });
  const access = await canAccessRoute("edit");
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status });
  const user = access.user!;

  if (!allowAttempt(`upload:${user.id}`, UPLOAD_RATE_LIMIT, UPLOAD_RATE_WINDOW_MS)) {
    return Response.json(
      { error: "アップロードの回数が多すぎます。しばらく待ってから再度お試しください。" },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  const lengthHeader = request.headers.get("content-length");
  const declared = lengthHeader === null ? undefined : Number(lengthHeader);
  const contentType = request.headers.get("content-type") ?? "";
  const multipart = /^multipart\/form-data/i.test(contentType);
  const maxBodyBytes = MAX_UPLOAD_SIZE + (multipart ? 1024 * 1024 : 0);
  if ((declared ?? 0) > maxBodyBytes) {
    return Response.json({ error: `ファイルは ${MAX_UPLOAD_SIZE / 1024 / 1024}MB 以下にしてください。` }, { status: 413 });
  }
  try {
    let upload: Upload;
    if (multipart) {
      if (!request.body) throw new ValidationError("ファイルを選択してください");
      let form: FormData;
      try {
        form = await new Response(limitStream(request.body, maxBodyBytes), { headers: { "content-type": contentType } }).formData();
      } catch (error) {
        if (error instanceof BodyTooLargeError) {
          return Response.json({ error: `ファイルは ${MAX_UPLOAD_SIZE / 1024 / 1024}MB 以下にしてください。` }, { status: 413 });
        }
        return Response.json({ error: "アップロードデータの形式が正しくありません。" }, { status: 400 });
      }
      const file = form.get("file");
      if (!(file instanceof File)) throw new ValidationError("ファイルを選択してください");
      upload = await storeUpload(file, user.id);
    } else {
      if (!request.body) throw new ValidationError("ファイルを選択してください");
      upload = await storeUploadStream(
        {
          stream: request.body,
          filename: decodeFilename(request.headers.get(FILENAME_HEADER)),
          contentType: contentType.split(";")[0].trim(),
          expectedSize: declared !== undefined && Number.isFinite(declared) ? declared : undefined,
        },
        user.id,
      );
    }
    return Response.json(
      { id: upload.id, name: upload.filename, url: uploadPath(upload), markdown: uploadMarkdown(upload) },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ValidationError) {
      const tooLarge = error.messages.some((m) => m.includes("MB 以下"));
      return Response.json({ error: error.messages.join("、") }, { status: tooLarge ? 413 : 422 });
    }
    throw error;
  }
}

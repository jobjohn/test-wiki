"use client";

import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { uploadFile } from "@/lib/upload-client";
import { useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";

const MAX_MB = 20;

export function UploadForm() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const upload = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setError("");
    try {
      for (const file of files) {
        const response = await uploadFile(file);
        if (!response.ok) {
          const json = await response.json().catch(() => ({}));
          setError(`${file.name}: ${json.error ?? "アップロードに失敗しました。"}`);
          break;
        }
      }
    } catch {
      setError("ネットワークエラーによりアップロードに失敗しました。接続を確認してもう一度お試しください。");
    } finally {
      setBusy(false);
      router.refresh();
    }
  };

  return (
    <Empty
      className="mb-6"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void upload([...e.dataTransfer.files]);
      }}
    >
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Upload aria-hidden />
        </EmptyMedia>
        <EmptyTitle>{dragOver ? "ここにドロップしてアップロード" : "ファイルをアップロード"}</EmptyTitle>
        <EmptyDescription>ここにファイルをドラッグ＆ドロップするか、ボタンから選択してください（最大 {MAX_MB}MB）。</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button type="button" disabled={busy} onClick={() => inputRef.current?.click()}>
          {busy ? <Spinner aria-hidden /> : <Upload aria-hidden />}
          {busy ? "アップロード中..." : "ファイルを選択"}
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void upload(files);
          }}
        />
        {error && (
          <Alert variant="destructive" className="text-left">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </EmptyContent>
    </Empty>
  );
}

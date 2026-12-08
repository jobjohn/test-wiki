"use client";

import { ErrorState } from "@/components/ErrorState";

/** リンク集の表示中にエラーが起きたとき（検索・絞り込みを含む） */
export default function BookmarksError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorState error={error} retry={retry} />;
}

"use client";

import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { useActionState, useState } from "react";
import { createApiTokenAction, revokeApiTokenAction } from "@/actions/api-tokens";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DEFAULT_TOKEN_EXPIRY,
  DEFAULT_TOKEN_SCOPE,
  isTokenExpiry,
  isTokenScope,
  isWritableExpiry,
  type TokenScope,
  TOKEN_EXPIRIES,
  TOKEN_NAME_MAX_LENGTH,
  TOKEN_SCOPES,
} from "@/lib/api-token-options";
import { ConfirmAction } from "./ConfirmAction";
import { CopyText } from "./CopyText";
import { FormErrors } from "./FormErrors";
import { SubmitButton } from "./SubmitButton";

/** 一覧の 1 行（日付はサーバーで整形済み） */
export interface ApiTokenRow {
  id: number;
  name: string;
  prefix: string;
  /** 権限の表示名（「読み取り」など） */
  scope: string;
  /** 書き込み権限のトークンだが、設定で書き込みが許可されていない（今は読み取りしか使えない） */
  writeInactive?: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  expired: boolean;
}

/** 汎用的な MCP サーバー設定 JSON の例（Streamable HTTP） */
export function mcpConfigJson(origin: string, token = "<トークン>") {
  return JSON.stringify(
    {
      mcpServers: {
        wiki: {
          url: `${origin}/api/mcp`,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2,
  );
}

/** 汎用的な MCP サーバー設定 JSON の例（stdio / mcp-remote ブリッジ） */
export function mcpStdioConfigJson(origin: string, token = "<トークン>") {
  const args = [
    "-y",
    "mcp-remote",
    `${origin}/api/mcp`,
    "--transport",
    "http-only",
    ...(origin.startsWith("http://") ? ["--allow-http"] : []),
    "--header",
    "Authorization: Bearer ${WIKI_API_TOKEN}",
  ];
  return JSON.stringify(
    {
      mcpServers: {
        wiki: {
          command: "npx",
          args,
          env: {
            WIKI_API_TOKEN: token,
          },
        },
      },
    },
    null,
    2,
  );
}

/** AI に MCP サーバーの接続設定を行わせるための汎用プロンプト（Streamable HTTP） */
export function mcpSetupPrompt(origin: string) {
  return [
    "以下の接続情報で、この Wiki の MCP サーバーをセットアップしてください。",
    "",
    "- サーバー名: wiki",
    "- トランスポート: Streamable HTTP (HTTP)",
    `- URL: ${origin}/api/mcp`,
    "- 認証ヘッダー: Authorization: Bearer <トークン>",
    "",
    "手順:",
    "1. `<トークン>` がそのままの場合は、設定前にアクセストークンを私に尋ねてください。",
    "2. お使いの環境の MCP 設定に上記サーバーを登録してください（トークンを含む設定は Git 管理対象に含めないでください）。",
    "3. 登録できたら、MCP サーバーに接続して利用可能なツールを取得できることを確認し、結果を報告してください。",
  ].join("\n");
}

/** AI に MCP サーバーの接続設定を行わせるための汎用プロンプト（stdio / mcp-remote ブリッジ） */
export function mcpStdioSetupPrompt(origin: string) {
  const allowHttp = origin.startsWith("http://") ? "（HTTP 接続のため `--allow-http` も付与）" : "";
  return [
    "以下の接続情報で、この Wiki の MCP サーバーを stdio（mcp-remote 経由）でセットアップしてください。",
    "",
    "- サーバー名: wiki",
    "- トランスポート: stdio（`npx -y mcp-remote` で HTTP ブリッジ）",
    `- 接続先 URL: ${origin}/api/mcp${allowHttp}`,
    "- 認証ヘッダー: Authorization: Bearer ${WIKI_API_TOKEN}",
    "- 環境変数: WIKI_API_TOKEN=<トークン>",
    "",
    "設定例（JSON）:",
    mcpStdioConfigJson(origin),
    "",
    "手順:",
    "1. `<トークン>` がそのままの場合は、設定前にアクセストークンを私に尋ねてください。",
    "2. お使いの環境の MCP 設定に上記 stdio サーバーを登録してください（トークンを含む設定は Git 管理対象に含めないでください）。",
    "3. 登録できたら、MCP サーバーに接続して利用可能なツールを取得できることを確認し、結果を報告してください。",
  ].join("\n");
}

/** 発行フォーム。発行直後だけ、平文のトークンを 1 回表示する */
export function ApiTokenForm({ writeEnabled = false }: { writeEnabled?: boolean }) {
  const [state, action] = useActionState(createApiTokenAction, {});
  const initialScope = state.values?.scope && isTokenScope(state.values.scope) ? state.values.scope : DEFAULT_TOKEN_SCOPE;
  const [scope, setScope] = useState<TokenScope>(writeEnabled ? initialScope : "read");
  const initialExpiry = state.values?.expiry && isTokenExpiry(state.values.expiry) ? state.values.expiry : DEFAULT_TOKEN_EXPIRY;
  const [expiry, setExpiry] = useState<string>(initialExpiry);
  const writing = scope === "write";
  // 書き込みトークンは無期限にできない。選べない状態のまま送らないよう、選択肢から外す
  const expiries = Object.entries(TOKEN_EXPIRIES).filter(([value]) => !writing || isWritableExpiry(value as keyof typeof TOKEN_EXPIRIES));
  const expiryValue = expiries.some(([value]) => value === expiry) ? expiry : DEFAULT_TOKEN_EXPIRY;
  return (
    <div className="grid gap-4">
      {state.token && (
        <Alert variant="warning">
          <TriangleAlert aria-hidden />
          <AlertDescription className="grid gap-3">
            <p>
              トークン「{state.token.name}」を発行しました。<strong>この画面を離れると再表示できません。</strong>今のうちにコピーしてください。
            </p>
            <CopyText text={state.token.value} className="h-auto break-all whitespace-normal" />
          </AlertDescription>
        </Alert>
      )}
      <form action={action}>
        <FieldGroup>
          <FormErrors errors={state.errors} />
          <div className="grid gap-5 sm:grid-cols-[1fr_12rem_14rem]">
            <Field>
              <FieldLabel htmlFor="token-name">名前</FieldLabel>
              <Input id="token-name" name="name" maxLength={TOKEN_NAME_MAX_LENGTH} placeholder="例: ノート PC 用" required defaultValue={state.values?.name} />
            </Field>
            <Field>
              <FieldLabel htmlFor="token-scope">権限</FieldLabel>
              <NativeSelect id="token-scope" name="scope" value={scope} onChange={(e) => setScope(isTokenScope(e.target.value) ? e.target.value : "read")}>
                <NativeSelectOption value="read">{TOKEN_SCOPES.read}</NativeSelectOption>
                <NativeSelectOption value="write" disabled={!writeEnabled}>
                  {TOKEN_SCOPES.write}
                </NativeSelectOption>
              </NativeSelect>
              {!writeEnabled && <FieldDescription>書き込みは、管理者が一般設定で許可すると選べます。</FieldDescription>}
            </Field>
            <Field>
              <FieldLabel htmlFor="token-expiry">有効期限</FieldLabel>
              <NativeSelect id="token-expiry" name="expiry" value={expiryValue} onChange={(e) => setExpiry(e.target.value)}>
                {expiries.map(([value, { label }]) => (
                  <NativeSelectOption key={value} value={value}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </div>
          {writing && (
            <Alert variant="warning">
              <TriangleAlert aria-hidden />
              <AlertDescription>
                書き込み権限のトークンを持つクライアントは、あなたの権限で Wiki のページやリンクを作成・書き換えできます。信頼できるクライアントだけに使ってください。書き込みトークンは無期限にできません。
              </AlertDescription>
            </Alert>
          )}
          <div>
            <SubmitButton variant="outline" pendingText="発行中...">
              <Plus aria-hidden />
              トークンを発行
            </SubmitButton>
          </div>
        </FieldGroup>
      </form>
    </div>
  );
}

/** 発行済みトークンの一覧と取り消し */
export function ApiTokenList({ tokens }: { tokens: ApiTokenRow[] }) {
  if (!tokens.length) return <p className="text-sm text-muted-foreground">発行済みのトークンはありません。</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>名前</TableHead>
          <TableHead>権限</TableHead>
          <TableHead>作成日</TableHead>
          <TableHead>最終使用</TableHead>
          <TableHead>有効期限</TableHead>
          <TableHead className="w-0">
            <span className="sr-only">操作</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tokens.map((token) => (
          <TableRow key={token.id}>
            <TableCell>
              <div className="font-medium">{token.name}</div>
              <code className="text-xs text-muted-foreground">{token.prefix}…</code>
            </TableCell>
            <TableCell>
              {token.scope}
              {token.writeInactive && (
                <div>
                  <Badge variant="outline">書き込みは現在無効</Badge>
                </div>
              )}
            </TableCell>
            <TableCell>{token.createdAt}</TableCell>
            <TableCell>{token.lastUsedAt ?? "未使用"}</TableCell>
            <TableCell>
              {token.expired ? <Badge variant="destructive">期限切れ</Badge> : (token.expiresAt ?? "無期限")}
            </TableCell>
            <TableCell>
              <ConfirmAction
                action={revokeApiTokenAction.bind(null, token.id)}
                title="トークンを取り消しますか？"
                description={`「${token.name}」を取り消します。このトークンを使っている MCP クライアントは、すぐに接続できなくなります。`}
                confirmLabel="取り消す"
                destructive
                trigger={
                  <Button variant="outline" size="icon-sm" aria-label={`「${token.name}」を取り消す`} title="取り消し">
                    <Trash2 aria-hidden />
                  </Button>
                }
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** 汎用的な MCP クライアントへの接続方法 */
export function McpGuide({ origin, writeEnabled = false }: { origin: string; writeEnabled?: boolean }) {
  const endpoint = `${origin}/api/mcp`;
  const configJson = mcpConfigJson(origin);
  const setupPrompt = mcpSetupPrompt(origin);
  const stdioConfigJson = mcpStdioConfigJson(origin);
  const stdioSetupPrompt = mcpStdioSetupPrompt(origin);

  return (
    <div className="grid gap-4 text-sm">
      <p>
        {writeEnabled
          ? "MCP（Model Context Protocol）対応のクライアントから、この Wiki の読み取り・書き込みができます。"
          : "MCP（Model Context Protocol）対応のクライアントから、この Wiki を読み取り専用で参照できます。"}
        上で発行したアクセストークンを使い、お使いのクライアントに次の接続情報を登録してください。
      </p>

      <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-[max-content_1fr] sm:items-center">
        <dt className="text-muted-foreground">エンドポイント URL</dt>
        <dd>
          <CopyText text={endpoint} className="h-auto break-all whitespace-normal font-mono" />
        </dd>

        <dt className="text-muted-foreground">認証ヘッダー</dt>
        <dd>
          <CopyText text="Authorization: Bearer <トークン>" className="h-auto break-all whitespace-normal font-mono" />
        </dd>
      </dl>

      <Tabs defaultValue="http" className="gap-3">
        <TabsList>
          <TabsTrigger value="http">Streamable HTTP</TabsTrigger>
          <TabsTrigger value="stdio">stdio（HTTP ブリッジ）</TabsTrigger>
        </TabsList>

        <TabsContent value="http" className="grid gap-4">
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">設定ファイルの記述例（JSON）</span>
              <CopyText text={configJson} display="JSON をコピー" />
            </div>
            <pre className="overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs leading-relaxed">
              <code>{configJson}</code>
            </pre>
          </div>

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">AI にセットアップさせるプロンプト</span>
              <CopyText text={setupPrompt} display="プロンプトをコピー" />
            </div>
            <pre className="overflow-x-auto rounded-lg border bg-muted/50 p-3 text-xs leading-relaxed whitespace-pre-wrap">
              {setupPrompt}
            </pre>
          </div>
        </TabsContent>

        <TabsContent value="stdio" className="grid gap-4">
          <p className="text-muted-foreground">
            stdio のみ対応のクライアントからは、<code>mcp-remote</code>（要 Node.js）経由で同じエンドポイントへ接続できます。
          </p>

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">設定ファイルの記述例（JSON）</span>
              <CopyText text={stdioConfigJson} display="JSON をコピー" />
            </div>
            <pre className="overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs leading-relaxed">
              <code>{stdioConfigJson}</code>
            </pre>
          </div>

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">AI にセットアップさせるプロンプト</span>
              <CopyText text={stdioSetupPrompt} display="プロンプトをコピー" />
            </div>
            <pre className="overflow-x-auto rounded-lg border bg-muted/50 p-3 text-xs leading-relaxed whitespace-pre-wrap">
              {stdioSetupPrompt}
            </pre>
          </div>
        </TabsContent>
      </Tabs>

      <p className="text-muted-foreground">
        <code>&lt;トークン&gt;</code> の部分に発行したアクセストークンを入れてください。トークンは作成したユーザーの権限で動き、ユーザーを無効にすると使えなくなります。
        {writeEnabled ? "" : "書き込みを使うには、管理者が一般設定で「MCP からの書き込みを許可」する必要があります。"}
      </p>
    </div>
  );
}

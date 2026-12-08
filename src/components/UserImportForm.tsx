"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { importUsersAction } from "@/actions/users";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ActionForm } from "./ActionForm";
import { FormErrors } from "./FormErrors";
import { SubmitButton } from "./SubmitButton";

const SAMPLE = `email,displayName,role,password
yamada@example.com,山田 太郎,general,initial-pass-1
sato@example.com,佐藤 花子,admin,initial-pass-2`;

export function UserImportForm({ maxRows }: { maxRows: number }) {
  const [state, action] = useActionState(importUsersAction, {});
  return (
    <Card>
      <CardContent>
        <ActionForm action={action}>
          <FieldGroup>
            <FormErrors errors={state.errors} />
            <Field>
              <FieldLabel htmlFor="file">CSV ファイル</FieldLabel>
              <Input type="file" id="file" name="file" accept=".csv,text/csv" required />
              <FieldDescription>
                1 行目は見出し（email, displayName, role, password）。role は general / admin（一般 / 管理者）で、空欄なら一般です。
                一度に {maxRows} 人まで。1 行でも不備があると、誰も登録されません。登録したユーザーには、次回ログイン時にパスワードの変更を求めます。
              </FieldDescription>
            </Field>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs" aria-label="CSV の例">
              {SAMPLE}
            </pre>
            <div className="flex gap-2">
              <SubmitButton pendingText="登録中...">
                <Upload aria-hidden />
                登録
              </SubmitButton>
              <Button variant="outline" asChild>
                <Link href="/users">キャンセル</Link>
              </Button>
            </div>
          </FieldGroup>
        </ActionForm>
      </CardContent>
    </Card>
  );
}

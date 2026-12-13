"use client";

import { LogOut, Settings, ShieldUser, User as UserIcon } from "lucide-react";
import Link from "next/link";
import { logoutAction } from "@/actions/auth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function UserMenu({
  name,
  email,
  roleName,
  isAdmin,
  sidebar = false,
}: {
  name: string;
  email: string;
  roleName: string;
  isAdmin: boolean;
  sidebar?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {sidebar ? (
          <Button
            variant="ghost"
            className="h-auto w-full justify-start gap-2.5 px-2 py-1.5 group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0 max-md:min-h-11"
          >
            <Avatar className="size-7 shrink-0" aria-hidden>
              <AvatarFallback className="text-xs">{Array.from(name)[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
              <span className="truncate text-sm font-medium">{name}</span>
              <span className="truncate text-xs text-muted-foreground">{roleName}</span>
            </span>
            <span className="sr-only">ユーザーメニュー</span>
          </Button>
        ) : (
          <Button variant="ghost" size="icon" aria-label="ユーザーメニュー" className="max-md:size-11">
            <Avatar aria-hidden>
              <AvatarFallback>{Array.from(name)[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={sidebar ? "top" : "bottom"} align={sidebar ? "start" : "end"} className="w-60">
        <DropdownMenuLabel className="grid gap-0.5">
          <span>{name}</span>
          <span className="text-xs text-muted-foreground">
            {email}・{roleName}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account">
            <UserIcon aria-hidden />
            アカウント
          </Link>
        </DropdownMenuItem>
        {isAdmin && (
          <>
            <DropdownMenuItem asChild>
              <Link href="/settings">
                <Settings aria-hidden />
                一般設定
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/users">
                <ShieldUser aria-hidden />
                管理者設定
              </Link>
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <form action={logoutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut aria-hidden />
              ログアウト
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

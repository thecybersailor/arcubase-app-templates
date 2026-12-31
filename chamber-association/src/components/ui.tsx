import { useI18n } from "../i18n.js";
import React, { useEffect } from "react";
import { AlertCircle, Lock, Search, X } from "lucide-react";

import { Dialog, DialogContent, DialogTitle } from "./ui/dialog.js";
import {
  Sheet as SheetRoot,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "./ui/sheet.js";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "./ui/empty.js";
import { Input } from "./ui/input.js";

export { Button } from "./ui/button.js";
export { Badge } from "./ui/badge.js";

export function SearchField({
  placeholder,
  value,
  onChange,
}: {
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative w-48 max-w-full">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        aria-label={placeholder}
        className="pl-9 shadow-none"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[90dvh] overflow-y-auto rounded-2xl p-5"
      >
        <DialogTitle className="pr-6 text-base">{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <SheetRoot
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        className="w-full gap-0 sm:max-w-2xl"
        {...(!subtitle && { "aria-describedby": undefined })}
      >
        <SheetHeader className="border-b px-5 pr-12">
          <SheetTitle className="truncate text-base">{title}</SheetTitle>
          {subtitle && <SheetDescription className="text-xs">{subtitle}</SheetDescription>}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto bg-muted/70 p-3 sm:p-5">{children}</div>
      </SheetContent>
    </SheetRoot>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon: Icon = AlertCircle,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: typeof AlertCircle;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon className="size-5 text-muted-foreground" />
        </EmptyMedia>
        <EmptyTitle className="text-sm">{title}</EmptyTitle>
        {description && <EmptyDescription className="text-xs">{description}</EmptyDescription>}
      </EmptyHeader>
      {action}
    </Empty>
  );
}

export function DeniedState({ message }: { message?: string }) {
  const { t } = useI18n();
  return (
    <EmptyState
      title={t("无权访问")}
      description={message ?? t("您当前的角色无权访问此模块")}
      icon={Lock}
    />
  );
}

export type ToastText = string | ((translate: ReturnType<typeof useI18n>["t"]) => string);

export function Toast({
  toast,
  onDismiss,
}: {
  toast: { type: "success" | "error"; text: ToastText } | null;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onDismiss, 3600);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;
  return (
    <div className="fixed bottom-5 right-5 z-[60]">
      <div
        className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium shadow-lg ${
          toast.type === "error" ? "bg-rose-600 text-white" : "bg-stone-900 text-white"
        }`}
      >
        <span>{typeof toast.text === "string" ? t(toast.text) : toast.text(t)}</span>
        <button
          type="button"
          aria-label={t("关闭提示")}
          onClick={onDismiss}
          className="opacity-70 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

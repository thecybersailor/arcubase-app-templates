import type { ComponentProps } from "react";
import { Panel } from "./workspace-layout.js";

export function Card({ className = "", ...props }: ComponentProps<"div">) {
  return <Panel className={"rounded-2xl border border-stone-200 bg-white p-4 shadow-sm " + className} {...props} />;
}

export function Textarea({ className = "", ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={
        "border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex min-h-24 w-full rounded-lg border px-3 py-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 " +
        className
      }
      {...props}
    />
  );
}

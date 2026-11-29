import { Loader2 } from "lucide-react";
import { cn } from "./cn.ts";

export interface SpinnerProps {
  /** Accessible label. Default "Loading…". */
  label?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const sizes = { sm: "size-4", md: "size-6", lg: "size-8" } as const;

export function Spinner({ label = "Loading…", size = "md", className }: SpinnerProps) {
  return (
    <span role="status" className={cn("inline-flex items-center text-muted-fg", className)}>
      <Loader2 aria-hidden="true" className={cn(sizes[size], "animate-spin motion-reduce:animate-none")} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

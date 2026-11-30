"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button, toast, type ButtonProps } from "@nexus-cms/ui";

/** Copies `value` to the clipboard and confirms it. */
export function CopyButton({
  value,
  label = "Copy",
  size = "sm",
  variant = "secondary",
  ...props
}: { value: string; label?: string } & Omit<ButtonProps, "onClick" | "children">) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size={size}
      variant={variant}
      {...props}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          toast({ title: "Could not copy", description: "Select the text and copy it manually.", tone: "danger" });
        }
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}

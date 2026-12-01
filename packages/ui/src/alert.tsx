import type { ComponentProps, ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { cn } from "./cn.ts";

export type AlertTone = "info" | "success" | "warning" | "danger";

const tones: Record<AlertTone, { className: string; Icon: typeof Info }> = {
  info: { className: "border-primary/40 bg-primary/5 [&>svg]:text-primary", Icon: Info },
  success: { className: "border-success/40 bg-success/5 [&>svg]:text-success", Icon: CircleCheck },
  warning: { className: "border-warning/40 bg-warning/5 [&>svg]:text-warning", Icon: TriangleAlert },
  danger: { className: "border-danger/40 bg-danger/5 [&>svg]:text-danger", Icon: CircleAlert },
};

export interface AlertProps extends Omit<ComponentProps<"div">, "title"> {
  tone?: AlertTone;
  title?: ReactNode;
}

/** Inline message. `danger` uses role="alert" (assertive); other tones use role="status". */
export function Alert({ tone = "info", title, className, children, ...props }: AlertProps) {
  const { className: toneClass, Icon } = tones[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("relative flex gap-3 rounded-lg border p-4 text-sm text-fg", toneClass, className)}
      {...props}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="grid gap-1">
        {title ? <p className="font-semibold leading-tight">{title}</p> : null}
        {children ? <div className="text-fg/90">{children}</div> : null}
      </div>
    </div>
  );
}

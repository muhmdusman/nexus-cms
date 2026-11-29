import type { ComponentProps } from "react";
import { cn } from "./cn.ts";
import { cardClasses } from "./classes.ts";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(cardClasses.root, className)} {...props} />;
}

export function CardHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(cardClasses.header, className)} {...props} />;
}

export interface CardTitleProps extends ComponentProps<"h3"> {
  /** Heading element. Default "h3". */
  as?: "h2" | "h3" | "h4";
}

export function CardTitle({ className, as: Tag = "h3", ...props }: CardTitleProps) {
  return <Tag className={cn("text-lg font-semibold leading-tight tracking-tight", className)} {...props} />;
}

export function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm text-muted-fg", className)} {...props} />;
}

export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(cardClasses.content, className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(cardClasses.footer, className)} {...props} />;
}

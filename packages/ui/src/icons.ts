/**
 * A fixed, server-safe set of Lucide icons re-exported for packages that do
 * not depend on lucide-react directly (e.g. @nexus-cms/blocks feature grids).
 */
import {
  BarChart3,
  Bell,
  Bolt,
  BookOpen,
  Check,
  Cloud,
  Code,
  Globe,
  Heart,
  Layers,
  Lock,
  Mail,
  MessageSquare,
  Rocket,
  Search,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  Star,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";

export const ICONS = {
  "bar-chart": BarChart3,
  bell: Bell,
  bolt: Bolt,
  book: BookOpen,
  check: Check,
  cloud: Cloud,
  code: Code,
  globe: Globe,
  heart: Heart,
  layers: Layers,
  lock: Lock,
  mail: Mail,
  message: MessageSquare,
  rocket: Rocket,
  search: Search,
  settings: Settings,
  shield: Shield,
  smartphone: Smartphone,
  sparkles: Sparkles,
  star: Star,
  users: Users,
  zap: Zap,
} as const satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];
export type { LucideIcon };

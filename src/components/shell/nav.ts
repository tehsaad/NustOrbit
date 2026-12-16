import {
  BookOpen,
  CalendarDays,
  ClipboardList,
  Clock,
  GraduationCap,
  LayoutDashboard,
  Library,
  PlugZap,
  Settings,
  UserCheck,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; mobile?: boolean };

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, mobile: true },
  { href: "/academics", label: "Academics", icon: GraduationCap },
  { href: "/courses", label: "Courses", icon: Library },
  { href: "/marks", label: "Marks", icon: BookOpen },
  { href: "/assignments", label: "Assignments", icon: ClipboardList, mobile: true },
  { href: "/attendance", label: "Attendance", icon: UserCheck },
  { href: "/timetable", label: "Timetable", icon: Clock, mobile: true },
  { href: "/calendar", label: "Calendar", icon: CalendarDays, mobile: true },
  { href: "/integrations", label: "Integrations", icon: PlugZap },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

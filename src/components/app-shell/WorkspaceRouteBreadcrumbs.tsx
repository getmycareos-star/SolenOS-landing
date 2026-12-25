"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CARE_INFORMATION_NAVIGATION, PRIMARY_CARE_INFORMATION_NAVIGATION, WORKSPACE_NAVIGATION, WORKSPACE_SECONDARY_NAVIGATION } from "@/lib/workspace-navigation";

const items = [
  ...WORKSPACE_NAVIGATION.care.filter((item) => item.id !== "care-information"),
  ...WORKSPACE_NAVIGATION.support,
  ...WORKSPACE_NAVIGATION.settings,
  ...PRIMARY_CARE_INFORMATION_NAVIGATION.filter((item) => !["care-history", "follow-ups"].includes(item.id)),
  ...CARE_INFORMATION_NAVIGATION,
  ...WORKSPACE_SECONDARY_NAVIGATION,
];

export function WorkspaceRouteBreadcrumbs() {
  const pathname = usePathname();
  const current = [...items]
    .filter((item) => pathname === item.href || pathname.startsWith(item.href + "/"))
    .sort((left, right) => right.href.length - left.href.length)[0];

  const isHome = !current || current.href === "/workspace";
  const isCareInformationChild = [...CARE_INFORMATION_NAVIGATION, ...PRIMARY_CARE_INFORMATION_NAVIGATION].some(
    (item) => item.href !== "/workspace/care-continuity" &&
      (pathname === item.href || pathname.startsWith(item.href.split("#")[0] + "/")),
  );
  const isMoreChild = WORKSPACE_SECONDARY_NAVIGATION.some(
    (item) => pathname === item.href || pathname.startsWith(item.href + "/"),
  );
  const isTodayChild = ["/workspace/notifications", "/workspace/companion", "/workspace/more"].includes(pathname);

  // Show a breadcrumb only when the route has a real parent. A universal
  // Today > Current page trail adds noise and makes unrelated routes look nested.
  const trail = isHome || (!isCareInformationChild && !isMoreChild && !isTodayChild)
    ? []
    : [
        ...(isCareInformationChild ? [{ href: "/workspace/care-continuity", label: "Care information" }] : []),
        ...(isMoreChild ? [{ href: "/workspace/more", label: "More" }] : []),
        ...(isTodayChild ? [{ href: "/workspace", label: "Today" }] : []),
        ...(current ? [{ href: current.href, label: current.label }] : []),
      ].filter((item, index, all) => index === 0 || item.href !== all[index - 1]?.href);

  if (trail.length === 0) return null;

  return (
    <nav className={`solenos-workspace-breadcrumbs${isHome ? " is-home" : ""}`} aria-label="Breadcrumb">
      <ol>
        {trail.map((item, index) => {
          const isCurrent = index === trail.length - 1;
          return (
            <li key={item.href}>
              {index > 0 && <span aria-hidden="true" className="solenos-workspace-breadcrumb-separator">/</span>}
              {isCurrent ? (
                <span aria-current="page" className="solenos-workspace-breadcrumb-current">{item.label}</span>
              ) : (
                <Link href={item.href} aria-label={`Back to ${item.label}`}>{index === 0 ? `Back to ${item.label}` : item.label}</Link>
              )}
            </li>
          );
        })}
      </ol>
      <span className="solenos-visually-hidden" aria-live="polite" aria-atomic="true">{trail[trail.length - 1]?.label ?? "Today"} page</span>
    </nav>
  );
}

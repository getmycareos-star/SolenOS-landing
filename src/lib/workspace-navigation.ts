import { AlertCircle, Bell, CalendarDays, Clock3, FileText, Handshake, History, Home, MessageCircle, MoreHorizontal, Plus, Plug, Settings, type LucideIcon } from "lucide-react";

export type WorkspaceNavigationItem = {
  id: string;
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
};

/**
 * One caregiver-facing navigation registry. Route-level authorization remains
 * enforced by the workspace session gate and the backend APIs.
 */
export const WORKSPACE_NAVIGATION = {
  care: [
    {
      id: "home",
      href: "/workspace",
      label: "Today",
      description: "What is happening and what matters now",
      icon: Home,
    },
    {
      id: "add-update",
      href: "/workspace/daily-care",
      label: "Add an update",
      description: "Record something you noticed or something that happened",
      icon: Plus,
    },
    {
      id: "care-information",
      href: "/workspace/care-continuity",
      label: "Care information",
      description: "Browse the current care picture and supporting information",
      icon: FileText,
    },
  ],
  support: [
    {
      id: "ask-solenos",
      href: "/workspace/companion",
      label: "Care Assistant",
      description: "Ask questions about saved care information",
      icon: MessageCircle,
    },
  ],
  settings: [
    {
      id: "notifications",
      href: "/workspace/notifications",
      label: "Notifications",
      description: "See care updates and reminders",
      icon: Bell,
    },
    {
      id: "more",
      href: "/workspace/more",
      label: "More",
      description: "Account, privacy, sharing and app preferences",
      icon: MoreHorizontal,
    },
  ],
} satisfies {
  care: WorkspaceNavigationItem[];
  support: WorkspaceNavigationItem[];
  settings: WorkspaceNavigationItem[];
};

/**
 * The five questions caregivers use to understand the same saved care record.
 * These are views over existing destinations, not separate data stores.
 */
export const PRIMARY_CARE_INFORMATION_NAVIGATION: WorkspaceNavigationItem[] = [
  {
    id: "current-understanding",
    href: "/workspace/care-continuity#lcr-current-understanding-heading",
    label: "What do we know?",
    description: "Current understanding — the latest saved picture of their care.",
    icon: Home,
  },
  {
    id: "care-history",
    href: "/workspace/timeline",
    label: "What happened?",
    description: "Care history — updates, visits, documents and corrections.",
    icon: History,
  },
  {
    id: "changes",
    href: "/workspace/care-continuity/changes",
    label: "What has changed?",
    description: "Changes over time — compare recent information with earlier records.",
    icon: Clock3,
  },
  {
    id: "clarification",
    href: "/workspace/care-continuity/clarification",
    label: "What are we unsure about?",
    description: "Needs clarification — details that are missing or do not match.",
    icon: AlertCircle,
  },
  {
    id: "follow-ups",
    href: "/workspace/open-loops",
    label: "What needs following up?",
    description: "Outstanding care matters — actions still waiting for a next step.",
    icon: Clock3,
  },
];

/** Care-related destinations are grouped under Care information, not More. */
export const CARE_INFORMATION_NAVIGATION: WorkspaceNavigationItem[] = [
  {
    id: "living-care-record",
    href: "/workspace/care-continuity",
    label: "Living Care Record",
    description: "The current care picture and the information saved over time",
    icon: Home,
  },
  {
    id: "documents",
    href: "/workspace/documents",
    label: "Documents",
    description: "Find original medical records and review their progress",
    icon: FileText,
  },
  {
    id: "care-history",
    href: "/workspace/timeline",
    label: "Care history",
    description: "Earlier updates, changes and corrections",
    icon: History,
  },
  {
    id: "appointments",
    href: "/workspace/appointments",
    label: "Appointments",
    description: "Prepare for visits and keep appointment details together",
    icon: CalendarDays,
  },
  {
    id: "follow-ups",
    href: "/workspace/open-loops",
    label: "Follow-ups",
    description: "Review care matters that remain unresolved",
    icon: Clock3,
  },
  {
    id: "reminders",
    href: "/workspace/reminders",
    label: "Reminders",
    description: "Manage reminders you have saved",
    icon: Clock3,
  },
  {
    id: "care-sharing",
    href: "/workspace/handoffs",
    label: "Handoffs",
    description: "Prepare and review care summaries shared with others",
    icon: Handshake,
  },
];

/** More is reserved for application and account management destinations. */
export const WORKSPACE_SECONDARY_NAVIGATION: WorkspaceNavigationItem[] = [
  {
    id: "plugins",
    href: "/workspace/plugins",
    label: "Connected apps",
    description: "Manage apps connected to your care workspace",
    icon: Plug,
  },
  {
    id: "settings",
    href: "/workspace/settings",
    label: "Settings",
    description: "Account, privacy, access and accessibility",
    icon: Settings,
  },
];

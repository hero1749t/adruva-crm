/** Route chunk loaders shared between React.lazy and eager boot/hover preloading. */
export const routeLoaders = {
  dashboard: () => import("@/pages/DashboardPage"),
  leads: () => import("@/pages/LeadsPage"),
  leadDetail: () => import("@/pages/LeadDetailPage"),
  meetings: () => import("@/pages/MeetingsPage"),
  rejectedLeads: () => import("@/pages/RejectedLeadsPage"),
  clients: () => import("@/pages/ClientsPage"),
  clientDetail: () => import("@/pages/ClientDetailPage"),
  tasks: () => import("@/pages/TasksPage"),
  calendar: () => import("@/pages/CalendarPage"),
  documents: () => import("@/pages/DocumentsPage"),
  team: () => import("@/pages/TeamPage"),
  settings: () => import("@/pages/SettingsPage"),
  logs: () => import("@/pages/LogsPage"),
  payments: () => import("@/pages/PaymentsPage"),
  integrations: () => import("@/pages/IntegrationsPage"),
  reports: () => import("@/pages/ReportsPage"),
  customFields: () => import("@/pages/CustomFieldsPage"),
  profile: () => import("@/pages/ProfileSettingsPage"),
  notFound: () => import("@/pages/NotFound"),
  resetPassword: () => import("@/pages/ResetPasswordPage"),
};

type RoutePrefixMatch = {
  prefix: string;
  exact?: boolean;
  load: () => Promise<unknown>;
};

const ROUTE_PRELOAD_MAP: RoutePrefixMatch[] = [
  { prefix: "/", exact: true, load: routeLoaders.dashboard },
  { prefix: "/dashboard", load: routeLoaders.dashboard },
  { prefix: "/leads/", load: routeLoaders.leadDetail },
  { prefix: "/leads", load: routeLoaders.leads },
  { prefix: "/meetings", load: routeLoaders.meetings },
  { prefix: "/rejected-leads", load: routeLoaders.rejectedLeads },
  { prefix: "/clients/", load: routeLoaders.clientDetail },
  { prefix: "/clients", load: routeLoaders.clients },
  { prefix: "/tasks", load: routeLoaders.tasks },
  { prefix: "/calendar", load: routeLoaders.calendar },
  { prefix: "/documents", load: routeLoaders.documents },
  { prefix: "/team", load: routeLoaders.team },
  { prefix: "/roles", load: routeLoaders.team },
  { prefix: "/settings", load: routeLoaders.settings },
  { prefix: "/logs", load: routeLoaders.logs },
  { prefix: "/payments", load: routeLoaders.payments },
  { prefix: "/invoices", load: routeLoaders.payments },
  { prefix: "/integrations", load: routeLoaders.integrations },
  { prefix: "/reports", load: routeLoaders.reports },
  { prefix: "/custom-fields", load: routeLoaders.customFields },
  { prefix: "/profile", load: routeLoaders.profile },
  { prefix: "/reset-password", load: routeLoaders.resetPassword },
];

/** Warm the matching lazy page chunk before Auth/ProtectedRoute finishes resolving. */
export function preloadRoute(pathname: string): void {
  const match = ROUTE_PRELOAD_MAP.find((entry) =>
    entry.exact ? pathname === entry.prefix : pathname.startsWith(entry.prefix)
  );
  if (match) {
    void match.load().catch(() => undefined);
  }
}

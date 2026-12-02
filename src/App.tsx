import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { AppLayout } from "@/components/AppLayout";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import LoginPage from "@/pages/LoginPage";
import { Loader2 } from "lucide-react";

const DashboardPage = lazy(() => import("@/pages/DashboardPage"));
const LeadsPage = lazy(() => import("@/pages/LeadsPage"));
const LeadDetailPage = lazy(() => import("@/pages/LeadDetailPage"));
const MeetingsPage = lazy(() => import("@/pages/MeetingsPage"));
const RejectedLeadsPage = lazy(() => import("@/pages/RejectedLeadsPage"));
const ClientsPage = lazy(() => import("@/pages/ClientsPage"));
const ClientDetailPage = lazy(() => import("@/pages/ClientDetailPage"));
const TasksPage = lazy(() => import("@/pages/TasksPage"));
const CalendarPage = lazy(() => import("@/pages/CalendarPage"));
const TeamPage = lazy(() => import("@/pages/TeamPage"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const LogsPage = lazy(() => import("@/pages/LogsPage"));
const PaymentsPage = lazy(() => import("@/pages/PaymentsPage"));
const IntegrationsPage = lazy(() => import("@/pages/IntegrationsPage"));
const ReportsPage = lazy(() => import("@/pages/ReportsPage"));
const CustomFieldsPage = lazy(() => import("@/pages/CustomFieldsPage"));
const ProfileSettingsPage = lazy(() => import("@/pages/ProfileSettingsPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const ResetPasswordPage = lazy(() => import("@/pages/ResetPasswordPage"));

const PageLoader = () => (
  <div className="flex min-h-[60vh] items-center justify-center">
    <Loader2 className="h-7 w-7 animate-spin text-primary" />
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <AuthProvider>
          <BrowserRouter>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/" element={<AppLayout />}>
                  <Route index element={<Navigate to="/dashboard" replace />} />
                  <Route path="dashboard" element={<DashboardPage />} />
                  <Route path="leads" element={<ProtectedRoute resource="leads" routeName="Leads"><LeadsPage /></ProtectedRoute>} />
                  <Route path="leads/:id" element={<ProtectedRoute resource="leads" routeName="Lead Detail"><LeadDetailPage /></ProtectedRoute>} />
                  <Route path="meetings" element={<ProtectedRoute resource="meetings" routeName="Meeting"><MeetingsPage /></ProtectedRoute>} />
                  <Route path="clients" element={<ProtectedRoute resource="clients" routeName="Clients"><ClientsPage /></ProtectedRoute>} />
                  <Route path="clients/:id" element={<ProtectedRoute resource="clients" routeName="Client Detail"><ClientDetailPage /></ProtectedRoute>} />
                  <Route path="tasks" element={<ProtectedRoute resource="tasks" routeName="Tasks"><TasksPage /></ProtectedRoute>} />
                  <Route path="calendar" element={<CalendarPage />} />
                  <Route path="payments" element={<ProtectedRoute anyResources={["payments", "invoices"]} routeName="Payments"><PaymentsPage /></ProtectedRoute>} />
                  <Route path="integrations" element={<ProtectedRoute resource="integrations" routeName="Integrations"><IntegrationsPage /></ProtectedRoute>} />
                  <Route path="team" element={<ProtectedRoute anyResources={["team", "roles"]} routeName="Team"><TeamPage /></ProtectedRoute>} />
                  <Route path="rejected-leads" element={<ProtectedRoute resource="rejectedLeads" routeName="Rejected Leads"><RejectedLeadsPage /></ProtectedRoute>} />
                  <Route path="settings" element={<ProtectedRoute resource="settings" routeName="Settings"><SettingsPage /></ProtectedRoute>} />
                  <Route path="reports" element={<ProtectedRoute resource="reports" routeName="Reports"><ReportsPage /></ProtectedRoute>} />
                  <Route path="custom-fields" element={<ProtectedRoute resource="customFields" routeName="Custom Fields"><CustomFieldsPage /></ProtectedRoute>} />
                  <Route path="profile" element={<ProfileSettingsPage />} />
                  <Route path="roles" element={<Navigate to="/team" replace />} />
                  <Route path="invoices" element={<Navigate to="/payments" replace />} />
                  <Route path="logs" element={<ProtectedRoute allowedRoles={["owner", "admin"]} routeName="Logs"><LogsPage /></ProtectedRoute>} />
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;

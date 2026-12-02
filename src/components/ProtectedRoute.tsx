import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions, type RolePermissions } from "@/hooks/usePermissions";
import { logActivity } from "@/hooks/useActivityLog";
import { useToast } from "@/hooks/use-toast";

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: string[];
  /** Resource key from RolePermissions to check custom role access */
  resource?: keyof RolePermissions;
  /** Multiple resource keys where having at least one grants access (e.g. payments or invoices) */
  anyResources?: Array<keyof RolePermissions>;
  /** Minimum access level needed (defaults to "view") */
  minAccess?: "view" | "edit" | "full";
  routeName?: string;
}

export function ProtectedRoute({
  children,
  allowedRoles,
  resource,
  anyResources,
  minAccess = "view",
  routeName,
}: ProtectedRouteProps) {
  const { profile } = useAuth();
  const { hasAccessLevel, isOwner, loading } = usePermissions();
  const { toast } = useToast();
  const userRole = profile?.role || "team";
  const isChecking = loading || !profile;

  let isAllowed = false;
  if (!isChecking) {
    if (isOwner) {
      isAllowed = true;
    } else if (anyResources && anyResources.length > 0) {
      isAllowed = anyResources.some((res) => hasAccessLevel(res, minAccess));
    } else if (resource) {
      isAllowed = hasAccessLevel(resource, minAccess);
    } else if (allowedRoles) {
      isAllowed = allowedRoles.includes(userRole);
    } else {
      isAllowed = true;
    }
  }

  const isBlocked = !isChecking && !isAllowed;
  const resourceKey = resource || anyResources?.join(",");

  useEffect(() => {
    if (isBlocked && profile?.id) {
      logActivity({
        entity: "security",
        entityId: profile.id,
        action: "access_denied",
        metadata: {
          route: routeName || window.location.pathname,
          requiredRoles: allowedRoles,
          resource: resourceKey,
          minAccess,
          userRole,
        },
      });
      toast({
        title: "Access Denied",
        description: "You don't have permission to access this page.",
        variant: "destructive",
      });
    }
  }, [isBlocked, profile?.id, routeName, resourceKey, minAccess, userRole]);

  if (isChecking) {
    return (
      <div className="flex min-h-[240px] items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (isBlocked) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { DEFAULT_DRIVE_STATUS, fetchDriveStatus, type DriveStatusInfo } from "@/lib/drive-documents";

/** Shared React Query hook for Google Drive connection status and folder routing rules. */
export function useDriveStatus() {
  const { user } = useAuth();
  return useQuery<DriveStatusInfo>({
    queryKey: ["drive-status", user?.id],
    enabled: !!user?.id,
    staleTime: 60 * 1000,
    initialData: DEFAULT_DRIVE_STATUS,
    queryFn: fetchDriveStatus,
  });
}

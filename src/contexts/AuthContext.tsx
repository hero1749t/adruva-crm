import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { clearAuthCaches, readCachedProfile, writeCachedProfile } from "@/lib/auth-cache";
import { fetchAndCacheCustomRoles } from "@/lib/permission-utils";
import { queryClient } from "@/lib/query-client";
import type { User } from "@supabase/supabase-js";

type UserRole = "owner" | "admin" | "team" | "task_manager";

interface Profile {
  id: string;
  name: string;
  role: UserRole;
  status: string;
  email?: string;
  custom_role_id?: string;
  can_view_unassigned?: boolean;
  department_id?: string | null;
  sub_department_id?: string | null;
  employee_id?: string | null;
  whatsapp_number?: string | null;
  whatsapp_opt_in?: boolean;
}

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const inFlightProfileFetch = useRef<{ userId: string; promise: Promise<void> } | null>(null);

  const fetchProfile = async (userId: string, email?: string) => {
    if (inFlightProfileFetch.current?.userId === userId) {
      return inFlightProfileFetch.current.promise;
    }

    const promise = (async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .single();

      if (error || !data) {
        clearAuthCaches();
        await supabase.auth.signOut();
        setUser(null);
        setProfile(null);
        throw new Error("Profile not found");
      }

      if (data.status === "inactive") {
        clearAuthCaches();
        await supabase.auth.signOut();
        setUser(null);
        setProfile(null);
        throw new Error("Inactive account");
      }

      const resolvedProfile: Profile = { ...data, email, role: data.role as UserRole };
      writeCachedProfile(userId, resolvedProfile);
      setProfile(resolvedProfile);
    })().finally(() => {
      if (inFlightProfileFetch.current?.userId === userId) {
        inFlightProfileFetch.current = null;
      }
    });

    inFlightProfileFetch.current = { userId, promise };
    return promise;
  };

  useEffect(() => {
    let mounted = true;

    const hydrateSession = (sessionUser: User | null) => {
      if (!mounted) return;
      setUser(sessionUser);
      if (!sessionUser) {
        clearAuthCaches();
        queryClient.removeQueries({ queryKey: ["custom-roles"] });
        setProfile(null);
        setLoading(false);
        return;
      }

      // Unblock UI immediately on refresh with cached active profile while revalidating
      const cachedProfile = readCachedProfile<Profile>(sessionUser.id);
      if (cachedProfile) {
        setProfile(cachedProfile);
        setLoading(false);
      }

      // Run profile verification and custom roles prefetch concurrently on cold load
      void queryClient.prefetchQuery({
        queryKey: ["custom-roles"],
        queryFn: () => fetchAndCacheCustomRoles(sessionUser.id),
        staleTime: 5 * 60 * 1000,
      });

      fetchProfile(sessionUser.id, sessionUser.email)
        .catch(() => undefined)
        .finally(() => {
          if (mounted) setLoading(false);
        });
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        hydrateSession(session?.user ?? null);
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      hydrateSession(session?.user ?? null);
    }).catch(() => {
      if (mounted) setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };

    if (data.user) {
      const { data: prof } = await supabase
        .from("profiles")
        .select("status")
        .eq("id", data.user.id)
        .single();

      if (prof?.status === "inactive") {
        await supabase.auth.signOut();
        setUser(null);
        setProfile(null);
        return { error: "Your account has been deactivated. Please contact an administrator." };
      }
    }

    return { error: null };
  };

  const signOut = async () => {
    clearAuthCaches();
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider value={{ user, profile, loading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

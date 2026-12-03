import { supabase } from "@/integrations/supabase/client";

const WORKER_NOTIFY_EVENTS = new Set([
  "send-status-email",
  "notify-lead-assigned",
  "notify-client-created",
  "notify-task-assigned",
  "notify-task-deadline",
]);

const isMissingFunctionError = (error: unknown) => {
  const message = String((error as { message?: string } | undefined)?.message || "");
  return message.includes("404") || message.includes("NOT_FOUND") || message.includes("FunctionsHttpError");
};

export async function invokeSupabaseFunction<TBody extends Record<string, unknown>>(
  functionName: string,
  body?: TBody
) {
  if (WORKER_NOTIFY_EVENTS.has(functionName)) {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (token) {
        const resp = await fetch("/api/notify", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ event: functionName, ...(body || {}) }),
        });
        if (resp.ok) {
          return { data: await resp.json().catch(() => null), missing: false };
        }
      }
    } catch {
      // Fall back cleanly if Worker route is unreachable (e.g., standalone local Vite dev)
    }
  }

  try {
    const response = await supabase.functions.invoke(functionName, body ? { body } : undefined);
    if (response.error) {
      throw response.error;
    }
    return { data: response.data, missing: false };
  } catch (error) {
    if (isMissingFunctionError(error)) {
      return { data: null, missing: true };
    }
    throw error;
  }
}

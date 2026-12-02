import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export async function getResendConfig(adminClient: SupabaseClient): Promise<{
  apiKey: string;
  fromEmail: string;
}> {
  const { data } = await adminClient
    .from("integrations")
    .select("api_key_encrypted, config")
    .eq("provider", "resend")
    .eq("is_active", true)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const dbKey = data?.api_key_encrypted?.trim();
  const envKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const apiKey = dbKey || envKey || "";
  if (!apiKey) {
    throw new Error("Resend API key is not configured in Integrations or Supabase Secrets");
  }

  const config = (data?.config || {}) as Record<string, unknown>;
  const fromEmail =
    (typeof config.from_email === "string" && config.from_email.trim()) ||
    "Adruva CRM <onboarding@resend.dev>";

  return { apiKey, fromEmail };
}

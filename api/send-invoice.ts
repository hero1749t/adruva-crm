const DEFAULT_SUPABASE_URL = "https://lzlzkruqpmosysdzyzoz.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_72oiMrzxVRBwkmPQXFSg4Q_p-_YgERo";

interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

function getHeader(req: ApiRequest, name: string): string {
  const val = req.headers[name.toLowerCase()] ?? req.headers[name];
  if (Array.isArray(val)) return val[0] || "";
  return val || "";
}

async function supabaseRest(
  supabaseUrl: string,
  anonKey: string,
  authHeader: string,
  path: string,
  init?: RequestInit
) {
  return fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      Authorization: authHeader,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "authorization, content-type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const authHeader = getHeader(req, "authorization");
    if (!authHeader.startsWith("Bearer ")) {
      res.status(401).json({ error: "Missing authorization token" });
      return;
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
    const anonKey =
      process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || DEFAULT_SUPABASE_ANON_KEY;

    // 1. Verify authenticated caller
    const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: anonKey,
        Authorization: authHeader,
      },
    });
    if (!userResp.ok) {
      res.status(401).json({ error: "Invalid or expired session" });
      return;
    }
    const caller = (await userResp.json()) as { id: string; email?: string };

    // 2. Check caller profile & permissions
    const profileResp = await supabaseRest(
      supabaseUrl,
      anonKey,
      authHeader,
      `profiles?id=eq.${encodeURIComponent(caller.id)}&select=id,name,role,status,custom_role_id`
    );
    const profiles = (await profileResp.json()) as Array<{
      id: string;
      name: string;
      role: string;
      status: string;
      custom_role_id?: string | null;
    }>;
    const callerProfile = profiles?.[0];
    if (!callerProfile || callerProfile.status !== "active") {
      res.status(403).json({ error: "Inactive or unauthorized user profile" });
      return;
    }

    let canSendInvoices = callerProfile.role === "owner" || callerProfile.role === "admin";
    if (!canSendInvoices && callerProfile.custom_role_id) {
      const roleResp = await supabaseRest(
        supabaseUrl,
        anonKey,
        authHeader,
        `custom_roles?id=eq.${encodeURIComponent(callerProfile.custom_role_id)}&select=permissions`
      );
      const roles = (await roleResp.json()) as Array<{ permissions?: Record<string, { create?: boolean; update?: boolean; access?: string }> }>;
      const invPerm = roles?.[0]?.permissions?.invoices;
      canSendInvoices = Boolean(invPerm?.create || invPerm?.update || invPerm?.access === "edit" || invPerm?.access === "full");
    }

    if (!canSendInvoices) {
      res.status(403).json({ error: "You do not have permission to send invoices" });
      return;
    }

    const body = (typeof req.body === "string" ? JSON.parse(req.body) : req.body || {}) as {
      invoiceId?: string;
      toEmail?: string;
      subject?: string;
      html?: string;
      invoiceNumber?: string;
    };

    if (!body.invoiceId || !body.html) {
      res.status(400).json({ error: "Missing invoiceId or invoice HTML content" });
      return;
    }

    // 3. Fetch invoice + client record under RLS
    const invResp = await supabaseRest(
      supabaseUrl,
      anonKey,
      authHeader,
      `invoices?id=eq.${encodeURIComponent(body.invoiceId)}&select=id,invoice_number,status,clients!invoices_client_id_fkey(client_name,email)`
    );
    const invRows = (await invResp.json()) as Array<{
      id: string;
      invoice_number: string;
      status: string;
      clients?: { client_name?: string | null; email?: string | null } | null;
    }>;
    const invoice = invRows?.[0];
    if (!invoice) {
      res.status(404).json({ error: "Invoice not found or inaccessible" });
      return;
    }

    const recipientEmail = (body.toEmail || invoice.clients?.email || "").trim();
    if (!recipientEmail || !recipientEmail.includes("@")) {
      res.status(400).json({ error: "Client email address is missing or invalid" });
      return;
    }

    // 4. Read Resend API key from active integrations (owner/admin) or env
    let resendKey = (process.env.RESEND_API_KEY || "").trim();
    let fromEmail = "Adruva Solution <onboarding@resend.dev>";

    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    const integrationAuth = serviceKey ? `Bearer ${serviceKey}` : authHeader;
    const integrationResp = await supabaseRest(
      supabaseUrl,
      serviceKey || anonKey,
      integrationAuth,
      "integrations?provider=eq.resend&is_active=eq.true&order=updated_at.desc&limit=1&select=api_key_encrypted,config"
    );

    if (integrationResp.ok) {
      const intRows = (await integrationResp.json()) as Array<{
        api_key_encrypted?: string | null;
        config?: Record<string, unknown> | null;
      }>;
      const activeResend = intRows?.[0];
      if (activeResend?.api_key_encrypted?.trim()) {
        resendKey = activeResend.api_key_encrypted.trim();
      }
      if (typeof activeResend?.config?.from_email === "string" && activeResend.config.from_email.trim()) {
        fromEmail = activeResend.config.from_email.trim();
      }
    }

    if (!resendKey) {
      res.status(400).json({
        error: "Active Resend API key not found. Please verify Integrations -> Resend (Email) is active.",
      });
      return;
    }

    // 5. Deliver invoice via Resend HTTP API
    const subject =
      (body.subject || "").trim() ||
      `Invoice ${invoice.invoice_number} from Adruva Solution`;

    const resendResp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [recipientEmail],
        subject,
        html: body.html,
      }),
    });

    const resendData = (await resendResp.json()) as { id?: string; message?: string; name?: string };
    if (!resendResp.ok) {
      res.status(resendResp.status >= 400 && resendResp.status < 500 ? resendResp.status : 502).json({
        error: resendData?.message || "Resend rejected email delivery",
        details: resendData,
        from: fromEmail,
        to: recipientEmail,
      });
      return;
    }

    // 6. Mark draft invoice as sent (preserve paid/overdue status if already settled or overdue)
    const nextStatus = invoice.status === "draft" ? "sent" : invoice.status;
    if (nextStatus !== invoice.status) {
      await supabaseRest(
        supabaseUrl,
        anonKey,
        authHeader,
        `invoices?id=eq.${encodeURIComponent(invoice.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        }
      );
    }

    res.status(200).json({
      success: true,
      emailId: resendData?.id || null,
      to: recipientEmail,
      from: fromEmail,
      status: nextStatus,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send invoice";
    res.status(500).json({ error: message });
  }
}

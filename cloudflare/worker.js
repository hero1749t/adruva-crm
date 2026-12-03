function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (origin === "https://adruvawebtest.online" || origin.endsWith(".adruvawebtest.online")) return true;
  if (origin === "https://adruvawebtest.com" || origin.endsWith(".adruvawebtest.com")) return true;
  if (/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/i.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  return false;
}

function corsHeaders(request) {
  const origin = request.headers.get("origin") || "";
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type",
    Vary: "Origin",
  };
  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(request, status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders(request),
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
    },
  });
}

async function supabaseRest(env, authHeader, path, init = {}) {
  const supabaseUrl = env.SUPABASE_URL || "https://lzlzkruqpmosysdzyzoz.supabase.co";
  const anonKey = env.SUPABASE_ANON_KEY || "sb_publishable_72oiMrzxVRBwkmPQXFSg4Q_p-_YgERo";
  return fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      Authorization: authHeader,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

async function verifyCaller(env, authHeader) {
  if (!authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Missing authorization token" };
  }
  const supabaseUrl = env.SUPABASE_URL || "https://lzlzkruqpmosysdzyzoz.supabase.co";
  const anonKey = env.SUPABASE_ANON_KEY || "sb_publishable_72oiMrzxVRBwkmPQXFSg4Q_p-_YgERo";

  const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: authHeader },
  });
  if (!userResp.ok) {
    return { ok: false, status: 401, error: "Invalid or expired session" };
  }
  const user = await userResp.json();

  const profResp = await supabaseRest(
    env,
    authHeader,
    `profiles?id=eq.${encodeURIComponent(user.id)}&select=id,name,role,status,email,custom_role_id`
  );
  const profiles = profResp.ok ? await profResp.json() : [];
  const profile = profiles?.[0];
  if (!profile || profile.status !== "active") {
    return { ok: false, status: 403, error: "Inactive or unauthorized user profile" };
  }
  return { ok: true, user, profile };
}

async function getResendConfig(env, authHeader) {
  let apiKey = (env.RESEND_API_KEY || "").trim();
  let fromEmail = "Adruva CRM <noreply@adruvawebtest.online>";

  const intResp = await supabaseRest(
    env,
    authHeader,
    "integrations?provider=eq.resend&is_active=eq.true&order=updated_at.desc&limit=1&select=api_key_encrypted,config"
  );
  if (intResp.ok) {
    const rows = await intResp.json();
    const active = rows?.[0];
    if (active?.api_key_encrypted?.trim()) {
      apiKey = active.api_key_encrypted.trim();
    }
    if (typeof active?.config?.from_email === "string" && active.config.from_email.trim()) {
      fromEmail = active.config.from_email.trim();
    }
  }
  return { apiKey, fromEmail };
}

async function handleSendInvoice(request, env) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const { profile } = caller;
  let canSendInvoices = profile.role === "owner" || profile.role === "admin";
  if (!canSendInvoices && profile.custom_role_id) {
    const roleResp = await supabaseRest(
      env,
      authHeader,
      `custom_roles?id=eq.${encodeURIComponent(profile.custom_role_id)}&select=permissions`
    );
    const roles = roleResp.ok ? await roleResp.json() : [];
    const perm = roles?.[0]?.permissions?.invoices;
    canSendInvoices = Boolean(perm?.create || perm?.update || perm?.access === "edit" || perm?.access === "full");
  }
  if (!canSendInvoices) {
    return jsonResponse(request, 403, { error: "You do not have permission to send invoices" });
  }

  const body = await request.json().catch(() => ({}));
  if (!body?.invoiceId || !body?.html) {
    return jsonResponse(request, 400, { error: "Missing invoiceId or invoice HTML content" });
  }

  const invResp = await supabaseRest(
    env,
    authHeader,
    `invoices?id=eq.${encodeURIComponent(body.invoiceId)}&select=id,invoice_number,status,clients!invoices_client_id_fkey(client_name,email)`
  );
  const invRows = invResp.ok ? await invResp.json() : [];
  const invoice = invRows?.[0];
  if (!invoice) {
    return jsonResponse(request, 404, { error: "Invoice not found or inaccessible" });
  }

  const recipientEmail = String(body.toEmail || invoice.clients?.email || "").trim();
  if (!recipientEmail || !recipientEmail.includes("@")) {
    return jsonResponse(request, 400, { error: "Client email address is missing or invalid" });
  }

  const { apiKey, fromEmail } = await getResendConfig(env, authHeader);
  if (!apiKey) {
    return jsonResponse(request, 400, {
      error: "Active Resend API key not found. Please verify Integrations -> Resend (Email) is active.",
    });
  }

  const subject = String(body.subject || "").trim() || `Invoice ${invoice.invoice_number} from Adruva Solution`;
  const resendResp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [recipientEmail],
      subject,
      html: String(body.html),
    }),
  });

  const resendData = await resendResp.json().catch(() => ({}));
  if (!resendResp.ok) {
    console.log(JSON.stringify({ level: "warn", route: "/api/send-invoice", status: resendResp.status, error: resendData?.message }));
    return jsonResponse(request, resendResp.status >= 400 && resendResp.status < 500 ? resendResp.status : 502, {
      error: resendData?.message || "Resend rejected email delivery",
      details: resendData,
      from: fromEmail,
      to: recipientEmail,
    });
  }

  const nextStatus = invoice.status === "draft" ? "sent" : invoice.status;
  if (nextStatus !== invoice.status) {
    await supabaseRest(env, authHeader, `invoices?id=eq.${encodeURIComponent(invoice.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
  }

  console.log(JSON.stringify({ level: "info", route: "/api/send-invoice", invoiceId: invoice.id, to: recipientEmail }));
  return jsonResponse(request, 200, {
    success: true,
    emailId: resendData?.id || null,
    to: recipientEmail,
    from: fromEmail,
    status: nextStatus,
  });
}

const fmtINR = (value) => `Rs ${Number(value || 0).toLocaleString("en-IN")}`;
const pct = (numerator, denominator) => (denominator > 0 ? Math.round((numerator / denominator) * 100) : 0);

function buildWeeklyEmail(recipientName, scopedSection, metrics) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0b1120;font-family:'DM Sans',system-ui,sans-serif;-webkit-font-smoothing:antialiased">
<div style="max-width:620px;margin:0 auto;padding:32px 16px">
  <div style="background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);border-radius:16px 16px 0 0;padding:36px 40px;border:1px solid #1e3a5f;border-bottom:none">
    <table style="width:100%"><tr>
      <td>
        <div style="font-family:monospace;font-size:11px;font-weight:500;color:#60a5fa;text-transform:uppercase;letter-spacing:2px;margin-bottom:6px">Adruva CRM</div>
        <h1 style="margin:0;font-size:24px;font-weight:700;color:#f1f5f9">Weekly Report</h1>
      </td>
      <td style="text-align:right;vertical-align:top">
        <span style="display:inline-block;background:#60a5fa20;border:1px solid #60a5fa30;border-radius:8px;padding:8px 14px;font-family:monospace;font-size:12px;color:#93c5fd">${new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</span>
      </td>
    </tr></table>
  </div>
  <div style="background:#0f172a;padding:36px 40px;border:1px solid #1e3a5f;border-top:none;border-bottom:none">
    <p style="color:#94a3b8;margin:0 0 28px;font-size:15px">Hi <strong style="color:#f1f5f9">${recipientName}</strong>, here's your performance snapshot for the week.</p>
    <table style="width:100%;border-collapse:separate;border-spacing:8px;margin:0 -8px 20px"><tr>
      <td style="padding:20px 16px;background:linear-gradient(135deg,#064e3b,#065f46);border-radius:12px;text-align:center;width:33%"><div style="font-family:monospace;font-size:22px;font-weight:700;color:#34d399">${fmtINR(metrics.totalRevenue)}</div><div style="font-size:10px;color:#6ee7b7;text-transform:uppercase;margin-top:8px">Revenue</div></td>
      <td style="padding:20px 16px;background:linear-gradient(135deg,#1e3a5f,#1e40af20);border-radius:12px;text-align:center;width:33%"><div style="font-family:monospace;font-size:22px;font-weight:700;color:#60a5fa">${metrics.collectionRate}%</div><div style="font-size:10px;color:#93c5fd;text-transform:uppercase;margin-top:8px">Collection</div></td>
      <td style="padding:20px 16px;background:linear-gradient(135deg,#78350f40,#92400e30);border-radius:12px;text-align:center;width:33%"><div style="font-family:monospace;font-size:22px;font-weight:700;color:#fbbf24">${fmtINR(metrics.outstanding)}</div><div style="font-size:10px;color:#fcd34d;text-transform:uppercase;margin-top:8px">Outstanding</div></td>
    </tr></table>
    <table style="width:100%;border-collapse:separate;border-spacing:8px;margin:0 -8px 32px"><tr>
      <td style="padding:16px 12px;background:#1e293b;border-radius:10px;text-align:center;width:25%"><div style="font-family:monospace;font-size:20px;font-weight:700;color:#22d3ee">${metrics.activeClients}</div><div style="font-size:9px;color:#67e8f9;text-transform:uppercase;margin-top:6px">Clients</div></td>
      <td style="padding:16px 12px;background:#1e293b;border-radius:10px;text-align:center;width:25%"><div style="font-family:monospace;font-size:20px;font-weight:700;color:#34d399">${fmtINR(metrics.mrr)}</div><div style="font-size:9px;color:#6ee7b7;text-transform:uppercase;margin-top:6px">MRR</div></td>
      <td style="padding:16px 12px;background:#1e293b;border-radius:10px;text-align:center;width:25%"><div style="font-family:monospace;font-size:20px;font-weight:700;color:#a78bfa">${metrics.completedTasks}/${metrics.totalTasks}</div><div style="font-size:9px;color:#c4b5fd;text-transform:uppercase;margin-top:6px">Tasks Done</div></td>
      <td style="padding:16px 12px;background:#1e293b;border-radius:10px;text-align:center;width:25%"><div style="font-family:monospace;font-size:20px;font-weight:700;color:${metrics.overdueTasks > 0 ? "#f87171" : "#4ade80"}">${metrics.overdueTasks}</div><div style="font-size:9px;color:${metrics.overdueTasks > 0 ? "#fca5a5" : "#86efac"};text-transform:uppercase;margin-top:6px">Overdue</div></td>
    </tr></table>
    <div style="margin-bottom:28px">
      <div style="font-family:monospace;font-size:10px;color:#60a5fa;text-transform:uppercase;letter-spacing:2px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid #1e3a5f">Lead Pipeline</div>
      <table style="width:100%;border-collapse:collapse">
        <tr><td style="padding:10px 0;color:#94a3b8;font-size:14px">Total Leads</td><td style="text-align:right;font-weight:600;color:#f1f5f9">${metrics.totalLeads}</td></tr>
        <tr><td style="padding:10px 0;color:#94a3b8;font-size:14px;border-top:1px solid #1e293b">New Leads</td><td style="text-align:right;font-weight:600;color:#60a5fa;border-top:1px solid #1e293b">${metrics.newLeads}</td></tr>
        <tr><td style="padding:10px 0;color:#94a3b8;font-size:14px;border-top:1px solid #1e293b">Won</td><td style="text-align:right;font-weight:600;color:#34d399;border-top:1px solid #1e293b">${metrics.wonLeads}</td></tr>
        <tr><td style="padding:10px 0;color:#94a3b8;font-size:14px;border-top:1px solid #1e293b">Conversion Rate</td><td style="text-align:right;font-weight:700;color:#a78bfa;border-top:1px solid #1e293b">${pct(metrics.wonLeads, metrics.totalLeads)}%</td></tr>
      </table>
    </div>
    ${metrics.sourceRows ? `<div style="margin-bottom:28px"><div style="font-family:monospace;font-size:10px;color:#60a5fa;text-transform:uppercase;letter-spacing:2px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid #1e3a5f">Lead Sources</div><table style="width:100%;border-collapse:collapse">${metrics.sourceRows}</table></div>` : ""}
    ${metrics.topClientRows ? `<div style="margin-bottom:28px"><div style="font-family:monospace;font-size:10px;color:#60a5fa;text-transform:uppercase;letter-spacing:2px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid #1e3a5f">Top Clients by Revenue</div><table style="width:100%;border-collapse:collapse">${metrics.topClientRows}</table></div>` : ""}
    ${scopedSection}
  </div>
  <div style="background:#0b1120;border-radius:0 0 16px 16px;padding:24px 40px;border:1px solid #1e3a5f;border-top:none;text-align:center">
    <p style="color:#334155;font-size:11px;margin:0;font-family:monospace">Adruva CRM automated weekly report</p>
  </div>
</div></body></html>`;
}

async function handleWeeklyReport(request, env) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const { profile: currentProfile } = caller;
  if (currentProfile.role !== "owner" && currentProfile.role !== "admin") {
    return jsonResponse(request, 403, { error: "Only owners and admins can send the weekly report." });
  }

  const { apiKey, fromEmail } = await getResendConfig(env, authHeader);
  if (!apiKey) {
    return jsonResponse(request, 400, { error: "RESEND_API_KEY is not configured" });
  }

  const [profilesRes, invoicesRes, tasksRes, clientsRes, leadsRes] = await Promise.all([
    supabaseRest(env, authHeader, "profiles?status=eq.active&select=id,name,role,status,email"),
    supabaseRest(env, authHeader, "invoices?select=id,status,total_amount,client_id,created_at"),
    supabaseRest(env, authHeader, "tasks?select=id,status,assigned_to,client_id,completed_at,deadline"),
    supabaseRest(env, authHeader, "clients?select=id,client_name,status,monthly_payment,assigned_manager"),
    supabaseRest(env, authHeader, "leads?is_deleted=eq.false&select=id,status,source,assigned_to,created_at"),
  ]);

  const [profilesRaw, invoices, tasks, clients, leads] = await Promise.all([
    profilesRes.json(),
    invoicesRes.json(),
    tasksRes.json(),
    clientsRes.json(),
    leadsRes.json(),
  ]);

  const profiles = (profilesRaw || [])
    .filter((p) => p.email)
    .sort((a, b) => (a.id === currentProfile.id ? -1 : b.id === currentProfile.id ? 1 : a.name.localeCompare(b.name)));

  if (profiles.length === 0) {
    return jsonResponse(request, 200, { success: true, sent: 0, message: "No active team members found." });
  }

  const paidInvoices = (invoices || []).filter((i) => i.status === "paid");
  const totalRevenue = paidInvoices.reduce((s, i) => s + (i.total_amount || 0), 0);
  const outstanding = (invoices || []).filter((i) => i.status === "sent" || i.status === "overdue").reduce((s, i) => s + (i.total_amount || 0), 0);
  const sourceCounts = {};
  (leads || []).forEach((l) => {
    const src = l.source || "Unknown";
    sourceCounts[src] = (sourceCounts[src] || 0) + 1;
  });
  const sourceRows = Object.entries(sourceCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([src, count]) => `<tr><td style="padding:10px 16px;border-bottom:1px solid #1e293b;color:#cbd5e1;font-size:13px">${src}</td><td style="padding:10px 16px;border-bottom:1px solid #1e293b;text-align:right;color:#f1f5f9;font-weight:600;font-size:13px">${count}</td></tr>`)
    .join("");

  const clientRevMap = {};
  paidInvoices.forEach((inv) => {
    const c = (clients || []).find((x) => x.id === inv.client_id);
    const name = c?.client_name || "Unknown";
    if (!clientRevMap[inv.client_id]) clientRevMap[inv.client_id] = { name, rev: 0 };
    clientRevMap[inv.client_id].rev += inv.total_amount || 0;
  });
  const topClientRows = Object.values(clientRevMap)
    .sort((a, b) => b.rev - a.rev)
    .slice(0, 5)
    .map((c) => `<tr><td style="padding:10px 16px;border-bottom:1px solid #1e293b;color:#cbd5e1;font-size:13px">${c.name}</td><td style="padding:10px 16px;border-bottom:1px solid #1e293b;text-align:right;color:#34d399;font-weight:700;font-size:13px">${fmtINR(c.rev)}</td></tr>`)
    .join("");

  const sharedMetrics = {
    totalRevenue,
    collectionRate: pct(paidInvoices.length, (invoices || []).length),
    outstanding,
    activeClients: (clients || []).filter((c) => c.status === "active").length,
    mrr: (clients || []).filter((c) => c.status === "active" && c.monthly_payment).reduce((s, c) => s + (c.monthly_payment || 0), 0),
    completedTasks: (tasks || []).filter((t) => t.status === "completed").length,
    totalTasks: (tasks || []).length,
    overdueTasks: (tasks || []).filter((t) => t.status === "overdue").length,
    totalLeads: (leads || []).length,
    newLeads: (leads || []).filter((l) => l.status === "new_lead").length,
    wonLeads: (leads || []).filter((l) => l.status === "lead_won").length,
    sourceRows,
    topClientRows,
  };

  let sent = 0;
  for (const profile of profiles) {
    const html = buildWeeklyEmail(profile.name, "", sharedMetrics);
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: fromEmail,
        to: [profile.email],
        subject: `Weekly Report - ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`,
        html,
      }),
    });
    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      return jsonResponse(request, 502, { error: errData?.message || "Resend request failed" });
    }
    sent += 1;
  }

  console.log(JSON.stringify({ level: "info", route: "/api/weekly-report", sent }));
  return jsonResponse(request, 200, { success: true, sent });
}

function normalizeR2Key(rawPath) {
  const stripped = String(rawPath || "").replace(/^r2:/, "").replace(/^\/+/, "");
  if (!stripped || stripped.includes("..")) return null;
  return stripped;
}

async function sendResendEmail(apiKey, fromEmail, toList, subject, html) {
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: fromEmail, to: toList, subject, html }),
  });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, data };
}

async function handleFileUpload(request, env) {
  if (!env.R2_BUCKET) return jsonResponse(request, 500, { error: "R2_BUCKET binding is missing" });
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  const leadId = String(formData?.get("leadId") || "").trim();
  if (!file || typeof file === "string" || !leadId || leadId.includes("..") || leadId.includes("/")) {
    return jsonResponse(request, 400, { error: "Valid PDF file and leadId are required" });
  }
  const safeName = String(file.name || "document.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
  const key = `leads/${leadId}/${Date.now()}-${safeName}`;
  await env.R2_BUCKET.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type || "application/pdf" },
    customMetadata: { leadId, originalName: file.name || safeName, uploadedBy: caller.user.id },
  });

  return jsonResponse(request, 200, { path: `r2:${key}`, fileName: file.name || safeName, size: file.size || null });
}

async function handleFileView(request, env, url) {
  if (!env.R2_BUCKET) return jsonResponse(request, 500, { error: "R2_BUCKET binding is missing" });
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const key = normalizeR2Key(url.searchParams.get("path"));
  if (!key) return jsonResponse(request, 400, { error: "Invalid file path" });

  const obj = await env.R2_BUCKET.get(key);
  if (!obj) return jsonResponse(request, 404, { error: "File not found in R2" });

  const fileName = (url.searchParams.get("name") || key.split("/").pop() || "document.pdf").replace(/["\r\n]/g, "_");
  const download = url.searchParams.get("download") === "1";
  return new Response(obj.body, {
    status: 200,
    headers: {
      ...corsHeaders(request),
      "Content-Type": obj.httpMetadata?.contentType || "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      "Cache-Control": "private, max-age=300",
    },
  });
}

async function handleFileDelete(request, env, url) {
  if (!env.R2_BUCKET) return jsonResponse(request, 500, { error: "R2_BUCKET binding is missing" });
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const key = normalizeR2Key(url.searchParams.get("path"));
  if (!key) return jsonResponse(request, 400, { error: "Invalid file path" });

  await env.R2_BUCKET.delete(key);
  return jsonResponse(request, 200, { ok: true, deleted: key });
}

async function handleNotify(request, env) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const { apiKey, fromEmail } = await getResendConfig(env, authHeader);
  if (!apiKey) return jsonResponse(request, 400, { error: "Resend API key is not configured" });

  const body = await request.json().catch(() => ({}));
  const event = String(body.event || "").trim();
  const targetUserId = body.assignedToId || body.assignedTo || null;

  let recipients = [];
  if (targetUserId) {
    const profRes = await supabaseRest(env, authHeader, `profiles?id=eq.${encodeURIComponent(targetUserId)}&select=email,name`);
    const rows = profRes.ok ? await profRes.json() : [];
    if (rows?.[0]?.email) recipients = [rows[0].email];
  }
  if (recipients.length === 0 && event === "notify-client-created") {
    const ownersRes = await supabaseRest(env, authHeader, "profiles?role=in.(owner,admin)&status=eq.active&select=email");
    const rows = ownersRes.ok ? await ownersRes.json() : [];
    recipients = (rows || []).map((r) => r.email).filter(Boolean);
  }
  if (recipients.length === 0) {
    return jsonResponse(request, 200, { success: true, skipped: "No target email found" });
  }

  let subject = "Adruva CRM Notification";
  let htmlBody = "<p>CRM notification update.</p>";
  if (event === "notify-lead-assigned") {
    subject = `Lead Assigned: ${body.leadName || "Lead"}`;
    htmlBody = `<p>Hi ${body.assignedToName || "there"},</p><p>Lead <strong>${body.leadName || ""}</strong> has been assigned to you in Adruva CRM.</p>`;
  } else if (event === "notify-task-assigned") {
    subject = `Task Assigned: ${body.taskTitle || "Task"}`;
    htmlBody = `<p>Hi ${body.assignedToName || "there"},</p><p>Task <strong>${body.taskTitle || ""}</strong>${body.clientName ? ` for <strong>${body.clientName}</strong>` : ""} has been assigned to you.${body.deadline ? ` Deadline: ${body.deadline}.` : ""}</p>`;
  } else if (event === "notify-client-created") {
    subject = `New Client Onboarded: ${body.clientName || "Client"}`;
    htmlBody = `<p>Client <strong>${body.clientName || ""}</strong>${body.companyName ? ` (${body.companyName})` : ""} has been created in Adruva CRM.</p>`;
  } else if (event === "send-status-email") {
    subject = `Status Updated: ${body.entityName || body.entity || "Record"} → ${body.newStatus || ""}`;
    htmlBody = `<p><strong>${body.entityName || body.entity}</strong> status changed from <code>${body.oldStatus || ""}</code> to <code>${body.newStatus || ""}</code>.</p>`;
  }

  const sendRes = await sendResendEmail(apiKey, fromEmail, recipients, subject, `<div style="font-family:sans-serif;line-height:1.5">${htmlBody}<p style="color:#64748b;font-size:12px">Sent from Adruva CRM (crm.adruvawebtest.online)</p></div>`);
  if (!sendRes.ok) {
    return jsonResponse(request, 502, { error: sendRes.data?.message || "Resend rejected notification email" });
  }
  return jsonResponse(request, 200, { success: true, to: recipients, emailId: sendRes.data?.id || null });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return jsonResponse(request, 200, { ok: true, runtime: "cloudflare-workers" });
    }
    if (url.pathname === "/api/send-invoice" && request.method === "POST") {
      return handleSendInvoice(request, env);
    }
    if (url.pathname === "/api/weekly-report" && request.method === "POST") {
      return handleWeeklyReport(request, env);
    }
    if (url.pathname === "/api/notify" && request.method === "POST") {
      return handleNotify(request, env);
    }
    if (url.pathname === "/api/files/upload" && request.method === "POST") {
      return handleFileUpload(request, env);
    }
    if (url.pathname === "/api/files/view" && request.method === "GET") {
      return handleFileView(request, env, url);
    }
    if (url.pathname === "/api/files" && request.method === "DELETE") {
      return handleFileDelete(request, env, url);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return jsonResponse(request, 404, { error: "Assets binding not configured" });
  },
};

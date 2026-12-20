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

const DEFAULT_DRIVE_MODULE_FOLDERS = {
  lead: "Leads",
  meeting: "Meetings",
  client: "Clients",
  task: "Tasks",
  invoice: "Invoices",
  general: "General",
};

const DRIVE_CATEGORY_LABELS = {
  proposal: "Proposals",
  contract: "Contracts",
  invoice: "Invoices",
  audit: "Audits & Reports",
  meeting_notes: "Meeting Notes",
  outreach_evidence: "Outreach Evidence",
  response_evidence: "Response Evidence",
  asset: "Assets & Briefs",
  general: "General",
};

function sanitizeDriveSegment(value, fallback = "General") {
  const cleaned = String(value || "")
    .replace(/[\\/\r\n\0<>:"|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
  return cleaned || fallback;
}

function formatStatusFolderLabel(status) {
  const raw = String(status || "").trim();
  if (!raw) return "Uncategorized";
  return raw
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function normalizeDriveConfig(rawConfig = {}) {
  const moduleFolders = {
    ...DEFAULT_DRIVE_MODULE_FOLDERS,
    ...(rawConfig?.moduleFolders && typeof rawConfig.moduleFolders === "object" ? rawConfig.moduleFolders : {}),
  };
  return {
    connected: Boolean(rawConfig?.connected),
    email: typeof rawConfig?.email === "string" ? rawConfig.email : null,
    rootFolderId: typeof rawConfig?.rootFolderId === "string" && rawConfig.rootFolderId.trim() ? rawConfig.rootFolderId.trim() : null,
    rootFolderName: sanitizeDriveSegment(rawConfig?.rootFolderName || "Adruva CRM Documents", "Adruva CRM Documents"),
    folderStrategy: ["module_entity", "module_entity_category", "category_entity", "status_entity"].includes(rawConfig?.folderStrategy)
      ? rawConfig.folderStrategy
      : "module_entity",
    autoRename: rawConfig?.autoRename !== false,
    moduleFolders,
    connectedAt: typeof rawConfig?.connectedAt === "string" ? rawConfig.connectedAt : null,
  };
}

function parseDriveSecrets(raw) {
  if (!raw || typeof raw !== "string") return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function supabaseServiceRest(env, fallbackAuthHeader, path, init = {}) {
  const supabaseUrl = env.SUPABASE_URL || "https://lzlzkruqpmosysdzyzoz.supabase.co";
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const anonKey = env.SUPABASE_ANON_KEY || "sb_publishable_72oiMrzxVRBwkmPQXFSg4Q_p-_YgERo";
  const headers = {
    apikey: serviceKey || anonKey,
    Authorization: serviceKey ? `Bearer ${serviceKey}` : fallbackAuthHeader,
    "Content-Type": "application/json",
    ...(init.headers || {}),
  };
  return fetch(`${supabaseUrl}/rest/v1/${path}`, { ...init, headers });
}

async function getDriveIntegrationState(env, fallbackAuthHeader = "") {
  const resp = await supabaseServiceRest(
    env,
    fallbackAuthHeader,
    "integrations?provider=eq.google_drive&order=updated_at.desc&limit=1&select=id,name,provider,api_key_encrypted,is_active,config"
  );
  if (!resp.ok) {
    return { row: null, secrets: {}, config: normalizeDriveConfig({}) };
  }
  const rows = await resp.json().catch(() => []);
  const row = rows?.[0] || null;
  const secrets = parseDriveSecrets(row?.api_key_encrypted);
  const config = normalizeDriveConfig(row?.config || {});
  return { row, secrets, config };
}

function resolveGoogleOAuthClient(env, secrets) {
  const clientId = String(secrets?.clientId || env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = String(secrets?.clientSecret || env.GOOGLE_CLIENT_SECRET || "").trim();
  return { clientId, clientSecret };
}

function toBase64Url(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(str) {
  const padded = String(str).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(str).length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function signOAuthState(env, payload) {
  const secretText = String(env.DRIVE_STATE_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || "adruva-drive-state");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secretText),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const dataBytes = new TextEncoder().encode(JSON.stringify(payload));
  const dataPart = toBase64Url(dataBytes);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(dataPart));
  return `${dataPart}.${toBase64Url(sig)}`;
}

async function verifyOAuthState(env, stateToken) {
  const parts = String(stateToken || "").split(".");
  if (parts.length !== 2) return null;
  const [dataPart, sigPart] = parts;
  const secretText = String(env.DRIVE_STATE_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || "adruva-drive-state");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secretText),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    fromBase64Url(sigPart),
    new TextEncoder().encode(dataPart)
  );
  if (!valid) return null;
  const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(dataPart)));
  if (!payload?.exp || Date.now() > payload.exp) return null;
  return payload;
}

async function getGoogleAccessToken(env, secrets) {
  const { clientId, clientSecret } = resolveGoogleOAuthClient(env, secrets);
  const refreshToken = String(secrets?.refreshToken || "").trim();
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Google Drive is not connected yet");
  }
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.access_token) {
    throw new Error(data?.error_description || data?.error || "Failed to refresh Google Drive token");
  }
  return data.access_token;
}

function escapeDriveQueryValue(val) {
  return String(val || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function findOrCreateDriveFolder(accessToken, folderName, parentId = null, existingFolderId = null) {
  const cleanName = sanitizeDriveSegment(folderName, "General");

  // 1. Reuse explicitly persisted folder ID if it still exists and is not trashed
  if (existingFolderId) {
    const checkResp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(existingFolderId)}?fields=id,name,trashed,webViewLink&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (checkResp.ok) {
      const checkData = await checkResp.json().catch(() => ({}));
      if (checkData?.id && !checkData?.trashed) {
        return { ...checkData, reused: true };
      }
    }
  }

  // 2. Strictly check Drive for an existing non-trashed folder with the same name under parentId
  const queryParts = [
    `name = '${escapeDriveQueryValue(cleanName)}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    "trashed = false",
  ];
  if (parentId) {
    queryParts.push(`'${escapeDriveQueryValue(parentId)}' in parents`);
  } else {
    queryParts.push("'root' in parents");
  }

  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(queryParts.join(" and "))}&orderBy=createdTime&fields=files(id,name,webViewLink)&pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const searchResp = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!searchResp.ok) {
    const searchErr = await searchResp.json().catch(() => ({}));
    throw new Error(searchErr?.error?.message || `Could not verify existing Drive folder "${cleanName}" — aborted to avoid duplicates`);
  }
  const searchData = await searchResp.json().catch(() => ({}));
  if (Array.isArray(searchData.files) && searchData.files.length > 0) {
    return { ...searchData.files[0], reused: true };
  }

  // 3. Only create when verified absent
  const metadata = {
    name: cleanName,
    mimeType: "application/vnd.google-apps.folder",
    ...(parentId ? { parents: [parentId] } : {}),
  };
  const createResp = await fetch("https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink&supportsAllDrives=true", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(metadata),
  });
  const created = await createResp.json().catch(() => ({}));
  if (!createResp.ok || !created?.id) {
    throw new Error(created?.error?.message || `Failed to create Drive folder "${cleanName}"`);
  }
  return { ...created, reused: false };
}

function buildFolderPlan(config, { entityType = "general", entityName = "", category = "general", status = "", priority = "", customFolderPath = "" }) {
  if (customFolderPath && customFolderPath.trim()) {
    const customSegments = customFolderPath
      .split("/")
      .map((s) => sanitizeDriveSegment(s, ""))
      .filter(Boolean);
    if (customSegments.length > 0) {
      return {
        segments: customSegments,
        folderPath: [config.rootFolderName, ...customSegments].join(" / "),
      };
    }
  }

  const moduleFolder = sanitizeDriveSegment(config.moduleFolders?.[entityType] || DEFAULT_DRIVE_MODULE_FOLDERS[entityType] || "General");
  const entitySegment = entityName ? sanitizeDriveSegment(entityName, "") : "";
  const categoryLabel = sanitizeDriveSegment(DRIVE_CATEGORY_LABELS[category] || category || "General");
  const statusLabel = status ? formatStatusFolderLabel(status) : "";
  const prioritySegment = priority ? sanitizeDriveSegment(priority.toUpperCase(), "") : "";

  let segments = [];
  if (config.folderStrategy === "module_entity_category") {
    segments = [moduleFolder, entitySegment || "Unlinked", categoryLabel];
  } else if (config.folderStrategy === "category_entity") {
    segments = [categoryLabel, entitySegment || moduleFolder];
  } else if (config.folderStrategy === "status_entity") {
    segments = [moduleFolder, statusLabel || prioritySegment || "Active", entitySegment || "Unlinked"];
  } else {
    segments = entitySegment ? [moduleFolder, entitySegment] : [moduleFolder];
  }

  const cleanSegments = segments.filter(Boolean);
  return {
    segments: cleanSegments,
    folderPath: [config.rootFolderName, ...cleanSegments].join(" / "),
  };
}

function formatDriveFileName(originalName, config, { entityName = "", category = "general" }) {
  const safeOriginal = String(originalName || "document.pdf").replace(/[\\/\r\n\0<>:"|?*]+/g, "_").trim() || "document.pdf";
  if (!config.autoRename) return safeOriginal;

  const dotIdx = safeOriginal.lastIndexOf(".");
  const baseName = dotIdx > 0 ? safeOriginal.slice(0, dotIdx) : safeOriginal;
  const ext = dotIdx > 0 ? safeOriginal.slice(dotIdx) : "";
  const datePart = new Date().toISOString().slice(0, 10);
  const entityPart = entityName ? sanitizeDriveSegment(entityName, "").replace(/\s+/g, "_") : "";
  const categoryPart = sanitizeDriveSegment(category || "general", "general").replace(/\s+/g, "_");

  const prefix = [entityPart, categoryPart, datePart].filter(Boolean).join("_");
  if (!prefix) return safeOriginal;
  if (baseName.startsWith(prefix)) return safeOriginal;
  return `${prefix}_${baseName.slice(0, 80)}${ext}`;
}

async function ensureDriveFoldersForPlan(env, fallbackAuthHeader, accessToken, config, segments) {
  let rootId = config.rootFolderId;
  let rootUrl = rootId ? `https://drive.google.com/drive/folders/${rootId}` : null;
  if (!rootId) {
    const rootFolder = await findOrCreateDriveFolder(accessToken, config.rootFolderName, null);
    rootId = rootFolder.id;
    rootUrl = rootFolder.webViewLink || `https://drive.google.com/drive/folders/${rootId}`;
  }

  let currentParentId = rootId;
  let currentUrl = rootUrl;
  let accumulatedPath = config.rootFolderName;

  for (const segment of segments) {
    accumulatedPath = `${accumulatedPath} / ${segment}`;
    const cacheResp = await supabaseServiceRest(
      env,
      fallbackAuthHeader,
      `drive_folder_cache?root_folder_id=eq.${encodeURIComponent(rootId)}&folder_path=eq.${encodeURIComponent(accumulatedPath)}&limit=1&select=drive_folder_id,drive_folder_url`
    ).catch(() => null);
    const cachedRows = cacheResp?.ok ? await cacheResp.json().catch(() => []) : [];
    const cached = cachedRows?.[0];

    let resolvedId = cached?.drive_folder_id || null;
    let resolvedUrl = cached?.drive_folder_url || null;

    if (resolvedId) {
      const checkResp = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(resolvedId)}?fields=id,trashed,webViewLink&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const checkData = checkResp.ok ? await checkResp.json().catch(() => null) : null;
      if (!checkData?.id || checkData?.trashed) {
        resolvedId = null;
      } else {
        resolvedUrl = checkData.webViewLink || resolvedUrl;
      }
    }

    if (!resolvedId) {
      const folder = await findOrCreateDriveFolder(accessToken, segment, currentParentId);
      resolvedId = folder.id;
      resolvedUrl = folder.webViewLink || `https://drive.google.com/drive/folders/${resolvedId}`;
      await supabaseServiceRest(env, fallbackAuthHeader, "drive_folder_cache?on_conflict=root_folder_id,folder_path", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          root_folder_id: rootId,
          folder_path: accumulatedPath,
          drive_folder_id: resolvedId,
          drive_folder_url: resolvedUrl,
          updated_at: new Date().toISOString(),
        }),
      }).catch(() => undefined);
    }

    currentParentId = resolvedId;
    currentUrl = resolvedUrl;
  }

  return {
    rootFolderId: rootId,
    targetFolderId: currentParentId,
    folderPath: accumulatedPath,
    folderUrl: currentUrl,
  };
}

async function uploadBytesToGoogleDrive(accessToken, folderId, fileName, mimeType, bytes) {
  const boundary = `adruva_drive_${crypto.randomUUID().replace(/-/g, "")}`;
  const metadataPart = JSON.stringify({
    name: fileName,
    parents: folderId ? [folderId] : undefined,
  });

  const encoder = new TextEncoder();
  const headerBytes = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n--${boundary}\r\nContent-Type: ${mimeType || "application/octet-stream"}\r\n\r\n`
  );
  const footerBytes = encoder.encode(`\r\n--${boundary}--`);
  const fileBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

  const combined = new Uint8Array(headerBytes.length + fileBytes.length + footerBytes.length);
  combined.set(headerBytes, 0);
  combined.set(fileBytes, headerBytes.length);
  combined.set(footerBytes, headerBytes.length + fileBytes.length);

  const resp = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink,webContentLink,parents",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: combined,
    }
  );
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.id) {
    throw new Error(data?.error?.message || "Google Drive file upload failed");
  }
  return data;
}

async function handleDriveStatus(request, env) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const { row, secrets, config } = await getDriveIntegrationState(env, authHeader);
  const { clientId, clientSecret } = resolveGoogleOAuthClient(env, secrets);
  const connected = Boolean(row?.is_active && config.connected && secrets?.refreshToken && clientId && clientSecret);

  return jsonResponse(request, 200, {
    connected,
    isActive: Boolean(row?.is_active),
    email: config.email,
    hasClientCredentials: Boolean(clientId && clientSecret),
    clientIdConfigured: Boolean(clientId),
    rootFolderId: config.rootFolderId,
    rootFolderName: config.rootFolderName,
    rootFolderUrl: config.rootFolderId ? `https://drive.google.com/drive/folders/${config.rootFolderId}` : null,
    folderStrategy: config.folderStrategy,
    autoRename: config.autoRename,
    moduleFolders: config.moduleFolders,
    connectedAt: config.connectedAt,
  });
}

async function handleDriveOAuthUrl(request, env) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });
  if (caller.profile.role !== "owner") {
    return jsonResponse(request, 403, { error: "Only the CRM owner can connect Google Drive" });
  }

  const body = await request.json().catch(() => ({}));
  const { row, secrets } = await getDriveIntegrationState(env, authHeader);
  const clientId = String(body?.clientId || secrets?.clientId || env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = String(body?.clientSecret || secrets?.clientSecret || env.GOOGLE_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    return jsonResponse(request, 400, { error: "Google OAuth Client ID and Client Secret are required first." });
  }

  const origin = new URL(request.url).origin;
  const redirectUri = `${origin}/api/drive/oauth/callback`;
  const state = await signOAuthState(env, {
    uid: caller.user.id,
    origin,
    integrationId: row?.id || null,
    exp: Date.now() + 15 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    scope: [
      "https://www.googleapis.com/auth/drive.file",
      "https://www.googleapis.com/auth/userinfo.email",
    ].join(" "),
    state,
  });

  return jsonResponse(request, 200, {
    authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    redirectUri,
  });
}

async function handleDriveOAuthCallback(request, env, url) {
  const origin = url.origin;
  const redirectWithStatus = (status, reason = "") => {
    const dest = new URL(`${origin}/integrations`);
    dest.searchParams.set("drive", status);
    if (reason) dest.searchParams.set("reason", reason.slice(0, 180));
    return Response.redirect(dest.toString(), 302);
  };

  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    return redirectWithStatus("error", oauthError);
  }

  const code = url.searchParams.get("code");
  const stateToken = url.searchParams.get("state");
  const state = await verifyOAuthState(env, stateToken);
  if (!code || !state) {
    return redirectWithStatus("error", "Invalid or expired Google OAuth session");
  }

  const { row, secrets, config } = await getDriveIntegrationState(env);
  const { clientId, clientSecret } = resolveGoogleOAuthClient(env, secrets);
  if (!clientId || !clientSecret) {
    return redirectWithStatus("error", "Missing Google OAuth client credentials");
  }

  const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: `${origin}/api/drive/oauth/callback`,
      grant_type: "authorization_code",
    }).toString(),
  });
  const tokenData = await tokenResp.json().catch(() => ({}));
  if (!tokenResp.ok || !tokenData?.access_token) {
    return redirectWithStatus("error", tokenData?.error_description || tokenData?.error || "OAuth token exchange failed");
  }

  const refreshToken = String(tokenData.refresh_token || secrets?.refreshToken || "").trim();
  if (!refreshToken) {
    return redirectWithStatus("error", "Google did not return a refresh token. Please remove app access in Google Account and reconnect.");
  }

  let email = config.email;
  try {
    const userResp = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (userResp.ok) {
      const userData = await userResp.json();
      if (userData?.email) email = userData.email;
    }
  } catch {
    // Non-fatal
  }

  let rootFolderId = config.rootFolderId;
  if (!rootFolderId) {
    const rootFolder = await findOrCreateDriveFolder(tokenData.access_token, config.rootFolderName, null).catch(() => null);
    if (rootFolder?.id) rootFolderId = rootFolder.id;
  }

  const nextSecrets = {
    ...secrets,
    clientId,
    clientSecret,
    refreshToken,
  };
  const nextConfig = {
    ...config,
    connected: true,
    email,
    rootFolderId,
    connectedAt: new Date().toISOString(),
  };

  if (row?.id) {
    await supabaseServiceRest(env, "", `integrations?id=eq.${encodeURIComponent(row.id)}`, {
      method: "PATCH",
      body: JSON.stringify({
        is_active: true,
        api_key_encrypted: JSON.stringify(nextSecrets),
        config: nextConfig,
        updated_at: new Date().toISOString(),
      }),
    });
  } else {
    await supabaseServiceRest(env, "", "integrations", {
      method: "POST",
      body: JSON.stringify({
        name: "Google Drive Storage",
        provider: "google_drive",
        api_key_encrypted: JSON.stringify(nextSecrets),
        is_active: true,
        config: nextConfig,
        created_by: state.uid || null,
      }),
    });
  }

  return redirectWithStatus("connected");
}

async function handleDriveTestOrEnsureRoot(request, env, createFolders = false) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });
  if (caller.profile.role !== "owner" && caller.profile.role !== "admin") {
    return jsonResponse(request, 403, { error: "Only owners and admins can manage Drive folders" });
  }

  const body = await request.json().catch(() => ({}));
  const { row, secrets, config } = await getDriveIntegrationState(env, authHeader);
  const accessToken = await getGoogleAccessToken(env, secrets);

  const effectiveConfig = normalizeDriveConfig({
    ...config,
    ...(body?.rootFolderName ? { rootFolderName: body.rootFolderName } : {}),
    ...(body?.rootFolderId !== undefined ? { rootFolderId: body.rootFolderId } : {}),
  });

  let rootFolderId = effectiveConfig.rootFolderId;
  let rootFolderUrl = rootFolderId ? `https://drive.google.com/drive/folders/${rootFolderId}` : null;
  if (rootFolderId) {
    const checkResp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rootFolderId)}?fields=id,name,trashed,webViewLink&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const checkData = await checkResp.json().catch(() => ({}));
    if (!checkResp.ok || !checkData?.id || checkData?.trashed) {
      rootFolderId = null;
    } else {
      rootFolderUrl = checkData.webViewLink || rootFolderUrl;
    }
  }
  if (!rootFolderId) {
    const createdRoot = await findOrCreateDriveFolder(accessToken, effectiveConfig.rootFolderName, null);
    rootFolderId = createdRoot.id;
    rootFolderUrl = createdRoot.webViewLink || `https://drive.google.com/drive/folders/${rootFolderId}`;
  }

  const savedModuleFolderIds =
    config && typeof config.moduleFolderIds === "object" && config.moduleFolderIds !== null
      ? { ...config.moduleFolderIds }
      : {};
  const createdModuleFolders = [];
  let createdCount = 0;
  let reusedCount = 0;
  if (createFolders) {
    for (const [moduleKey, folderLabel] of Object.entries(effectiveConfig.moduleFolders)) {
      const f = await findOrCreateDriveFolder(
        accessToken,
        folderLabel,
        rootFolderId,
        savedModuleFolderIds[moduleKey] || null
      );
      savedModuleFolderIds[moduleKey] = f.id;
      if (f.reused) reusedCount += 1;
      else createdCount += 1;
      createdModuleFolders.push({
        module: moduleKey,
        name: f.name,
        id: f.id,
        url: f.webViewLink,
        reused: Boolean(f.reused),
      });
    }
  }

  if (row?.id) {
    await supabaseServiceRest(env, authHeader, `integrations?id=eq.${encodeURIComponent(row.id)}`, {
      method: "PATCH",
      body: JSON.stringify({
        config: {
          ...effectiveConfig,
          rootFolderId,
          moduleFolderIds: savedModuleFolderIds,
        },
        updated_at: new Date().toISOString(),
      }),
    });
  }

  return jsonResponse(request, 200, {
    ok: true,
    email: effectiveConfig.email,
    rootFolderId,
    rootFolderName: effectiveConfig.rootFolderName,
    rootFolderUrl,
    moduleFolders: createdModuleFolders,
    createdCount,
    reusedCount,
  });
}

async function handleDriveDisconnect(request, env) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });
  if (caller.profile.role !== "owner") {
    return jsonResponse(request, 403, { error: "Only owners can disconnect Google Drive" });
  }

  const { row, secrets, config } = await getDriveIntegrationState(env, authHeader);
  if (!row?.id) return jsonResponse(request, 200, { ok: true });

  const nextSecrets = { ...secrets };
  delete nextSecrets.refreshToken;

  await supabaseServiceRest(env, authHeader, `integrations?id=eq.${encodeURIComponent(row.id)}`, {
    method: "PATCH",
    body: JSON.stringify({
      is_active: false,
      api_key_encrypted: JSON.stringify(nextSecrets),
      config: { ...config, connected: false, email: null, connectedAt: null },
      updated_at: new Date().toISOString(),
    }),
  });

  return jsonResponse(request, 200, { ok: true });
}

async function handleDriveUpload(request, env) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!file || typeof file === "string") {
    return jsonResponse(request, 400, { error: "Valid document file is required" });
  }

  const entityType = String(formData?.get("entityType") || "general").trim().toLowerCase();
  const entityId = String(formData?.get("entityId") || "").trim();
  const entityName = String(formData?.get("entityName") || "").trim();
  const category = String(formData?.get("category") || "general").trim().toLowerCase();
  const status = String(formData?.get("status") || "").trim();
  const priority = String(formData?.get("priority") || "").trim();
  const customFolderPath = String(formData?.get("customFolderPath") || "").trim();

  const { row, secrets, config } = await getDriveIntegrationState(env, authHeader);
  const { clientId, clientSecret } = resolveGoogleOAuthClient(env, secrets);
  const driveReady = Boolean(row?.is_active && config.connected && secrets?.refreshToken && clientId && clientSecret);

  const plan = buildFolderPlan(config, {
    entityType,
    entityName,
    category,
    status,
    priority,
    customFolderPath,
  });
  const targetFileName = formatDriveFileName(file.name, config, { entityName, category });
  const bytes = await file.arrayBuffer();
  const mimeType = file.type || "application/pdf";

  if (driveReady) {
    const accessToken = await getGoogleAccessToken(env, secrets);
    const folderInfo = await ensureDriveFoldersForPlan(env, authHeader, accessToken, config, plan.segments);
    const uploaded = await uploadBytesToGoogleDrive(accessToken, folderInfo.targetFolderId, targetFileName, mimeType, bytes);

    return jsonResponse(request, 200, {
      storageProvider: "google_drive",
      storagePath: `gdrive:${uploaded.id}`,
      fileName: uploaded.name || targetFileName,
      originalFileName: file.name || targetFileName,
      mimeType: uploaded.mimeType || mimeType,
      fileSize: Number(uploaded.size || file.size || bytes.byteLength),
      driveFileId: uploaded.id,
      driveFolderId: folderInfo.targetFolderId,
      driveFolderPath: folderInfo.folderPath,
      driveWebViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
      driveDownloadLink: uploaded.webContentLink || null,
    });
  }

  if (env.R2_BUCKET) {
    const safeOrig = String(file.name || "document.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
    const safeKeyPrefix = [entityType || "general", entityId || "unlinked"]
      .map((p) => p.replace(/[^a-zA-Z0-9._-]/g, "_"))
      .join("/");
    const key = `crm-docs/${safeKeyPrefix}/${Date.now()}-${safeOrig}`;
    await env.R2_BUCKET.put(key, bytes, {
      httpMetadata: { contentType: mimeType },
      customMetadata: {
        entityType,
        entityId,
        category,
        originalName: file.name || safeOrig,
        uploadedBy: caller.user.id,
      },
    });
    return jsonResponse(request, 200, {
      storageProvider: "r2",
      storagePath: `r2:${key}`,
      fileName: targetFileName,
      originalFileName: file.name || safeOrig,
      mimeType,
      fileSize: file.size || bytes.byteLength,
      driveFileId: null,
      driveFolderId: null,
      driveFolderPath: plan.folderPath,
      driveWebViewLink: null,
      driveDownloadLink: null,
    });
  }

  return jsonResponse(request, 503, { error: "Neither Google Drive nor R2 storage is configured." });
}

async function handleDriveFileGet(request, env, url) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const fileId = String(url.searchParams.get("fileId") || "").replace(/^gdrive:/, "").trim();
  if (!fileId || fileId.includes("/") || fileId.includes("..")) {
    return jsonResponse(request, 400, { error: "Invalid Google Drive fileId" });
  }

  const { secrets } = await getDriveIntegrationState(env, authHeader);
  const accessToken = await getGoogleAccessToken(env, secrets);

  const metaResp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!metaResp.ok) {
    return jsonResponse(request, metaResp.status === 404 ? 404 : 502, { error: "File not found in Google Drive" });
  }
  const meta = await metaResp.json().catch(() => ({}));

  const mediaResp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!mediaResp.ok) {
    return jsonResponse(request, 502, { error: "Failed to stream file from Google Drive" });
  }

  const fileName = (url.searchParams.get("name") || meta?.name || "document.pdf").replace(/["\r\n]/g, "_");
  const download = url.searchParams.get("download") === "1";
  return new Response(mediaResp.body, {
    status: 200,
    headers: {
      ...corsHeaders(request),
      "Content-Type": meta?.mimeType || mediaResp.headers.get("content-type") || "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      "Cache-Control": "private, max-age=300",
    },
  });
}

async function handleDriveFileDelete(request, env, url) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return jsonResponse(request, caller.status, { error: caller.error });

  const fileId = String(url.searchParams.get("fileId") || "").replace(/^gdrive:/, "").trim();
  if (!fileId || fileId.includes("/") || fileId.includes("..")) {
    return jsonResponse(request, 400, { error: "Invalid Google Drive fileId" });
  }

  const { secrets } = await getDriveIntegrationState(env, authHeader);
  const accessToken = await getGoogleAccessToken(env, secrets);
  const resp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ trashed: true }),
    }
  );
  if (!resp.ok && resp.status !== 404) {
    const err = await resp.json().catch(() => ({}));
    return jsonResponse(request, 502, { error: err?.error?.message || "Failed to remove file from Google Drive" });
  }
  return jsonResponse(request, 200, { ok: true, trashed: fileId });
}

function normalizeWhatsAppPhoneInput(raw) {
  const clean = String(raw || "").trim().replace(/[\s\-()]/g, "");
  if (!clean) return null;
  if (/^\+[1-9][0-9]{7,14}$/.test(clean)) return clean;
  const digits = clean.replace(/[^0-9]/g, "");
  if (/^0[6-9][0-9]{9}$/.test(digits)) return `+91${digits.slice(1)}`;
  if (/^[6-9][0-9]{9}$/.test(digits)) return `+91${digits}`;
  if (/^[1-9][0-9]{10,14}$/.test(digits)) return `+${digits}`;
  return null;
}

async function requireWhatsAppAdmin(request, env) {
  const authHeader = request.headers.get("authorization") || "";
  const caller = await verifyCaller(env, authHeader);
  if (!caller.ok) return { ok: false, response: jsonResponse(request, caller.status, { error: caller.error }) };
  if (caller.profile.role !== "owner" && caller.profile.role !== "admin") {
    return {
      ok: false,
      response: jsonResponse(request, 403, { error: "Only owners and admins can manage WhatsApp notifications" }),
    };
  }
  return { ok: true, caller, authHeader };
}

async function handleWhatsAppStatus(request, env) {
  const gate = await requireWhatsAppAdmin(request, env);
  if (!gate.ok) return gate.response;

  const [stateResp, outboxResp] = await Promise.all([
    supabaseServiceRest(env, gate.authHeader, "whatsapp_gateway_state?id=eq.1&select=*"),
    supabaseServiceRest(
      env,
      gate.authHeader,
      "whatsapp_outbox?order=created_at.desc&limit=20&select=id,user_id,phone,event_type,title,message,status,attempts,error_message,sent_at,created_at"
    ),
  ]);

  const stateRows = stateResp.ok ? await stateResp.json().catch(() => []) : [];
  const outboxRows = outboxResp.ok ? await outboxResp.json().catch(() => []) : [];
  const state = stateRows?.[0] || {
    status: "disconnected",
    qr_data_url: null,
    connected_phone: null,
    connected_name: null,
    last_heartbeat_at: null,
    last_error: null,
    logout_requested: false,
    reconnect_requested: false,
  };

  const heartbeatMs = state.last_heartbeat_at ? Date.parse(state.last_heartbeat_at) : 0;
  const gatewayOnline = Boolean(heartbeatMs && Date.now() - heartbeatMs < 90_000);

  return jsonResponse(request, 200, {
    gatewayOnline,
    state,
    recentOutbox: outboxRows || [],
  });
}

async function handleWhatsAppTest(request, env) {
  const gate = await requireWhatsAppAdmin(request, env);
  if (!gate.ok) return gate.response;

  const body = await request.json().catch(() => ({}));
  let targetPhone = normalizeWhatsAppPhoneInput(body.phone);

  if (!targetPhone) {
    const profResp = await supabaseServiceRest(
      env,
      gate.authHeader,
      `profiles?id=eq.${encodeURIComponent(gate.caller.profile.id)}&select=whatsapp_number`
    );
    const profRows = profResp.ok ? await profResp.json().catch(() => []) : [];
    targetPhone = normalizeWhatsAppPhoneInput(profRows?.[0]?.whatsapp_number);
  }

  if (!targetPhone) {
    return jsonResponse(request, 400, {
      error: "Enter a test WhatsApp number or save your WhatsApp number in Team / Profile first.",
    });
  }

  const title = String(body.title || "WhatsApp Test Alert").trim();
  const message = String(
    body.message ||
      `Hello ${gate.caller.profile.name}, persistent WhatsApp notifications are active on Adruva CRM.`
  ).trim();

  const insertResp = await supabaseServiceRest(env, gate.authHeader, "whatsapp_outbox", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      user_id: gate.caller.profile.id,
      phone: targetPhone,
      event_type: "test",
      title,
      message,
      entity_url: "/integrations",
      status: "pending",
    }),
  });

  const rows = insertResp.ok ? await insertResp.json().catch(() => []) : null;
  if (!insertResp.ok) {
    const err = await insertResp.text().catch(() => "Failed queueing test message");
    return jsonResponse(request, 502, { error: err });
  }

  return jsonResponse(request, 200, { ok: true, queued: rows?.[0] || null, phone: targetPhone });
}

async function handleWhatsAppControl(request, env, action) {
  const gate = await requireWhatsAppAdmin(request, env);
  if (!gate.ok) return gate.response;

  const patch =
    action === "logout"
      ? { logout_requested: true, reconnect_requested: false, updated_at: new Date().toISOString() }
      : { reconnect_requested: true, logout_requested: false, updated_at: new Date().toISOString() };

  const resp = await supabaseServiceRest(env, gate.authHeader, "whatsapp_gateway_state?id=eq.1", {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(patch),
  });

  if (!resp.ok) {
    const err = await resp.text().catch(() => "Failed updating gateway control state");
    return jsonResponse(request, 502, { error: err });
  }

  return jsonResponse(request, 200, { ok: true, action });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    try {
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
      if (url.pathname === "/api/drive/status" && request.method === "GET") {
        return handleDriveStatus(request, env);
      }
      if (url.pathname === "/api/drive/oauth/url" && request.method === "POST") {
        return handleDriveOAuthUrl(request, env);
      }
      if (url.pathname === "/api/drive/oauth/callback" && request.method === "GET") {
        return handleDriveOAuthCallback(request, env, url);
      }
      if (url.pathname === "/api/drive/test" && request.method === "POST") {
        return handleDriveTestOrEnsureRoot(request, env, false);
      }
      if (url.pathname === "/api/drive/folders/create" && request.method === "POST") {
        return handleDriveTestOrEnsureRoot(request, env, true);
      }
      if (url.pathname === "/api/drive/disconnect" && request.method === "POST") {
        return handleDriveDisconnect(request, env);
      }
      if (url.pathname === "/api/drive/upload" && request.method === "POST") {
        return handleDriveUpload(request, env);
      }
      if (url.pathname === "/api/drive/file" && request.method === "GET") {
        return handleDriveFileGet(request, env, url);
      }
      if (url.pathname === "/api/drive/file" && request.method === "DELETE") {
        return handleDriveFileDelete(request, env, url);
      }
      if (url.pathname === "/api/whatsapp/status" && request.method === "GET") {
        return handleWhatsAppStatus(request, env);
      }
      if (url.pathname === "/api/whatsapp/test" && request.method === "POST") {
        return handleWhatsAppTest(request, env);
      }
      if (url.pathname === "/api/whatsapp/reconnect" && request.method === "POST") {
        return handleWhatsAppControl(request, env, "reconnect");
      }
      if (url.pathname === "/api/whatsapp/logout" && request.method === "POST") {
        return handleWhatsAppControl(request, env, "logout");
      }
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return jsonResponse(request, 404, { error: "Assets binding not configured" });
    } catch (err) {
      console.log(JSON.stringify({ level: "error", route: url.pathname, error: err?.message || String(err) }));
      return jsonResponse(request, 500, { error: err?.message || "Internal server error" });
    }
  },
};

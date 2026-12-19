import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import pkg from "whatsapp-web.js";
import QRCode from "qrcode";
import { createClient } from "@supabase/supabase-js";

const { Client, LocalAuth } = pkg;

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const CRM_BASE_URL = (process.env.CRM_BASE_URL || "https://crm.adruvawebtest.online").replace(/\/+$/, "");
const DATA_PATH = path.resolve(process.env.WWEBJS_DATA_PATH || "./data/wwebjs_auth");
const CLIENT_ID = process.env.WHATSAPP_CLIENT_ID || "adruva-main";
const EXECUTABLE_PATH = (process.env.PUPPETEER_EXECUTABLE_PATH || "").trim() || undefined;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("[gateway] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

fs.mkdirSync(DATA_PATH, { recursive: true });

let isReady = false;
let isShuttingDown = false;
let isReinitializing = false;
let reconnectAttempt = 0;
let currentClient = null;
let outboxBusy = false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cleanStaleChromiumLocks() {
  const sessionDir = path.join(DATA_PATH, `session-${CLIENT_ID}`);
  for (const lockName of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
    const p = path.join(sessionDir, lockName);
    try {
      if (fs.existsSync(p) || fs.lstatSync(p)) {
        fs.rmSync(p, { force: true });
      }
    } catch {
      // ignore missing lock
    }
  }
}

function clearSavedSession() {
  const sessionDir = path.join(DATA_PATH, `session-${CLIENT_ID}`);
  fs.rmSync(sessionDir, { recursive: true, force: true });
}

async function updateGatewayState(patch) {
  const payload = {
    ...patch,
    session_client_id: CLIENT_ID,
    last_heartbeat_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from("whatsapp_gateway_state").update(payload).eq("id", 1);
  if (error) {
    console.error("[gateway] Failed updating gateway state:", error.message);
  }
}

function formatOutboxMessage(row) {
  const lines = [`*Adruva CRM · ${row.title}*`, "", row.message];
  if (row.entity_url) {
    const fullUrl = row.entity_url.startsWith("http") ? row.entity_url : `${CRM_BASE_URL}${row.entity_url}`;
    lines.push("", `Open in CRM: ${fullUrl}`);
  }
  return lines.join("\n");
}

function createWhatsAppClient() {
  cleanStaleChromiumLocks();

  const client = new Client({
    authStrategy: new LocalAuth({
      clientId: CLIENT_ID,
      dataPath: DATA_PATH,
    }),
    restartOnAuthFail: true,
    puppeteer: {
      headless: true,
      executablePath: EXECUTABLE_PATH,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-accelerated-2d-canvas",
        "--no-first-run",
        "--no-zygote",
        "--disable-gpu",
      ],
    },
  });

  client.on("qr", async (qr) => {
    isReady = false;
    try {
      const qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
      await updateGatewayState({
        status: "qr_ready",
        qr_data_url: qrDataUrl,
        last_error: null,
      });
      console.log("[gateway] QR generated — open Integrations page in CRM to scan.");
    } catch (err) {
      console.error("[gateway] QR encode error:", err.message);
    }
  });

  client.on("authenticated", async () => {
    console.log("[gateway] Session authenticated (LocalAuth persisted).");
    await updateGatewayState({
      status: "connecting",
      qr_data_url: null,
      last_error: null,
    });
  });

  client.on("auth_failure", async (msg) => {
    isReady = false;
    console.error("[gateway] Authentication failure:", msg);
    await updateGatewayState({
      status: "error",
      qr_data_url: null,
      last_error: `Auth failure: ${msg}`,
    });
  });

  client.on("ready", async () => {
    isReady = true;
    reconnectAttempt = 0;
    const phone = client.info?.wid?.user ? `+${client.info.wid.user}` : null;
    const pushname = client.info?.pushname || null;
    console.log(`[gateway] WhatsApp ready as ${pushname || "CRM"} (${phone || "unknown"})`);
    await updateGatewayState({
      status: "connected",
      qr_data_url: null,
      connected_phone: phone,
      connected_name: pushname,
      logout_requested: false,
      reconnect_requested: false,
      last_error: null,
    });
  });

  client.on("disconnected", async (reason) => {
    isReady = false;
    console.warn("[gateway] Disconnected:", reason);

    if (isShuttingDown) return;

    if (reason === "LOGOUT") {
      clearSavedSession();
      await updateGatewayState({
        status: "disconnected",
        qr_data_url: null,
        connected_phone: null,
        connected_name: null,
        last_error: "Logged out from phone or CRM panel. Scan QR to reconnect.",
      });
      scheduleReinitialize(3000);
      return;
    }

    // Transient network / navigation drop: preserve LocalAuth files & reconnect
    await updateGatewayState({
      status: "connecting",
      qr_data_url: null,
      last_error: `Reconnecting after ${reason || "disconnect"}...`,
    });
    const delayMs = Math.min(30000, 5000 * Math.pow(1.5, reconnectAttempt));
    reconnectAttempt += 1;
    scheduleReinitialize(delayMs);
  });

  return client;
}

async function scheduleReinitialize(delayMs) {
  if (isShuttingDown || isReinitializing) return;
  isReinitializing = true;
  try {
    if (currentClient) {
      await currentClient.destroy().catch(() => {});
      currentClient = null;
    }
    await sleep(delayMs);
    if (isShuttingDown) return;
    currentClient = createWhatsAppClient();
    await currentClient.initialize();
  } catch (err) {
    console.error("[gateway] Reinitialize error:", err.message);
    await updateGatewayState({
      status: "error",
      last_error: err.message,
    });
  } finally {
    isReinitializing = false;
  }
}

async function handleControlLoop() {
  if (isShuttingDown) return;
  try {
    await updateGatewayState({});

    const { data, error } = await supabase
      .from("whatsapp_gateway_state")
      .select("logout_requested, reconnect_requested")
      .eq("id", 1)
      .single();

    if (error || !data) return;

    if (data.logout_requested) {
      console.log("[gateway] Manual logout requested from CRM panel.");
      isReady = false;
      try {
        if (currentClient) {
          await currentClient.logout().catch(() => {});
          await currentClient.destroy().catch(() => {});
          currentClient = null;
        }
      } finally {
        clearSavedSession();
        await updateGatewayState({
          status: "disconnected",
          qr_data_url: null,
          connected_phone: null,
          connected_name: null,
          logout_requested: false,
          reconnect_requested: false,
          last_error: null,
        });
        scheduleReinitialize(1500);
      }
      return;
    }

    if (data.reconnect_requested) {
      console.log("[gateway] Manual reconnect requested from CRM panel (preserving session).");
      await updateGatewayState({
        status: "connecting",
        reconnect_requested: false,
        last_error: null,
      });
      scheduleReinitialize(1000);
    }
  } catch (err) {
    console.error("[gateway] Control loop error:", err.message);
  }
}

async function processOutboxBatch() {
  if (!isReady || !currentClient || outboxBusy || isShuttingDown) return;
  outboxBusy = true;

  try {
    const { data: items, error } = await supabase.rpc("claim_whatsapp_outbox_batch", { p_limit: 5 });
    if (error) {
      console.error("[gateway] Outbox claim error:", error.message);
      return;
    }
    if (!items || items.length === 0) return;

    for (const row of items) {
      if (!isReady || isShuttingDown) {
        await supabase
          .from("whatsapp_outbox")
          .update({ status: "pending", locked_at: null })
          .eq("id", row.id);
        continue;
      }

      const digits = String(row.phone || "").replace(/\D/g, "");
      if (!digits) {
        await supabase
          .from("whatsapp_outbox")
          .update({ status: "skipped", error_message: "Empty phone number", locked_at: null })
          .eq("id", row.id);
        continue;
      }

      try {
        const numberId = await currentClient.getNumberId(digits);
        if (!numberId) {
          await supabase
            .from("whatsapp_outbox")
            .update({
              status: "skipped",
              error_message: `Number ${row.phone} is not registered on WhatsApp`,
              locked_at: null,
            })
            .eq("id", row.id);
          continue;
        }

        const sentMsg = await currentClient.sendMessage(numberId._serialized, formatOutboxMessage(row));
        await supabase
          .from("whatsapp_outbox")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            external_message_id: sentMsg?.id?._serialized || null,
            error_message: null,
            locked_at: null,
          })
          .eq("id", row.id);

        console.log(`[gateway] Sent ${row.event_type} to ${row.phone}`);
      } catch (sendErr) {
        const nextAttempts = Number(row.attempts || 1);
        const exhausted = nextAttempts >= Number(row.max_attempts || 3);
        const retryAt = new Date(Date.now() + nextAttempts * 30000).toISOString();

        await supabase
          .from("whatsapp_outbox")
          .update({
            status: exhausted ? "failed" : "pending",
            scheduled_for: exhausted ? row.scheduled_for : retryAt,
            error_message: sendErr?.message || String(sendErr),
            locked_at: null,
          })
          .eq("id", row.id);

        console.error(`[gateway] Failed sending to ${row.phone}:`, sendErr?.message || sendErr);
      }

      // Pace outbound notifications (1.5s) to prevent WhatsApp spam heuristics
      await sleep(1500);
    }
  } finally {
    outboxBusy = false;
  }
}

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[gateway] Shutting down cleanly (${signal}) — preserving LocalAuth session...`);
  await updateGatewayState({ status: "disconnected" }).catch(() => {});
  if (currentClient) {
    await currentClient.destroy().catch(() => {});
  }
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

await updateGatewayState({ status: "connecting", last_error: null });
currentClient = createWhatsAppClient();
currentClient.initialize().catch(async (err) => {
  console.error("[gateway] Initial startup error:", err.message);
  await updateGatewayState({ status: "error", last_error: err.message });
});

setInterval(handleControlLoop, 5000);
setInterval(processOutboxBatch, 4000);

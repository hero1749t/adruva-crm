import { getAccessToken } from "@/lib/drive-documents";

export type GatewaySessionStatus = "disconnected" | "qr_ready" | "connecting" | "connected" | "error";

export interface WhatsAppGatewayState {
  status: GatewaySessionStatus;
  qr_data_url: string | null;
  connected_phone: string | null;
  connected_name: string | null;
  session_client_id?: string;
  logout_requested?: boolean;
  reconnect_requested?: boolean;
  last_heartbeat_at: string | null;
  last_error: string | null;
  updated_at?: string;
}

export interface WhatsAppOutboxItem {
  id: string;
  user_id: string;
  phone: string;
  event_type: string;
  title: string;
  message: string;
  status: "pending" | "processing" | "sent" | "failed" | "skipped";
  attempts: number;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface WhatsAppStatusResponse {
  workerAvailable: boolean;
  gatewayOnline: boolean;
  state: WhatsAppGatewayState;
  recentOutbox: WhatsAppOutboxItem[];
}

export const DEFAULT_WHATSAPP_STATUS: WhatsAppStatusResponse = {
  workerAvailable: false,
  gatewayOnline: false,
  state: {
    status: "disconnected",
    qr_data_url: null,
    connected_phone: null,
    connected_name: null,
    last_heartbeat_at: null,
    last_error: null,
  },
  recentOutbox: [],
};

/** Normalizes phone numbers to E.164 (defaults 10-digit Indian mobile numbers to +91). */
export function normalizeWhatsAppPhone(raw: string | null | undefined): string | null {
  const clean = String(raw || "")
    .trim()
    .replace(/[\s\-()]/g, "");
  if (!clean) return null;

  if (/^\+[1-9][0-9]{7,14}$/.test(clean)) return clean;

  const digits = clean.replace(/[^0-9]/g, "");
  if (/^0[6-9][0-9]{9}$/.test(digits)) return `+91${digits.slice(1)}`;
  if (/^[6-9][0-9]{9}$/.test(digits)) return `+91${digits}`;
  if (/^[1-9][0-9]{10,14}$/.test(digits)) return `+${digits}`;

  return null;
}

export async function fetchWhatsAppStatus(): Promise<WhatsAppStatusResponse> {
  const token = await getAccessToken();
  if (!token) return DEFAULT_WHATSAPP_STATUS;

  try {
    const resp = await fetch("/api/whatsapp/status", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const contentType = resp.headers.get("content-type") || "";
    if (!resp.ok || !contentType.includes("application/json")) {
      return DEFAULT_WHATSAPP_STATUS;
    }
    const payload = await resp.json();
    return {
      workerAvailable: true,
      gatewayOnline: Boolean(payload?.gatewayOnline),
      state: {
        ...DEFAULT_WHATSAPP_STATUS.state,
        ...(payload?.state || {}),
      },
      recentOutbox: Array.isArray(payload?.recentOutbox) ? payload.recentOutbox : [],
    };
  } catch {
    return DEFAULT_WHATSAPP_STATUS;
  }
}

export async function sendWhatsAppTest(params: { phone?: string; message?: string }) {
  const token = await getAccessToken();
  if (!token) throw new Error("Not authenticated");

  const resp = await fetch("/api/whatsapp/test", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(payload?.error || "Failed queuing test WhatsApp notification");
  return payload;
}

export async function controlWhatsAppGateway(action: "reconnect" | "logout") {
  const token = await getAccessToken();
  if (!token) throw new Error("Not authenticated");

  const resp = await fetch(`/api/whatsapp/${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(payload?.error || `Failed to ${action} WhatsApp gateway`);
  return payload;
}

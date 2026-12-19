# Adruva CRM — Persistent WhatsApp Gateway (`whatsapp-web.js`)

Single-session Node.js gateway that links **one** CRM WhatsApp account via `LocalAuth`, syncs live QR codes to Adruva CRM (`/integrations`), and delivers RBAC-scoped employee alerts from `public.whatsapp_outbox`.

## Session Persistence Rules
- **Single Instance Only:** Never run more than 1 replica on the same `WHATSAPP_CLIENT_ID` (two simultaneous connections cause WhatsApp to revoke the session).
- **Persistent Auth Storage:** Keep `WWEBJS_DATA_PATH` on a mounted Docker volume (`/data/wwebjs_auth`) or local persistent folder.
- **No Auto-Logout:** Network blips reconnect automatically without deleting auth files. The session clears **only** if you click **Logout WhatsApp Session** in `/integrations` or unlink from your phone's *Linked Devices*.
- **WhatsApp 14-Day Rule:** Keep the linked physical phone online at least once every 14 days.

## Option A — Run with Docker Compose (Recommended for 24×7 VPS / Cloud)
```bash
cd whatsapp-gateway
cp .env.example .env
# Fill SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env
docker compose up -d --build
docker compose logs -f
```

## Option B — Run Locally with Node.js (Windows / Mac / Linux)
```bash
cd whatsapp-gateway
cp .env.example .env
# Fill SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env
npm install
npm start
```

Then open **`https://crm.adruvawebtest.online/integrations`**, scan the QR code once, and click **Send Test Message**.

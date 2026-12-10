# Ninety7 Connect

A dedicated **cross-network sharing ecosystem** for school offices, staff laptops, and mobile phones. Works seamlessly across **different Wi-Fi networks, mobile hotspots, and cellular data** so staff never have to rely on personal WhatsApp or Telegram for school files.

## Key Capabilities

- **Join Once via QR or Invite Link (Permanent Connection):** Staff scan a QR or open an invite link once and receive a long-lived revocable device token. No daily re-pairing, even across Wi-Fi / hotspot / cellular switches.
- **Instant Admin Revocation:** School Admins can kick any individual device (e.g., a lost phone) or remove an entire staff member—disconnection takes effect immediately.
- **Three Sharing Spaces:**
  - **My Devices:** Sync clipboard text, screenshots, and files across your own linked PC, laptop, and phone.
  - **Office Rooms:** Department rooms (`#General Staff`, `#Principal Office`, `#Accounts`, `#Admissions`, `#Exam Cell`, plus custom rooms).
  - **Direct (Staff-to-Staff):** Private 1-on-1 transfers between active staff.
- **Universal Sharing & Previews:**
  - Copied text & URLs with **1-click Copy** and `Ctrl+V` paste (including clipboard screenshots).
  - Photos (inline thumbnail + zoomable **Lightbox**), Videos (streaming player with HTTP Range seek), PDFs (inline **PDF Viewer**), and any file type.
  - Search & filter by type (`All`, `Text & Links`, `Photos`, `Videos`, `PDFs`, `Files`).
- **Installable PWA + Android Share Sheet:** Install on Android, iOS, Windows, and macOS. On Android, tap **Share → Ninety7 Connect** from Gallery, Camera, Files, or Chrome.
- **Windows PC Tray Companion (`companion/`):** Optional system tray utility for office PCs with 1-click clipboard send/copy and Windows toast alerts.

---

## Quick Start (Local Testing)

```bash
npm install
npm run dev
```

Open `http://localhost:3000`:
1. Complete the **Initial School Setup** (creates your school workspace, starter Office Rooms, and first Admin device).
2. Click **Admin Console & QR Invites** to generate single-use or multi-use QR/invite links for staff.
3. Click **Pair Device** to link your phone or Windows Tray Companion under your own profile.

---

## Managed Cloud Deployment (Works Over Cellular, Hotspots & Any Wi-Fi)

To connect every office PC, laptop, and phone across the school from anywhere on the internet:

### 1. Set up Supabase (Free Tier Database + File Storage)
1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** and run the contents of [`supabase/schema.sql`](./supabase/schema.sql).
3. Copy your **Project URL** (`NEXT_PUBLIC_SUPABASE_URL`) and **Service Role Key** (`SUPABASE_SERVICE_ROLE_KEY`).

### 2. Deploy to Vercel
1. Push this folder to GitHub (or import into Vercel).
2. Add environment variables in Vercel (see `.env.example`):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SUPABASE_STORAGE_BUCKET=ninety7-files`
3. Deploy! Your school gets an HTTPS URL (e.g., `https://ninety7-connect.vercel.app`) that works everywhere and enables PWA installation + Android Share Sheet.

---

## Windows PC Tray Companion

On any Windows office PC (requires Python 3.10+):
1. In the web app, open **Pair Device → Generate QR** to get an 8-character pairing code.
2. Double-click `companion/start-tray.bat`.
3. Enter your Ninety7 Connect URL and pairing code once — the tray icon stays connected permanently in your Windows taskbar.

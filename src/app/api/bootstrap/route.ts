import { NextResponse } from "next/server";
import { clearDeviceCookie, resolveSession } from "@/lib/auth/session";
import { getStore } from "@/lib/store";
import type { BootstrapPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const store = getStore();
    const workspace = await store.getWorkspace();
    const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || null;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || null;

    if (!workspace) {
      const payload: BootstrapPayload = {
        configured: false,
        authenticated: false,
        storageMode: store.mode,
        storageUsage: null,
        vapidPublicKey,
        unreadCounts: {},
        workspace: null,
        user: null,
        device: null,
        myDevices: [],
        rooms: [],
        staff: [],
      };
      return NextResponse.json(payload);
    }

    const { session, revoked } = await resolveSession(req);
    if (!session) {
      const payload: BootstrapPayload = {
        configured: true,
        authenticated: false,
        revoked,
        storageMode: store.mode,
        storageUsage: null,
        vapidPublicKey,
        unreadCounts: {},
        workspace,
        user: null,
        device: null,
        myDevices: [],
        rooms: [],
        staff: [],
      };
      const res = NextResponse.json(payload);
      if (revoked) clearDeviceCookie(res);
      return res;
    }

    const countsOnly = new URL(req.url).searchParams.get("countsOnly") === "1";
    if (countsOnly) {
      const unreadCounts = await store.getUnreadCounts(session.user.id, session.user.role);
      return NextResponse.json({ unreadCounts });
    }

    const [myDevices, rooms, staff, storageUsage, unreadCounts] = await Promise.all([
      store.listMyDevices(session.user.id),
      store.listRoomsForUser(session.user.id, session.user.role),
      store.listActiveStaff(),
      store.getStorageUsage(),
      store.getUnreadCounts(session.user.id, session.user.role),
    ]);

    const payload: BootstrapPayload = {
      configured: true,
      authenticated: true,
      storageMode: store.mode,
      storageUsage,
      vapidPublicKey,
      supabaseUrl,
      supabaseAnonKey,
      unreadCounts,
      workspace: session.workspace,
      user: session.user,
      device: session.device,
      myDevices,
      rooms,
      staff: staff.map((s) => ({
        id: s.id,
        name: s.name,
        title: s.title,
        role: s.role,
        roleName: s.roleName,
        status: s.status,
        lastSeenAt: s.lastSeenAt || null,
      })),
    };

    return NextResponse.json(payload);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message: unknown }).message)
        : "Failed to initialize Ninety7 Connect backend.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalStore, canonicalDmScopeId } from "@/lib/store/local-store";
import { sha256 } from "@/lib/crypto";
import { classifyItemType } from "@/lib/utils";

describe("Ninety7 Connect LocalStore & Auth Lifecycle", () => {
  let tmpDir: string;
  let store: LocalStore;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ninety7-test-"));
    store = new LocalStore(tmpDir);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("sets up workspace, issues permanent admin token, and creates starter rooms", async () => {
    const setup = await store.setupWorkspace({
      schoolName: "Ninety7 High School",
      adminName: "Principal Rao",
      adminTitle: "Principal",
      deviceLabel: "Principal PC",
      platform: "Windows PC",
    });

    expect(setup.workspace.schoolName).toBe("Ninety7 High School");
    expect(setup.rooms.length).toBeGreaterThanOrEqual(5);

    const session = await store.getSessionByTokenHash(sha256(setup.rawToken));
    expect(session).not.toBeNull();
    expect("revoked" in session!).toBe(false);
    if (session && !("revoked" in session)) {
      expect(session.user.role).toBe("admin");
      expect(session.device.label).toBe("Principal PC");
    }
  });

  it("enforces single-use invites, room access, multi-device pairing, and instant revocation", async () => {
    const setup = await store.setupWorkspace({
      schoolName: "Ninety7 Academy",
      adminName: "Admin User",
      adminTitle: "Admin",
      deviceLabel: "Admin PC",
      platform: "Windows PC",
    });

    const accountsRoom = setup.rooms.find((r) => r.name === "Accounts")!;
    const examRoom = setup.rooms.find((r) => r.name === "Exam Cell")!;

    // Admin creates a single-use invite assigned only to Accounts (plus General Staff default)
    const invite = await store.createInvite({
      kind: "join_user",
      label: "Accounts Onboarding",
      role: "staff",
      roomIds: [accountsRoom.id],
      maxUses: 1,
      expiresInHours: 24,
      createdBy: setup.user.id,
    });

    const firstJoin = await store.redeemInvite({
      code: invite.code,
      name: "Ramesh Kumar",
      title: "Accountant",
      deviceLabel: "Ramesh Android",
      platform: "Android",
    });
    expect(firstJoin.ok).toBe(true);
    if (!firstJoin.ok) return;

    // Single-use invite cannot be reused
    const secondAttempt = await store.redeemInvite({
      code: invite.code,
      name: "Intruder",
      title: "Guest",
      deviceLabel: "Unknown Phone",
      platform: "Android",
    });
    expect(secondAttempt.ok).toBe(false);

    // Ramesh can access Accounts, cannot access Exam Cell
    expect(await store.canAccessScope(firstJoin.user.id, "staff", "room", accountsRoom.id)).toBe(true);
    expect(await store.canAccessScope(firstJoin.user.id, "staff", "room", examRoom.id)).toBe(false);

    // Ramesh generates a personal device-link code for his Windows Laptop
    const linkInvite = await store.createInvite({
      kind: "link_device",
      label: "Link Laptop",
      role: "staff",
      targetUserId: firstJoin.user.id,
      roomIds: [],
      maxUses: 1,
      expiresInHours: 1,
      createdBy: firstJoin.user.id,
    });

    const laptopJoin = await store.redeemInvite({
      code: linkInvite.code,
      deviceLabel: "Ramesh Laptop",
      platform: "Windows PC",
    });
    expect(laptopJoin.ok).toBe(true);
    if (!laptopJoin.ok) return;
    expect(laptopJoin.user.id).toBe(firstJoin.user.id);

    const rameshDevices = await store.listMyDevices(firstJoin.user.id);
    expect(rameshDevices.length).toBe(2);

    // Admin kicks just Ramesh's Android phone — Laptop stays active!
    await store.revokeDevice(firstJoin.device.id);
    const phoneCheck = await store.getSessionByTokenHash(sha256(firstJoin.rawToken));
    const laptopCheck = await store.getSessionByTokenHash(sha256(laptopJoin.rawToken));
    expect(phoneCheck).toEqual({ revoked: true });
    expect(laptopCheck && !("revoked" in laptopCheck)).toBe(true);

    // Admin removes Ramesh completely — Laptop is also immediately revoked!
    const kickedIds = await store.revokeUser(firstJoin.user.id);
    expect(kickedIds).toContain(laptopJoin.device.id);
    const laptopAfterUserRevoke = await store.getSessionByTokenHash(sha256(laptopJoin.rawToken));
    expect(laptopAfterUserRevoke).toEqual({ revoked: true });
  });

  it("supports storing, searching, filtering, and deleting text and files", async () => {
    const setup = await store.setupWorkspace({
      schoolName: "Ninety7 School",
      adminName: "Admin",
      adminTitle: "Admin",
      deviceLabel: "PC",
      platform: "Windows PC",
    });

    const target = await store.createUploadTarget({
      fileName: "fees-2026.pdf",
      mimeType: "application/pdf",
      scopeType: "personal",
      scopeId: setup.user.id,
    });
    await store.writeFileBytes(target.storageKey, Buffer.from("%PDF-1.4 test"));

    const pdfItem = await store.createItem({
      scopeType: "personal",
      scopeId: setup.user.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: classifyItemType("application/pdf", "fees-2026.pdf"),
      fileName: "fees-2026.pdf",
      fileSize: 13,
      mimeType: "application/pdf",
      storageKey: target.storageKey,
    });

    const textItem = await store.createItem({
      scopeType: "personal",
      scopeId: setup.user.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "text",
      textContent: "Check https://example.edu/portal for marks",
    });

    const pdfOnly = await store.listItems({
      scopeType: "personal",
      scopeId: setup.user.id,
      itemType: "pdf",
    });
    expect(pdfOnly.map((i) => i.id)).toEqual([pdfItem.id]);

    const searchRes = await store.listItems({
      scopeType: "personal",
      scopeId: setup.user.id,
      query: "marks",
    });
    expect(searchRes.map((i) => i.id)).toEqual([textItem.id]);

    const readTarget = await store.getFileReadTarget(target.storageKey);
    expect(fs.existsSync(readTarget.filePath)).toBe(true);

    await store.deleteItem(pdfItem.id);
    await store.deleteStoredFile(target.storageKey);
    expect(fs.existsSync(readTarget.filePath)).toBe(false);
    expect(canonicalDmScopeId("b", "a")).toBe("a__b");
  });
});

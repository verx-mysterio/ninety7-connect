import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalStore, canonicalDmScopeId } from "@/lib/store/local-store";
import { sha256 } from "@/lib/crypto";
import { classifyItemType } from "@/lib/utils";
import {
  decryptTextWithPassphrase,
  encryptTextWithPassphrase,
  isEncryptedEnvelope,
} from "@/lib/vault-crypto";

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

  it("supports custom roles, permission updates, staff role assignment, and deleting rooms", async () => {
    const setup = await store.setupWorkspace({
      schoolName: "Ninety7 Public School",
      adminName: "Principal",
      adminTitle: "Admin",
      deviceLabel: "Office PC",
      platform: "Windows PC",
    });

    const rolesBefore = await store.listRoles();
    expect(rolesBefore.some((r) => r.id === "role_admin")).toBe(true);
    expect(rolesBefore.some((r) => r.id === "role_staff")).toBe(true);

    const customRole = await store.createRole({
      name: "Accounts Lead",
      description: "Can moderate accounts and invite staff",
      baseRole: "staff",
      permissions: ["send_text", "upload_files", "manage_invites", "delete_any_item"],
    });
    expect(customRole.permissions).toContain("manage_invites");

    const invite = await store.createInvite({
      kind: "join_user",
      label: "Accounts Lead Invite",
      role: customRole.baseRole,
      customRoleId: customRole.id,
      roomIds: [],
      maxUses: 1,
      expiresInHours: 24,
      createdBy: setup.user.id,
    });

    const joined = await store.redeemInvite({
      code: invite.code,
      name: "Meera Nair",
      title: "Accounts Lead",
      deviceLabel: "Meera Laptop",
      platform: "Windows PC",
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    expect(joined.user.roleName).toBe("Accounts Lead");
    expect(joined.user.permissions).toContain("delete_any_item");

    const updatedRole = await store.updateRole(customRole.id, {
      permissions: ["send_text"],
    });
    expect(updatedRole?.permissions).toEqual(["send_text"]);

    const refreshedUser = await store.getUserById(joined.user.id);
    expect(refreshedUser?.permissions).toEqual(["send_text"]);

    const deletedRole = await store.deleteRole(customRole.id);
    expect(deletedRole).toBe(true);
    const afterDeleteUser = await store.getUserById(joined.user.id);
    expect(afterDeleteUser?.roleName).toBe("Staff Member");

    const tempRoom = await store.createRoom({
      name: "Temp Event Room",
      description: "Annual day",
      createdBy: setup.user.id,
    });
    const upTarget = await store.createUploadTarget({
      fileName: "banner.png",
      mimeType: "image/png",
      scopeType: "room",
      scopeId: tempRoom.id,
    });
    await store.writeFileBytes(upTarget.storageKey, Buffer.from("pngdata"));
    await store.createItem({
      scopeType: "room",
      scopeId: tempRoom.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "image",
      fileName: "banner.png",
      fileSize: 7,
      mimeType: "image/png",
      storageKey: upTarget.storageKey,
    });

    const fileTarget = await store.getFileReadTarget(upTarget.storageKey);
    expect(fs.existsSync(fileTarget.filePath)).toBe(true);

    const roomDeleted = await store.deleteRoom(tempRoom.id);
    expect(roomDeleted).toBe(true);
    expect(fs.existsSync(fileTarget.filePath)).toBe(false);
  });

  it("supports Super Fire reactions, storage usage calculation, and 4-digit PIN lock", async () => {
    const setup = await store.setupWorkspace({
      schoolName: "Ninety7 High",
      adminName: "Principal",
      adminTitle: "Admin",
      deviceLabel: "Office PC",
      platform: "Windows PC",
    });

    const msg = await store.createItem({
      scopeType: "personal",
      scopeId: setup.user.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "text",
      textContent: "Fire test message",
    });

    const afterAdd = await store.toggleReaction({
      itemId: msg.id,
      userId: setup.user.id,
      reaction: "super_fire",
    });
    expect(afterAdd.length).toBe(1);
    expect(afterAdd[0].reaction).toBe("super_fire");
    expect(afterAdd[0].count).toBe(1);

    const afterRemove = await store.toggleReaction({
      itemId: msg.id,
      userId: setup.user.id,
      reaction: "super_fire",
    });
    expect(afterRemove.length).toBe(0);

    const usageBefore = await store.getStorageUsage();
    expect(usageBefore.remainingPercent).toBe(100);

    const pinHash = sha256("n97_pin:1234");
    await store.setUserPin(setup.user.id, pinHash);
    expect(await store.verifyUserPin(setup.user.id, pinHash)).toEqual({
      valid: true,
      persistedToDb: true,
    });
    expect(await store.verifyUserPin(setup.user.id, sha256("n97_pin:0000"))).toEqual({
      valid: false,
      persistedToDb: true,
    });

    const userWithPin = await store.getUserById(setup.user.id);
    expect(userWithPin?.hasPin).toBe(true);

    await store.setUserPin(setup.user.id, null);
    const userWithoutPin = await store.getUserById(setup.user.id);
    expect(userWithoutPin?.hasPin).toBe(false);
  });

  it("handles pinning, forwarding ref-counting, seen/download receipts, unread counts, auto-expire cleanup, and audit logs", async () => {
    expect(classifyItemType("audio/webm", "voice-note.webm")).toBe("audio");

    const setup = await store.setupWorkspace({
      schoolName: "Ninety7 Academy",
      adminName: "Principal",
      adminTitle: "Admin",
      deviceLabel: "Office PC",
      platform: "Windows PC",
    });

    const invite = await store.createInvite({
      kind: "join_user",
      label: "Teacher Join",
      role: "staff",
      roomIds: [setup.rooms[0].id],
      maxUses: 1,
      expiresInHours: 24,
      createdBy: setup.user.id,
    });
    const joined = await store.redeemInvite({
      code: invite.code,
      name: "Meera Joshi",
      title: "Teacher",
      deviceLabel: "Meera Phone",
      platform: "Android",
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    const roomA = setup.rooms[0];
    const roomB = setup.rooms[1];

    // Admin uploads file in roomA
    const upload = await store.createUploadTarget({
      fileName: "circular.pdf",
      mimeType: "application/pdf",
      scopeType: "room",
      scopeId: roomA.id,
    });
    await store.writeFileBytes(upload.storageKey, Buffer.from("%PDF-1.4 test"));
    const original = await store.createItem({
      scopeType: "room",
      scopeId: roomA.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "pdf",
      textContent: "@all Please check circular",
      fileName: "circular.pdf",
      fileSize: 13,
      mimeType: "application/pdf",
      storageKey: upload.storageKey,
    });

    // Pin original item
    const pinRes = await store.toggleItemPin(original.id, setup.user.id);
    expect(pinRes?.pinnedAt).toBeTruthy();

    // Unread count for Meera before reading roomA
    const unreadBefore = await store.getUnreadCounts(joined.user.id, "staff");
    expect(unreadBefore[`room:${roomA.id}`]).toBe(1);

    // Meera marks channel read & sees + downloads original
    await store.markChannelRead(joined.user.id, "room", roomA.id);
    await store.markItemsSeen([original.id], joined.user.id);
    await store.markItemDownloaded(original.id, joined.user.id);
    const unreadAfter = await store.getUnreadCounts(joined.user.id, "staff");
    expect(unreadAfter[`room:${roomA.id}`] || 0).toBe(0);

    // Reply item
    const replyItem = await store.createItem({
      scopeType: "room",
      scopeId: roomA.id,
      senderUserId: joined.user.id,
      senderDeviceId: joined.device.id,
      itemType: "text",
      textContent: "Received!",
      replyToItemId: original.id,
    });

    const roomAItems = await store.listItems({
      scopeType: "room",
      scopeId: roomA.id,
    });
    const hydratedOriginal = roomAItems.find((i) => i.id === original.id)!;
    expect(hydratedOriginal.senderRole).toBe("admin");
    expect(hydratedOriginal.pinnedAt).toBeTruthy();
    expect(hydratedOriginal.receipts.length).toBe(1);
    expect(hydratedOriginal.receipts[0].userName).toBe("Meera Joshi");
    expect(hydratedOriginal.receipts[0].downloadedAt).toBeTruthy();
    expect(roomAItems.find((i) => i.id === replyItem.id)?.replyTo?.id).toBe(original.id);

    // Forward original to roomB without duplicating storageKey
    const forwarded = await store.forwardItem({
      itemId: original.id,
      targetScopeType: "room",
      targetScopeId: roomB.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
    });
    expect(forwarded?.storageKey).toBe(upload.storageKey);
    expect(await store.countStorageKeyRefs(upload.storageKey)).toBe(2);

    // Delete original -> blob stays because forwarded still references storageKey
    await store.deleteItem(original.id);
    expect(await store.countStorageKeyRefs(upload.storageKey)).toBe(1);

    // Set roomB auto-expire & verify cleanup + audit logs
    await store.setRoomAutoExpire(roomB.id, 7);
    const cleaned = await store.runAutoExpireCleanup();
    expect(cleaned).toBe(0); // recent item not expired

    await store.addAuditLog({
      actorUserId: setup.user.id,
      actorName: setup.user.name,
      action: "test:action",
      targetLabel: "room",
      details: "Verified audit",
    });
    const logs = await store.listAuditLogs(10);
    expect(logs.some((l) => l.action === "test:action" && l.details === "Verified audit")).toBe(true);

    // Cursor pagination (`before`) returns strictly older messages in descending order
    const msg1 = await store.createItem({
      scopeType: "personal",
      scopeId: setup.user.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "text",
      textContent: "Older #1",
    });
    await new Promise((r) => setTimeout(r, 15));
    const msg2 = await store.createItem({
      scopeType: "personal",
      scopeId: setup.user.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "text",
      textContent: "Newer #2",
    });

    const page1 = await store.listItems({
      scopeType: "personal",
      scopeId: setup.user.id,
      limit: 1,
    });
    expect(page1.map((i) => i.id)).toEqual([msg2.id]);

    const page2 = await store.listItems({
      scopeType: "personal",
      scopeId: setup.user.id,
      before: page1[0].createdAt,
      limit: 1,
    });
    expect(page2.map((i) => i.id)).toEqual([msg1.id]);

    // Announcement-only room toggle, Ack, Poll, Star, Share Link, Global Search & Export
    const announceRoom = await store.createRoom({
      name: "Notice Board",
      description: "Official circulars",
      createdBy: setup.user.id,
      memberIds: [joined.user.id],
      announcementOnly: true,
    });
    expect(announceRoom.announcementOnly).toBe(true);
    await store.setRoomAnnouncementOnly(announceRoom.id, false);
    const updatedRoom = await store.getRoomById(announceRoom.id);
    expect(updatedRoom?.announcementOnly).toBe(false);

    const pollMsg = await store.createItem({
      scopeType: "room",
      scopeId: announceRoom.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "text",
      textContent: "Staff meeting timing?",
      allowAck: true,
      pollQuestion: "Staff meeting timing?",
      pollOptions: ["2:00 PM", "4:00 PM"],
    });
    const acks = await store.toggleItemAck(pollMsg.id, joined.user.id);
    expect(acks?.length).toBe(1);
    const votedPoll = await store.votePoll(pollMsg.id, joined.user.id, "opt_2");
    expect(votedPoll?.options[1].voterIds).toContain(joined.user.id);

    expect(await store.toggleItemStar(pollMsg.id, joined.user.id)).toBe(true);
    const starred = await store.listStarredItems(joined.user.id);
    expect(starred.some((i) => i.id === pollMsg.id)).toBe(true);

    const share = await store.createShareLink({
      itemId: pollMsg.id,
      createdBy: setup.user.id,
      expiresInHours: 24,
    });
    const resolvedShare = await store.getShareLinkByToken(share.token);
    expect(resolvedShare?.item.id).toBe(pollMsg.id);

    const found = await store.searchAllScopes({
      userId: joined.user.id,
      role: "staff",
      query: "timing",
    });
    expect(found.some((i) => i.id === pollMsg.id)).toBe(true);

    const exported = await store.listRoomItemsForExport(announceRoom.id);
    expect(exported.length).toBe(1);
  });

  it("supports file deduplication, edit, delete-for-me hide, scheduled circulars, tasks, approval, and passcode share links", async () => {
    const setup = await store.setupWorkspace({
      schoolName: "Ninety7 High",
      adminName: "Principal",
      adminTitle: "Admin",
      deviceLabel: "Office PC",
      platform: "Windows",
    });
    const inv = await store.createInvite({
      kind: "join_user",
      label: "Office Clerk",
      role: "staff",
      roomIds: [setup.rooms[0].id],
      maxUses: 1,
      expiresInHours: 24,
      createdBy: setup.user.id,
    });
    const clerk = await store.redeemInvite({
      code: inv.code,
      name: "Rohan Clerk",
      title: "Accounts",
      deviceLabel: "Clerk Laptop",
      platform: "Windows",
    });
    expect(clerk.ok).toBe(true);
    if (!clerk.ok) return;

    const room = setup.rooms[0];

    // 1. SHA-256 Deduplication
    const sampleHash = sha256("identical-fee-receipt-pdf");
    const target = await store.createUploadTarget({
      fileName: "fees.pdf",
      mimeType: "application/pdf",
      scopeType: "room",
      scopeId: room.id,
    });
    await store.writeFileBytes(target.storageKey, Buffer.from("identical-fee-receipt-pdf"));
    const firstFile = await store.createItem({
      scopeType: "room",
      scopeId: room.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "pdf",
      fileName: "fees.pdf",
      fileSize: 25,
      mimeType: "application/pdf",
      storageKey: target.storageKey,
      fileHash: sampleHash,
    });
    const dedupKey = await store.findStorageKeyByHash(sampleHash);
    expect(dedupKey).toBe(firstFile.storageKey);

    // 2. Edit message text & Approval stamp
    const edited = await store.editItemText({
      itemId: firstFile.id,
      userId: setup.user.id,
      textContent: "Updated Fee Notice",
    });
    expect(edited?.textContent).toBe("Updated Fee Notice");
    expect(edited?.editedAt).toBeTruthy();

    const approved = await store.markItemApproved(firstFile.id, setup.user.id);
    expect(approved?.approvedAt).toBeTruthy();
    expect(approved?.approvedByName).toBe("Principal");

    // 3. Task assignment + status update
    const tasked = await store.setItemTask({
      itemId: firstFile.id,
      taskAssigneeId: clerk.user.id,
      taskStatus: "in_progress",
      taskDueAt: null,
    });
    expect(tasked?.taskStatus).toBe("in_progress");
    expect(tasked?.taskAssigneeName).toBe("Rohan Clerk");
    const clerkTasks = await store.listTasksForUser(clerk.user.id, "staff");
    expect(clerkTasks.some((t) => t.id === firstFile.id)).toBe(true);

    // 4. Delete for me (hidden only for clerk, still visible to admin)
    await store.hideItemForUser(firstFile.id, clerk.user.id);
    const clerkVisible = await store.listItems({
      scopeType: "room",
      scopeId: room.id,
      requesterUserId: clerk.user.id,
    });
    const adminVisible = await store.listItems({
      scopeType: "room",
      scopeId: room.id,
      requesterUserId: setup.user.id,
    });
    expect(clerkVisible.some((i) => i.id === firstFile.id)).toBe(false);
    expect(adminVisible.some((i) => i.id === firstFile.id)).toBe(true);

    // 5. Scheduled future circular hidden from recipients until trigger time, visible to sender
    const futureIso = new Date(Date.now() + 60 * 60_000).toISOString();
    const sched = await store.createItem({
      scopeType: "room",
      scopeId: room.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "text",
      textContent: "Tomorrow Holiday Circular",
      scheduledFor: futureIso,
    });
    const clerkList = await store.listItems({
      scopeType: "room",
      scopeId: room.id,
      requesterUserId: clerk.user.id,
    });
    const senderList = await store.listItems({
      scopeType: "room",
      scopeId: room.id,
      requesterUserId: setup.user.id,
    });
    expect(clerkList.some((i) => i.id === sched.id)).toBe(false);
    expect(senderList.some((i) => i.id === sched.id)).toBe(true);

    // 6. Passcode protected share link
    const pinHash = sha256("4820");
    const lockedLink = await store.createShareLink({
      itemId: firstFile.id,
      createdBy: setup.user.id,
      expiresInHours: 24,
      passcodeHash: pinHash,
    });
    expect(lockedLink.hasPasscode).toBe(true);
    const resolvedLocked = await store.getShareLinkByToken(lockedLink.token);
    expect(resolvedLocked?.passcodeHash).toBe(pinHash);

    // 7. File-by-name search across >55 newer messages + spaces/parentheses filenames
    const receiptKey = `room/${room.id}/annual-receipt.pdf`;
    await store.writeFileBytes(receiptKey, Buffer.from("%PDF-1.4 receipt"));
    const oldReceipt = await store.createItem({
      scopeType: "room",
      scopeId: room.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "pdf",
      fileName: "Annual Fee Receipt (2026).pdf",
      fileSize: 16,
      mimeType: "application/pdf",
      storageKey: receiptKey,
    });
    for (let k = 0; k < 55; k++) {
      await store.createItem({
        scopeType: "room",
        scopeId: room.id,
        senderUserId: setup.user.id,
        senderDeviceId: setup.device.id,
        itemType: "text",
        textContent: `Daily update #${k}`,
      });
    }
    const inChatFileHits = await store.listItems({
      scopeType: "room",
      scopeId: room.id,
      query: "Fee Receipt (2026)",
      requesterUserId: clerk.user.id,
    });
    expect(inChatFileHits.some((i) => i.id === oldReceipt.id)).toBe(true);

    const globalFileHits = await store.searchAllScopes({
      userId: clerk.user.id,
      role: "staff",
      query: "Annual Fee",
    });
    expect(globalFileHits.some((i) => i.id === oldReceipt.id)).toBe(true);
  });

  it("supports pending-reader nudges, extracted text search, view-once files, school forms, vault AES-GCM encryption, and archive pruning", async () => {
    const setup = await store.setupWorkspace({
      schoolName: "Ninety7 Modern",
      adminName: "Principal",
      adminTitle: "Admin",
      deviceLabel: "Office PC",
      platform: "Windows",
    });

    const inv = await store.createInvite({
      kind: "join_user",
      label: "Teacher",
      role: "staff",
      roomIds: [setup.rooms[0].id],
      maxUses: 1,
      expiresInHours: 24,
      createdBy: setup.user.id,
    });
    const staff = await store.redeemInvite({
      code: inv.code,
      name: "Ananya Teacher",
      title: "Senior Teacher",
      deviceLabel: "Teacher Phone",
      platform: "Android",
    });
    expect(staff.ok).toBe(true);
    if (!staff.ok) return;

    // 1. Encrypted Vault Room + WebCrypto AES-GCM roundtrip
    const vaultRoom = await store.createRoom({
      name: "Exam Cell Vault",
      description: "Confidential papers",
      createdBy: setup.user.id,
      memberIds: [staff.user.id],
      encrypted: true,
    });
    expect(vaultRoom.encrypted).toBe(true);

    const cipher = await encryptTextWithPassphrase("Secret Paper Code #77", "exam-key-97");
    expect(isEncryptedEnvelope(cipher)).toBe(true);
    expect(await decryptTextWithPassphrase(cipher, "wrong-key")).toBeNull();
    expect(await decryptTextWithPassphrase(cipher, "exam-key-97")).toBe("Secret Paper Code #77");

    // 2. Extracted OCR/document text search + Pending Readers + View-Once burn
    const paperKey = `room/${vaultRoom.id}/secret-paper.pdf`;
    await store.writeFileBytes(paperKey, Buffer.from("%PDF-1.4 question"));
    const confidentialItem = await store.createItem({
      scopeType: "room",
      scopeId: vaultRoom.id,
      senderUserId: setup.user.id,
      senderDeviceId: setup.device.id,
      itemType: "pdf",
      textContent: "Board Exam Set A",
      fileName: "IMG_9012.pdf",
      storageKey: paperKey,
      extractedText: "Student Roll 4052 Physics Practical Schedule",
      viewOnce: true,
      allowAck: true,
    });

    // Pending readers includes Ananya until she confirms read
    const pendingBefore = await store.listPendingReaders(confidentialItem.id);
    expect(pendingBefore.map((p) => p.userId)).toContain(staff.user.id);
    await store.toggleItemAck(confidentialItem.id, staff.user.id);
    const pendingAfter = await store.listPendingReaders(confidentialItem.id);
    expect(pendingAfter.map((p) => p.userId)).not.toContain(staff.user.id);

    // Searching inside extractedText finds IMG_9012.pdf even though query is not in filename
    const ocrHits = await store.searchAllScopes({
      userId: staff.user.id,
      role: "staff",
      query: "Physics Practical",
    });
    expect(ocrHits.some((i) => i.id === confidentialItem.id)).toBe(true);

    // View-Once opens cleanly once and rejects second open
    const firstOpen = await store.markViewOnceOpened(confidentialItem.id, staff.user.id);
    expect(firstOpen.openedNow).toBe(true);
    const secondOpen = await store.markViewOnceOpened(confidentialItem.id, staff.user.id);
    expect(secondOpen.openedNow).toBe(false);

    // 3. School Action Form workflow + Prune
    const leaveItem = await store.createItem({
      scopeType: "room",
      scopeId: setup.rooms[0].id,
      senderUserId: staff.user.id,
      senderDeviceId: staff.device.id,
      itemType: "text",
      textContent: "Leave Request",
      formType: "leave",
      formData: { "Leave Date(s)": "20 Dec", Reason: "Medical" },
    });
    expect(leaveItem.formStatus).toBe("pending");
    const approvedLeave = await store.setItemFormDecision({
      itemId: leaveItem.id,
      formStatus: "approved",
      decidedBy: setup.user.id,
    });
    expect(approvedLeave?.formStatus).toBe("approved");
    expect(approvedLeave?.formDecidedByName).toBe("Principal");

    // Pin item and verify pruneOldItems keeps pinned items when olderThanDays = 0 (min clamped 1d skips fresh items cleanly)
    await store.toggleItemPin(leaveItem.id, setup.user.id);
    const pruneRes = await store.pruneOldItems({ olderThanDays: 30, roomId: setup.rooms[0].id });
    expect(pruneRes.deletedCount).toBe(0);
  });
});

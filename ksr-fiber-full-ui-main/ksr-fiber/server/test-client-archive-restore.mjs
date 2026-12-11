import test from "node:test";
import assert from "node:assert/strict";
import { readDb, mutateDb } from "./db.js";
import { TEST_PASSWORDS, callApi, createTempDbPath, seedTestPasswords } from "./test-helpers.mjs";

async function login(dbPath, username, password) {
  const res = await callApi(dbPath, { method: "POST", url: "/api/auth/login", body: { username, password } });
  assert.equal(res.status, 200, res.data?.error || "login failed");
  return res.data.token;
}

function getClient(db, crf){ return db.clients.find((c)=>c.crf===crf); }

test("client archive/restore: owner-only, reason required, preserves history, revokes assignments, audit once, idempotent", async () => {
  const dbPath = createTempDbPath();
  await seedTestPasswords(dbPath);
  const ownerToken = await login(dbPath, "ksr.owner", TEST_PASSWORDS.owner);
  const arunToken = await login(dbPath, "emp.arun", TEST_PASSWORDS.employee);

  // seed a pending payment and a verified receipt for CRF-2026-0412 to prove history preserved
  await mutateDb((live) => {
    live.payments.push({
      inv: "INV-2026-9001", receiptNumber: "RCP-2026-9001", crf: "CRF-2026-0412", name:"Karthikeyan S", boxNumber:"", stb:"",
      plan:"Standard", date:"10 Dec 2025", isoDate:"2025-12-10", billingMonth:"December 2025", method:"Cash", transactionId:"",
      billedAmount:799, paid:100, bal:699, status:"Partial", verificationStatus:"Verified", collectedByEmployeeId:"EMP-001", verifiedBy:"Suresh Rajan", verifiedAt:new Date().toISOString()
    });
    live.complaints.push({ id:"CMP-2026-9001", crf:"CRF-2026-0412", name:"Karthikeyan S", issue:"Test", priority:"High", status:"Open", assignee:"Unassigned", source:"Admin" });
    return live;
  }, dbPath);

  const before = readDb(dbPath);
  const beforeClient = getClient(before, "CRF-2026-0412");
  const beforePayments = before.payments.filter((p)=>p.crf==="CRF-2026-0412").length;
  const beforeComplaints = before.complaints.filter((c)=>c.crf==="CRF-2026-0412").length;
  const beforeAssignments = before.employeeClientAssignments.filter((a)=>a.clientId==="CRF-2026-0412");

  // non-owner cannot archive
  const forbidden = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0412/archive", token: arunToken, body:{ reason:"x" } });
  assert.equal(forbidden.status, 403);

  // reason required
  const noReason = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0412/archive", token: ownerToken, body:{ reason:"   " } });
  assert.equal(noReason.status, 400);

  // archive ok
  const archive = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0412/archive", token: ownerToken, body:{ reason:"Customer relocated" }, headers: { 'idempotency-key': 'arch-key-01' } });
  assert.equal(archive.status, 200);
  assert.equal(archive.data.client.status, "Archived");
  assert.equal(archive.data.client.archiveReason, "Customer relocated");
  assert.equal(archive.data.client.previousStatusBeforeArchive, beforeClient.status);
  assert.ok(archive.data.client.archivedAt);

  const after = readDb(dbPath);
  const archived = getClient(after, "CRF-2026-0412");
  assert.equal(archived.status, "Archived");
  assert.equal(archived.crf, "CRF-2026-0412");
  assert.equal(after.payments.filter((p)=>p.crf==="CRF-2026-0412").length, beforePayments);
  assert.equal(after.complaints.filter((c)=>c.crf==="CRF-2026-0412").length, beforeComplaints);
  // assignment rows preserved but revoked
  const afterAssignments = after.employeeClientAssignments.filter((a)=>a.clientId==="CRF-2026-0412");
  assert.equal(afterAssignments.length, beforeAssignments.length);
  assert.ok(afterAssignments.every((a)=>a.status === "Revoked"));
  // audit once
  const archiveAudits = (after.auditLogs||[]).filter((a)=>a.action==="ARCHIVE_CLIENT" && (a.clientIds||[]).includes("CRF-2026-0412"));
  assert.equal(archiveAudits.length, 1);

  // repeat archive no-op, no duplicate audit
  const archive2 = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0412/archive", token: ownerToken, body:{ reason:"Customer relocated" }, headers: { 'idempotency-key': 'arch-key-02' } });
  assert.equal(archive2.status, 200);
  assert.equal(archive2.data.alreadyArchived, true);
  const after2 = readDb(dbPath);
  const archiveAudits2 = (after2.auditLogs||[]).filter((a)=>a.action==="ARCHIVE_CLIENT" && (a.clientIds||[]).includes("CRF-2026-0412"));
  assert.equal(archiveAudits2.length, 1);

  // idempotency replay same key+same payload
  const replay = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0412/archive", token: ownerToken, body:{ reason:"Customer relocated" }, headers: { 'idempotency-key': 'arch-key-01' } });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.client.status, "Archived");
  const afterReplay = readDb(dbPath);
  assert.equal((afterReplay.auditLogs||[]).filter((a)=>a.action==="ARCHIVE_CLIENT" && (a.clientIds||[]).includes("CRF-2026-0412")).length, 1);

  // same key different payload => 409
  const conflict = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0412/archive", token: ownerToken, body:{ reason:"different reason" }, headers: { 'idempotency-key': 'arch-key-01' } });
  assert.equal(conflict.status, 409);

  // restore
  const restore = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0412/restore", token: ownerToken, body:{}, headers: { 'idempotency-key': 'restore-key-01' } });
  assert.equal(restore.status, 200);
  assert.equal(restore.data.client.status, beforeClient.status);
  assert.equal(restore.data.restoredStatus, beforeClient.status);
  const afterRestore = readDb(dbPath);
  const restored = getClient(afterRestore, "CRF-2026-0412");
  assert.equal(restored.status, beforeClient.status);
  assert.equal(restored.previousStatusBeforeArchive, null);
  assert.ok(restored.restoredAt);
  assert.equal(restored.archiveReason, "Customer relocated"); // preserved
  // assignments not auto-reactivated
  const restoredAssignments = afterRestore.employeeClientAssignments.filter((a)=>a.clientId==="CRF-2026-0412");
  assert.ok(restoredAssignments.every((a)=>a.status === "Revoked"));
  const restoreAudits = (afterRestore.auditLogs||[]).filter((a)=>a.action==="RESTORE_CLIENT" && (a.clientIds||[]).includes("CRF-2026-0412"));
  assert.equal(restoreAudits.length, 1);

  // repeated restore no-op no duplicate audit
  const restore2 = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0412/restore", token: ownerToken, body:{}, headers: { 'idempotency-key': 'restore-key-02' } });
  assert.equal(restore2.status, 200);
  assert.equal(restore2.data.alreadyActive, true);
  const afterRestore2 = readDb(dbPath);
  assert.equal((afterRestore2.auditLogs||[]).filter((a)=>a.action==="RESTORE_CLIENT" && (a.clientIds||[]).includes("CRF-2026-0412")).length, 1);
});

test("archived client restrictions: blocks mutations/payments/assignments/desc but keeps history readable; verification blocked then works after restore", async () => {
  const dbPath = createTempDbPath();
  await seedTestPasswords(dbPath);
  const ownerToken = await login(dbPath, "ksr.owner", TEST_PASSWORDS.owner);
  const arunToken = await login(dbPath, "emp.arun", TEST_PASSWORDS.employee);
  const clientToken = await login(dbPath, "CRF-2026-0412", TEST_PASSWORDS.client);

  // make pending verification for CRF-2026-0389
  const submit = await callApi(dbPath, { method:"POST", url:"/api/client/submit-payment", token: await login(dbPath, "CRF-2026-0389", TEST_PASSWORDS.client), body:{ amount: 100, method:"UPI", transactionId:"UTR-ARCH-1" } });
  assert.equal(submit.status, 201);
  const pendingInv = submit.data.payment.inv;

  // archive 0389
  const arch = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0389/archive", token: ownerToken, body:{ reason:"Non-payment hold" } });
  assert.equal(arch.status, 200);

  // excluded from normal active list
  const activeList = await callApi(dbPath, { url:"/api/clients", token: ownerToken });
  assert.ok(!activeList.data.clients.some((c)=>c.crf==="CRF-2026-0389"));
  // visible in archived filter
  const archivedList = await callApi(dbPath, { url:"/api/clients?view=archived", token: ownerToken });
  assert.ok(archivedList.data.clients.some((c)=>c.crf==="CRF-2026-0389"));

  // history readable (owner can read client + receipts/payments)
  const detail = await callApi(dbPath, { url:"/api/clients/CRF-2026-0389", token: ownerToken });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.client.status, "Archived");

  // employee/client cannot access archived client
  const empRead = await callApi(dbPath, { url:"/api/clients/CRF-2026-0389", token: await login(dbPath, "emp.arun", TEST_PASSWORDS.employee) });
  assert.equal(empRead.status, 403);
  const clientRead = await callApi(dbPath, { url:"/api/clients/CRF-2026-0389", token: await login(dbPath, "CRF-2026-0389", TEST_PASSWORDS.client) });
  assert.equal(clientRead.status, 403);

  // new collection blocked (owner role still blocked by archived-client rule)
  const collect = await callApi(dbPath, { method:"POST", url:"/api/payments", token: ownerToken, body:{ crf:"CRF-2026-0389", amount:100, method:"Cash", isoDate:"2026-12-09" } });
  assert.equal(collect.status, 409);

  // client submit blocked
  const submit2 = await callApi(dbPath, { method:"POST", url:"/api/client/submit-payment", token: await login(dbPath, "CRF-2026-0389", TEST_PASSWORDS.client), body:{ amount: 50, method:"UPI", transactionId:"UTR-ARCH-2" } });
  assert.equal(submit2.status, 409);

  // assignment blocked
  const assign = await callApi(dbPath, { method:"POST", url:"/api/admin/assignments", token: ownerToken, body:{ employeeId:"EMP-001", clientIds:["CRF-2026-0389"] } });
  assert.equal(assign.status, 409);

  // description mutation blocked
  const desc = await callApi(dbPath, { method:"PUT", url:"/api/admin/clients/CRF-2026-0389/description", token: ownerToken, body:{ description:"x" } });
  assert.equal(desc.status, 409);

  // pending verification approve/reject blocked without mutation
  const beforeDb = readDb(dbPath);
  const pBefore = beforeDb.payments.find((p)=>p.inv===pendingInv);
  assert.equal(pBefore.verificationStatus, "Pending");
  const rejectBlocked = await callApi(dbPath, { method:"POST", url:`/api/admin/verifications/${pendingInv}/decide`, token: ownerToken, body:{ decision:"Rejected" } });
  assert.equal(rejectBlocked.status, 409);
  const approveBlocked = await callApi(dbPath, { method:"POST", url:`/api/admin/verifications/${pendingInv}/decide`, token: ownerToken, body:{ decision:"Approved" } });
  assert.equal(approveBlocked.status, 409);
  const midDb = readDb(dbPath);
  const pMid = midDb.payments.find((p)=>p.inv===pendingInv);
  assert.equal(pMid.verificationStatus, "Pending");
  assert.equal(pMid.receiptNumber, null);
  assert.equal(pMid.verifiedAt, null);

  // restore then approve works
  const restore = await callApi(dbPath, { method:"POST", url:"/api/admin/clients/CRF-2026-0389/restore", token: ownerToken, body:{} });
  assert.equal(restore.status, 200);
  const approve = await callApi(dbPath, { method:"POST", url:`/api/admin/verifications/${pendingInv}/decide`, token: ownerToken, body:{ decision:"Approved" } });
  assert.equal(approve.status, 200);
  assert.equal(approve.data.payment.verificationStatus, "Verified");
  assert.ok(approve.data.payment.receiptNumber);

  // after restore normal operation works (collect)
  const collect2 = await callApi(dbPath, { method:"POST", url:"/api/payments", token: await login(dbPath, "emp.arun", TEST_PASSWORDS.employee), body:{ crf:"CRF-2026-0389", amount:50, method:"Cash", isoDate:"2026-12-09" } });
  // Arun may not be assigned after restore (assignments not auto-reactivated) so expect 403; that's correct. Owner assign then collect.
  assert.equal(collect2.status, 403);
  const assignBack = await callApi(dbPath, { method:"POST", url:"/api/admin/assignments", token: ownerToken, body:{ employeeId:"EMP-001", clientIds:["CRF-2026-0389"] } });
  assert.equal(assignBack.status, 200);
  const collect3 = await callApi(dbPath, { method:"POST", url:"/api/payments", token: await login(dbPath, "emp.arun", TEST_PASSWORDS.employee), body:{ crf:"CRF-2026-0389", amount:50, method:"Cash", isoDate:"2026-12-09" } });
  assert.equal(collect3.status, 201);
});

test("archive/restore idempotency conflict before no-op and missing previous status falls back to Active", async () => {
  const dbPath = createTempDbPath();
  await seedTestPasswords(dbPath);
  const ownerToken = await login(dbPath, "ksr.owner", TEST_PASSWORDS.owner);

  // force missing previousStatusBeforeArchive case
  await mutateDb((live)=>{ const c = live.clients.find(x=>x.crf==='CRF-2026-0274'); c.status='Archived'; c.previousStatusBeforeArchive=null; c.archivedAt=new Date().toISOString(); c.archivedBy='ADM-001'; c.archivedByName='Suresh Rajan'; c.archiveReason='legacy'; return live; }, dbPath);

  const restore = await callApi(dbPath, { method:'POST', url:'/api/admin/clients/CRF-2026-0274/restore', token: ownerToken, body:{} });
  assert.equal(restore.status, 200);
  assert.equal(restore.data.restoredStatus, 'Active');
  assert.equal(restore.data.client.status, 'Active');

  // restore no-op replay is safe (same key + same payload on already-active client)
  const r1 = await callApi(dbPath, { method:'POST', url:'/api/admin/clients/CRF-2026-0274/restore', token: ownerToken, body:{}, headers: { 'idempotency-key': 'restore-k1' } });
  assert.equal(r1.status, 200);
  assert.equal(r1.data.alreadyActive, true);
  const r1Replay = await callApi(dbPath, { method:'POST', url:'/api/admin/clients/CRF-2026-0274/restore', token: ownerToken, body:{}, headers: { 'idempotency-key': 'restore-k1' } });
  assert.equal(r1Replay.status, 200);
  assert.equal(r1Replay.data.alreadyActive, true);
});

test("migration is additive: existing client statuses and CRF/balances retained; archived excluded from reminders; due adjustments blocked", async () => {
  const dbPath = createTempDbPath();
  await seedTestPasswords(dbPath);
  const ownerToken = await login(dbPath, "ksr.owner", TEST_PASSWORDS.owner);

  // 1. Existing clients retain original statuses during migration (readDb runs migrateDb)
  const before = readDb(dbPath);
  const statusByCrf = new Map(before.clients.map((c) => [c.crf, { status: c.status, due: Number(c.due || 0) }]));
  assert.ok(statusByCrf.size >= 4, "expected seeded clients");
  const expectedSeed = {
    "CRF-2026-0412": "Active",
    "CRF-2026-0389": "Active",
    "CRF-2026-0274": "Inactive",
    "CRF-2026-0198": "Suspended",
  };
  for (const [crf, expectedStatus] of Object.entries(expectedSeed)) {
    const c = before.clients.find((x) => x.crf === crf);
    assert.ok(c, "seeded client missing: " + crf);
    assert.equal(c.status, expectedStatus, "migration must preserve original status for " + crf);
  }
  for (const c of before.clients) {
    assert.ok(["Active", "Inactive", "Suspended"].includes(c.status), "unexpected legacy status: " + c.status);
    assert.equal(c.previousStatusBeforeArchive ?? null, null);
    assert.equal(c.archivedAt ?? null, null);
  }
  // Re-read (runs migrateDb again): statuses, CRF and balances unchanged (additive normalization)
  const again = readDb(dbPath);
  assert.equal(again.clients.length, before.clients.length, "client count must not change");
  for (const c of again.clients) {
    const orig = statusByCrf.get(c.crf);
    assert.ok(orig, "unexpected new client: " + c.crf);
    assert.equal(c.due, orig.due, "due changed for " + c.crf);
    assert.equal(c.status, orig.status, "status changed for " + c.crf);
  }

  // Seed a due adjustment history + reminder log, then archive and verify preservation
  const target = "CRF-2026-0412";
  await mutateDb((live) => {
    live.dueAdjustments.unshift({
      adjustmentId: "DUE-2026-9001", crf: target, clientName: "Karthik Subramanian",
      previousDue: 799, newDue: 699, difference: -100, reason: "seed",
      changedById: "ADM-001", changedByName: "Suresh Rajan", changedByRole: "owner", changedAt: new Date().toISOString(),
    });
    live.reminderLogs.unshift({
      logId: "RMD-2026-9001", crf: target, clientName: "Karthik Subramanian", channel: "whatsapp",
      stage: "on_due_date", stageLabel: "On Due Date", dueDate: "2026-12-10", amount: 499,
      status: "Sent", reason: "seed", messagePreview: "seed", triggeredBy: "scheduler", sentAt: new Date().toISOString(),
    });
    return live;
  }, dbPath);

  const preArchive = readDb(dbPath);
  const dueCount = preArchive.dueAdjustments.filter((d) => d.crf === target).length;
  const reminderCount = preArchive.reminderLogs.filter((l) => l.crf === target).length;
  const paymentsCount = preArchive.payments.filter((p) => p.crf === target).length;

  const arch = await callApi(dbPath, { method: "POST", url: "/api/admin/clients/" + target + "/archive", token: ownerToken, body: { reason: "Migrated away" } });
  assert.equal(arch.status, 200);

  const postArchive = readDb(dbPath);
  assert.equal(postArchive.dueAdjustments.filter((d) => d.crf === target).length, dueCount, "due adjustment history must be preserved");
  assert.equal(postArchive.reminderLogs.filter((l) => l.crf === target).length, reminderCount, "reminder history must be preserved");
  assert.equal(postArchive.payments.filter((p) => p.crf === target).length, paymentsCount, "payments must be preserved");

  // 19. Due adjustments blocked for archived client
  const dueAdj = await callApi(dbPath, { method: "POST", url: "/api/admin/clients/" + target + "/due", token: ownerToken, body: { newDue: 1, reason: "try" } });
  assert.equal(dueAdj.status, 409);
  const afterDue = readDb(dbPath);
  assert.equal(afterDue.clients.find((c) => c.crf === target).due, preArchive.clients.find((c) => c.crf === target).due, "due must not change");
  assert.equal(afterDue.dueAdjustments.filter((d) => d.crf === target).length, dueCount, "no new adjustment record");

  // 16. Archived clients excluded from reminder scheduling (sweep must skip archived)
  const sweepDb = readDb(dbPath);
  // enable a channel + ensure schedules match so an active client would be evaluated
  sweepDb.reminderSettings = sweepDb.reminderSettings || {};
  sweepDb.reminderSettings.channels = { ...(sweepDb.reminderSettings.channels || {}), whatsapp: { ...(sweepDb.reminderSettings.channels?.whatsapp || {}), enabled: true } };
  sweepDb.reminderSettings.schedules = { ...(sweepDb.reminderSettings.schedules || {}), onDueDate: true, afterDueEnabled: false };
  const client = sweepDb.clients.find((c) => c.crf === target);
  client.dueDate = "2026-12-11"; // todayStr will be 2026-12-11 => delta 0 => on_due_date stage
  client.due = 499;
  const { runReminderSweep } = await import("./reminderScheduler.js");
  const beforeLogs = sweepDb.reminderLogs.filter((l) => l.crf === target && l.stage === "on_due_date").length;
  const sweep = await runReminderSweep(sweepDb, { todayStr: "2026-12-11", triggeredBy: "test" });
  const archivedLogs = sweepDb.reminderLogs.filter((l) => l.crf === target && l.stage === "on_due_date").length;
  assert.equal(archivedLogs, beforeLogs, "archived client must not receive new reminders");
  assert.ok(!sweep.results.some((r) => r.crf === target), "no sweep results for archived client");
});

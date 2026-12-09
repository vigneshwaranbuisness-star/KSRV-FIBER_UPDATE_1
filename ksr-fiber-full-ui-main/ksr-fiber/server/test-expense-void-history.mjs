import test from "node:test";
import assert from "node:assert/strict";
import { readDb, mutateDb } from "./db.js";
import { TEST_PASSWORDS, callApi, createTempDbPath, seedTestPasswords } from "./test-helpers.mjs";

async function login(dbPath, username, password) {
  const res = await callApi(dbPath, { method: "POST", url: "/api/auth/login", body: { username, password } });
  assert.equal(res.status, 200, res.data?.error || "login failed");
  return res.data.token;
}

test("expense void/history: create+edit history, void preserves row, active totals exclude voided", async () => {
  const dbPath = createTempDbPath();
  await seedTestPasswords(dbPath);
  const ownerToken = await login(dbPath, "ksr.owner", TEST_PASSWORDS.owner);

  const create = await callApi(dbPath, { method:"POST", url:"/api/admin/expenses", token: ownerToken, body:{ title:"Cable Repair", category:"Cable Maintenance", amount:500, date:"2026-12-05", paymentMethod:"Cash", description:"splice", history:[{fake:true}], actorName:"HACK" } });
  assert.equal(create.status, 201);
  const expense = create.data.expense;
  assert.equal(expense.status, "Active");
  assert.ok(Array.isArray(expense.history));
  assert.equal(expense.history.length, 1);
  assert.equal(expense.history[0].action, "CREATED");
  assert.equal(expense.history[0].actorName, "Suresh Rajan");
  assert.equal(expense.history[0].actorId, "ADM-001");

  const edit = await callApi(dbPath, { method:"PUT", url:`/api/admin/expenses/${expense.expenseId}`, token: ownerToken, body:{ title:"Cable Repair Updated", category:"Cable Maintenance", amount:700, date:"2026-12-05", paymentMethod:"UPI", description:"updated", history:[], actorName:"BAD" } });
  assert.equal(edit.status, 200);
  assert.equal(edit.data.expense.amount, 700);
  assert.equal(edit.data.expense.history.length, 2);
  const editEntry = edit.data.expense.history[1];
  assert.equal(editEntry.action, "EDITED");
  assert.equal(editEntry.before.amount, 500);
  assert.equal(editEntry.after.amount, 700);
  assert.deepEqual(editEntry.changedFields.includes("amount"), true);
  assert.equal(editEntry.actorName, "Suresh Rajan");

  const voidRes = await callApi(dbPath, { method:"POST", url:`/api/admin/expenses/${expense.expenseId}/void`, token: ownerToken, body:{ reason:"Wrong entry" } });
  assert.equal(voidRes.status, 200);
  assert.equal(voidRes.data.expense.status, "Voided");
  assert.equal(voidRes.data.expense.voidReason, "Wrong entry");
  assert.equal(voidRes.data.expense.history.length, 3);

  const db = readDb(dbPath);
  const row = db.expenses.find((e)=>e.expenseId===expense.expenseId);
  assert.ok(row);
  assert.equal(row.status, "Voided");
  assert.equal(row.history.length, 3);

  const listActive = await callApi(dbPath, { url:"/api/admin/expenses?status=active", token: ownerToken });
  assert.equal(listActive.status, 200);
  assert.equal(listActive.data.expenses.find((e)=>e.expenseId===expense.expenseId), undefined);
  const listAll = await callApi(dbPath, { url:"/api/admin/expenses?status=all", token: ownerToken });
  assert.ok(listAll.data.expenses.find((e)=>e.expenseId===expense.expenseId));

  const pnl = await callApi(dbPath, { url:"/api/admin/profit-loss?month=2026-12", token: ownerToken });
  assert.equal(pnl.status, 200);
  assert.equal(pnl.data.summary.monthlyExpenses, 0);
});

test("expense void: reason required, voided cannot be edited, duplicate ignores voided, delete blocked", async () => {
  const dbPath = createTempDbPath();
  await seedTestPasswords(dbPath);
  const ownerToken = await login(dbPath, "ksr.owner", TEST_PASSWORDS.owner);

  const create = await callApi(dbPath, { method:"POST", url:"/api/admin/expenses", token: ownerToken, body:{ title:"Router", category:"Equipment", amount:1200, date:"2026-12-06", paymentMethod:"UPI", description:"" } });
  const id = create.data.expense.expenseId;

  const noReason = await callApi(dbPath, { method:"POST", url:`/api/admin/expenses/${id}/void`, token: ownerToken, body:{ reason:"" } });
  assert.equal(noReason.status, 400);

  const del = await callApi(dbPath, { method:"DELETE", url:`/api/admin/expenses/${id}`, token: ownerToken });
  assert.equal(del.status, 405);

  const voidRes = await callApi(dbPath, { method:"POST", url:`/api/admin/expenses/${id}/void`, token: ownerToken, body:{ reason:"Duplicate" } });
  assert.equal(voidRes.status, 200);

  const edit = await callApi(dbPath, { method:"PUT", url:`/api/admin/expenses/${id}`, token: ownerToken, body:{ title:"Router2", category:"Equipment", amount:1200, date:"2026-12-06", paymentMethod:"UPI", description:"" } });
  assert.equal(edit.status, 409);

  // duplicate allowed after void because active duplicate ignored
  const create2 = await callApi(dbPath, { method:"POST", url:"/api/admin/expenses", token: ownerToken, body:{ title:"Router", category:"Equipment", amount:1200, date:"2026-12-06", paymentMethod:"UPI", description:"new" } });
  assert.equal(create2.status, 201);
});

test("expense void idempotency: same key replays, different payload conflicts, no-key repeat does not duplicate history", async () => {
  const dbPath = createTempDbPath();
  await seedTestPasswords(dbPath);
  const ownerToken = await login(dbPath, "ksr.owner", TEST_PASSWORDS.owner);

  const create = await callApi(dbPath, { method:"POST", url:"/api/admin/expenses", token: ownerToken, body:{ title:"Fuel", category:"Transportation", amount:300, date:"2026-12-06", paymentMethod:"Cash", description:"" } });
  const id = create.data.expense.expenseId;
  const key = "idem-expense-void-1";

  const first = await callApi(dbPath, { method:"POST", url:`/api/admin/expenses/${id}/void`, token: ownerToken, body:{ reason:"Mistake" }, headers:{ "idempotency-key": key } });
  assert.equal(first.status, 200);
  const replay = await callApi(dbPath, { method:"POST", url:`/api/admin/expenses/${id}/void`, token: ownerToken, body:{ reason:"Mistake" }, headers:{ "idempotency-key": key } });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.expense.expenseId, id);

  const conflict = await callApi(dbPath, { method:"POST", url:`/api/admin/expenses/${id}/void`, token: ownerToken, body:{ reason:"Different reason" }, headers:{ "idempotency-key": key } });
  assert.equal(conflict.status, 409);

  // no-key repeated void on already voided: no duplicate history/audit
  const again = await callApi(dbPath, { method:"POST", url:`/api/admin/expenses/${id}/void`, token: ownerToken, body:{ reason:"Another reason" } });
  assert.equal(again.status, 200);
  const db = readDb(dbPath);
  const row = db.expenses.find((e)=>e.expenseId===id);
  const voidEntries = (row.history || []).filter((h)=>h.action==="VOIDED");
  assert.equal(voidEntries.length, 1);
});

test("expense history access control and legacy expense defaults", async () => {
  const dbPath = createTempDbPath();
  await seedTestPasswords(dbPath);
  const ownerToken = await login(dbPath, "ksr.owner", TEST_PASSWORDS.owner);
  const empToken = await login(dbPath, "emp.arun", TEST_PASSWORDS.employee);

  const created = await callApi(dbPath, { method:"POST", url:"/api/admin/expenses", token: ownerToken, body:{ title:"Legacy Check", category:"Other Expenses", amount:100, date:"2026-12-06", paymentMethod:"Cash", description:"" } });
  const id = created.data.expense.expenseId;

  await mutateDb((live) => {
    const row = live.expenses.find((e)=>e.expenseId===id);
    delete row.status;
    delete row.history;
  }, dbPath);

  const list = await callApi(dbPath, { url:"/api/admin/expenses?status=active", token: ownerToken });
  assert.ok(list.data.expenses.find((e)=>e.expenseId===id)); // legacy treated active

  const empList = await callApi(dbPath, { url:"/api/admin/expenses?status=active", token: empToken });
  assert.equal(empList.status, 403);
  const empHistory = await callApi(dbPath, { url:`/api/admin/expenses/${id}/history`, token: empToken });
  assert.equal(empHistory.status, 403);

  const voidNoAuth = await callApi(dbPath, { method:"POST", url:`/api/admin/expenses/${id}/void`, body:{ reason:"x" } });
  assert.equal(voidNoAuth.status, 401);
});

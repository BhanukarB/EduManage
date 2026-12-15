import assert from "node:assert/strict";
import { it } from "node:test";
import { registrationIsCurrent } from "./fcm-registration";
import { NotificationStore } from "./notification-store";

it("shares detail reads, filters a complete list locally and keeps the badge in sync after a failed mutation", async t => {
  let reads = 0;
  let count = 1;
  let failWrite = true;
  const row = { id: "one", is_read: false };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get("x-active-role-id"), "teacher");
    if (init.method === "PATCH") {
      if (failWrite) return Response.json({}, { status: 503 });
      row.is_read = true;
      count = 0;
      return Response.json(row);
    }
    if (url.endsWith("unread-count")) return Response.json({ count });
    reads++;
    assert.match(url, /limit=40&offset=0/);
    return Response.json([row]);
  });
  const store = new NotificationStore({ roleId: "teacher" }, true);
  await store.load("count");
  const closeBell = store.view("all");
  const closePage = store.view("all");
  await store.load("all");
  await store.load("unread");
  assert.equal(reads, 1);
  assert.equal(store.list("unread")?.items.length, 1);
  const item = store.list("all")!.items[0];
  const failed = store.markRead(item);
  assert.equal(store.snapshot().count, 0);
  await assert.rejects(failed);
  await Promise.all([store.load("count"), store.load("all")]);
  assert.equal(store.snapshot().count, 1);
  assert.equal(store.list("all")?.items[0].is_read, false);
  failWrite = false;
  await store.markRead(item);
  await Promise.all([store.load("count"), store.load("all")]);
  assert.equal(store.snapshot().count, 0);
  assert.equal(store.list("unread")?.items.length, 0);
  closeBell();
  closePage();
});

it("backs off after errors and fetches history in bounded pages", async t => {
  let calls = 0;
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls++;
    if (calls === 1) return Response.json({}, { status: 503 });
    const params = new URL(url, "http://localhost").searchParams;
    assert.equal(params.get("limit"), "40");
    const offset = Number(params.get("offset"));
    return Response.json(Array.from({ length: offset ? 3 : 40 }, (_, i) => ({ id: String(offset+i) })));
  });
  const store = new NotificationStore({}, true);
  await store.load("all");
  await store.load("all");
  assert.equal(calls, 1);
  now += 5000;
  await store.load("all");
  assert.equal(store.list("all")?.more, true);
  await store.load("all", true);
  assert.equal(store.list("all")?.items.length, 43);
  assert.equal(store.list("all")?.more, false);
});

it("keeps a delayed response in its originating workspace and skips unresolved assignments", async t => {
  let complete!: (value: Response) => void;
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) =>
    new Headers(init.headers).get("x-active-branch-id") === "north"
      ? new Promise<Response>(resolve => { complete = resolve; })
      : Response.json({ count: 2 }));
  const north = new NotificationStore({ branchId: "north" }, true);
  const south = new NotificationStore({ branchId: "south" }, true);
  const stale = north.load("count");
  await south.load("count");
  complete(Response.json({ count: 7 }));
  await stale;
  assert.equal(south.snapshot().count, 2);
  const unresolved = new NotificationStore({}, false);
  await unresolved.load("count");
  assert.equal(unresolved.snapshot().count, 0);
});

it("skips unchanged registration until reconciliation, rotation or account switch", () => {
  const day = 86_400_000;
  const current = (token: string, user: string, now: number): boolean =>
    registrationIsCurrent(token, user, "token-a", "user-a", day, now);
  assert.ok(current("token-a", "user-a", day * 30));
  assert.equal(current("token-b", "user-a", day * 2), false);
  assert.equal(current("token-a", "user-b", day * 2), false);
  assert.equal(current("token-a", "user-a", day * 31), false);
  assert.equal(registrationIsCurrent("token", "user", null, null, 0), false);
});

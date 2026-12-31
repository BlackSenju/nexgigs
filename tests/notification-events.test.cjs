const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction, runInNewContext } = require("node:vm");
const ts = require("typescript");

function loadModule(path, mocks) {
  const source = readFileSync(resolve(__dirname, "..", path), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => {
    assert.ok(name in mocks, `Unexpected dependency: ${name}`);
    return mocks[name];
  }, exports);
  return exports;
}

test("push accepts secure browser provider endpoints", () => {
  const { isTrustedPushEndpoint } = loadModule("src/lib/push.ts", { "web-push": {} });
  for (const url of [
    "https://fcm.googleapis.com/fcm/send/fixture",
    "https://updates.push.services.mozilla.com/wpush/v2/fixture",
    "https://web.push.apple.com/fixture",
    "https://wns2.notify.windows.com/fixture",
  ]) assert.equal(isTrustedPushEndpoint(url), true);

  for (const url of [
    "http://fcm.googleapis.com/fixture",
    "https://fcm.googleapis.com:8443/fixture",
    "https://fcm.googleapis.com.example/fixture",
    "https://example.push.apple.com@localhost/fixture",
    "https://localhost/fixture",
  ]) assert.equal(isTrustedPushEndpoint(url), false);
});

test("confirmed events notify opted-in devices and keep event details inside the app", async () => {
  const activity = { inserts: [], lookups: [], deliveries: [], expired: [] };
  const admin = {
    from(table) {
      if (table === "nexgigs_notifications") {
        return { insert: async (row) => { activity.inserts.push(row); return { error: null }; } };
      }
      assert.equal(table, "nexgigs_push_subscriptions");
      return {
        select: () => ({
          eq: async (field, id) => {
            activity.lookups.push([field, id]);
            return { data: [{ endpoint: "opted-in" }, { endpoint: "expired" }] };
          },
        }),
        delete: () => ({
          eq: (field, id) => ({
            in: async (column, values) => { activity.expired.push([field, id, column, values]); },
          }),
        }),
      };
    },
  };
  const { sendNotification } = loadModule("src/lib/notifications.ts", {
    "server-only": {},
    "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/push": {
      sendPush: async (device, payload) => {
        activity.deliveries.push({ device, payload });
        return { expired: device.endpoint === "expired" };
      },
    },
  });
  const input = {
    userId: "recipient", type: "hired", title: "You've been hired!",
    body: "Private gig title", link: "/gigs",
  };

  await sendNotification({ ...input, type: "job_match" });
  assert.equal(activity.inserts.length, 1);
  assert.equal(activity.lookups.length, 0);

  await sendNotification(input);
  assert.equal(activity.inserts[1].body, input.body);
  assert.deepEqual(activity.lookups, [["user_id", "recipient"]]);
  assert.deepEqual(activity.deliveries.map(({ device }) => device.endpoint), ["opted-in", "expired"]);
  assert.equal(activity.deliveries[0].payload.body, "Open NexGigs to see the update.");
  assert.equal(activity.deliveries[0].payload.link, "/gigs");
  assert.deepEqual(activity.expired, [["user_id", "recipient", "endpoint", ["expired"]]]);

  await sendNotification({ ...input, type: "message", title: "New message on NexGigs", link: "/messages?conversation=thread" });
  assert.equal(activity.deliveries.length, 4);
  assert.equal(activity.deliveries[2].payload.link, "/messages?conversation=thread");
  assert.doesNotMatch(JSON.stringify(activity.deliveries[2]), /Private gig title/);
});

test("chat alerts reach the other participant only after a successful save", async () => {
  for (const scenario of ["first", "second", "outsider", "blocked", "burst", "push down"]) {
    const alerts = [];
    const sender = scenario === "second" ? "b" : scenario === "outsider" ? "c" : "a";
    const db = {
      auth: { getUser: async () => ({ data: { user: { id: sender } } }) },
      from(table) {
        const conversation = table === "nexgigs_conversations";
        return {
          select() { return this; }, eq() { return this; }, insert() { return this; },
          single: async () => conversation
            ? { data: { participant_1_id: "a", participant_2_id: "b" } }
            : scenario === "blocked" ? { error: { code: "42501" } }
            : { data: { id: "msg", conversation_id: "thread" } },
        };
      },
    };
    const { sendMessage } = loadModule("src/lib/actions/messages.ts", {
      "@/lib/supabase/server": { createClient: () => db },
      "@/lib/supabase/admin": { createAdminClient: () => { throw new Error("email offline"); } },
      "@/lib/email": {}, "@/lib/moderation": { moderateMessage: () => ({ warnings: [] }) },
      "@/lib/safe-error": { safeError: () => "failed" },
      "@/lib/request-limits": { withinLimit: async () => scenario !== "burst" },
      "@/lib/notifications": { sendNotification: async (n) => {
        alerts.push(n);
        if (scenario === "push down") throw new Error("push offline");
      } },
    });
    const result = await sendMessage("thread", "Private chat text");
    assert.equal(Boolean(result.message), !["outsider", "blocked"].includes(scenario));
    if (["outsider", "blocked", "burst"].includes(scenario)) {
      assert.deepEqual(alerts, []);
    } else {
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0].userId, sender === "a" ? "b" : "a");
      assert.equal(alerts[0].type, "message");
      assert.equal(alerts[0].link, "/messages?conversation=thread");
      assert.doesNotMatch(JSON.stringify(alerts), /Private chat text/);
    }
  }
});

test("opening an alert shows the newest 100 messages in order and a failed fetch stays unread", async () => {
  let fail = false, reads = 0;
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "a" } } }) },
    from: () => ({
      select() { return this; }, eq() { return this; },
      single: async () => ({ data: { participant_1_id: "a", participant_2_id: "b" } }),
      order(column, options) { assert.equal(options.ascending, false); return this; },
      limit: async (n) => {
        assert.equal(n, 100);
        return fail ? { error: new Error("network") } : { data: [105, 104, 103] };
      },
    }),
    rpc: async () => { reads++; return {}; },
  };
  const { getMessages } = loadModule("src/lib/actions/messages.ts", {
    "@/lib/supabase/server": { createClient: () => db },
    "@/lib/supabase/admin": {}, "@/lib/email": {}, "@/lib/moderation": {},
    "@/lib/safe-error": { safeError: () => {} }, "@/lib/request-limits": {}, "@/lib/notifications": {},
  });
  assert.deepEqual((await getMessages("thread")).messages, [103, 104, 105]);
  fail = true;
  await getMessages("thread");
  assert.equal(reads, 1);
});

test("test alerts require a signed-in member's own saved device and respect limits", async () => {
  for (const scenario of ["sent", "failed", "expired", "guest", "missing", "limited"]) {
    const filters = [], sent = [];
    const endpoint = "https://fcm.googleapis.com/test-device";
    const db = {
      auth: { getUser: async () => ({ data: { user: scenario === "guest" ? null : { id: "me" } } }) },
      from(table) {
        assert.equal(table, "nexgigs_push_subscriptions");
        return {
          select() { return this; }, delete() { filters.push("delete"); return this; },
          eq(key, value) { filters.push([key, value]); return this; },
          maybeSingle: async () => ({ data: scenario === "missing" ? null : { endpoint, auth_key: "saved" } }),
        };
      },
    };
    const { testDeviceAlert } = loadModule("src/lib/actions/push-subscriptions.ts", {
      "@/lib/supabase/server": { createClient: () => db },
      "@/lib/safe-error": {},
      "@/lib/request-limits": { withinLimit: async () => scenario !== "limited" },
      "@/lib/push": {
        isTrustedPushEndpoint: (value) => value === endpoint,
        sendPush: async (device, payload) => {
          sent.push({ device, payload });
          return { success: scenario === "sent", expired: scenario === "expired" };
        },
      },
    });
    assert.equal(await testDeviceAlert("invalid"), "missing");
    assert.equal(await testDeviceAlert(endpoint), scenario);
    if (!["limited", "guest"].includes(scenario)) {
      assert.deepEqual(filters.slice(0, 2), [["user_id", "me"], ["endpoint", endpoint]]);
    }
    assert.equal(sent.length, ["sent", "failed", "expired"].includes(scenario) ? 1 : 0);
    if (sent.length) assert.equal(sent[0].payload.link, "/notifications");
    assert.equal(filters.includes("delete"), scenario === "expired");
  }
});

test("notification click opens the event in NexGigs and rejects off-site links", async () => {
  const worker = readFileSync(resolve(__dirname, "../worker/index.js"), "utf8");
  const handlers = {};
  const opened = [];
  const origin = "https://nexgigs.example";
  runInNewContext(worker, {
    URL,
    self: {
      location: { origin },
      addEventListener: (name, handler) => { handlers[name] = handler; },
      clients: { matchAll: async () => [], openWindow: async (url) => { opened.push(url); } },
    },
  });
  for (const link of ["/gigs", "//another.example/gigs"]) {
    let pending;
    handlers.notificationclick({
      notification: { data: { link }, close() {} },
      waitUntil: (promise) => { pending = promise; },
    });
    await pending;
  }
  assert.deepEqual(opened, [`${origin}/gigs`, `${origin}/notifications`]);
});

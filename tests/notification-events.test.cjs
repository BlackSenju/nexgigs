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

// A tester got nearly the same AI answer every time (Dec 2026). Asked four times
// about one gig, the AI gave the same title each time: nothing told it what it
// had already said. A failed answer also showed fixed tips as if the AI wrote them.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8").replace(/\r\n/g, "\n");
function load(path, mocks, env = {}) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "process"])((name) => {
    assert.ok(name in mocks, `unexpected import ${name}`);
    return mocks[name];
  }, exports, { env });
  return exports;
}

const REWRITE = { rewrittenTitle: "Lawn mowing", rewrittenDescription: "Front and back." };
const TIPS = { suggestions: ["Say how big the yard is."] };
const GIG = { title: "Mow lawn", description: "need lawn cut", category: "Home & Yard" };

/** ai.ts over a stand-in Claude that answers `reply`; `asked()` is the last request's whole prompt. */
function ai(reply) {
  let last;
  class FakeAnthropic {
    messages = { create: async (request) => {
      last = request;
      return { stop_reason: "end_turn", content: [{ type: "text", text: typeof reply === "string" ? reply : JSON.stringify(reply) }] };
    } };
  }
  const module = load("src/lib/ai.ts", { "@anthropic-ai/sdk": { __esModule: true, default: FakeAnthropic } }, { ANTHROPIC_API_KEY: "test" });
  return { ...module, asked: () => `${last.system}\n${last.messages[0].content}` };
}

test("asking again tells the AI what it already said", async () => {
  const { professionalRewrite, improveJobDescription, asked } = ai({ ...REWRITE, ...TIPS });
  await professionalRewrite({ ...GIG, type: "job", previous: ["Weekend Lawn Mowing Needed"] });
  assert.match(asked(), /already seen[^]*Weekend Lawn Mowing Needed/);
  await improveJobDescription({ ...GIG, previous: ["Say how tall the grass is."] });
  assert.match(asked(), /already seen[^]*Say how tall the grass is\./);
  await improveJobDescription(GIG);
  assert.doesNotMatch(asked(), /already seen/);
  // Money stays on NexGigs, so the AI never tells people to swap payment details.
  assert.match(asked(), /Don't mention payment methods/);
});

test("the AI isn't told there's no budget when the form hasn't asked for one yet", async () => {
  const { improveJobDescription, asked } = ai(TIPS);
  await improveJobDescription(GIG);
  assert.doesNotMatch(asked(), /No budget set/);
  assert.match(asked(), /asked for separately/);
  await improveJobDescription({ ...GIG, price: 75 });
  assert.match(asked(), /Budget: \$75/);
});

test("an answer that can't be read is a failure, never made-up tips", async () => {
  for (const reply of ["Sure! Here are some ideas", { suggestions: [] }, { suggestions: "one" }, []]) {
    await assert.rejects(ai(reply).improveJobDescription(GIG), /couldn't be read/);
  }
  for (const reply of ["Here you go", {}, { rewrittenDescription: "" }, { rewrittenDescription: 5 }]) {
    await assert.rejects(ai(reply).professionalRewrite({ ...GIG, type: "job" }), /couldn't be read/);
  }
  assert.deepEqual(await ai({ suggestions: ["A", 5, " "] }).improveJobDescription(GIG), { suggestions: ["A"] });
});

/** The route with a stand-in model; `sent` is what the model was given. */
function route(model, allowed = true, RepeatedAnswer = class extends Error {}) {
  const seen = { sent: null, released: 0, limits: [] };
  const run = async (input) => { seen.sent = input; return model(); };
  const json = (body, init) => ({ status: init?.status ?? 200, body });
  const { POST } = load("src/app/api/ai/suggest/route.ts", {
    "next/server": { NextResponse: { json } },
    "@/lib/supabase/server": { createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) },
    "@/lib/ai": { improveJobDescription: run, professionalRewrite: run, RepeatedAnswer },
    "@/lib/moderation": { moderateContent: () => ({ blocked: false, warnings: [] }) },
    "@/lib/ai-usage": { claimAiUse: async () => ({ allowed: true, limit: 3, remaining: 2 }), releaseAiUse: async () => { seen.released += 1; } },
    "@/lib/ai-limits": { aiLimitMessage: () => "" },
    // The listing helper shares this route; its own tests are in listing-helper.test.cjs.
    "@/lib/ai-token-log": { recordAiTokens: async () => {} },
    "@/lib/listing-draft": { draftListing: async () => { throw new Error("not a draft request"); } },
    "@/lib/listing-draft-rules": { readDraftRequest: () => ({ error: "not a draft request" }) },
    "@/lib/api-response": { apiError: (code, error) => json({ code, error }, { status: 500 }), rateLimited: (_wait, error) => json({ error }, { status: 429 }) },
    "@/lib/request-limits": { withinLimit: async (name, id) => { seen.limits.push([name, id]); return allowed; } },
    "@/lib/safe-error": { safeError: () => "" },
  });
  return { seen, ask: (body) => POST({ json: async () => ({ ...GIG, ...body }) }) };
}

test("repeated tips are removed and a duplicate response returns the daily use", async () => {
  const partial = ai({ suggestions: ["Old tip", "New tip", "new tip"] });
  assert.deepEqual(await partial.improveJobDescription({ ...GIG, previous: [" OLD  tip "] }), { suggestions: ["New tip"] });
  const model = ai({ ...TIPS, ...REWRITE });
  for (const type of ["rewrite", "job_description"]) {
    const run = () => type === "rewrite"
      ? model.professionalRewrite({ ...GIG, type: "job", previous: ["Front and BACK."] })
      : model.improveJobDescription({ ...GIG, previous: TIPS.suggestions });
    const { seen, ask } = route(run, true, model.RepeatedAnswer);
    assert.match((await ask({ type })).body.error, /didn’t count/);
    assert.equal(seen.released, 1);
  }
});

test("earlier answers reach the AI, but only a few and only text", async () => {
  for (const type of ["rewrite", "job_description"]) {
    const { seen, ask } = route(async () => ({ ...REWRITE, ...TIPS }));
    await ask({ type, previous: ["a", 7, null, "  ", "b", "c", "d".repeat(9000)] });
    assert.equal(seen.sent.previous.length, 3);
    assert.deepEqual(seen.sent.previous.slice(0, 2), ["b", "c"]);
    assert.ok(seen.sent.previous[2].length <= 1500);
    for (const previous of [undefined, "text", { length: 3 }]) {
      await ask({ type, previous });
      assert.deepEqual(seen.sent.previous, []);
    }
  }
});

test("a new rewrite keeps the member's own facts, and new tips make new points", async () => {
  const { professionalRewrite, improveJobDescription, asked } = ai({ ...REWRITE, ...TIPS });
  await professionalRewrite({ ...GIG, type: "job", previous: ["Before"] });
  assert.match(asked(), /Keep every fact from the original and add none/);
  assert.doesNotMatch(asked(), /points not covered above/);
  await improveJobDescription({ ...GIG, previous: ["Before"] });
  assert.match(asked(), /points not covered above/);
});

test("failed answers are free, so requests are limited and long text is refused", async () => {
  const over = route(async () => TIPS, false);
  assert.equal((await over.ask({ type: "job_description" })).status, 429);
  assert.deepEqual([over.seen.sent, over.seen.limits], [null, [["aiPerUser", "u1"]]]);
  const { seen, ask } = route(async () => TIPS);
  const long = await ask({ type: "rewrite", description: "x".repeat(10_001) });
  assert.match(long.body.error, /too long for AI help/);
  assert.equal(seen.sent, null);
  await ask({ type: "job_description", title: { a: 1 }, description: "x".repeat(10_000), previous: ["y".repeat(1499) + "\u{1F600}"] });
  assert.deepEqual([seen.sent.title, seen.sent.description.length], ["", 10_000]);
  assert.equal(seen.sent.previous[0], "y".repeat(1499));
});

test("when the AI is down, tips say so and the use is given back", async () => {
  const { seen, ask } = route(async () => { throw new Error("model down"); });
  const { status, body } = await ask({ type: "job_description" });
  assert.equal(status, 500);
  assert.match(body.error, /aren't available right now/);
  assert.equal("suggestions" in body, false);
  assert.equal(seen.released, 1);
});

test("tips give advice and the rewrite gives text, so the two buttons don't look alike", async () => {
  const { improveJobDescription, asked } = ai({ ...TIPS, improvedDescription: "A whole new text." });
  assert.deepEqual(await improveJobDescription(GIG), TIPS);
  assert.match(asked(), /Give advice, not a rewritten listing/);
  const panel = source("src/components/ui/ai-assist.tsx");
  assert.doesNotMatch(panel, /data\.improvedDescription/);
  // A rewrite starts from an empty panel, so tips from before aren't left under it.
  assert.match(panel, /setRewriting\(true\);[^]{0,120}setSuggestions\(\[\]\);/);
});

test("the AI panel remembers its answers and shows the server's reason", () => {
  const panel = source("src/components/ui/ai-assist.tsx");
  assert.equal(panel.match(/previous: earlier\.(tips|rewrites)/g)?.length, 2);
  assert.doesNotMatch(panel, /returned an error \(\$\{res\.status\}\)/);
});

test("no made-up numbers in the AI's advice", () => {
  for (const path of ["src/lib/ai.ts", "src/app/api/ai/suggest/route.ts", "src/lib/moderation.ts", "src/components/ui/ai-assist.tsx"]) {
    assert.doesNotMatch(source(path), /\dx more/, path);
  }
});

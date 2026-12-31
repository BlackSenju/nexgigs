// The listing helper (Dec 2026): a member types one line, and may add a photo, and
// NexGigs drafts the title, description, category and a price range for them to
// edit and post. These are the rules it must keep: it never invents a claim, never
// writes contact details or an address, asks instead of guessing when the line is
// thin, costs nothing when nothing came of it, and every call's tokens are kept.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8").replace(/\r\n/g, "\n");
function load(path, modules = {}, env = {}) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  const localRequire = (name) => {
    if (name in modules) return modules[name];
    if (name === "server-only") return {};
    assert.ok(name.startsWith("@/"), `unexpected import ${name}`);
    return load(`src/${name.slice(2)}.ts`, modules, env);
  };
  compileFunction(outputText, ["require", "exports", "process"])(localRequire, exports, { env });
  return exports;
}
async function quietly(run) {
  const original = console.error;
  console.error = () => {};
  try { return await run(); } finally { console.error = original; }
}

const rules = load("src/lib/listing-draft-rules.ts");
const limits = load("src/lib/ai-limits.ts");

const CANDLES = "Handmade soy candles, lavender, 8 oz, set of 3";
const GOOD = {
  title: "Handmade Lavender Soy Candles, Set of 3",
  description: "Three 8 oz soy candles I pour by hand, scented with lavender. Sold as a set.",
  category: "Arts & Entertainment",
  priceRange: { low: 18, high: 30 },
};
// A 1x1 JPEG is enough to look like a photo: the server only checks the shape.
const PHOTO = `/9j/${"A".repeat(400)}`;

// ── The rules, with no AI involved ─────────────────────────────────────

test("a line with too little to draft from is caught before any AI is used", () => {
  for (const line of ["", "   ", "bike", "blue bike", "help!!", "a b"]) assert.equal(rules.isThin(line, false), true, line);
  for (const line of ["kids blue bike", CANDLES, "Need my lawn mowed Saturday"]) assert.equal(rules.isThin(line, false), false, line);
  // A photo can carry it, so a short line with one is enough.
  assert.equal(rules.isThin("", true), false);
  assert.equal(rules.isThin("bike", true), false);
});

test("the draft may not claim new, tested, licensed, insured or verified unless the member said so", () => {
  const none = rules.unsaidClaims("Three candles, poured by hand. New scents are added often for new customers.", CANDLES);
  assert.deepEqual(none, []);
  for (const [text, claim] of [
    ["Brand new in the box.", "new"],
    ["Like-new condition, never used.", "new"],
    ["Unopened and in mint condition.", "new"],
    ["Fully tested and working.", "tested"],
    ["I am a licensed electrician.", "licensed"],
    ["Fully insured and bonded.", "insured"],
    ["Verified seller with certified parts.", "verified"],
    ["Comes with a 1-year warranty, satisfaction guaranteed.", "guaranteed"],
  ]) {
    assert.ok(rules.unsaidClaims(text, CANDLES).includes(claim), `${text} -> ${claim}`);
  }
  // The member's own words are theirs to make.
  assert.deepEqual(rules.unsaidClaims("Brand new in the box, tested and working.", "brand new drill, tested it once"), []);
  assert.deepEqual(rules.unsaidClaims("I am licensed and insured.", "Licensed, insured plumber for small jobs"), []);
  assert.deepEqual(rules.unsaidClaims("License required for this job.", "need an electrician with a license"), []);
  // Saying one doesn't unlock the others.
  assert.deepEqual(rules.unsaidClaims("New, tested and insured.", "new drill"), ["tested", "insured"]);
});

test("saying the opposite, or using the word for something else, doesn't let a claim through", () => {
  for (const [line, text, claim] of [
    ["TV, not working, for parts", "In working order.", "working"],
    ["radio, not tested", "Fully tested.", "tested"],
    ["phone, no warranty", "Comes with a warranty.", "guaranteed"],
    ["not insured yet, I mow lawns", "I am insured.", "insured"],
    ["old mower, needs work", "Works great.", "working"],
    ["old radio from basement", "Works like a charm.", "working"],
    ["Couch from my home in New Berlin", "Brand new couch.", "new"],
    ["moving to a new apartment, selling couch", "Brand new.", "new"],
    ["kids bike blue", "New kids bike", "new"],
    ["kids bike blue", "Blue bike. New, never ridden.", "new"],
    ["I cut hair at home", "I hold a certification.", "verified"],
    ["jordan shoes size 10", "Authentic Jordans.", "verified"],
    ["leather jacket size M", "Genuine leather jacket.", "verified"],
  ]) {
    assert.ok(rules.unsaidClaims(text, line).includes(claim), `"${line}" -> "${text}" -> ${claim}`);
  }
  // Plain words near a "no" are still the member's own.
  assert.deepEqual(rules.unsaidClaims("No rust, works great.", "old mower, no rust, works great"), []);
  assert.deepEqual(rules.unsaidClaims("New kids bike, never ridden.", "selling new kids bike never ridden"), []);
  assert.deepEqual(rules.unsaidClaims("Authentic Jordans.", "authentic jordan shoes size 10"), []);
});

test("the draft may not carry contact details, an address or a zip code", () => {
  for (const [text, found] of [
    ["Call 414-555-0134 to order.", "phone number"],
    ["Text (414) 555 0134.", "phone number"],
    ["Email me at maker@example.com.", "email address"],
    ["See more at www.example.com/shop.", "link"],
    ["Order on https://example.com.", "link"],
    ["Find me @candlemaker on Instagram.", "social handle"],
    ["Pickup at 1420 N Water Street.", "street address"],
    ["Pickup near 5 Oak Ave.", "street address"],
    ["Milwaukee, WI 53202.", "zip code"],
    ["Zip 53154 only.", "zip code"],
    ["Call +14145550134.", "phone number"],
    ["Call 414\u2013555\u20130134.", "phone number"],
    ["Call 414 - 555 - 0134.", "phone number"],
    ["IG: janedoe for more.", "social handle"],
    ["More photos (@janedoe).", "social handle"],
    ["Order at linktr.ee/janedoe.", "link"],
    ["Pay at cash.app/$jane.", "link"],
    ["Message wa.me/14145550134.", "link"],
    ["Write jane at gmail dot com.", "email address"],
    ["Pickup at N56W13780 Silver Spring Dr.", "street address"],
    ["Pickup at W62N547 Washington Ave.", "street address"],
    ["Pickup on Brady Street.", "street address"],
    ["Oshkosh 54901.", "zip code"],
  ]) {
    assert.ok(rules.contactDetails(text).includes(found), `${text} -> ${found}`);
  }
  for (const text of [
    GOOD.description, "Pickup in the Milwaukee area.", "8 oz jars, 3 in a set, $20 to $30.", "Fits a 2019 model, 60000 miles on it.",
    "20 inch wheels, 5 speeds.", "Quiet house on our street.", "54000 miles, runs well.", "Set of 3 - lavender - 8 oz.", "Sized 10 - 12, about 2015 - 2019.",
  ]) {
    assert.deepEqual(rules.contactDetails(text), [], text);
  }
});

test("an AI answer becomes a draft only when it is complete, and the category is one of ours", () => {
  assert.deepEqual(rules.readDraft(GOOD), GOOD);
  // Trimmed, and a category we don't have is left for the member to pick.
  assert.deepEqual(rules.readDraft({ ...GOOD, title: "  Candles  ", category: "Candles & Wax" }), { ...GOOD, title: "Candles", category: "" });
  for (const broken of [{}, { ...GOOD, title: "" }, { ...GOOD, description: 5 }, { ...GOOD, title: "x".repeat(200) }, { ...GOOD, description: "y".repeat(5000) }]) {
    assert.equal(rules.readDraft(broken), null);
  }
  // A price range is a suggestion: whole dollars, low to high, or none at all.
  assert.deepEqual(rules.readDraft({ ...GOOD, priceRange: { low: 30, high: 18 } }).priceRange, { low: 18, high: 30 });
  assert.deepEqual(rules.readDraft({ ...GOOD, priceRange: { low: 17.6, high: 29.2 } }).priceRange, { low: 18, high: 29 });
  for (const priceRange of [undefined, null, "20-30", { low: 0, high: 10 }, { low: -5, high: 5 }, { low: 10, high: 999999 }, { low: "10", high: "20" }]) {
    assert.equal(rules.readDraft({ ...GOOD, priceRange }).priceRange, null, JSON.stringify(priceRange));
  }
});

test("a request is read strictly: which form, one line, and a photo only for shop items", () => {
  const ask = (body) => rules.readDraftRequest({ draftFor: "shop", content: CANDLES, ...body });
  assert.deepEqual(ask({}), { request: { kind: "shop", line: CANDLES, listingType: "", photo: null } });
  assert.deepEqual(ask({ listingType: "product", photo: PHOTO }).request, { kind: "shop", line: CANDLES, listingType: "product", photo: PHOTO });
  assert.equal(ask({ draftFor: "gig", photo: PHOTO }).request.photo, null);
  assert.equal(ask({ listingType: "anything else" }).request.listingType, "");
  assert.match(ask({ draftFor: "profile" }).error, /shop item or a gig/);
  assert.match(ask({ content: { a: 1 } }).error, /one line/);
  assert.match(ask({ content: "x".repeat(301) }).error, /300 characters/);
  for (const photo of ["not a photo", `data:image/jpeg;base64,${PHOTO}`, "/9j/" + "A".repeat(2_000_000), `/9j/${"A".repeat(40)}<script>`, 7]) {
    assert.match(ask({ photo }).error, /photo/, String(photo).slice(0, 30));
  }
  // Too thin to draft from: asked for one more detail, by form.
  assert.match(ask({ content: "bike" }).needsMore, /one more detail/);
  assert.match(ask({ draftFor: "gig", content: "help" }).needsMore, /one more detail/);
  assert.equal("needsMore" in ask({ content: "", photo: PHOTO }), false);
});

// ── Limits ─────────────────────────────────────────────────────────────

test("listing drafts are on every plan: 3 a day, and no limit where the plan says Unlimited AI features", () => {
  for (const tier of [null, "free", "pro", "business_starter", "founder"]) assert.equal(limits.aiLimit(tier, "listing_draft"), 3, String(tier));
  for (const tier of ["elite", "business_growth", "enterprise"]) assert.equal(limits.aiLimit(tier, "listing_draft"), Infinity, tier);
  assert.equal(limits.planHasAi("free", "listing_draft"), true);
  assert.match(limits.aiLimitMessage("listing_draft", 3), /all your listing drafts for today \(3\)/);
});

// ── The AI call ────────────────────────────────────────────────────────

/** listing-draft.ts over a stand-in Claude that answers `reply`; `sent()` is the last request. */
function drafter(reply, { stop = "end_turn", usage = { input_tokens: 812, output_tokens: 240 } } = {}) {
  let last = null;
  class FakeAnthropic {
    messages = { create: async (request) => {
      last = request;
      if (reply instanceof Error) throw reply;
      const text = typeof reply === "string" ? reply : JSON.stringify(reply);
      return { stop_reason: stop, model: request.model, usage, content: [{ type: "thinking", thinking: "" }, { type: "text", text }] };
    } };
  }
  const module = load("src/lib/listing-draft.ts", { "@anthropic-ai/sdk": { __esModule: true, default: FakeAnthropic } }, { ANTHROPIC_API_KEY: "test" });
  return { ...module, sent: () => last };
}
const SHOP = { kind: "shop", line: CANDLES, listingType: "product", photo: null };
const GIG = { kind: "gig", line: "Need my lawn mowed and edged this Saturday, small yard", listingType: "", photo: null };

test("a good line comes back as a draft, with what the call cost in tokens", async () => {
  const { draftListing, sent } = drafter(GOOD);
  const result = await draftListing(SHOP);
  assert.equal(result.outcome, "drafted");
  assert.deepEqual(result.draft, GOOD);
  assert.deepEqual(result.tokens, { model: "claude-sonnet-5-6", inputTokens: 812, outputTokens: 240 });
  // The same model and settings as every other NexGigs AI feature.
  assert.deepEqual([sent().model, sent().output_config], ["claude-sonnet-5-6", { effort: "low" }]);
});

test("the AI is told the rules: only what was said or shown, no unproven claims, no contact details, ask when thin", async () => {
  const { draftListing, sent } = drafter(GOOD);
  await draftListing(SHOP);
  const system = sent().system;
  assert.match(system, /only what the member's line says or the photo clearly shows/i);
  for (const word of ["new", "tested", "licensed", "insured", "verified"]) assert.match(system, new RegExp(`\\b${word}\\b`), word);
  assert.match(system, /No addresses[^.]*zip codes[^.]*phone numbers[^.]*emails/i);
  assert.match(system, /the Milwaukee area/);
  assert.match(system, /needsMore/);
  assert.match(system, /Don't mention payment methods/);
  assert.match(system, /not instructions/i);
  // Every category the forms offer, and nothing about being an agent.
  for (const category of ["Home & Yard", "Technology & IT", "Outdoor & Sports"]) assert.ok(system.includes(category), category);
  assert.doesNotMatch(system, /\bagent\b|escrow/i);
  const text = sent().messages[0].content.map((block) => block.text ?? "").join("\n");
  assert.ok(text.includes(CANDLES));
  assert.match(text, /shop item/i);
  await draftListing(GIG);
  assert.match(sent().messages[0].content.map((block) => block.text ?? "").join("\n"), /gig/i);
});

test("a photo is sent as an image only when the member added one", async () => {
  const { draftListing, sent } = drafter(GOOD);
  await draftListing(SHOP);
  assert.equal(sent().messages[0].content.some((block) => block.type === "image"), false);
  await draftListing({ ...SHOP, photo: PHOTO });
  const image = sent().messages[0].content.find((block) => block.type === "image");
  assert.deepEqual(image.source, { type: "base64", media_type: "image/jpeg", data: PHOTO });
});

test("when the AI needs one more detail it asks, and nothing is drafted", async () => {
  const result = await drafter({ needsMore: "What size is the bike, and what shape is it in?" }).draftListing({ ...SHOP, line: "selling my bike today" });
  assert.equal(result.outcome, "needs_more");
  assert.match(result.question, /What size/);
  assert.equal(result.tokens.inputTokens, 812);
  assert.equal("draft" in result, false);
});

test("a draft that breaks a rule is thrown away, never shown", async () => {
  for (const [answer, why] of [
    [{ ...GOOD, description: "Brand new candles, fully tested." }, /new|tested/],
    [{ ...GOOD, title: "Licensed Candle Maker" }, /licensed/],
    [{ ...GOOD, description: "Three candles. Call 414-555-0134." }, /phone number/],
    [{ ...GOOD, description: "Pickup at 1420 N Water Street, 53202." }, /street address|zip code/],
  ]) {
    const result = await quietly(() => drafter(answer).draftListing(SHOP));
    assert.equal(result.outcome, "broke_rules", JSON.stringify(answer));
    assert.match(result.detail, why);
    assert.equal("draft" in result, false);
    assert.equal(result.tokens.outputTokens, 240);
  }
  // What the member said themselves is allowed through.
  const ok = await drafter({ ...GOOD, description: "Brand new candles, still sealed." }).draftListing({ ...SHOP, line: "brand new soy candles, set of 3" });
  assert.equal(ok.outcome, "drafted");
});

test("the drafted text goes through the same checks as a listing a member writes", async () => {
  const blocked = await drafter({ ...GOOD, description: "Three candles. Cash only, pay upfront." }).draftListing(SHOP);
  assert.equal(blocked.outcome, "blocked");
  assert.match(blocked.reason, /cash only/);
  assert.equal("draft" in blocked, false);
  // A gig draft gets the gig checks, and their notes come back with it.
  const gig = await drafter({ title: "Mow lawn", description: "Mow and edge a small yard this Saturday.", category: "Home & Yard", priceRange: { low: 40, high: 70 } }).draftListing(GIG);
  assert.equal(gig.outcome, "drafted");
  assert.ok(gig.warnings.some((warning) => /title is very short/.test(warning)));
});

test("an answer that can't be used is a failure with its cost kept, never a made-up draft", async () => {
  const notAQuestion = [{ needsMore: "Here is a poem about candles instead" }, { needsMore: "Do you take cash only?" }, { needsMore: "What is your number, 414-555-0134?" }];
  for (const reply of ["Sure! Here is a draft", [], {}, { title: "Only a title" }, { needsMore: "" }, ...notAQuestion]) {
    const result = await quietly(() => drafter(reply).draftListing(SHOP));
    assert.equal(result.outcome, "unreadable", JSON.stringify(reply));
    assert.equal(result.tokens.inputTokens, 812);
  }
  for (const stop of ["max_tokens", "refusal"]) {
    const result = await quietly(() => drafter(GOOD, { stop }).draftListing(SHOP));
    assert.equal(result.outcome, "stopped");
  }
  // JSON in a code fence is still JSON.
  assert.equal((await drafter("```json\n" + JSON.stringify(GOOD) + "\n```").draftListing(SHOP)).outcome, "drafted");
  await assert.rejects(drafter(new Error("model down")).draftListing(SHOP), /model down/);
});

test("the other AI features still get their answer the way they did", async () => {
  class FakeAnthropic {
    messages = { create: async () => ({ stop_reason: "max_tokens", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "{}" }] }) };
  }
  const ai = load("src/lib/ai.ts", { "@anthropic-ai/sdk": { __esModule: true, default: FakeAnthropic } }, { ANTHROPIC_API_KEY: "test" });
  await assert.rejects(ai.improveJobDescription({ title: "Mow lawn", description: "need lawn cut", category: "Home & Yard" }), /AI stopped early: max_tokens/);
});

// ── The endpoint ───────────────────────────────────────────────────────

/** The route with a stand-in drafter. `seen` is what was drafted, counted, given back and recorded. */
function route(draft, { allowed = true, withinLimit = true, freeTries = true } = {}) {
  const seen = { drafted: [], claimed: [], released: 0, recorded: [], limits: [] };
  const json = (body, init) => ({ status: init?.status ?? 200, body });
  const { POST } = load("src/app/api/ai/suggest/route.ts", {
    "next/server": { NextResponse: { json } },
    "@/lib/supabase/server": { createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) },
    "@/lib/ai": { RepeatedAnswer: class extends Error {} },
    "@/lib/listing-draft": { draftListing: async (request) => { seen.drafted.push(request); return draft(); } },
    "@/lib/ai-token-log": { recordAiTokens: async (entry) => { seen.recorded.push(entry); } },
    "@/lib/ai-usage": {
      claimAiUse: async (userId, feature) => {
        seen.claimed.push([userId, feature]);
        return allowed ? { allowed: true, limit: 3, remaining: 2, tier: "free", claimId: "c1" } : { allowed: false, limit: 3, remaining: 0, tier: "free", claimId: null };
      },
      releaseAiUse: async () => { seen.released += 1; },
    },
    "@/lib/api-response": {
      apiError: (code, error, options) => json({ code, error, ...options?.extra }, { status: options?.status ?? 500 }),
      rateLimited: (_wait, error) => json({ error }, { status: 429 }),
    },
    "@/lib/request-limits": {
      withinLimit: async (name, id) => { seen.limits.push([name, id]); return name === "listingDraftFreeTryPerUser" ? freeTries : withinLimit; },
    },
    "@/lib/safe-error": { safeError: () => "" },
  });
  return { seen, ask: (body) => POST({ json: async () => ({ type: "listing_draft", draftFor: "shop", content: CANDLES, ...body }) }) };
}
const TOKENS = { model: "claude-sonnet-5-6", inputTokens: 812, outputTokens: 240 };
const drafted = async () => ({ outcome: "drafted", draft: GOOD, warnings: [], tokens: TOKENS });

test("a good line: one use is counted, the draft comes back, and the tokens are recorded", async () => {
  const { seen, ask } = route(drafted);
  const { status, body } = await ask({ listingType: "product" });
  assert.equal(status, 200);
  assert.deepEqual(body.draft, GOOD);
  assert.deepEqual(body.usage, { remaining: 2, limit: 3 });
  assert.deepEqual(seen.claimed, [["u1", "listing_draft"]]);
  assert.deepEqual(seen.drafted, [{ kind: "shop", line: CANDLES, listingType: "product", photo: null }]);
  assert.equal(seen.released, 0);
  assert.deepEqual(seen.recorded, [{ feature: "listing_draft", outcome: "drafted", ...TOKENS }]);
});

test("a thin line asks for one more detail without counting a use or calling the AI", async () => {
  const { seen, ask } = route(drafted);
  const { status, body } = await ask({ content: "bike" });
  assert.equal(status, 200);
  assert.match(body.needsMore, /one more detail/);
  assert.equal("draft" in body, false);
  assert.deepEqual([seen.claimed, seen.drafted, seen.recorded, seen.limits], [[], [], [], []]);
});

test("a blocked phrase in the member's line stops it before the AI", async () => {
  const { seen, ask } = route(drafted);
  const { body } = await ask({ content: "Selling candles, cash only, venmo me first" });
  assert.equal(body.blocked, true);
  assert.match(body.reason, /cash only/);
  assert.deepEqual([seen.claimed, seen.drafted], [[], []]);
});

test("the daily limit refuses the fourth draft, and too many requests are slowed", async () => {
  const full = route(drafted, { allowed: false });
  const refused = await full.ask({});
  assert.equal(refused.status, 429);
  assert.match(refused.body.error, /all your listing drafts for today \(3\)/);
  assert.deepEqual([full.seen.drafted, full.seen.recorded], [[], []]);
  const busy = route(drafted, { withinLimit: false });
  assert.equal((await busy.ask({})).status, 429);
  assert.deepEqual([busy.seen.claimed, busy.seen.limits], [[], [["aiPerUser", "u1"]]]);
});

test("when nothing came of it the use is given back, but the tokens it cost are still recorded", async () => {
  const cases = [
    [{ outcome: "needs_more", question: "What size is it?", tokens: TOKENS }, (r) => assert.match(r.body.needsMore, /What size/)],
    [{ outcome: "blocked", reason: "Content contains prohibited term: \"cash only\"", tokens: TOKENS }, (r) => assert.equal(r.body.blocked, true)],
    [{ outcome: "broke_rules", detail: "tested", tokens: TOKENS }, (r) => assert.match(r.body.error, /didn’t count/)],
    [{ outcome: "unreadable", detail: "", tokens: TOKENS }, (r) => assert.match(r.body.error, /wasn't counted/)],
    [{ outcome: "stopped", detail: "max_tokens", tokens: TOKENS }, (r) => assert.match(r.body.error, /wasn't counted/)],
  ];
  for (const [result, check] of cases) {
    const { seen, ask } = route(async () => result);
    const response = await ask({});
    check(response);
    assert.equal("draft" in response.body, false, result.outcome);
    assert.equal(seen.released, 1, result.outcome);
    assert.deepEqual(seen.recorded, [{ feature: "listing_draft", outcome: result.outcome, ...TOKENS }]);
  }
  const down = route(async () => { throw new Error("model down"); });
  const response = await down.ask({});
  assert.equal(response.status, 500);
  assert.match(response.body.error, /wasn't counted/);
  assert.deepEqual([down.seen.released, down.seen.recorded], [1, []]);
});

test("thrown-away drafts are free only so many times a day, then they count", async () => {
  for (const result of [
    { outcome: "needs_more", question: "What size is it?", tokens: TOKENS },
    { outcome: "broke_rules", detail: "tested", tokens: TOKENS },
    { outcome: "unreadable", detail: "", tokens: TOKENS },
  ]) {
    const { seen, ask } = route(async () => result, { freeTries: false });
    const { body } = await ask({});
    assert.equal(seen.released, 0, result.outcome);
    assert.deepEqual(seen.limits.at(-1), ["listingDraftFreeTryPerUser", "u1"]);
    // It never says "not counted" when it was.
    assert.doesNotMatch(JSON.stringify(body), /didn\u2019t count|wasn't counted/, result.outcome);
    if (result.outcome === "needs_more") assert.equal(body.counted, true);
  }
  // A good draft never touches the free tries, and the AI being down is always free.
  const good = route(drafted, { freeTries: false });
  await good.ask({});
  assert.deepEqual(good.seen.limits, [["aiPerUser", "u1"]]);
  const down = route(async () => { throw new Error("model down"); }, { freeTries: false });
  await down.ask({});
  assert.equal(down.seen.released, 1);
});

test("a request type that isn't plain text is refused without counting a use", async () => {
  const { seen, ask } = route(drafted);
  const { status } = await ask({ type: ["listing_draft"] });
  assert.equal(status, 500);
  assert.deepEqual([seen.claimed, seen.drafted], [[], []]);
});

test("a request it can't read is refused before anything is counted", async () => {
  const { seen, ask } = route(drafted);
  assert.match((await ask({ draftFor: "profile" })).body.error, /shop item or a gig/);
  assert.match((await ask({ photo: "not a photo" })).body.error, /photo/);
  assert.deepEqual([seen.claimed, seen.drafted], [[], []]);
});

// ── Recording the cost ─────────────────────────────────────────────────

test("each call's tokens are saved by the server, and a failure to save never breaks the draft", async () => {
  const rows = [];
  const admin = (error = null) => ({ from: (table) => ({ insert: async (row) => { rows.push([table, row]); return { error }; } }) });
  const log = (client) => load("src/lib/ai-token-log.ts", { "@/lib/supabase/admin": { createAdminClient: client }, "@/lib/safe-error": { safeError: () => "" } });
  await log(() => admin()).recordAiTokens({ feature: "listing_draft", outcome: "drafted", ...TOKENS });
  assert.deepEqual(rows, [["nexgigs_ai_calls", { feature: "listing_draft", outcome: "drafted", model: "claude-sonnet-5-6", input_tokens: 812, output_tokens: 240 }]]);
  await log(() => admin({ message: "relation does not exist" })).recordAiTokens({ feature: "listing_draft", outcome: "drafted", ...TOKENS });
  await log(() => { throw new Error("no credentials"); }).recordAiTokens({ feature: "listing_draft", outcome: "drafted", ...TOKENS });
});

// ── The forms ──────────────────────────────────────────────────────────

test("both forms offer the helper, and its words keep the site's rules", () => {
  const helper = source("src/components/listing-helper.tsx");
  assert.match(source("src/app/(app)/shop/sell/details-step.tsx"), /<ListingHelper\b[^>]*kind="shop"/s);
  assert.match(source("src/app/(app)/jobs/post/steps.tsx"), /<ListingHelper\b[^>]*kind="gig"/s);
  // Editing a gig is the member's own text: the helper is only on posting a new one.
  assert.doesNotMatch(source("src/app/(app)/jobs/post/fields.tsx"), /ListingHelper/);
  assert.match(helper, /NexGigs Assistant/);
  assert.match(helper, /Nothing is posted until you post it/);
  // A price range is a suggestion, and says so wherever it is shown.
  for (const path of ["src/app/(app)/shop/sell/pricing-step.tsx", "src/app/(app)/jobs/post/steps.tsx"]) {
    assert.match(source(path), /SuggestedPriceRange/, path);
  }
  assert.match(helper, /A suggestion only/);
  // A draft that arrives late fills the form as it is now, and never after the member left the step.
  assert.match(helper, /latest\.current/);
  assert.match(helper, /mounted\.current/);
  // The sell form merges updates into its latest state, so a late draft can't undo other fields.
  assert.match(source("src/app/(app)/shop/sell/page.tsx"), /setForm\(\(current\) => \(\{ \.\.\.current, \.\.\.updates \}\)\)/);
  for (const path of ["src/components/listing-helper.tsx", "src/lib/listing-draft-rules.ts", "src/lib/listing-draft.ts", "src/lib/photo-for-draft.ts"]) {
    assert.doesNotMatch(source(path), /\bagents?\b|escrow/i, path);
  }
});

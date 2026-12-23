// The AI helper's one call to Claude. The old model was retired on June 15,
// 2026 and every AI tool failed quietly, so these hold the request and the
// reading of the reply to what the current model needs.
const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8").replace(/\r\n/g, "\n");

/** Loads ai.ts over a stand-in Claude that gives `reply`, keeping each request. */
function ai(reply) {
  const requests = [];
  class FakeAnthropic {
    messages = { create: async (request) => { requests.push(request); return reply; } };
  }
  const { outputText } = ts.transpileModule(source("src/lib/ai.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "process"])(
    () => ({ default: FakeAnthropic }), exports, { env: { ANTHROPIC_API_KEY: "test" } }
  );
  return { ...exports, requests };
}
const LISTING = { title: "Mow lawn", description: "need lawn cut", category: "Home & Yard", type: "job" };
const REWRITE = { rewrittenTitle: "Weekly lawn mowing", rewrittenDescription: "Front and back yard." };
const text = (value) => ({ type: "text", text: value });
const done = (...content) => ({ stop_reason: "end_turn", content });

test("AI tools ask a current model, with room to think before it answers", async () => {
  const { professionalRewrite, requests } = ai(done(text(JSON.stringify(REWRITE))));
  await professionalRewrite(LISTING);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, "claude-sonnet-5-6");
  assert.deepEqual(requests[0].output_config, { effort: "low" });
  assert.ok(requests[0].max_tokens >= 4000, "thinking counts toward max_tokens");
  for (const refused of ["thinking", "temperature", "top_p", "top_k"]) assert.equal(refused in requests[0], false);
});

test("the answer is read past the thinking that comes first", async () => {
  const { professionalRewrite } = ai(done({ type: "thinking", thinking: "", signature: "s" }, text(JSON.stringify(REWRITE))));
  assert.deepEqual(await professionalRewrite(LISTING), REWRITE);
});

test("a refused, cut-off or empty reply is an error, so the member's use is given back", async () => {
  const half = text('{"rewrittenTitle": "Weekly');
  await assert.rejects(ai({ stop_reason: "refusal", content: [] }).professionalRewrite(LISTING), /refusal/);
  await assert.rejects(ai({ stop_reason: "max_tokens", content: [half] }).professionalRewrite(LISTING), /max_tokens/);
  await assert.rejects(ai(done({ type: "thinking", thinking: "", signature: "s" })).professionalRewrite(LISTING), /no text/);
});

test("the gig safety check reads an answer wrapped in a code fence", async () => {
  const flagged = { safe: false, score: 10, issues: ["scam"] };
  const { aiModerateContent } = ai(done(text("```json\n" + JSON.stringify(flagged) + "\n```")));
  assert.deepEqual(await aiModerateContent({ content: "x", contentType: "job" }), flagged);
});

test("a failed AI call always leaves a line in the server log", () => {
  const route = source("src/app/api/ai/suggest/route.ts");
  for (const type of ["job_description", "rewrite", "reply", "pricing", "profile_builder"]) {
    assert.ok(route.includes(`safeError("ai.${type}", error)`), `${type} drops its error`);
  }
  const jobs = source("src/lib/actions/jobs.ts");
  const check = jobs.slice(jobs.indexOf("aiModerateContent({"), jobs.indexOf("// Geocode the location"));
  assert.match(check, /safeError\("jobs\.aiModeration", error\)/);
});

test("no retired Claude model is named anywhere in the app", () => {
  const files = readdirSync(resolve(__dirname, "../src"), { recursive: true }).filter((file) => /\.tsx?$/.test(file));
  assert.ok(files.length > 100);
  const retired = /claude-(2|3|sonnet-4-(0|5|2025)|opus-4-(0|1|2025))/;
  assert.deepEqual(files.filter((file) => retired.test(source(`src/${file}`))), []);
});

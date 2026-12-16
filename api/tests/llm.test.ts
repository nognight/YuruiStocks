import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { createLlmClient } from "../src/llm/client.js";

const model = "nvidia/nemotron-3.5-super-vl-120b-a12b";
const messages = [{ role: "user" as const, content: "Analyze this quote" }];

async function mockProvider(t: TestContext, choices: object[][], selected = model) {
  const requests: { body: Record<string, unknown>; auth?: string }[] = [];
  const server = createServer(async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    const body = JSON.parse(data);
    requests.push({ body, auth: req.headers.authorization });
    if (!body.stream) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ choices: [{ message: { content: "Fallback" } }] }));
      return;
    }
    res.setHeader("Content-Type", "text/event-stream");
    for (const batch of choices) res.write(`data: ${JSON.stringify({ choices: batch })}\n\n`);
    res.end("data: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const client = createLlmClient({
    LLM_PROVIDER: "nim",
    LLM_BASE_URL: `http://127.0.0.1:${address.port}/v1`,
    LLM_MODEL: selected,
    NVIDIA_API_KEY: "new-key",
    NIM_API_KEY: "legacy-key"
  });
  return { client, requests };
}

test("Nemotron streams only answer text and supports a complete JSON answer", async t => {
  const { client, requests } = await mockProvider(t, [
    [],
    [{ delta: { reasoning_content: "hidden" } }],
    [{ delta: { content: "Stock" } }],
    [{ delta: { content: " data" }, finish_reason: "stop" }]
  ]);
  const chunks = [];
  for await (const chunk of client.stream(messages)) chunks.push(chunk);
  assert.deepEqual(chunks, ["Stock", " data"]);
  assert.equal(await client.chat(messages), "Stock data");
  assert.equal(requests[0].auth, "Bearer new-key");
  assert.deepEqual(requests[0].body, {
    model, messages, temperature: 1, top_p: 0.95, max_tokens: 16384,
    parallel_tool_calls: true, seed: 42, stream: true,
    chat_template_kwargs: { enable_thinking: true }
  });
});

test("truncated and reasoning-only responses fail", async t => {
  for (const choice of [
    { delta: { content: "partial" } },
    { delta: { reasoning_content: "hidden" }, finish_reason: "stop" }
  ]) {
    const { client } = await mockProvider(t, [[choice]]);
    await assert.rejects(client.chat(messages), /Incomplete model response/);
  }
});

test("custom models keep their original request format", async t => {
  const { client, requests } = await mockProvider(t, [], "custom");
  assert.equal(await client.chat(messages), "Fallback");
  assert.deepEqual(requests[0].body, { model: "custom", messages, temperature: 0.2 });
});

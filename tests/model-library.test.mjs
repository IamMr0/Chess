import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const aliases = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/lib/")) {
      specifier = new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href;
    }
    return nextResolve(specifier, context);
  },
});
const [{ GET }, { POST }] = await Promise.all([
  import("../app/api/models/route.ts"),
  import("../app/api/models/pull/route.ts"),
]).finally(() => aliases.deregister());

const model = "gemma3:1b";
const catalogUrl = "http://chess.test/api/models";
const encoder = new TextEncoder();

function pullRequest(id = model, signal) {
  return new Request(`${catalogUrl}/pull`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: id }),
    signal,
  });
}

function upstreamStream(...chunks) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  }));
}

async function pullEvents(response) {
  return (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
}

test("catalog requests see external installs, removals and Ollama outages", async (t) => {
  let tags = [{ name: "outside-catalog" }];
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.pathname, "/api/tags");
    assert.equal(options.cache, "no-store");
    return tags ? Response.json({ models: tags }) : new Response(null, { status: 503 });
  });
  const readCatalog = async () => {
    const response = await GET(new Request(catalogUrl));
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  };

  const initial = await readCatalog();
  assert.equal(initial.online, true);
  assert.ok(!initial.models.some(({ installed }) => installed));
  assert.ok(!initial.models.some(({ id }) => id === "outside-catalog"));

  tags = [{ model }];
  const installed = await readCatalog();
  assert.equal(installed.models.find(({ id }) => id === model).installed, true);

  tags = [];
  const removed = await readCatalog();
  assert.equal(removed.online, true);
  assert.equal(removed.models.find(({ id }) => id === model).installed, false);

  tags = null;
  const offline = await readCatalog();
  assert.equal(offline.online, false);
  assert.ok(!offline.models.some(({ installed }) => installed));

  tags = [{ name: model }];
  const recovered = await readCatalog();
  assert.equal(recovered.online, true);
  assert.equal(recovered.models.find(({ id }) => id === model).installed, true);
  assert.equal(fetch.mock.callCount(), 5);
});

test("pull only accepts allowlisted models and forwards split progress before verified success", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.pathname === "/api/tags") return Response.json({ models: [{ name: model }] });
    assert.equal(url.pathname, "/api/pull");
    assert.deepEqual(JSON.parse(options.body), { model, stream: true });
    return upstreamStream(
      '{"status":"pulling layer","completed":4,',
      '"total":10}\r\n{"status":"writing manifest"}\n',
      '{"status":"success"}',
    );
  });

  const invalid = await POST(pullRequest("outside-catalog"));
  assert.equal(invalid.status, 400);
  assert.equal(fetch.mock.callCount(), 0);

  const response = await POST(pullRequest());
  assert.match(response.headers.get("content-type"), /application\/x-ndjson/);
  assert.deepEqual(await pullEvents(response), [
    { status: "starting" },
    { status: "pulling layer", completed: 4, total: 10 },
    { status: "writing manifest" },
    { status: "success" },
  ]);
  assert.equal(fetch.mock.callCount(), 2);
});

test("malformed tags are reported as unavailable and a valid catalog recovers", async (t) => {
  let models = [null, { name: model }];
  t.mock.method(globalThis, "fetch", async () => Response.json({ models }));

  const malformed = await GET(new Request(catalogUrl));
  assert.equal((await malformed.json()).online, false);

  models = [{ name: "external:latest" }, { model }];
  const valid = await GET(new Request(catalogUrl));
  const catalog = await valid.json();
  assert.equal(catalog.online, true);
  assert.equal(catalog.models.find(({ id }) => id === model).installed, true);
});

test("incomplete, malformed and unverified pulls emit errors and release the pull slot", async (t) => {
  let progress;
  t.mock.method(globalThis, "fetch", async (url) =>
    url.pathname === "/api/tags" ? Response.json({ models: [] }) : upstreamStream(progress),
  );

  for (const [input, expected] of [
    ['{"status":"pulling layer"}\n', /ended before Ollama confirmed success/],
    ['{"error":"upstream details"}\n', /reported a download error/],
    ["null\n", /invalid download event/],
    ['{"status":"success"}\n', /yet to list the downloaded model/],
  ]) {
    progress = input;
    const response = await POST(pullRequest());
    assert.equal(response.status, 200);
    const events = await pullEvents(response);
    assert.ok(!events.some(({ status }) => status === "success"));
    assert.equal(events.at(-1).status, "error");
    assert.match(events.at(-1).error, expected);
  }
});

test("a paused pull client still receives the terminal result without buffering all progress", async (t) => {
  const checked = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname === "/api/tags") {
      checked.resolve();
      return Response.json({ models: [{ model }] });
    }
    return upstreamStream(...Array.from({ length: 100 }, (_, index) =>
      `{"status":"layer ${index}"}\n`), '{"status":"success"}\n',
    );
  });
  const response = await POST(pullRequest());
  await checked.promise;
  const events = await pullEvents(response);
  assert.equal(events[1].status, "layer 0");
  assert.ok(events.length < 100);
  assert.equal(events.at(-1).status, "success");
});

test("canceling a pull response stops upstream work, unlocks the reader and allows a retry", async (t) => {
  let pullSignal;
  let cancelCount = 0;
  const stalled = new ReadableStream({ cancel() { cancelCount += 1; } });
  let upstream = new Response(stalled);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.pathname === "/api/tags") return Response.json({ models: [{ model }] });
    pullSignal = options.signal;
    return upstream;
  });

  const response = await POST(pullRequest());
  const conflict = await POST(pullRequest());
  assert.equal(conflict.status, 409);
  assert.equal(stalled.locked, true);
  await response.body.cancel();
  assert.equal(pullSignal.aborted, true);
  assert.equal(cancelCount, 1);
  assert.equal(stalled.locked, false);

  upstream = upstreamStream('{"status":"success"}\n');
  const retry = await POST(pullRequest());
  assert.equal((await pullEvents(retry)).at(-1).status, "success");
});

test("request abort during a pull yields interruption and releases the upstream reader", async (t) => {
  const stalled = new ReadableStream();
  t.mock.method(globalThis, "fetch", async () => new Response(stalled));

  const client = new AbortController();
  const response = await POST(pullRequest(model, client.signal));
  assert.equal(stalled.locked, true);
  client.abort();
  const events = await pullEvents(response);
  assert.deepEqual(events.at(-1), {
    status: "error",
    error: "The model download was interrupted. Try again.",
  });
  assert.equal(stalled.locked, false);
});

test("abort while reading a pull request cancels the body before contacting Ollama", async (t) => {
  const reading = Promise.withResolvers();
  const body = new ReadableStream({ pull: () => { reading.resolve(); } }, { highWaterMark: 0 });
  const client = new AbortController();
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected Ollama request"));
  const request = new Request(`${catalogUrl}/pull`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    duplex: "half",
    signal: client.signal,
  });

  const pending = POST(request);
  await reading.promise;
  client.abort();
  const response = await pending;
  assert.equal(response.status, 400);
  assert.match((await pullEvents(response))[0].error, /interrupted/);
  assert.equal(body.locked, false);
  assert.equal(fetch.mock.callCount(), 0);
});

test("invalid UTF-8 cannot produce a successful pull", async (t) => {
  const bytes = new Uint8Array([
    ...encoder.encode('{"status":"pulling '), 0xff,
    ...encoder.encode('layer"}\n{"status":"success"}\n'),
  ]);
  const fetch = t.mock.method(globalThis, "fetch", async (url) =>
    url.pathname === "/api/tags" ? Response.json({ models: [{ model }] }) : new Response(bytes),
  );
  const response = await POST(pullRequest());
  assert.deepEqual((await pullEvents(response)).map(({ status }) => status), ["starting", "error"]);
  assert.equal(fetch.mock.callCount(), 1);
});

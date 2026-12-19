import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const accessToken = "test-forge-access-token-that-is-long-enough-123";
const branch = "forge/projects/blender-demo";
const sourceSha = "a".repeat(40);

function response(data, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}

async function callCloud(args, fetchMock) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchMock;
  try {
    const result = await worker.fetch(new Request(
      "https://forge-os-remote-mcp.majsjsj.workers.dev/mcp",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "forge_cloud_run", arguments: args }
        })
      }
    ), { FORGE_ACCESS_TOKEN: accessToken, GITHUB_TOKEN: "mock-github-token" });
    const payload = await result.json();
    const raw = payload.result?.content?.[0]?.text || "";
    let value = raw;
    try { value = raw ? JSON.parse(raw) : null; } catch {}
    return { payload, value };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function mockGitHub(calls) {
  return async (input, options = {}) => {
    const url = new URL(input);
    const path = url.pathname.split("/repos/majsjsj/FORGE-OS/")[1];
    const method = options.method || "GET";
    calls.push({ path, method, body: options.body ? JSON.parse(options.body) : null });
    if (path === `git/ref/heads/${branch}` && method === "GET")
      return response({ object: { sha: sourceSha } });
    if (path === "actions/workflows/forge-cloud-session.yml/dispatches" && method === "POST")
      return response(null, 204);
    assert.fail(`Unexpected GitHub request: ${method} ${path}`);
  };
}

test("Blender cloud dispatch selects the pinned official LTS runtime", async () => {
  const calls = [];
  const result = await callCloud({
    branch,
    project_path: "workspace/blender-demo",
    runtime: "blender",
    command: '"$BLENDER_BIN" --background --python blender/build.py',
    save_changes: true,
    confirm: true
  }, mockGitHub(calls));

  assert.equal(result.payload.result.isError, false);
  assert.equal(result.value.accepted, true);
  assert.equal(result.value.runtime, "blender");
  assert.equal(result.value.command_timeout_seconds, 1200);
  assert.equal(result.value.save_changes, true);

  const dispatch = calls.find(call => call.path === "actions/workflows/forge-cloud-session.yml/dispatches");
  assert.ok(dispatch);
  assert.equal(dispatch.body.ref, branch);
  assert.equal(dispatch.body.inputs.runtime, "blender");
  assert.equal(dispatch.body.inputs.project_branch, branch);
  assert.equal(dispatch.body.inputs.save_changes, "true");
});

test("standard cloud dispatch remains the backward-compatible default", async () => {
  const calls = [];
  const result = await callCloud({
    branch,
    project_path: "workspace/blender-demo",
    command: "python --version",
    confirm: true
  }, mockGitHub(calls));

  assert.equal(result.payload.result.isError, false);
  assert.equal(result.value.runtime, "standard");
  assert.equal(result.value.command_timeout_seconds, 600);
  const dispatch = calls.find(call => call.path === "actions/workflows/forge-cloud-session.yml/dispatches");
  assert.equal(dispatch.body.inputs.runtime, "standard");
});

test("unsupported runtime is rejected before any GitHub request", async () => {
  let requests = 0;
  const result = await callCloud({
    branch,
    project_path: "workspace/blender-demo",
    runtime: "gpu-desktop",
    command: "true",
    confirm: true
  }, async () => {
    requests += 1;
    return response({});
  });

  assert.equal(result.payload.result.isError, true);
  assert.match(result.payload.result.content[0].text, /runtime must be standard or blender/);
  assert.equal(requests, 0);
});

test("cloud execution still requires explicit confirmation", async () => {
  let requests = 0;
  const result = await callCloud({
    branch,
    project_path: "workspace/blender-demo",
    runtime: "blender",
    command: "true",
    confirm: false
  }, async () => {
    requests += 1;
    return response({});
  });

  assert.equal(result.payload.result.isError, true);
  assert.match(result.payload.result.content[0].text, /confirm=true/);
  assert.equal(requests, 0);
});

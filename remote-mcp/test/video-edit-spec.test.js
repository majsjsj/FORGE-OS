import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

test("remote MCP advertises Claude's video edit decision handoff tools", async () => {
  const token = "x".repeat(40);
  const response = await worker.fetch(new Request(
    "https://forge-os-remote-mcp.majsjsj.workers.dev/mcp",
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    }
  ), { FORGE_ACCESS_TOKEN: token, GITHUB_TOKEN: "test-token" });

  assert.equal(response.status, 200);
  const payload = await response.json();
  const tools = payload.result.tools;
  const read = tools.find(tool => tool.name === "forge_video_edit_spec_read");
  const save = tools.find(tool => tool.name === "forge_video_edit_spec_save");
  assert.ok(read, "read tool should be advertised");
  assert.ok(save, "save tool should be advertised");
  assert.deepEqual(save.inputSchema.required, ["project_path", "branch", "edit_spec", "confirm"]);
});

import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const ACCESS = "test-forge-viral-radar-access-token-0123456789";
const CHANNEL_ID = "UC1234567890123456789012";
const VIDEO_ID = "AaBbCcDdEe1";
const OTHER_VIDEO_ID = "ZzYyXxWwVv2";

function video(id, title, publishedAt) {
  return {
    id,
    snippet: {
      title,
      description: "A public example description.",
      channelId: CHANNEL_ID,
      channelTitle: "Tiny Lab",
      publishedAt,
      thumbnails: { high: { url: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" } }
    },
    statistics: { viewCount: id === VIDEO_ID ? "180000" : "2400", likeCount: "9200", commentCount: "840" },
    contentDetails: { duration: "PT3M12S" }
  };
}

function fakeFetch() {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async input => {
    const url = new URL(input);
    calls.push(url);
    if (url.hostname === "www.googleapis.com") {
      const resource = url.pathname.split("/").pop();
      if (resource === "search") {
        const videoId = url.searchParams.has("channelId") ? OTHER_VIDEO_ID : VIDEO_ID;
        return Response.json({ items: [{ id: { videoId }, snippet: { title: "Search result" } }] });
      }
      if (resource === "videos") {
        const ids = (url.searchParams.get("id") || "").split(",").filter(Boolean);
        return Response.json({ items: ids.map(id => video(id, id === VIDEO_ID ? "The breakout experiment" : "A recent upload",
          new Date(Date.now() - (id === VIDEO_ID ? 4 : 72) * 3600000).toISOString())) });
      }
      if (resource === "channels") {
        return Response.json({ items: [{
          id: CHANNEL_ID,
          snippet: { title: "Tiny Lab", description: "A small experimental science channel.", publishedAt: "2024-01-01T00:00:00Z", customUrl: "@tinylab" },
          statistics: { subscriberCount: "1500", viewCount: "300000", videoCount: "30", hiddenSubscriberCount: false }
        }] });
      }
      throw new Error("Unexpected YouTube API resource " + resource);
    }
    if (url.hostname === "i.ytimg.com") {
      return new Response(new Uint8Array([255, 216, 255, 217]), { headers: { "content-type": "image/jpeg" } });
    }
    throw new Error("Unexpected network request " + url.href);
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

async function callTool(name, args, extraEnv = {}) {
  const response = await worker.fetch(new Request("https://forge-os-remote-mcp.majsjsj.workers.dev/mcp", {
    method: "POST",
    headers: { authorization: "Bearer " + ACCESS, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
  }), { FORGE_ACCESS_TOKEN: ACCESS, YOUTUBE_API_KEY: "test-youtube-api-key-1234567890", ...extraEnv });
  return response.json();
}

test("Viral Radar search enriches public video and channel metrics", async () => {
  const mock = fakeFetch();
  try {
    const payload = await callTool("forge_viral_radar_search", {
      q: "science experiment", language: "en", published_within_hours: 72, max_results: 10
    });
    assert.equal(payload.result.isError, false);
    const result = JSON.parse(payload.result.content[0].text);
    assert.equal(result.results_count, 1);
    assert.equal(result.results[0].video_id, VIDEO_ID);
    assert.equal(result.results[0].channel.title, "Tiny Lab");
    assert.equal(result.search_requests_used, 1);
    assert.ok(result.results[0].breakout_score >= 0 && result.results[0].breakout_score <= 100);
    assert.equal(mock.calls.filter(url => url.pathname.endsWith("/search")).length, 1);
  } finally { mock.restore(); }
});

test("Viral Radar analysis returns channel comparison and thumbnail image content", async () => {
  const mock = fakeFetch();
  try {
    const payload = await callTool("forge_viral_video_analyze", {
      video_id: VIDEO_ID, transcript: "A user-supplied transcript.", frame_notes: "Fast cuts and a macro science shot."
    });
    assert.equal(payload.result.isError, false);
    const textBlock = payload.result.content.find(item => item.type === "text");
    const report = JSON.parse(textBlock.text);
    assert.equal(report.video.video_id, VIDEO_ID);
    assert.equal(report.user_supplied_transcript, "A user-supplied transcript.");
    assert.equal(report.user_supplied_frame_notes, "Fast cuts and a macro science shot.");
    assert.equal(report.recent_channel_uploads.length, 1);
    assert.ok(payload.result.content.some(item => item.type === "image" && item.mimeType === "image/jpeg"));
  } finally { mock.restore(); }
});

test("Viral Radar tools clearly report a missing Worker API secret", async () => {
  const payload = await callTool("forge_viral_radar_search", { q: "science", language: "en" }, { YOUTUBE_API_KEY: undefined });
  assert.equal(payload.result.isError, true);
  assert.match(payload.result.content[0].text, /YOUTUBE_API_KEY/);
});


test("forge_health reports YouTube configuration without returning the key", async () => {
  const payload = await callTool("forge_health", {});
  assert.equal(payload.result.isError, false);
  const result = JSON.parse(payload.result.content[0].text);
  assert.equal(result.youtube_api_configured, true);
  assert.equal(JSON.stringify(result).includes("test-youtube-api-key-1234567890"), false);
});

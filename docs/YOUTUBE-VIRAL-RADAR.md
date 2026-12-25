# FORGE Viral Radar

FORGE Viral Radar is a YouTube public-data discovery and analysis workspace at `studio/viral-radar/`. It is designed to find recently published videos that perform unusually well relative to channel size, especially first uploads and small/new channels, in Arabic and English.

## What is included

- Recent-video discovery by keyword, niche, language, upload age, country/market, and sort order.
- Public video and channel enrichment: views, likes/comments where public, publication date, duration, channel subscribers, video count, channel age, and thumbnails.
- A heuristic Breakout Score (0–100) that combines lifetime average views/hour, views/subscribers, public engagement, freshness, and new/first-upload signals.
- Local view-count snapshots in the current browser. A repeat scan can estimate observed views/hour between snapshots. Snapshot data does not sync across devices.
- Video/channel analysis packets that can be copied into Claude.
- MCP tools for Claude: `forge_viral_radar_search`, `forge_viral_video_analyze`, and `forge_viral_channel_analyze`. Video/channel analysis tools can return up to three YouTube thumbnail images as MCP image content.

## Browser setup

1. Open `https://majsjsj.github.io/FORGE-OS/studio/viral-radar/`.
2. In Google Cloud Console, create a project and enable **YouTube Data API v3**.
3. Create a browser API key. Restrict it to HTTP referrers:
   - `https://majsjsj.github.io/*`
4. Under API restrictions, allow only **YouTube Data API v3**.
5. Paste this restricted browser key into Viral Radar > API Settings. It is stored only in this browser's local storage and calls Google directly.

Do not use an unrestricted server key in the browser. A separate key is recommended for the Worker.

## Claude / MCP setup

Create a second Google API key restricted to **YouTube Data API v3** (API restriction only; do not apply the GitHub Pages HTTP-referrer restriction to a server-side key). In the Cloudflare dashboard:

1. Open Workers & Pages > `forge-os-remote-mcp`.
2. Open Settings > Variables and Secrets.
3. Add a **Secret** named exactly `YOUTUBE_API_KEY`.
4. Paste the server-side Google API key and Deploy the Worker.

Then ask Claude to call `forge_health` and confirm `youtube_api_configured: true`. The three Viral Radar tools will then be available to Claude.

Important: FORGE's GitHub Actions deploy workflow also uploads `GITHUB_TOKEN` from the GitHub Actions repository secret `FORGE_GITHUB_TOKEN`. Updating only the Cloudflare dashboard value can be overwritten by the next deploy; if GitHub API requests return 401, update the GitHub Actions secret as well. Do not put either key in repository source.

## Scoring and interpretation

The score is a discovery heuristic, not a YouTube metric and not a probability of virality. On a first scan, views/hour is the lifetime average since publication. It is not a measured last-hour or last-day growth rate. After the same video is scanned again in the same browser, the UI can calculate a view-count delta between local snapshots.

New-channel and first-upload flags are inferred from public channel creation date and public video count. A channel can hide or round subscriber counts, so ratios can be approximate.

## API limits and data access

The public YouTube Data API does not provide a complete crawl of every YouTube channel/video. The radar searches indexed public videos matching the selected query, date window, language, and region. A bilingual scan uses two `search.list` calls. Google currently documents a separate daily quota bucket for `search.list` and a default allowance of 100 search calls/day, while details endpoints use a different quota bucket. Check the project's live quota in Google Cloud Console; do not assume an unlimited feed.

The public Data API does not expose arbitrary video transcripts, original frame-by-frame footage, impressions, CTR, audience retention, traffic sources, or private YouTube Studio analytics. The MCP analyzer includes public thumbnail images; Claude needs user-provided captions/transcript and representative screenshots or an authorized source clip for deeper script/frame analysis. Channel-owner analytics require OAuth consent from that channel owner.

## Privacy and storage

The browser API key is stored in local storage on the current browser only. Clear it in API Settings to remove it from this device. View-count history is also stored locally and is not uploaded. The Worker API key is stored as an encrypted Cloudflare Secret, never in GitHub source files.

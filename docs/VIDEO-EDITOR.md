# FORGE-OS Video Editor

The pipeline separates creative decisions from deterministic rendering.

- **Claude / director:** inspects source evidence, selects exactly one coherent moment, and authors the edit specification.
- **FORGE video engine:** validates timestamps and renders that single clip with FFmpeg.
- **MCP:** exposes inspect/render tools. Rendering is approval-gated.

## MCP integration

The remote FORGE MCP exposes `forge_video_edit_spec_save` and `forge_video_edit_spec_read` to persist and retrieve Claude's single-clip decision on an isolated project branch. It also exposes `forge_video_render_cloud`, which dispatches the trusted-main-branch GitHub Actions video runner. The local stdio MCP exposes `forge_video_inspect`, `forge_video_get_frame`, and `forge_video_render` for local FFmpeg processing.

## Local MCP setup

Install FFmpeg and the optional Python video extra:

```bash
pip install -e ".[video]"
```

The configured MCP workspace must contain the source video. Tools:

- `forge_video_inspect`: ffprobe metadata, timestamped keyframes and optional faster-whisper transcript.
- `forge_video_get_frame`: return an extracted keyframe as an MCP image for Claude's visual inspection.
- `forge_video_render`: render exactly one clip; requires `approved=true` after review.

Example decision:

```json
{
  "start_sec": 656, "end_sec": 681, "aspect_ratio": "9:16",
  "hook_text": "THIS WAS NOT SUPPOSED TO HAPPEN",
  "captions": [{"text":"Watch what happens...", "start_sec":0, "end_sec":2.5}],
  "music_relative_path": null, "music_volume": 0.12,
  "sound_effects": [], "fade_in_sec": 0.12, "fade_out_sec": 0.25
}
```

Caption times are relative to the selected clip. The renderer never chooses a moment or fabricates AI judgments. It executes Claude's validated decision. Existing output files are not overwritten. It scales/crops to the selected aspect ratio, applies a short opening hook, burns supplied captions, optionally mixes a local music bed and timed sound effects, adds short fades, and normalizes mixed audio. It does not yet synthesize sound effects or provide a frame-accurate multitrack GUI.

## Verification

The unit suite rejects invalid timestamps, unsupported aspect ratios, oversized clips, malformed audio effects, and non-finite numeric values (NaN/Infinity). CI installs FFmpeg and runs a real synthetic-video integration test that renders one 2-second vertical clip and verifies its dimensions, duration, and audio stream. This validates the local renderer in CI; it does not validate a user's source video, remote Worker deployment, or cloud rendering.

## Cloud rendering setup

The cloud runner uses a GitHub-hosted Ubuntu runner for FFmpeg and Cloudflare R2 for media bytes. It does not use GitHub repository contents, GitHub artifacts, or the existing 16 MiB asset-sync route for source/output videos.

Before the cloud tool can run, an owner must configure these repository Actions secrets:

- `FORGE_R2_ACCOUNT_ID`
- `FORGE_R2_ACCESS_KEY_ID`
- `FORGE_R2_SECRET_ACCESS_KEY`
- `FORGE_R2_BUCKET`

The R2 token should be scoped to the single media bucket with object read/write permissions only. The runner rejects object keys containing traversal or hidden path segments, caps source videos at 4 GiB, renders one clip, uploads MP4, and checks the uploaded object size. The workflow checks out trusted `main` code, never the user project branch, so untrusted branch code is not executed with R2 credentials.

Workflow: `.github/workflows/forge-video-render.yml`. Remote MCP dispatch: `forge_video_render_cloud`. The project must already contain `edit-spec.json` on an isolated `forge/projects/` branch. Source videos must use `video-input/`, rendered outputs must use a new key under `video-output/`, and optional music/SFX paths in the edit spec must use `video-assets/`. The runner refuses an output key that already exists.

This workflow is code-complete but cannot be exercised until the PR is merged, the Remote MCP Worker is deployed with GitHub Actions write permission, and the four R2 secrets are configured. It does not currently fetch Google Drive files. The Google Drive connector was not available in this ChatGPT workspace, so Drive-to-R2 ingestion remains a separate integration step. Do not put media in Git history.

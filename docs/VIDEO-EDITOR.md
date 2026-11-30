# FORGE-OS Video Editor

The pipeline separates creative decisions from deterministic rendering.

- **Claude / director:** inspects source evidence, selects exactly one coherent moment, and authors the edit specification.
- **FORGE video engine:** validates timestamps and renders that single clip with FFmpeg.
- **MCP:** exposes inspect/render tools. Rendering is approval-gated.

## MCP integration

The remote FORGE MCP exposes `forge_video_edit_spec_save` and `forge_video_edit_spec_read`. Claude uses these to persist and retrieve its single-clip decision on an isolated project branch. The local stdio MCP exposes `forge_video_inspect` and `forge_video_render` for actual FFmpeg inspection and rendering where the MCP host can access the media files. The remote Cloudflare Worker itself does not execute FFmpeg.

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

## Cloud boundary

The existing remote Cloudflare Worker cannot run FFmpeg. These tools are local stdio MCP tools and require the MCP host to access the workspace and FFmpeg. Remote cloud rendering is not implemented by this PR. It requires a separately deployed media runner, a secure large-file transfer path from R2/Drive, a result-upload path back to external storage, and credentials/bindings configured by the owner. The existing 16 MiB OIDC build-time asset sync is not a video transport and must not be used for large source media. Do not commit source/output videos to Git history. The existing R2 binding is optional and must be configured separately.

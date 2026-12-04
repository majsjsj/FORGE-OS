# VOX Production Plan Contract — Version 1

Save the approved plan at `workspace/<project>/vox/production-plan.json`.

~~~json
{
  "version": 1,
  "title": "A clear film title",
  "duration": 60,
  "fps": 30,
  "aspectRatio": "16:9",
  "scenes": [],
  "clips": [],
  "voiceSegments": [],
  "motionGraphics": { "scenes": [] },
  "voxProject": {
    "format": "forge-vox-v2",
    "project": "Project name",
    "scenes": []
  }
}
~~~

## Top-level fields
- `duration`: total runtime in seconds.
- `fps`: 24, 25, 30, 50, or 60.
- `aspectRatio`: 16:9, 9:16, 1:1, or 4:5.
- `scenes`: 1–240 scene cards; durations must sum to total runtime within 0.1 seconds.
- `clips`: 1–2000 timeline clips.
- `voiceSegments`: timed narration metadata, not audio files.
- `motionGraphics.scenes`: scenes compatible with the Motion Graphics editor.
- `voxProject.scenes`: scenes compatible with standalone VOX.

## Required scene card
Each scene needs: `id`, `title`, `duration`, `sceneIntent`, `shotType`, `cameraMove`, `visualType`, `lighting`, and `transition`.

Recommended: `narration`, `onScreenText`, `composition`, `animation`, `graphics`, `illustrationPrompt`, `soundCue`, `sourceRefs`, `continuityNote`, `environment`, `props`, and `voiceSegmentId`.

## Timeline clip contract
Allowed tracks are exactly: `video`, `narration`, `music`, `sfx`, `captions`, `graphics`.

Every clip needs `type`, `start` (timeline seconds), `in` (source seconds), and `out` (source seconds, greater than in). A clip must end within the declared runtime. `name` is recommended. `text` is used by graphics / captions overlays. `assetId` is allowed only when it matches an actual imported media asset. Optional: `volume`, `fadeIn`, `fadeOut`.

## Motion Graphics scene
Supported fields: `id`, `title`, `subtitle`, `metric`, `label`, `data`, `copy`, `style`, `chart`, `camera`, `duration`, `accent`, `transition`, `transitionDuration`, `transitionEasing`.

## Standalone VOX scene
Use `voxProject.format="forge-vox-v2"`. Fields: `headline`, `visualSubject`, `narration`, `metric`, `metricLabel`, `values`, `visual`, `camera`, `source`, `duration`, and `accent`.

Visual modes: `chart`, `map`, `quote`, `comparison`, `timeline`, `infographic`, `diagram`, `illustration`, and `kinetic`.

## Honesty boundary
Validation checks structure, timing, allowed clip types, bounded content, and obvious credentials. It cannot establish factual truth or whether media IDs / files actually exist. Never invent media assets. A plan is a blueprint, not a rendered film.

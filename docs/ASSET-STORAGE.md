# FORGE external asset storage

FORGE can keep binary assets outside Git history using an optional Cloudflare R2 bucket. This is opt-in: the repository does not create a bucket, enable billing, or configure a paid Cloudflare service automatically.

## Configure the optional binding

1. In Cloudflare Dashboard, create an R2 bucket (for example, `forge-os-assets`). Review the account's current R2 free allowance, storage, operation, and egress terms before use; usage beyond any free allowance may be billable.
2. Open **Workers & Pages → forge-os-remote-mcp → Settings → Bindings**.
3. Add an **R2 bucket** binding with variable name exactly `FORGE_ASSETS_BUCKET` and select the bucket.
4. Save and redeploy the Worker if the dashboard requests it. No bucket credentials or R2 API keys are placed in GitHub.
5. Reload the FORGE-OS Claude connector so it refreshes the MCP tool list.

If the binding is absent, the asset tools return a clear configuration error and do not silently fall back to GitHub.

## Studio asset library handoff

The Project Workspace now exposes controls to list the external R2 library, prepare a single-file upload request, request a temporary download URL, and import up to 20 selected objects into the Git project. These controls copy a scoped instruction for Claude; they do not upload bytes from the browser and do not prove that the Worker binding is configured. Claude must invoke the matching MCP tool and report the actual result. The UI explicitly warns that R2 is optional and requires the owner-configured binding and signing secret.

The upload handoff directs Claude to use the single-request upload for files up to 32 MiB and resumable multipart upload for larger files, retaining each part ETag and aborting an incomplete upload if completion fails. The library list supports the opaque R2 cursor so the caller can continue through every page rather than silently treating the first 1,000 objects as the full inventory. The list remains read-only; imports are a separate explicit action and create a Git commit plus SHA-256 manifest entries.

## Asset tools

- `forge_asset_upload`: upload one base64-encoded binary file to the selected project's external asset namespace. Requires `confirm=true`; maximum decoded size is 32 MiB per call.
- `forge_asset_multipart_start`: create a resumable R2 multipart upload and return an `upload_id`.
- `forge_asset_multipart_part`: upload one part (up to 10 MiB decoded) and return its `etag`. Use sequential part numbers starting at 1. Set `is_last_part=true` only on the final part. R2 requires every non-final part to be at least 5 MiB; use 8 MiB parts for a safe default and a smaller final part if needed.
- `forge_asset_multipart_complete`: finalize the object using the exact ordered part-number/etag pairs returned by the part tool.
- `forge_asset_multipart_abort`: explicitly discard an incomplete upload.
- `forge_asset_list`: list up to 1,000 objects per page for a project; pass the returned opaque cursor to continue when more remain.
- `forge_asset_download_url`: create an HMAC-signed, read-only URL that expires after one hour.
- `forge_asset_import`: explicitly copy one selected R2 asset into the matching `workspace/` path on the isolated project branch. Requires `confirm=true`, refuses to overwrite existing files, and supports up to 16 MiB per imported file. After import, the asset is part of the Git project and can be included in the next explicitly requested build. The tool also records its SHA-256 in `forge-assets-manifest.json` for pre-build verification.
- `forge_asset_import_batch`: explicitly stage 1–20 selected R2 assets into one atomic Git commit on the isolated project branch. Each file is limited to 16 MiB and the total batch to 24 MiB. It validates every destination before creating the commit, rejects duplicate paths and existing project files, and never overwrites. It also creates or updates `forge-assets-manifest.json` with each imported file's relative path, byte size, content type, and SHA-256 digest. Requires `confirm=true`.
- `forge_asset_delete`: explicitly delete one object; requires `confirm=true`.

Objects are namespaced by isolated project branch and project path. They are not committed to GitHub, included in repository clones, or stored as GitHub Actions artifacts. The signed download endpoint streams the object from R2 and does not expose the bucket publicly. URLs are bearer links: anyone who receives one can download that asset until it expires, so do not post them publicly.

## Important current boundary

External storage remains an optional independent asset store; builds do not automatically synchronize R2 objects. GitHub Actions runners have no direct access to the Worker’s R2 binding; an explicitly enabled OIDC sync job can request short-lived, per-object download URLs for a bounded list of selected paths. To include uploaded assets in a build, either explicitly import them into the selected isolated project branch with `forge_asset_import` / `forge_asset_import_batch`, or use the optional OIDC `sync_assets` workflow input to stage exact selected paths for that one build. The OIDC route does not commit the downloaded bytes to Git; it transfers them through a one-day Actions artifact into the temporary build workspace. A successful upload alone does not make an asset available inside an APK/AAB/Web build. Batch staging is a deliberate pre-build step, not an automatic background sync.

### Optional GitHub Actions OIDC sync

The on-demand workflow supports `sync_assets` (default `false`) and a newline-separated `asset_paths` list. Dispatch the workflow from `main`, set `project_branch` to the target isolated `forge/projects/...` branch, and select only the exact R2 object paths needed for that run. The dedicated `sync-assets` job has the only `id-token: write` permission and does not check out or execute project code. The Worker verifies the RS256 GitHub OIDC signature, issuer, audience, repository, `workflow_dispatch` event, `main` ref, exact workflow identity, and matching active run before issuing per-object download URLs that expire after five minutes. Only requested paths are returned; limits are 20 files, 16 MiB per file, and 24 MiB total. The sync job verifies each download SHA-256 and transfers the staged files as a one-day GitHub Actions artifact. The selected engine job refuses to overwrite existing project files, merges new entries into the project manifest, and runs the normal pre-build verifier. No permanent R2 credentials are exposed to the runner. This does not create a bucket, enable billing, or start a build by itself. Keep `sync_assets=false` unless the user explicitly selects assets for that run.

The single-request upload API accepts up to 32 MiB per file per call. Larger files can use R2 multipart uploads: start once, upload sequential parts, then complete with the returned etags. Keep the `upload_id` and etags until completion; if an upload is no longer needed, call the abort tool. Incomplete multipart uploads may remain billable until aborted or removed by an owner-configured R2 lifecycle rule. The implementation does not yet provide automatic deduplication, automatic lifecycle cleanup, per-user quotas, or multi-tenant isolation. The Worker remains a single-owner service. Monitor R2 usage in Cloudflare and delete unused objects deliberately.


## Recommended pre-build asset staging

1. Confirm that the optional `FORGE_ASSETS_BUCKET` binding is configured; if it is absent, keep assets in the local browser library or project repository instead.
2. Call `forge_asset_list` for the exact project branch and directory, and inspect the returned paths and sizes. Follow the returned cursor if the listing is truncated.
3. Select only the files needed by the project. Use `forge_asset_import_batch` for up to 20 files / 24 MiB total, or the single-file import for a file up to 16 MiB. Confirm the destination paths and that no existing project file will be overwritten.
4. Verify the new commit and inspect the project files. Only then, if the user separately requests it, dispatch the required engine build.

The batch operation validates all selected objects and destinations before committing. It creates one Git tree and one commit for the whole batch, including the updated integrity manifest; if validation or object retrieval fails, the project branch is not advanced. When a later engine workflow checks out the project, a shared pre-build step verifies every manifest path, size, and SHA-256 before tests or packaging. Projects without a FORGE asset manifest are unaffected. Unreferenced Git blobs may exist if GitHub accepts some blob uploads but a later API operation fails; they are not reachable from the project branch. The operation does not create an R2 bucket, change billing, start a build, or delete the source R2 objects.


## Character Studio inspection tools

Generated Godot and Unity projects now include native character inspection utilities and a `FORGE-CHARACTER-STUDIO.md` guide.

- Godot: select the character root in the Scene tree and run `scripts/editor/forge_character_studio.gd` from the Script editor. It inventories Skeleton3D bone names, AnimationPlayer clip names and Bone2D nodes.
- Unity: select one or more character roots and run `FORGE > Characters > Inspect Selected Character`. It inventories Animator/Avatar validity and humanoid classification, animation clips, SkinnedMeshRenderer mesh/bone references, and commonly used 2D animation component names without a compile-time dependency on the optional 2D Animation package.
- Both tools write `FORGE-CHARACTER-INSPECTION.json` as an inspection snapshot. They do not edit source models, generate rigs, retarget animation, modify skin weights or certify deformation quality. Missing controller, mesh, avatar or bone references are reported as warnings where detectable.

## Scene and Prefab production tools

Every generated native Godot and Unity project now includes an engine-native scene workflow and a `FORGE-SCENE-PIPELINE.md` guide.

- Godot includes `scripts/editor/forge_scene_tools.gd`, an EditorScript that creates a uniquely named starter Node2D scene under `scenes/generated`, opens it in the editor, and refreshes `FORGE-SCENE-CATALOG.json` with discovered `.tscn` files and their text-declared `res://` resource references. Run it deliberately from the Godot Script editor; it does not run during project generation.
- Unity includes `Assets/Editor/ForgeSceneTools.cs` with menu commands to create a new scene under `Assets/Scenes/Generated` and to catalog scenes, prefabs, GUIDs, enabled Build Settings scenes and AssetDatabase dependencies. New scenes are deliberately not added to Build Settings automatically.
- Both catalog workflows are explicit editor actions. They do not overwrite existing scene files; Unity uses a unique asset path and Godot increments the scene name when a file already exists.

The catalog is an inventory aid, not a full semantic validator. Unity dependency lists are AssetDatabase-derived; Godot references are extracted from text-based scene resources. Neither guarantees that scripts, dynamically loaded assets, serialized object links, lighting, navigation, animation, or runtime scene transitions are correct. Open and inspect the scene in its engine before release.

## Read-only asset intelligence audit

Every generated Godot and Unity starter now includes `tools/forge_asset_intelligence.py` and a VS Code task named **FORGE: Audit Asset References and Duplicates**. It scans text-based scene/resource references and Unity GUID metadata, reports missing resource paths or GUIDs, lists assets not found in scanned scene/resource references as *possibly unused*, and groups byte-identical assets by SHA-256. It writes `FORGE-ASSET-AUDIT.json` at the project root.

The audit is deliberately read-only. It never deletes, moves or rewrites assets. Its reference scan is heuristic: runtime-generated paths, plugin-managed dependencies, dynamically loaded resources and non-text formats may be missed. A "possibly unused" result is not proof that an asset is safe to remove; duplicate bytes do not prove that two assets are interchangeable. Review every finding in the target engine before making changes. Python 3.9 or newer is required for this optional task.

## Materials and character production metadata

Every generated native game starter now includes an engine-specific material helper. Godot receives a `ForgeMaterialFactory` for creating a StandardMaterial3D from albedo/normal textures and safely applying it to a mesh surface. Unity receives a FORGE editor command to create a Lit/Standard material from a selected Texture2D and optionally assign it to the selected Renderer. These are authoring helpers; they do not automatically infer PBR channel packing, shader graphs, UV layouts or platform-specific shader compatibility.

The starter also includes `FORGE-CHARACTERS.json` and a character/rig workflow covering model import, skeleton inspection, skin-weight validation, retargeting, animation state mapping, root-motion policy and LOD references. This is production metadata and a review checklist, not a generated character model, skeleton, rig, animation set or verified engine import. Populate entries only after inspecting the actual assets in the engine.

## Native Godot and Unity asset catalog

New Godot 2D/3D and Unity 2D/3D starter archives include a project-scoped asset catalog, an `ASSET-RIGHTS.json` template, recommended asset folder conventions, and an engine-native SHA-256 verifier for `forge-assets-manifest.json`. The generated VS Code task list includes a manual asset-integrity verification task for each engine. These tasks are available to the developer but are not run during ZIP generation.

The native verifier checks the manifest format, safe relative paths, duplicate entries, file existence, byte sizes and SHA-256 digests. It does not certify licensing, ownership, malware safety, engine import compatibility, visual quality or runtime behavior. The starter's rights file intentionally contains no invented asset claims; empty asset lists do not prove that no third-party assets are present. Engine verification remains unrun until the project is opened and the task is explicitly executed in the corresponding installed engine.

## Asset integrity verification in builds

Assets staged with `forge_asset_import_batch` are recorded in `workspace/<project>/forge-assets-manifest.json`. The manifest is scoped to the exact isolated branch and project path. Each selected engine job (Web, Flutter, Godot, Unity) runs the shared `verify-forge-assets` action immediately after checkout. If the manifest exists, the action rejects unsafe paths, missing files, symlinks, size mismatches, duplicate entries, branch/project mismatches, and SHA-256 mismatches before engine setup or project execution. If no manifest exists, the step exits successfully without changing the project. This is an integrity check, not a digital signature or malware scan. Single-file `forge_asset_import` now adds entries to this manifest. The optional OIDC workflow sync also writes manifest entries and verifies them before engine execution.


## Animation and Cinematic Director audit

Generated Godot and Unity native starters include a read-only Animation and Cinematic Director audit plus `FORGE-ANIMATION-CINEMATIC-DIRECTOR.md`.

- Godot: select scene/character roots and run `scripts/editor/forge_animation_cinematic_audit.gd`. It inventories AnimationPlayer clips, AnimationTree state-machine states/transitions, root-motion track configuration and Camera2D/Camera3D properties.
- Unity: select roots and run `FORGE > Animation and Cinematics > Audit Selected Roots`. It inventories editable AnimatorController states/transitions/parameters, Animator root-motion flags and child Camera components.
- Both write `FORGE-ANIMATION-CINEMATIC-AUDIT.json` and flag missing conventional states (idle, walk, run, jump, attack, hit, death).

This is a read-only audit scaffold, not an animation or cinematic generator. Conventional state names can produce false positives for projects with custom naming. Unity controllers that are not editable AnimatorController assets are not expanded. The audit cannot establish transition reachability, animation quality, correct root-motion extraction, camera composition or runtime behavior. It does not create animation clips, rigs, blend trees, Cinemachine setups, Timeline sequences or camera shake. Validate playback and cinematic timing manually in the engine.


## Editable animation production and camera rigs

Generated native projects now include a separate authoring scaffold in addition to the read-only animation audit.

- Godot: `scripts/editor/forge_animation_production_setup.gd` creates seven named empty Animation resources, an AnimationPlayer, an AnimationTree and an AnimationNodeStateMachine with cross-fade transitions. `scripts/animation/forge_animation_driver.gd` exposes locomotion/action methods. Camera helpers are provided for both Camera2D and Camera3D.
- Unity: `FORGE > Animation and Cinematics > Create Production Controller` creates an AnimatorController with Speed/Grounded/Attack/Hit/Death parameters, a 1D locomotion BlendTree, action states and transitions, then assigns it to the selected character Animator. `ForgeAnimationDriver.cs` exposes methods to update locomotion and trigger actions. `ForgeCameraRig.cs` provides smoothed target follow, look-ahead and trauma-based shake.

These tools create editable graph/controller scaffolding and empty placeholder clips only. They do not synthesize animation keyframes, skeletal performances, facial animation, motion capture, root-motion curves, Cinemachine rigs or Timeline cinematics. Replace placeholders with original or appropriately licensed animation assets and verify graph behavior, blend quality, root motion and camera composition in the actual engine. No engine import, compilation, tests or builds are claimed.


## Cinematic timeline and facial blend-shape helpers

Native game templates now also include `ForgeCinematicDirector` for Godot and Unity. It consumes an ordered cue list with `marker`, `camera_cut`, and `camera_move` cue types; camera moves interpolate position and rotation. Cue start/finish notifications let gameplay, audio and VFX systems subscribe without hard dependencies. Godot uses NodePaths for camera/target references; Unity uses Transform references. `ForgeFacialBlendshapeDriver` in each engine provides named blend-shape weight control and reset methods for meshes that already contain authored blend shapes.

These are lightweight sequencer and facial-control foundations, not a replacement for Unity Timeline/Cinemachine or Godot's full animation authoring workflow. They do not generate facial geometry, lip-sync, motion capture, retargeted clips, skeleton rigs or IK solutions. Retargeting, two-bone IK, foot locking, pole vectors, camera collision and cinematic audio mixing remain engine-specific production/QA gates. Engine compilation and runtime verification are still not_run until final QA.


## Character IK, foot placement, retarget profiles and visemes

Native game templates now include analytic two-bone IK helpers (`ForgeTwoBoneIK`), ground-raycast foot placement (`ForgeFootPlacement`) and a viseme input driver (`ForgeVisemeDriver`) for Godot and Unity. The IK solver requires correctly assigned upper/lower/end-effector joints, target and pole; foot placement requires configured ray origins and collision masks. `FORGE-RETARGET-PROFILE.json` provides a source/target bone map and validation gates for hierarchy, rest pose, scale, twist and root motion.

These are foundational helpers, not a full-body IK package, automatic clip retargeter, stride-warping/foot-lock system, phoneme recognizer or audio-to-lip-sync engine. Viseme weights must be supplied by an authored phoneme timeline or external speech pipeline and mapped to blend shapes present on the character. Validate bone axes, joint limits, collisions and motion on the target engine before release. Engine builds and tests remain deferred to final QA.


## Procedural world, terrain streaming and day/night

Native game templates now include Godot `ForgeWorldTerrain3D` (FastNoiseLite mesh generation), Unity `ForgeWorldTerrain` (seeded TerrainData heightmaps), chunk streamers for both engines, and day/night plus fog controllers. `FORGE-WORLD-PROFILE.json` defines chunk radius, creation budgets, terrain defaults and LOD distance targets. Chunk scenes/prefabs and materials must be authored and assigned; collision is opt-in for generated Godot terrain.

The streamers currently instantiate and unload chunks but do not pool objects, stream assets asynchronously, persist world edits or guarantee seamless terrain borders. Day/night and fog are implemented; rain particles, clouds, lightning, wet shaders and audio need authored effects. LOD distances are a contract only: configure Unity LODGroups or Godot visibility/mesh LOD on actual assets. The 3D terrain scripts are included in 2D templates but are not 2D terrain editors; use TileMapLayer/Tilemap chunks there. No engine validation or performance profiling has run; final QA remains deferred.


## World Artist Studio: foliage, biomes and 2D tile generation

Native templates now include Godot MultiMesh foliage scatter and Unity GPU-instanced foliage scatter (batches up to 1023), with deterministic seeds, ground raycasts and slope filtering. `ForgeBiomeClassifier` supplies starter height/slope/moisture rules for water, snow, desert, forest and grassland. `FORGE-BIOME-PROFILE.json` records the initial thresholds and density defaults.

For 2D projects, Godot `ForgeTileWorldBuilder` fills a TileMapLayer from configured source/atlas coordinates; Unity `ForgeTileWorldBuilder` fills a Tilemap from assigned Tile assets. These are grid-generation foundations, not interactive paint editors or advanced autotiling. Foliage requires authored meshes/materials and terrain colliders; biome rules require measured terrain inputs and authored material/asset sets. Roads, rivers, sculpting brushes, wind shaders and automatic LOD generation are not included in this slice.


## World Level Design: paths, sculpting data and biome regions

Native Godot and Unity game starters now include three additional world-authoring foundations:

- **Road/river path ribbons:** Godot `ForgePathRibbon3D` and Unity `ForgePathRibbon` build a two-sided mesh strip from ordered world-space points, with width, UV progression, vertical offset and optional closure. Assign authored road/river materials. Terrain conformance, colliders, navigation, spline editing, water simulation and terrain carving remain separate tasks.
- **Terrain sculpting data:** `ForgeTerrainSculpt` applies bounded raise/lower/smooth brushes to caller-owned height arrays. Godot accepts a flat `PackedFloat32Array` plus resolution; Unity accepts a `float[,]` height grid. It returns modified data and deliberately does not mutate TerrainData or generated terrain automatically. The caller must handle normalized height ranges, terrain scale, persistence and undo/history.
- **Biome region masks:** `ForgeBiomeRegions` tests XZ points against ordered polygon regions and returns the first matching biome ID. `FORGE-WORLD-REGIONS.json` records the authoring contract. Polygon priority, valid non-self-intersecting geometry and material/foliage bindings must be authored.

The generated `FORGE-WORLD-LOD-PROFILE.json` records near/mid/far/cull distances, visibility and chunk budgets, and engine-specific configuration guidance. These are configuration targets, not generated LOD meshes or measured performance results. Configure actual Unity LODGroups or Godot visibility ranges/mesh LOD resources, and bake/verify occlusion in the engine.

This slice does not claim a visual terrain brush editor, spline editor, automatic road/river terrain carving, volumetric cloud simulation, occlusion baking, automatic LOD generation or a live world-composition viewport. The helpers are source-generated only; engine import, compilation, visual review and performance profiling remain deferred to final QA.


## World Environment Director and deterministic composition

Native Godot and Unity starters now also include an environment director and authored world-composition helper.

- **Environment:** Godot `ForgeEnvironmentDirector` and Unity `ForgeEnvironmentDirector` coordinate the day cycle, sun direction/color/intensity, ambient light, fog response and weather-change notifications. Assign an authored Godot `WorldEnvironment`/procedural sky or Unity skybox. The controller exposes weather state for gameplay/audio/VFX subscribers; it does not generate rain particles, clouds, wind shaders, lightning or weather audio.
- **Composition:** Godot `ForgeWorldComposition` instantiates assigned `PackedScene` assets at authored `Transform3D` anchors. Unity `ForgeWorldComposition` places assigned prefabs at Transform anchors. Both use deterministic selection and track only generated instances for cleanup, avoiding destructive cleanup of unrelated scene objects.
- **Profiles:** `FORGE-WORLD-ENVIRONMENT.json` and `FORGE-WORLD-COMPOSITION.json` record authored dependencies, placement rules and review gates.

The composition tools require authored assets and carefully placed anchors. They do not infer biome suitability, generate original art, bake occlusion, build navigation, or perform runtime collision/layout optimization. Environment and composition source files are generated into all four native templates, but these 3D helpers are intended for 3D scenes. Engine import, compilation, runtime review and target-device profiling remain deferred to final QA.


## Interactive browser World Studio

The Game Lab links to `studio/world-studio.html`, a self-contained browser authoring surface with no engine download or external runtime dependency. It provides a 32×24 top-down planning grid, raise/lower/smooth height brushes, biome painting, road/river path strokes, authored prop markers, deterministic prop scattering, day/time/fog/weather preview controls, undo/redo, browser-local save, validated JSON import, JSON export and PNG preview export.

The exported `forge.world-studio.v1` JSON contains the height grid, biome grid, ordered path points, prop anchors, world seed and environment settings. The importer validates schema, dimensions, numeric height bounds, biome IDs and path/prop bounds before replacing the current in-memory world. The local save is browser-specific; export JSON to move a world between devices or sessions.

**Preview boundary:** this is an interactive 2D planning/paint preview, not a 3D engine viewport. It does not render actual Godot/Unity meshes, terrain collision, navmesh, water simulation, lighting shaders, foliage assets, LOD, occlusion or runtime gameplay. PNG is a visual planning snapshot; JSON is the editable data artifact. The engine-native runtime helpers described above still require explicit integration and engine QA. The World Studio does not upload project data automatically.


## Native World Studio data adapters

World Studio JSON exports now include row-major `heights_flat` and `biomes_flat` arrays alongside the nested arrays used by the browser editor. All four native starter profiles include engine-specific import adapters:

- **Godot:** `ForgeWorldStudioImporter.load_data(path)` validates the schema and normalized height/biome grid. `create_path_ribbons` creates authored-material road/river ribbons under a supplied parent, mapping grid coordinates to world coordinates using caller-supplied cell and height scales.
- **Unity:** `ForgeWorldStudioImporter.Load(path)` validates the document; `ApplyHeightmap` bilinearly resamples the flat height grid into a selected TerrainData heightmap; `CreatePathRibbons` creates the road/river mesh strips; `InstantiateAuthoredProps` places only prefabs explicitly supplied in a type-to-prefab dictionary. `BiomeAt` resolves the authored biome ID at a grid cell.

The adapters do not auto-select assets, overwrite scenes, create biome materials/TerrainLayers, generate navigation or bake colliders/occlusion. Confirm coordinate scale, terrain orientation, road material, prop catalog and scene backup before applying data. Native engine import/compile and runtime checks remain deferred to final QA.


### 2D Tilemap adapters

The same import contract supports 2D world projects. Godot's `apply_biome_tiles` paints a supplied `TileMapLayer` from an explicit biome-to-atlas-coordinate mapping, and `create_2d_path_lines` creates Line2D road/river strokes. Unity's `ApplyBiomeTilemap` paints a supplied `Tilemap` from an explicit biome-to-`TileBase` mapping, and `CreatePathLines2D` creates LineRenderer strokes. The adapters do not invent tiles, configure collision/navigation layers or decide sorting order; those remain authored engine settings.


World Studio also includes a planning-data validation action that exports `FORGE-WORLD-VALIDATION.json`. It checks normalized terrain values, path structure and bounds, road points crossing painted water, prop bounds/overlaps, spawn-marker presence, and basic path/prop count warnings. Its result is a planning audit only: it cannot verify engine colliders, navigation, visual intersections, imported materials or target-device performance.


## Native gameplay foundation systems

Godot and Unity native game starters now include reusable gameplay modules for stack-aware inventory, data-driven quest objectives, authored dialogue sequences, damage/health, camera-forward raycast combat, interactables and checkpoints/respawn. The generated `FORGE-GAMEPLAY-PROFILE.json` records the available systems and production gates.

These modules are foundational code, not a finished game loop. Item databases, inventory/equipment UI, quest graph authoring, rewards/prerequisites, dialogue localization/voice sync, hitbox/animation timing, team/faction rules, multiplayer authority, anti-cheat, save migration and gameplay balance remain project-specific. Connect the systems to the selected game's save architecture and validate them in-engine before release.


The gameplay package also includes dedicated 2D adapters: Godot `ForgeCombat2D`, `ForgeInteractable2D`, `ForgeCheckpoint2D` and `ForgeCheckpointManager2D`; Unity equivalents use `Physics2D`, `Collider2D` and `Rigidbody2D`. Keep the 2D and 3D components separate and attach the variant that matches the project's physics world.


## Runtime foundations: pooling, audio and game flow

All four native game starter profiles now include engine-native foundations for bounded object pooling, music/SFX playback and an explicit Boot → Menu → Playing → Paused/GameOver state machine. The pool tracks leased instances and guards duplicate release; audio directors provide music fades and one-shot playback; game-flow managers reject invalid state transitions and coordinate engine pause state.

These modules still require project-specific reset hooks for pooled gameplay objects, authored audio assets and mixer/bus routing, pause-safe UI processing, scene-transition ownership, and target-device profiling. Unity's current one-shot SFX helper creates transient AudioSources; use a dedicated pooled voice system for high-frequency effects. No adaptive music, full mixer UI, global event bus or multiplayer authority is implied.


## Native AI and navigation foundations

All four native game starter profiles now include a 2D- or 3D-specific enemy controller with Patrol, Chase, Attack and Return states, configurable detection/attack radii, cooldowns, state events and attack-request events. Godot profiles include optional NavigationAgent2D/3D movement and separate perception components with target-acquired/lost signals and optional line-of-sight raycasts. Unity 3D uses NavMeshAgent and requires an authored/baked NavMesh; Unity 2D uses direct Rigidbody2D steering with authored patrol waypoints and does not claim to provide a 2D NavMesh.

Connect the enemy's attack event to the combat/damage modules, add player actors to the configured Godot group or Unity Player tag, set collision layers and sight masks, assign patrol points and bake navigation data. Animation, audio, hearing, cover, squad coordination, behavior trees, tactical planning, perception memory, difficulty adaptation and multiplayer authority are not generated. Profile agent counts and sensing costs on target devices before release.


AI controllers now also have an animation bridge. Godot's `ForgeAIAnimationBridge` routes state changes into a configured AnimationTree state machine; Unity's `ForgeAIAnimatorBridge` writes an `AIState` integer parameter and fires an `Attack` trigger. The matching AnimationTree state names or Animator parameters/states must be authored for the actual rig. The bridge does not create animation clips, blend trees, transitions, root motion or hit-reaction assets.


The generated dialogue runners now support branching: Godot dialogue lines may provide a `next` index and choice dictionaries with their own `next` target; Unity lines provide `nextLineIndex` and per-choice `choiceTargets`. Use `-1` to finish the conversation and the default sequential route when no branch is authored. Validate target indices in content authoring and keep localization keys separate from displayed text in shipped projects.


## AI perception memory and investigation

All four native starter profiles now generate an engine- and dimension-specific `ForgeAIMemory` component. It stores the last known target position, confidence and alert levels; sighting reports refresh strong evidence, noise reports create weaker evidence, and both confidence and alert decay over time until memory expires. The component exposes a clear investigation predicate and a reset method.

This memory layer is deliberately decoupled from enemy locomotion. Wire the memory component to the enemy's perception signals, use its last-known position as an investigation waypoint while confidence remains above threshold, and return to patrol after the investigation is complete or memory expires. Configure memory duration and decay for the game's pacing. The module does not automatically alter the existing enemy state machine, generate search patterns, propagate sound through geometry, or provide squad-wide shared memory.


## AI hearing and world-noise events

The native starters now include dimension-specific `ForgeNoiseEmitter2D/3D` components for Godot and Unity. Call `emit_noise()/EmitNoise()` from footsteps, weapons, impacts, alarms or breakable props. Nearby AI memory components receive a lower-confidence noise report containing the event position and intensity. Radius, intensity and optional line-of-sight checks are configurable. Unity uses fixed-size non-alloc physics overlap buffers to avoid per-event allocation; increase the buffer if a single event may reach more than 128 colliders, and configure listenerLayers separately from obstacleLayers. This is a gameplay hearing-radius model, not physically accurate acoustic propagation, diffraction or material-based sound occlusion.


Enemy controllers are now wired to their sibling `ForgeAIMemory2D/3D` component: while a target is visible, they refresh its last-known position and confidence automatically. Noise emitters update that same memory from world events. This wiring records information but deliberately does not change the existing return-home behavior; designers must add an investigation state/waypoint policy if the enemy should physically search the last-known location.


## Investigation AI and behavior-tree runtime

The native Godot/Unity starters now generate dimension-specific investigation drivers. When the attached AI memory reports an actionable last-known position, the driver navigates to that point and then visits a configurable set of nearby search waypoints for a bounded duration. Godot uses NavigationAgent2D/3D; Unity 2D uses Rigidbody2D movement, while Unity 3D uses NavMeshAgent and requires a valid baked NavMesh. The driver clears the memory when its search ends. It is optional and should not compete with another component that also controls the same navigation agent.

The starters also include a compact behavior-tree runtime with Sequence, Selector, Condition, Action and Wait nodes, and explicit RUNNING/SUCCESS/FAILURE statuses. Godot nodes use RefCounted and a Dictionary context; Unity nodes are runtime C# objects driven by ForgeBehaviorTreeRunner. This is a reusable execution core, not a visual editor or serialized graph authoring system. Decorators, parallel nodes, visual debugging and editor tooling remain future work.


## Investigation AI and behavior-tree runtime

The native Godot/Unity starters now generate dimension-specific investigation drivers. An actionable last-known position starts investigation only after a short configurable reacquisition grace period, preventing the investigation driver from fighting the enemy controller while a target is still visible. The driver navigates to the last-known position and then visits nearby search waypoints for a bounded duration. Godot uses NavigationAgent2D/3D; Unity 2D uses Rigidbody2D movement, while Unity 3D uses NavMeshAgent and requires a valid baked NavMesh. Reacquiring a target cancels the investigation; finishing the search clears the memory. The optional driver must not compete with another component that also controls the same navigation agent.

The starters also include a compact behavior-tree runtime with Sequence, Selector, Condition, Action and Wait nodes, and explicit RUNNING/SUCCESS/FAILURE statuses. Godot nodes use RefCounted and a Dictionary context; Unity nodes are runtime C# objects driven by ForgeBehaviorTreeRunner. Build trees in code or a project-specific factory. This is not a visual editor or serialized graph authoring system; decorators, parallel nodes, visual debugging and editor tooling remain future work.


## Utility AI and squad coordination

The four native starter profiles now include a small Utility AI evaluator. Register actions with a score callback, execution callback, optional weight and cooldown; each decision selects the highest eligible weighted score. Scores are clamped to 0–1 before weighting. The Unity runner evaluates at a configurable interval; Godot exposes an explicit tick method for integration into the project's own AI loop. This is a decision primitive, not a pre-authored enemy personality or a complete planner.

Squad coordinators expose four tactical roles (leader, flanker, support and suppressor) and calculate deterministic destination suggestions around a supplied target. Call SetTarget/set_target_position, then request each member's role and tactical destination and pass it to that member's navigation system. The coordinator does not move squad members, assign cover, replicate network state or solve collision/formation constraints; those remain game-specific integrations.


## Boss encounter phase controller

Each native game profile now includes a 2D/3D boss phase controller. Feed it a normalized health ratio; configurable thresholds advance the encounter phase and emit a phase-change event. Requesting an attack moves through TELEGRAPH, ATTACK and RECOVERY states, emitting events so the game can drive telegraphs, hitboxes, animation, VFX, audio and camera cues. Attack names are authored in an ordered pattern list. This controller does not implement damage, hitboxes, attack geometry, boss navigation, animation clips, multiplayer authority or encounter scripting; those systems subscribe to its events.


## Tactical cover query and reservation

All four native profiles now include dimension-specific cover markers and a cover query. Place authored cover markers behind geometry, configure the obstacle collision mask, and call FindCover/find_cover with threat and seeker positions. The query selects the nearest candidate with an obstruction between threat and marker, skipping disabled or already reserved points. Reserve the returned point before sending a navigation destination, then release it when leaving cover. This is a lightweight line-of-sight heuristic: it does not inspect cover height, crouch clearance, destructibility, multiple threat directions, ballistic penetration or navigation reachability. Markers must be placed and reviewed by the level designer.


### Optional cover-seeking movement adapters

Optional ForgeCoverSeekDriver2D/3D components now connect cover selection to engine navigation. Assign the threat transform, matching cover query and NavigationAgent; Unity 2D uses Rigidbody2D movement and Unity 3D uses NavMeshAgent. The driver periodically refreshes its selected cover when the threat moves, reserves the point to reduce duplicate assignments, and exposes SetThreat/StopSeeking controls in Unity or stop_seeking in Godot. Put one query component on each agent so reservation ownership remains unique. Cover markers should be non-colliding locator nodes placed behind real obstacle geometry; collision masks must include only intended cover obstacles. These adapters seek a point but do not implement peek/shoot behavior, crouch animation or combat-state arbitration.


### Squad formation movement adapters

ForgeSquadFollower2D/3D now consume the coordinator's role-based destination suggestions and update movement at a bounded configurable interval. Godot followers use NavigationAgent2D/3D; Unity 2D uses Rigidbody2D.MovePosition and Unity 3D uses NavMeshAgent. Assign a unique member_index/index per squad member and the same coordinator/target. The coordinator still does not choose tactical roles based on weapon, health, line of sight or cover availability; its four-role cycle is a deterministic starter policy that can be replaced by Utility AI or game-specific squad logic.


### Dynamic squad role allocation

The native starter generator now emits ForgeSquadRoleAllocator for Godot and Unity. Supply normalized 0–1 member profiles for health, mobility, support capability, ranged capability, ammunition, leadership and suppression. The allocator greedily assigns distinct Leader, Flanker, Support and Suppressor roles while four unique slots remain, then cycles the role set for larger squads. Apply each returned role to the matching member index through the squad coordinator's set_member_role/SetMemberRole API; existing follower adapters then consume the updated tactical destination. The system does not collect stats from gameplay components, inspect weapons or equipment, optimize assignments globally, or synchronize role changes over a network. Refresh profiles and assignments when squad state changes. Engine import, compilation and runtime behavior remain unverified until final QA.


### Advanced behavior-tree runtime

Godot and Unity starter generation now includes Inverter, bounded RepeatUntilSuccess, Cooldown and configurable-threshold Parallel nodes in addition to Sequence, Selector, Condition, Action and Wait. Godot also receives a tick-interval runner with a dictionary context; Unity uses ForgeBehaviorTreeRunner. Parallel execution stores terminal child outcomes and continues ticking only children still running. This remains a code-first runtime: no visual graph editor, graph serialization, live debugger or automatic AI decision wiring is implied. Engine compilation and behavior validation are deferred to final QA.


### Squad tactical posture evaluator

Godot and Unity native starters now include ForgeSquadTacticalEvaluator. It scores Balanced, Retreat, Hold and Aggressive postures from normalized average health, ammunition, squad strength, threat strength, nearby allies, cover availability and threat distance. The selected posture can be applied to the matching squad coordinator with set_tactical_posture/SetTacticalPosture, adjusting formation spacing. Game code must collect and refresh these context values; the evaluator does not inspect character components, automatically issue combat orders, select reachable cover, or synchronize posture across a network. Tune weights against the actual game and level design during engine QA.


### Squad combat director and coordinated target selection

The Godot and Unity 2D/3D starter profiles now generate ForgeSquadCombatDirector. Supply candidate targets with normalized objective priority, threat, exposure and recent-damage values. The director adds a distance factor, applies a configurable target-switch hysteresis margin to reduce focus-fire oscillation, and broadcasts the selected target position to the matching squad coordinator. The game must supply valid candidate references and refresh their metadata. The director does not discover targets, perform line-of-sight checks, validate weapon range, issue attacks, or provide network authority; connect it to perception, combat and navigation systems explicitly.


### Adaptive boss encounter director

Godot and Unity 2D/3D native profiles generate a boss encounter director with phase-specific, distance-aware attack pools. The director evaluates close/mid/far player distance on a bounded decision interval, switches pools only when the phase or distance band changes, and exposes explicit health-ratio and attack-request methods. Attack names are configuration labels and must correspond to attacks implemented by the game. The director does not create attack geometry, projectiles, damage, hitboxes, animation, navigation or multiplayer authority; connect its events to authored combat and presentation systems.


### Boss and squad encounter orchestration

The Godot and Unity 2D/3D starter profiles generate ForgeEncounterOrchestrator. It subscribes to boss phase changes, telegraph, attack-start and attack-finished events, forwards encounter events, and on phase changes/telegraphs asks configured squad coordinators for bounded per-member tactical destinations around the player. Orders are exposed as events/signals for the game's navigation adapter; this layer does not move characters, verify paths or line of sight, execute attacks, apply damage or provide network authority. Configure coordinator references and matching member counts, then connect the order event to the project's own movement/behavior layer.


### Player behavior intelligence and adaptive enemy response

The Godot and Unity 2D/3D starter profiles generate a bounded player-behavior analyzer and a separate adaptive response evaluator. The analyzer accepts explicit game events (attack, dodge, block, heal, retreat, approach, ranged and melee), ages observations inside a configurable rolling window, and publishes normalized ratios plus sample confidence. The response evaluator requires a minimum sample/confidence threshold, scores six authored counter-tactic recommendations and applies a per-response cooldown. These systems do not infer player intent from private input/device data, automatically profile users, or execute counter-tactics. Game code must report meaningful events and connect recommendations to authored Utility AI actions. Tune thresholds to avoid unfair counterplay and preserve accessibility options.


### Fair adaptive difficulty director

Godot and Unity 2D/3D starter profiles include a fair difficulty director that consumes the behavior analyzer's normalized profile plus game-supplied player health and recent-death context. It requires at least eight observations and a confidence threshold, applies smoothing and hysteresis, and returns a bounded difficulty multiplier and encounter pressure budget. Low health and repeated deaths reduce pressure. This component emits recommendations only; it does not silently alter damage, health, spawn counts, input timing or accessibility settings. Connect the pressure budget to authored encounter controls and retain player-facing difficulty choices.


### Adaptive combat controller integration

The native Godot and Unity 2D/3D templates include a controller that connects behavior-analyzer updates to the adaptive counter-tactic evaluator and fair difficulty director. Game code supplies normalized player health and recent-death count. The controller emits a combined recommendation event containing tactic, difficulty multiplier and pressure budget; it does not execute attacks, change damage, spawn enemies or silently alter game balance. Connect its output to authored Utility AI and encounter-budget systems. Reset clears the connected modules.



### Adaptive recommendations connected to Utility AI scoring

The generated Godot and Unity 2D/3D profiles now include `ForgeAdaptiveUtilityBridge`. It subscribes to the adaptive combat controller, maps each of the six counter-tactic recommendations to a configurable Utility AI action ID, and exposes a bounded score adjustment plus the recommended difficulty and encounter pressure values. In the scorer callback for a registered action, call `adjust_utility_score(action_id, base_score)` or `AdjustUtilityScore(actionId, baseScore)`; the bridge boosts only the mapped action and never calls its executor. Replace the default IDs (`counter_feint`, `guard_break`, `healing_pressure`, `flank_retreat`, `close_gap`, `maintain_range`) with IDs actually registered by the game. Action scorers must still validate range, line of sight, weapon/resource availability, cooldowns and animation/combat state. The bridge's confidence value is an upstream evidence-gate availability flag, not a calibrated probability. Difficulty and pressure remain recommendations until explicitly applied by game encounter logic. Engine import, compilation and runtime integration remain deferred to final QA.


The bridge also exposes `validate_action_mappings(utility_ai)` / `ValidateActionMappings(utilityAI)`, backed by a new `has_action` / `HasAction` query on the Utility AI registry. Run this during project setup or development validation and fix every returned ID before play; an unmapped recommendation otherwise receives no score boost. This check is a registry consistency check, not proof that the action implementation is safe or reachable.

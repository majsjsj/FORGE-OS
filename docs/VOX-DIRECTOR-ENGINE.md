# FORGE VOX — Executive Director Engine

VOX combines a standalone storyboard and local canvas renderer with Claude-directed planning and a six-discipline creative skill pack.

## Claude Code skills
- `vox-master-director`: overall direction and full-film orchestration.
- `vox-story-architect`: hooks, retention, narration, reveal, payoff.
- `vox-cinematography`: camera, composition, lighting, continuity.
- `vox-infographics`: charts, source-led data, maps, diagrams.
- `vox-motion-designer`: keyframes, easing, typography, transitions.
- `vox-2d-illustrator`: vector art, cutaways, anatomy, exploded views, 2.5D.
- `vox-post-production`: editing, sound, captions, finishing, export QA.

## Detective / crime mystery visual style
- The VOX editor includes a `caseboard` visual treatment with animated evidence cards, connector strings, clue pins, document/map placeholders, and a case-file source strip.
- The Director Desk includes a visual-style preset for detective/crime mystery, investigative journalism, archival dossier, and noir direction. The preset guides Claude's production brief; it does not automatically supply licensed photographs or verified records.
- Use genuine user-supplied or licensed images/documents. The local caseboard graphic uses labelled placeholders and schematic cards, not real case evidence. Replace placeholders only with verified assets.
- Every connector line must represent a sourced relationship. Label reconstructions and illustrative material; never fabricate official records, surveillance images, case numbers, police insignia, or guilt.

## Original 2D vector assets
- Claude can author standalone, self-contained SVG illustrations.
- Use `forge_vox_illustration_save` to commit approved SVG art under `workspace/<project>/vox/illustrations/`.
- Use `forge_vox_illustration_read` to inspect and revise an existing illustration with SHA protection.
- The SVG tool blocks scripts, event handlers, embedded images, foreign objects, and external references. It is not a general-purpose SVG sanitizer.

These skills guide Claude's work; they do not change the underlying model or automatically generate video assets.

## Remote MCP workflow
1. Call `forge_vox_director_playbook(specialty="master")`.
2. Retrieve relevant specialist playbooks.
3. Produce a complete version-1 JSON plan.
4. Validate it with `forge_vox_plan_validate`.
5. Present the plan for user approval.
6. After approval, save via `forge_vox_plan_save` to an isolated `forge/projects/` branch.
7. The plan is saved at `workspace/<project>/vox/production-plan.json`.
8. The standalone VOX editor currently imports a JSON plan file. The read-only `/motion-plan?project=<workspace-path>&ref=<project-branch>` endpoint exposes the saved public-repository plan as JSON for external clients; the editor does not automatically sync from it yet.

## Public repository boundary
The plan is committed to a public repository. Never store private notes, passwords, tokens, keys, payment details, personal data, or licensed media in it.

## Rendering reality
VOX has local canvas visuals and browser recording; Motion Studio has a multitrack arrangement and overlays. AI video, advanced compositing, external stock, and Blender rendering require separately configured engines or providers. A plan is not a render. Verify the actual output file and format.

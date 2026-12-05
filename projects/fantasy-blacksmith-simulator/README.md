# Fantasy Blacksmith Simulator — Campaign Assets

Persistent asset workspace for this campaign.

- `clips/`: raw campaign clips and gameplay footage.
- `references/`: example/reference videos supplied by the user.
- `images/`: screenshots, thumbnails, promotional images.
- `icons-logos/`: game icon, logos, badges and brand assets.
- `audio/`: supplied voiceovers, music and sound effects.
- `project/`: briefs, shot lists, edit decisions and export notes.
- `exports/`: finished video outputs.

## Upload desk

Open [Campaign Asset Desk](upload.html). Its button opens the campaign Google Drive folder:
https://drive.google.com/drive/folders/1uAGNbHZgvJtLph7niXg0LnjMKj_cTABp

Upload media there and create subfolders matching the categories above. This is a Drive upload handoff, not a direct R2 upload. The optional Cloudflare R2 binding is not configured yet.

## Production workflow

When a new video is requested, inspect the supplied campaign assets first, identify the strongest usable moments, prepare a shot/edit plan, and render only after the source media is actually accessible. Keep original media untouched. Store exports separately.

## Storage safety

Do not commit large binary video files to Git history. Keep secrets and signing credentials out of this folder.

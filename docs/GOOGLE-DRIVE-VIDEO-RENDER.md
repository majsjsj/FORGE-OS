# Google Drive video rendering without Cloudflare R2

This workflow downloads a video from a public Google Drive folder, renders one continuous clip with the existing FFmpeg renderer, and uploads the MP4 to Google Drive. It does not require Cloudflare R2 or R2 API keys.

## One-time Google Drive bridge setup

The GitHub runner needs permission to upload into a Drive folder. A small Google Apps Script web app provides a short-lived Google OAuth access token only when it receives a long random shared secret.

1. Open https://script.google.com/ while signed in to the Google account that can write to the destination Drive folder.
2. Create a new project.
3. Replace the editor contents with `scripts/google-drive-token-bridge/Code.gs` from this repository.
4. Open Project Settings, enable **Show "appsscript.json" manifest file in editor**, then replace the manifest with `scripts/google-drive-token-bridge/appsscript.json` from this repository.
5. In Project Settings > Script Properties, add:
   - Property: `FORGE_BRIDGE_TOKEN`
   - Value: a long random secret (at least 32 characters). Generate it privately; do not put it in chat or source control.
6. Save, then Deploy > New deployment > Web app:
   - Execute as: **Me**
   - Who has access: **Anyone**
7. Authorize the requested Google Drive permission and copy the deployed Web app URL ending in `/exec`.

The web app URL is not itself a password. The random token is the authentication secret. Keep it private.

## GitHub Actions secrets

In the repository Settings > Secrets and variables > Actions, add:

- `GOOGLE_DRIVE_BRIDGE_URL`: the deployed Apps Script Web app URL ending in `/exec`.
- `GOOGLE_DRIVE_BRIDGE_TOKEN`: the same random token stored in Apps Script Script Properties.

Never commit the token or paste it into a workflow input.

## Run a render

Open Actions > **FORGE Google Drive Video Render (No R2)** > Run workflow.

Provide:
- `drive_folder_url`: public Google Drive folder URL (Anyone with the link - Viewer) containing the source video.
- `source_filename`: exact video filename, including extension.
- `output_filename`: desired MP4 filename.
- `drive_output_folder_id`: optional writable destination folder ID. If omitted, the workflow attempts to save into the source folder; this only works if the Google account that authorized the bridge has write access there.
- `edit_spec_json`: a validated FORGE one-clip edit specification.

The workflow downloads the public folder temporarily on the GitHub-hosted runner, selects exactly one matching filename, enforces a 4 GiB source/output limit, renders one continuous clip, uploads it to Drive using a resumable upload, and verifies the uploaded file size and MIME type. A short-lived 3-day Actions artifact is also kept as a recovery copy.

## Cost and limits

- No Cloudflare R2 subscription or R2 credentials are used.
- Google Drive storage and API quotas still apply to the Google account.
- GitHub Actions usage is subject to the account's current included minutes, storage, and artifact limits. The workflow runs only when manually dispatched.
- The workflow does not bypass Google Drive sharing permissions, copyright restrictions, or file download restrictions.
- Do not use a shared/public destination folder for private rendered videos.

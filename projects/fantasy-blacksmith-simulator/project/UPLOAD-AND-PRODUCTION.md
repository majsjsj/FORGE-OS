# Upload and production workflow

1. Open `../upload.html` from the GitHub Pages project path, or open the campaign Drive folder directly.
2. Upload source clips, reference videos, images, logos/icons, and audio to Drive. Create subfolders with those names to keep the library organized.
3. Share the exact file or folder link in the chat when requesting production. The Drive folder must allow the authorized workflow account to read the source media; the configured Google Drive render workflow currently expects a public folder URL and exact source filename.
4. Before editing, inspect available source media and prepare an edit decision. Do not claim to have inspected files until their bytes are accessible.
5. Keep source files unchanged. Save rendered exports separately.

Direct browser-to-R2 upload is not enabled. The existing Worker has R2 MCP upload tools, but the FORGE_ASSETS_BUCKET binding is optional and currently not configured. Enabling it requires Cloudflare dashboard setup and may be subject to account storage/operation limits.

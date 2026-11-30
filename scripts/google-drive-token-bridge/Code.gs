/**
 * FORGE-OS Google Drive upload bridge.
 *
 * Deploy as a Web App:
 *   Execute as: Me
 *   Who has access: Anyone
 * Then set Script Property FORGE_BRIDGE_TOKEN to a long random secret.
 *
 * The workflow sends that shared secret in a POST body. The script returns
 * a short-lived Google OAuth access token to the authenticated workflow only.
 * Never log or share the access token.
 */
function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const supplied = String(body.bridge_token || "");
    const expected = PropertiesService.getScriptProperties().getProperty("FORGE_BRIDGE_TOKEN") || "";
    if (!expected || supplied.length !== expected.length || !constantTimeEqual_(supplied, expected)) {
      return json_({ error: "Unauthorized" }, 401);
    }
    return json_({
      access_token: ScriptApp.getOAuthToken(),
      token_type: "Bearer",
      issued_at: new Date().toISOString()
    }, 200);
  } catch (err) {
    return json_({ error: String(err && err.message || err) }, 400);
  }
}

function constantTimeEqual_(a, b) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function json_(value, status) {
  // ContentService does not expose arbitrary HTTP status codes for web apps;
  // callers must validate the JSON body and required access_token field.
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

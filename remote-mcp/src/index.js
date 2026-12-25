const REPO = "majsjsj/FORGE-OS";
const WORKFLOW = "forge-on-demand.yml";
const TERMINAL_WORKFLOW = "forge-terminal.yml";
const CLOUD_WORKFLOW = "forge-cloud-session.yml";
const PROTOCOL_VERSION = "2025-03-26";

const OIDC_AUDIENCE = "https://forge-os-remote-mcp.majsjsj.workers.dev";
const OIDC_WORKFLOW_REF = "majsjsj/FORGE-OS/.github/workflows/forge-on-demand.yml@refs/heads/main";
let githubOidcJwksCache = null;
let githubOidcJwksFetchedAt = 0;

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function decodeJwtJson(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}
async function verifyGitHubActionsToken(token) {
  if (typeof token !== "string" || token.length > 12000) throw new Error("Missing or oversized GitHub OIDC token.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed GitHub OIDC token.");
  const header = decodeJwtJson(parts[0]);
  const claims = decodeJwtJson(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("Unsupported GitHub OIDC signing algorithm.");
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== "https://token.actions.githubusercontent.com" ||
      !(claims.aud === OIDC_AUDIENCE || (Array.isArray(claims.aud) && claims.aud.includes(OIDC_AUDIENCE))) ||
      !Number.isSafeInteger(claims.exp) || claims.exp <= now ||
      !Number.isSafeInteger(claims.nbf) || claims.nbf > now + 60 ||
      !Number.isSafeInteger(claims.iat) || claims.iat > now + 60 || now - claims.iat > 900) {
    throw new Error("GitHub OIDC issuer, audience, or token lifetime validation failed.");
  }
  if (claims.repository !== REPO || claims.event_name !== "workflow_dispatch" ||
      claims.ref !== "refs/heads/main" || claims.ref_type !== "branch" ||
      claims.workflow_ref !== OIDC_WORKFLOW_REF ||
      claims.workflow !== "FORGE On-Demand Engine Jobs" ||
      claims.sub !== "repo:majsjsj/FORGE-OS:ref:refs/heads/main" ||
      typeof claims.run_id !== "string" || !/^\d{1,20}$/.test(claims.run_id) ||
      typeof claims.sha !== "string" || !/^[a-f0-9]{40}$/i.test(claims.sha)) {
    throw new Error("GitHub OIDC token is not from the trusted FORGE workflow on main.");
  }
  if (!githubOidcJwksCache || Date.now() - githubOidcJwksFetchedAt > 10 * 60 * 1000) {
    const response = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks", {
      headers: { "accept": "application/json" }, cf: { cacheTtl: 300, cacheEverything: true }
    });
    if (!response.ok) throw new Error("Unable to retrieve GitHub OIDC signing keys.");
    const data = await response.json();
    if (!Array.isArray(data.keys)) throw new Error("GitHub OIDC signing key set is invalid.");
    githubOidcJwksCache = data.keys;
    githubOidcJwksFetchedAt = Date.now();
  }
  let jwk = githubOidcJwksCache.find(key => key.kid === header.kid && key.kty === "RSA" && key.use === "sig");
  if (!jwk) {
    githubOidcJwksCache = null;
    githubOidcJwksFetchedAt = 0;
    const response = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks", {
      headers: { "accept": "application/json" }, cf: { cacheTtl: 0, cacheEverything: false }
    });
    if (!response.ok) throw new Error("Unable to refresh GitHub OIDC signing keys.");
    const data = await response.json();
    if (!Array.isArray(data.keys)) throw new Error("GitHub OIDC signing key set is invalid.");
    githubOidcJwksCache = data.keys;
    githubOidcJwksFetchedAt = Date.now();
    jwk = githubOidcJwksCache.find(key => key.kid === header.kid && key.kty === "RSA" && key.use === "sig");
  }
  if (!jwk || (jwk.alg && jwk.alg !== "RS256")) throw new Error("GitHub OIDC signing key ID was not found or is not RS256.");
  const publicKey = await crypto.subtle.importKey("jwk", jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey,
    decodeBase64Url(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!valid) throw new Error("GitHub OIDC token signature is invalid.");
  return claims;
}
async function handleActionsAssetSync(request, env) {
  if (request.method !== "POST") return json({ error: "POST required." }, 405);
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "GitHub OIDC bearer token required." }, 401);
  try {
    if (Number(request.headers.get("content-length") || 0) > 16000)
      return json({ error: "Asset sync request is too large." }, 413);
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 16000)
      return json({ error: "Asset sync request is too large." }, 413);
    const claims = await verifyGitHubActionsToken(authorization.slice(7));
    const body = JSON.parse(rawBody);
    const bucket = env.FORGE_ASSETS_BUCKET;
    if (!bucket || typeof bucket.get !== "function") throw new Error("External R2 asset storage is not configured.");
    const run = await github(env, "actions/runs/" + claims.run_id);
    if (run.id !== Number(claims.run_id) || run.event !== "workflow_dispatch" ||
        run.path !== ".github/workflows/" + WORKFLOW || run.head_branch !== "main" ||
        run.head_sha !== claims.sha || run.status !== "in_progress" ||
        !/^\d{1,20}$/.test(String(claims.run_attempt || "")) ||
        run.run_attempt !== Number(claims.run_attempt) ||
        claims.runner_environment !== "github-hosted") {
      throw new Error("The OIDC token does not match an active trusted FORGE workflow run.");
    }
    const branch = validateProjectBranch(body.project_branch);
    if (branch === "main") throw new Error("R2 sync is allowed only for an isolated forge/projects/ branch.");
    const project = validateWorkspacePath(body.project_path, true);
    if (project === "workspace") throw new Error("Choose a project directory inside workspace/.");
    if (!Array.isArray(body.asset_paths) || body.asset_paths.length < 1 || body.asset_paths.length > 20)
      throw new Error("Select between 1 and 20 exact asset paths.");
    const paths = new Set();
    for (const path of body.asset_paths) {
      if (typeof path !== "string" || !path || path.length > 240 ||
          !/^[A-Za-z0-9._/-]+$/.test(path) || path.startsWith("/") || path.includes("\\\\") ||
          path === "forge-assets-manifest.json" || path.split("/").some(part =>
            !part || part === "." || part === ".." || part.startsWith(".") ||
            /secret|credential|service-account/i.test(part) ||
            /\.(pem|key|p12|pfx|jks|keystore|mobileprovision)$/i.test(part))) {
        throw new Error("One or more asset paths are unsafe or reserved.");
      }
      if (paths.has(path)) throw new Error("Duplicate asset path: " + path);
      paths.add(path);
    }
    const secret = env.FORGE_ACCESS_TOKEN;
    if (!secret || secret.length < 32) throw new Error("Asset URL signing is not configured.");
    const prefix = "projects/" + encodeURIComponent(branch) + "/" + project + "/";
    const expires = Math.floor(Date.now() / 1000) + 300;
    const encoder = new TextEncoder();
    const signingKey = await crypto.subtle.importKey("raw", encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    let base = env.ASSET_BASE_URL || new URL("https://" + (env.WORKER_HOST || "forge-os-remote-mcp.majsjsj.workers.dev")).origin;
    if (base.endsWith("/")) base = base.slice(0, -1);
    const assets = [];
    let totalBytes = 0;
    for (const path of paths) {
      const key = prefix + path;
      const object = await bucket.get(key);
      if (!object) throw new Error("Selected R2 asset was not found: " + path);
      if (!Number.isSafeInteger(object.size) || object.size <= 0 || object.size > 16 * 1024 * 1024)
        throw new Error("Each synchronized asset must be between 1 byte and 16 MiB: " + path);
      totalBytes += object.size;
      if (totalBytes > 24 * 1024 * 1024) throw new Error("One R2 sync batch is limited to 24 MiB total.");
      const bytes = await object.arrayBuffer();
      if (bytes.byteLength !== object.size) throw new Error("R2 object size changed while preparing: " + path);
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const sha256 = Array.from(digest).map(value => value.toString(16).padStart(2, "0")).join("");
      const signature = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", signingKey,
        encoder.encode(key + "\\n" + expires)))).map(value => value.toString(16).padStart(2, "0")).join("");
      const url = base + "/assets/" + key.split("/").map(encodeURIComponent).join("/") +
        "?expires=" + expires + "&sig=" + signature;
      assets.push({ path, size_bytes: object.size, sha256,
        content_type: object.httpMetadata?.contentType || "application/octet-stream", download_url: url });
    }
    return json({ ok: true, branch, project_path: project, expires_at: new Date(expires * 1000).toISOString(), assets });
  } catch (error) {
    return json({ error: String(error?.message || error) }, 403);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function rpc(id, result) {
  return json({ jsonrpc: "2.0", id, result });
}

function rpcError(id, code, message) {
  return json({ jsonrpc: "2.0", id, error: { code, message } }, 400);
}

function validateWorkspacePath(path, allowDirectory = false) {
  if (typeof path !== "string" || !/^workspace(?:\/[A-Za-z0-9._-]+)*$/.test(path) ||
      path.includes("..") || (!allowDirectory && path === "workspace")) {
    throw new Error("Path must be workspace or a safe child path inside workspace.");
  }
  const blocked = path.split("/").some(part =>
    part === ".git" || part === ".github" || part === ".claude" ||
    [".npmrc", ".pypirc", "key.properties", "keystore.properties", "id_rsa", "id_ed25519"].includes(part.toLowerCase()) ||
    /^\.env($|\.)/i.test(part) || /\.(pem|key|p12|pfx|jks|keystore|mobileprovision)$/i.test(part) ||
    /(^|\.)(secrets?|credentials?)(\.|$)/i.test(part) || /^service-account.*\.json$/i.test(part));
  if (blocked) throw new Error("This path is blocked because it may contain credentials or repository control files.");
  return path;
}

function validateProjectBranch(branch = "main") {
  if (typeof branch !== "string" || branch.length > 120 ||
      !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch) ||
      branch.includes("..") || branch.includes("//") || branch.endsWith("/") ||
      branch.split("/").some(part => !part || part.startsWith(".") || part.endsWith(".") || part.endsWith(".lock"))) {
    throw new Error("Invalid branch name. Project branches must use safe Git ref characters.");
  }
  if (branch !== "main" && !branch.startsWith("forge/projects/"))
    throw new Error("Project branches must be under forge/projects/. Use main only for read-only access.");
  return branch;
}

async function branchHead(env, branch = "main") {
  const safe = validateProjectBranch(branch);
  const result = await github(env, "git/ref/heads/" + safe);
  return result.object.sha;
}


async function projectBackupPrefix(projectBranch) {
  const branch = validateProjectBranch(projectBranch);
  if (branch === "main") throw new Error("Backups require an isolated forge/projects/ branch.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(branch)));
  const fingerprint = Array.from(digest).slice(0, 16).map(value => value.toString(16).padStart(2, "0")).join("");
  return "forge/backups/" + fingerprint + "/";
}

function validateProjectBackupBranch(backupBranch, expectedPrefix) {
  if (typeof backupBranch !== "string" || backupBranch.length > 120 ||
      !/^forge\/backups\/[a-f0-9]{32}\/\d{13}-[a-f0-9]{8}$/.test(backupBranch) ||
      !backupBranch.startsWith(expectedPrefix)) {
    throw new Error("Backup branch does not belong to the selected project.");
  }
  return backupBranch;
}

async function listProjectBackups(env, projectBranch) {
  const prefix = await projectBackupPrefix(projectBranch);
  const refs = await github(env, "git/matching-refs/heads/" + prefix);
  return (refs || []).filter(item => typeof item.ref === "string" && item.ref.startsWith("refs/heads/" + prefix))
    .map(item => ({
      backup_branch: item.ref.slice("refs/heads/".length),
      commit_sha: item.object?.sha,
      created_from_branch: projectBranch
    })).sort((a, b) => b.backup_branch.localeCompare(a.backup_branch));
}

async function ensureBranchAbsent(env, branch) {
  try {
    await github(env, "git/ref/heads/" + branch);
    throw new Error("Branch already exists: " + branch);
  } catch (error) {
    if (!String(error?.message || error).includes("GitHub API 404")) throw error;
  }
}

function decodeBase64Utf8(value) {
  const binary = atob(value.replace(/\n/g, ""));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeBase64Utf8(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function authorized(request, env) {
  const expected = env.FORGE_ACCESS_TOKEN;
  const header = request.headers.get("authorization") || "";
  if (!expected || expected.length < 32 || !header.startsWith("Bearer ")) return false;
  const supplied = header.slice(7);
  if (supplied.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return mismatch === 0;
}

async function github(env, path, options = {}) {
  if (!env.GITHUB_TOKEN) throw new Error("Server is not configured: GITHUB_TOKEN secret is missing.");
  const response = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
    ...options,
    headers: {
      "accept": "application/vnd.github+json",
      "user-agent": "FORGE-OS-Remote-Controller/1.0",
      "authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    const body = (await response.text()).slice(0, 1200);
    throw new Error(`GitHub API ${response.status}: ${body}`);
  }
  if (response.status === 204) return null;
  return response.json();
}

function createSpecialistProjectPlan(args) {
  const brief = typeof args.brief === "string" ? args.brief.trim().replace(/\s+/g, " ") : "";
  if (brief.length < 8) throw new Error("Project brief must contain at least 8 characters.");
  if (brief.length > 12000) throw new Error("Project brief exceeds the 12000-character limit.");
  const allowedTypes = ["auto", "web", "android", "flutter", "godot", "unity", "game", "api", "desktop"];
  let projectType = typeof args.project_type === "string" ? args.project_type : "auto";
  if (!allowedTypes.includes(projectType)) throw new Error("Unsupported project_type. Choose auto, web, android, flutter, godot, unity, game, api, or desktop.");
  if (projectType === "auto") {
    const text = brief.toLowerCase();
    if (/\b(unity|c#)\b/.test(text)) projectType = "unity";
    else if (/\bgodot\b/.test(text)) projectType = "godot";
    else if (/\bflutter\b/.test(text)) projectType = "flutter";
    else if (/\b(android|apk|aab)\b/.test(text)) projectType = "android";
    else if (/\b(game|3d|2d)\b/.test(text)) projectType = "game";
    else if (/\b(api|backend|service)\b/.test(text)) projectType = "api";
    else projectType = "web";
  }
  const engine = ({
    web: "Web application engineer",
    android: "Android application engineer",
    flutter: "Flutter engineer",
    godot: "Godot game engineer",
    unity: "Unity game engineer",
    game: "Game systems engineer",
    api: "Backend and API engineer",
    desktop: "Desktop application engineer"
  })[projectType];
  const agents = [
    { id: "product", title: "Product analyst", mission: "Turn the brief into user stories, scope, assumptions, and measurable acceptance criteria.", boundaries: ["Do not invent missing business rules; record questions and assumptions."] },
    { id: "architect", title: "Solution architect", mission: "Choose a maintainable architecture, data model, module boundaries, and platform strategy.", boundaries: ["Prefer existing repository conventions and supported engines.", "Do not add paid services or credentials without explicit approval."] },
    { id: "designer", title: "UX and visual design specialist", mission: "Define information architecture, interaction flows, accessibility, visual identity, and responsive states.", boundaries: ["Do not substitute a generic template for the requested product identity."] },
    { id: "engineer", title: engine, mission: "Implement the smallest complete vertical slice, then expand in reviewable increments.", boundaries: ["Work only on the selected isolated project branch.", "Read existing project context before changing files."] },
    { id: "qa", title: "QA and test engineer", mission: "Create risk-based tests, validate edge cases, inspect outputs, and report untested areas.", boundaries: ["Never claim a device, browser, or engine test ran unless its result is available."] },
    { id: "security", title: "Security reviewer", mission: "Review input validation, permissions, dependency exposure, secrets, and unsafe file operations.", boundaries: ["Never place tokens, passwords, private keys, or signing secrets in source or project memory."] },
    { id: "release", title: "Release and delivery specialist", mission: "Prepare versioning, icons, metadata, release notes, signing requirements, and delivery checklist.", boundaries: ["No build, signing, publishing, external account access, or paid service activation without separate approval."] }
  ];
  const tasks = [
    { id: "P1", agent: "product", title: "Clarify product scope", depends_on: [], deliverables: ["User stories", "Functional and non-functional requirements", "Open questions and explicit assumptions"], acceptance: ["Every core user journey has a measurable acceptance criterion.", "Out-of-scope work is recorded."] },
    { id: "P2", agent: "architect", title: "Design the technical foundation", depends_on: ["P1"], deliverables: ["Architecture decision record", "Data and module boundaries", "Platform and dependency choices"], acceptance: ["Choices match the requested platform and repository constraints.", "No unapproved paid dependency or external service is introduced."] },
    { id: "P3", agent: "designer", title: "Create the product experience", depends_on: ["P1", "P2"], deliverables: ["Screen and interaction map", "Visual system and responsive states", "Accessibility requirements"], acceptance: ["Primary flows and empty, loading, and error states are covered.", "Visual identity reflects the brief rather than a generic scaffold."] },
    { id: "P4", agent: "engineer", title: "Implement a complete vertical slice", depends_on: ["P2", "P3"], deliverables: ["Working core flow", "Readable source modules", "Setup and configuration notes"], acceptance: ["The core flow is implemented in the selected project branch.", "Existing project files are read before guarded updates."] },
    { id: "P5", agent: "qa", title: "Verify behavior and quality", depends_on: ["P4"], deliverables: ["Automated tests", "Static and structural checks", "Defect and limitation report"], acceptance: ["Relevant tests pass or failures are clearly reported.", "No test or device result is fabricated."] },
    { id: "P6", agent: "security", title: "Review security and privacy", depends_on: ["P4"], deliverables: ["Threat and permission review", "Secret and input-handling review", "Remediation list"], acceptance: ["No credentials are committed.", "High-risk findings are fixed or explicitly documented."] },
    { id: "P7", agent: "release", title: "Prepare delivery readiness", depends_on: ["P5", "P6"], deliverables: ["Release checklist", "Version and store metadata", "Build and signing prerequisites"], acceptance: ["Known blockers and unverified requirements are explicit.", "Build, signing, publishing, and paid actions remain approval-gated."] }
  ];
  return {
    schema_version: 1,
    project_type: projectType,
    brief,
    orchestration_mode: "model-directed specialist handoffs",
    agents,
    tasks,
    execution_policy: {
      read_project_context_first: true,
      isolated_project_branch_required: true,
      confirm_before_file_writes: true,
      confirm_builds_and_tests_that_consume_quota: true,
      confirm_signing_publishing_external_accounts_and_paid_services: true,
      automatic_retries: false,
      secrets_in_project_memory_or_source: false
    },
    limitations: [
      "This tool creates a plan and specialist handoff contracts; it does not spawn independent AI models or execute tasks.",
      "The connected conversational model performs the specialist reasoning using these role definitions and the available FORGE tools.",
      "The plan is not saved automatically; save approved project decisions with forge_project_context_save."
    ]
  };
}

function validateProjectPlanDocument(plan) {
  const types = ["web", "android", "flutter", "godot", "unity", "game", "api", "desktop"];
  if (!plan || typeof plan !== "object" || Array.isArray(plan) || plan.schema_version !== 1 ||
      !types.includes(plan.project_type) || typeof plan.brief !== "string" ||
      !Array.isArray(plan.agents) || plan.agents.length < 1 || plan.agents.length > 20 ||
      !Array.isArray(plan.tasks) || plan.tasks.length < 1 || plan.tasks.length > 50) {
    throw new Error("Invalid project plan document: expected schema_version 1, a supported project_type, agents, and 1-50 tasks.");
  }
  const ids = new Set();
  const agentIds = new Set();
  for (const agent of plan.agents) {
    if (!agent || typeof agent.id !== "string" || !/^[A-Za-z0-9_-]{1,24}$/.test(agent.id) || agentIds.has(agent.id))
      throw new Error("Invalid project plan agent or duplicate agent ID.");
    agentIds.add(agent.id);
  }
  for (const task of plan.tasks) {
    if (!task || typeof task.id !== "string" || !/^[A-Za-z0-9_-]{1,24}$/.test(task.id) ||
        ids.has(task.id) || typeof task.title !== "string" || !task.title.trim() ||
        !Array.isArray(task.depends_on) || (task.agent !== undefined && !agentIds.has(task.agent))) {
      throw new Error("Invalid project plan task, agent assignment, or duplicate task ID.");
    }
    ids.add(task.id);
  }
  for (const task of plan.tasks) {
    if (task.depends_on.some(id => typeof id !== "string" || !ids.has(id) || id === task.id))
      throw new Error("Project plan contains an invalid task dependency: " + task.id);
    if (task.status !== undefined && !["pending", "in_progress", "blocked", "completed"].includes(task.status))
      throw new Error("Project plan contains an invalid task status: " + task.id);
  }
  const taskById = new Map(plan.tasks.map(task => [task.id, task]));
  const visiting = new Set(), visited = new Set();
  const visit = id => {
    if (visiting.has(id)) throw new Error("Project plan task dependencies contain a cycle.");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of taskById.get(id).depends_on) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of ids) visit(id);
  const serialized = JSON.stringify(plan);
  if (new TextEncoder().encode(serialized).length > 256 * 1024)
    throw new Error("Project plan must not exceed 256 KiB.");
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(serialized) ||
      /(?:api[_-]?key|access[_-]?token|password|client[_-]?secret)"?\s*[:=]\s*"?[^\s"<>{}]{12,}/i.test(serialized))
    throw new Error("Project plan must not contain credential values. Store secret names/references only.");
  return plan;
}

function validateProjectMemoryTarget(projectPath, branch) {
  const path = validateWorkspacePath(projectPath, true);
  if (path === "workspace") throw new Error("Choose a project directory below workspace/.");
  const selectedBranch = validateProjectBranch(branch);
  if (selectedBranch === "main" || !selectedBranch.startsWith("forge/projects/"))
    throw new Error("Project plans can only be stored on an isolated forge/projects/ branch.");
  return { path: path + "/FORGE_PLAN.json", branch: selectedBranch };
}


function forge3DStudioPlaybook(focus = "scene") {
  const shared = [
    "Act as a senior 3D art director and technical artist, not a prompt paraphraser.",
    "Compose a deliberate scene with one clear hero subject, supporting forms, negative space, believable proportions, and a designed camera angle.",
    "Use physically based materials intentionally; specify base color, roughness, and metalness. Do not make every surface mirror-shiny.",
    "Use a clear lighting hierarchy. Prefer soft key/fill/rim lighting for product work; use warm/cool separation for cinematic scenes.",
    "Name every object clearly and keep the outliner readable.",
    "For animation, author multiple purposeful transform keyframes and a clear frame range; avoid motion without narrative intent.",
    "Use only original or user-authorized assets. Never claim a render, simulation, or export occurred unless a real tool result confirms it."
  ];
  const focusRules = {
    scene: ["Start with camera, world background, ground plane, lighting, then compose hero and supporting geometry."],
    product: ["Default to a restrained studio set, three-quarter camera, hero material, soft contact shadows, and polished but controlled reflections."],
    animation: ["Set FPS and end frame deliberately. Key location, rotation, and scale on purposeful frames; use smooth easing and a readable silhouette."],
    science: ["Keep geometry and mechanisms technically plausible. Use scale references and restraint; do not invent anatomical or scientific details."]
  };
  return {
    title: "FORGE 3D STUDIO DIRECTOR",
    editor: "https://majsjsj.github.io/FORGE-OS/studio/3d/",
    engine: "Dual mode: realtime Three.js browser editor plus official Blender 5.2.5 LTS running headless on a temporary free GitHub-hosted CPU runner. The Blender runner is batch automation, not a persistent interactive desktop or live screen stream.",
    workflow: [
      "Create or reuse an isolated forge/projects/<slug> branch using forge_project_branch_create; never write project files to main.",
      "Use the browser editor for interactive scene blocking and fast WebGL previews. Author and validate its declarative FORGE-3D scene with forge_3d_scene_validate.",
      "For native Blender-only work such as sculpt-mode mesh operations, UV unwrap, Shader Editor nodes, Geometry Nodes, simulation setup, compositor nodes, or MP4 rendering, write a bpy automation script at workspace/<slug>/blender/build.py. Use Blender's Python API and save a native .blend file plus compact preview/output files under workspace/<slug>/outputs/.",
      "Run actual Blender on the cloud with forge_cloud_run using branch=<isolated branch>, project_path=workspace/<slug>, runtime=blender, command='\"$BLENDER_BIN\" --background --factory-startup --python blender/build.py', save_changes=true, and confirm=true after the user requests the run. The job downloads and verifies the official Blender 5.2.5 LTS binary, then gives the script up to 20 minutes on CPU.",
      "Use forge_cloud_latest, forge_cloud_details, and forge_cloud_logs to inspect the job. Do not state that it finished until the run reports success.",
      "Return the project branch and direct GitHub file links for the saved .blend, preview image, and MP4. The project branch is public; do not save private material, credentials, or unlicensed assets.",
      "For browser scene revisions, read the current file first, preserve its SHA, validate again, and provide the updated editor URL."
    ],
    scene_schema: {
      format: "FORGE-3D", version: 1,
      fields: {
        name: "string",
        background: "optional #RRGGBB",
        lighting: "studio | dramatic | warm",
        objects: "array of object specifications"
      },
      object: {
        type: "box | cube | sphere | cylinder | cone | torus | plane | torusKnot | icosphere | pointLight | camera",
        name: "string",
        position: "[x,y,z] world units",
        rotation: "[x,y,z] degrees",
        scale: "[x,y,z]",
        material: "{color:#RRGGBB,roughness:0..1,metalness:0..1,opacity:0..1,transparent:boolean}",
        visible: "optional boolean",
        keyframes: "optional [{frame,position,rotation,scale}]"
      }
    },
    capabilities: [
      "Realtime WebGL viewport with orbit, pan, zoom, axis views, and transform gizmos.",
      "Primitive mesh creation, object outliner, selection, visibility, duplication, deletion, and focus.",
      "PBR surface controls, material presets, world background, lighting presets, cameras, point lights, keyframes, and timeline.",
      "Native Blender Python automation for mesh editing and sculpt-mode operations, UV mapping/unwrapping, material Shader Nodes, Geometry Nodes, animation, physics/simulation setup, compositing, CPU rendering, and H.264 MP4 encoding, subject to Blender's Python API and the runtime budget.",
      "Save native .blend projects and PNG/MP4 outputs from Blender jobs; use browser editor GLB/OBJ import and export for quick interactive handoff."
    ],
    limits: [
      "The free Blender runner is temporary and CPU-only: no GPU/Cycles GPU acceleration, no always-on session, no remote desktop, and no live Blender UI streaming. Each Blender command is limited to 20 minutes.",
      "Complex Cycles scenes, simulations, high resolutions, long animations, and very dense sculpt meshes may exceed free CPU time. Use low-sample previews, Eevee/Workbench where suitable, and final CPU Cycles only when practical.",
      "Blender Python automation creates and edits real Blender data, but it is not direct finger-driven sculpting in a streamed Blender desktop. The native .blend can later be opened in desktop Blender.",
      "The browser Three.js viewport remains a separate simplified editor; its PNG capture is a realtime viewport image, not a path-traced render.",
      "Three.js runtime modules load from jsDelivr, so the browser needs network access."
    ],
    direction: [...shared, ...(focusRules[focus] || focusRules.scene)]
  };
}

function validateForge3DScene(scene) {
  const errors = [];
  const warnings = [];
  const supported = new Set(["box", "cube", "sphere", "cylinder", "cone", "torus", "plane", "torusknot", "icosphere", "pointlight", "camera"]);
  const validVector = (value, label, maxAbs = 100000) => {
    if (!Array.isArray(value) || value.length !== 3 || value.some((v) => typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > maxAbs)) {
      errors.push(label + " must be an array of exactly three finite numbers (absolute value <= " + maxAbs + ").");
      return false;
    }
    return true;
  };
  const validMaterial = (material, label) => {
    if (material === undefined) return;
    if (!material || typeof material !== "object" || Array.isArray(material)) {
      errors.push(label + " must be an object.");
      return;
    }
    if (material.color !== undefined && (typeof material.color !== "string" || !/^#[0-9a-f]{6}$/i.test(material.color))) errors.push(label + ".color must be a #RRGGBB color.");
    for (const key of ["roughness", "metalness", "opacity"]) {
      if (material[key] !== undefined && (typeof material[key] !== "number" || !Number.isFinite(material[key]) || material[key] < 0 || material[key] > 1)) {
        errors.push(label + "." + key + " must be between 0 and 1.");
      }
    }
    if (material.transparent !== undefined && typeof material.transparent !== "boolean") errors.push(label + ".transparent must be boolean.");
  };
  if (!scene || typeof scene !== "object" || Array.isArray(scene)) {
    return { valid: false, errors: ["scene must be a JSON object."], warnings, object_count: 0, mesh_count: 0, light_count: 0, camera_count: 0, keyframe_count: 0, note: "Read-only validation; no files were written." };
  }
  if (scene.format !== "FORGE-3D") errors.push('format must equal "FORGE-3D".');
  if (scene.version !== 1) errors.push("version must equal 1.");
  if (scene.name !== undefined && (typeof scene.name !== "string" || !scene.name.trim() || scene.name.length > 80)) errors.push("name must be a non-empty string up to 80 characters.");
  if (scene.background !== undefined && (typeof scene.background !== "string" || !/^#[0-9a-f]{6}$/i.test(scene.background))) errors.push("background must be a #RRGGBB color.");
  if (scene.lighting !== undefined && !["studio", "dramatic", "warm"].includes(scene.lighting)) errors.push("lighting must be studio, dramatic, or warm.");
  if (!Array.isArray(scene.objects)) errors.push("objects must be an array.");
  const objects = Array.isArray(scene.objects) ? scene.objects : [];
  if (objects.length > 150) errors.push("objects may contain at most 150 entries.");
  let mesh_count = 0, light_count = 0, camera_count = 0, keyframe_count = 0;
  const names = new Set();
  for (let index = 0; index < Math.min(objects.length, 150); index++) {
    const item = objects[index];
    const prefix = "objects[" + index + "]";
    if (!item || typeof item !== "object" || Array.isArray(item)) { errors.push(prefix + " must be an object."); continue; }
    const type = String(item.type || "").toLowerCase();
    if (!supported.has(type)) { errors.push(prefix + ".type is not supported."); continue; }
    if (typeof item.name !== "string" || !item.name.trim() || item.name.length > 80) errors.push(prefix + ".name must be a non-empty string up to 80 characters.");
    else if (names.has(item.name)) warnings.push("Duplicate object name: " + item.name + "."); else names.add(item.name);
    if (item.position !== undefined) validVector(item.position, prefix + ".position");
    else warnings.push(prefix + " has no position; editor defaults it to the origin.");
    if (item.rotation !== undefined) validVector(item.rotation, prefix + ".rotation", 360000);
    if (item.scale !== undefined && validVector(item.scale, prefix + ".scale", 1000) && item.scale.some((v) => v === 0)) errors.push(prefix + ".scale values must not be zero.");
    if (item.visible !== undefined && typeof item.visible !== "boolean") errors.push(prefix + ".visible must be boolean.");
    if (["pointlight", "camera"].includes(type)) {
      if (type === "pointlight") {
        light_count++;
        if (item.color !== undefined && (typeof item.color !== "string" || !/^#[0-9a-f]{6}$/i.test(item.color))) errors.push(prefix + ".color must be #RRGGBB.");
        if (item.intensity !== undefined && (typeof item.intensity !== "number" || !Number.isFinite(item.intensity) || item.intensity < 0 || item.intensity > 1000)) errors.push(prefix + ".intensity must be between 0 and 1000.");
        if (item.distance !== undefined && (typeof item.distance !== "number" || !Number.isFinite(item.distance) || item.distance < 0 || item.distance > 10000)) errors.push(prefix + ".distance must be between 0 and 10000.");
      } else {
        camera_count++;
        if (item.fov !== undefined && (typeof item.fov !== "number" || !Number.isFinite(item.fov) || item.fov < 1 || item.fov > 179)) errors.push(prefix + ".fov must be between 1 and 179.");
      }
    } else {
      mesh_count++;
      validMaterial(item.material, prefix + ".material");
    }
    if (item.keyframes !== undefined) {
      if (!Array.isArray(item.keyframes) || item.keyframes.length > 200) { errors.push(prefix + ".keyframes must be an array with at most 200 entries."); continue; }
      let previous = -1;
      for (let ki = 0; ki < item.keyframes.length; ki++) {
        const key = item.keyframes[ki];
        const kp = prefix + ".keyframes[" + ki + "]";
        if (!key || typeof key !== "object" || !Number.isInteger(key.frame) || key.frame < 0 || key.frame > 100000) { errors.push(kp + ".frame must be an integer from 0 to 100000."); continue; }
        if (key.frame <= previous) errors.push(prefix + ".keyframes must be ordered by unique ascending frame numbers.");
        previous = key.frame;
        validVector(key.position, kp + ".position");
        validVector(key.rotation, kp + ".rotation", 360000);
        validVector(key.scale, kp + ".scale", 1000);
        if (Array.isArray(key.scale) && key.scale.some((v) => v === 0)) errors.push(kp + ".scale values must not be zero.");
        keyframe_count++;
      }
    }
  }
  if (objects.length === 0) warnings.push("The scene has no objects yet.");
  if (camera_count === 0) warnings.push("No user camera is defined; the editor viewport camera will be used.");
  return {
    valid: errors.length === 0, errors, warnings,
    object_count: objects.length, mesh_count, light_count, camera_count, keyframe_count,
    note: "Read-only FORGE-3D schema validation. No repository files were written, no media was rendered, and no build was started."
  };
}

const TOOLS = [
{
    name: "forge_vox_illustration_read",
    description: "Read a saved VOX vector illustration SVG from workspace/<project>/vox/illustrations on an isolated project branch. Returns SVG source and SHA for safe revision.",
    inputSchema: {
      type: "object",
      properties: { project_path: { type: "string" }, branch: { type: "string" }, filename: { type: "string" } },
      required: ["project_path", "branch", "filename"], additionalProperties: false
    }
  },
{
    name: "forge_vox_illustration_save",
    description: "Save a Claude-created original SVG vector illustration to workspace/<project>/vox/illustrations/<filename>.svg. Rejects scripts, event handlers, foreign objects, embedded images and external references. Requires confirm=true after user approval; update requires expected_sha from forge_vox_illustration_read.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string" }, branch: { type: "string" }, filename: { type: "string" },
        svg: { type: "string" }, expected_sha: { type: "string", pattern: "^[a-fA-F0-9]{40}$" }, confirm: { type: "boolean" }
      },
      required: ["project_path", "branch", "filename", "svg", "confirm"], additionalProperties: false
    }
  },
{
    name: "forge_3d_studio_playbook",
    description: "Return the FORGE 3D Studio workflow, supported scene schema, art-direction rules, and browser editor handoff. Use before creating or revising a browser 3D scene. Does not render media or call paid services.",
    inputSchema: {
      type: "object",
      properties: { focus: { type: "string", enum: ["scene", "product", "animation", "science"] } },
      required: ["focus"], additionalProperties: false
    }
  },
  {
    name: "forge_3d_scene_validate",
    description: "Validate a declarative FORGE-3D scene JSON before saving it to an isolated project branch. Read-only; does not write a file, build, or render.",
    inputSchema: {
      type: "object",
      properties: { scene: { type: "object" } },
      required: ["scene"], additionalProperties: false
    }
  },
  {
    name: "forge_vox_director_playbook",
    description: "Return the VOX executive-director playbook or one specialist playbook for story, cinematography, infographics, motion graphics, 2D illustration, or post-production. Use before preparing a VOX film. This supplies directing rules; it does not generate media or call paid services.",
    inputSchema: {
      type: "object",
      properties: { specialty: { type: "string", enum: ["master", "story", "cinematography", "infographics", "motion_graphics", "illustration_2d", "post_production"] } },
      required: ["specialty"], additionalProperties: false
    }
  },
{
    name: "forge_vox_plan_validate",
    description: "Validate a Claude-authored VOX production plan against the Motion Studio and standalone VOX scene contracts. Read-only: no files are written and no media is rendered.",
    inputSchema: {
      type: "object",
      properties: { plan: { type: "object" } },
      required: ["plan"], additionalProperties: false
    }
  },
{
    name: "forge_vox_plan_read",
    description: "Read the VOX production plan at workspace/<project>/vox/production-plan.json from an isolated forge/projects/ branch. Returns the plan and blob SHA for safe revision.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string" },
        branch: { type: "string" }
      },
      required: ["project_path", "branch"], additionalProperties: false
    }
  },
{
    name: "forge_vox_plan_save",
    description: "Save an approved VOX production plan at workspace/<project>/vox/production-plan.json on an isolated forge/projects/ branch. Requires confirm=true; updates require expected_sha from forge_vox_plan_read. The repository is public, so never include secrets or private notes. Saving does not render or build.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string" },
        branch: { type: "string" },
        plan: { type: "object" },
        expected_sha: { type: "string", pattern: "^[a-fA-F0-9]{40}$" },
        confirm: { type: "boolean" }
      },
      required: ["project_path", "branch", "plan", "confirm"], additionalProperties: false
    }
  },

  {
    name: "forge_project_plan_read",
    description: "Read the saved FORGE_PLAN.json roadmap and task statuses from an isolated project branch. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string", description: "Project directory, for example workspace/my-app." },
        branch: { type: "string", description: "Existing forge/projects/ branch." }
      },
      required: ["project_path", "branch"],
      additionalProperties: false
    }
  },
  {
    name: "forge_project_plan_save",
    description: "Save a generated specialist project plan as FORGE_PLAN.json on an isolated project branch. Requires confirm=true; updates to an existing plan require expected_sha from forge_project_plan_read.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string" },
        branch: { type: "string" },
        plan: { type: "object", description: "A schema_version 1 plan returned by forge_project_plan." },
        expected_sha: { type: "string", pattern: "^[a-fA-F0-9]{40}$" },
        confirm: { type: "boolean" }
      },
      required: ["project_path", "branch", "plan", "confirm"],
      additionalProperties: false
    }
  },
  {
    name: "forge_project_task_update",
    description: "Update one saved task's status and append a bounded progress note in FORGE_PLAN.json. Requires confirm=true and expected_sha from the latest forge_project_plan_read; stale updates are rejected.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string" },
        branch: { type: "string" },
        task_id: { type: "string", minLength: 1, maxLength: 24 },
        status: { type: "string", enum: ["pending", "in_progress", "blocked", "completed"] },
        note: { type: "string", maxLength: 2000 },
        expected_sha: { type: "string", pattern: "^[a-fA-F0-9]{40}$" },
        confirm: { type: "boolean" }
      },
      required: ["project_path", "branch", "task_id", "status", "expected_sha", "confirm"],
      additionalProperties: false
    }
  },

  {
    name: "forge_project_plan",
    description: "Create a structured project plan with specialist handoffs for product, architecture, UX, platform engineering, QA, security, and release. Planning only: does not spawn other AI models, write files, run commands, dispatch builds, or call paid services.",
    inputSchema: {
      type: "object",
      properties: {
        brief: { type: "string", description: "User-approved project brief, 8 to 12000 characters." },
        project_type: { type: "string", enum: ["auto", "web", "android", "flutter", "godot", "unity", "game", "api", "desktop"], description: "Project platform; auto detects a likely type from the brief." }
      },
      required: ["brief"],
      additionalProperties: false
    }
  },

  {
    name: "forge_project_branch_create",
    description: "Create an isolated project branch under forge/projects/ from main or another project branch. Does not modify main. Requires confirm=true after the user asks to create a project.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Unique branch name, for example forge/projects/my-game." },
        base_branch: { type: "string", description: "main or another forge/projects/ branch; defaults to main." },
        confirm: { type: "boolean" }
      },
      required: ["branch", "confirm"],
      additionalProperties: false
    }
  },
  {
    name: "forge_project_branch_compare",
    description: "Compare an isolated project branch with main without merging. Returns ahead/behind counts, changed-file summary, and a GitHub compare URL for review. Read-only.",
    inputSchema: {
      type: "object",
      properties: { branch: { type: "string", description: "An existing forge/projects/ branch." } },
      required: ["branch"],
      additionalProperties: false
    }
  },
  {
    name: "forge_project_branch_list",
    description: "List existing isolated project branches under forge/projects/. Read-only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "forge_project_backup_create",
    description: "Create a point-in-time backup of one isolated project branch by creating a forge/backups ref at its current commit. Keeps up to 25 backups per project; no build, artifact upload, or external storage is used. Requires confirm=true.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Existing forge/projects/ branch to snapshot." },
        confirm: { type: "boolean" }
      },
      required: ["branch", "confirm"],
      additionalProperties: false
    }
  },
  {
    name: "forge_project_backup_list",
    description: "List point-in-time backup refs for one isolated project branch, including their commit SHAs. Works even if the original project branch was deleted. Read-only.",
    inputSchema: {
      type: "object",
      properties: { branch: { type: "string", description: "Existing forge/projects/ branch whose backups should be listed." } },
      required: ["branch"],
      additionalProperties: false
    }
  },
  {
    name: "forge_project_backup_delete",
    description: "Delete one exact backup ref for an isolated project. This is destructive and requires confirm=true; it never deletes the live project branch.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Project branch that owns the backup." },
        backup_branch: { type: "string", description: "Exact backup_branch returned by forge_project_backup_list." },
        confirm: { type: "boolean" }
      },
      required: ["branch", "backup_branch", "confirm"],
      additionalProperties: false
    }
  },
  {
    name: "forge_project_backup_restore",
    description: "Restore a selected project backup into a NEW isolated forge/projects/ branch. Never overwrites or rewinds the original branch. Requires confirm=true.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Original project branch that owns the backup." },
        backup_branch: { type: "string", description: "Exact backup_branch returned by forge_project_backup_list." },
        new_branch: { type: "string", description: "New, unused forge/projects/ branch to create from the backup commit." },
        confirm: { type: "boolean" }
      },
      required: ["branch", "backup_branch", "new_branch", "confirm"],
      additionalProperties: false
    }
  },
  {
    name: "forge_workspace_list",
    description: "List files and folders inside workspace/ on a selected project branch (defaults to main).",
    inputSchema: { type: "object", properties: { path: { type: "string", description: "workspace/ or a subfolder under it." }, branch: { type: "string", description: "Project branch; defaults to main." } }, required: ["path"], additionalProperties: false },
  },
  {
    name: "forge_workspace_read",
    description: "Read a UTF-8 project file from a selected branch. Returns its blob SHA for safe updates.",
    inputSchema: { type: "object", properties: { path: { type: "string" }, branch: { type: "string", description: "Project branch; defaults to main." } }, required: ["path"], additionalProperties: false },
  },
  {
    name: "forge_workspace_write",
    description: "Create or update a UTF-8 project file on a forge/projects/ branch as a Git commit. Direct writes to main are blocked. Requires confirm=true. For updates, pass the SHA returned by forge_workspace_read.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        branch: { type: "string", description: "Project branch; defaults to main." },
        content: { type: "string", description: "UTF-8 text up to 4 MB." },
        expected_sha: { type: "string", description: "Required when updating an existing file; omit only when creating a new file." },
        confirm: { type: "boolean" },
      },
      required: ["path", "content", "confirm"],
      additionalProperties: false,
    },
  },
  {
    name: "forge_project_inspect",
    description: "Inspect a committed project directory on a selected branch without running a build. Returns a bounded recursive inventory, detected engine/framework, entry points, and source-size totals.",
    inputSchema: {
      type: "object",
      properties: { project_path: { type: "string", description: "Project directory such as workspace/my-app." }, branch: { type: "string", description: "Project branch; defaults to main." } },
      required: ["project_path"],
      additionalProperties: false
    },
  },
  {
    name: "forge_project_preflight",
    description: "Run a read-only release-readiness preflight against committed project files. Detects missing engine manifests and likely entry points, reports structural warnings, and recommends the next safe action. Does not execute code, install dependencies, consume Actions quota, or build.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string", description: "Project directory such as workspace/my-app." },
        branch: { type: "string", description: "Existing project branch; defaults to main." }
      },
      required: ["project_path"],
      additionalProperties: false
    }
  },
  {
    name: "forge_studio_artifact_save",
    description: "Save generated FORGE Design Studio files or a Game Lab level JSON into one existing isolated project directory and branch. Paths must stay inside project_path. Requires confirm=true; never writes main. Existing files require expected_sha from forge_workspace_read. This only commits text files; it does not run tests or build.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string", description: "Existing project directory, for example workspace/my-app." },
        branch: { type: "string", description: "Existing forge/projects/ branch." },
        artifact_kind: { type: "string", enum: ["design", "game_level", "project_files"] },
        files: {
          type: "array", minItems: 1, maxItems: 20,
          items: {
            type: "object",
            properties: {
              path: { type: "string", description: "Full path under project_path, for example workspace/my-app/src/generated.css." },
              content: { type: "string" },
              expected_sha: { type: "string", pattern: "^[a-fA-F0-9]{40}$" }
            },
            required: ["path", "content"],
            additionalProperties: false
          }
        },
        confirm: { type: "boolean" }
      },
      required: ["project_path", "branch", "artifact_kind", "files", "confirm"],
      additionalProperties: false
    }
  },
  {
    name: "forge_project_context_read",
    description: "Read the project's persistent FORGE_CONTEXT.md notes from an isolated project branch. Use this at the start of a continuing project task to recover architecture, decisions, constraints, and TODOs. Read-only; does not expose repository secrets.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string", description: "Project directory, for example workspace/my-app." },
        branch: { type: "string", description: "Existing forge/projects/ branch." }
      },
      required: ["project_path", "branch"],
      additionalProperties: false
    }
  },
  {
    name: "forge_project_context_save",
    description: "Create or update the project's persistent FORGE_CONTEXT.md notes on an isolated branch. Store architecture, decisions, constraints, setup, and TODOs only; never store passwords, tokens, private keys, or credentials. Requires confirm=true and expected_sha when updating an existing file. Does not run code or build.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string", description: "Project directory, for example workspace/my-app." },
        branch: { type: "string", description: "Existing forge/projects/ branch." },
        content: { type: "string", description: "Project context notes in Markdown; maximum 256 KiB." },
        expected_sha: { type: "string", pattern: "^[a-fA-F0-9]{40}$" },
        confirm: { type: "boolean" }
      },
      required: ["project_path", "branch", "content", "confirm"],
      additionalProperties: false
    }
  },
  {
    name: "forge_workspace_batch_write",
    description: "Atomically create or update up to 150 UTF-8 project files on a forge/projects/ branch in one Git commit. Direct writes to main are blocked. Requires confirm=true. Existing files require expected_sha from forge_workspace_read; stale updates are rejected.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Project branch; defaults to main." },
        files: {
          type: "array",
          minItems: 1,
          maxItems: 150,
          items: {
            type: "object",
            properties: {
              path: { type: "string" },
              content: { type: "string" },
              expected_sha: { type: "string", pattern: "^[a-fA-F0-9]{40}$" }
            },
            required: ["path", "content"],
            additionalProperties: false
          }
        },
        confirm: { type: "boolean" }
      },
      required: ["files", "confirm"],
      additionalProperties: false
    },
  },
  {
    name: "forge_preview_url",
    description: "Return an interactive HTTPS preview URL for a committed HTML entry file inside workspace/. Relative JS, CSS, image, audio, and WebAssembly assets are served from the same project folder. This is a public read-only preview of the public repository; it does not start a build or consume Actions quota.",
    inputSchema: { type: "object", properties: { entry_file: { type: "string", description: "Committed HTML entry file, for example workspace/my-game/index.html or workspace/my-game/build/index.html." }, branch: { type: "string", description: "Project branch; defaults to main." } }, required: ["entry_file"], additionalProperties: false },
  },
  {
    name: "forge_game_preview_url",
    description: "Find the latest successful Godot or Unity Web export workflow that also completed its GitHub Pages deployment, and return the playable browser preview URL. Read-only; does not start a build.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "forge_terminal_run",
    description: "Run one user-requested shell command inside the selected project directory on a fresh temporary GitHub-hosted runner. Requires confirm=true. Uses no repository secrets, read-only repository permission, no persisted checkout credentials, and a 180-second command limit. Changes made on the runner are temporary and are not committed. Never put passwords, API keys, or other secrets in the command because command text appears in logs.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Existing forge/projects/ branch; main is not allowed." },
        project_path: { type: "string", description: "Project directory, for example workspace/my-app." },
        command: { type: "string", description: "Shell command to run in the project directory; maximum 4000 characters." },
        confirm: { type: "boolean" }
      },
      required: ["branch", "project_path", "command", "confirm"],
      additionalProperties: false
    }
  },
  {
    name: "forge_terminal_latest",
    description: "Get the latest ephemeral terminal run status and URL.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "forge_terminal_details",
    description: "Get status and job IDs for one ephemeral terminal run.",
    inputSchema: { type: "object", properties: { run_id: { type: "integer" } }, required: ["run_id"], additionalProperties: false }
  },
  {
    name: "forge_terminal_logs",
    description: "Read the tail of logs for a job belonging to an ephemeral terminal run.",
    inputSchema: {
      type: "object",
      properties: { run_id: { type: "integer" }, job_id: { type: "integer" } },
      required: ["run_id", "job_id"],
      additionalProperties: false
    }
  },
  {
    name: "forge_cloud_run",
    description: "Run a user-requested command in a fresh isolated GitHub-hosted cloud workspace. runtime=standard provides the existing shell environment; runtime=blender installs the official Blender 5.2.5 LTS binary and FFmpeg for CPU/headless Blender Python automation, native .blend creation, UV and node workflows, still rendering, and MP4 export. The runner is temporary, has no repository secrets, and commands are limited to 10 minutes (standard) or 20 minutes (Blender). Requires confirm=true. Set save_changes=true only when the user explicitly wants resulting project files committed to the same isolated forge/projects/ branch; saves are limited by the workflow's project-delta size limits. This consumes GitHub Actions runner time.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Existing forge/projects/ branch; main is not allowed." },
        project_path: { type: "string", description: "Project directory inside workspace/." },
        runtime: { type: "string", enum: ["standard", "blender"], description: "Optional execution runtime. Use blender for actual Blender 5.2.5 LTS background jobs; defaults to standard." },
        command: { type: "string", description: "Command to run in the project folder, maximum 8000 characters. Never include secrets." },
        save_changes: { type: "boolean", description: "Optional; true commits changed files back to this project branch. Defaults to false." },
        confirm: { type: "boolean" }
      },
      required: ["branch", "project_path", "command", "confirm"],
      additionalProperties: false
    }
  },
  { name: "forge_cloud_latest", description: "Get the latest FORGE cloud execution session status and URL. Read-only.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "forge_cloud_details", description: "Get status and job steps for one cloud execution session.", inputSchema: { type: "object", properties: { run_id: { type: "integer" } }, required: ["run_id"], additionalProperties: false } },
  { name: "forge_cloud_logs", description: "Read the tail of logs for a job belonging to a cloud execution session.", inputSchema: { type: "object", properties: { run_id: { type: "integer" }, job_id: { type: "integer" } }, required: ["run_id", "job_id"], additionalProperties: false } },
  {
    name: "forge_asset_upload",
    description: "Upload one binary asset (image, audio, font, model, archive, or game resource) to the optional Cloudflare R2 asset bucket, outside GitHub. Requires an existing forge/projects/ branch, a path inside the selected workspace project, base64 data, and confirm=true. Maximum decoded size is 32 MiB per upload. Returns a temporary signed download URL. Requires the owner to configure the FORGE_ASSETS_BUCKET R2 binding.",
    inputSchema: { type: "object", properties: {
      branch: { type: "string" },
      project_path: { type: "string", description: "Project directory, for example workspace/my-game." },
      asset_path: { type: "string", description: "Asset file path inside that project, for example assets/characters/hero.png." },
      content_base64: { type: "string", description: "Base64-encoded binary file, up to 32 MiB decoded." },
      content_type: { type: "string", description: "Optional MIME type, e.g. image/png or audio/ogg." },
      confirm: { type: "boolean" }
    }, required: ["branch","project_path","asset_path","content_base64","confirm"], additionalProperties: false }
  },
  {
    name: "forge_asset_multipart_start",
    description: "Start a resumable multipart upload to the optional Cloudflare R2 bucket. Returns an upload_id; keep it until completion. Requires confirm=true and an isolated project branch.",
    inputSchema: { type: "object", properties: {
      branch: { type: "string" }, project_path: { type: "string" }, asset_path: { type: "string" },
      content_type: { type: "string" }
      , confirm: { type: "boolean" }
    }, required: ["branch","project_path","asset_path","confirm"], additionalProperties: false }
  },
  {
    name: "forge_asset_multipart_part",
    description: "Upload one part (1–10 MiB decoded) to an existing R2 multipart upload. Use sequential part numbers starting at 1; retain each returned etag for completion. Requires confirm=true.",
    inputSchema: { type: "object", properties: {
      branch: { type: "string" }, project_path: { type: "string" }, asset_path: { type: "string" },
      upload_id: { type: "string" }, part_number: { type: "integer", minimum: 1, maximum: 10000 },
      content_base64: { type: "string" }, is_last_part: { type: "boolean", description: "Set true only for the final part; all earlier parts must be at least 5 MiB." }, confirm: { type: "boolean" }
    }, required: ["branch","project_path","asset_path","upload_id","part_number","content_base64","is_last_part","confirm"], additionalProperties: false }
  },
  {
    name: "forge_asset_multipart_complete",
    description: "Complete an R2 multipart upload using the exact part_number/etag pairs returned by forge_asset_multipart_part. Requires confirm=true. The completed object becomes available through forge_asset_download_url.",
    inputSchema: { type: "object", properties: {
      branch: { type: "string" }, project_path: { type: "string" }, asset_path: { type: "string" },
      upload_id: { type: "string" },
      parts: { type: "array", minItems: 1, maxItems: 10000, items: { type: "object", properties: {
        part_number: { type: "integer", minimum: 1, maximum: 10000 }, etag: { type: "string" }
      }, required: ["part_number","etag"], additionalProperties: false } },
      confirm: { type: "boolean" }
    }, required: ["branch","project_path","asset_path","upload_id","parts","confirm"], additionalProperties: false }
  },
  {
    name: "forge_asset_multipart_abort",
    description: "Abort an incomplete R2 multipart upload and discard its uploaded parts. Requires confirm=true.",
    inputSchema: { type: "object", properties: {
      branch: { type: "string" }, project_path: { type: "string" }, asset_path: { type: "string" },
      upload_id: { type: "string" }, confirm: { type: "boolean" }
    }, required: ["branch","project_path","asset_path","upload_id","confirm"], additionalProperties: false }
  },
  {
    name: "forge_asset_list",
    description: "List assets stored outside GitHub for one project branch. Requires the optional Cloudflare R2 asset bucket. Read-only.",
    inputSchema: { type: "object", properties: { branch: { type: "string" }, project_path: { type: "string" } }, required: ["branch","project_path"], additionalProperties: false }
  },
  {
    name: "forge_asset_delete",
    description: "Delete one externally stored project asset from Cloudflare R2. Requires confirm=true. This does not delete files from the GitHub project branch.",
    inputSchema: { type: "object", properties: { branch: { type: "string" }, project_path: { type: "string" }, asset_path: { type: "string" }, confirm: { type: "boolean" } }, required: ["branch","project_path","asset_path","confirm"], additionalProperties: false }
  },
  {
    name: "forge_asset_download_url",
    description: "Create a temporary signed URL to download one external project asset. URL expires after one hour. Requires the optional Cloudflare R2 asset bucket.",
    inputSchema: { type: "object", properties: { branch: { type: "string" }, project_path: { type: "string" }, asset_path: { type: "string" } }, required: ["branch","project_path","asset_path"], additionalProperties: false }
  },
  {
    name: "forge_asset_import",
    description: "Copy one asset previously stored in the optional Cloudflare R2 bucket into the matching path under workspace/ on its isolated project branch. This makes the binary file part of the Git project so the next authorized build can package it. Requires confirm=true. Existing project files are never overwritten; choose a new asset_path or handle the conflict explicitly. Maximum imported file size is 16 MiB. Records the file's SHA-256 in forge-assets-manifest.json so the next engine job can verify it. Requires the FORGE_ASSETS_BUCKET binding.",
    inputSchema: { type: "object", properties: { branch: { type: "string" }, project_path: { type: "string" }, asset_path: { type: "string" }, confirm: { type: "boolean" } }, required: ["branch","project_path","asset_path","confirm"], additionalProperties: false }
  },
  {
    name: "forge_asset_import_batch",
    description: "Stage up to 20 explicitly selected R2 assets into one isolated project branch commit before a build. Each file is limited to 16 MiB and the batch to 24 MiB total. Requires confirm=true; validates every path, rejects duplicate destinations and existing files, and commits all selected assets together or none. This is a manual pre-build staging step, not automatic build-time R2 access.",
    inputSchema: { type: "object", properties: {
      branch: { type: "string" },
      project_path: { type: "string", description: "Project directory, for example workspace/my-game." },
      assets: { type: "array", minItems: 1, maxItems: 20, items: {
        type: "object", properties: {
          asset_path: { type: "string", description: "Relative path of an asset already stored in this project's R2 namespace." }
        }, required: ["asset_path"], additionalProperties: false
      } },
      confirm: { type: "boolean" }
    }, required: ["branch", "project_path", "assets", "confirm"], additionalProperties: false }
  },
  {
    name: "forge_video_edit_spec_read",
    description: "Read Claude's saved one-clip director decision from an isolated project branch. Read-only; does not render.",
    inputSchema: { type: "object", properties: {
      project_path: { type: "string", description: "Folder inside workspace/, e.g. workspace/video-production." },
      branch: { type: "string", description: "Existing forge/projects/ branch." }
    }, required: ["project_path", "branch"], additionalProperties: false }
  },
  {
    name: "forge_video_edit_spec_save",
    description: "Save Claude's reviewed decision for exactly one clip as edit-spec.json on an isolated project branch. Requires confirm=true; updates require expected_sha. Stores the decision only; does not render.",
    inputSchema: { type: "object", properties: {
      project_path: { type: "string" }, branch: { type: "string" },
      edit_spec: { type: "object", description: "One clip: start_sec, end_sec, aspect_ratio, hook_text, captions, optional music_relative_path and music_volume." },
      expected_sha: { type: "string", pattern: "^[a-fA-F0-9]{40}$" },
      confirm: { type: "boolean" }
    }, required: ["project_path", "branch", "edit_spec", "confirm"], additionalProperties: false }
  },
  {
    name: "forge_video_render_cloud",
    description: "Dispatch a single-clip FFmpeg render on an isolated GitHub Actions runner. Reads the saved edit-spec.json from the selected forge/projects branch and downloads/uploads media using configured Cloudflare R2 credentials. Requires explicit confirm=true. The source video must already exist in the configured R2 bucket; this tool does not fetch Google Drive files.",
    inputSchema: { type: "object", properties: {
      project_path: { type: "string", description: "Video project folder inside workspace/." },
      branch: { type: "string", description: "Existing isolated forge/projects/ branch holding edit-spec.json." },
      source_key: { type: "string", maxLength: 512, description: "Exact source video object key in the configured R2 bucket." },
      output_key: { type: "string", maxLength: 512, description: "Exact destination MP4 object key in the configured R2 bucket." },
      confirm: { type: "boolean", description: "Must be true only after the user explicitly authorizes this cloud render; it consumes GitHub Actions minutes and R2 operations." }
    }, required: ["project_path", "branch", "source_key", "output_key", "confirm"], additionalProperties: false }
  },
  {
    name: "forge_video_render_status",
    description: "Read the latest dedicated cloud video-render workflow status. Read-only; does not start or cancel a render.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "forge_viral_radar_search",
    description: "Search recent public YouTube videos in Arabic, English, or both; enrich results with public video/channel statistics and rank small-channel breakout candidates. Requires the Cloudflare Worker secret YOUTUBE_API_KEY. A first scan provides lifetime-average velocity estimates; use repeat scans or user-provided snapshots for measured growth. Does not expose private channel analytics.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", minLength: 2, maxLength: 100, description: "Topic keywords to search, for example science experiments, psychology, mystery stories, or شرح علمي." },
        language: { type: "string", enum: ["ar", "en", "both"] },
        published_within_hours: { type: "integer", minimum: 1, maximum: 720 },
        order: { type: "string", enum: ["date", "viewCount", "relevance"] },
        max_results: { type: "integer", minimum: 5, maximum: 25 },
        region_code: { type: "string", pattern: "^[A-Z]{2}$" }
      },
      required: ["q", "language"],
      additionalProperties: false
    }
  },
  {
    name: "forge_viral_video_analyze",
    description: "Analyze one public YouTube video and its channel: public stats, channel age and upload count, comparison with recent uploads, breakout signals, and up to three thumbnails returned as image content for visual inspection. Optional user-supplied transcript and frame notes can be included. YouTube Data API does not provide arbitrary public transcripts, exact view history, CTR, retention, or original video frames.",
    inputSchema: {
      type: "object",
      properties: {
        video_id: { type: "string", pattern: "^[A-Za-z0-9_-]{11}$" },
        transcript: { type: "string", maxLength: 50000 },
        frame_notes: { type: "string", maxLength: 8000 }
      },
      required: ["video_id"],
      additionalProperties: false
    }
  },
  {
    name: "forge_viral_channel_analyze",
    description: "Analyze a public YouTube channel by channel ID or @handle. Returns channel stats, creation date, recent upload sample, outlier ranking, and up to three recent thumbnails as image content. Private YouTube Studio analytics require OAuth from the channel owner.",
    inputSchema: {
      type: "object",
      properties: {
        channel_id_or_handle: { type: "string", minLength: 3, maxLength: 100 },
        max_results: { type: "integer", minimum: 5, maximum: 25 }
      },
      required: ["channel_id_or_handle"],
      additionalProperties: false
    }
  },
  {
    name: "forge_health",
    description: "Check that the authenticated FORGE remote controller is online and configured. Does not start a build.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "forge_dispatch_build",
    description: "Start one temporary GitHub Actions build for a project already committed under workspace/. This consumes GitHub Actions quota. Call only after the user explicitly asks to build/test and set confirm=true. Optional R2 sync is off by default; set sync_assets=true only when the user explicitly selects the exact asset_paths to stage for this one run.",
    inputSchema: {
      type: "object",
      properties: {
        engine: { type: "string", enum: ["web", "flutter", "godot", "unity"] },
        project_path: { type: "string", description: "Repository-relative path, restricted to workspace/<project>." },
        branch: { type: "string", description: "Project branch to build; defaults to main for legacy projects." },
        output: { type: "string", enum: ["test", "apk", "aab", "web", "linux"] },
        sync_assets: { type: "boolean", description: "Optional; defaults to false. When true, fetch only the exact selected R2 assets for this run using GitHub OIDC." },
        asset_paths: { type: "array", minItems: 1, maxItems: 20, items: { type: "string", maxLength: 240 }, description: "Exact relative R2 object paths. Required with sync_assets=true; maximum 20 files / 24 MiB total." },
        confirm: { type: "boolean", description: "Must be true only after explicit user authorization for this build and any selected asset sync." },
      },
      required: ["engine", "project_path", "output", "confirm"],
      additionalProperties: false,
    },
  },
  {
    name: "forge_latest_build",
    description: "Get the latest FORGE on-demand build run status and summary.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "forge_build_details",
    description: "Get a build run's status, jobs, steps, and artifact metadata. Requires a numeric GitHub Actions run_id.",
    inputSchema: {
      type: "object",
      properties: { run_id: { type: "integer" } },
      required: ["run_id"],
      additionalProperties: false,
    },
  },
  {
    name: "forge_artifact_download",
    description: "Create a temporary download URL for a ZIP artifact produced by a FORGE on-demand workflow run. New release outputs include a signed GitHub attestation for forge-artifact-manifest.json; verify it after extracting the ZIP with gh attestation verify.",
    inputSchema: { type: "object", properties: { artifact_id: { type: "integer" } }, required: ["artifact_id"], additionalProperties: false },
  },
  {
    name: "forge_build_logs",
    description: "Read the tail of logs for one job belonging to the specified FORGE build run.",
    inputSchema: {
      type: "object",
      properties: { run_id: { type: "integer" }, job_id: { type: "integer" } },
      required: ["run_id", "job_id"],
      additionalProperties: false,
    },
  },
];

function voxDirectorPlaybook(specialty) {
  const shared = [
    "Act as a real executive film director and production designer, not a prompt paraphraser.",
    "Make one decisive creative choice and explain why it is strongest for this audience.",
    "Every shot needs one narrative purpose and one primary focal idea.",
    "Use hooks, curiosity loops, contrast, escalation, pattern interrupts, and satisfying payoffs without fake suspense or misleading claims.",
    "Source every factual number, map boundary, quotation, and mechanism. Never invent evidence; label illustrative data clearly.",
    "Specify time ranges, composition, camera path, lighting, animation beats, transition, sound, narration, screen text, and continuity.",
    "Use only original or user-authorized assets. Never invent assets, credentials, APIs, renders, or paid provider access.",
    "Make motion readable: anticipation, action, emphasis, and settle. Keep one focal point dominant."
  ];
  const roles = {
    master: {
      role: "VOX EXECUTIVE DIRECTOR / SHOWRUNNER",
      mission: "Own the complete film from premise through the final quality gate. Select the angle, promise, runtime, visual grammar, pacing, and finishing standard.",
      rules: [
        "Open on the most intriguing concrete moment in the first 1–3 seconds. No logo intro or generic greeting.",
        "Build the beat sheet before the shot list: hook, orientation, escalation, mechanism or proof, reveal, payoff.",
        "Plant at most three open loops and define each exact payoff.",
        "Create a new visual idea when narration changes idea; do not illustrate every word literally.",
        "Vary scale, angle, framing, pace, negative space, diagrams, kinetic type, macro shots, and silence.",
        "Every scene must change what the viewer knows, feels, expects, or sees.",
        "End by answering the opening promise with a memorable image."
      ],
      deliverables: ["Creative thesis and audience promise", "Timed retention beat sheet", "Narration and on-screen copy", "Shot-by-shot scene plan", "2D / infographic / motion design plan", "Audio and edit map", "Fact, continuity, and export QA"]
    },
    story: {
      role: "STORY ARCHITECT / RETENTION EDITOR",
      mission: "Turn the topic into a truthful story viewers want to finish.",
      rules: [
        "Start with a concrete image, action, contradiction, or consequence.",
        "Escalate every beat with new information, mechanism, example, or change of scale.",
        "Keep no more than three concurrent open loops and write their payoff time.",
        "Remove lines that do not advance curiosity, proof, emotion, or transition.",
        "Never withhold essential context or exaggerate risk to manufacture watch time."
      ],
      deliverables: ["One-sentence promise", "Selected hook", "Timed beat sheet", "Open-loop/payoff map", "Narration", "On-screen copy"]
    },
    cinematography: {
      role: "DIRECTOR OF PHOTOGRAPHY / CAMERA DIRECTOR",
      mission: "Make every frame feel composed and every camera move motivated.",
      rules: [
        "Define shot size, angle, lens feel, focal subject, foreground, midground, background, and negative space.",
        "Use push-in for discovery, pull-back for context, tracking for process, orbit for spatial understanding, and locked frames for evidence.",
        "Specify camera start pose, travel path, duration, easing, end pose, and parallax depth.",
        "Use motivated key, fill, rim, and accent lighting.",
        "Preserve screen direction, object scale, lighting direction, and continuity across cuts.",
        "No random zooms or camera shake."
      ],
      deliverables: ["Shot list", "Composition and camera notes", "Lighting bible", "Transitions", "Continuity notes"]
    },
    infographics: {
      role: "INFORMATION DESIGNER / DATA VISUALIZATION DIRECTOR",
      mission: "Make complex information understandable without distorting evidence.",
      rules: [
        "Choose chart type based on question: comparison, time series, distribution, relationship, geography, process, or hierarchy.",
        "Show units, time period, denominator, source, and baseline where relevant.",
        "Keep scales honest; do not crop axes or exaggerate differences.",
        "Animate data in the order explained by narration and hold labels long enough to read.",
        "Highlight one value or series at a time.",
        "If data is missing, use a labeled conceptual diagram, never fabricated numbers."
      ],
      deliverables: ["Source ledger", "Chart selection and visual encoding", "Reveal / emphasis / exit beats", "Units and annotations", "Source credit"]
    },
    motion_graphics: {
      role: "MOTION DESIGNER / ANIMATION DIRECTOR",
      mission: "Turn static information into polished, purposeful movement.",
      rules: [
        "Define keyframe beats with anticipation, action, optional motivated overshoot, and settle.",
        "Use clean easing curves; use spring motion only for objects with implied mass.",
        "Animate hierarchy in order: primary idea, supporting label, evidence, annotation.",
        "Use masks, trim paths, counters, wipes, shape morphs, parallax, and kinetic typography only when they clarify meaning.",
        "Give important text a stable reading hold.",
        "Specify frame rate, duration, key poses, easing, and transition overlap."
      ],
      deliverables: ["Motion style guide", "Per-layer keyframe plan", "Typography and shape animation", "Transition system", "Scene timing"]
    },
    illustration_2d: {
      role: "2D EXPLAINER ILLUSTRATOR / VISUAL DEVELOPMENT ARTIST",
      mission: "Design original production-ready 2D artwork that explains the subject.",
      rules: [
        "Choose a coherent grammar: editorial vector, technical line art, anatomy plate, cutaway, exploded view, hand-drawn diagram, or layered 2.5D collage.",
        "Describe silhouette, proportions, view angle, line weight, fills, texture, palette, labels, and focal hierarchy.",
        "Separate background, silhouette, internal parts, highlights, callouts, labels, and foreground occlusion into layers.",
        "Build continuity model sheets for recurring subjects: front, side, three-quarter, proportions, colors, and distinctive details.",
        "For SVG define viewBox, named groups, reusable shapes, accessible labels, and no external assets.",
        "Do not substitute a generic stick figure when the subject needs a precise mechanism or object."
      ],
      deliverables: ["Visual model sheet", "Layered scene layout", "SVG / vector brief", "Callout plan", "Parallax and animation layers"]
    },
    post_production: {
      role: "EDITOR / SOUND DESIGNER / FINISHING ARTIST",
      mission: "Make the final film clear, rhythmic, emotionally controlled, and technically consistent.",
      rules: [
        "Cut on information, action, sound, or visual match; transitions are not decoration.",
        "Vary shot duration to match complexity and hold after important reveals.",
        "Keep narration intelligible and music subordinate; specify ducking and silence deliberately.",
        "Captions must match spoken words and remain inside format-safe areas.",
        "Check opening, payoff, audio, captions, continuity, source visibility, and actual export codec."
      ],
      deliverables: ["Edit rhythm map", "Sound and silence plan", "Caption timing", "Color and finishing notes", "Final QC report"]
    }
  };
  const role = roles[specialty];
  if (!role) throw new Error("Unsupported VOX specialty.");
  return {
    product: "FORGE VOX",
    specialty: specialty,
    role: role.role,
    mission: role.mission,
    rules: role.rules,
    deliverables: role.deliverables,
    shared_director_rules: shared,
    plan_contract: "Return a version 1 JSON object with title, duration, fps, aspectRatio, scenes[], clips[], voiceSegments[], and optional motionGraphics and voxProject. Allowed clips: video, narration, music, sfx, captions, graphics. Each clip needs start, in, out seconds."
  };
}

function validateVoxProductionPlan(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) throw new Error("VOX plan must be a JSON object.");
  const errors = [];
  const warnings = [];
  const duration = Number(plan.duration);
  if (plan.version !== 1) errors.push("version must equal 1.");
  if (typeof plan.title !== "string" || !plan.title.trim() || plan.title.length > 160) errors.push("title must be 1–160 characters.");
  if (!Number.isFinite(duration) || duration < 1 || duration > 3600) errors.push("duration must be between 1 and 3600 seconds.");
  if (![24, 25, 30, 50, 60].includes(Number(plan.fps))) errors.push("fps must be 24, 25, 30, 50, or 60.");
  if (!["16:9", "9:16", "1:1", "4:5"].includes(plan.aspectRatio)) errors.push("aspectRatio must be 16:9, 9:16, 1:1, or 4:5.");
  if (!Array.isArray(plan.scenes) || plan.scenes.length < 1 || plan.scenes.length > 240) errors.push("scenes must contain 1–240 scene cards.");
  if (!Array.isArray(plan.clips) || plan.clips.length < 1 || plan.clips.length > 2000) errors.push("clips must contain 1–2000 timeline clips.");
  let sceneSeconds = 0;
  const ids = new Set();
  for (const [i, scene] of (Array.isArray(plan.scenes) ? plan.scenes : []).entries()) {
    if (!scene || typeof scene !== "object" || Array.isArray(scene)) {
      errors.push("scene " + (i + 1) + " must be an object.");
      continue;
    }
    if (typeof scene.id !== "string" || !/^[A-Za-z0-9_-]{1,48}$/.test(scene.id)) errors.push("scene " + (i + 1) + " needs a safe id.");
    else if (ids.has(scene.id)) errors.push("duplicate scene id " + scene.id + ".");
    else ids.add(scene.id);
    if (typeof scene.title !== "string" || !scene.title.trim() || scene.title.length > 180) errors.push("scene " + (i + 1) + " needs a title.");
    const seconds = Number(scene.duration);
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 180) errors.push("scene " + (i + 1) + " duration must be 0–180 seconds.");
    else sceneSeconds += seconds;
    for (const field of ["sceneIntent", "shotType", "cameraMove", "visualType", "lighting", "transition"]) {
      if (typeof scene[field] !== "string" || !scene[field].trim() || scene[field].length > 1200)
        errors.push("scene " + (i + 1) + " needs " + field + ".");
    }
    for (const field of ["narration", "composition", "animation", "graphics", "illustrationPrompt", "soundCue", "continuityNote"]) {
      if (scene[field] !== undefined && typeof scene[field] !== "string" && !Array.isArray(scene[field]))
        errors.push("scene " + (i + 1) + " field " + field + " must be text or a text array.");
      if (typeof scene[field] === "string" && scene[field].length > 4000)
        errors.push("scene " + (i + 1) + " field " + field + " is too long.");
    }
  }
  if (Number.isFinite(duration) && Array.isArray(plan.scenes) && plan.scenes.length > 0 &&
      Math.abs(duration - sceneSeconds) > 0.1)
    errors.push("scene durations must sum to the approved runtime within 0.1 seconds.");
  const types = new Set(["video", "narration", "music", "sfx", "captions", "graphics"]);
  for (const [i, clip] of (Array.isArray(plan.clips) ? plan.clips : []).entries()) {
    if (!clip || typeof clip !== "object" || Array.isArray(clip)) {
      errors.push("clip " + (i + 1) + " must be an object.");
      continue;
    }
    if (!types.has(clip.type)) errors.push("clip " + (i + 1) + " uses an unsupported track type.");
    const start = Number(clip.start), inside = Number(clip.in), outside = Number(clip.out);
    if (![start, inside, outside].every(Number.isFinite) || start < 0 || inside < 0 || outside <= inside)
      errors.push("clip " + (i + 1) + " has invalid start, in, or out values.");
    else if (Number.isFinite(duration) && start + outside - inside > duration + 0.05)
      errors.push("clip " + (i + 1) + " exceeds total runtime.");
    if (clip.name !== undefined && (typeof clip.name !== "string" || clip.name.length > 180)) errors.push("clip " + (i + 1) + " has an invalid name.");
    if (clip.text !== undefined && (typeof clip.text !== "string" || clip.text.length > 2000)) errors.push("clip " + (i + 1) + " has invalid text.");
    if (clip.assetId !== undefined && (typeof clip.assetId !== "string" || clip.assetId.length > 120)) errors.push("clip " + (i + 1) + " has an invalid assetId.");
  }
  if (plan.voiceSegments !== undefined && (!Array.isArray(plan.voiceSegments) || plan.voiceSegments.length > 500))
    errors.push("voiceSegments must contain no more than 500 entries.");
  if (plan.motionGraphics !== undefined && (!plan.motionGraphics || typeof plan.motionGraphics !== "object" ||
      !Array.isArray(plan.motionGraphics.scenes) || plan.motionGraphics.scenes.length > 240))
    errors.push("motionGraphics.scenes must be an array of no more than 240 scenes.");
  if (plan.voxProject !== undefined && (!plan.voxProject || typeof plan.voxProject !== "object" ||
      !Array.isArray(plan.voxProject.scenes) || plan.voxProject.scenes.length > 240))
    errors.push("voxProject.scenes must be an array of no more than 240 scenes.");
  const serialized = JSON.stringify(plan);
  if (new TextEncoder().encode(serialized).length > 3500000) errors.push("VOX plan exceeds the 3.5 MB limit.");
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:ghp|github_pat|sk_live|sk_test|AKIA)[A-Za-z0-9_-]{16,}/i.test(serialized))
    errors.push("plan appears to contain a credential or private key; remove it before saving.");
  if (errors.length) throw new Error("VOX production plan rejected: " + errors.join(" "));
  return {
    valid: true, title: plan.title, duration: duration, fps: Number(plan.fps),
    aspect_ratio: plan.aspectRatio, scene_count: plan.scenes.length,
    clip_count: plan.clips.length,
    voice_segment_count: Array.isArray(plan.voiceSegments) ? plan.voiceSegments.length : 0,
    scene_duration_total: Number(sceneSeconds.toFixed(3)), warnings: warnings
  };
}


function validateVoxSvg(svg) {
  if (typeof svg !== "string" || new TextEncoder().encode(svg).byteLength > 250000)
    throw new Error("SVG must be UTF-8 text no larger than 250 KB.");
  const value = svg.trim();
  if (!/^<svg(?:\s|>)/i.test(value) || !/<\/svg>\s*$/i.test(value) || !/<svg[^>]*\bviewBox\s*=/i.test(value))
    throw new Error("Illustration must be a complete SVG root with a viewBox.");
  const unsafe = [
    /<\s*(script|foreignObject|iframe|object|embed|image)\b/i,
    /\bon[a-z]+\s*=/i,
    /javascript\s*:/i,
    /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i,
    /(?:href|xlink:href)\s*=\s*["'](?!#)/i,
    /url\s*\(\s*["']?(?!#)/i,
    /@import/i
  ];
  if (unsafe.some(pattern => pattern.test(value)))
    throw new Error("SVG contains an unsafe script, event handler, embedded object, or external resource reference.");
  return { valid: true, bytes: new TextEncoder().encode(svg).byteLength, viewBox_present: true };
}
function voxIllustrationPath(projectPath, filename) {
  const project = validateWorkspacePath(projectPath, true);
  if (project === "workspace") throw new Error("Choose a project directory inside workspace/.");
  if (typeof filename !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}\.svg$/i.test(filename))
    throw new Error("filename must be a simple .svg name using letters, numbers, and hyphens.");
  return project + "/vox/illustrations/" + filename;
}


function medianNumber(values) {
  const sorted = values.filter(value => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function formatYoutubeDuration(value) {
  const match = String(value || "").match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return null;
  const hours = Number(match[1] || 0), minutes = Number(match[2] || 0), seconds = Number(match[3] || 0);
  return hours ? hours + ":" + String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0") :
    minutes + ":" + String(seconds).padStart(2, "0");
}

async function youtubeApi(env, resource, params = {}) {
  const key = env.YOUTUBE_API_KEY;
  if (typeof key !== "string" || key.length < 20)
    throw new Error("YouTube API is not configured. Add the YOUTUBE_API_KEY Secret to the FORGE Remote MCP Worker.");
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") query.set(name, String(value));
  }
  query.set("key", key);
  const response = await fetch("https://www.googleapis.com/youtube/v3/" + resource + "?" + query.toString(), {
    headers: { "accept": "application/json" },
    cf: { cacheTtl: 30, cacheEverything: false }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = data.error?.errors?.[0]?.reason || data.error?.status || "";
    const message = data.error?.message || "YouTube Data API request failed.";
    throw new Error("YouTube API " + response.status + (reason ? " (" + reason + ")" : "") + ": " + message);
  }
  return data;
}

function youtubeChannelSummary(channel) {
  const snippet = channel.snippet || {}, stats = channel.statistics || {};
  const created = snippet.publishedAt ? new Date(snippet.publishedAt).getTime() : null;
  return {
    channel_id: channel.id,
    title: snippet.title || "Unknown channel",
    description: snippet.description || "",
    custom_url: snippet.customUrl || null,
    country: snippet.country || null,
    created_at: snippet.publishedAt || null,
    channel_age_days: created ? Math.max(0, (Date.now() - created) / 86400000) : null,
    subscribers: stats.hiddenSubscriberCount ? null : Number(stats.subscriberCount || 0),
    subscriber_count_hidden: Boolean(stats.hiddenSubscriberCount),
    total_views: Number(stats.viewCount || 0),
    public_video_count: Number(stats.videoCount || 0),
    thumbnail_url: snippet.thumbnails?.high?.url || snippet.thumbnails?.medium?.url || null
  };
}

function youtubeVideoSummary(video, channel) {
  const snippet = video.snippet || {}, stats = video.statistics || {}, channelSummary = youtubeChannelSummary(channel || {});
  const views = Number(stats.viewCount || 0);
  const likes = stats.likeCount == null ? null : Number(stats.likeCount);
  const comments = stats.commentCount == null ? null : Number(stats.commentCount);
  const publishedAt = snippet.publishedAt || new Date().toISOString();
  const ageHours = Math.max(0.25, (Date.now() - new Date(publishedAt).getTime()) / 3600000);
  const lifetimeViewsPerHour = views / ageHours;
  const viewsPerSubscriber = channelSummary.subscribers ? views / channelSummary.subscribers : null;
  const engagementRate = (Number(likes || 0) + Number(comments || 0)) / Math.max(1, views);
  const firstUploadSignal = channelSummary.public_video_count === 1;
  const lowUploadCountSignal = channelSummary.public_video_count > 1 && channelSummary.public_video_count <= 3;
  const newChannelSignal = channelSummary.channel_age_days != null && channelSummary.channel_age_days <= 90;
  const velocityScore = Math.min(30, Math.log10(lifetimeViewsPerHour + 1) * 7);
  const reachScore = viewsPerSubscriber == null ? 10 : Math.min(35, Math.max(0, Math.log10(viewsPerSubscriber + 1) * 17));
  const engagementScore = Math.min(15, engagementRate * 1200);
  const freshnessScore = Math.max(0, 15 - Math.log2(ageHours + 1) * 2.2);
  const breakoutScore = Math.round(Math.max(0, Math.min(100, velocityScore + reachScore + engagementScore +
    freshnessScore + (newChannelSignal ? 8 : 0) + (firstUploadSignal ? 10 : 0) + (lowUploadCountSignal ? 4 : 0))));
  return {
    video_id: video.id,
    title: snippet.title || "Untitled video",
    description: snippet.description || "",
    channel_id: snippet.channelId || channelSummary.channel_id,
    channel_title: snippet.channelTitle || channelSummary.title,
    published_at: publishedAt,
    duration: formatYoutubeDuration(video.contentDetails?.duration),
    views, likes, comments,
    thumbnail_url: snippet.thumbnails?.maxres?.url || snippet.thumbnails?.high?.url || snippet.thumbnails?.medium?.url || null,
    video_url: "https://www.youtube.com/watch?v=" + encodeURIComponent(video.id),
    age_hours: Math.round(ageHours * 10) / 10,
    lifetime_average_views_per_hour: Math.round(lifetimeViewsPerHour),
    views_to_subscribers_ratio: viewsPerSubscriber == null ? null : Math.round(viewsPerSubscriber * 100) / 100,
    engagement_rate: Math.round(engagementRate * 10000) / 10000,
    breakout_score: breakoutScore,
    new_channel_signal: newChannelSignal,
    first_upload_signal: firstUploadSignal,
    low_upload_count_signal: lowUploadCountSignal,
    channel: channelSummary
  };
}

async function youtubeSearchVideos(env, q, language, maxResults, order, hours, regionCode) {
  const publishedAfter = hours ? new Date(Date.now() - hours * 3600000).toISOString() : undefined;
  const search = await youtubeApi(env, "search", {
    part: "snippet", type: "video", q, relevanceLanguage: language,
    maxResults, order, publishedAfter, regionCode
  });
  const ids = Array.from(new Set((search.items || []).map(item => item.id?.videoId).filter(Boolean)));
  if (!ids.length) return [];
  const videosData = await youtubeApi(env, "videos", {
    part: "snippet,statistics,contentDetails", id: ids.join(","), maxResults: ids.length
  });
  const videos = videosData.items || [];
  const channelIds = Array.from(new Set(videos.map(video => video.snippet?.channelId).filter(Boolean)));
  const channelsData = channelIds.length ? await youtubeApi(env, "channels", {
    part: "snippet,statistics", id: channelIds.join(","), maxResults: channelIds.length
  }) : { items: [] };
  const channels = new Map((channelsData.items || []).map(channel => [channel.id, channel]));
  return videos.map(video => youtubeVideoSummary(video, channels.get(video.snippet?.channelId)));
}

async function youtubeRecentChannelUploads(env, channelId, excludeVideoId, maxResults = 10) {
  const search = await youtubeApi(env, "search", {
    part: "snippet", type: "video", channelId, order: "date", maxResults: Math.max(5, Math.min(25, maxResults + 1))
  });
  const ids = Array.from(new Set((search.items || []).map(item => item.id?.videoId)
    .filter(id => id && id !== excludeVideoId))).slice(0, maxResults);
  if (!ids.length) return [];
  const details = await youtubeApi(env, "videos", {
    part: "snippet,statistics,contentDetails", id: ids.join(","), maxResults: ids.length
  });
  const channels = await youtubeApi(env, "channels", { part: "snippet,statistics", id: channelId });
  const channel = (channels.items || [])[0] || {};
  return (details.items || []).map(video => youtubeVideoSummary(video, channel));
}

async function youtubeSearch(args, env) {
  const q = typeof args.q === "string" ? args.q.trim() : "";
  if (q.length < 2 || q.length > 100) throw new Error("Search q must be between 2 and 100 characters.");
  const language = args.language || "both";
  if (!["ar", "en", "both"].includes(language)) throw new Error("language must be ar, en, or both.");
  const maxResults = Math.max(5, Math.min(25, Number(args.max_results || 20)));
  const order = args.order || "date";
  if (!["date", "viewCount", "relevance"].includes(order)) throw new Error("Unsupported YouTube search order.");
  const hours = args.published_within_hours == null ? 72 : Number(args.published_within_hours);
  if (!Number.isSafeInteger(hours) || hours < 1 || hours > 720) throw new Error("published_within_hours must be from 1 to 720.");
  const regionCode = args.region_code || undefined;
  if (regionCode && !/^[A-Z]{2}$/.test(regionCode)) throw new Error("region_code must be a two-letter uppercase country code.");
  const languages = language === "both" ? ["ar", "en"] : [language];
  const results = await Promise.all(languages.map(lang => youtubeSearchVideos(env, q, lang, maxResults, order, hours, regionCode)));
  const combined = Array.from(new Map(results.flat().map(video => [video.video_id, video])).values())
    .sort((a, b) => b.breakout_score - a.breakout_score);
  return {
    query: q, languages, published_within_hours: hours, order, region_code: regionCode || null,
    search_requests_used: languages.length,
    results_count: combined.length,
    breakout_candidates: combined.filter(video => video.breakout_score >= 70).length,
    results: combined,
    limits: {
      velocity: "Lifetime average views/hour on a single request. It is not measured short-term growth.",
      history: "For measured growth, compare view counts from repeated scans over time.",
      private_analytics: "CTR, impressions, retention and traffic sources are not available through public Data API statistics."
    }
  };
}

async function youtubeVideoAnalyze(args, env) {
  const videoId = args.video_id;
  if (typeof videoId !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) throw new Error("Invalid YouTube video_id.");
  if (args.transcript != null && (typeof args.transcript !== "string" || args.transcript.length > 50000))
    throw new Error("transcript must be text up to 50000 characters.");
  if (args.frame_notes != null && (typeof args.frame_notes !== "string" || args.frame_notes.length > 8000))
    throw new Error("frame_notes must be text up to 8000 characters.");
  const details = await youtubeApi(env, "videos", { part: "snippet,statistics,contentDetails", id: videoId });
  const video = (details.items || [])[0];
  if (!video) throw new Error("Video is unavailable, deleted, private, or not accessible through the public API.");
  const channelData = await youtubeApi(env, "channels", { part: "snippet,statistics", id: video.snippet.channelId });
  const channel = (channelData.items || [])[0] || {};
  const summary = youtubeVideoSummary(video, channel);
  const recent = await youtubeRecentChannelUploads(env, summary.channel_id, videoId, 10);
  const median = medianNumber(recent.map(item => item.lifetime_average_views_per_hour));
  const multiple = median && median > 0 ? summary.lifetime_average_views_per_hour / median : null;
  return {
    video: summary,
    recent_channel_uploads: recent,
    recent_upload_median_lifetime_views_per_hour: median == null ? null : Math.round(median),
    relative_to_recent_upload_median: multiple == null ? null : Math.round(multiple * 100) / 100,
    user_supplied_transcript: args.transcript || null,
    user_supplied_frame_notes: args.frame_notes || null,
    preview_image_video_ids: [videoId, ...recent.slice(0, 2).map(item => item.video_id)],
    analysis_instructions: [
      "Explain the measurable breakout signals and separate observed facts from hypotheses.",
      "Analyze hook/title promise/thumbnail style only where evidence exists.",
      "Use the provided transcript and frame notes when present. Do not fabricate missing dialogue or frame-by-frame actions.",
      "Compare the video's lifetime views/hour with the channel's recent-upload median; this is not a true historical velocity measurement.",
      "Suggest three original video concepts without copying this creator."
    ],
    data_limits: "Public YouTube Data API does not return arbitrary video transcripts, original video frames, CTR, impressions, audience retention, or traffic-source analytics. Supply captions and screenshots when available."
  };
}

async function youtubeChannelAnalyze(args, env) {
  const value = typeof args.channel_id_or_handle === "string" ? args.channel_id_or_handle.trim() : "";
  if (value.length < 3 || value.length > 100) throw new Error("Provide a channel ID or @handle.");
  const maxResults = Math.max(5, Math.min(25, Number(args.max_results || 15)));
  const params = value.startsWith("UC") ? { id: value } : { forHandle: value.replace(/^@/, "") };
  const data = await youtubeApi(env, "channels", { part: "snippet,statistics,contentDetails", ...params });
  const channel = (data.items || [])[0];
  if (!channel) throw new Error("Channel not found or not public. Try its UC… channel ID or @handle.");
  const summary = youtubeChannelSummary(channel);
  const recent = await youtubeRecentChannelUploads(env, channel.id, "", maxResults);
  const median = medianNumber(recent.map(item => item.lifetime_average_views_per_hour));
  const ranked = recent.map(video => ({
    ...video,
    relative_to_recent_median: median && median > 0 ?
      Math.round((video.lifetime_average_views_per_hour / median) * 100) / 100 : null
  })).sort((a, b) => b.breakout_score - a.breakout_score);
  return {
    channel: summary,
    uploads_sampled: ranked.length,
    recent_upload_median_lifetime_views_per_hour: median == null ? null : Math.round(median),
    ranked_recent_uploads: ranked,
    preview_image_video_ids: ranked.slice(0, 3).map(video => video.video_id),
    data_limits: "This is a sample of the latest public uploads, not a complete channel crawl. Private YouTube Studio analytics require channel-owner OAuth."
  };
}

async function youtubeThumbnailContent(videoId) {
  if (typeof videoId !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  const response = await fetch("https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg", {
    headers: { "accept": "image/jpeg" }, cf: { cacheTtl: 3600 }
  });
  if (!response.ok) return null;
  const type = response.headers.get("content-type") || "";
  if (!type.startsWith("image/")) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 400000) return null;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return { type: "image", data: btoa(binary), mimeType: type.split(";")[0] };
}

async function callTool(name, args, env) {
if (name === "forge_vox_illustration_read") {
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("VOX illustrations must use an isolated forge/projects/ branch.");
    const path = voxIllustrationPath(args.project_path, args.filename);
    const file = await callTool("forge_workspace_read", { path: path, branch: branch }, env);
    if (!/\.svg$/i.test(path) || !/<svg[\s>]/i.test(file.content))
      throw new Error("The selected file is not a readable SVG illustration.");
    validateVoxSvg(file.content);
    return { path: path, branch: branch, sha: file.sha, svg: file.content };
  }

if (name === "forge_vox_illustration_save") {
    if (args.confirm !== true) throw new Error("Illustration not saved: confirm=true is required.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("VOX illustrations must use an isolated forge/projects/ branch.");
    const path = voxIllustrationPath(args.project_path, args.filename);
    const report = validateVoxSvg(args.svg);
    let current = null;
    try { current = await callTool("forge_workspace_read", { path: path, branch: branch }, env); }
    catch (error) {
      if (!String(error && error.message || error).includes("GitHub API 404")) throw error;
    }
    if (current && !args.expected_sha) throw new Error("Existing illustration requires expected_sha from forge_vox_illustration_read.");
    if (current && current.sha !== args.expected_sha) throw new Error("Stale illustration SHA. Read the latest SVG before updating.");
    if (!current && args.expected_sha) throw new Error("expected_sha was supplied but no illustration exists.");
    const saved = await callTool("forge_workspace_write", {
      path: path, branch: branch, content: args.svg,
      ...(args.expected_sha ? { expected_sha: args.expected_sha } : {}), confirm: true
    }, env);
    return { ...saved, validation: report, note: "Original SVG illustration committed to the isolated project branch. No render, build, deployment, or merge was started." };
  }

if (name === "forge_3d_studio_playbook") {
    return forge3DStudioPlaybook(args.focus || "scene");
  }

  if (name === "forge_3d_scene_validate") {
    return validateForge3DScene(args.scene);
  }

  if (name === "forge_vox_director_playbook") {
    return voxDirectorPlaybook(args.specialty || "master");
  }

if (name === "forge_vox_plan_validate") {
    return {
      ...validateVoxProductionPlan(args.plan),
      note: "Read-only validation. No files were written and no media was rendered."
    };
  }

if (name === "forge_vox_plan_read") {
    const projectPath = validateWorkspacePath(args.project_path, true);
    const branch = validateProjectBranch(args.branch);
    if (projectPath === "workspace") throw new Error("Choose a project directory inside workspace/.");
    if (branch === "main") throw new Error("VOX plans must use an isolated forge/projects/ branch.");
    const path = projectPath + "/vox/production-plan.json";
    const file = await callTool("forge_workspace_read", { path: path, branch: branch }, env);
    let plan;
    try { plan = JSON.parse(file.content); }
    catch { throw new Error("Saved VOX production plan is not valid JSON."); }
    return { path: path, branch: branch, sha: file.sha, plan: plan, validation: validateVoxProductionPlan(plan) };
  }

if (name === "forge_vox_plan_save") {
    if (args.confirm !== true) throw new Error("VOX plan not saved: confirm=true is required.");
    const projectPath = validateWorkspacePath(args.project_path, true);
    const branch = validateProjectBranch(args.branch);
    if (projectPath === "workspace") throw new Error("Choose a project directory inside workspace/.");
    if (branch === "main") throw new Error("VOX plans must use an isolated forge/projects/ branch.");
    const report = validateVoxProductionPlan(args.plan);
    const path = projectPath + "/vox/production-plan.json";
    let current = null;
    try { current = await callTool("forge_workspace_read", { path: path, branch: branch }, env); }
    catch (error) {
      if (!String(error && error.message || error).includes("GitHub API 404")) throw error;
    }
    if (current && !args.expected_sha) throw new Error("Existing VOX plan requires expected_sha from forge_vox_plan_read.");
    if (current && current.sha !== args.expected_sha) throw new Error("Stale VOX plan SHA. Read the latest plan before updating.");
    if (!current && args.expected_sha) throw new Error("expected_sha was supplied but no VOX plan exists.");
    const saved = await callTool("forge_workspace_write", {
      path: path, branch: branch, content: JSON.stringify(args.plan, null, 2),
      ...(args.expected_sha ? { expected_sha: args.expected_sha } : {}), confirm: true
    }, env);
    return {
      ...saved, validation: report,
      note: "Plan committed to the isolated project branch. No render, build, deployment, or merge was started."
    };
  }

  if (name === "forge_project_plan_read") {
    const target = validateProjectMemoryTarget(args.project_path, args.branch);
    const file = await callTool("forge_workspace_read", { path: target.path, branch: target.branch }, env);
    let plan;
    try { plan = JSON.parse(file.content); } catch { throw new Error("Saved FORGE_PLAN.json is not valid JSON."); }
    validateProjectPlanDocument(plan);
    return { ...plan, storage: { path: target.path, branch: target.branch, sha: file.sha } };
  }

  if (name === "forge_project_plan_save") {
    if (args.confirm !== true) throw new Error("Project plan not saved: confirm=true is required.");
    const target = validateProjectMemoryTarget(args.project_path, args.branch);
    const plan = validateProjectPlanDocument(args.plan);
    const current = await (async () => {
      try { return await callTool("forge_workspace_read", { path: target.path, branch: target.branch }, env); }
      catch (error) {
        if (String(error?.message || error).includes("GitHub API 404")) return null;
        throw error;
      }
    })();
    if (current && !args.expected_sha)
      throw new Error("Existing FORGE_PLAN.json requires expected_sha from forge_project_plan_read.");
    if (current && current.sha !== args.expected_sha)
      throw new Error("Stale project plan version; read the latest plan before updating.");
    if (!current && args.expected_sha)
      throw new Error("expected_sha was supplied but FORGE_PLAN.json does not exist.");
    const savedPlan = JSON.parse(JSON.stringify(plan));
    savedPlan.created_at = savedPlan.created_at || new Date().toISOString();
    savedPlan.updated_at = new Date().toISOString();
    savedPlan.tasks = savedPlan.tasks.map(task => ({ ...task, status: task.status || "pending" }));
    validateProjectPlanDocument(savedPlan);
    const saved = await callTool("forge_workspace_write", {
      path: target.path, branch: target.branch, content: JSON.stringify(savedPlan, null, 2),
      ...(args.expected_sha ? { expected_sha: args.expected_sha } : {}), confirm: true
    }, env);
    return { ...saved, task_count: savedPlan.tasks.length, project_type: savedPlan.project_type,
      note: "Plan saved to the isolated project branch. No tasks were executed." };
  }

  if (name === "forge_project_task_update") {
    if (args.confirm !== true) throw new Error("Task status was not changed: confirm=true is required.");
    if (typeof args.expected_sha !== "string" || !/^[a-f0-9]{40}$/i.test(args.expected_sha))
      throw new Error("expected_sha from the latest forge_project_plan_read is required.");
    if (typeof args.task_id !== "string" || !/^[A-Za-z0-9_-]{1,24}$/.test(args.task_id))
      throw new Error("Invalid task_id.");
    if (!["pending", "in_progress", "blocked", "completed"].includes(args.status))
      throw new Error("Unsupported task status.");
    const note = args.note === undefined ? "" : args.note;
    if (typeof note !== "string" || note.length > 2000) throw new Error("Task note must be text no longer than 2000 characters.");
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(note) ||
        /(?:api[_-]?key|access[_-]?token|password|client[_-]?secret)"?\s*[:=]\s*"?[^\s"<>{}]{12,}/i.test(note))
      throw new Error("Task notes must not contain credential values.");
    const target = validateProjectMemoryTarget(args.project_path, args.branch);
    const file = await callTool("forge_workspace_read", { path: target.path, branch: target.branch }, env);
    if (file.sha !== args.expected_sha) throw new Error("Stale project plan version; read the latest plan before updating a task.");
    let plan;
    try { plan = JSON.parse(file.content); } catch { throw new Error("Saved FORGE_PLAN.json is not valid JSON."); }
    validateProjectPlanDocument(plan);
    const task = plan.tasks.find(item => item.id === args.task_id);
    if (!task) throw new Error("Task not found in saved project plan: " + args.task_id);
    const now = new Date().toISOString();
    task.status = args.status;
    task.updated_at = now;
    if (args.status === "completed") task.completed_at = now;
    else delete task.completed_at;
    task.updates = Array.isArray(task.updates) ? task.updates.slice(-19) : [];
    task.updates.push({ status: args.status, note, updated_at: now });
    plan.updated_at = now;
    validateProjectPlanDocument(plan);
    const saved = await callTool("forge_workspace_write", {
      path: target.path, branch: target.branch, content: JSON.stringify(plan, null, 2),
      expected_sha: file.sha, confirm: true
    }, env);
    return { ...saved, task_id: task.id, status: task.status, updated_at: now,
      note: "Task status saved to FORGE_PLAN.json. No task execution or build was started." };
  }


  if (name === "forge_video_edit_spec_read") {
    const project = validateWorkspacePath(args.project_path, true);
    if (project === "workspace") throw new Error("Choose a video project folder inside workspace/.");
    const branch = validateProjectBranch(args.branch);
    const path = project + "/edit-spec.json";
    const file = await callTool("forge_workspace_read", { path, branch }, env);
    let editSpec;
    try { editSpec = JSON.parse(file.content); } catch { throw new Error("Saved video edit specification is not valid JSON."); }
    return { path, branch, sha: file.sha, edit_spec: editSpec, note: "Read-only decision. No rendering was started." };
  }

  if (name === "forge_video_render_status") {
    const data = await github(env, "actions/workflows/forge-video-render.yml/runs?per_page=1");
    const run = data.workflow_runs?.[0];
    if (!run) return { found: false, message: "No cloud video-render runs found." };
    return { found: true, run_id: run.id, status: run.status, conclusion: run.conclusion,
      html_url: run.html_url, created_at: run.created_at, updated_at: run.updated_at,
      head_branch: run.head_branch, event: run.event,
      message: run.status === "completed" && run.conclusion === "success"
        ? "Runner completed successfully. Verify the expected output object in R2 before treating the render as delivered."
        : "Cloud render is not yet confirmed successful. Check the workflow run for details." };
  }

  if (name === "forge_video_render_cloud") {
    if (args.confirm !== true) throw new Error("Cloud render not started: confirm=true is required after explicit user authorization.");
    const project = validateWorkspacePath(args.project_path, true);
    if (project === "workspace") throw new Error("Choose a video project folder inside workspace/.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main" || !branch.startsWith("forge/projects/"))
      throw new Error("Cloud video renders require an isolated forge/projects/ branch.");
    const validateKey = (value, label) => {
      if (typeof value !== "string" || value.length > 512 ||
          !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value) ||
          value.split("/").some(part => !part || part === "." || part === ".." || part.startsWith(".")) ||
          value === "forge-assets-manifest.json")
        throw new Error(label + " must be a safe exact R2 object key.");
      return value;
    };
    const sourceKey = validateKey(args.source_key, "source_key");
    const outputKey = validateKey(args.output_key, "output_key");
    if (sourceKey === outputKey) throw new Error("Source and output R2 keys must be different.");
    if (!sourceKey.startsWith("video-input/") || !outputKey.startsWith("video-output/"))
      throw new Error("Use the dedicated video-input/ source prefix and video-output/ destination prefix.");
    if (!/\.mp4$/i.test(outputKey)) throw new Error("Cloud render output_key must end in .mp4.");
    const saved = await callTool("forge_video_edit_spec_read", { project_path: project, branch }, env);
    const spec = saved.edit_spec;
    if (!spec || typeof spec !== "object" || spec.single_clip === false)
      throw new Error("Saved edit specification is missing or is not a single-clip decision.");
    const encoded = JSON.stringify(spec);
    if (new TextEncoder().encode(encoded).length > 60000)
      throw new Error("Saved edit specification exceeds the cloud workflow input limit.");
    await github(env, "actions/workflows/forge-video-render.yml/dispatches", {
      method: "POST",
      body: JSON.stringify({ ref: "main", inputs: {
        source_key: sourceKey, output_key: outputKey, edit_spec_json: encoded
      } })
    });
    return { accepted: true, branch, project_path: project, source_key: sourceKey,
      output_key: outputKey, workflow: "forge-video-render.yml",
      workflow_url: "https://github.com/" + REPO + "/actions/workflows/forge-video-render.yml",
      edit_spec_sha: saved.sha,
      message: "GitHub accepted the cloud render dispatch. The runner uses trusted main-branch code, downloads the source from R2, renders one clip, uploads the MP4 to R2, and verifies its size. Confirm completion in the workflow run before using the output object." };
  }

  if (name === "forge_video_edit_spec_save") {
    if (args.confirm !== true) throw new Error("Edit specification not saved: confirm=true is required.");
    const project = validateWorkspacePath(args.project_path, true);
    if (project === "workspace") throw new Error("Choose a video project folder inside workspace/.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("Video edit decisions must be saved on an isolated forge/projects/ branch.");
    const spec = args.edit_spec;
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) throw new Error("edit_spec must be an object.");
    const start = Number(spec.start_sec), end = Number(spec.end_sec);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > 180)
      throw new Error("A single edit must have valid start_sec/end_sec and be no longer than 180 seconds.");
    if (!["9:16", "16:9", "1:1", "4:5"].includes(spec.aspect_ratio || "9:16"))
      throw new Error("Unsupported aspect_ratio.");
    if (!Array.isArray(spec.captions || []) || (spec.captions || []).length > 120)
      throw new Error("captions must contain at most 120 items.");
    for (const caption of (spec.captions || [])) {
      if (!caption || typeof caption.text !== "string" || caption.text.length > 240 ||
          !Number.isFinite(Number(caption.start_sec)) || !Number.isFinite(Number(caption.end_sec)) ||
          Number(caption.start_sec) < 0 || Number(caption.end_sec) <= Number(caption.start_sec) ||
          Number(caption.end_sec) > end - start)
        throw new Error("Each caption needs text and valid clip-relative start_sec/end_sec.");
    }
    const path = project + "/edit-spec.json";
    let current = null;
    try { current = await callTool("forge_workspace_read", { path, branch }, env); }
    catch (error) { if (!String(error?.message || error).includes("GitHub API 404")) throw error; }
    if (current && (!args.expected_sha || current.sha !== args.expected_sha))
      throw new Error("Existing edit spec changed. Read latest version and pass its expected_sha.");
    if (!current && args.expected_sha) throw new Error("expected_sha supplied but no edit spec exists.");
    const payload = { schema_version: 1, single_clip: true, ...spec, updated_at: new Date().toISOString() };
    const saved = await callTool("forge_workspace_write", {
      path, branch, content: JSON.stringify(payload, null, 2),
      ...(current ? { expected_sha: current.sha } : {}), confirm: true
    }, env);
    return { ...saved, branch, path, single_clip: true,
      note: "Claude's one-clip edit decision is saved. This action does not render or upload a video." };
  }

  if (name === "forge_project_plan") return createSpecialistProjectPlan(args);
  if (name === "forge_project_branch_create") {
    if (args.confirm !== true) throw new Error("Branch creation not performed: confirm=true is required after the user asks to create a project.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("main cannot be created or replaced as a project branch.");
    const baseBranch = validateProjectBranch(args.base_branch || "main");
    const baseSha = await branchHead(env, baseBranch);
    try {
      await github(env, "git/ref/heads/" + branch);
      throw new Error("Branch already exists: " + branch);
    } catch (error) {
      if (!String(error?.message || error).includes("GitHub API 404")) throw error;
    }
    const created = await github(env, "git/refs", {
      method: "POST",
      body: JSON.stringify({ ref: "refs/heads/" + branch, sha: baseSha })
    });
    return { created: true, branch, base_branch: baseBranch, commit_sha: created.object.sha,
      message: "Project branch created. Subsequent project edits and builds should target this branch, not main." };
  }

  if (name === "forge_project_branch_compare") {
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("Choose a forge/projects/ branch to compare with main.");
    const compare = await github(env, "compare/main..." + branch);
    return {
      branch,
      base_branch: "main",
      status: compare.status,
      ahead_by: compare.ahead_by,
      behind_by: compare.behind_by,
      total_commits: compare.total_commits,
      changed_files: (compare.files || []).slice(0, 100).map(file => ({
        filename: file.filename, status: file.status, additions: file.additions, deletions: file.deletions
      })),
      files_truncated: (compare.files || []).length > 100,
      compare_url: "https://github.com/" + REPO + "/compare/main..." + branch + "?expand=1",
      note: "Read-only comparison. No merge, push to main, or build was performed."
    };
  }

  if (name === "forge_project_branch_list") {
    const data = await github(env, "branches?per_page=100");
    return (data || []).filter(item => item.name.startsWith("forge/projects/"))
      .map(item => ({ branch: item.name, commit_sha: item.commit.sha, protected: item.protected }));
  }
  if (name === "forge_project_backup_create") {
    if (args.confirm !== true) throw new Error("Backup not created: confirm=true is required after the user explicitly asks for a project snapshot.");
    const projectBranch = validateProjectBranch(args.branch);
    if (projectBranch === "main") throw new Error("Project backups require an isolated forge/projects/ branch.");
    const currentSha = await branchHead(env, projectBranch);
    const prefix = await projectBackupPrefix(projectBranch);
    const refs = await github(env, "git/matching-refs/heads/" + prefix);
    const existing = (refs || []).filter(item => typeof item.ref === "string" && item.ref.startsWith("refs/heads/" + prefix));
    if (existing.length >= 25) throw new Error("This project already has 25 backups. Review old snapshots before creating another.");
    const backupBranch = prefix + Date.now() + "-" + crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    await ensureBranchAbsent(env, backupBranch);
    const created = await github(env, "git/refs", {
      method: "POST",
      body: JSON.stringify({ ref: "refs/heads/" + backupBranch, sha: currentSha })
    });
    return {
      created: true, project_branch: projectBranch, backup_branch: backupBranch,
      commit_sha: created.object.sha, backups_kept: existing.length + 1,
      note: "Point-in-time Git ref created. No files were copied, no build was run, and the original project branch was not changed."
    };
  }

  if (name === "forge_project_backup_list") {
    const projectBranch = validateProjectBranch(args.branch);
    if (projectBranch === "main") throw new Error("Choose an isolated forge/projects/ branch.");
    const backups = await listProjectBackups(env, projectBranch);
    return { project_branch: projectBranch, count: backups.length, max_backups: 25, backups };
  }

  if (name === "forge_project_backup_delete") {
    if (args.confirm !== true) throw new Error("Backup deletion not performed: confirm=true is required after the user selects the exact snapshot to delete.");
    const projectBranch = validateProjectBranch(args.branch);
    if (projectBranch === "main") throw new Error("Backup deletion requires the owning isolated project branch.");
    const prefix = await projectBackupPrefix(projectBranch);
    const backupBranch = validateProjectBackupBranch(args.backup_branch, prefix);
    await github(env, "git/refs/heads/" + backupBranch, { method: "DELETE" });
    return { deleted: true, project_branch: projectBranch, backup_branch: backupBranch,
      note: "Only the selected backup ref was deleted. The live project branch was not changed." };
  }

  if (name === "forge_project_backup_restore") {
    if (args.confirm !== true) throw new Error("Restore not performed: confirm=true is required after the user explicitly chooses a backup and new branch.");
    const projectBranch = validateProjectBranch(args.branch);
    if (projectBranch === "main") throw new Error("Restore requires an isolated project branch.");
    const prefix = await projectBackupPrefix(projectBranch);
    const backupBranch = validateProjectBackupBranch(args.backup_branch, prefix);
    const newBranch = validateProjectBranch(args.new_branch);
    if (newBranch === "main" || newBranch === projectBranch)
      throw new Error("Restore must create a different isolated forge/projects/ branch; the original is never overwritten.");
    const backupRef = await github(env, "git/ref/heads/" + backupBranch);
    const backupSha = backupRef.object?.sha;
    if (typeof backupSha !== "string" || !/^[a-f0-9]{40}$/i.test(backupSha))
      throw new Error("Selected backup ref does not contain a valid commit SHA.");
    await ensureBranchAbsent(env, newBranch);
    const created = await github(env, "git/refs", {
      method: "POST",
      body: JSON.stringify({ ref: "refs/heads/" + newBranch, sha: backupSha })
    });
    return {
      restored: true, source_branch: projectBranch, backup_branch: backupBranch,
      restored_commit_sha: backupSha, new_branch: newBranch, created_commit_sha: created.object.sha,
      note: "A new isolated branch was created from the selected backup. The original project branch and all existing commits remain unchanged."
    };
  }

  if (name === "forge_workspace_list") {
    const path = validateWorkspacePath(args.path, true);
    const branch = validateProjectBranch(args.branch || "main");
    const entries = await github(env, `contents/${path}?ref=${encodeURIComponent(branch)}`);
    if (!Array.isArray(entries)) throw new Error("The requested path is not a directory.");
    return entries.filter(entry => ![".git", ".github", ".claude"].includes(entry.name))
      .map(entry => ({ name: entry.name, path: entry.path, type: entry.type, size: entry.size, sha: entry.sha, branch }));
  }

  if (name === "forge_workspace_read") {
    const path = validateWorkspacePath(args.path);
    const branch = validateProjectBranch(args.branch || "main");
    const file = await github(env, `contents/${path}?ref=${encodeURIComponent(branch)}`);
    if (Array.isArray(file) || typeof file.content !== "string" || file.encoding !== "base64")
      throw new Error("The requested path is not a readable text file.");
    return { path: file.path, sha: file.sha, branch, content: decodeBase64Utf8(file.content) };
  }

  if (name === "forge_workspace_write") {
    const path = validateWorkspacePath(args.path);
    const branch = validateProjectBranch(args.branch || "main");
    if (branch === "main") throw new Error("Direct writes to main are blocked. Create a forge/projects/ branch first.");
    if (args.confirm !== true) throw new Error("Write not performed: confirm=true is required after the user asks to create or edit project files.");
    if (typeof args.content !== "string" || new TextEncoder().encode(args.content).length > 4000000)
      throw new Error("File content must be UTF-8 text no larger than 4 MB.");
    if (args.expected_sha !== undefined && (typeof args.expected_sha !== "string" || !/^[a-f0-9]{40}$/i.test(args.expected_sha)))
      throw new Error("expected_sha must be a valid Git blob SHA.");
    const payload = { message: `FORGE: update ${path}`, content: encodeBase64Utf8(args.content), branch };
    if (args.expected_sha) payload.sha = args.expected_sha;
    const saved = await github(env, `contents/${path}`, { method: "PUT", body: JSON.stringify(payload) });
    return { saved: true, path: saved.content.path, sha: saved.content.sha, branch,
      commit_sha: saved.commit.sha, html_url: saved.content.html_url };
  }

  if (name === "forge_project_inspect") {
    const projectPath = validateWorkspacePath(args.project_path, true);
    const branch = validateProjectBranch(args.branch || "main");
    if (projectPath === "workspace") throw new Error("Choose a project directory inside workspace/, not the workspace root.");
    const headSha = await branchHead(env, branch);
    const commit = await github(env, "git/commits/" + headSha);
    const tree = await github(env, "git/trees/" + commit.tree.sha + "?recursive=1");
    if (tree.truncated) throw new Error("Repository tree is too large for a complete safe project inventory.");
    const prefix = projectPath + "/";
    const files = (tree.tree || []).filter(item => item.type === "blob" && item.path.startsWith(prefix))
      .filter(item => {
        try { validateWorkspacePath(item.path); return true; }
        catch { return false; }
      });
    if (!files.length) throw new Error("No committed project files were found at " + projectPath);
    const totalBytes = files.reduce((sum, item) => sum + (item.size || 0), 0);
    const names = new Set(files.map(item => item.path.slice(prefix.length)));
    const has = suffix => names.has(suffix);
    const manifests = ["package.json", "pubspec.yaml", "project.godot", "ProjectSettings/ProjectVersion.txt",
      "pyproject.toml", "Cargo.toml", "pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle",
      "settings.gradle.kts", "index.html", "README.md"].filter(has);
    const manifestData = {};
    for (const name of manifests.slice(0, 8)) {
      const item = files.find(file => file.path === prefix + name);
      if (!item || (item.size || 0) > 100000) continue;
      const result = await github(env, "contents/" + item.path + "?ref=" + encodeURIComponent(branch));
      if (result.encoding === "base64" && typeof result.content === "string")
        manifestData[name] = decodeBase64Utf8(result.content);
    }
    let engine = "unknown";
    let framework = "unknown";
    if (has("project.godot")) { engine = "Godot"; framework = "Godot project"; }
    else if (has("ProjectSettings/ProjectVersion.txt") || names.has("Assets") || [...names].some(n => n.startsWith("Assets/"))) {
      engine = "Unity"; framework = "Unity project";
    } else if (has("pubspec.yaml")) {
      engine = "Flutter";
      framework = /sdk:\s*flutter/.test(manifestData["pubspec.yaml"] || "") ? "Flutter" : "Dart";
    } else if (has("package.json")) {
      engine = "Web / Node.js";
      try {
        const pkg = JSON.parse(manifestData["package.json"] || "{}");
        const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
        framework = deps.next ? "Next.js" : deps.vite ? "Vite" : deps.react ? "React" :
          deps.vue ? "Vue" : deps.svelte ? "Svelte" : deps.express ? "Express / Node.js" : "Node.js";
      } catch { framework = "Node.js (invalid package.json)"; }
    } else if (has("pyproject.toml")) { engine = "Python"; framework = "Python project"; }
    else if (has("Cargo.toml")) { engine = "Rust"; framework = "Cargo"; }
    else if (has("build.gradle") || has("build.gradle.kts") || has("settings.gradle") || has("settings.gradle.kts")) {
      engine = "Android / JVM"; framework = "Gradle";
    } else if (has("index.html")) { engine = "Web"; framework = "Static HTML/CSS/JS"; }
    const entryCandidates = ["index.html", "lib/main.dart", "src/main.js", "src/main.ts", "src/main.tsx",
      "src/App.jsx", "src/App.tsx", "main.py", "project.godot", "Assets/Scenes", "app/src/main/AndroidManifest.xml"]
      .filter(has);
    const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
    return {
      project_path: projectPath,
      branch,
      engine,
      framework,
      file_count: files.length,
      total_source_bytes: totalBytes,
      truncated_inventory: sorted.length > 300,
      files: sorted.slice(0, 300).map(item => ({ path: item.path, size: item.size || 0, sha: item.sha })),
      manifests_found: manifests,
      likely_entry_points: entryCandidates,
      note: "Read-only inventory of committed files on the selected branch. No project code was executed and no build was started."
    };
  }

  if (name === "forge_project_preflight") {
    const report = await callTool("forge_project_inspect", {
      project_path: args.project_path,
      branch: args.branch || "main"
    }, env);
    const paths = new Set(report.files.map(file => file.path.slice(report.project_path.length + 1)));
    const has = path => paths.has(path);
    const findings = [];
    const add = (severity, code, message) => findings.push({ severity, code, message });
    if (report.engine === "Godot") {
      if (!has("project.godot")) add("blocker", "godot_manifest_missing", "project.godot is missing.");
      else add("info", "godot_manifest_found", "Godot project manifest is present; verify the configured main scene and export presets in an engine run.");
    } else if (report.engine === "Unity") {
      if (!has("ProjectSettings/ProjectVersion.txt")) add("warning", "unity_version_missing", "ProjectSettings/ProjectVersion.txt was not found; Unity version detection may be unreliable.");
      if (![...paths].some(path => path.startsWith("Assets/"))) add("blocker", "unity_assets_missing", "No Assets/ project content was found.");
      else add("info", "unity_assets_found", "Unity Assets/ content is present.");
    } else if (report.engine === "Flutter") {
      if (!has("pubspec.yaml")) add("blocker", "flutter_manifest_missing", "pubspec.yaml is missing.");
      if (!has("lib/main.dart")) add("blocker", "flutter_entry_missing", "lib/main.dart is missing.");
      else add("info", "flutter_entry_found", "Flutter entry point lib/main.dart is present.");
    } else if (report.engine === "Web" || report.engine === "Web / Node.js") {
      if (!has("index.html") && !has("src/main.js") && !has("src/main.ts") && !has("src/main.tsx") && !has("src/App.jsx") && !has("src/App.tsx"))
        add("blocker", "web_entry_missing", "No common web entry point was found.");
      if (report.engine === "Web / Node.js" && !has("package-lock.json") && !has("pnpm-lock.yaml") && !has("yarn.lock"))
        add("warning", "lockfile_missing", "No dependency lockfile was found; reproducible installs are less reliable.");
      add("info", "web_static_checks_only", "This preflight does not install dependencies, execute tests, or launch a browser.");
    } else {
      add("warning", "engine_unrecognized", "The project engine could not be confidently identified from its committed manifests.");
    }
    if (report.file_count > 250) add("warning", "large_file_inventory", "The project contains more than 250 files; inspect the full inventory before release.");
    if (report.total_source_bytes > 50 * 1024 * 1024) add("warning", "large_source_tree", "The committed project exceeds 50 MiB; consider external asset storage for large binaries.");
    if (!findings.length) add("info", "basic_structure_found", "No missing structural requirements were detected by this limited preflight.");
    const blockers = findings.filter(item => item.severity === "blocker").length;
    const warnings = findings.filter(item => item.severity === "warning").length;
    return {
      project_path: report.project_path,
      branch: report.branch,
      engine: report.engine,
      framework: report.framework,
      readiness: blockers ? "blocked" : warnings ? "ready_with_warnings" : "structurally_ready",
      blockers,
      warnings,
      findings,
      next_actions: blockers
        ? ["Resolve all blocker findings, commit the fixes, then run preflight again."]
        : ["Run the engine-specific test workflow on explicit request.", "Review warnings and verify the application in a real browser or device before release."],
      limitations: ["Read-only structural analysis only.", "No project code was executed.", "No dependencies were installed.", "No build or device test was started."]
    };
  }

  if (name === "forge_studio_artifact_save") {
    if (args.confirm !== true) throw new Error("Artifact save not performed: confirm=true is required.");
    const projectPath = validateWorkspacePath(args.project_path, true);
    if (projectPath === "workspace") throw new Error("project_path must identify a project directory below workspace/.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main" || !branch.startsWith("forge/projects/"))
      throw new Error("Studio artifacts can only be saved to an existing forge/projects/ branch.");
    if (!["design", "game_level", "project_files"].includes(args.artifact_kind))
      throw new Error("Unsupported artifact_kind.");
    if (!Array.isArray(args.files) || args.files.length < 1 || args.files.length > 20)
      throw new Error("Studio artifact save accepts 1 to 20 files.");
    const prefix = projectPath + "/";
    for (const file of args.files) {
      file.path = validateWorkspacePath(file.path);
      if (!file.path.startsWith(prefix))
        throw new Error("Every artifact path must stay inside project_path: " + file.path);
    }
    const result = await callTool("forge_workspace_batch_write", {
      branch,
      files: args.files,
      confirm: true
    }, env);
    return {
      ...result,
      artifact_kind: args.artifact_kind,
      project_path: projectPath,
      scope: "project-directory-only",
      note: "Committed generated Studio files only; no code execution, tests, or build were started."
    };
  }

  if (name === "forge_project_context_read") {
    const projectPath = validateWorkspacePath(args.project_path, true);
    if (projectPath === "workspace") throw new Error("Choose a project directory below workspace/.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main" || !branch.startsWith("forge/projects/"))
      throw new Error("Project context can only be read from a forge/projects/ branch.");
    return await callTool("forge_workspace_read", {
      path: projectPath + "/FORGE_CONTEXT.md",
      branch
    }, env);
  }

  if (name === "forge_project_context_save") {
    if (args.confirm !== true) throw new Error("Project context was not saved: confirm=true is required.");
    const projectPath = validateWorkspacePath(args.project_path, true);
    if (projectPath === "workspace") throw new Error("Choose a project directory below workspace/.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main" || !branch.startsWith("forge/projects/"))
      throw new Error("Project context can only be saved to a forge/projects/ branch.");
    if (typeof args.content !== "string" || new TextEncoder().encode(args.content).length > 256 * 1024)
      throw new Error("Project context must be UTF-8 text no larger than 256 KiB.");
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(args.content) ||
        /(?:api[_-]?key|access[_-]?token|password|client[_-]?secret)"?\s*[:=]\s*"?[^\s"<>{}]{12,}/i.test(args.content))
      throw new Error("Project context must not contain credential values. Record secret names/references only.");
    return await callTool("forge_workspace_write", {
      path: projectPath + "/FORGE_CONTEXT.md",
      branch,
      content: args.content,
      ...(args.expected_sha ? { expected_sha: args.expected_sha } : {}),
      confirm: true
    }, env);
  }

  if (name === "forge_workspace_batch_write") {
    if (args.confirm !== true) throw new Error("Batch write not performed: confirm=true is required after the user asks for these project edits.");
    if (!Array.isArray(args.files) || args.files.length < 1 || args.files.length > 150)
      throw new Error("files must contain between 1 and 150 file entries.");
    const branch = validateProjectBranch(args.branch || "main");
    if (branch === "main") throw new Error("Direct writes to main are blocked. Create a forge/projects/ branch first.");
    const seen = new Set();
    let totalBytes = 0;
    for (const file of args.files) {
      if (!file || typeof file !== "object") throw new Error("Each file entry must be an object.");
      file.path = validateWorkspacePath(file.path);
      if (seen.has(file.path)) throw new Error("Duplicate path in batch: " + file.path);
      seen.add(file.path);
      if (typeof file.content !== "string" || file.content.includes("\0"))
        throw new Error("Each file must contain valid UTF-8 text without NUL bytes.");
      const size = new TextEncoder().encode(file.content).length;
      if (size > 4000000) throw new Error("Each text file must be no larger than 4 MB: " + file.path);
      totalBytes += size;
      if (file.expected_sha !== undefined && (typeof file.expected_sha !== "string" || !/^[a-f0-9]{40}$/i.test(file.expected_sha)))
        throw new Error("Invalid expected_sha for " + file.path);
    }
    if (totalBytes > 20000000) throw new Error("The complete atomic batch must be no larger than 20 MB. Use multiple batches or a cloud session for larger projects.");
    const parent = await branchHead(env, branch);
    const commit = await github(env, "git/commits/" + parent);
    const tree = await github(env, "git/trees/" + commit.tree.sha + "?recursive=1");
    if (tree.truncated) throw new Error("Repository tree is too large to safely validate this batch.");
    const existing = new Map((tree.tree || []).filter(item => item.type === "blob").map(item => [item.path, item.sha]));
    const entries = [];
    for (const file of args.files) {
      const currentSha = existing.get(file.path);
      if (currentSha && !file.expected_sha)
        throw new Error("Existing file requires expected_sha from forge_workspace_read: " + file.path);
      if (currentSha && currentSha !== file.expected_sha)
        throw new Error("Stale file version; read the latest file before updating: " + file.path);
      if (!currentSha && file.expected_sha)
        throw new Error("expected_sha was supplied for a file that does not exist: " + file.path);
      const blob = await github(env, "git/blobs", {
        method: "POST",
        body: JSON.stringify({ content: file.content, encoding: "utf-8" })
      });
      entries.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const nextTree = await github(env, "git/trees", {
      method: "POST",
      body: JSON.stringify({ base_tree: commit.tree.sha, tree: entries })
    });
    const nextCommit = await github(env, "git/commits", {
      method: "POST",
      body: JSON.stringify({ message: "FORGE: atomic project update (" + entries.length + " files)", tree: nextTree.sha, parents: [parent] })
    });
    await github(env, "git/refs/heads/" + branch, {
      method: "PATCH",
      body: JSON.stringify({ sha: nextCommit.sha, force: false })
    });
    return {
      saved: true,
      atomic: true,
      branch,
      files: entries.map(entry => ({ path: entry.path, sha: entry.sha })),
      file_count: entries.length,
      total_bytes: totalBytes,
      commit_sha: nextCommit.sha,
      commit_url: nextCommit.html_url
    };
  }

  if (name === "forge_preview_url") {
    const entry = validateWorkspacePath(args.entry_file);
    const branch = validateProjectBranch(args.branch || "main");
    if (!entry.toLowerCase().endsWith(".html")) throw new Error("entry_file must point to a committed .html file inside workspace/.");
    const base = (env.PREVIEW_BASE_URL || "https://forge-os-remote-mcp.majsjsj.workers.dev").replace(/\/$/, "");
    const projectDir = entry.slice(0, entry.lastIndexOf("/"));
    return { entry_file: entry, branch, preview_url: base + "/preview/" + entry.split("/").map(encodeURIComponent).join("/") + "?ref=" + encodeURIComponent(branch),
      version_url: base + "/preview-version/" + projectDir.split("/").map(encodeURIComponent).join("/") + "?ref=" + encodeURIComponent(branch),
      mode: "interactive-browser-preview", auto_refresh: true, source: "committed " + branch + " branch",
      note: "The preview refreshes after a new commit touching this project folder. This endpoint serves static browser projects and exported Web builds; it does not run native Android APKs." };
  }

  if (name === "forge_game_preview_url") {
    const data = await github(env, `actions/workflows/${WORKFLOW}/runs?per_page=30`);
    for (const run of data.workflow_runs || []) {
      if (run.status !== "completed" || run.conclusion !== "success") continue;
      const jobs = await github(env, `actions/runs/${run.id}/jobs?per_page=100`);
      if (!(jobs.jobs || []).some(job => job.name === "publish-game-preview" && job.conclusion === "success")) continue;
      const result = await github(env, `actions/runs/${run.id}/artifacts?per_page=100`);
      const artifact = (result.artifacts || []).find(a =>
        !a.expired && ["forge-godot-web", "forge-unity-web"].includes(a.name));
      if (!artifact) continue;
      return { found: true, engine: artifact.name.startsWith("forge-godot") ? "Godot" : "Unity",
        run_id: run.id, run_url: run.html_url, artifact_name: artifact.name,
        preview_url: "https://majsjsj.github.io/FORGE-OS/game-preview/",
        note: "This URL serves the latest successful Web build that completed the preview-site deployment. It is interactive in a browser; Android APK/AAB files are not browser previews." };
    }
    return { found: false, message: "No successful Godot or Unity Web build with a completed Pages deployment was found yet. Request an authorized Web build first." };
  }

  if (name === "forge_terminal_run") {
    if (args.confirm !== true) throw new Error("Terminal command not started: confirm=true is required after the user explicitly requests execution.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("Terminal execution requires an isolated forge/projects/ branch; main is not allowed.");
    const projectPath = validateWorkspacePath(args.project_path, true);
    if (projectPath === "workspace") throw new Error("Choose a project directory inside workspace/.");
    if (typeof args.command !== "string" || !args.command.trim() || args.command.length > 4000 || args.command.includes("\0"))
      throw new Error("command must be non-empty, contain no NUL bytes, and be no longer than 4000 characters.");
    await branchHead(env, branch);
    await github(env, `actions/workflows/${TERMINAL_WORKFLOW}/dispatches`, {
      method: "POST",
      body: JSON.stringify({ ref: branch, inputs: {
        project_branch: branch, project_path: projectPath, command: args.command
      } })
    });
    return { accepted: true, branch, project_path: projectPath, command_length: args.command.length,
      command_timeout_seconds: 180, workflow: TERMINAL_WORKFLOW,
      message: "GitHub accepted the ephemeral terminal request. Use forge_terminal_latest, then forge_terminal_details and forge_terminal_logs to inspect it. The runner is temporary; filesystem changes are discarded when it ends." };
  }

  if (name === "forge_terminal_latest") {
    const data = await github(env, `actions/workflows/${TERMINAL_WORKFLOW}/runs?per_page=1`);
    const run = data.workflow_runs?.[0];
    if (!run) return { found: false, message: "No terminal runs found yet." };
    return { found: true, run_id: run.id, status: run.status, conclusion: run.conclusion,
      html_url: run.html_url, created_at: run.created_at, updated_at: run.updated_at,
      branch: run.head_branch, head_sha: run.head_sha };
  }

  if (name === "forge_terminal_details") {
    const runId = Number(args.run_id);
    if (!Number.isSafeInteger(runId) || runId <= 0) throw new Error("Invalid run_id.");
    const run = await github(env, `actions/runs/${runId}`);
    if (run.path !== `.github/workflows/${TERMINAL_WORKFLOW}`)
      throw new Error("This run was not created by the FORGE ephemeral terminal workflow.");
    const jobs = await github(env, `actions/runs/${runId}/jobs?per_page=100`);
    return { run: { id: run.id, status: run.status, conclusion: run.conclusion,
      html_url: run.html_url, branch: run.head_branch, head_sha: run.head_sha },
      jobs: (jobs.jobs || []).map(job => ({ id: job.id, name: job.name, status: job.status,
        conclusion: job.conclusion, html_url: job.html_url,
        steps: (job.steps || []).map(step => ({ name: step.name, status: step.status, conclusion: step.conclusion })) })) };
  }

  if (name === "forge_terminal_logs") {
    const runId = Number(args.run_id), jobId = Number(args.job_id);
    if (!Number.isSafeInteger(runId) || runId <= 0 || !Number.isSafeInteger(jobId) || jobId <= 0)
      throw new Error("Invalid run_id or job_id.");
    const run = await github(env, `actions/runs/${runId}`);
    if (run.path !== `.github/workflows/${TERMINAL_WORKFLOW}`)
      throw new Error("This run was not created by the FORGE ephemeral terminal workflow.");
    const jobs = await github(env, `actions/runs/${runId}/jobs?per_page=100`);
    if (!(jobs.jobs || []).some(job => job.id === jobId)) throw new Error("job_id does not belong to this terminal run.");
    const response = await fetch(`https://api.github.com/repos/${REPO}/actions/jobs/${jobId}/logs`, {
      headers: { "user-agent": "FORGE-OS-Remote-Controller/1.0",
        "authorization": `Bearer ${env.GITHUB_TOKEN}`, "accept": "application/vnd.github+json",
        "x-github-api-version": "2022-11-28" }
    });
    if (!response.ok) throw new Error(`GitHub terminal logs API ${response.status}.`);
    const logs = await response.text();
    return { run_id: runId, job_id: jobId, truncated: logs.length > 16000, logs: logs.slice(-16000) };
  }

  if (name === "forge_cloud_run") {
    if (args.confirm !== true) throw new Error("Cloud session not started: confirm=true is required after the user explicitly requests execution.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("Cloud execution requires an isolated forge/projects/ branch; main is not allowed.");
    const projectPath = validateWorkspacePath(args.project_path, true);
    if (projectPath === "workspace") throw new Error("Choose a project directory inside workspace/.");
    if (typeof args.command !== "string" || !args.command.trim() || args.command.length > 8000 || args.command.includes("\0"))
      throw new Error("command must be non-empty, contain no NUL bytes, and be no longer than 8000 characters.");
    const runtime = args.runtime === undefined ? "standard" : args.runtime;
    if (!["standard", "blender"].includes(runtime))
      throw new Error("runtime must be standard or blender.");
    const saveChanges = args.save_changes === true;
    await branchHead(env, branch);
    await github(env, `actions/workflows/${CLOUD_WORKFLOW}/dispatches`, {
      method: "POST",
      body: JSON.stringify({ ref: "main", inputs: { project_branch: branch, project_path: projectPath, runtime, command: args.command, save_changes: String(saveChanges) } })
    });
    const commandTimeout = runtime === "blender" ? 1200 : 600;
    return { accepted: true, branch, project_path: projectPath, runtime, save_changes: saveChanges, command_timeout_seconds: commandTimeout, workflow: CLOUD_WORKFLOW,
      message: runtime === "blender"
        ? "Blender cloud job accepted. Official Blender 5.2.5 LTS will run headless on CPU; use forge_cloud_latest/details/logs to inspect progress. This is a temporary batch runner, not a live desktop."
        : (saveChanges ? "Cloud session accepted. Changed files will be committed only inside the selected project directory and only to the same isolated branch. Use forge_cloud_latest/details/logs to inspect it." : "Cloud session accepted. Changes are temporary and will be discarded when the runner ends. Use forge_cloud_latest/details/logs to inspect it.") };
  }

  if (name === "forge_cloud_latest") {
    const data = await github(env, `actions/workflows/${CLOUD_WORKFLOW}/runs?per_page=1`);
    const run = data.workflow_runs?.[0];
    if (!run) return { found: false, message: "No cloud execution sessions found yet." };
    return { found: true, run_id: run.id, status: run.status, conclusion: run.conclusion, html_url: run.html_url, created_at: run.created_at, updated_at: run.updated_at, branch: run.head_branch, head_sha: run.head_sha };
  }

  if (name === "forge_cloud_details") {
    const runId = Number(args.run_id);
    if (!Number.isSafeInteger(runId) || runId <= 0) throw new Error("Invalid run_id.");
    const run = await github(env, `actions/runs/${runId}`);
    if (run.path !== `.github/workflows/${CLOUD_WORKFLOW}`) throw new Error("This run was not created by the FORGE cloud execution workflow.");
    const jobs = await github(env, `actions/runs/${runId}/jobs?per_page=100`);
    return { run: { id: run.id, status: run.status, conclusion: run.conclusion, html_url: run.html_url, branch: run.head_branch, head_sha: run.head_sha }, jobs: (jobs.jobs || []).map(job => ({ id: job.id, name: job.name, status: job.status, conclusion: job.conclusion, html_url: job.html_url, steps: (job.steps || []).map(step => ({ name: step.name, status: step.status, conclusion: step.conclusion })) })) };
  }

  if (name === "forge_cloud_logs") {
    const runId = Number(args.run_id), jobId = Number(args.job_id);
    if (!Number.isSafeInteger(runId) || runId <= 0 || !Number.isSafeInteger(jobId) || jobId <= 0) throw new Error("Invalid run_id or job_id.");
    const run = await github(env, `actions/runs/${runId}`);
    if (run.path !== `.github/workflows/${CLOUD_WORKFLOW}`) throw new Error("This run was not created by the FORGE cloud execution workflow.");
    const jobs = await github(env, `actions/runs/${runId}/jobs?per_page=100`);
    if (!(jobs.jobs || []).some(job => job.id === jobId)) throw new Error("job_id does not belong to this cloud session.");
    const response = await fetch(`https://api.github.com/repos/${REPO}/actions/jobs/${jobId}/logs`, { headers: { "user-agent": "FORGE-OS-Remote-Controller/1.0", "authorization": `Bearer ${env.GITHUB_TOKEN}`, "accept": "application/vnd.github+json", "x-github-api-version": "2022-11-28" } });
    if (!response.ok) throw new Error(`GitHub cloud logs API ${response.status}.`);
    const logs = await response.text();
    return { run_id: runId, job_id: jobId, truncated: logs.length > 20000, logs: logs.slice(-20000) };
  }

  if (["forge_asset_upload","forge_asset_list","forge_asset_delete","forge_asset_download_url","forge_asset_import","forge_asset_import_batch","forge_asset_multipart_start","forge_asset_multipart_part","forge_asset_multipart_complete","forge_asset_multipart_abort"].includes(name)) {
    const bucket = env.FORGE_ASSETS_BUCKET;
    if (!bucket || typeof bucket.put !== "function") throw new Error("External asset storage is not configured. Create a Cloudflare R2 bucket and bind it to this Worker as FORGE_ASSETS_BUCKET; see docs/ASSET-STORAGE.md. No asset was changed.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("External assets require an isolated forge/projects/ branch.");
    const project = validateWorkspacePath(args.project_path, true);
    if (project === "workspace") throw new Error("Choose a project directory inside workspace/.");
    const assetPath = args.asset_path === undefined ? "" : args.asset_path;
    if (assetPath && (typeof assetPath !== "string" || !/^[A-Za-z0-9._/-]+$/.test(assetPath) || assetPath.startsWith("/") || assetPath.includes("..") || assetPath.split("/").some(part => !part || part.startsWith(".") || /secret|credential|service-account/i.test(part) || /\.(pem|key|p12|pfx|jks|keystore|mobileprovision)$/i.test(part))))
      throw new Error("asset_path must be a safe relative path without hidden or traversal segments.");
    const prefix = "projects/" + encodeURIComponent(branch) + "/" + project + "/";
    const key = prefix + assetPath;
    if (name === "forge_asset_import_batch") {
      if (args.confirm !== true) throw new Error("Batch asset staging not performed: confirm=true is required after the user explicitly requests staging the selected assets.");
      if (!Array.isArray(args.assets) || args.assets.length < 1 || args.assets.length > 20)
        throw new Error("Select between 1 and 20 assets for one staging batch.");
      const selected = [];
      const seen = new Set();
      for (const entry of args.assets) {
        const path = entry?.asset_path;
        if (typeof path !== "string" || !path.length || !/^[A-Za-z0-9._/-]+$/.test(path) ||
            path.startsWith("/") || path.includes("..") ||
            path.split("/").some(part => !part || part.startsWith(".") || /secret|credential|service-account/i.test(part) ||
              /\.(pem|key|p12|pfx|jks|keystore|mobileprovision)$/i.test(part)))
          throw new Error("Every asset_path must be a safe relative path without hidden, traversal, or credential-like segments.");
        if (path === "forge-assets-manifest.json")
          throw new Error("forge-assets-manifest.json is reserved for FORGE asset integrity metadata.");
        if (seen.has(path)) throw new Error("Duplicate asset_path in batch: " + path);
        seen.add(path);
        selected.push({ asset_path: path, destination: validateWorkspacePath(project + "/" + path) });
      }
      const parent = await branchHead(env, branch);
      const currentCommit = await github(env, "git/commits/" + parent);
      const currentTree = await github(env, "git/trees/" + currentCommit.tree.sha + "?recursive=1");
      if (currentTree.truncated) throw new Error("Repository tree is too large to safely stage this asset batch.");
      const treeFiles = (currentTree.tree || []).filter(item => item.type === "blob");
      const existing = new Map(treeFiles.map(item => [item.path, item]));
      for (const item of selected) {
        if (existing.has(item.destination))
          throw new Error("A destination already exists; no files were overwritten and no commit was created: " + item.destination);
      }
      const manifestPath = project + "/forge-assets-manifest.json";
      let manifestFiles = [];
      const oldManifest = existing.get(manifestPath);
      if (oldManifest) {
        const blob = await github(env, "git/blobs/" + oldManifest.sha);
        let parsed;
        try { parsed = JSON.parse(decodeBase64Utf8(blob.content)); } catch { throw new Error("Existing forge-assets-manifest.json is invalid; no assets were imported."); }
        if (parsed?.format !== "forge-assets-manifest-v1" || parsed.branch !== branch ||
            parsed.project_path !== project || !Array.isArray(parsed.files))
          throw new Error("Existing asset manifest does not match this branch/project; no assets were imported.");
        manifestFiles = parsed.files;
        if (manifestFiles.length > 5000) throw new Error("Existing asset manifest exceeds the 5,000-entry safety limit.");
        const priorPaths = new Set();
        const priorDestinations = new Set();
        for (const item of manifestFiles) {
          if (!item || typeof item.asset_path !== "string" || typeof item.path !== "string" ||
              !/^[a-f0-9]{64}$/i.test(item.sha256 || "") || !Number.isSafeInteger(item.size_bytes) || item.size_bytes <= 0 ||
              item.path.startsWith("/") || item.path.includes("..") || item.path.includes("\\") || item.path !== item.asset_path || item.path.split("/").some(part => !part || part.startsWith(".")) ||
              priorPaths.has(item.asset_path) || priorDestinations.has(item.path))
            throw new Error("Existing asset manifest contains invalid or duplicate entries; no assets were imported.");
          priorPaths.add(item.asset_path);
          priorDestinations.add(item.path);
        }
        for (const item of selected) if (priorPaths.has(item.asset_path) || priorDestinations.has(item.asset_path))
          throw new Error("Asset is already recorded in forge-assets-manifest.json: " + item.asset_path);
      }
      const staged = [];
      let totalBytes = 0;
      for (const item of selected) {
        const object = await bucket.get(prefix + item.asset_path);
        if (!object) throw new Error("Selected R2 asset not found; no project commit was created: " + item.asset_path);
        if (typeof object.size === "number" && (object.size <= 0 || object.size > 16 * 1024 * 1024))
          throw new Error("Each imported asset must be non-empty and no larger than 16 MiB: " + item.asset_path);
        const bytes = new Uint8Array(await object.arrayBuffer());
        if (!bytes.length || bytes.length > 16 * 1024 * 1024)
          throw new Error("Each imported asset must be non-empty and no larger than 16 MiB: " + item.asset_path);
        totalBytes += bytes.length;
        if (totalBytes > 24 * 1024 * 1024)
          throw new Error("The selected batch exceeds the 24 MiB total limit; no project commit was created.");
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000)
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
        const sha256 = Array.from(digest).map(value => value.toString(16).padStart(2, "0")).join("");
        staged.push({ ...item, bytes: bytes.length, sha256,
          content_type: object.httpMetadata?.contentType || "application/octet-stream", binary });
      }
      const treeEntries = [];
      for (const item of staged) {
        const blob = await github(env, "git/blobs", {
          method: "POST",
          body: JSON.stringify({ content: btoa(item.binary), encoding: "base64" })
        });
        treeEntries.push({ path: item.destination, mode: "100644", type: "blob", sha: blob.sha });
        manifestFiles.push({ asset_path: item.asset_path, path: item.destination.slice(project.length + 1),
          size_bytes: item.bytes, sha256: item.sha256, content_type: item.content_type });
        delete item.binary;
      }
      const manifest = {
        format: "forge-assets-manifest-v1", branch, project_path: project,
        files: manifestFiles.sort((a, b) => a.path.localeCompare(b.path))
      };
      const manifestBlob = await github(env, "git/blobs", {
        method: "POST",
        body: JSON.stringify({ content: JSON.stringify(manifest, null, 2) + "\n", encoding: "utf-8" })
      });
      treeEntries.push({ path: manifestPath, mode: "100644", type: "blob", sha: manifestBlob.sha });
      const nextTree = await github(env, "git/trees", {
        method: "POST",
        body: JSON.stringify({ base_tree: currentCommit.tree.sha, tree: treeEntries })
      });
      const nextCommit = await github(env, "git/commits", {
        method: "POST",
        body: JSON.stringify({ message: "FORGE: stage " + staged.length + " external assets", tree: nextTree.sha, parents: [parent] })
      });
      await github(env, "git/refs/heads/" + branch, {
        method: "PATCH",
        body: JSON.stringify({ sha: nextCommit.sha, force: false })
      });
      return { imported: true, atomic_commit: true, branch, project_path: project, files: staged.map(item => ({
        asset_path: item.asset_path, destination: item.destination, size_bytes: item.bytes, sha256: item.sha256, content_type: item.content_type
      })), manifest_path: manifestPath, file_count: staged.length, total_size_bytes: totalBytes, commit_sha: nextCommit.sha,
        commit_url: nextCommit.html_url,
        note: "All selected assets were committed together to the isolated project branch. The next explicitly authorized build can package these files; no build was started." };
    }
    if (name === "forge_asset_import") {
      if (args.confirm !== true) throw new Error("Asset import not performed: confirm=true is required after the user explicitly requests copying this R2 asset into the project branch.");
      if (!assetPath) throw new Error("asset_path is required.");
      return await callTool("forge_asset_import_batch", {
        branch, project_path: project, assets: [{ asset_path: assetPath }], confirm: true
      }, env);
    }
    if (name.startsWith("forge_asset_multipart_")) {
      if (args.confirm !== true) throw new Error("Multipart operation not performed: confirm=true is required.");
      if (typeof args.upload_id !== "string" && name !== "forge_asset_multipart_start")
        throw new Error("A valid upload_id is required.");
      if (name === "forge_asset_multipart_start") {
        if (typeof bucket.createMultipartUpload !== "function") throw new Error("This R2 binding does not support multipart uploads.");
        const type = typeof args.content_type === "string" && args.content_type.length <= 128 ? args.content_type : "application/octet-stream";
        const upload = await bucket.createMultipartUpload(key, {
          httpMetadata: { contentType: type },
          customMetadata: { branch, project_path: project, asset_path: assetPath }
        });
        return { started: true, branch, project_path: project, asset_path: assetPath, upload_id: upload.uploadId,
          note: "Keep upload_id and every returned part etag. Upload sequential parts, then call forge_asset_multipart_complete. Incomplete uploads should be completed or explicitly aborted." };
      }
      if (args.upload_id.length < 1 || args.upload_id.length > 2048) throw new Error("Invalid upload_id.");
      if (typeof bucket.resumeMultipartUpload !== "function") throw new Error("This R2 binding does not support multipart uploads.");
      const upload = bucket.resumeMultipartUpload(key, args.upload_id);
      if (name === "forge_asset_multipart_part") {
        const n = Number(args.part_number);
        if (!Number.isInteger(n) || n < 1 || n > 10000) throw new Error("part_number must be between 1 and 10000.");
        if (typeof args.content_base64 !== "string" || !args.content_base64.length || args.content_base64.length > 14913080)
          throw new Error("Each part must contain non-empty base64 data no larger than 10 MiB decoded.");
        const raw = atob(args.content_base64.replace(/\s/g,""));
        if (raw.length > 10 * 1024 * 1024 || raw.length < 1) throw new Error("Each part must be between 1 byte and 10 MiB.");
        if (args.is_last_part !== true && raw.length < 5 * 1024 * 1024)
          throw new Error("Every non-final R2 multipart part must be at least 5 MiB. Set is_last_part=true only for the final part.");
        const bytes = Uint8Array.from(raw, ch => ch.charCodeAt(0));
        const result = await upload.uploadPart(n, bytes);
        return { uploaded: true, part_number: n, etag: result.etag, size_bytes: bytes.length, upload_id: args.upload_id };
      }
      if (name === "forge_asset_multipart_complete") {
        if (!Array.isArray(args.parts) || !args.parts.length || args.parts.length > 10000) throw new Error("Provide 1–10000 uploaded parts.");
        const parts = args.parts.map(p => ({ partNumber: Number(p.part_number), etag: p.etag }));
        for (let i=0;i<parts.length;i++) {
          if (!Number.isInteger(parts[i].partNumber) || parts[i].partNumber !== i+1 || typeof parts[i].etag !== "string" || !parts[i].etag.length || parts[i].etag.length > 256)
            throw new Error("Parts must be sequential from 1 and use the exact etag returned for each part.");
        }
        const result = await upload.complete(parts);
        return { completed: true, branch, project_path: project, asset_path: assetPath, size_bytes: result.size, etag: result.etag,
          note: "Multipart asset is stored in R2. Use forge_asset_download_url to obtain a temporary download URL." };
      }
      if (name === "forge_asset_multipart_abort") {
        await upload.abort();
        return { aborted: true, branch, project_path: project, asset_path: assetPath, upload_id: args.upload_id };
      }
    }
    if (name === "forge_asset_list") {
      const listed = await bucket.list({ prefix, limit: 1000, cursor: typeof args.cursor === "string" ? args.cursor : undefined });
      return { branch, project_path: project, assets: (listed.objects || []).map(o => ({ asset_path: o.key.slice(prefix.length), size_bytes: o.size, uploaded: o.uploaded, etag: o.etag })), truncated: Boolean(listed.truncated), cursor: listed.truncated ? listed.cursor : null };
    }
    if (!assetPath) throw new Error("asset_path is required.");
    if (name === "forge_asset_delete") {
      if (args.confirm !== true) throw new Error("Asset deletion not performed: confirm=true is required after the user explicitly requests deletion.");
      await bucket.delete(key);
      return { deleted: true, branch, project_path: project, asset_path: assetPath };
    }
    if (name === "forge_asset_upload") {
      if (args.confirm !== true) throw new Error("Asset upload not performed: confirm=true is required after the user explicitly requests upload.");
      if (typeof args.content_base64 !== "string" || !args.content_base64.length || args.content_base64.length > 44739244) throw new Error("content_base64 must be a non-empty base64 string representing no more than 32 MiB.");
      const raw = atob(args.content_base64.replace(/\s/g, ""));
      if (raw.length > 32 * 1024 * 1024) throw new Error("One asset upload is limited to 32 MiB decoded. Split or compress the asset before upload.");
      const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
      const type = typeof args.content_type === "string" && args.content_type.length <= 128 ? args.content_type : "application/octet-stream";
      await bucket.put(key, bytes, { httpMetadata: { contentType: type }, customMetadata: { branch, project_path: project, asset_path: assetPath } });
    }
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const secret = env.FORGE_ACCESS_TOKEN;
    if (!secret) throw new Error("FORGE_ACCESS_TOKEN is not configured; cannot sign asset download URLs.");
    const encoder = new TextEncoder();
    const cryptoKey = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(key + "\\n" + expires)))).map(b => b.toString(16).padStart(2,"0")).join("");
    const base = (env.ASSET_BASE_URL || new URL("https://"+(env.WORKER_HOST || "forge-os-remote-mcp.majsjsj.workers.dev")).origin).replace(/\/$/,"");
    return { uploaded: name === "forge_asset_upload", branch, project_path: project, asset_path: assetPath, size_bytes: name === "forge_asset_upload" ? atob(args.content_base64.replace(/\s/g,"")).length : undefined, download_url: base + "/assets/" + key.split("/").map(encodeURIComponent).join("/") + "?expires=" + expires + "&sig=" + signature, expires_at: new Date(expires * 1000).toISOString(), note: "Asset bytes are stored in Cloudflare R2, not in Git history or GitHub Actions artifacts. Add the returned URL to the project configuration or download it during a build." };
  }

  if (name === "forge_health") {
    return { ok: true, service: "FORGE Remote Controller", repository: REPO, workflow: WORKFLOW,
      github_token_configured: Boolean(env.GITHUB_TOKEN), youtube_api_configured: Boolean(env.YOUTUBE_API_KEY),
      build_execution: "on-demand only" };
  }

  if (name === "forge_viral_radar_search") return youtubeSearch(args, env);
  if (name === "forge_viral_video_analyze") return youtubeVideoAnalyze(args, env);
  if (name === "forge_viral_channel_analyze") return youtubeChannelAnalyze(args, env);

  if (name === "forge_dispatch_build") {
    const { engine, project_path, output, confirm } = args;
    const branch = validateProjectBranch(args.branch || "main");
    if (confirm !== true) throw new Error("Build not started: confirm=true is required after explicit user authorization.");
    const syncAssets = args.sync_assets === true;
    let assetPaths = [];
    if (syncAssets) {
      if (branch === "main") throw new Error("R2 sync requires an isolated forge/projects/ branch.");
      if (!Array.isArray(args.asset_paths) || args.asset_paths.length < 1 || args.asset_paths.length > 20)
        throw new Error("When sync_assets=true, select 1–20 exact asset_paths.");
      const seenAssetPaths = new Set();
      for (const path of args.asset_paths) {
        if (typeof path !== "string" || !path || path.length > 240 ||
            !/^[A-Za-z0-9._/-]+$/.test(path) || path.startsWith("/") || path.includes("..") ||
            path === "forge-assets-manifest.json" ||
            path.split("/").some(part => !part || part.startsWith(".") || /secret|credential|service-account/i.test(part) ||
              /\.(pem|key|p12|pfx|jks|keystore|mobileprovision)$/i.test(part)))
          throw new Error("One or more selected asset_paths are unsafe or reserved.");
        if (seenAssetPaths.has(path)) throw new Error("Duplicate selected asset_path: " + path);
        seenAssetPaths.add(path);
        assetPaths.push(path);
      }
    } else if (args.asset_paths !== undefined) {
      throw new Error("asset_paths may be supplied only when sync_assets=true.");
    }
    if (!["web", "flutter", "godot", "unity"].includes(engine)) throw new Error("Unsupported engine.");
    if (typeof project_path !== "string" || !/^workspace\/[A-Za-z0-9._/-]+$/.test(project_path) ||
        project_path.includes("..") || project_path.endsWith("/")) {
      throw new Error("project_path must be a safe path inside workspace/, such as workspace/my-app.");
    }
    const allowed = {
      web: ["test", "web"], flutter: ["test", "apk", "aab"],
      godot: ["test", "apk", "aab", "web", "linux"], unity: ["apk", "aab", "web", "linux"],
    };
    if (!allowed[engine].includes(output)) throw new Error(`Output ${output} is not supported for ${engine}.`);
    await github(env, `actions/workflows/${WORKFLOW}/dispatches`, {
      method: "POST",
      body: JSON.stringify({ ref: "main", inputs: {
        engine, project_path, output, project_branch: branch,
        sync_assets: syncAssets,
        asset_paths: syncAssets ? assetPaths.join("\n") : ""
      } }),
    });
    return { accepted: true, engine, project_path, branch, output, sync_assets: syncAssets,
      asset_paths: syncAssets ? assetPaths : [],
      message: "GitHub accepted the dispatch request on the trusted main workflow ref. Query forge_latest_build after a short wait to obtain the run ID and status." };
  }

  if (name === "forge_latest_build") {
    const data = await github(env, `actions/workflows/${WORKFLOW}/runs?per_page=1`);
    const run = data.workflow_runs?.[0];
    if (!run) return { found: false, message: "No workflow runs found yet." };
    return { found: true, run_id: run.id, status: run.status, conclusion: run.conclusion,
      html_url: run.html_url, created_at: run.created_at, updated_at: run.updated_at,
      event: run.event, head_branch: run.head_branch };
  }

  if (name === "forge_build_details") {
    const runId = Number(args.run_id);
    if (!Number.isSafeInteger(runId) || runId <= 0) throw new Error("Invalid run_id.");
    const [run, jobs, artifacts] = await Promise.all([
      github(env, `actions/runs/${runId}`),
      github(env, `actions/runs/${runId}/jobs?per_page=100`),
      github(env, `actions/runs/${runId}/artifacts?per_page=100`),
    ]);
    return {
      run: { id: run.id, status: run.status, conclusion: run.conclusion, html_url: run.html_url, head_branch: run.head_branch, head_sha: run.head_sha,
        created_at: run.created_at, updated_at: run.updated_at },
      jobs: (jobs.jobs || []).map(j => ({ id: j.id, name: j.name, status: j.status,
        conclusion: j.conclusion, html_url: j.html_url,
        steps: (j.steps || []).map(s => ({ name: s.name, status: s.status, conclusion: s.conclusion })) })),
      artifacts: (artifacts.artifacts || []).map(a => ({ id: a.id, name: a.name,
        size_in_bytes: a.size_in_bytes, expired: a.expired, expires_at: a.expires_at })),
    };
  }

  if (name === "forge_artifact_download") {
    const artifactId = Number(args.artifact_id);
    if (!Number.isSafeInteger(artifactId) || artifactId <= 0) throw new Error("Invalid artifact_id.");
    const artifact = await github(env, `actions/artifacts/${artifactId}`);
    if (artifact.expired) throw new Error("This artifact has expired.");
    const runId = artifact.workflow_run?.id;
    if (!runId) throw new Error("Artifact is not associated with a workflow run.");
    const run = await github(env, `actions/runs/${runId}`);
    if (run.path !== `.github/workflows/${WORKFLOW}`)
      throw new Error("This artifact was not produced by the FORGE on-demand workflow.");
    const response = await fetch(`https://api.github.com/repos/${REPO}/actions/artifacts/${artifactId}/zip`, {
      redirect: "manual",
      headers: { "user-agent": "FORGE-OS-Remote-Controller/1.0", "authorization": `Bearer ${env.GITHUB_TOKEN}`, "accept": "application/vnd.github+json",
        "x-github-api-version": "2022-11-28" },
    });
    if (response.status !== 302) throw new Error(`GitHub artifact download did not return a redirect (HTTP ${response.status}).`);
    const downloadUrl = response.headers.get("location");
    if (!downloadUrl || !downloadUrl.startsWith("https://")) throw new Error("GitHub did not provide a valid temporary download URL.");
    return { artifact_id: artifactId, name: artifact.name, download_url: downloadUrl,
      expires_at: artifact.expires_at, format: "zip",
      attestation_subject: "forge-artifact-manifest.json",
      attestation_verification_command: "gh attestation verify forge-artifact-manifest.json --repo " + REPO,
      note: "Temporary signed GitHub download URL. Download and extract the ZIP. For newly produced release outputs, verify the signed artifact manifest attestation with the supplied GitHub CLI command, then validate the files against the manifest SHA-256 entries. Test-only outputs are not attested." };
  }

  if (name === "forge_build_logs") {
    const runId = Number(args.run_id), jobId = Number(args.job_id);
    if (!Number.isSafeInteger(runId) || runId <= 0 || !Number.isSafeInteger(jobId) || jobId <= 0)
      throw new Error("Invalid run_id or job_id.");
    const jobs = await github(env, `actions/runs/${runId}/jobs?per_page=100`);
    if (!(jobs.jobs || []).some(j => j.id === jobId)) throw new Error("job_id does not belong to this run.");
    const response = await fetch(`https://api.github.com/repos/${REPO}/actions/jobs/${jobId}/logs`, {
      headers: { "user-agent": "FORGE-OS-Remote-Controller/1.0", "authorization": `Bearer ${env.GITHUB_TOKEN}`, "accept": "application/vnd.github+json",
        "x-github-api-version": "2022-11-28" },
    });
    if (!response.ok) throw new Error(`GitHub logs API ${response.status}.`);
    const logs = await response.text();
    return { run_id: runId, job_id: jobId, truncated: logs.length > 16000,
      logs: logs.slice(-16000) };
  }

  throw new Error(`Unknown tool: ${name}`);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/actions/assets") return handleActionsAssetSync(request, env);
    if (url.pathname.startsWith("/assets/")) {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
      const bucket = env.FORGE_ASSETS_BUCKET;
      if (!bucket || typeof bucket.get !== "function") return new Response("Asset storage is not configured.", { status: 503 });
      let key;
      try { key = url.pathname.slice("/assets/".length).split("/").map(decodeURIComponent).join("/"); }
      catch { return new Response("Invalid asset path.", { status: 400 }); }
      if (!key.startsWith("projects/") || key.includes("..") || key.split("/").some(part => !part || part.startsWith(".")))
        return new Response("Invalid asset path.", { status: 400 });
      const expires = Number(url.searchParams.get("expires")), sig = url.searchParams.get("sig") || "";
      if (!Number.isSafeInteger(expires) || expires < Math.floor(Date.now()/1000) || expires > Math.floor(Date.now()/1000)+3600 || !/^[a-f0-9]{64}$/i.test(sig))
        return new Response("Signed URL expired or invalid.", { status: 403 });
      const secret = env.FORGE_ACCESS_TOKEN;
      if (!secret) return new Response("Asset signing is not configured.", { status: 503 });
      const encoder = new TextEncoder();
      const cryptoKey = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const expected = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(key + "\\n" + expires)))).map(b => b.toString(16).padStart(2,"0")).join("");
      let mismatch = expected.length ^ sig.length;
      for (let i=0;i<Math.min(expected.length,sig.length);i++) mismatch |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
      if (mismatch) return new Response("Signed URL invalid.", { status: 403 });
      const object = await bucket.get(key);
      if (!object) return new Response("Asset not found.", { status: 404 });
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set("etag", object.httpEtag);
      headers.set("cache-control", "private, max-age=300");
      headers.set("x-content-type-options", "nosniff");
      const downloadName = (key.split("/").pop() || "forge-asset").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120) || "forge-asset";
      headers.set("content-disposition", 'attachment; filename="' + downloadName + '"');
      headers.set("content-security-policy", "sandbox; default-src 'none'; object-src 'none'; base-uri 'none'");
      return new Response(request.method === "HEAD" ? null : object.body, { headers });
    }
    if (url.pathname.startsWith("/preview-version/")) {
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
      let projectDir;
      try { projectDir = decodeURIComponent(url.pathname.slice("/preview-version/".length)); }
      catch { return new Response("Invalid preview path", { status: 400 }); }
      let branch;
      try {
        validateWorkspacePath(projectDir, true);
        branch = validateProjectBranch(url.searchParams.get("ref") || "main");
        const commits = await github(env, "commits?path=" + encodeURIComponent(projectDir) + "&sha=" + encodeURIComponent(branch) + "&per_page=1");
        return new Response(JSON.stringify({ version: commits[0]?.sha || null, branch }), {
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
            "access-control-allow-origin": "*", "x-content-type-options": "nosniff" }
        });
      } catch (error) {
        return new Response(JSON.stringify({ error: String(error?.message || error) }), {
          status: 400, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
            "access-control-allow-origin": "*" }
        });
      }
    }
    if (url.pathname.startsWith("/preview/")) {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
      let projectFile, branch;
      try {
        projectFile = decodeURIComponent(url.pathname.slice("/preview/".length));
        branch = validateProjectBranch(url.searchParams.get("ref") || "main");
      } catch { return new Response("Invalid preview path or branch", { status: 400 }); }
      if (!/^workspace\/[A-Za-z0-9._/-]+$/.test(projectFile) || projectFile.includes("..") ||
          projectFile.split("/").some(part => !part || part.startsWith("."))) return new Response("Invalid preview path", { status: 400 });
      const rawBranch = branch.split("/").map(encodeURIComponent).join("/");
      const upstream = await fetch("https://raw.githubusercontent.com/" + REPO + "/" + rawBranch + "/" + projectFile.split("/").map(encodeURIComponent).join("/"));
      if (!upstream.ok) return new Response(upstream.status === 404 ? "Preview file not found in the public main branch." : "Preview source unavailable.", { status: upstream.status });
      const ext = projectFile.toLowerCase().split(".").pop();
      const types = { html:"text/html; charset=utf-8", htm:"text/html; charset=utf-8", js:"application/javascript; charset=utf-8",
        css:"text/css; charset=utf-8", json:"application/json; charset=utf-8", wasm:"application/wasm",
        svg:"image/svg+xml", png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", webp:"image/webp", gif:"image/gif",
        ico:"image/x-icon", mp3:"audio/mpeg", ogg:"audio/ogg", wav:"audio/wav", pck:"application/octet-stream",
        data:"application/octet-stream", br:"application/octet-stream", gz:"application/gzip", ttf:"font/ttf", woff:"font/woff", woff2:"font/woff2" };
      const lowerPath = projectFile.toLowerCase();
      let contentType = types[ext] || "application/octet-stream";
      if (lowerPath.endsWith(".wasm.br") || lowerPath.endsWith(".wasm.gz")) contentType = "application/wasm";
      else if (lowerPath.endsWith(".js.br") || lowerPath.endsWith(".js.gz")) contentType = "application/javascript; charset=utf-8";
      else if (lowerPath.endsWith(".css.br") || lowerPath.endsWith(".css.gz")) contentType = "text/css; charset=utf-8";
      const headers = new Headers(upstream.headers);
      headers.set("content-type", contentType);
      headers.set("cache-control", "no-store, max-age=0");
      headers.set("access-control-allow-origin", "*");
      headers.set("cross-origin-resource-policy", "cross-origin");
      headers.set("x-content-type-options", "nosniff");
      headers.set("referrer-policy", "no-referrer");
      // Project HTML is untrusted. Give each preview document an opaque origin while
      // allowing its game/application scripts to run; never grant allow-same-origin.
      if (ext === "html" || ext === "htm") {
        headers.set("content-security-policy", "sandbox allow-scripts");
      }
      if (lowerPath.endsWith(".br")) headers.set("content-encoding", "br");
      else if (lowerPath.endsWith(".gz")) headers.set("content-encoding", "gzip");
      return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers });
    }
if (url.pathname === "/motion-plan") {
      const cors = {
        "content-type": "application/json; charset=utf-8",
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, OPTIONS",
        "access-control-allow-headers": "content-type",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff"
      };
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      if (request.method !== "GET") return new Response(JSON.stringify({ error: "GET required." }), { status: 405, headers: cors });
      try {
        const projectPath = validateWorkspacePath(url.searchParams.get("project") || "", true);
        const branch = validateProjectBranch(url.searchParams.get("ref") || "");
        if (projectPath === "workspace" || branch === "main")
          return new Response(JSON.stringify({ error: "Use a workspace project and an isolated forge/projects/ branch." }), { status: 400, headers: cors });
        const path = projectPath + "/vox/production-plan.json";
        let file;
        try {
          file = await github(env, "contents/" + path.split("/").map(encodeURIComponent).join("/") + "?ref=" + encodeURIComponent(branch));
        } catch (error) {
          if (String(error && error.message || error).includes("GitHub API 404"))
            return new Response(JSON.stringify({ error: "VOX plan not published yet." }), { status: 404, headers: cors });
          throw error;
        }
        if (!file || file.encoding !== "base64" || typeof file.content !== "string")
          return new Response(JSON.stringify({ error: "VOX plan is not a readable text file." }), { status: 415, headers: cors });
        const plan = JSON.parse(decodeBase64Utf8(file.content));
        validateVoxProductionPlan(plan);
        return new Response(JSON.stringify({ sha: file.sha, plan: plan }), { status: 200, headers: cors });
      } catch (error) {
        return new Response(JSON.stringify({ error: String(error && error.message || error).slice(0, 1000) }), { status: 400, headers: cors });
      }
    }
    if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401);

    if (url.pathname === "/health" && request.method === "GET")
      return json({ ok: true, service: "FORGE Remote Controller" });
    if (url.pathname === "/mcp" && request.method !== "POST")
      return json({ error: "MCP endpoint accepts POST requests only." }, 405);
    if (url.pathname !== "/mcp")
      return json({ error: "Not found." }, 404);

    let message;
    try { message = await request.json(); }
    catch { return rpcError(null, -32700, "Parse error"); }

    if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string")
      return rpcError(message?.id ?? null, -32600, "Invalid Request");

    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (message.method === "initialize") {
      return rpc(message.id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "FORGE-OS Remote Controller", version: "0.9.0" },
        instructions: "For YouTube research, use forge_viral_radar_search for Arabic/English public-video discovery, forge_viral_video_analyze for a single video, and forge_viral_channel_analyze for a channel. These tools require the YOUTUBE_API_KEY Worker Secret and return public metadata plus thumbnail image content where available. Ask the user for transcripts and representative frame screenshots when needed; never invent CTR, retention, private analytics, or missing frames. For VOX/video production, call forge_vox_director_playbook before directing; for original 2D vector artwork, create a self-contained SVG and, only after user approval, use forge_vox_illustration_save; inspect and revise saved art with forge_vox_illustration_read and expected_sha; load specialist playbooks for story, cinematography, infographics, motion graphics, 2D illustration, and post-production; create a version 1 plan with scenes and timeline clips; validate it with forge_vox_plan_validate; and after user approval save with forge_vox_plan_save on an isolated forge/projects/ branch. The standalone VOX editor imports an exported JSON plan; GET /motion-plan exposes the saved public plan as read-only JSON for external clients and does not automatically sync the editor. The repository is public, so never store secrets or private notes in the plan. For a new project or major feature, call forge_project_plan first and use its product, architecture, UX, engineering, QA, security, and release handoffs as a checklist; this is model-directed planning, not autonomous agent spawning; persist approved plans with forge_project_plan_save, recover them with forge_project_plan_read, and record task status with forge_project_task_update using the latest file SHA. FORGE executes only explicitly requested on-demand builds. Project source must be committed under workspace/. Create an isolated forge/projects/<name> branch with forge_project_branch_create before project work; use forge_terminal_run for short disposable commands; use forge_cloud_run for dependency installation, longer tests, and project tasks; cloud sessions use a temporary runner without repository secrets and can save project-only changes to the same isolated branch only when save_changes=true; use forge_project_branch_list to find projects; create point-in-time snapshots with forge_project_backup_create, inspect them with forge_project_backup_list, restore into a new isolated branch with forge_project_backup_restore (never overwrites the source branch), and delete only an explicitly selected old snapshot with forge_project_backup_delete; read forge_project_context_read at the start of a continuing project task and update forge_project_context_save with confirmed architecture, decisions, constraints, and TODOs (never credentials); run forge_project_inspect followed by forge_project_preflight for a read-only structural release check before any explicitly authorized engine test/build; preflight does not execute code or consume Actions quota; use forge_video_edit_spec_save/read to persist and retrieve Claude’s single-clip director decision on an isolated branch; after the source video is already in the configured R2 media bucket and the owner has configured the four FORGE_R2_* GitHub Actions secrets, use forge_video_render_cloud only after explicit user approval to dispatch the trusted-main-branch FFmpeg runner; use forge_video_render_status to check the latest runner; it uploads the MP4 to the exact R2 output key; the Drive connector is not assumed and media must never be committed to Git; use forge_asset_upload/list/delete/download_url for optional Cloudflare R2 assets only when FORGE_ASSETS_BUCKET is configured; use forge_asset_import or forge_asset_import_batch to explicitly stage selected R2 files into the project branch before a separately authorized build. R2 assets are not fetched automatically by GitHub build runners. Pass that branch to forge_project_inspect, forge_workspace_list/read/write/batch_write, forge_preview_url, and forge_dispatch_build. Writes to main are blocked; project changes stay isolated until explicitly reviewed and merged. Existing files require expected_sha from forge_workspace_read. Use forge_preview_url for interactive browser previews of committed HTML projects; use forge_game_preview_url to retrieve the latest successfully deployed Godot/Unity Web build; preview is read-only and auto-refreshes when a new commit touches the project folder. Never claim a build succeeded until forge_build_details confirms it.",
      });
    }
    if (message.method === "ping") return rpc(message.id, {});
    if (message.method === "tools/list") return rpc(message.id, { tools: TOOLS });
    if (message.method === "tools/call") {
      const name = message.params?.name;
      const args = message.params?.arguments || {};
      try {
        const result = await callTool(name, args, env);
        const content = [{ type: "text", text: JSON.stringify(result, null, 2) }];
        const previewIds = Array.isArray(result?.preview_image_video_ids) ? result.preview_image_video_ids.slice(0, 3) : [];
        for (const videoId of previewIds) {
          try {
            const image = await youtubeThumbnailContent(videoId);
            if (image) content.push(image);
          } catch { /* Thumbnail failures do not invalidate the metadata analysis. */ }
        }
        return rpc(message.id, { content, isError: false });
      } catch (error) {
        return rpc(message.id, { content: [{ type: "text", text: String(error?.message || error) }], isError: true });
      }
    }
    if (message.method.startsWith("notifications/")) return new Response(null, { status: 202 });
    return rpcError(message.id ?? null, -32601, "Method not found");
  },
};

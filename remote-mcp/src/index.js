import { PREVIEW_APP_HTML } from "./preview-app.js";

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
    { id: "architect", title: "Solution architect", mission: "Choose a maintainable architecture, data model, module boundaries, platform strategy and VS Code workspace plan.", boundaries: ["Prefer existing repository conventions and supported engines.", "Do not add paid services or credentials without explicit approval."] },
    { id: "designer", title: "UX and visual design specialist", mission: "Define information architecture, interaction flows, accessibility, design tokens, visual identity and responsive states.", boundaries: ["Do not substitute a generic template for the requested product identity."] },
    { id: "engineer", title: engine, mission: "Implement the complete product behavior in reviewable vertical slices, including selected data and service integrations.", boundaries: ["Work only on the selected isolated project branch.", "Read existing project context before changing files.", "Never claim an unselected integration is active."] },
    { id: "assets", title: "Asset pipeline specialist", mission: "Organize original or licensed assets, record provenance, optimize formats and connect animation/audio/3D resources.", boundaries: ["Unknown asset rights are blockers; hashes do not prove ownership."] },
    { id: "performance", title: "Performance engineer", mission: "Define target-device budgets and capture real frame-time, memory, startup and load measurements.", boundaries: ["Never invent profiler results or infer runtime performance from source code."] },
    { id: "security", title: "Security and privacy reviewer", mission: "Review input validation, permissions, dependency exposure, privacy, secrets and unsafe file operations.", boundaries: ["Never place tokens, passwords, private keys or signing secrets in source or project memory."] },
    { id: "release", title: "Release and delivery specialist", mission: "Prepare versioning, icons, metadata, release notes, signing requirements, artifact checks and delivery checklist.", boundaries: ["No build, signing, publishing, external account access or paid service activation without separate approval."] },
    { id: "qa", title: "Final QA and verification engineer", mission: "At the final phase, run risk-based tests, engine validation, runtime checks and artifact verification; report exact evidence.", boundaries: ["QA is the final phase after implementation and release preparation.", "Never claim a device, browser or engine test ran unless its result is available."] }
  ];
  const tasks = [
    { id: "P1", agent: "product", title: "Clarify product scope", depends_on: [], deliverables: ["User stories", "Functional and non-functional requirements", "Open questions and explicit assumptions"], acceptance: ["Every core user journey has a measurable acceptance criterion.", "Out-of-scope work is recorded."] },
    { id: "P2", agent: "architect", title: "Design technical foundation and developer workspace", depends_on: ["P1"], deliverables: ["Architecture decision record", "Data and module boundaries", "Platform/dependency choices", "VS Code tasks, extensions and debug plan"], acceptance: ["Choices match requested platform and repository constraints.", "No unapproved paid dependency or external service is introduced."] },
    { id: "P3", agent: "designer", title: "Create product UI/UX and interaction system", depends_on: ["P1", "P2"], deliverables: ["Screen/scene and interaction map", "Design tokens and responsive states", "Accessibility and localization requirements"], acceptance: ["Primary flows and empty/loading/error states are covered.", "Visual identity reflects the brief rather than a generic scaffold."] },
    { id: "P4", agent: "engineer", title: "Implement complete core product", depends_on: ["P2", "P3"], deliverables: ["Working core journeys", "Modular source and data layers", "Selected service integrations", "Setup and configuration notes"], acceptance: ["Core behavior is implemented, not merely mocked.", "Only explicitly selected integrations are claimed."] },
    { id: "P5", agent: "assets", title: "Integrate assets, animation and media pipeline", depends_on: ["P4"], deliverables: ["Asset inventory", "Rights/provenance records", "Optimized media and animation integration"], acceptance: ["Every shipped asset has a traceable rights record.", "Unknown rights are flagged as blockers."] },
    { id: "P6", agent: "performance", title: "Prepare performance budgets and profiling evidence", depends_on: ["P4", "P5"], deliverables: ["Target-device budget", "Profiler capture plan", "Measured performance report when runtime evidence is available"], acceptance: ["Device/build conditions are recorded.", "No unmeasured performance claims are made."] },
    { id: "P7", agent: "security", title: "Security, documentation and release preparation", depends_on: ["P4", "P5", "P6"], deliverables: ["Threat/privacy review", "Dependency and secret review", "Reproducible setup", "Release evidence checklist and metadata"], acceptance: ["No credentials are committed.", "Release prerequisites and unresolved blockers are documented."] },
    { id: "P8", agent: "qa", title: "Final QA, engine validation and artifact verification", depends_on: ["P7"], deliverables: ["Static analysis and automated test logs", "Native engine import/compile and runtime evidence", "Artifact integrity/install report", "Defect and limitation report"], acceptance: ["Testing happens after implementation and release preparation.", "No test, device, engine or artifact result is fabricated."] }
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
      final_qa_after_implementation_and_release_preparation: true,
      confirm_signing_publishing_external_accounts_and_paid_services: true,
      automatic_retries: false,
      secrets_in_project_memory_or_source: false
    },
    limitations: [
      "This tool creates a plan and specialist handoff contracts; it does not spawn independent AI models or execute tasks.",
      "The production sequence intentionally defers final QA and test execution until implementation, integrations, assets, performance preparation, security and release preparation are complete.",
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
        task.title.length > 240 || !Array.isArray(task.depends_on) || task.depends_on.length > 20 ||
        (task.description !== undefined && (typeof task.description !== "string" || task.description.length > 4000)) ||
        (task.acceptance !== undefined && (!Array.isArray(task.acceptance) || task.acceptance.length > 30 || task.acceptance.some(item => typeof item !== "string" || item.length > 500))) ||
        (task.deliverables !== undefined && (!Array.isArray(task.deliverables) || task.deliverables.length > 30 || task.deliverables.some(item => typeof item !== "string" || item.length > 500))) ||
        (task.agent !== undefined && !agentIds.has(task.agent))) {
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

const TOOLS = [
  {
    name: "forge_project_resume",
    description: "Resume an existing FORGE project in one read-only operation. Checks the selected isolated branch, inspects project files, restores FORGE_CONTEXT.md decisions and TODOs, reads the saved plan/task statuses when present, and lists available backups. Call this before continuing work. Does not write, build, delete, or publish.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string", description: "Project directory such as workspace/my-game." },
        branch: { type: "string", description: "Exact existing forge/projects/ branch." }
      },
      required: ["project_path", "branch"],
      additionalProperties: false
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
    description: "Update one saved task status with optimistic concurrency. A task can be marked completed only when all dependencies are completed and an acceptance summary plus at least one existing workspace evidence file are supplied; evidence file paths are read and their Git blob SHAs are recorded. Requires confirm=true and expected_sha from the latest forge_project_plan_read.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string" },
        branch: { type: "string" },
        task_id: { type: "string", minLength: 1, maxLength: 24 },
        status: { type: "string", enum: ["pending", "in_progress", "blocked", "completed"] },
        note: { type: "string", maxLength: 2000, description: "Progress note. For completion, summarize the acceptance result." },
        evidence_paths: { type: "array", items: { type: "string", minLength: 1, maxLength: 500 }, maxItems: 20, description: "Workspace-relative files that prove completion; each file is read and verified to exist." },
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
    name: "forge_project_branch_delete",
    description: "Delete one exact isolated project branch only after at least one point-in-time backup exists. Requires the exact current head SHA and confirm=true. Keeps all backup refs; never deletes main or backup refs.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Exact existing forge/projects/ branch selected by the user." },
        expected_head_sha: { type: "string", pattern: "^[a-fA-F0-9]{40}$", description: "Current commit SHA returned by forge_project_branch_list; prevents deleting a branch that changed after review." },
        confirm: { type: "boolean", description: "Must be true only after the user confirms deletion of this exact branch." }
      },
      required: ["branch", "expected_head_sha", "confirm"],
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
    description: "Run a read-only, engine-aware release preflight. For Godot it resolves the configured main scene and checks export presets; for Unity it parses the pinned editor version, package manifest, scene/build settings, tests and local Android build entry point. It also validates project-level VS Code task and extension recommendations for Flutter, Godot and Unity. Returns static quality signals only; does not execute code, install dependencies, consume Actions quota, or build.",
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
    name: "forge_project_asset_vault",
    description: "Inventory committed project assets and check rights/provenance records. Read-only; hashes and Git blob IDs do not prove ownership.",
    inputSchema: { type: "object", properties: {
      project_path: { type: "string" }, branch: { type: "string" }
    }, required: ["project_path"], additionalProperties: false }
  },
  {
    name: "forge_project_performance_budget",
    description: "Compare declared performance limits with recorded measurements in FORGE-PERFORMANCE.json. Does not run a profiler or invent measurements.",
    inputSchema: { type: "object", properties: {
      project_path: { type: "string" }, branch: { type: "string" }
    }, required: ["project_path"], additionalProperties: false }
  },
  {
    name: "forge_project_release_readiness",
    description: "Read evidence gates in FORGE-RELEASE.json and report release blockers. Does not build, sign, upload or publish.",
    inputSchema: { type: "object", properties: {
      project_path: { type: "string" }, branch: { type: "string" }
    }, required: ["project_path"], additionalProperties: false }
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
    _meta: { ui: { resourceUri: "ui://forge/live-preview", visibility: ["model", "app"] } },
  },
  {
    name: "forge_game_preview_url",
    description: "Find the latest successful Godot or Unity Web export workflow that also completed its GitHub Pages deployment, and return the playable browser preview URL. Read-only; does not start a build.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    _meta: { ui: { resourceUri: "ui://forge/live-preview", visibility: ["model", "app"] } },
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
    description: "Run a user-requested setup, dependency installation, test, or project command in a fresh isolated GitHub-hosted cloud workspace. The runner is temporary, has no repository secrets, and has a 10-minute command limit. Requires confirm=true. Set save_changes=true only when the user explicitly wants resulting project files committed to the same isolated forge/projects/ branch; saved changes are limited to 200 files and 50 MB per session. This consumes GitHub Actions quota.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Existing forge/projects/ branch; main is not allowed." },
        project_path: { type: "string", description: "Project directory inside workspace/." },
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
    inputSchema: { type: "object", properties: { branch: { type: "string" }, project_path: { type: "string" }, cursor: { type: "string", description: "Opaque pagination cursor returned by the previous page." } }, required: ["branch","project_path"], additionalProperties: false }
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
    name: "forge_health",
    description: "Check that the authenticated FORGE remote controller is online and configured. Does not start a build.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "forge_dispatch_build",
    description: "Start one temporary GitHub Actions build for a project already committed under workspace/. Flutter supports test, Android APK, Android AAB, Web and Linux outputs; platform folders for Android/Web/Linux are bootstrapped when missing. This consumes GitHub Actions quota. Call only after the user explicitly asks to build/test and set confirm=true. Optional R2 sync is off by default; set sync_assets=true only when the user explicitly selects the exact asset_paths to stage for this one run.",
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
  {
    name: "forge_studio_capabilities",
    description: "Return the complete FORGE studio capability map, the MCP tools that operate each domain, and honest execution/verification boundaries. Read-only; does not start jobs or modify files.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "forge_project_capability_audit",
    description: "Audit a committed project against FORGE's generated production systems: VS Code, asset/character/animation/cinematic, world, gameplay/runtime, AI/adaptive AI, test scaffolding, and release manifests. Reports source presence and gaps only; does not import engines, run tests, or build.",
    inputSchema: {
      type: "object",
      properties: {
        project_path: { type: "string", description: "Project directory under workspace/." },
        branch: { type: "string", description: "Existing isolated forge/projects/ branch." }
      },
      required: ["project_path", "branch"],
      additionalProperties: false
    },
  },,

  {
    name: "forge_motion_plan_read",
    description: "Read the committed FORGE Motion Director plan and its Git blob SHA so the browser Motion Studio can sync it. Read-only.",
    inputSchema: { type:"object", properties:{ project_path:{type:"string"}, branch:{type:"string"} }, required:["project_path","branch"], additionalProperties:false }
  },
  {
    name: "forge_motion_plan_publish",
    description: "Publish a reviewed Motion Director plan to FORGE_MOTION_PLAN.json on an isolated project branch. The Motion Studio polls this file and syncs the plan. Requires confirm=true; updates require expected_sha from forge_motion_plan_read.",
    inputSchema: { type:"object", properties:{ project_path:{type:"string"}, branch:{type:"string"}, plan:{type:"object"}, expected_sha:{type:"string",pattern:"^[a-fA-F0-9]{40}$"}, confirm:{type:"boolean"} }, required:["project_path","branch","plan","confirm"], additionalProperties:false }
  },
];

async function callTool(name, args, env) {

  if (name === "forge_motion_plan_read") {
    const projectPath = validateWorkspacePath(args.project_path, true);
    const branch = validateProjectBranch(args.branch);
    if (projectPath === "workspace" || branch === "main" || !branch.startsWith("forge/projects/"))
      throw new Error("Motion plans require a project folder and an isolated forge/projects/ branch.");
    const path = projectPath + "/FORGE_MOTION_PLAN.json";
    const file = await callTool("forge_workspace_read", { path, branch }, env);
    let plan;
    try { plan = JSON.parse(file.content); } catch { throw new Error("FORGE_MOTION_PLAN.json is not valid JSON."); }
    return { project_path:projectPath, branch, path, sha:file.sha, plan };
  }

  if (name === "forge_motion_plan_publish") {
    if (args.confirm !== true) throw new Error("Motion plan was not published: confirm=true is required.");
    const projectPath = validateWorkspacePath(args.project_path, true);
    const branch = validateProjectBranch(args.branch);
    if (projectPath === "workspace" || branch === "main" || !branch.startsWith("forge/projects/"))
      throw new Error("Motion plans can only be published inside a project on an isolated forge/projects/ branch.");
    const plan = args.plan;
    if (!plan || typeof plan !== "object" || Array.isArray(plan) || plan.version !== 1)
      throw new Error("Motion plan must be a version 1 JSON object.");
    if (!Array.isArray(plan.clips) || plan.clips.length > 1000 ||
        (plan.scenes !== undefined && (!Array.isArray(plan.scenes) || plan.scenes.length > 500)) ||
        (plan.voiceSegments !== undefined && (!Array.isArray(plan.voiceSegments) || plan.voiceSegments.length > 500)))
      throw new Error("Motion plan clips/scenes/voiceSegments must be bounded arrays.");
    const serialized = JSON.stringify(plan, null, 2);
    if (new TextEncoder().encode(serialized).byteLength > 1500000)
      throw new Error("Motion plan exceeds the 1.5 MB publish limit.");
    const path = projectPath + "/FORGE_MOTION_PLAN.json";
    let current = null;
    try { current = await callTool("forge_workspace_read", { path, branch }, env); }
    catch (error) { if (!String(error?.message || error).includes("GitHub API 404")) throw error; }
    if (current && !args.expected_sha) throw new Error("Existing motion plan requires expected_sha from forge_motion_plan_read.");
    if (current && current.sha !== args.expected_sha) throw new Error("Stale motion plan; read the latest version before publishing.");
    if (!current && args.expected_sha) throw new Error("expected_sha was supplied but no motion plan exists yet.");
    const saved = await callTool("forge_workspace_write", {
      path, branch, content:serialized, ...(args.expected_sha ? {expected_sha:args.expected_sha}:{}), confirm:true
    }, env);
    return {...saved, project_path:projectPath, plan_version:plan.version, clips:plan.clips.length,
      scenes:Array.isArray(plan.scenes)?plan.scenes.length:0,
      note:"Motion plan committed. The Motion Director browser panel can now poll /motion-plan and sync this plan. No video render or MP4 export was started."};
  }



  if (name === "forge_studio_capabilities") {
    return {
      service: "FORGE-OS Remote MCP",
      catalog_version: "1.0",
      domains: [
        { id:"web_app", label:"Websites and web apps", capabilities:["workspace editing","project inspection","structural preflight","committed browser preview","on-demand web build","artifact download"], tools:["forge_project_plan","forge_workspace_list","forge_workspace_read","forge_workspace_write","forge_workspace_batch_write","forge_project_inspect","forge_project_preflight","forge_preview_url","forge_dispatch_build","forge_build_details","forge_artifact_download"] },
        { id:"flutter", label:"Flutter applications", capabilities:["source delivery","project inspection","preflight","cloud test/APK/AAB/Web/Linux jobs","artifact tracking"], tools:["forge_workspace_batch_write","forge_project_inspect","forge_project_preflight","forge_dispatch_build","forge_build_details","forge_build_logs","forge_artifact_download"] },
        { id:"godot_unity", label:"Godot and Unity games", capabilities:["native source handoff","asset and character pipelines","animation/IK/retarget/visemes","cinematics","world and level design","gameplay/runtime systems","enemy/squad/adaptive AI","headless engine test/import and exports when explicitly dispatched","published Web game preview"], tools:["forge_workspace_batch_write","forge_project_inspect","forge_project_preflight","forge_project_asset_vault","forge_project_performance_budget","forge_project_release_readiness","forge_game_preview_url","forge_dispatch_build","forge_build_details","forge_build_logs"] },
        { id:"vscode", label:"VS Code workspace", capabilities:["workspace settings","tasks","launch profiles","extensions","Dev Container configuration"], tools:["forge_workspace_read","forge_workspace_write","forge_workspace_batch_write","forge_project_inspect","forge_project_preflight"] },
        { id:"ui_ux", label:"UI/UX and visual design", capabilities:["design-system source","responsive UI implementation","accessibility/RTL source handoff","committed browser preview"], tools:["forge_workspace_batch_write","forge_preview_url","forge_project_preflight"] },
        { id:"motion_video", label:"Motion and video production", capabilities:["motion project source/data handoff","scene/shot/voice/post-production manifests","asset storage and retrieval","web preview of supported HTML deliverables"], tools:["forge_workspace_batch_write","forge_asset_upload","forge_asset_list","forge_asset_download_url","forge_asset_import","forge_asset_import_batch","forge_preview_url"] , limitations:["The browser Motion Studio and its motion-plan endpoint are not a remote video-rendering engine. MP4 rendering/export is not certified by this MCP catalog."] },
        { id:"production", label:"Production, assets, performance and release", capabilities:["project memory and plans","branching/backups","asset provenance","performance budget review","release evidence gates","artifact storage"], tools:["forge_project_resume","forge_project_plan_read","forge_project_plan_save","forge_project_task_update","forge_project_context_read","forge_project_context_save","forge_project_branch_create","forge_project_branch_list","forge_project_branch_compare","forge_project_backup_create","forge_project_backup_list","forge_project_backup_restore","forge_project_asset_vault","forge_project_performance_budget","forge_project_release_readiness","forge_studio_artifact_save"] },
        { id:"execution_qa", label:"Execution and final QA", capabilities:["read-only preflight","ephemeral terminal","cloud sessions","on-demand builds/tests","run/job/log inspection","artifact verification"], tools:["forge_project_preflight","forge_terminal_run","forge_terminal_latest","forge_terminal_details","forge_terminal_logs","forge_cloud_run","forge_cloud_latest","forge_cloud_details","forge_cloud_logs","forge_dispatch_build","forge_latest_build","forge_build_details","forge_build_logs","forge_artifact_download"] }
      ],
      safety: { writes_require_isolated_branch:true, writes_require_confirm:true, existing_file_updates_require_expected_sha:true, builds_require_explicit_confirmation:true, r2_sync_is_opt_in:true, tests_remain_final_phase:true },
      limitations: ["MCP exposes project operations and source handoff; it does not autonomously spawn specialist models.","Browser-only authoring panels are not callable as remote engine APIs; their project output must be committed through workspace tools.","Native runtime preview, engine import, tests and builds require the relevant explicit on-demand job and are not inferred from source presence."]
    };
  }

  if (name === "forge_project_capability_audit") {
    const projectPath = validateWorkspacePath(args.project_path, true);
    const branch = validateProjectBranch(args.branch);
    if (projectPath === "workspace") throw new Error("Choose a project directory inside workspace/.");
    const report = await callTool("forge_project_inspect", { project_path: projectPath, branch }, env);
    const paths = new Set(report.files.map(file => file.path.slice(projectPath.length + 1)));
    const groups = [
      ["vscode","VS Code workspace",[".vscode/tasks.json",".vscode/settings.json",".vscode/launch.json",".vscode/extensions.json",".devcontainer/devcontainer.json"]],
      ["assets","Asset provenance and integrity",["ASSET-RIGHTS.json","FORGE-ASSET-CATALOG.json","FORGE-ASSET-PIPELINE.md","forge-assets-manifest.json"]],
      ["characters","Character and rig pipeline",["FORGE-CHARACTERS.json","FORGE-CHARACTER-PIPELINE.md","FORGE-CHARACTER-STUDIO.md"]],
      ["animation","Animation, IK and retargeting",["FORGE-CHARACTER-IK-RETARGET-VISEMES.md","FORGE-RETARGET-PROFILE.json"]],
      ["cinematics","Cinematic timeline",["FORGE-CINEMATIC-TIMELINE.md"]],
      ["world","World generation and level design",["FORGE-WORLD-PROFILE.json","FORGE-BIOME-PROFILE.json","FORGE-WORLD-STUDIO-IMPORT.md","FORGE-WORLD-ARTIST-STUDIO.md"]],
      ["gameplay","Gameplay and runtime foundations",["FORGE-GAMEPLAY-PROFILE.json","FORGE-RUNTIME-PROFILE.json","FORGE-GAMEPLAY-SYSTEMS.md","FORGE-RUNTIME-FOUNDATIONS.md"]],
      ["ai","Enemy, squad and adaptive AI",["FORGE-AI-PROFILE.json","FORGE-AI-SYSTEMS.md"]],
      ["scene","Scene and prefab tools",["FORGE-SCENE-PIPELINE.md"]],
      ["production","Production quality gates",["FORGE-PROJECT-MANIFEST.json","FORGE-PERFORMANCE.json","FORGE-RELEASE.json"]],
      ["tests","Automated test scaffolding",["tests","integration_test","Assets/Tests","scripts/tests","test"]]
    ];
    const features = groups.map(([id,label,markers]) => {
      const found = markers.filter(marker => paths.has(marker) || [...paths].some(path => path.startsWith(marker + "/")));
      return { id,label,status:found.length?"source_present":"not_detected",found,missing:markers.filter(marker=>!found.includes(marker)) };
    });
    const sourcePresent = features.filter(item=>item.status==="source_present").length;
    return {
      project_path:projectPath,branch,engine:report.engine,framework:report.framework,
      source_files:report.file_count,total_source_bytes:report.total_source_bytes,
      features,summary:{groups_detected:sourcePresent,groups_total:features.length,groups_missing:features.length-sourcePresent},
      verification:{source_inventory:"completed",native_engine_import:"not_run",automated_tests:"not_run",runtime_preview:"not_run",builds:"not_run"},
      next_step:"Resolve missing source groups as required by the project brief, then run forge_project_preflight. Keep engine import, automated tests, runtime smoke tests and builds for the explicitly authorized final QA phase.",
      note:"This is a committed-file capability audit only. File presence does not prove successful compilation, runtime integration, behavior, performance or release readiness."
    };
  }


  if (name === "forge_project_resume") {
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("Resume requires an isolated forge/projects/ branch.");
    const projectPath = validateWorkspacePath(args.project_path, true);
    if (projectPath === "workspace") throw new Error("Choose a project directory inside workspace/.");
    const headSha = await branchHead(env, branch);
    const inventory = await callTool("forge_project_inspect", { project_path: projectPath, branch }, env);
    const optionalRead = async name => {
      try { return await callTool(name, { project_path: projectPath, branch }, env); }
      catch (error) {
        if (String(error?.message || error).includes("GitHub API 404")) return null;
        throw error;
      }
    };
    const [context, plan, backups] = await Promise.all([
      optionalRead("forge_project_context_read"),
      optionalRead("forge_project_plan_read"),
      callTool("forge_project_backup_list", { branch }, env)
    ]);
    return {
      resumed: true, branch, head_sha: headSha, project_path: projectPath,
      inventory, saved_context: context, saved_plan: plan,
      backups,
      next_step: "Continue from the saved context and TODOs. Inspect relevant files before editing. Preserve existing architecture and never overwrite the original project with a backup restore.",
      note: "Read-only resume snapshot. No files were changed and no build or test was run."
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
    const evidencePaths = args.evidence_paths === undefined ? [] : args.evidence_paths;
    if (!Array.isArray(evidencePaths) || evidencePaths.length > 20 ||
        evidencePaths.some(path => typeof path !== "string" || !path.trim() || path.length > 500))
      throw new Error("evidence_paths must contain at most 20 non-empty workspace-relative file paths.");
    if (args.status === "completed" && (!note.trim() || evidencePaths.length === 0))
      throw new Error("A task cannot be completed without an acceptance summary and at least one verifiable evidence file path.");
    const target = validateProjectMemoryTarget(args.project_path, args.branch);
    const file = await callTool("forge_workspace_read", { path: target.path, branch: target.branch }, env);
    if (file.sha !== args.expected_sha) throw new Error("Stale project plan version; read the latest plan before updating a task.");
    let plan;
    try { plan = JSON.parse(file.content); } catch { throw new Error("Saved FORGE_PLAN.json is not valid JSON."); }
    validateProjectPlanDocument(plan);
    const task = plan.tasks.find(item => item.id === args.task_id);
    if (!task) throw new Error("Task not found in saved project plan: " + args.task_id);
    if (args.status === "completed") {
      const unresolved = task.depends_on.filter(id => plan.tasks.find(item => item.id === id)?.status !== "completed");
      if (unresolved.length) throw new Error("Task completion blocked: dependencies are not completed: " + unresolved.join(", "));
    }
    const verifiedEvidence = [];
    for (const evidencePath of evidencePaths) {
      const safeEvidencePath = validateWorkspacePath(evidencePath, false);
      if (!safeEvidencePath.startsWith("workspace/")) throw new Error("Evidence files must be inside workspace/.");
      const evidenceFile = await callTool("forge_workspace_read", { path: safeEvidencePath, branch: target.branch }, env);
      verifiedEvidence.push({ path: safeEvidencePath, sha: evidenceFile.sha });
    }
    const now = new Date().toISOString();
    task.status = args.status;
    task.updated_at = now;
    if (args.status === "completed") {
      task.completed_at = now;
      task.completion_evidence = { summary: note.trim(), files: verifiedEvidence, verified_at: now };
    } else {
      delete task.completed_at;
      delete task.completion_evidence;
    }
    task.updates = Array.isArray(task.updates) ? task.updates.slice(-19) : [];
    task.updates.push({ status: args.status, note, evidence_paths: verifiedEvidence.map(item => item.path), updated_at: now });
    plan.updated_at = now;
    validateProjectPlanDocument(plan);
    const saved = await callTool("forge_workspace_write", {
      path: target.path, branch: target.branch, content: JSON.stringify(plan, null, 2),
      expected_sha: file.sha, confirm: true
    }, env);
    return { ...saved, task_id: task.id, status: task.status, updated_at: now,
      note: "Task status saved to FORGE_PLAN.json. No task execution or build was started." };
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
  if (name === "forge_project_branch_delete") {
    if (args.confirm !== true) throw new Error("Project deletion not performed: confirm=true is required after the user confirms the exact branch.");
    const branch = validateProjectBranch(args.branch);
    if (branch === "main") throw new Error("The main branch can never be deleted by the FORGE Vault.");
    if (typeof args.expected_head_sha !== "string" || !/^[a-f0-9]{40}$/i.test(args.expected_head_sha))
      throw new Error("A valid expected_head_sha from the latest project list is required.");
    const currentSha = await branchHead(env, branch);
    if (currentSha.toLowerCase() !== args.expected_head_sha.toLowerCase())
      throw new Error("Project branch changed after review. Refresh the project list and confirm again; nothing was deleted.");
    const backups = await listProjectBackups(env, branch);
    if (backups.length < 1)
      throw new Error("Deletion blocked: create at least one point-in-time backup first. The live project was not changed.");
    await github(env, "git/refs/heads/" + branch, { method: "DELETE" });
    return {
      deleted: true, branch, deleted_head_sha: currentSha,
      retained_backups: backups.length, backups,
      note: "Only the live project branch ref was deleted. Its backup refs and commits remain available for restoration into a new branch."
    };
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
    const readProjectText = async relativePath => {
      const item = report.files.find(file => file.path === report.project_path + "/" + relativePath);
      if (!item || item.size > 256 * 1024) return null;
      const result = await github(env, "contents/" + report.project_path + "/" + relativePath + "?ref=" + encodeURIComponent(report.branch));
      return result.encoding === "base64" && typeof result.content === "string" ? decodeBase64Utf8(result.content) : null;
    };
    const qualitySignals = {
      scripts: [...paths].filter(path => [".gd", ".cs", ".js", ".ts", ".tsx", ".jsx"].some(ext => path.toLowerCase().endsWith(ext))).length,
      scenes: [...paths].filter(path => path.toLowerCase().endsWith(".tscn") || path.toLowerCase().endsWith(".unity")).length,
      prefabs: [...paths].filter(path => path.toLowerCase().endsWith(".prefab")).length,
      tests: [...paths].filter(path => path.toLowerCase().split("/").some(part => ["test", "tests", "__tests__"].includes(part)) || /(_test|Tests?)\.(gd|cs|js|ts)$/i.test(path)).length,
      export_presets: has("export_presets.cfg"),
      vscode_tasks: has(".vscode/tasks.json"),
      vscode_extensions: has(".vscode/extensions.json")
    };
    if (["Godot", "Unity", "Flutter"].includes(report.engine)) {
      if (!qualitySignals.vscode_tasks) add("warning", "vscode_tasks_missing", "No project-level .vscode/tasks.json was found; engine commands are not discoverable from the workspace task runner.");
      else {
        try {
          const taskDoc = JSON.parse(await readProjectText(".vscode/tasks.json") || "{}");
          const labels = Array.isArray(taskDoc.tasks) ? taskDoc.tasks.map(task => task?.label).filter(Boolean) : [];
          if (!labels.length) add("warning", "vscode_tasks_empty", "The VS Code tasks file is valid JSON but has no runnable tasks.");
          else add("info", "vscode_tasks_found", "Project-level VS Code task runner contains " + labels.length + " tasks.");
          const expected = report.engine === "Godot" ? "Godot: Headless Smoke Tests" : report.engine === "Unity" ? "Unity: Run PlayMode Tests" : "Flutter: Test";
          if (!labels.includes(expected)) add("warning", "vscode_engine_task_missing", "Expected engine task is missing: " + expected);
        } catch { add("blocker", "vscode_tasks_invalid", ".vscode/tasks.json is not valid JSON."); }
      }
      if (!qualitySignals.vscode_extensions) add("warning", "vscode_extensions_missing", "No .vscode/extensions.json recommendations were found for this engine project.");
      else {
        try {
          const extDoc = JSON.parse(await readProjectText(".vscode/extensions.json") || "{}");
          const recommendations = Array.isArray(extDoc.recommendations) ? extDoc.recommendations : [];
          const expected = report.engine === "Godot" ? "geequlim.godot-tools" : report.engine === "Unity" ? "visualstudiotoolsforunity.vstuc" : "dart-code.flutter";
          if (recommendations.includes(expected)) add("info", "vscode_engine_extension_found", "Recommended VS Code engine extension is present: " + expected);
          else add("warning", "vscode_engine_extension_missing", "Recommended VS Code engine extension is missing: " + expected);
        } catch { add("blocker", "vscode_extensions_invalid", ".vscode/extensions.json is not valid JSON."); }
      }
    }
    if (report.engine === "Godot") {
      if (!has("project.godot")) add("blocker", "godot_manifest_missing", "project.godot is missing.");
      else {
        const manifest = await readProjectText("project.godot");
        add("info", "godot_manifest_found", "Godot project manifest is present.");
        const mainSceneLine = manifest?.split("\n").find(line => line.startsWith("run/main_scene="));
        const mainSceneValue = mainSceneLine?.slice(mainSceneLine.indexOf("=") + 1).trim();
        const mainScene = mainSceneValue?.startsWith('"res://') && mainSceneValue.endsWith('"') ? mainSceneValue.slice(7, -1) : null;
        if (!mainScene) add("warning", "godot_main_scene_unresolved", "Could not resolve a run/main_scene path from project.godot.");
        else if (!has(mainScene)) add("blocker", "godot_main_scene_missing", "Configured main scene is missing: " + mainScene);
        else add("info", "godot_main_scene_found", "Configured main scene exists: " + mainScene);
        if (!has("export_presets.cfg")) add("warning", "godot_export_presets_missing", "No export_presets.cfg was found; platform exports need to be configured in Godot.");
        else {
          const presets = await readProjectText("export_presets.cfg");
          for (const presetName of ["Web", "Linux", "Android", "Android AAB"]) {
            if (!presets?.includes('name="' + presetName + '"'))
              add("warning", "godot_export_preset_missing", "Missing Godot export preset: " + presetName);
          }
        }
      }
      if (!qualitySignals.scripts) add("warning", "godot_scripts_missing", "No GDScript or source modules were found.");
      if (!qualitySignals.tests) add("warning", "godot_tests_missing", "No obvious automated test files were found.");
    } else if (report.engine === "Unity") {
      if (!has("ProjectSettings/ProjectVersion.txt")) add("warning", "unity_version_missing", "ProjectSettings/ProjectVersion.txt was not found; Unity version detection may be unreliable.");
      else {
        const versionText = await readProjectText("ProjectSettings/ProjectVersion.txt");
        const versionLine = versionText?.split("\n").find(line => line.startsWith("m_EditorVersion:"));
        const version = versionLine?.slice(versionLine.indexOf(":") + 1).trim().split(/\s+/)[0];
        if (!version) add("warning", "unity_version_unreadable", "Unity editor version could not be parsed from ProjectVersion.txt.");
        else add("info", "unity_version_found", "Pinned Unity editor version: " + version);
      }
      if (![...paths].some(path => path.startsWith("Assets/"))) add("blocker", "unity_assets_missing", "No Assets/ project content was found.");
      else add("info", "unity_assets_found", "Unity Assets/ content is present.");
      if (!qualitySignals.scenes) add("warning", "unity_scenes_missing", "No Unity scene asset was found yet. Open the project so the FORGE editor bootstrap can create its starter scene, or add an authored scene.");
      if (!has("ProjectSettings/EditorBuildSettings.asset")) add("warning", "unity_build_scenes_unconfigured", "EditorBuildSettings.asset is absent; confirm at least one enabled scene before building.");
      if (!qualitySignals.tests) add("warning", "unity_tests_missing", "No obvious EditMode or PlayMode test files were found.");
      if (has("Packages/manifest.json")) {
        const packageText = await readProjectText("Packages/manifest.json");
        try { JSON.parse(packageText || ""); add("info", "unity_packages_manifest_valid", "Packages/manifest.json contains valid JSON."); }
        catch { add("blocker", "unity_packages_manifest_invalid", "Packages/manifest.json is not valid JSON."); }
      } else add("warning", "unity_packages_manifest_missing", "Packages/manifest.json is missing; Unity will use project defaults and dependencies may not be reproducible.");
      if (has("Assets/Editor/BuildScript.cs")) add("info", "unity_android_build_entry_found", "Unity local Android build entry point Assets/Editor/BuildScript.cs is present.");
      else add("warning", "unity_android_build_entry_missing", "Assets/Editor/BuildScript.cs is missing; FORGE local Unity Android build adapter cannot call BuildScript.BuildAndroid.");
    } else if (report.engine === "Flutter") {
      if (!has("pubspec.yaml")) add("blocker", "flutter_manifest_missing", "pubspec.yaml is missing.");
      else {
        const manifest = await readProjectText("pubspec.yaml");
        const packageName = manifest?.split("\\n").find(line => /^name:\\s*/.test(line))?.replace(/^name:\\s*/, "").trim();
        if (!packageName || !/^[a-z][a-z0-9_]*$/.test(packageName))
          add("blocker", "flutter_package_name_invalid", "pubspec.yaml must declare a valid Dart package name (lowercase letters, digits and underscores).");
        else add("info", "flutter_manifest_found", "Flutter manifest and package name are present: " + packageName);
        if (!has("pubspec.lock")) add("warning", "flutter_lockfile_missing", "pubspec.lock is not committed; run flutter pub get and review the resolved dependency lockfile.");
      }
      if (!has("lib/main.dart")) add("blocker", "flutter_entry_missing", "lib/main.dart is missing.");
      else add("info", "flutter_entry_found", "Flutter entry point lib/main.dart is present.");
      if (!qualitySignals.tests) add("warning", "flutter_tests_missing", "No Flutter test files were found; add widget/unit tests before release.");
      if (!has(".vscode/tasks.json")) add("info", "flutter_ide_tasks_missing", "No project-level VS Code tasks were found; use the repository Dev Container tasks or add .vscode/tasks.json.");
      if (!has("analysis_options.yaml")) add("warning", "flutter_analysis_options_missing", "analysis_options.yaml is missing; add a lint baseline.");
      const arbFiles = [...paths].filter(path => path.startsWith("lib/l10n/") && path.endsWith(".arb"));
      qualitySignals.flutter_locales = arbFiles.length;
      if (arbFiles.length && !has("l10n.yaml")) add("warning", "flutter_l10n_config_missing", "ARB localization files exist but l10n.yaml is missing.");
      if (has("l10n.yaml") && !arbFiles.length) add("warning", "flutter_arb_files_missing", "l10n.yaml exists but no ARB translation files were found.");
      if (!has("integration_test/app_test.dart")) add("info", "flutter_integration_test_missing", "No integration_test/app_test.dart was found; add device-level smoke coverage.");
      const ideFiles = [".vscode/settings.json", ".vscode/launch.json", ".vscode/tasks.json"].filter(has);
      qualitySignals.flutter_vscode_configs = ideFiles.length;
      if (ideFiles.length < 3) add("info", "flutter_vscode_config_incomplete", "VS Code workspace settings, launch profiles and tasks are not all present.");
      const platformFolders = ["android", "ios", "web", "windows", "macos", "linux"].filter(folder =>
        [...paths].some(path => path.startsWith(folder + "/"))
      );
      qualitySignals.flutter_platforms = platformFolders;
      if (!platformFolders.length)
        add("warning", "flutter_platform_folders_missing", "No native platform folders are committed. The cloud runner can bootstrap Android/Web/Linux for supported builds; iOS/macOS/Windows require matching host runners.");
      else add("info", "flutter_platform_folders_found", "Detected Flutter platform folders: " + platformFolders.join(", "));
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
      quality_signals: qualitySignals,
      next_actions: blockers
        ? ["Resolve all blocker findings, commit the fixes, then run preflight again."]
        : ["Run the engine-specific test workflow on explicit request.", "Review warnings and verify the application in a real browser or device before release."],
      limitations: ["Read-only structural analysis only.", "No project code was executed.", "No dependencies were installed.", "No build or device test was started."]
    };
  }

  if (["forge_project_asset_vault", "forge_project_performance_budget", "forge_project_release_readiness"].includes(name)) {
    const report = await callTool("forge_project_inspect", {
      project_path: args.project_path, branch: args.branch || "main"
    }, env);
    const prefix = report.project_path + "/";
    const relative = report.files.map(file => file.path.slice(prefix.length));
    const has = path => relative.includes(path);
    const readText = async path => {
      const file = report.files.find(item => item.path === prefix + path);
      if (!file || file.size > 262144) return null;
      const result = await github(env, "contents/" + prefix + path + "?ref=" + encodeURIComponent(report.branch));
      return result.encoding === "base64" && typeof result.content === "string" ? decodeBase64Utf8(result.content) : null;
    };
    if (name === "forge_project_asset_vault") {
      const extensions = new Set(["png","jpg","jpeg","webp","svg","gif","mp3","wav","ogg","mp4","webm","glb","gltf","fbx","obj","blend","ttf","otf","woff","woff2"]);
      let rights = {};
      if (has("ASSET-RIGHTS.json")) {
        try {
          const doc = JSON.parse(await readText("ASSET-RIGHTS.json") || "null");
          if (!doc || !Array.isArray(doc.assets)) throw new Error("Expected an assets array.");
          rights = Object.fromEntries(doc.assets.filter(item => item && typeof item.path === "string").map(item => [item.path, item]));
        } catch (error) { return { ok: false, project_path: report.project_path, error: "ASSET-RIGHTS.json is invalid: " + String(error.message || error) }; }
      }
      const assets = report.files.filter(file => extensions.has(file.path.split(".").pop().toLowerCase())).map(file => {
        const path = file.path.slice(prefix.length);
        const record = rights[path] || {};
        const documented = Boolean(record.source && record.owner && record.license);
        return { path, bytes: file.size || 0, git_blob_sha: file.sha || null, provenance_documented: documented,
          source: record.source || null, owner: record.owner || null, license: record.license || null,
          attribution: record.attribution || "" };
      });
      const missing = assets.filter(item => !item.provenance_documented).length;
      return { ok: true, project_path: report.project_path, branch: report.branch, assets,
        summary: { total: assets.length, documented: assets.length - missing, missing_provenance: missing },
        notice: "Read-only inventory. Git blob IDs are not SHA-256 asset hashes and do not prove ownership. Unknown rights block release." };
    }
    if (name === "forge_project_performance_budget") {
      if (!has("FORGE-PERFORMANCE.json")) return { ok: true, status: "budget_missing", notice: "Define target device, build conditions, FPS, frame-time, memory, startup and scene-load budgets before profiling." };
      let doc;
      try { doc = JSON.parse(await readText("FORGE-PERFORMANCE.json") || "null"); }
      catch { return { ok: false, status: "invalid_manifest", error: "FORGE-PERFORMANCE.json is invalid JSON." }; }
      if (!doc || typeof doc !== "object" || !doc.budget || typeof doc.budget !== "object" ||
          !doc.measurements || typeof doc.measurements !== "object")
        return { ok: false, status: "invalid_manifest", error: "Expected budget and measurements objects." };
      const comparisons = Object.entries(doc.budget).map(([metric, limit]) => {
        const measured = doc.measurements[metric];
        if (typeof limit !== "number" || typeof measured !== "number")
          return { metric, limit, measured: measured ?? null, passed: null };
        return { metric, limit, measured, passed: metric === "fps_min" ? measured >= limit : measured <= limit };
      });
      const complete = comparisons.length > 0 && comparisons.every(item => item.passed !== null);
      const passed = complete && comparisons.every(item => item.passed);
      return { ok: true, status: passed ? "profile_passed" : "measurements_incomplete_or_over_budget",
        device: doc.device || null, build: doc.build || null, comparisons,
        notice: "Only supplied profiler measurements were evaluated. No live profiler was run." };
    }
    const keys = ["native_engine_validation", "automated_tests", "target_runtime_smoke_tests", "security_privacy_review",
      "asset_rights_review", "performance_profile", "artifact_integrity_and_install", "signing_configuration", "human_release_approval"];
    let evidence = {};
    let targets = [];
    if (has("FORGE-RELEASE.json")) {
      try {
        const doc = JSON.parse(await readText("FORGE-RELEASE.json") || "null");
        if (!doc || typeof doc !== "object") throw new Error("Expected a JSON object.");
        evidence = doc.evidence && typeof doc.evidence === "object" ? doc.evidence : {};
        targets = Array.isArray(doc.target_platforms) ? doc.target_platforms : [];
      } catch (error) { return { ok: false, error: "FORGE-RELEASE.json is invalid: " + String(error.message || error) }; }
    }
    const gates = Object.fromEntries(keys.map(key => [key, ["passed", "failed"].includes(evidence[key]) ? evidence[key] : "not_run"]));
    const ready = keys.every(key => gates[key] === "passed");
    return { ok: true, project_path: report.project_path, branch: report.branch, target_platforms: targets,
      status: ready ? "release_ready" : "blocked", gates,
      passed: Object.values(gates).filter(value => value === "passed").length,
      blocked: Object.values(gates).filter(value => value !== "passed").length,
      notice: "Only explicit evidence statuses count. This tool does not build, sign, upload or publish." };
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
    const saveChanges = args.save_changes === true;
    await branchHead(env, branch);
    await github(env, `actions/workflows/${CLOUD_WORKFLOW}/dispatches`, {
      method: "POST",
      body: JSON.stringify({ ref: branch, inputs: { project_branch: branch, project_path: projectPath, command: args.command, save_changes: String(saveChanges) } })
    });
    return { accepted: true, branch, project_path: projectPath, save_changes: saveChanges, command_timeout_seconds: 600, workflow: CLOUD_WORKFLOW,
      message: saveChanges ? "Cloud session accepted. Changed files will be committed only inside the selected project directory and only to the same isolated branch. Use forge_cloud_latest/details/logs to inspect it." : "Cloud session accepted. Changes are temporary and will be discarded when the runner ends. Use forge_cloud_latest/details/logs to inspect it." };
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
      github_token_configured: Boolean(env.GITHUB_TOKEN), build_execution: "on-demand only" };
  }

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
      web: ["test", "web"], flutter: ["test", "apk", "aab", "web", "linux"],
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

    if (url.pathname === "/motion-plan") {
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
      const headers = { "content-type":"application/json; charset=utf-8", "cache-control":"no-store",
        "access-control-allow-origin":"*", "x-content-type-options":"nosniff" };
      try {
        const project = validateWorkspacePath(url.searchParams.get("project") || "", true);
        const branch = validateProjectBranch(url.searchParams.get("ref") || "");
        if (project === "workspace" || branch === "main" || !branch.startsWith("forge/projects/"))
          throw new Error("Motion plan polling requires workspace/<project> and an isolated forge/projects/ branch.");
        const path = project + "/FORGE_MOTION_PLAN.json";
        let file;
        try { file = await github(env, "contents/" + path + "?ref=" + encodeURIComponent(branch)); }
        catch (error) {
          if (String(error?.message || error).includes("GitHub API 404"))
            return new Response(JSON.stringify({error:"Motion plan not published yet.",project,branch}), {status:404,headers});
          throw error;
        }
        if (typeof file.content !== "string" || file.encoding !== "base64")
          throw new Error("Motion plan file is not readable UTF-8 content.");
        const raw = decodeBase64Utf8(file.content);
        if (new TextEncoder().encode(raw).byteLength > 1500000) throw new Error("Motion plan exceeds the polling limit.");
        let plan;
        try { plan = JSON.parse(raw); } catch { throw new Error("Committed motion plan is invalid JSON."); }
        return new Response(JSON.stringify({project,branch,sha:file.sha,plan}), {headers});
      } catch (error) {
        return new Response(JSON.stringify({error:String(error?.message || error)}), {status:400,headers});
      }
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
        headers.set("content-security-policy", "sandbox allow-scripts allow-pointer-lock");
      }
      if (lowerPath.endsWith(".br")) headers.set("content-encoding", "br");
      else if (lowerPath.endsWith(".gz")) headers.set("content-encoding", "gzip");
      return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers });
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
        capabilities: { tools: { listChanged: false }, resources: { subscribe: false, listChanged: false } },
        serverInfo: { name: "FORGE-OS Remote Controller", version: "0.9.0" },
        instructions: "For a new project or major feature, call forge_project_plan first and use its product, architecture, UX, engineering, asset, performance, security, release and final-QA handoffs as a checklist; complete implementation, integrations, asset provenance, performance preparation and release documentation before the final QA phase; this is model-directed planning, not autonomous agent spawning; persist approved plans with forge_project_plan_save, recover them with forge_project_plan_read, and record task status with forge_project_task_update using the latest file SHA. FORGE executes only explicitly requested on-demand builds. Project source must be committed under workspace/. Create an isolated forge/projects/<name> branch with forge_project_branch_create before project work; use forge_terminal_run for short disposable commands; use forge_cloud_run for dependency installation, longer tests, and project tasks; cloud sessions use a temporary runner without repository secrets and can save project-only changes to the same isolated branch only when save_changes=true; use forge_project_branch_list to find projects; create point-in-time snapshots with forge_project_backup_create, inspect them with forge_project_backup_list, restore into a new isolated branch with forge_project_backup_restore (never overwrites the source branch), and delete only an explicitly selected old snapshot with forge_project_backup_delete; read forge_project_context_read at the start of a continuing project task and update forge_project_context_save with confirmed architecture, decisions, constraints, and TODOs (never credentials); run forge_project_inspect and forge_project_preflight for read-only structural checks; use forge_project_asset_vault, forge_project_performance_budget and forge_project_release_readiness to inspect asset rights, recorded profiler evidence and release gates; keep final tests/engine validation at the end after production preparation and only with explicit authorization; preflight does not execute code or consume Actions quota; for Godot/Unity games, use engine-native project files and save complete source batches only to the selected isolated project branch; Godot test jobs perform headless resource import and run tests/run_tests.gd when present; Godot APK uses the Android preset while AAB uses the separate Android AAB Gradle preset; Unity test jobs run the Unity Test Framework EditMode/PlayMode suite; Flutter cloud outputs are test, Android APK, Android AAB, Web and Linux; Godot/Unity cloud outputs are test, Android APK, Android AAB, Web/WebGL and Linux; Windows/macOS/iOS need a suitable local or dedicated runner; use forge_asset_upload/list/delete/download_url for optional Cloudflare R2 assets only when FORGE_ASSETS_BUCKET is configured; use forge_asset_import or forge_asset_import_batch to explicitly stage selected R2 files into the project branch before a separately authorized build. R2 assets are not fetched automatically by GitHub build runners. Pass that branch to forge_project_inspect, forge_workspace_list/read/write/batch_write, forge_preview_url, and forge_dispatch_build. Writes to main are blocked; project changes stay isolated until explicitly reviewed and merged. Existing files require expected_sha from forge_workspace_read. Use forge_preview_url for interactive browser previews of committed HTML projects; use forge_game_preview_url to retrieve the latest successfully deployed Godot/Unity Web build; preview is read-only and auto-refreshes when a new commit touches the project folder. Never claim a build succeeded until forge_build_details confirms it.",
      });
    }
    if (message.method === "resources/list") return rpc(message.id, { resources: [{ uri: "ui://forge/live-preview", name: "FORGE Live Preview", description: "Interactive in-chat preview for FORGE web apps and exported Web games.", mimeType: "text/html;profile=mcp-app" }] });
    if (message.method === "resources/read") {
      const uri = message.params?.uri;
      if (uri !== "ui://forge/live-preview") return rpcError(message.id, -32602, "Unknown resource URI.");
      return rpc(message.id, { contents: [{ uri, mimeType: "text/html;profile=mcp-app", text: PREVIEW_APP_HTML,
        _meta: { ui: { csp: { connectDomains: ["https://forge-os-remote-mcp.majsjsj.workers.dev"], frameDomains: ["https://forge-os-remote-mcp.majsjsj.workers.dev", "https://majsjsj.github.io"] }, prefersBorder: true } }
      }] });
    }
    if (message.method === "ping") return rpc(message.id, {});
    if (message.method === "tools/list") return rpc(message.id, { tools: TOOLS });
    if (message.method === "tools/call") {
      const name = message.params?.name;
      const args = message.params?.arguments || {};
      try {
        const result = await callTool(name, args, env);
        return rpc(message.id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], ...(name === "forge_preview_url" || name === "forge_game_preview_url" ? { structuredContent: result } : {}), isError: false });
      } catch (error) {
        return rpc(message.id, { content: [{ type: "text", text: String(error?.message || error) }], isError: true });
      }
    }
    if (message.method.startsWith("notifications/")) return new Response(null, { status: 202 });
    return rpcError(message.id ?? null, -32601, "Method not found");
  },
};

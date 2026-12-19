import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";

const $ = (id) => document.getElementById(id);
const canvas = $("viewport");
const viewportFrame = $("viewportFrame");
const loadingScreen = $("loadingScreen");
const projectInput = $("projectFileInput");

let scene, renderer, camera, orbit, transform, grid, axes;
let selected = null;
let activeCamera = null;
let shadingMode = "material";
let editorSpace = "world";
let snapping = false;
let currentFrame = 0;
let isPlaying = false;
let playbackRAF = 0;
let playbackPrevious = 0;
let lastSnapshot = "";
let history = [];
let redoHistory = [];
let inspectorTab = "object";
let toastTimer = 0;
let keyframeCount = 0;

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const dragStart = { x: 0, y: 0 };
const materialPresets = {
  porcelain: { color: "#e8e2d8", roughness: 0.24, metalness: 0.02 },
  chrome: { color: "#c8d2df", roughness: 0.12, metalness: 0.95 },
  gold: { color: "#d7ad54", roughness: 0.22, metalness: 0.82 },
  rubber: { color: "#252a31", roughness: 0.92, metalness: 0.0 },
  glass: { color: "#75baca", roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.48 },
  matte: { color: "#7d8ca6", roughness: 0.88, metalness: 0.0 }
};

function setStatus(message, state = "ready") {
  $("engineStatus").textContent = message;
  $("engineStatus").style.color = state === "error" ? "#f18b91" : state === "busy" ? "#e3c57b" : "#a7e7df";
}
function toast(message) {
  const node = $("toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("show"), 2200);
}
function safeName(value) {
  return String(value || "Object").replace(/[<>]/g, "").slice(0, 80);
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function fileBaseName() {
  return (safeName($("projectName").value).replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "") || "forge-scene").toLowerCase();
}
function editorObjects() {
  return scene.children.filter((obj) => !obj.userData?.__editorOnly);
}
function sceneObjectsForTree() {
  return editorObjects().filter((obj) => obj !== scene.background && !obj.userData?.__hideFromTree);
}
function objectKind(obj) {
  if (obj.isMesh) return "MESH";
  if (obj.isPointLight || obj.isDirectionalLight || obj.isSpotLight || obj.isHemisphereLight) return "LIGHT";
  if (obj.isCamera) return "CAMERA";
  if (obj.isGroup) return "GROUP";
  return "OBJECT";
}
function addViewHelpers() {
  grid = new THREE.GridHelper(40, 40, 0x5c6a7c, 0x353d4a);
  grid.position.y = -0.055;
  grid.material.transparent = true;
  grid.material.opacity = 0.42;
  grid.userData.__editorOnly = true;
  axes = new THREE.AxesHelper(2.3);
  axes.position.set(-0.001, -0.04, -0.001);
  axes.userData.__editorOnly = true;
  scene.add(grid, axes);
  const helper = transform.getHelper();
  helper.userData.__editorOnly = true;
  scene.add(helper);
}
function createGround() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.94, metalness: 0.02 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.08;
  ground.name = "Ground";
  ground.receiveShadow = true;
  ground.userData.__locked = true;
  ground.userData.__hideFromTree = true;
  scene.add(ground);
}
function createLighting() {
  const hemi = new THREE.HemisphereLight(0xc6d6ff, 0x25212a, 1.25);
  hemi.name = "Ambient Fill";
  const key = new THREE.DirectionalLight(0xfff0d9, 3.0);
  key.name = "Key Light";
  key.position.set(5, 8, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -10;
  key.shadow.camera.right = 10;
  key.shadow.camera.top = 10;
  key.shadow.camera.bottom = -10;
  key.shadow.bias = -0.00015;
  const rim = new THREE.DirectionalLight(0x9dbdff, 1.4);
  rim.name = "Rim Light";
  rim.position.set(-5, 5, -4);
  scene.add(hemi, key, rim);
}
function createMaterial(color = "#78bdbb", roughness = 0.4, metalness = 0.12) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}
function makePrimitive(type) {
  let geometry;
  switch (type) {
    case "sphere": geometry = new THREE.SphereGeometry(0.72, 48, 32); break;
    case "cylinder": geometry = new THREE.CylinderGeometry(0.58, 0.58, 1.3, 40, 1); break;
    case "cone": geometry = new THREE.ConeGeometry(0.72, 1.45, 48); break;
    case "torus": geometry = new THREE.TorusGeometry(0.68, 0.22, 24, 80); break;
    case "plane": geometry = new THREE.PlaneGeometry(1.65, 1.65, 1, 1); break;
    case "knot": geometry = new THREE.TorusKnotGeometry(0.5, 0.16, 120, 18, 2, 3); break;
    case "icosphere": geometry = new THREE.IcosahedronGeometry(0.8, 2); break;
    default: geometry = new THREE.BoxGeometry(1.35, 1.35, 1.35, 1, 1, 1);
  }
  return geometry;
}
function uniqueObjectName(base) {
  const names = new Set(sceneObjectsForTree().map((o) => o.name));
  if (!names.has(base)) return base;
  let i = 2;
  while (names.has(base + " " + i)) i++;
  return base + " " + i;
}
function addPrimitive(type, position = null) {
  recordHistory();
  const display = ({ cube: "Cube", sphere: "Sphere", cylinder: "Cylinder", cone: "Cone", torus: "Torus", plane: "Plane", knot: "Torus Knot", icosphere: "Icosphere" })[type] || "Mesh";
  const mesh = new THREE.Mesh(makePrimitive(type), createMaterial());
  mesh.name = uniqueObjectName(display);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.copy(position || orbit.target.clone().add(new THREE.Vector3(0, 0.9, 0)));
  if (type === "plane") {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.015;
  }
  scene.add(mesh);
  selectObject(mesh);
  refreshAfterEdit();
  toast(display + " added");
}
function addPointLight() {
  recordHistory();
  const light = new THREE.PointLight(0xffe4bd, 40, 22, 2);
  light.name = uniqueObjectName("Point Light");
  light.position.copy(orbit.target).add(new THREE.Vector3(2.4, 3.2, 2.2));
  light.castShadow = true;
  scene.add(light);
  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd18a, wireframe: true })
  );
  marker.name = light.name + " Marker";
  marker.userData.__editorOnly = true;
  marker.userData.__lightMarker = light.uuid;
  light.userData.__markerUuid = marker.uuid;
  marker.position.copy(light.position);
  scene.add(marker);
  selectObject(light);
  refreshAfterEdit();
  toast("Point light added");
}
function addCamera() {
  recordHistory();
  const newCamera = new THREE.PerspectiveCamera(50, camera.aspect, 0.1, 1000);
  newCamera.name = uniqueObjectName("Camera");
  newCamera.position.copy(orbit.target).add(new THREE.Vector3(4.5, 3.2, 5.5));
  newCamera.lookAt(orbit.target);
  scene.add(newCamera);
  activeCamera = newCamera;
  selectObject(newCamera);
  refreshAfterEdit();
  toast("Camera added to scene");
}
function setLightPreset(preset = "studio") {
  const hemi = scene.getObjectByName("Ambient Fill");
  const key = scene.getObjectByName("Key Light");
  const rim = scene.getObjectByName("Rim Light");
  if (!hemi || !key || !rim) {
    toast("Default studio lights are not in this scene");
    return;
  }
  if (preset === "dramatic") {
    hemi.intensity = 0.38; key.intensity = 4.1; rim.intensity = 2.2;
    key.color.set("#ffd4a5"); rim.color.set("#779cff");
    scene.background = new THREE.Color("#111522");
  } else if (preset === "warm") {
    hemi.intensity = 1.1; key.intensity = 3.3; rim.intensity = 0.9;
    key.color.set("#ffca8d"); rim.color.set("#e6a17e");
    scene.background = new THREE.Color("#24202a");
  } else {
    hemi.intensity = 1.25; key.intensity = 3.0; rim.intensity = 1.4;
    key.color.set("#fff0d9"); rim.color.set("#9dbdff");
    scene.background = new THREE.Color("#171b25");
  }
  refreshAfterEdit();
  toast("Lighting preset applied");
}

function initRenderer() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(viewportFrame.clientWidth, viewportFrame.clientHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  scene = new THREE.Scene();
  scene.background = new THREE.Color("#171b25");
  scene.fog = new THREE.Fog("#171b25", 24, 80);
  camera = new THREE.PerspectiveCamera(48, Math.max(1, viewportFrame.clientWidth) / Math.max(1, viewportFrame.clientHeight), 0.1, 1000);
  camera.position.set(6.8, 5.6, 8.5);
  orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.065;
  orbit.target.set(0, 0.55, 0);
  orbit.minDistance = 1.2;
  orbit.maxDistance = 80;
  orbit.maxPolarAngle = Math.PI * 0.495;
  transform = new TransformControls(camera, renderer.domElement);
  transform.setSize(0.82);
  transform.addEventListener("dragging-changed", (event) => {
    orbit.enabled = !event.value;
    if (event.value) recordHistory();
    else refreshAfterEdit();
  });
  transform.addEventListener("objectChange", () => updateInspector());
  addViewHelpers();
  createGround();
  createLighting();
  addDefaultObjects();
  updateRendererSize();
  const observer = new ResizeObserver(updateRendererSize);
  observer.observe(viewportFrame);
  renderer.setAnimationLoop(animate);
}
function addDefaultObjects() {
  const cube = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), createMaterial("#d4b36e", 0.28, 0.42));
  cube.name = "Hero Cube";
  cube.position.set(0, 0.78, 0);
  cube.castShadow = true;
  cube.receiveShadow = true;
  scene.add(cube);
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.72, 48, 32), createMaterial("#7baebd", 0.22, 0.32));
  sphere.name = "Polished Sphere";
  sphere.position.set(2.1, 0.72, -0.2);
  sphere.castShadow = true;
  scene.add(sphere);
  const torus = new THREE.Mesh(new THREE.TorusKnotGeometry(0.5, 0.16, 120, 18, 2, 3), createMaterial("#9a8bdd", 0.26, 0.48));
  torus.name = "Torus Knot";
  torus.position.set(-2.0, 0.8, -0.25);
  torus.castShadow = true;
  scene.add(torus);
  selectObject(cube);
}
function updateRendererSize() {
  if (!renderer || !camera) return;
  const width = Math.max(1, viewportFrame.clientWidth);
  const height = Math.max(1, viewportFrame.clientHeight);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
function animate(now) {
  if (isPlaying) updatePlayback(now);
  orbit.update();
  renderer.render(scene, camera);
}
function allMeshes(root = scene) {
  const out = [];
  root.traverse((obj) => { if (obj.isMesh && !obj.userData?.__editorOnly) out.push(obj); });
  return out;
}
function selectableMeshes() {
  return allMeshes().filter((m) => !m.userData?.__locked && m.visible);
}
function setSelection(obj) {
  selected = obj || null;
  if (selected && selected.userData?.__editorOnly) selected = null;
  if (selected) {
    transform.attach(selected);
    $("selectionLabel").textContent = selected.name || objectKind(selected);
  } else {
    transform.detach();
    $("selectionLabel").textContent = "No selection";
  }
  renderOutliner();
  renderInspector();
}
function selectObject(obj) {
  if (!obj || obj.userData?.__editorOnly) return setSelection(null);
  setSelection(obj);
}
function pickFromViewport(event) {
  if (event.button !== 0) return;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(selectableMeshes(), false);
  if (!hits.length) {
    if (!event.shiftKey) setSelection(null);
    return;
  }
  let target = hits[0].object;
  while (target.parent && target.parent !== scene) target = target.parent;
  selectObject(target);
}
canvas.addEventListener("pointerdown", (event) => { dragStart.x = event.clientX; dragStart.y = event.clientY; });
canvas.addEventListener("pointerup", (event) => {
  if (Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) < 5 && !transform.dragging) pickFromViewport(event);
});

function renderOutliner() {
  const list = $("outliner");
  const objects = sceneObjectsForTree();
  $("objectCount").textContent = objects.length + " OBJECTS";
  $("objectStatus").textContent = "SCENE OBJECTS: " + objects.length;
  list.innerHTML = "";
  for (const obj of objects) {
    const row = document.createElement("div");
    row.className = "tree-row" + (selected === obj ? " selected" : "");
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-selected", selected === obj ? "true" : "false");
    const icon = obj.isMesh ? "◇" : obj.isCamera ? "▣" : obj.isLight ? "☼" : "▸";
    const kind = objectKind(obj);
    row.innerHTML = '<span class="tree-icon">' + icon + '</span><span class="tree-name"></span><span class="tree-kind">' + kind + '</span><button class="tree-vis" title="Toggle visibility" aria-label="Toggle visibility">' + (obj.visible ? "◉" : "⊘") + "</button>";
    row.querySelector(".tree-name").textContent = obj.name || kind;
    row.addEventListener("click", (event) => {
      if (event.target.closest(".tree-vis")) return;
      selectObject(obj);
    });
    row.querySelector(".tree-vis").addEventListener("click", (event) => {
      event.stopPropagation();
      recordHistory();
      obj.visible = !obj.visible;
      if (!obj.visible && selected === obj) setSelection(null);
      renderOutliner();
      queueAutosave();
    });
    list.appendChild(row);
  }
}
function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function materialFromObject(obj) {
  if (!obj) return null;
  let found = null;
  obj.traverse((child) => { if (!found && child.isMesh && child.material) found = Array.isArray(child.material) ? child.material[0] : child.material; });
  return found;
}
function renderInspector() {
  const panel = $("inspector");
  if (inspectorTab === "world") {
    panel.innerHTML = `
      <section class="inspector-section">
        <h3 class="section-title">WORLD SETTINGS <small>ENVIRONMENT</small></h3>
        <label class="field-label" for="worldColor">Background color</label>
        <div class="color-row"><input id="worldColor" type="color" value="#171b25"><input id="worldHex" class="text-field" value="#171b25" aria-label="Background hex color"></div>
        <div class="section-title">LIGHTING PRESETS</div>
        <button class="inspector-action" data-world-preset="studio">✦ Studio / Balanced</button>
        <button class="inspector-action" data-world-preset="dramatic">◐ Dramatic / High contrast</button>
        <button class="inspector-action" data-world-preset="warm">☀ Warm / Sunset</button>
        <div class="section-title" style="margin-top:18px">RENDER SETTINGS</div>
        <div class="toggle-row"><span>Soft shadows</span><input id="shadowToggle" type="checkbox" checked></div>
        <div class="toggle-row"><span>Fog depth</span><input id="fogToggle" type="checkbox" checked></div>
      </section>`;
    const color = $("worldColor");
    const hex = $("worldHex");
    color.addEventListener("input", () => { scene.background.set(color.value); hex.value = color.value; queueAutosave(); });
    hex.addEventListener("change", () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { color.value = hex.value; scene.background.set(hex.value); queueAutosave(); } });
    panel.querySelectorAll("[data-world-preset]").forEach((btn) => btn.addEventListener("click", () => { setLightPreset(btn.dataset.worldPreset); }));
    $("shadowToggle").addEventListener("change", (e) => { renderer.shadowMap.enabled = e.target.checked; scene.traverse((o) => { if (o.isDirectionalLight || o.isPointLight) o.castShadow = e.target.checked; }); });
    $("fogToggle").addEventListener("change", (e) => { scene.fog = e.target.checked ? new THREE.Fog(scene.background, 24, 80) : null; });
    return;
  }
  if (!selected) {
    panel.innerHTML = '<div class="empty-inspector"><div class="empty-cube">◇</div><b>Select an object</b><span>Choose an object in the scene collection or viewport to edit its properties.</span></div>';
    return;
  }
  if (inspectorTab === "material") {
    const mat = materialFromObject(selected);
    if (!mat) {
      panel.innerHTML = '<div class="empty-inspector"><div class="empty-cube">◌</div><b>No mesh material</b><span>Select a mesh object to edit its surface.</span></div>';
      return;
    }
    const color = "#" + mat.color.getHexString();
    panel.innerHTML = `
      <section class="inspector-section">
        <h3 class="section-title">SURFACE <small>PHYSICALLY BASED</small></h3>
        <label class="field-label" for="matColor">Base color</label>
        <div class="color-row"><input id="matColor" type="color" value="${color}"><input id="matHex" class="text-field" value="${color}" aria-label="Material hex color"></div>
        <div class="range-field"><label for="roughness">Roughness</label><input id="roughness" type="range" min="0" max="1" step=".01" value="${mat.roughness ?? .5}"><output class="range-value" id="roughValue">${Number(mat.roughness ?? .5).toFixed(2)}</output></div>
        <div class="range-field"><label for="metalness">Metalness</label><input id="metalness" type="range" min="0" max="1" step=".01" value="${mat.metalness ?? 0}"><output class="range-value" id="metalValue">${Number(mat.metalness ?? 0).toFixed(2)}</output></div>
        <div class="range-field"><label for="opacity">Opacity</label><input id="opacity" type="range" min="0" max="1" step=".01" value="${mat.opacity ?? 1}"><output class="range-value" id="opacityValue">${Number(mat.opacity ?? 1).toFixed(2)}</output></div>
        <div class="toggle-row"><span>Transparent</span><input id="transparentToggle" type="checkbox" ${mat.transparent ? "checked" : ""}></div>
        <div class="toggle-row"><span>Wireframe</span><input id="wireframeToggle" type="checkbox" ${mat.wireframe ? "checked" : ""}></div>
      </section>`;
    const applyColor = (value) => { selected.traverse((o) => { if (o.isMesh && o.material) { const materials = Array.isArray(o.material) ? o.material : [o.material]; materials.forEach((m) => m.color?.set(value)); } }); };
    $("matColor").addEventListener("input", (e) => { applyColor(e.target.value); $("matHex").value = e.target.value; queueAutosave(); });
    $("matHex").addEventListener("change", (e) => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) { $("matColor").value = e.target.value; applyColor(e.target.value); queueAutosave(); } });
    for (const [id, prop, output] of [["roughness", "roughness", "roughValue"], ["metalness", "metalness", "metalValue"], ["opacity", "opacity", "opacityValue"]]) {
      $(id).addEventListener("input", (e) => {
        const value = Number(e.target.value);
        selected.traverse((o) => { if (o.isMesh && o.material) { const materials = Array.isArray(o.material) ? o.material : [o.material]; materials.forEach((m) => { if (prop in m) m[prop] = value; }); } });
        if (prop === "opacity") selected.traverse((o) => { if (o.isMesh && o.material) { const materials = Array.isArray(o.material) ? o.material : [o.material]; materials.forEach((m) => { m.transparent = value < 1 || m.transparent; }); } });
        $(output).textContent = value.toFixed(2);
        queueAutosave();
      });
    }
    $("transparentToggle").addEventListener("change", (e) => { selected.traverse((o) => { if (o.isMesh && o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.transparent = e.target.checked; m.needsUpdate = true; }); }); queueAutosave(); });
    $("wireframeToggle").addEventListener("change", (e) => { selected.traverse((o) => { if (o.isMesh && o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.wireframe = e.target.checked; }); }); queueAutosave(); });
    return;
  }
  panel.innerHTML = `
    <section class="inspector-section">
      <h3 class="section-title">OBJECT <small>${objectKind(selected)}</small></h3>
      <label class="field-label" for="objectName">Object name</label><input class="text-field" id="objectName" value="${esc(selected.name)}" maxlength="80">
    </section>
    <section class="inspector-section">
      <h3 class="section-title">LOCATION <small>UNITS</small></h3>
      <div class="transform-grid"><span class="axis-label axis-x">X</span><input class="transform-input" data-transform="position" data-axis="0" value="${selected.position.x.toFixed(2)}"><input class="transform-input" data-transform="position" data-axis="1" value="${selected.position.y.toFixed(2)}"><input class="transform-input" data-transform="position" data-axis="2" value="${selected.position.z.toFixed(2)}"></div>
    </section>
    <section class="inspector-section">
      <h3 class="section-title">ROTATION <small>DEGREES</small></h3>
      <div class="transform-grid"><span class="axis-label axis-x">X</span><input class="transform-input" data-transform="rotation" data-axis="0" value="${THREE.MathUtils.radToDeg(selected.rotation.x).toFixed(1)}"><input class="transform-input" data-transform="rotation" data-axis="1" value="${THREE.MathUtils.radToDeg(selected.rotation.y).toFixed(1)}"><input class="transform-input" data-transform="rotation" data-axis="2" value="${THREE.MathUtils.radToDeg(selected.rotation.z).toFixed(1)}"></div>
    </section>
    <section class="inspector-section">
      <h3 class="section-title">SCALE <small>XYZ</small></h3>
      <div class="transform-grid"><span class="axis-label axis-x">X</span><input class="transform-input" data-transform="scale" data-axis="0" value="${selected.scale.x.toFixed(2)}"><input class="transform-input" data-transform="scale" data-axis="1" value="${selected.scale.y.toFixed(2)}"><input class="transform-input" data-transform="scale" data-axis="2" value="${selected.scale.z.toFixed(2)}"></div>
    </section>
    <section class="inspector-section">
      <h3 class="section-title">DISPLAY</h3>
      <div class="toggle-row"><span>Visible in scene</span><input id="objectVisible" type="checkbox" ${selected.visible ? "checked" : ""}></div>
      <button class="inspector-action" id="duplicateObjectBtn">▣ Duplicate object</button>
      <button class="inspector-action" id="focusObjectBtn">⌖ Focus selected</button>
      <button class="inspector-action" id="deleteObjectBtn" style="color:#ef9297">× Delete object</button>
    </section>`;
  $("objectName").addEventListener("change", (e) => {
    recordHistory();
    selected.name = safeName(e.target.value) || "Object";
    $("selectionLabel").textContent = selected.name;
    renderOutliner();
    queueAutosave();
  });
  panel.querySelectorAll("[data-transform]").forEach((input) => input.addEventListener("change", () => {
    const value = Number(input.value);
    if (!Number.isFinite(value)) { updateInspector(); return; }
    recordHistory();
    const axis = Number(input.dataset.axis);
    if (input.dataset.transform === "rotation") selected.rotation.setComponent(axis, THREE.MathUtils.degToRad(value));
    else selected[input.dataset.transform].setComponent(axis, value);
    selected.updateMatrixWorld();
    if (transform.object === selected) transform.updateMatrixWorld();
    queueAutosave();
  }));
  $("objectVisible").addEventListener("change", (e) => { selected.visible = e.target.checked; renderOutliner(); queueAutosave(); });
  $("duplicateObjectBtn").addEventListener("click", duplicateSelected);
  $("focusObjectBtn").addEventListener("click", focusSelected);
  $("deleteObjectBtn").addEventListener("click", deleteSelected);
}
function updateInspector() {
  if (!selected || inspectorTab !== "object") return;
  const inputs = $("inspector").querySelectorAll("[data-transform]");
  inputs.forEach((input) => {
    const axis = Number(input.dataset.axis);
    const vector = input.dataset.transform === "rotation" ? selected.rotation : selected[input.dataset.transform];
    const value = vector.getComponent(axis);
    input.value = (input.dataset.transform === "rotation" ? THREE.MathUtils.radToDeg(value) : value).toFixed(2);
  });
}
function switchInspector(tab) {
  inspectorTab = tab;
  document.querySelectorAll(".inspector-tab").forEach((btn) => btn.classList.toggle("active", btn.id === ({ object: "", material: "materialTab", world: "worldTab" })[tab] || (tab === "object" && !btn.id)));
  renderInspector();
}
function applyMaterialPreset(name) {
  if (!selected) { toast("Select a mesh first"); return; }
  const preset = materialPresets[name];
  if (!preset || !materialFromObject(selected)) { toast("This preset needs a mesh object"); return; }
  recordHistory();
  selected.traverse((obj) => {
    if (!obj.isMesh) return;
    const material = createMaterial(preset.color, preset.roughness, preset.metalness);
    if (preset.transparent) { material.transparent = true; material.opacity = preset.opacity; }
    obj.material = material;
  });
  switchInspector("material");
  queueAutosave();
  toast(name.charAt(0).toUpperCase() + name.slice(1) + " material applied");
}

function serializableScene() {
  const copy = scene.clone(true);
  function prune(parent) {
    for (const child of [...parent.children]) {
      if (child.userData?.__editorOnly) parent.remove(child);
      else prune(child);
    }
  }
  prune(copy);
  return copy;
}
function makeDeclarativeObjects() {
  const geometryTypes = {
    BoxGeometry: "box", SphereGeometry: "sphere", CylinderGeometry: "cylinder",
    ConeGeometry: "cone", TorusGeometry: "torus", PlaneGeometry: "plane",
    TorusKnotGeometry: "torusKnot", IcosahedronGeometry: "icosphere"
  };
  return sceneObjectsForTree().filter((obj) => !obj.userData?.__locked).map((obj) => {
    const base = {
      name: safeName(obj.name),
      position: obj.position.toArray(),
      rotation: [THREE.MathUtils.radToDeg(obj.rotation.x), THREE.MathUtils.radToDeg(obj.rotation.y), THREE.MathUtils.radToDeg(obj.rotation.z)],
      scale: obj.scale.toArray(),
      visible: obj.visible
    };
    if (obj.isPointLight) return { ...base, type: "pointLight", color: "#" + obj.color.getHexString(), intensity: obj.intensity, distance: obj.distance };
    if (obj.isCamera) return { ...base, type: "camera", fov: obj.fov || 50 };
    if (!obj.isMesh) return null;
    const type = geometryTypes[obj.geometry?.type];
    if (!type) return null;
    const mat = materialFromObject(obj);
    return {
      ...base, type,
      material: mat ? {
        color: "#" + mat.color.getHexString(),
        roughness: mat.roughness ?? 0.5,
        metalness: mat.metalness ?? 0,
        opacity: mat.opacity ?? 1,
        transparent: !!mat.transparent
      } : undefined,
      keyframes: obj.userData.keyframes?.map((key) => ({
        frame: key.frame, position: key.position,
        rotation: key.rotation.slice(0, 3).map((v) => THREE.MathUtils.radToDeg(v)),
        scale: key.scale
      }))
    };
  }).filter(Boolean);
}
function projectObject() {
  return {
    format: "FORGE-3D",
    version: 1,
    name: safeName($("projectName").value),
    savedAt: new Date().toISOString(),
    background: "#" + (scene.background?.isColor ? scene.background.getHexString() : "171b25"),
    lighting: "studio",
    objects: makeDeclarativeObjects(),
    scene: serializableScene().toJSON()
  };
}
function snapshot() {
  return JSON.stringify(projectObject());
}
function recordHistory() {
  const state = snapshot();
  history.push(state);
  if (history.length > 40) history.shift();
  redoHistory = [];
  lastSnapshot = state;
  updateHistoryButtons();
}
function updateHistoryButtons() {
  $("undoBtn").disabled = history.length === 0;
  $("redoBtn").disabled = redoHistory.length === 0;
}
function restoreSnapshot(state) {
  try {
    const data = JSON.parse(state);
    const nextScene = new THREE.ObjectLoader().parse(data.scene || data);
    transform.detach();
    const helper = transform.getHelper();
    if (helper.parent) helper.parent.remove(helper);
    scene = nextScene;
    addViewHelpers();
    selected = null;
    activeCamera = null;
    setSelection(null);
    if (orbit) orbit.target.set(0, 0.5, 0);
    refreshAfterEdit();
    lastSnapshot = snapshot();
    queueAutosave();
    return true;
  } catch (error) {
    console.error(error);
    toast("Could not restore scene state");
    return false;
  }
}
function undo() {
  if (!history.length) return;
  redoHistory.push(snapshot());
  const previous = history.pop();
  if (restoreSnapshot(previous)) toast("Undo");
  updateHistoryButtons();
}
function redo() {
  if (!redoHistory.length) return;
  history.push(snapshot());
  const next = redoHistory.pop();
  if (restoreSnapshot(next)) toast("Redo");
  updateHistoryButtons();
}
function refreshAfterEdit() {
  renderOutliner();
  renderInspector();
  updateHistoryButtons();
  updateFrameReadout();
  queueAutosave();
}
let autosaveTimer = 0;
function queueAutosave() {
  lastSnapshot = snapshot();
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    try {
      localStorage.setItem("forge3d.autosave.v1", JSON.stringify(projectObject()));
      $("saveBtn").textContent = "SAVED ✓";
      setTimeout(() => { $("saveBtn").textContent = "SAVE"; }, 1200);
    } catch (error) {
      $("saveBtn").textContent = "SAVE";
      setStatus("LOCAL SAVE LIMIT", "error");
    }
  }, 450);
}
function saveProjectFile() {
  const json = JSON.stringify(projectObject(), null, 2);
  downloadBlob(new Blob([json], { type: "application/json" }), fileBaseName() + ".forge3d.json");
  toast("FORGE project downloaded");
}
function saveLocal() {
  try {
    localStorage.setItem("forge3d.autosave.v1", JSON.stringify(projectObject()));
    toast("Scene saved in this browser");
    $("saveBtn").textContent = "SAVED ✓";
    setTimeout(() => { $("saveBtn").textContent = "SAVE"; }, 1200);
  } catch (error) {
    toast("Browser storage is full — export a project file");
    setStatus("LOCAL SAVE LIMIT", "error");
  }
}
function restoreLocal() {
  const saved = localStorage.getItem("forge3d.autosave.v1");
  if (!saved) return false;
  try {
    const data = JSON.parse(saved);
    if (!data || data.format !== "FORGE-3D" || !data.scene) return false;
    const next = new THREE.ObjectLoader().parse(data.scene);
    const helper = transform.getHelper();
    if (helper.parent) helper.parent.remove(helper);
    scene = next;
    if (data.name) $("projectName").value = data.name;
    addViewHelpers();
    selected = null;
    setSelection(null);
    refreshAfterEdit();
    return true;
  } catch (error) {
    console.warn("Ignoring invalid local autosave", error);
    return false;
  }
}
function buildDeclarativeScene(data) {
  const helper = transform.getHelper();
  if (helper.parent) helper.parent.remove(helper);
  scene = new THREE.Scene();
  scene.background = new THREE.Color(data.background || "#171b25");
  scene.fog = new THREE.Fog(scene.background, 24, 80);
  addViewHelpers();
  createGround();
  createLighting();
  const lighting = data.lighting || "studio";
  if (lighting === "dramatic" || lighting === "warm") {
    const hemi = scene.getObjectByName("Ambient Fill");
    const key = scene.getObjectByName("Key Light");
    const rim = scene.getObjectByName("Rim Light");
    if (lighting === "dramatic") {
      hemi.intensity = 0.38; key.intensity = 4.1; rim.intensity = 2.2;
      key.color.set("#ffd4a5"); rim.color.set("#779cff");
    } else {
      hemi.intensity = 1.1; key.intensity = 3.3; rim.intensity = 0.9;
      key.color.set("#ffca8d"); rim.color.set("#e6a17e");
    }
  }
  for (const spec of (Array.isArray(data.objects) ? data.objects : [])) {
    if (!spec || typeof spec !== "object") continue;
    const type = String(spec.type || "box").toLowerCase();
    let object;
    if (type === "pointlight") {
      object = new THREE.PointLight(spec.color || "#ffe4bd", Number(spec.intensity ?? 35), Number(spec.distance ?? 22), 2);
      object.castShadow = true;
    } else if (type === "camera") {
      object = new THREE.PerspectiveCamera(Number(spec.fov || 50), camera.aspect, 0.1, 1000);
    } else {
      const primitive = type === "box" ? "cube" : type === "torusknot" ? "knot" : type;
      const known = ["cube", "sphere", "cylinder", "cone", "torus", "plane", "knot", "icosphere"];
      if (!known.includes(primitive)) continue;
      const materialSpec = spec.material || {};
      const material = createMaterial(materialSpec.color || "#7baebd", Number(materialSpec.roughness ?? 0.45), Number(materialSpec.metalness ?? 0.12));
      material.opacity = Number(materialSpec.opacity ?? 1);
      material.transparent = !!materialSpec.transparent || material.opacity < 1;
      object = new THREE.Mesh(makePrimitive(primitive), material);
      object.castShadow = true;
      object.receiveShadow = true;
      if (primitive === "plane") object.rotation.x = -Math.PI / 2;
    }
    object.name = safeName(spec.name || type);
    const pos = Array.isArray(spec.position) ? spec.position : [0, 0.7, 0];
    const rot = Array.isArray(spec.rotation) ? spec.rotation : (type === "plane" ? [-90, 0, 0] : [0, 0, 0]);
    const scale = Array.isArray(spec.scale) ? spec.scale : [1, 1, 1];
    object.position.fromArray(pos.slice(0, 3));
    object.rotation.set(
      THREE.MathUtils.degToRad(Number(rot[0] || 0)),
      THREE.MathUtils.degToRad(Number(rot[1] || 0)),
      THREE.MathUtils.degToRad(Number(rot[2] || 0))
    );
    object.scale.fromArray(scale.slice(0, 3));
    object.visible = spec.visible !== false;
    if (Array.isArray(spec.keyframes)) {
      object.userData.keyframes = spec.keyframes.map((key) => ({
        frame: Number(key.frame) || 0,
        position: Array.isArray(key.position) ? key.position.slice(0, 3) : object.position.toArray(),
        rotation: (Array.isArray(key.rotation) ? key.rotation : [0, 0, 0]).slice(0, 3).map((v) => THREE.MathUtils.degToRad(Number(v) || 0)),
        scale: Array.isArray(key.scale) ? key.scale.slice(0, 3) : object.scale.toArray()
      })).sort((a, b) => a.frame - b.frame);
    }
    scene.add(object);
    if (object.isCamera) activeCamera = object;
  }
  if (data.name) $("projectName").value = safeName(data.name);
  selected = null;
  setSelection(null);
  orbit.target.set(0, 0.6, 0);
  refreshAfterEdit();
}
function replaceSceneFromJSON(data) {
  if (data.format === "FORGE-3D" && !data.scene && Array.isArray(data.objects)) {
    buildDeclarativeScene(data);
    return;
  }
  if (data.format === "FORGE-3D" && data.scene) {
    const next = new THREE.ObjectLoader().parse(data.scene);
    if (data.name) $("projectName").value = data.name;
    const helper = transform.getHelper();
    if (helper.parent) helper.parent.remove(helper);
    scene = next;
    addViewHelpers();
    selected = null;
    activeCamera = scene.children.find((o) => o.isCamera) || null;
    setSelection(null);
    orbit.target.set(0, 0.5, 0);
    refreshAfterEdit();
    return;
  }
  const next = new THREE.ObjectLoader().parse(data);
  const helper = transform.getHelper();
  if (helper.parent) helper.parent.remove(helper);
  scene = next;
  addViewHelpers();
  selected = null;
  setSelection(null);
  orbit.target.set(0, 0.5, 0);
  refreshAfterEdit();
}
function openProjectPicker() { projectInput.click(); }
async function importFile(file) {
  if (!file) return;
  const extension = file.name.split(".").pop().toLowerCase();
  setStatus("IMPORTING ASSET…", "busy");
  try {
    if (extension === "forge3d" || extension === "json") {
      const data = JSON.parse(await file.text());
      recordHistory();
      replaceSceneFromJSON(data);
      toast("FORGE scene opened");
    } else if (extension === "obj") {
      const text = await file.text();
      const object = new OBJLoader().parse(text);
      recordHistory();
      object.name = uniqueObjectName(file.name.replace(/\.obj$/i, "") || "Imported OBJ");
      scene.add(object);
      selectObject(object);
      refreshAfterEdit();
      toast("OBJ model imported");
    } else if (extension === "glb" || extension === "gltf") {
      const buffer = await file.arrayBuffer();
      await new Promise((resolve, reject) => {
        new GLTFLoader().parse(buffer, "", (gltf) => {
          recordHistory();
          const root = gltf.scene || gltf.scenes?.[0];
          if (!root) return reject(new Error("No scene found in GLTF"));
          root.name = uniqueObjectName(file.name.replace(/\.(glb|gltf)$/i, "") || "Imported Model");
          scene.add(root);
          selectObject(root);
          refreshAfterEdit();
          resolve();
        }, reject);
      });
      toast("3D model imported");
    } else {
      throw new Error("Unsupported file type. Use .forge3d.json, .glb, .gltf, or .obj");
    }
    setStatus("ENGINE READY");
  } catch (error) {
    console.error(error);
    setStatus("IMPORT FAILED", "error");
    toast(error.message || "Could not import file");
  }
  projectInput.value = "";
}

function cloneForExport() {
  const clone = serializableScene();
  clone.traverse((obj) => {
    if (obj.isMesh && obj.material) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });
  return clone;
}
function makeAnimationClips(exportScene) {
  const tracks = [];
  const fps = Math.max(1, Math.min(120, Number($("fpsInput").value) || 24));
  for (const original of sceneObjectsForTree()) {
    const keys = original.userData.keyframes;
    if (!Array.isArray(keys) || keys.length < 2) continue;
    const target = exportScene.getObjectByName(original.name);
    if (!target) continue;
    const sorted = [...keys].sort((a, b) => a.frame - b.frame);
    const times = sorted.map((key) => key.frame / fps);
    const positions = sorted.flatMap((key) => key.position);
    const scales = sorted.flatMap((key) => key.scale);
    const quaternions = sorted.flatMap((key) => {
      const euler = new THREE.Euler().fromArray(key.rotation);
      const q = new THREE.Quaternion().setFromEuler(euler);
      return [q.x, q.y, q.z, q.w];
    });
    const trackNode = target.name || original.name;
    tracks.push(new THREE.VectorKeyframeTrack(trackNode + ".position", times, positions));
    tracks.push(new THREE.QuaternionKeyframeTrack(trackNode + ".quaternion", times, quaternions));
    tracks.push(new THREE.VectorKeyframeTrack(trackNode + ".scale", times, scales));
  }
  return tracks.length ? [new THREE.AnimationClip("FORGE Timeline", -1, tracks)] : [];
}
function exportGLB() {
  setStatus("EXPORTING GLB…", "busy");
  const exportScene = cloneForExport();
  const animations = makeAnimationClips(exportScene);
  new GLTFExporter().parse(exportScene, (result) => {
    const blob = new Blob([result], { type: "model/gltf-binary" });
    downloadBlob(blob, fileBaseName() + ".glb");
    setStatus("ENGINE READY");
    toast("GLB export complete");
  }, (error) => {
    console.error(error);
    setStatus("GLB EXPORT FAILED", "error");
    toast("GLB export failed: " + (error?.message || "unknown error"));
  }, { binary: true, onlyVisible: true, trs: true, animations });
}
function exportOBJ() {
  try {
    const text = new OBJExporter().parse(cloneForExport());
    downloadBlob(new Blob([text], { type: "text/plain" }), fileBaseName() + ".obj");
    toast("OBJ export complete");
  } catch (error) {
    console.error(error);
    toast("OBJ export failed");
  }
}
function exportPNG() {
  try {
    renderer.render(scene, camera);
    canvas.toBlob((blob) => {
      if (!blob) return toast("PNG capture failed");
      downloadBlob(blob, fileBaseName() + ".png");
      toast("Viewport PNG captured");
    }, "image/png");
  } catch (error) {
    console.error(error);
    toast("PNG capture failed");
  }
}

function duplicateSelected() {
  if (!selected || selected.userData?.__locked) return;
  recordHistory();
  const copy = selected.clone(true);
  copy.name = uniqueObjectName((selected.name || "Object") + " Copy");
  copy.position.x += 0.65;
  copy.position.z += 0.25;
  copy.traverse((obj) => {
    if (obj.isMesh && obj.material) {
      obj.material = Array.isArray(obj.material) ? obj.material.map((m) => m.clone()) : obj.material.clone();
    }
  });
  scene.add(copy);
  selectObject(copy);
  refreshAfterEdit();
  toast("Object duplicated");
}
function deleteSelected() {
  if (!selected || selected.userData?.__locked) return;
  recordHistory();
  const object = selected;
  if (object.userData?.__markerUuid) {
    const marker = scene.getObjectByProperty("uuid", object.userData.__markerUuid);
    if (marker) scene.remove(marker);
  }
  object.parent?.remove(object);
  setSelection(null);
  refreshAfterEdit();
  toast("Object deleted");
}
function focusSelected() {
  if (!selected) { toast("Select an object to focus"); return; }
  const box = new THREE.Box3().setFromObject(selected);
  if (box.isEmpty()) {
    orbit.target.copy(selected.position);
    camera.position.copy(selected.position).add(new THREE.Vector3(4, 3, 5));
  } else {
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const distance = Math.max(size.x, size.y, size.z, 1) * 2.5;
    const direction = camera.position.clone().sub(orbit.target).normalize();
    orbit.target.copy(center);
    camera.position.copy(center).add(direction.multiplyScalar(distance));
  }
  camera.lookAt(orbit.target);
  orbit.update();
}
function setTransformMode(mode) {
  const mapped = mode === "move" ? "translate" : mode;
  if (mapped === "select") {
    transform.detach();
  } else if (selected) {
    transform.attach(selected);
    transform.setMode(mapped);
    if (snapping) applySnapping();
  } else {
    toast("Select an object first");
  }
  document.querySelectorAll("[data-mode]").forEach((btn) => btn.classList.toggle("active", btn.dataset.mode === (mapped === "translate" ? "move" : mapped)));
}
function applySnapping() {
  transform.setTranslationSnap(snapping ? 0.25 : null);
  transform.setRotationSnap(snapping ? THREE.MathUtils.degToRad(15) : null);
  transform.setScaleSnap(snapping ? 0.1 : null);
}
function setView(name) {
  const target = orbit.target.clone();
  const radius = camera.position.distanceTo(target) || 10;
  const dirs = {
    front: new THREE.Vector3(0, 0, 1), back: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(1, 0, 0), left: new THREE.Vector3(-1, 0, 0),
    top: new THREE.Vector3(0, 1, 0), perspective: new THREE.Vector3(0.68, 0.52, 0.82)
  };
  camera.position.copy(target).add(dirs[name] || dirs.perspective).multiplyScalar(1);
  camera.position.copy(target.clone().add(dirs[name] || dirs.perspective).multiplyScalar(radius));
  camera.up.set(0, 1, 0);
  if (name === "top") camera.up.set(0, 0, -1);
  camera.lookAt(target);
  orbit.update();
  document.querySelector(".camera-chip").textContent = "◉ " + name.toUpperCase();
}
function updateShading(mode) {
  shadingMode = mode;
  allMeshes().forEach((mesh) => {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((mat) => { if ("wireframe" in mat) mat.wireframe = mode === "wireframe"; });
  });
}
function addKeyframe() {
  if (!selected) { toast("Select an object to add a keyframe"); return; }
  recordHistory();
  const keys = selected.userData.keyframes || [];
  const key = {
    frame: currentFrame,
    position: selected.position.toArray(),
    rotation: selected.rotation.toArray(),
    scale: selected.scale.toArray()
  };
  const existing = keys.findIndex((k) => k.frame === currentFrame);
  if (existing >= 0) keys[existing] = key; else keys.push(key);
  keys.sort((a, b) => a.frame - b.frame);
  selected.userData.keyframes = keys;
  updateFrameReadout();
  renderOutliner();
  queueAutosave();
  toast("Keyframe added · frame " + currentFrame);
}
function updateFrameReadout() {
  const end = Math.max(1, Number($("endFrameInput").value) || 250);
  $("frameSlider").max = end;
  $("frameSlider").value = currentFrame;
  $("frameReadout").textContent = "FRAME " + String(currentFrame).padStart(3, "0") + " / " + String(end).padStart(3, "0");
  keyframeCount = 0;
  sceneObjectsForTree().forEach((obj) => { keyframeCount += obj.userData.keyframes?.length || 0; });
  $("keyframeReadout").textContent = keyframeCount + " KEYFRAMES";
  $("frameMarker").style.left = "calc(" + (currentFrame / end * 100) + "%)";
}
function applyFrame(frame) {
  for (const obj of sceneObjectsForTree()) {
    const keys = obj.userData.keyframes;
    if (!keys?.length) continue;
    if (frame <= keys[0].frame) {
      applyTransformKey(obj, keys[0]);
      continue;
    }
    if (frame >= keys[keys.length - 1].frame) {
      applyTransformKey(obj, keys[keys.length - 1]);
      continue;
    }
    let a = keys[0], b = keys[keys.length - 1];
    for (let i = 0; i < keys.length - 1; i++) {
      if (frame >= keys[i].frame && frame <= keys[i + 1].frame) { a = keys[i]; b = keys[i + 1]; break; }
    }
    const t = (frame - a.frame) / Math.max(1, b.frame - a.frame);
    const smooth = t * t * (3 - 2 * t);
    obj.position.fromArray(a.position).lerp(new THREE.Vector3().fromArray(b.position), smooth);
    const ra = new THREE.Quaternion().setFromEuler(new THREE.Euler().fromArray(a.rotation));
    const rb = new THREE.Quaternion().setFromEuler(new THREE.Euler().fromArray(b.rotation));
    obj.quaternion.copy(ra.slerp(rb, smooth));
    obj.scale.fromArray(a.scale).lerp(new THREE.Vector3().fromArray(b.scale), smooth);
  }
}
function applyTransformKey(obj, key) {
  obj.position.fromArray(key.position);
  obj.rotation.fromArray(key.rotation);
  obj.scale.fromArray(key.scale);
}
function setCurrentFrame(frame) {
  currentFrame = Math.max(0, Math.min(Number($("endFrameInput").value) || 250, Math.round(frame)));
  applyFrame(currentFrame);
  updateFrameReadout();
  updateInspector();
}
function playAnimation() {
  if (isPlaying) {
    isPlaying = false;
    cancelAnimationFrame(playbackRAF);
    $("playBtn").textContent = "▶";
    $("playState").textContent = "STOPPED";
    return;
  }
  if (!sceneObjectsForTree().some((obj) => obj.userData.keyframes?.length)) {
    toast("Add keyframes to an object first");
    return;
  }
  if (currentFrame >= Number($("endFrameInput").value)) setCurrentFrame(0);
  isPlaying = true;
  playbackPrevious = 0;
  $("playBtn").textContent = "Ⅱ";
  $("playState").textContent = "PLAYING";
  playbackRAF = requestAnimationFrame((now) => updatePlayback(now));
}
function updatePlayback(now) {
  if (!isPlaying) return;
  if (!playbackPrevious) playbackPrevious = now;
  const delta = Math.min(0.1, (now - playbackPrevious) / 1000);
  playbackPrevious = now;
  const fps = Math.max(1, Math.min(120, Number($("fpsInput").value) || 24));
  let nextFrame = currentFrame + delta * fps;
  if (nextFrame >= Number($("endFrameInput").value)) {
    nextFrame = 0;
    setCurrentFrame(0);
  } else {
    setCurrentFrame(nextFrame);
  }
  playbackRAF = requestAnimationFrame(updatePlayback);
}
function stopAnimation() {
  isPlaying = false;
  cancelAnimationFrame(playbackRAF);
  $("playBtn").textContent = "▶";
  $("playState").textContent = "STOPPED";
}
function exportScene(format) {
  $("exportPopover").hidden = true;
  if (format === "glb") exportGLB();
  else if (format === "obj") exportOBJ();
  else if (format === "project") saveProjectFile();
  else if (format === "png") exportPNG();
}

function wireUI() {
  document.querySelectorAll("[data-add]").forEach((btn) => btn.addEventListener("click", () => addPrimitive(btn.dataset.add)));
  document.querySelectorAll("[data-mode]").forEach((btn) => btn.addEventListener("click", () => setTransformMode(btn.dataset.mode)));
  document.querySelectorAll("[data-material]").forEach((btn) => btn.addEventListener("click", () => applyMaterialPreset(btn.dataset.material)));
  $("addCameraBtn").addEventListener("click", addCamera);
  $("addLightBtn").addEventListener("click", addPointLight);
  $("studioLightBtn").addEventListener("click", () => setLightPreset("studio"));
  $("undoBtn").addEventListener("click", undo);
  $("redoBtn").addEventListener("click", redo);
  $("newBtn").addEventListener("click", () => {
    if (!confirm("Start a new 3D scene? Unsaved changes are only stored in this browser's autosave.")) return;
    stopAnimation();
    localStorage.removeItem("forge3d.autosave.v1");
    scene = new THREE.Scene();
    scene.background = new THREE.Color("#171b25");
    scene.fog = new THREE.Fog("#171b25", 24, 80);
    const helper = transform.getHelper();
    if (helper.parent) helper.parent.remove(helper);
    addViewHelpers();
    createGround(); createLighting(); addDefaultObjects();
    $("projectName").value = "Untitled 3D Scene";
    history = []; redoHistory = []; lastSnapshot = snapshot();
    switchInspector("object");
    refreshAfterEdit();
    toast("New scene created");
  });
  $("openBtn").addEventListener("click", openProjectPicker);
  $("saveBtn").addEventListener("click", saveLocal);
  $("exportMenuBtn").addEventListener("click", () => { $("exportPopover").hidden = !$("exportPopover").hidden; });
  $("exportPopover").addEventListener("click", (event) => {
    const btn = event.target.closest("[data-export]");
    if (btn) exportScene(btn.dataset.export);
    if (event.target.closest(".export-heading span")) $("exportPopover").hidden = true;
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest("#exportPopover") && !event.target.closest("#exportMenuBtn")) $("exportPopover").hidden = true;
  });
  $("projectFileInput").addEventListener("change", (event) => importFile(event.target.files?.[0]));
  $("spaceBtn").addEventListener("click", () => {
    editorSpace = editorSpace === "world" ? "local" : "world";
    transform.setSpace(editorSpace);
    $("spaceBtn").textContent = editorSpace.toUpperCase();
  });
  $("snapBtn").addEventListener("click", () => {
    snapping = !snapping;
    applySnapping();
    $("snapBtn").textContent = "SNAP " + (snapping ? "ON" : "OFF");
    $("snapBtn").classList.toggle("active", snapping);
  });
  $("frameBtn").addEventListener("click", focusSelected);
  $("gridBtn").addEventListener("click", () => { grid.visible = !grid.visible; $("gridBtn").textContent = "GRID " + (grid.visible ? "✓" : "—"); });
  $("axesBtn").addEventListener("click", () => { axes.visible = !axes.visible; $("axesBtn").textContent = "AXES " + (axes.visible ? "✓" : "—"); });
  $("viewSelect").addEventListener("change", (event) => setView(event.target.value));
  $("shadingSelect").addEventListener("change", (event) => updateShading(event.target.value));
  $("fullscreenBtn").addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) await viewportFrame.requestFullscreen();
      else await document.exitFullscreen();
    } catch { toast("Fullscreen is unavailable in this browser"); }
  });
  $("materialTab").addEventListener("click", () => switchInspector("material"));
  $("worldTab").addEventListener("click", () => switchInspector("world"));
  document.querySelector(".inspector-tabs .inspector-tab").addEventListener("click", () => switchInspector("object"));
  $("keyframeBtn").addEventListener("click", addKeyframe);
  $("playBtn").addEventListener("click", playAnimation);
  $("firstFrameBtn").addEventListener("click", () => setCurrentFrame(0));
  $("lastFrameBtn").addEventListener("click", () => setCurrentFrame(Number($("endFrameInput").value) || 250));
  $("frameSlider").addEventListener("input", (event) => { if (isPlaying) stopAnimation(); setCurrentFrame(event.target.value); });
  $("endFrameInput").addEventListener("change", () => updateFrameReadout());
  $("projectName").addEventListener("change", queueAutosave);
  document.addEventListener("keydown", (event) => {
    const tag = event.target?.tagName?.toLowerCase();
    if (["input", "textarea", "select"].includes(tag) || event.target?.isContentEditable) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); saveLocal(); }
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !event.shiftKey) { event.preventDefault(); undo(); }
    else if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === "y" || (event.shiftKey && event.key.toLowerCase() === "z"))) { event.preventDefault(); redo(); }
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") { event.preventDefault(); duplicateSelected(); }
    else if (event.key === "Delete" || event.key === "Backspace") deleteSelected();
    else if (event.key.toLowerCase() === "g") setTransformMode("move");
    else if (event.key.toLowerCase() === "r") setTransformMode("rotate");
    else if (event.key.toLowerCase() === "s") setTransformMode("scale");
    else if (event.key.toLowerCase() === "q") setTransformMode("select");
    else if (event.key.toLowerCase() === "f") focusSelected();
    else if (event.key === " ") { event.preventDefault(); playAnimation(); }
  });
}
async function loadLinkedSceneFromURL() {
  const params = new URLSearchParams(window.location.search);
  const branch = params.get("branch");
  const filePath = params.get("file");
  if (!branch && !filePath) return false;
  if (!branch || !filePath) throw new Error("Both branch and file parameters are required.");
  if (!/^forge\/projects\/[a-z0-9._/-]+$/i.test(branch) || branch.includes("..")) {
    throw new Error("Shared scene links must point to an isolated forge/projects branch.");
  }
  const parts = filePath.split("/");
  if (!filePath.startsWith("workspace/") || parts.some((part) => !part || part === "." || part === "..")) {
    throw new Error("Shared scene file must be inside workspace/.");
  }
  const encodedFile = parts.map(encodeURIComponent).join("/");
  const url = "https://api.github.com/repos/majsjsj/FORGE-OS/contents/" + encodedFile + "?ref=" + encodeURIComponent(branch);
  const response = await fetch(url, { cache: "no-store", headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error("Shared scene file returned HTTP " + response.status);
  const payload = await response.json();
  if (!payload || typeof payload.content !== "string" || payload.encoding !== "base64") {
    throw new Error("GitHub did not return a readable UTF-8 scene file.");
  }
  const binary = atob(payload.content.replace(/\\s/g, ""));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const data = JSON.parse(new TextDecoder().decode(bytes));
  replaceSceneFromJSON(data);
  return true;
}
async function boot() {
  try {
    initRenderer();
    wireUI();
    let linked = false;
    try {
      linked = await loadLinkedSceneFromURL();
    } catch (error) {
      console.error(error);
      toast("Shared scene could not load: " + error.message);
      setStatus("REMOTE PROJECT LOAD FAILED", "error");
    }
    if (!linked && !restoreLocal()) {
      history = [];
      redoHistory = [];
      lastSnapshot = snapshot();
    } else {
      lastSnapshot = snapshot();
    }
    renderOutliner();
    renderInspector();
    updateFrameReadout();
    updateHistoryButtons();
    loadingScreen.classList.add("done");
    setTimeout(() => loadingScreen.remove(), 450);
    setStatus("ENGINE READY");
  } catch (error) {
    console.error(error);
    loadingScreen.innerHTML = "<b>3D VIEWPORT COULD NOT START</b><small>Check that WebGL is enabled and reload this page.</small>";
    setStatus("WEBGL INITIALIZATION ERROR", "error");
  }
}
boot();

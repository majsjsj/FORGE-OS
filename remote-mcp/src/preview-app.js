export const PREVIEW_APP_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>FORGE Live Preview</title>
<style>
:root{color-scheme:dark;--bg:#101319;--panel:#191f29;--line:#303a49;--muted:#9ba8ba;--text:#edf3fb;--accent:#7c9cff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
main{padding:14px;display:grid;gap:12px}.top{display:flex;align-items:center;justify-content:space-between;gap:12px}.brand{font-weight:750;letter-spacing:.08em}.status{color:#a7e5bf;font-size:12px}.tools{display:flex;gap:8px;flex-wrap:wrap}
button{border:1px solid var(--line);background:var(--panel);color:var(--text);border-radius:9px;padding:8px 11px;font:inherit;cursor:pointer}button:hover{border-color:var(--accent)}button:disabled{opacity:.45;cursor:not-allowed}
.stage{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#080b10;min-height:260px}
iframe{display:block;width:100%;height:min(68vh,620px);min-height:260px;border:0;background:#fff}
.info{color:var(--muted);font-size:12px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.empty{padding:34px 18px;text-align:center;color:var(--muted)}
@media(max-width:520px){main{padding:10px}iframe{height:62vh;min-height:240px}}
</style>
</head>
<body>
<main>
 <div class="top"><div class="brand">FORGE <span style="color:var(--accent)">LIVE PREVIEW</span></div><div id="status" class="status">Waiting for preview…</div></div>
 <div class="tools">
  <button id="reload" disabled>↻ Refresh</button>
  <button id="fullscreen" disabled>⛶ Fullscreen</button>
  <button id="open" disabled>Open in browser ↗</button>
 </div>
 <section class="stage" id="stage"><div class="empty">Claude will load your game or application here when FORGE returns a preview.</div></section>
 <div class="info"><span id="label">No preview loaded</span><span id="updated">Waiting for tool result</span></div>
</main>
<script>
(function(){
 const RESOURCE_ORIGIN="https://forge-os-remote-mcp.majsjsj.workers.dev";
 const $=id=>document.getElementById(id);
 let nextId=1, previewUrl="", versionUrl="", version="", pollHandle=null;
 function request(method,params){const id=nextId++;parent.postMessage({jsonrpc:"2.0",id,method,params},"*");return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{window.removeEventListener("message",onMessage);reject(new Error("Host request timed out"))},8000);function onMessage(event){const d=event.data;if(d&&d.id===id){clearTimeout(timer);window.removeEventListener("message",onMessage);if(d.error)reject(new Error(d.error.message||"Host request failed"));else resolve(d.result||{});}}window.addEventListener("message",onMessage);});}
 function setStatus(value){$("status").textContent=value;}
 function showEmpty(message){$("stage").innerHTML='<div class="empty"></div>';$("stage").firstChild.textContent=message;}
 function setButtons(enabled){$("reload").disabled=!enabled;$("fullscreen").disabled=!enabled;$("open").disabled=!enabled;}
 function loadPreview(data){
  if(!data||data.found===false||!data.preview_url){previewUrl="";versionUrl="";setButtons(false);showEmpty(data&&data.message?data.message:"No playable preview is available yet. Export the project for Web first.");setStatus("No preview");$("label").textContent="Preview unavailable";return;}
  let parsed;try{parsed=new URL(data.preview_url)}catch{setStatus("Invalid preview URL");showEmpty("The preview URL was invalid.");return;}
  if(parsed.protocol!=="https:"||!["forge-os-remote-mcp.majsjsj.workers.dev","majsjsj.github.io"].includes(parsed.hostname)){setStatus("Blocked preview origin");showEmpty("FORGE blocked an untrusted preview origin.");return;}
  previewUrl=parsed.href;versionUrl=typeof data.version_url==="string"&&data.version_url.startsWith(RESOURCE_ORIGIN+"/preview-version/")?data.version_url:""; 
  $("stage").innerHTML="";const frame=document.createElement("iframe");frame.title="FORGE game or application preview";frame.loading="eager";frame.referrerPolicy="no-referrer";frame.setAttribute("sandbox","allow-scripts allow-forms allow-pointer-lock allow-fullscreen");frame.allow="fullscreen";frame.src=previewUrl;$("stage").appendChild(frame);
  setButtons(true);$("label").textContent=(data.engine||data.mode||"Interactive project")+" · "+(data.branch||"latest");$("updated").textContent="Loaded "+new Date().toLocaleTimeString();setStatus("Preview ready");
  if(pollHandle)clearInterval(pollHandle);if(versionUrl){checkVersion();pollHandle=setInterval(checkVersion,8000);}
 }
 async function checkVersion(){if(!versionUrl)return;try{const response=await fetch(versionUrl,{cache:"no-store",credentials:"omit"});if(!response.ok)return;const payload=await response.json();if(payload.version&&version&&payload.version!==version){version=payload.version;const frame=$("stage").querySelector("iframe");if(frame){frame.src=previewUrl+(previewUrl.includes("?")?"&":"?")+"v="+encodeURIComponent(version);$("updated").textContent="Updated "+new Date().toLocaleTimeString();setStatus("New version loaded");}}else if(payload.version)version=payload.version;}catch(_){}}
 function parseResult(params){if(params&&params.structuredContent)return params.structuredContent;for(const item of (params&&params.content)||[]){if(item.type==="text"){try{return JSON.parse(item.text)}catch(_){return {message:item.text}}}}return null;}
 window.addEventListener("message",event=>{const d=event.data;if(!d||d.jsonrpc!=="2.0")return;if(d.method==="ui/notifications/tool-result")loadPreview(parseResult(d.params));if(d.method==="ui/notifications/tool-cancelled"){setStatus("Cancelled");showEmpty("The preview request was cancelled.");}});
 $("reload").addEventListener("click",()=>{const frame=$("stage").querySelector("iframe");if(frame){frame.src=previewUrl;setStatus("Refreshing…");}});
 $("fullscreen").addEventListener("click",()=>request("ui/request-display-mode",{mode:"fullscreen"}).catch(()=>{const frame=$("stage").querySelector("iframe");if(frame&&frame.requestFullscreen)frame.requestFullscreen().catch(()=>{});}));
 $("open").addEventListener("click",()=>request("ui/open-link",{url:previewUrl}).catch(()=>{}));
 request("ui/initialize",{appCapabilities:{availableDisplayModes:["inline","fullscreen"]},clientInfo:{name:"FORGE Preview",version:"1.0.0"},protocolVersion:"2026-01-26"}).then(()=>{parent.postMessage({jsonrpc:"2.0",method:"ui/notifications/initialized",params:{}},"*");setStatus("Connected to Claude");}).catch(()=>setStatus("Preview host unavailable"));
})();
</script>
</body>
</html>`;

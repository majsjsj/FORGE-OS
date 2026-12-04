(()=>{
"use strict";
const $=id=>document.getElementById(id);
const KEY="forge-vox-director-deck-v1";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const style=document.createElement("style");
style.textContent=[
".vox-deck{border:1px solid #364356;background:linear-gradient(135deg,#182332,#121a27);border-radius:11px;padding:16px;margin:0 auto 14px;max-width:1200px}",
".vox-deck-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:12px}",
".vox-deck-head h2{font-size:17px;margin:4px 0;color:#f3f7ff}",
".vox-deck-eyebrow{font:10px ui-monospace,monospace;letter-spacing:.16em;color:#70e2d7}",
".vox-deck-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}",
".vox-deck label{display:grid;gap:6px;color:#aebbd0;font-size:10px;font-weight:800;letter-spacing:.07em}",
".vox-deck input,.vox-deck select,.vox-deck textarea{width:100%;border:1px solid #39465a;border-radius:6px;background:#0f1520;color:#edf3fc;padding:10px;font:12px Inter,system-ui,sans-serif;min-width:0}",
".vox-deck textarea{min-height:60px;resize:vertical}.vox-deck .wide{grid-column:1/-1}",
".vox-deck-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}",
".vox-deck .vox-mini{color:#8e9bb0;font-size:10px;line-height:1.6;margin:10px 0 0}",
".vox-deck .vox-deck-status{font:10px ui-monospace,monospace;color:#70e2d7;margin-top:9px}",
".vox-deck .vox-button{border:1px solid #46556b;border-radius:6px;background:#202a39;color:#e8f1fc;padding:10px 13px;font-size:10px;font-weight:800;cursor:pointer}",
".vox-deck .vox-button.primary{background:#70e2d7;color:#102027;border-color:#70e2d7}",
".vox-deck .vox-button:focus-visible{outline:2px solid #fff;outline-offset:2px}",
"@media(max-width:850px){.vox-deck-grid{grid-template-columns:1fr 1fr}.vox-deck-head{display:block}}",
"@media(max-width:520px){.vox-deck-grid{grid-template-columns:1fr}}"
].join("");
document.head.appendChild(style);

function inject(){
 if($("voxDirectorDeck"))return;
 const deck=document.createElement("section");
 deck.className="vox-deck";deck.id="voxDirectorDeck";
 deck.innerHTML=[
 '<div class="vox-deck-head"><div><div class="vox-deck-eyebrow">VOX / EXECUTIVE DIRECTOR DESK</div><h2>Turn the brief into a directed film.</h2>',
 '<div class="vox-mini">A production handoff for Claude: story architecture, shot language, 2D art, information design, animation and finishing. Claude makes the creative decisions; this desk packages the context and editor contract.</div></div><span class="vox-deck-eyebrow">DIRECTOR KIT · V1</span></div>',
 '<div class="vox-deck-grid">',
 '<label>PRIMARY AUDIENCE<input id="voxAudience" value="Curious general audience"></label>',
 '<label>OUTPUT FORMAT<select id="voxFormat"><option value="9:16">Vertical 9:16 · Shorts / Reels</option><option value="16:9" selected>Landscape 16:9 · YouTube</option><option value="1:1">Square 1:1</option><option value="4:5">Portrait 4:5</option></select></label>',
 '<label>DIRECTING MODE<select id="voxMode"><option value="hybrid">Hybrid documentary · recommended</option><option value="2d">Premium 2D explainer</option><option value="infographic">Data-led infographic film</option><option value="motion">Kinetic motion graphics</option><option value="cinematic">Cinematic documentary</option><option value="technical">Technical / anatomy cutaway</option></select></label>',
 '<label>VISUAL STYLE<select id="voxStyle"><option value="cinematic_doc">Premium cinematic documentary</option><option value="detective">Detective / crime mystery casefile</option><option value="investigative">Investigative journalism</option><option value="archival">Historical archive / dossier</option><option value="noir">Minimal noir mystery</option></select></label>\n<label>LANGUAGE<select id="voxLanguage"><option value="English">English</option><option value="Arabic">Arabic</option><option value="Arabic with English labels">Arabic + English labels</option></select></label>',
 '<label>RUNTIME TARGET<input id="voxRuntime" type="number" min="5" max="3600" value="60"></label>',
 '<label>RETENTION INTENSITY<select id="voxRetention"><option value="high">High, but truthful</option><option value="measured">Measured documentary</option><option value="deep">Long-form deep dive</option></select></label>',
 '<label class="wide">STORY PROMISE / WHY SHOULD VIEWERS CARE?<textarea id="voxPromise" placeholder="What surprising thing will the viewer understand by the end?"></textarea></label>',
 '<label class="wide">PRODUCTION CONSTRAINTS / THINGS TO AVOID<textarea id="voxConstraints" placeholder="No visible faces, original 2D vector art, no invented statistics..."></textarea></label>',
 '</div><div class="vox-deck-actions">',
 '<button class="vox-button primary" id="voxCopyBrief">COPY CLAUDE DIRECTOR BRIEF</button>',
 '<button class="vox-button" id="voxDownloadBrief">DOWNLOAD BRIEF .MD</button>',
 '<button class="vox-button" id="voxImportPlan">IMPORT CLAUDE VOX PLAN</button>',
 '<button class="vox-button" id="voxExportProject">EXPORT CURRENT VOX PROJECT</button>',
 '<input id="voxPlanFile" type="file" accept="application/json,.json" hidden>',
 '</div><div id="voxDirectorStatus" class="vox-deck-status">READY · LOCAL DIRECTOR DESK · NO EXTERNAL SERVICE REQUIRED</div>',
 '<p class="vox-mini">Claude Code skills live under .claude/skills/vox-*. For remote MCP use, call forge_vox_director_playbook, validate with forge_vox_plan_validate, then save the approved plan with forge_vox_plan_save. Repository plans are public: never include sensitive notes.</p>'
 ].join("");
 const toolbar=document.querySelector(".main .toolbar");
 if(toolbar)toolbar.insertAdjacentElement("afterend",deck);
 else document.querySelector(".main")?.prepend(deck);
}
function deckState(){
 return {
  audience:$("voxAudience")?.value||"",
  format:$("voxFormat")?.value||"16:9",
  mode:$("voxMode")?.value||"hybrid",
  style:$("voxStyle")?.value||"cinematic_doc",
  language:$("voxLanguage")?.value||"English",
  runtime:Math.max(5,Math.min(3600,Number($("voxRuntime")?.value)||60)),
  retention:$("voxRetention")?.value||"high",
  promise:$("voxPromise")?.value||"",
  constraints:$("voxConstraints")?.value||""
 };
}
function saveDeck(){try{localStorage.setItem(KEY,JSON.stringify(deckState()));}catch(e){}}
function loadDeck(){
 try{
  const s=JSON.parse(localStorage.getItem(KEY)||"null");
  if(!s)return;
  for(const [k,id] of Object.entries({audience:"voxAudience",format:"voxFormat",mode:"voxMode",style:"voxStyle",language:"voxLanguage",runtime:"voxRuntime",retention:"voxRetention",promise:"voxPromise",constraints:"voxConstraints"}))
   if(s[k]!=null&&$(id))$(id).value=s[k];
 }catch(e){}
}
function currentProject(){
 return window.ForgeVOX?.exportData?.()||{format:"forge-vox-v2",project:$("project")?.value||"",scenes:[]};
}
function makeBrief(){
 const p=currentProject(),d=deckState();
 const directorProject={...p,scenes:(p.scenes||[]).map(({caseImages,...scene})=>({...scene,caseImageCount:Array.isArray(caseImages)?caseImages.length:0}))};
 const seed={
  project:p.project||$("project")?.value||"Untitled VOX production",
  headline:$("headline")?.value||"",
  visualSubject:$("visualSubject")?.value||"",
  narration:$("narration")?.value||"",
  metric:$("metric")?.value||"",
  metricLabel:$("metricLabel")?.value||"",
  values:$("values")?.value||"",
  visual:$("visual")?.value||"",
  camera:$("camera")?.value||"",
  source:$("source")?.value||"",
  accent:$("accent")?.value||"#70e2d7"
 };
 const lines=[
  "# VOX — Claude Executive Director Brief","",
  "You are the executive director, showrunner, director of photography, 2D visual-development artist, information designer, motion designer, editor, sound designer, and finishing supervisor. Make decisive creative choices and deliver a production-ready plan, not generic ideas.","",
  "## Required first action",
  "Call FORGE MCP forge_vox_director_playbook with specialty=master. Then retrieve the relevant specialists: story, cinematography, infographics, motion_graphics, illustration_2d, and post_production. When working in Claude Code, load .claude/skills/vox-master-director/SKILL.md and the matching specialist skills.","",
  "## Approved brief",
  JSON.stringify({direction:d,seedScene:seed,existingVoxProject:directorProject},null,2),"",
  "## Directing standard",
  "- Open on a concrete visual question or truthful surprising moment in the first 1–3 seconds. No logo intro or generic greeting.",
  "- Establish a clear promise, escalate curiosity, and pay off every open loop.",
  "- If visual style is detective/crime mystery, use a restrained case-file grammar: charcoal evidence-board backgrounds, condensed editorial headlines, archival paper cards, photo/document/map placeholders, red investigation strings and pins, thin connector lines, evidence labels, timestamps, redaction bars, magnified details, and deliberate reveal order. Use red only for links, warnings, or key clues; use warm paper white and muted amber for archival material.",
  "- Build evidence-board compositions with meaningful connections between supplied/licensed images, maps, documents and timeline nodes. Each connector must express a real relationship; never imply guilt or causation without evidence. Do not fabricate surveillance photos, police records, case numbers, badges, seals, or documentary evidence. Label reconstructions and illustrative visuals clearly.",
  "- Every shot has narrative purpose, composition, focal subject, camera path, lighting, animation beats, transition, sound and continuity.",
  "- Use original 2D illustration, layered vector diagrams, cutaways, exploded views, infographic systems, kinetic type and visual metaphors when they explain the idea better than generic footage.",
  "- Make movement readable: anticipation, action, emphasis, settle. State keyframe timing and easing; no random zoom or shake.",
  "- Verify factual claims and sources. Never invent statistics, quotations, locations, diagnoses, mechanisms or evidence. Label illustrative data.",
  "- Maintain subject proportions, line weight, palette, screen direction, lighting and typography across cuts.",
  "- Design for the selected aspect ratio and phone readability; keep captions and labels inside safe areas.",
  "- Use only actual supplied or authorized assets. Never fabricate asset IDs or claim a render happened.","",
  "## Required deliverables",
  "1. One-sentence promise and selected creative thesis.",
  "2. Timed retention beat sheet with open-loop setups and payoffs.",
  "3. Narration divided into timed voice segments; on-screen copy separately.",
  "4. Shot-by-shot scene sheet. Each scene needs id, title, duration, sceneIntent, narration, onScreenText, visualType, shotType, cameraMove, composition, lighting, transition, animation, graphics, illustrationPrompt, soundCue, sourceRefs, continuityNote.",
  "5. 2D illustration instructions: silhouette, view, layers, palette, line weight, labels and animation.",
  "6. Infographic instructions: question, source, units, baseline, encoding, reveal, emphasis and exit beats.",
  "7. Motion design and post-production: key poses, easing, cut rhythm, sound, captions and final QC.","",
  "## Return strict JSON",
  "Return a single JSON object matching the contract:",
  '{"version":1,"title":"Film title","duration":60,"fps":30,"aspectRatio":"16:9","scenes":[{"id":"scene-01","title":"...","duration":6,"sceneIntent":"...","narration":"...","onScreenText":["..."],"visualType":"illustration_2d|infographic|motion_graphics|footage|diagram","shotType":"...","cameraMove":"...","composition":"...","lighting":"...","transition":"...","animation":"...","graphics":"...","illustrationPrompt":"...","soundCue":"...","sourceRefs":["..."],"continuityNote":"..."}],"clips":[{"id":"clip-01","type":"graphics|captions|video|narration|music|sfx","name":"...","start":0,"in":0,"out":6,"text":"...","volume":1,"fadeIn":0.2,"fadeOut":0.3}],"voiceSegments":[{"id":"voice-01","start":0,"end":5.5,"text":"...","delivery":"..."}],"motionGraphics":{"scenes":[{"id":"mg-01","title":"...","subtitle":"...","metric":"...","label":"...","data":"10,20,30","copy":"...","style":"tech","chart":"line","camera":"push","duration":6,"accent":"#70e2d7","transition":"fade","transitionDuration":0.7}]},"voxProject":{"format":"forge-vox-v2","project":"...","scenes":[{"headline":"...","visualSubject":"...","narration":"...","metric":"...","metricLabel":"...","values":"10,20,30","visual":"infographic|diagram|illustration|kinetic|chart|map|quote|comparison|timeline","camera":"push","source":"...","duration":6,"accent":"#70e2d7"}]}}',
  "",
  "## Timing and asset rules",
  "- Scene durations must add up to declared runtime within 0.1 seconds.",
  "- Timeline clip types are exactly video, narration, music, sfx, captions, graphics. Each clip has start, in and out; out > in; no clip exceeds runtime.",
  "- Create graphics/caption clips where needed. Only use a video/audio assetId when the actual imported asset exists. Never invent it.",
  "- Do not write project files until the user approves. Then call forge_vox_plan_validate. After approval, save with forge_vox_plan_save using selected project_path, isolated branch and confirm=true.",
  "",
  "Direct this production with one clear creative vision. Return the complete JSON plan and briefly explain the highest-impact directing choices."
 ];
 return lines.join("\n");
}
function download(data,name,type){
 const blob=new Blob([data],{type:type||"application/octet-stream"});
 const url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
async function copyBrief(){
 const prompt=makeBrief();
 try{await navigator.clipboard.writeText(prompt);$("voxDirectorStatus").textContent="COPIED · Send the director brief to Claude.";}
 catch(e){download(prompt,"vox-claude-director-brief.md","text/markdown");$("voxDirectorStatus").textContent="Clipboard unavailable; downloaded the brief as Markdown instead.";}
}
function importPlan(file){
 const reader=new FileReader();
 reader.onload=()=>{
  try{
   const data=JSON.parse(String(reader.result||""));
   const result=window.ForgeVOX?.importData?.(data.voxProject||data.vox_project||data);
   if(!result?.ok)throw Error("VOX importer did not accept the plan.");
   $("voxDirectorStatus").textContent="CLAUDE PLAN IMPORTED · "+result.scenes+" scenes loaded.";
  }catch(err){$("voxDirectorStatus").textContent="PLAN REJECTED · "+err.message;}
 };
 reader.onerror=()=>{$("voxDirectorStatus").textContent="Could not read the selected JSON file.";};
 reader.readAsText(file);
}
inject();loadDeck();
["voxAudience","voxFormat","voxMode","voxStyle","voxLanguage","voxRuntime","voxRetention","voxPromise","voxConstraints"].forEach(id=>$(id)?.addEventListener("change",saveDeck));
$("voxCopyBrief")?.addEventListener("click",copyBrief);
$("voxDownloadBrief")?.addEventListener("click",()=>download(makeBrief(),"vox-claude-director-brief.md","text/markdown"));
$("voxImportPlan")?.addEventListener("click",()=>$("voxPlanFile").click());
$("voxPlanFile")?.addEventListener("change",e=>{const f=e.target.files?.[0];e.target.value="";if(f)importPlan(f);});
$("voxExportProject")?.addEventListener("click",()=>download(JSON.stringify(currentProject(),null,2),"forge-vox-project.json","application/json"));

function rounded(g,x,y,w,h,r,fill,stroke){
 g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);
 if(fill){g.fillStyle=fill;g.fill();}if(stroke){g.strokeStyle=stroke;g.stroke();}
}
function label(g,value,x,y,size,color,weight){
 g.fillStyle=color;g.font=(weight||"600")+" "+size+"px Arial, sans-serif";g.fillText(String(value||""),x,y);
}
function arrow(g,x1,y1,x2,y2,color){
 g.strokeStyle=color;g.lineWidth=4;g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke();
 const a=Math.atan2(y2-y1,x2-x1);g.fillStyle=color;g.beginPath();g.moveTo(x2,y2);
 g.lineTo(x2-15*Math.cos(a-.45),y2-15*Math.sin(a-.45));g.lineTo(x2-15*Math.cos(a+.45),y2-15*Math.sin(a+.45));g.closePath();g.fill();
}
function drawInfographic(g,ctx){
 const vals=String(ctx.s.values||"").split(",").map(Number).filter(Number.isFinite).slice(0,8);
 const x0=90,top=255,w=330,gap=28,h=265;
 for(let i=0;i<3;i++)rounded(g,x0+i*(w+gap),top,w,h,15,"rgba(255,255,255,.055)","rgba(255,255,255,.13)");
 const value=vals.length?vals[0]:null,cx=x0+165,cy=top+116,r=72;
 g.lineWidth=13;g.strokeStyle="rgba(255,255,255,.13)";g.beginPath();g.arc(cx,cy,r,-Math.PI/2,Math.PI*1.5);g.stroke();
 if(value!==null){
  const max=Math.max(1,...vals),ratio=Math.max(0,Math.min(1,value/max));
  g.strokeStyle=ctx.a;g.beginPath();g.arc(cx,cy,r,-Math.PI/2,-Math.PI/2+Math.PI*2*ratio*ctx.e);g.stroke();
  label(g,String(ctx.s.metric||value),cx-28,cy+12,35,"#fff","800");
 }else{label(g,"—",cx-12,cy+12,35,"#fff","800");}
 label(g,ctx.s.metricLabel||"KEY METRIC",x0+24,top+226,15,"#aebbd0","700");
 if(vals.length){
  const max=Math.max(1,...vals),left=x0+w+gap+22;
  vals.slice(0,5).forEach((v,i)=>{
   const y=top+55+i*39;
   rounded(g,left,y,280,12,6,"rgba(255,255,255,.08)");
   rounded(g,left,y,280*Math.max(0,v/max)*ctx.e,12,6,ctx.a);
   label(g,String(v),left,y-7,13,"#fff","700");
  });
 }else{label(g,"ADD VERIFIED VALUES",x0+w+gap+24,top+132,17,"#f4bd70","700");}
 const lastX=x0+2*(w+gap)+24;
 ["SOURCE","PERIOD","UNIT"].forEach((v,i)=>{
  g.fillStyle=i===1?ctx.a:"rgba(255,255,255,.18)";g.beginPath();g.arc(lastX+10,top+78+i*55,8,0,Math.PI*2);g.fill();
  label(g,v,lastX+30,top+83+i*55,15,"#e5edf7","700");
 });
 label(g,"DATA STORY · SCALE MUST STAY HONEST",90,590,15,"#9eacbf","600");
}
function drawDiagram(g,ctx){
 const names=["QUESTION","MECHANISM","RESULT","PAYOFF"],x=[155,470,785,1100],y=410;
 for(let i=0;i<3;i++)arrow(g,x[i]+100,y,x[i+1]-100,y,"rgba(112,226,215,"+(0.25+0.75*ctx.e)+")");
 names.forEach((name,i)=>{
  const yy=y+(i%2?100:-95),xx=x[i];
  rounded(g,xx-105,yy-46,210,92,14,i===2?"rgba(112,226,215,.18)":"rgba(255,255,255,.055)",i===2?ctx.a:"rgba(255,255,255,.2)");
  g.beginPath();g.arc(xx,yy-63,14,0,Math.PI*2);g.fillStyle=ctx.a;g.fill();
  label(g,String(i+1),xx-4,yy-58,13,"#102027","800");label(g,name,xx-70,yy+8,15,"#f3f6fb","800");
 });
 label(g,String(ctx.s.visualSubject||ctx.s.headline||"EXPLAINER SYSTEM").toUpperCase().slice(0,48),150,585,18,ctx.a,"800");
}
function drawIllustration(g,ctx){
 const subject=String(ctx.s.visualSubject||ctx.s.headline||"object").toLowerCase(),cx=440,cy=435;
 g.save();g.translate(cx,cy);g.scale(.78+.22*ctx.e,.78+.22*ctx.e);g.lineWidth=16;g.lineCap="round";g.lineJoin="round";
 if(/joint|knee|elbow|shoulder|hip|bone/.test(subject)){
  g.strokeStyle="#d8e4ed";g.lineWidth=23;
  g.beginPath();g.moveTo(-15,-205);g.lineTo(-15,-60);g.stroke();g.beginPath();g.arc(-15,-205,29,0,Math.PI*2);g.fillStyle="#d8e4ed";g.fill();
  g.beginPath();g.moveTo(15,60);g.lineTo(15,205);g.stroke();g.beginPath();g.arc(15,205,29,0,Math.PI*2);g.fill();
  g.strokeStyle=ctx.a;g.lineWidth=25;g.beginPath();g.moveTo(-8,-48);g.bezierCurveTo(-78,-10,-65,28,0,45);g.bezierCurveTo(65,28,78,-10,8,-48);g.stroke();
  label(g,"BONE",80,-145,15,"#fff","700");arrow(g,70,-150,15,-166,ctx.a);
  label(g,"JOINT",85,78,15,"#fff","700");arrow(g,80,70,32,30,ctx.a);
 }else if(/heart/.test(subject)){
  g.scale(1.2,1.2);g.fillStyle="#e77e8a";g.beginPath();g.moveTo(0,120);g.bezierCurveTo(-160,5,-125,-110,-25,-58);g.bezierCurveTo(68,-135,166,-18,0,120);g.fill();
  g.strokeStyle="#f6bd70";g.lineWidth=8;g.beginPath();g.moveTo(0,-70);g.lineTo(0,75);g.stroke();
 }else if(/brain/.test(subject)){
  g.fillStyle="#d7aaa9";for(let i=0;i<7;i++){g.beginPath();g.arc(-75+(i%4)*47,-45+Math.floor(i/4)*75,43,0,Math.PI*2);g.fill();}
  g.strokeStyle=ctx.a;g.lineWidth=8;g.beginPath();g.moveTo(0,-112);g.lineTo(0,115);g.stroke();
 }else if(/cell/.test(subject)){
  g.strokeStyle="#d5e9e4";g.lineWidth=12;g.beginPath();g.ellipse(0,0,170,125,0,0,Math.PI*2);g.stroke();
  g.fillStyle="rgba(112,226,215,.25)";g.beginPath();g.arc(32,-8,56,0,Math.PI*2);g.fill();
  g.fillStyle=ctx.a;g.beginPath();g.arc(32,-8,22,0,Math.PI*2);g.fill();
  for(let i=0;i<5;i++){g.beginPath();g.ellipse(-100+i*48,45-Math.abs(i-2)*25,16,8,i*.3,0,Math.PI*2);g.fillStyle="#eab76f";g.fill();}
 }else{
  g.strokeStyle="#dce5ee";g.lineWidth=22;g.beginPath();g.moveTo(-135,-90);g.lineTo(135,-90);g.lineTo(135,90);g.lineTo(-135,90);g.closePath();g.stroke();
  g.strokeStyle=ctx.a;g.lineWidth=7;g.beginPath();g.arc(0,0,62,0,Math.PI*2);g.moveTo(-80,0);g.lineTo(80,0);g.moveTo(0,-80);g.lineTo(0,80);g.stroke();
 }
 g.restore();
 rounded(g,730,320,405,225,16,"rgba(255,255,255,.055)","rgba(255,255,255,.14)");
 label(g,String(ctx.s.visualSubject||"SUBJECT").toUpperCase().slice(0,28),765,380,21,ctx.a,"800");
 label(g,"STRUCTURE",765,440,15,"#9eacbf","700");label(g,"FUNCTION",940,440,15,"#9eacbf","700");
 label(g,"ILLUSTRATIVE 2D MODEL",765,493,18,"#fff","700");label(g,"VERIFY SOURCE",765,520,12,"#aebbd0","600");
 label(g,"ORIGINAL VECTOR EXPLAINER PLATE",86,615,14,"#a7b5c8","600");
}
function drawKinetic(g,ctx){
 const words=String(ctx.s.headline||"ONE IDEA CHANGES EVERYTHING").toUpperCase().split(/\s+/).slice(0,8);
 words.forEach((word,i)=>{
  const x=95+(i%3)*375,y=350+Math.floor(i/3)*95+(1-ctx.e)*45*(i%2?1:-1);
  label(g,word,x,y,52,i===Math.min(words.length-1,Math.floor(ctx.e*words.length))?ctx.a:"#f2f5fa","900");
 });
 label(g,"ENTER → EMPHASIZE → HOLD",95,605,14,"#a7b5c8","700");
}

function drawCaseboard(g,ctx){
 const {w,h,e,s}=ctx,red="#c94b4b",paper="#e6ddc8",muted="#a9a18f";
 const cards=[
  {x:95,y:255,w:255,h:235,k:"PHOTO EVIDENCE",sub:"SUPPLIED / LICENSED IMAGE",kind:"photo"},
  {x:505,y:230,w:270,h:245,k:"DOCUMENT",sub:"VERIFIED SOURCE MATERIAL",kind:"doc"},
  {x:920,y:270,w:260,h:225,k:"LOCATION / MAP",sub:"CONFIRMED GEOGRAPHY",kind:"map"}
 ];
 // Draw investigation strings behind the evidence cards.
 g.save();g.globalAlpha=.25+.75*e;g.strokeStyle=red;g.lineWidth=3;g.setLineDash([10,7]);
 const links=[[[350,370],[505,340]],[[775,360],[920,390]],[[220,490],[1030,495]]];
 links.forEach((l,i)=>{g.beginPath();g.moveTo(l[0][0],l[0][1]);g.bezierCurveTo(l[0][0]+70, l[0][1]+(i===2?65:-45),l[1][0]-70,l[1][1]+(i===2?-45:55),l[1][0],l[1][1]);g.stroke();});
 g.setLineDash([]);g.restore();
 cards.forEach((c,i)=>{
  g.save();g.translate(0,(1-e)*24*(i%2?1:-1));
  g.fillStyle="rgba(0,0,0,.38)";g.fillRect(c.x+7,c.y+9,c.w,c.h);
  g.fillStyle=paper;g.fillRect(c.x,c.y,c.w,c.h);
  g.strokeStyle="#b8ad97";g.lineWidth=2;g.strokeRect(c.x,c.y,c.w,c.h);
  g.fillStyle="#292723";g.font="800 15px Arial";g.fillText(c.k,c.x+15,c.y+27);
  g.fillStyle="#6d665b";g.font="10px Arial";g.fillText(c.sub,c.x+15,c.y+44);
  const px=c.x+15,py=c.y+58,pw=c.w-30,ph=c.h-88;
  const assetData=Array.isArray(s.caseImages)?s.caseImages[i]:null;
  let asset=null;
  if(assetData){
   window.__voxCaseboardCache=window.__voxCaseboardCache||{};
   asset=window.__voxCaseboardCache[assetData];
   if(!asset){asset=new Image();window.__voxCaseboardCache[assetData]=asset;asset.onload=()=>window.ForgeVOX?.redraw?.();asset.src=assetData;}
  }
  if(asset&&asset.complete&&asset.naturalWidth){
   g.save();g.beginPath();g.rect(px,py,pw,ph);g.clip();
   const scale=Math.max(pw/asset.naturalWidth,ph/asset.naturalHeight),dw=asset.naturalWidth*scale,dh=asset.naturalHeight*scale;
   g.drawImage(asset,px+(pw-dw)/2,py+(ph-dh)/2,dw,dh);g.restore();
   g.fillStyle="rgba(0,0,0,.62)";g.fillRect(px,py+ph-24,pw,24);
   g.fillStyle="#fff";g.font="10px Arial";g.fillText("USER-SUPPLIED ASSET · VERIFY SOURCE",px+7,py+ph-8);
   g.strokeStyle=red;g.lineWidth=2;g.strokeRect(px,py,pw,ph);
  }else if(c.kind==="photo"){
   g.fillStyle="#353b3b";g.fillRect(px,py,pw,ph);
   g.fillStyle="#77766c";g.beginPath();g.arc(px+pw*.52,py+ph*.35,24,0,Math.PI*2);g.fill();
   g.fillStyle="#555a57";g.beginPath();g.ellipse(px+pw*.52,py+ph*.88,58,55,0,Math.PI,Math.PI*2);g.fill();
   g.strokeStyle=red;g.lineWidth=2;g.beginPath();g.arc(px+pw*.52,py+ph*.35,34,0,Math.PI*2);g.stroke();
   g.fillStyle=paper;g.font="10px Arial";g.fillText("UPLOAD VERIFIED IMAGE",px+5,py+ph-8);
  }else if(c.kind==="doc"){
   g.fillStyle="#f4eedf";g.fillRect(px,py,pw,ph);
   for(let j=0;j<6;j++){g.fillStyle=j===1?"#8f3f3c":"#b5ad9e";g.fillRect(px+12,py+13+j*20,pw-(j%2?42:24),j===1?7:3);}
   g.fillStyle="#9b3737";g.fillRect(px+pw-76,py+ph-35,60,17);
   g.fillStyle="#fff";g.font="9px Arial";g.fillText("SOURCE",px+pw-67,py+ph-23);
  }else{
   g.fillStyle="#d7d1c2";g.fillRect(px,py,pw,ph);
   g.strokeStyle="#aaa18e";g.lineWidth=1;
   for(let j=0;j<5;j++){g.beginPath();g.moveTo(px+8,py+18+j*22);g.lineTo(px+pw-8,py+18+j*22);g.stroke();}
   g.beginPath();g.moveTo(px+18,py+ph-12);g.lineTo(px+pw*.38,py+25);g.lineTo(px+pw*.68,py+ph*.55);g.lineTo(px+pw-18,py+32);g.stroke();
   g.fillStyle=red;g.beginPath();g.arc(px+pw*.68,py+ph*.55,7,0,Math.PI*2);g.fill();
  }
  g.restore();
 });
 // Pins and the central case label.
 [[350,370],[505,340],[775,360],[920,390],[220,490],[1030,495]].forEach(([x,y],i)=>{
  g.fillStyle=red;g.beginPath();g.arc(x,y,7+2*e,0,Math.PI*2);g.fill();
  g.strokeStyle="#f2c7b9";g.lineWidth=2;g.beginPath();g.arc(x,y,12+2*e,0,Math.PI*2);g.stroke();
 });
 g.fillStyle=red;g.fillRect(95,525,6,45);
 g.fillStyle="#e8e1d2";g.font="800 19px 'Arial Narrow',Arial,sans-serif";
 g.fillText(String(s.metricLabel||"CASE FILE").toUpperCase().slice(0,42),115,545);
 g.fillStyle=muted;g.font="12px monospace";g.fillText("EVIDENCE LINKS · VERIFY EVERY CONNECTION",115,568);
 g.fillStyle="#d0c8b8";g.font="11px monospace";g.fillText("SOURCE: "+String(s.source||"ADD VERIFIED SOURCE").toUpperCase().slice(0,70),95,600);
}

window.ForgeVOXVisuals={
 draw:(type,g,ctx)=>{
  g.save();
  if(type==="infographic")drawInfographic(g,ctx);
  else if(type==="diagram")drawDiagram(g,ctx);
  else if(type==="illustration")drawIllustration(g,ctx);
  else if(type==="kinetic")drawKinetic(g,ctx);
  else if(type==="caseboard")drawCaseboard(g,ctx);
  g.restore();
 }
};
})();
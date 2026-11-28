(() => {
"use strict";
const KEY="forge-game-director-v1";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const defaults={hook:"",playerFantasy:"",signatureMechanic:"",emotion:"",difficulty:"adaptive",enemyBehavior:"tactical",worldReactivity:"high",cinematic:"high",notes:""};
let state={...defaults};
try{state={...defaults,...JSON.parse(localStorage.getItem(KEY)||"{}")}}catch{}
let lastPlan=null;
function getProject(){const p={};document.querySelectorAll("#forgeFeatureModal [data-field]").forEach(x=>p[x.dataset.field]=x.value);return p}
function directorMarkup(){return `
<section class="gps-pane" data-pane="director" hidden>
 <div class="gps-director-intro"><b>AI GAME DIRECTOR</b><span>حوّل الفكرة إلى خطة إخراج وإنتاج قابلة للتنفيذ</span></div>
 <div class="gps-grid">
  <label>خطّاف اللعبة / ما الذي يجعلها مثيرة؟<textarea data-director="hook" rows="2" placeholder="سر غامض، تهديد، هدف غير متوقع..."></textarea></label>
  <label>خيال اللاعب / الدور الذي يعيشه<textarea data-director="playerFantasy" rows="2" placeholder="أشعر أنني مستكشف، ناجٍ، قائد..."></textarea></label>
  <label>الميكانيكية المميزة<textarea data-director="signatureMechanic" rows="2" placeholder="قدرة أو نظام لعب يميز اللعبة..."></textarea></label>
  <label>الشعور المطلوب<textarea data-director="emotion" rows="2" placeholder="توتر، فضول، انتصار، دهشة..."></textarea></label>
  <label>منحنى الصعوبة<select data-director="difficulty"><option value="adaptive">متكيف مع أداء اللاعب</option><option value="steady">تصاعد تدريجي</option><option value="hard">صعب وتنافسي</option><option value="relaxed">هادئ ومريح</option></select></label>
  <label>سلوك الأعداء<select data-director="enemyBehavior"><option value="tactical">تكتيكي ومتعاون</option><option value="hunter">مطاردة وضغط</option><option value="boss">أنماط زعماء متغيرة</option><option value="none">لا يوجد أعداء</option></select></label>
  <label>تفاعل العالم<select data-director="worldReactivity"><option value="high">مرتفع</option><option value="medium">متوسط</option><option value="low">محدود</option></select></label>
  <label>الإخراج السينمائي<select data-director="cinematic"><option value="high">سينمائي مكثف</option><option value="medium">متوازن مع اللعب</option><option value="low">Gameplay أولًا</option></select></label>
 </div>
 <label class="gps-wide">ملاحظات المخرج<textarea data-director="notes" rows="2" placeholder="قيود، مراجع عامة، أفكار إضافية..."></textarea></label>
 <div class="gps-actions"><button class="feature-btn" id="gpsDirectorGenerate">إنشاء خطة المخرج</button><button class="feature-btn secondary" id="gpsDirectorCopy">نسخ حزمة التنفيذ إلى Claude</button><button class="feature-btn secondary" id="gpsDirectorExport">تصدير الخطة JSON</button></div>
 <pre class="gps-output" id="gpsDirectorOutput">أدخل فكرة اللعبة ثم أنشئ خطة المخرج.</pre>
 <p class="gps-desc">هذه خطة إنتاج مولّدة من بيانات المشروع وليست ادعاءً بأن محرك Godot أو Unity أنشأ اللعبة أو شغّلها.</p>
</section>
<section class="gps-pane" data-pane="quality" hidden>
 <div class="gps-director-intro"><b>FORGE GAME QUALITY ENGINE</b><span>تقييم جاهزية المواصفات قبل الإنتاج والتسليم</span></div>
 <div id="gpsQualityScore" class="gps-quality-score"></div>
 <div id="gpsQualityChecks" class="gps-quality-checks"></div>
 <div class="gps-actions"><button class="feature-btn" id="gpsQualityRefresh">إعادة التقييم</button><button class="feature-btn secondary" id="gpsQualityExport">تصدير تقرير الجودة</button></div>
 <p class="gps-desc">التقييم الحالي ساكن ويعتمد على اكتمال المواصفات. لا يثبت FPS أو خلو اللعبة من الأخطاء أو نجاح Build؛ تلك تحتاج تشغيل اللعبة واختبارات المحرك.</p>
</section>`}
function buildPlan(){
 const p=getProject();const name=p.name||"Untitled Game";const engine=p.engine||"Godot 2D";
 const difficulty={adaptive:"ارفع أو اخفض التحدي وفق مؤشرات أداء اللاعب دون غش أو قفزات مفاجئة.",steady:"زد التعقيد تدريجيًا مع تعليم كل مهارة قبل اختبارها.",hard:"تحديات دقيقة وعادلة، مع فرص تعلم واضحة وإعادة محاولة سريعة.",relaxed:"ضغط منخفض، عقوبات محدودة، ومسارات اختيارية."}[state.difficulty];
 const enemy={tactical:"استخدم حالات رصد وتواصل وتمركز وتطويق وانسحاب، مع حدود واضحة للإدراك.",hunter:"استخدم بحثًا ثم مطاردة ثم فقدان أثر ثم إعادة بحث، مع فواصل تمنع الضغط غير العادل.",boss:"صمم مراحل قتال مقروءة بإشارات مسبقة ونقاط ضعف وتغيرات سلوكية.",none:"لا تنشئ أعداء؛ ركز على البيئة والتحديات والأنظمة البديلة."}[state.enemyBehavior];
 return {schema:"forge.game-director.v1",project:{name,engine,genre:p.genre||"Original",platform:p.platform||"PC",concept:p.concept||""},creativeDirection:{hook:state.hook,playerFantasy:state.playerFantasy,signatureMechanic:state.signatureMechanic,targetEmotion:state.emotion,artDirection:p.art||"Original stylized",camera:p.camera||"Adaptive"},directorDecisions:{difficulty:state.difficulty,difficultyPlan:difficulty,enemyBehavior:state.enemyBehavior,enemyPlan:enemy,worldReactivity:state.worldReactivity,cinematicIntensity:state.cinematic},productionPlan:[
 {phase:"01 · Pre-production",tasks:["صياغة Core Loop في 30–60 ثانية لعب","تحديد أعمدة المتعة والتميّز","كتابة Game Design Document ومخطط التحكم","تحديد النطاق وVertical Slice قابل للقياس"]},
 {phase:"02 · Playable foundation",tasks:["إنشاء مشهد تشغيل وبنية ملفات أصلية للمحرك","تنفيذ حركة اللاعب والتحكم والكاميرا","تنفيذ حلقة اللعب الأساسية وحالات الفوز والخسارة","إضافة حفظ وإعدادات وصوت أساسي"]},
 {phase:"03 · Content & direction",tasks:["إنتاج أصول أصلية أو مرخصة فقط","تنفيذ الشخصيات والأنيميشن والـ VFX","بناء المراحل والإيقاع ونقاط التوجيه","إضافة ذكاء الأعداء وتفاعل العالم حسب التصميم"]},
 {phase:"04 · Polish & validation",tasks:["ضبط الإضاءة والصوت والاهتزاز والتغذية الراجعة","تحسين UI/UX وإمكانية الوصول","اختبار الأداء والأجهزة المستهدفة","إصلاح العيوب وإعادة اختبارات الانحدار"]},
 {phase:"05 · Release",tasks:["إنشاء Builds للمنصات المطلوبة","تشغيل Smoke Tests على كل Build","التحقق من الحفظ والتحكم والتوافق","تجهيز صفحة الإصدار وملاحظات النسخة"]}],
 sceneDirection:{camera:"ابدأ بلقطة تأسيسية قصيرة ثم انتقل إلى كاميرا اللعب؛ لا تحجب الرؤية أو التحكم.",pacing:"بدّل بين التعلم والتحدي والمكافأة وفترات التنفس.",audio:"اربط طبقات الصوت بحالة اللعب، واجعل المؤثرات المهمة قابلة للتمييز.",accessibility:"وفر بدائل بصرية وصوتية وخيارات حساسية وتحكم قابلة للتخصيص."},
 qaGates:["Core loop قابل للعب من البداية للنهاية","كل ميكانيكية لها حالة نجاح وفشل واضحة","لا توجد أصول مفقودة أو حقوق غير واضحة","التحكم يعمل على كل منصة مستهدفة","الحفظ والاستعادة مجربان","الأداء مقاس على أجهزة مستهدفة","لا توجد أخطاء حظرية في سجل المحرك","تم تشغيل Build النهائي واختباره فعليًا"],
 constraints:["لا تستخدم أصولًا أو شخصيات محمية دون ترخيص","لا تدّعِ تنفيذ أو اختبار لم يحدث","لا تستخدم خدمات مدفوعة أو تنشر دون موافقة","لا تعِد كتابة ملفات المشروع دون فحصها أولًا"],notes:state.notes,createdAt:new Date().toISOString()};
}
function quality(){
 const p=getProject();const checks=[
 ["فكرة اللعبة",!!(p.concept||"").trim(),"اكتب وصفًا واضحًا للفكرة والتحدي."],
 ["هوية اللعبة",!!(state.hook||"").trim(),"حدد سببًا يجعل اللاعب يريد التجربة."],
 ["خيال اللاعب",!!(state.playerFantasy||"").trim(),"حدد الدور والشعور الذي يعيشه اللاعب."],
 ["ميكانيكية مميزة",!!(state.signatureMechanic||"").trim(),"أضف ميكانيكية واضحة تميز اللعبة."],
 ["حلقة اللعب",!!(p.coreLoop||"").trim(),"صغ تسلسل اللعب والتقدم والمكافأة."],
 ["الكاميرا",!!(p.camera||"").trim(),"حدد منظور الكاميرا وسلوكها."],
 ["اتجاه فني",!!(p.art||"").trim(),"حدد أسلوبًا بصريًا متماسكًا."],
 ["المنصة والمحرك",!!(p.engine&&p.platform),"حدد محركًا ومنصة مستهدفة."],
 ["UI/UX",document.querySelectorAll("#forgeFeatureModal [data-ux]:checked").length>=6,"فعّل ستة معايير UI/UX على الأقل."],
 ["التحكم",!!(p.controls||"").trim(),"حدد الإدخال لكل منصة."],
 ["الجمهور",!!(p.audience||"").trim(),"حدد الجمهور المستهدف."],
 ["ملاحظات الاختبار",!!(p.notes||"").trim(),"أضف قيود الإنتاج ومخاطر الاختبار."]
 ];
 const passed=checks.filter(x=>x[1]).length;const score=Math.round(passed/checks.length*100);
 return {schema:"forge.game-quality-report.v1",score,passed,total:checks.length,level:score>=90?"مواصفات قوية":score>=70?"جاهزة للتطوير الأولي":score>=45?"تحتاج استكمالًا":"فكرة أولية",checks:checks.map(([name,ok,advice])=>({name,status:ok?"pass":"needs-work",advice})),runtimeValidation:{status:"not-run",note:"لا توجد نتائج Runtime أو Performance أو Build ضمن هذا التقييم."},createdAt:new Date().toISOString()};
}
function renderQuality(){const q=quality();$("gpsQualityScore").innerHTML='<div><strong>'+q.score+'%</strong><span>اكتمال المواصفات · '+q.level+'</span></div><div class="gps-quality-meter"><i style="width:'+q.score+'%"></i></div><small>'+q.passed+' من '+q.total+' معيارًا مكتملًا</small>';$("gpsQualityChecks").innerHTML=q.checks.map(c=>'<div class="gps-quality-row"><b class="'+c.status+'">'+(c.status==="pass"?"✓":"!")+' '+esc(c.name)+'</b><span>'+esc(c.advice)+'</span></div>').join("");return q}
function init(root){
 const tabs=root.querySelector(".gps-tabs"),actions=root.querySelector(".gps-actions");if(!tabs||!actions||root.querySelector('[data-tab="director"]'))return;
 tabs.insertAdjacentHTML("beforeend",'<button data-tab="director">AI Director</button><button data-tab="quality">Quality Engine</button>');
 actions.insertAdjacentHTML("beforebegin",directorMarkup());
 root.querySelectorAll("[data-director]").forEach(el=>{el.value=state[el.dataset.director]??"";el.addEventListener("input",()=>{state[el.dataset.director]=el.value;try{localStorage.setItem(KEY,JSON.stringify(state))}catch{}})});
 const open=tab=>{tabs.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x.dataset.tab===tab));root.querySelectorAll("[data-pane]").forEach(x=>x.hidden=x.dataset.pane!==tab);if(tab==="quality")renderQuality()};
 tabs.querySelector('[data-tab="director"]').onclick=()=>open("director");tabs.querySelector('[data-tab="quality"]').onclick=()=>open("quality");
 $("gpsDirectorGenerate").onclick=()=>{lastPlan=buildPlan();$("gpsDirectorOutput").textContent=JSON.stringify(lastPlan,null,2)};
 $("gpsDirectorCopy").onclick=async()=>{const plan=lastPlan||buildPlan();const prompt="أنت Game Director وSenior Technical Lead. افحص المستودع والمحرك قبل التعديل، ثم نفّذ الخطة تدريجيًا على الملفات الموجودة دون حذف أو إعادة كتابة غير لازمة. أنشئ أصولًا أصلية أو مرخصة فقط. نفّذ اختبارات المحرك المتاحة وسجل النتائج الحقيقية، ولا تدّعِ Build أو Runtime لم يحدث. لا تستخدم خدمات مدفوعة ولا تنشر دون موافقة منفصلة.\n\n"+JSON.stringify(plan,null,2);try{await navigator.clipboard.writeText(prompt);$("gpsDirectorOutput").textContent="تم نسخ حزمة التنفيذ إلى الحافظة."}catch{$("gpsDirectorOutput").textContent=prompt}};
 $("gpsDirectorExport").onclick=()=>{const data=JSON.stringify(lastPlan||buildPlan(),null,2);const a=document.createElement("a"),u=URL.createObjectURL(new Blob([data],{type:"application/json"}));a.href=u;a.download="forge-game-director-plan.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),30000)};
 $("gpsQualityRefresh").onclick=renderQuality;$("gpsQualityExport").onclick=()=>{const data=JSON.stringify(renderQuality(),null,2),a=document.createElement("a"),u=URL.createObjectURL(new Blob([data],{type:"application/json"}));a.href=u;a.download="forge-game-quality-report.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),30000)};
 root.querySelectorAll("[data-field],[data-ux]").forEach(el=>{el.addEventListener("input",()=>{if(!root.querySelector('[data-pane="quality"]').hidden)renderQuality()});el.addEventListener("change",()=>{if(!root.querySelector('[data-pane="quality"]').hidden)renderQuality()})});
}
const original=window.ForgeGameStudioPro?.render;
if(typeof original==="function"){window.ForgeGameStudioPro.render=function(root){original(root);init(root)}}else{document.addEventListener("DOMContentLoaded",()=>{const root=document.querySelector(".gps-shell")?.parentElement;if(root)init(root)})}
})();
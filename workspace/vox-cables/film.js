const W=1920,H=1080,cv=document.getElementById('c'),x=cv.getContext('2d',{willReadFrequently:true});
const INK='#151515',PAPER='#f1ecdf',YEL='#ffd21f',RED='#e4412f',DEEP='#08192b',TEAL='#36d6c3',WHITE='#fbf8f0';
const cl=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t;
const eo=t=>1-Math.pow(1-cl(t),3),eio=t=>{t=cl(t);return t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2};
const back=t=>{t=cl(t);return 1+2.7*Math.pow(t-1,3)+1.7*Math.pow(t-1,2)};
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const norm=s=>s.replace(/[\u064B-\u0652]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي');
const SC=TL.scenes;
function at(i,sub,fb){const s=SC[i],w=s.words.find(w=>norm(w.w).includes(norm(sub)));return w?w.t:fb*s.dur}

// textures
function texture(dark){const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d'),r=rng(dark?7:3);
 for(let i=0;i<26000;i++){const v=r();g.fillStyle=dark?`rgba(255,255,255,${v*.05})`:`rgba(60,45,20,${v*.09})`;g.fillRect(r()*W,r()*H,1+r()*2,1+r()*2)}
 for(let i=0;i<500;i++){g.strokeStyle=dark?'rgba(255,255,255,.03)':'rgba(80,60,30,.07)';g.beginPath();const a=r()*W,b=r()*H;g.moveTo(a,b);g.lineTo(a+r()*30-15,b+r()*30-15);g.stroke()}
 const v=g.createRadialGradient(W/2,H/2,500,W/2,H/2,1200);v.addColorStop(0,'rgba(0,0,0,0)');v.addColorStop(1,dark?'rgba(0,0,0,.5)':'rgba(50,30,0,.22)');g.fillStyle=v;g.fillRect(0,0,W,H);return c}
const TX_L=texture(false),TX_D=texture(true);
function paper(col,dark){x.fillStyle=col;x.fillRect(0,0,W,H);x.drawImage(dark?TX_D:TX_L,0,0)}

function txt(s,px,py,size,o={}){x.save();x.globalAlpha*=cl(o.a??1);x.font=`${o.w||900} ${size}px Cairo`;x.textAlign=o.al||'center';x.textBaseline='middle';x.direction=o.dir||'rtl';
 if(o.stroke){x.lineWidth=o.sw||10;x.strokeStyle=o.stroke;x.lineJoin='round';x.strokeText(s,px,py)}x.fillStyle=o.c||INK;x.fillText(s,px,py);x.restore()}
function width(s,size,w=900){x.font=`${w} ${size}px Cairo`;return x.measureText(s).width}
function rr(a,b,w,h,r){x.beginPath();x.roundRect(a,b,w,h,r)}
function sticker(s,px,py,size,p,o={}){if(p<=0)return;const w=width(s,size)+size*1.1,h=size*1.75;x.save();x.translate(px,py);x.rotate(o.rot||0);const k=back(p);x.scale(k,k);x.globalAlpha=cl(p*3);
 x.shadowColor='rgba(0,0,0,.35)';x.shadowBlur=24;x.shadowOffsetY=12;x.fillStyle=o.bg||INK;rr(-w/2,-h/2,w,h,14);x.fill();x.shadowColor='transparent';txt(s,0,0,size,{c:o.fg||WHITE,dir:o.dir});x.restore()}
function hl(s,px,py,size,p,o={}){if(p<=0)return;const w=width(s,size)+size*.6,k=eo(p);x.save();x.translate(px,py);x.rotate(o.rot??-.012);
 x.fillStyle=o.bg||YEL;x.fillRect(w/2-w*k,-size*.62,w*k,size*1.3);txt(s,0,0,size,{c:o.fg||INK,a:cl(p*2.5),dir:o.dir});x.restore()}
function source(s,p,dark){if(p<=0)return;x.save();x.globalAlpha=cl(p);const w=width(s,26,700)+40;x.fillStyle=dark?'rgba(0,0,0,.55)':'rgba(255,255,255,.8)';rr(40,868,w,48,8);x.fill();txt(s,40+w/2,892,26,{w:700,c:dark?WHITE:INK});x.restore()}
function glowDot(a,b,r,col){x.save();x.shadowColor=col;x.shadowBlur=r*4;x.fillStyle=col;x.beginPath();x.arc(a,b,r,0,7);x.fill();x.fillStyle='#fff';x.beginPath();x.arc(a,b,r*.45,0,7);x.fill();x.restore()}

// maps
function proj(lon,lat,s){return d3.geoMercator().rotate([-lon,0]).center([0,lat]).scale(s).translate([W/2,H/2]).clipExtent([[-60,-60],[W+60,H+60]])}
function drawMap(p,fill,edge,egypt){const g=d3.geoPath(p,x);x.beginPath();g(LAND);x.fillStyle=fill;x.fill();x.lineWidth=1.6;x.strokeStyle=edge;x.stroke();
 if(egypt){x.beginPath();g(EGYPT);g({type:'Polygon',coordinates:[[[34,22],[35.6,23.1],[36.9,22],[34,22]]]});x.fillStyle=egypt;x.fill()}}
function dense(pts){const out=[];for(let i=0;i<pts.length-1;i++){const f=d3.geoInterpolate(pts[i],pts[i+1]),n=Math.max(2,Math.ceil(d3.geoDistance(pts[i],pts[i+1])*60));for(let j=0;j<n;j++)out.push(f(j/n))}out.push(pts[pts.length-1]);return out}
function route(p,d,prog,col,lw,o={}){if(prog<=0)return null;const n=Math.floor((d.length-1)*cl(prog))+1;x.save();x.strokeStyle=col;x.lineWidth=lw;x.lineCap='round';x.lineJoin='round';if(o.dash)x.setLineDash(o.dash);if(o.glow){x.shadowColor=col;x.shadowBlur=o.glow}
 x.beginPath();let prev=null,head=null;for(let i=0;i<n;i++){const q=p(d[i]);if(!prev||Math.abs(q[0]-prev[0])>W*.5)x.moveTo(q[0],q[1]);else x.lineTo(q[0],q[1]);prev=q;head=q}x.stroke();x.restore();return head}
function pulses(p,d,t,col,count,r){for(let i=0;i<count;i++){const q=p(d[Math.floor(((t*.22+i/count)%1)*(d.length-1))]);glowDot(q[0],q[1],r,col)}}
const EA_MED=dense([[5.4,43.3],[6.5,40.5],[7.8,38.8],[10.5,38.2],[11.7,37.45],[13,36.2],[15,35.3],[20,34.2],[25,33.2],[29.6,31.05]]);
const EA_LAND=dense([[29.6,31.05],[31.1,30.1],[32.65,29.11]]);
const EA_RED=dense([[32.65,29.11],[32.95,28.7],[33.45,28.1],[34.1,27.4],[35,26],[36.5,24],[38,21.2],[39.7,18],[41.7,15.2],[43.35,12.6],[45,12],[50,13],[53,13.6],[60,15.5],[66,18],[72.8,19]]);
const WORLD=[[[-73.9,40.5],[-60,39],[-40,44],[-20,49],[-6,50]],[[-52.8,47.6],[-30,52],[-10.4,51.9]],[[-80,25.8],[-70,24],[-55,14],[-34.8,-6],[-38.5,-13],[-43,-23]],
 [[-9.2,38.6],[-13,33],[-19,28],[-19,15],[-13,6],[-3,3.5],[4,4],[7,0],[11,-8],[11,-20],[17,-34]],[[43.35,12.6],[51.5,11.5],[50,2],[43,-6],[41.5,-12],[38,-22],[32,-30]],
 [[72.8,19],[73,8],[80.5,5.5],[95,6],[100,3.5],[103.8,1.3]],[[103.8,1.3],[108,7],[114,16],[121,21],[124,27],[132,31],[139.8,34.9]],[[139.8,34.9],[160,43],[180,46],[-160,47],[-135,43],[-124,40]],
 [[-118,34],[-140,28],[-158,21.3],[-175,0],[172,-20],[152,-34]],[[103.8,1.3],[106,-6],[105,-9],[110,-22],[115.7,-32]],[[-79.6,8.8],[-82,-3],[-78,-14],[-72,-33]]].map(dense);
WORLD.push(EA_MED,EA_LAND,EA_RED);

// ---------- props ----------
function stars(dy){const r=rng(11);for(let i=0;i<190;i++){const a=r()*W,b=r()*1000-dy,s=r()*2.2;x.fillStyle=`rgba(255,255,255,${.25+r()*.6})`;x.fillRect(a,b,s,s)}}
function phone(px,py,msg,p,sent){x.save();x.translate(px,py);const k=back(p);x.scale(k,k);x.shadowColor='rgba(0,0,0,.5)';x.shadowBlur=40;x.shadowOffsetY=20;x.fillStyle=INK;rr(-190,-360,380,720,56);x.fill();x.shadowColor='transparent';
 x.fillStyle=PAPER;rr(-170,-340,340,680,40);x.fill();x.fillStyle=INK;rr(-60,-328,120,28,14);x.fill();x.fillStyle='#ddd5c0';x.fillRect(-170,-285,340,90);txt('أحمد — برلين',0,-240,34);
 x.fillStyle=YEL;rr(-135,-90,290,130,30);x.fill();txt(msg,10,-38,34,{w:700});txt(sent?'✓✓ وصلت':'✓ بتتبعت',10,12,24,{w:700,c:'#555'});x.restore()}
function sea(camY,t){const top=1080-camY;const g=x.createLinearGradient(0,top,0,top+2000);g.addColorStop(0,'#1675a8');g.addColorStop(.35,'#0b4770');g.addColorStop(1,'#04111f');x.fillStyle=g;x.fillRect(0,Math.max(0,top),W,H);
 if(top>-20){x.fillStyle='#2b95c6';x.beginPath();x.moveTo(0,H);for(let a=0;a<=W;a+=20)x.lineTo(a,top+Math.sin(a*.012+t*2)*14);x.lineTo(W,H);x.lineTo(W,top+40);for(let a=W;a>=0;a-=20)x.lineTo(a,top+34+Math.sin(a*.01+t*1.6)*10);x.closePath();x.fill()}
 x.save();x.globalAlpha=.07;x.fillStyle='#bfefff';for(let i=0;i<6;i++){const a=i*360+Math.sin(t*.5+i)*60;x.beginPath();x.moveTo(a,top);x.lineTo(a+90,top);x.lineTo(a-160,top+1500);x.lineTo(a-420,top+1500);x.fill()}x.restore();
 const r=rng(5);for(let i=0;i<110;i++){const a=r()*W,b=top+r()*1900-((t*18*(.4+r()))%200);if(b>top+20){x.fillStyle='rgba(220,245,255,.28)';x.beginPath();x.arc(a,b,1+r()*3,0,7);x.fill()}}
 for(let i=0;i<7;i++){const sp=40+r()*60,dir=i%2?1:-1,a=((r()*2400+t*sp*dir)%2400+2400)%2400-240,b=top+350+r()*1100;x.save();x.translate(a,b);x.scale(dir,1);x.fillStyle='rgba(3,20,35,.55)';x.beginPath();x.ellipse(0,0,38,15,0,0,7);x.fill();x.beginPath();x.moveTo(-30,0);x.lineTo(-64,-18);x.lineTo(-64,18);x.fill();x.restore()}}
const cableY=a=>Math.sin(a*.004)*22+Math.sin(a*.011)*7;
function seabed(by,t,pcount){x.fillStyle='#241d18';x.beginPath();x.moveTo(0,H+400);for(let a=0;a<=W;a+=30)x.lineTo(a,by+40+cableY(a)+Math.sin(a*.03)*6);x.lineTo(W,H+400);x.fill();
 const r=rng(9);for(let i=0;i<240;i++){x.fillStyle=`rgba(180,150,110,${r()*.3})`;x.fillRect(r()*W,by+70+r()*260,3+r()*7,3)}
 x.save();x.lineCap='round';for(const[c,w]of[['#000',30],['#3b3f46',22],[YEL,5]]){x.strokeStyle=c;x.lineWidth=w;x.beginPath();for(let a=-20;a<=W+20;a+=20){const b=by+cableY(a)+18;a<0?x.moveTo(a,b):x.lineTo(a,b)}x.stroke()}x.restore();
 for(let i=0;i<pcount;i++){const a=((t*520+i*W/pcount)%(W+100))-50;glowDot(a,by+cableY(a)+18,9,TEAL)}}

// ---------- scenes: (t = local seconds) ----------
function s0(t,d){const sat=at(0,'للفضا',.6),dive=at(0,'قاع',.85)-.7;const k=eio((t-dive)/1.6),camY=k*1500;paper(DEEP,true);stars(camY*.6);
 if(k<1){x.save();x.translate(0,-camY);phone(560,540,'وصلت يا صاحبي؟',t/.5);hl('رسالتك رايحة فين؟',1330,330,76,(t-.35)/.5);
  const q=eo((t-sat+.5)/.7);if(q>0){x.save();x.translate(1340,590+Math.sin(t*3)*8);x.scale(q,q);x.fillStyle='#4a7fc1';x.fillRect(-170,-35,110,70);x.fillRect(60,-35,110,70);x.fillStyle='#d8d8d8';rr(-55,-50,110,100,12);x.fill();x.strokeStyle=DEEP;x.lineWidth=4;for(const a of[-133,-97,97,133]){x.beginPath();x.moveTo(a,-35);x.lineTo(a,35);x.stroke()}x.restore();
   route(p=>p,Array.from({length:40},(_,i)=>[lerp(760,1260,i/39),lerp(500,590,i/39)-Math.sin(i/39*3.14)*120]),(t-sat+.5)/.8,WHITE,5,{dash:[16,16]});
   const z=(t-sat-.15)/.25;if(z>0){x.save();x.translate(1340,590);const s=back(z);x.scale(s,s);x.strokeStyle=RED;x.lineWidth=28;x.lineCap='round';x.beginPath();x.moveTo(-90,-90);x.lineTo(90,90);x.moveTo(90,-90);x.lineTo(-90,90);x.stroke();x.restore()}}x.restore()}
 if(k>0){sea(camY*.9,t);seabed(2200-camY,t,t>dive+1.3?4:0);if(k<1){const a=lerp(700,1000,k),b=lerp(420,720,k);glowDot(a,b,18,YEL)}}
 sticker('تحت… في قاع البحر',960,250,66,(t-dive-.9)/.4,{bg:YEL,fg:INK})}
function s1(t,d){paper(YEL);const c=at(1,'تسعه',.08),sat=at(1,'اقمار',.85);const n=Math.round(99*eo((t-c)/1.6));
 x.save();x.translate(960,330);const k=back((t-c+.3)/.6);x.scale(k,k);txt('+'+n+'%',0,0,400,{dir:'ltr'});x.restore();
 hl('من بيانات الإنترنت بين الدول',960,595,68,(t-c-1)/.5,{bg:INK,fg:WHITE});
 const bar=(y,label,frac,col,val,p)=>{if(p<=0)return;txt(label,1700,y,40,{al:'right'});x.fillStyle='rgba(0,0,0,.1)';x.fillRect(330,y-26,900,52);const w=900*frac*eo(p/1.2);x.fillStyle=col;x.fillRect(1230-w,y-26,w,52);txt(val,240,y,44,{c:col,a:cl(p-.5),dir:'ltr'})};
 bar(728,'كابلات تحت المية',.99,INK,'>99%',(t-c-1.6));bar(818,'أقمار صناعية وغيرها',.012,RED,'<1%',(t-sat+.3)*1.5);source('المصدر: الاتحاد الدولي للاتصالات (ITU)',(t-1)*2)}
function s2(t,d){paper('#e9e2d0');const p=proj(20,18,300);x.fillStyle='rgba(30,110,160,.24)';x.fillRect(0,0,W,H);drawMap(p,'#f6f1e3','#3a352c');
 WORLD.forEach((r,i)=>{route(p,r,(t-.1-i*.17)/2,INK,6);route(p,r,(t-.1-i*.17)/2,RED,3.5)});if(t>2.5)WORLD.forEach((r,i)=>pulses(p,r,t+i*.7,RED,1,5));
 sticker('+600 كابل — شغال أو تحت الإنشاء',1340,110,50,(t-at(2,'ستميه',.1))/.4);sticker('+1.5 مليون كم في الخدمة',520,110,50,(t-at(2,'مليون',.5))/.4,{bg:YEL,fg:INK});
 const y=at(2,'يلف',.72),q=(t-y)/.4;if(q>0){x.save();x.translate(330,640);const k=back(q);x.scale(k,k);x.fillStyle=INK;x.beginPath();x.arc(0,0,215,0,7);x.fill();x.fillStyle='#1b6f9e';x.beginPath();x.arc(0,-25,100,0,7);x.fill();x.strokeStyle='rgba(255,255,255,.5)';x.lineWidth=2;for(const a of[30,65]){x.beginPath();x.ellipse(0,-25,a,100,0,0,7);x.stroke()}x.beginPath();x.moveTo(-100,-25);x.lineTo(100,-25);x.stroke();
  x.save();x.translate(0,-25);x.rotate(-.35);x.strokeStyle=YEL;x.lineWidth=5;const nb=Math.floor(cl((t-y)/2.2)*13);for(let i=0;i<nb;i++){const dy=(i-6)*14,rx=Math.sqrt(Math.max(400,10000-dy*dy))+9;x.beginPath();x.ellipse(0,dy,rx,17,0,0,3.1416);x.stroke()}x.restore();
  txt('×'+Math.round(35*eo((t-y)/1.8))+'+',0,135,72,{c:YEL,dir:'ltr'});x.restore()}
 source('المصدر: TeleGeography 2026 · المسارات توضيحية',(t-1)*2)}
function s3(t,d){paper(DEEP,true);const hose=at(3,'خرطوم',.25),lay=at(3,'طبقات',.45),gl=at(3,'زجاج',.6),light=at(3,'نور',.9);const m=eio((t-gl-.2)/.8);
 x.save();x.globalAlpha=1-m;const cx=640-m*300,cy=500,z=back(t/.7);x.translate(cx,cy);x.scale(z,z);
 const ring=(r,c)=>{x.fillStyle=c;x.beginPath();x.arc(0,0,r,0,7);x.fill()};x.shadowColor='rgba(0,0,0,.5)';x.shadowBlur=50;ring(320,'#20242a');x.shadowColor='transparent';ring(272,'#5b626d');for(let i=0;i<22;i++){const a=i/22*6.283+t*.15;x.save();x.translate(Math.cos(a)*232,Math.sin(a)*232);ring(32,'#aeb6c2');ring(12,'#d9dee6');x.restore()}ring(196,'#c87533');ring(150,'#eadfc4');
 ['#e4412f','#ffd21f','#36d6c3','#4a7fc1','#7ac74f','#f08a24','#9b59b6','#fff'].forEach((c,i)=>{const a=i/8*6.283-t*.4;x.save();x.translate(Math.cos(a)*78,Math.sin(a)*78);x.shadowColor=c;x.shadowBlur=t>gl?30:6;ring(24,c);x.restore()});x.restore();
 x.save();x.globalAlpha=1-m;[['غلاف خارجي بلاستيك',300,255],['أسلاك صلب للحماية',232,385],['طبقة نحاس',174,515],['ألياف زجاج',80,645]].forEach(([s,r,y],i)=>{const p=(t-lay-i*.32)/.4;if(p<=0)return;x.strokeStyle=YEL;x.lineWidth=4;x.beginPath();x.moveTo(640+r*.72,500+(y-500)*.6);x.lineTo(1160,y);x.lineTo(lerp(1160,1220,eo(p)),y);x.stroke();glowDot(640+r*.72,500+(y-500)*.6,7,YEL);txt(s,1760,y,52,{c:WHITE,al:'right',a:eo(p)})});x.restore();
 if(t<lay-.1){sticker('قطره حوالي 20 مم',1420,420,70,(t-hose)/.4,{bg:YEL,fg:INK});txt('زي خرطوم الجنينة',1420,560,56,{c:WHITE,a:(t-hose-.3)*3})}
 if(m>0){x.save();x.globalAlpha=m;for(let i=0;i<7;i++){const y=250+i*95;x.strokeStyle='rgba(150,220,255,.22)';x.lineWidth=38;x.beginPath();x.moveTo(0,y);x.bezierCurveTo(600,y-70,1300,y+80,W,y);x.stroke();x.strokeStyle='rgba(220,250,255,.5)';x.lineWidth=2;x.stroke();
   const col=[TEAL,YEL,'#ff6b5b','#6db3ff','#a5f27a',TEAL,YEL][i];for(let j=0;j<4;j++){const u=((t*(.45+i*.06)+j/4+i*.13)%1),v=1-u,bx=3*v*v*u*600+3*v*u*u*1300+u*u*u*W,by=v*v*v*y+3*v*v*u*(y-70)+3*v*u*u*(y+80)+u*u*u*y;glowDot(bx,by,11,col)}}x.restore();hl('البيانات = نبضات نور',960,130,80,(t-gl-1.1)/.5)}
 source('رسم توضيحي للقطاع · القطر: APNIC',(t-hose)*2,true)}
function s4(t,d){paper('#d9c49a');const msg=at(4,'رساله',.4),h=at(4,'ستاشر',.85);const p=proj(-31,50-t*.04,1150+t*6);drawMap(p,'#b89c6a','#4a3a1f');
 const r=dense([[-10.35,51.93],[-20,53],[-35,52],[-45,50],[-53.4,47.9]]);route(p,r,(t-1)/3,'#3b210c',7,{dash:[22,14]});const a=p([-10.35,51.93]),b=p([-53.4,47.9]);
 glowDot(a[0],a[1],10,RED);glowDot(b[0],b[1],10,RED);txt('أيرلندا',a[0]+20,a[1]-55,44,{stroke:PAPER});txt('نيوفاوندلاند',b[0]-20,b[1]-55,44,{stroke:PAPER});
 const s=(t-.5)/.35;if(s>0){x.save();x.translate(960,190);x.rotate(-.06);const k=lerp(2.2,1,eo(s));x.scale(k,k);x.globalAlpha=cl(s);x.strokeStyle=RED;x.lineWidth=10;x.strokeRect(-230,-100,460,200);txt('1858',0,6,160,{c:RED,dir:'ltr'});x.restore()}
 const q=(t-msg)/.5;if(q>0){x.save();x.translate(lerp(-500,420,eo(q)),730);x.rotate(.04);x.shadowColor='rgba(0,0,0,.35)';x.shadowBlur=30;x.fillStyle=PAPER;x.fillRect(-280,-120,560,240);x.shadowColor='transparent';txt('TELEGRAM · تلغراف',0,-70,36,{c:'#6b5530'});txt('98 كلمة',0,30,100);x.restore()}
 const c=(t-h+.6)/.4;if(c>0){x.save();x.translate(1560,725);const k=back(c);x.scale(k,k);x.fillStyle=PAPER;x.strokeStyle=INK;x.lineWidth=14;x.beginPath();x.arc(0,0,145,0,7);x.fill();x.stroke();for(let i=0;i<12;i++){x.save();x.rotate(i*.5236);x.fillStyle=INK;x.fillRect(-4,-128,8,22);x.restore()}
  const sp=eio((t-h+.6)/2.2)*16;for(const[ang,l,w]of[[sp*6.283,112,8],[sp*.5236,75,13]]){x.save();x.rotate(ang);x.fillStyle=RED;x.fillRect(-w/2,-l,w,l+12);x.restore()}x.restore();sticker('≈ 16 ساعة',1560,520,64,(t-h)/.4,{bg:RED})}}
function cam(t,keys){let i=0;while(i<keys.length-1&&t>=keys[i+1][0])i++;const a=keys[i],b=keys[i+1];if(!b)return a.slice(1);const u=eio((t-a[0])/(b[0]-a[0]));return[lerp(a[1],b[1],u),lerp(a[2],b[2],u),Math.exp(lerp(Math.log(a[3]),Math.log(b[3]),u))]}
function s5(t,d){const med=at(5,'المتوسط',.35),br=at(5,'البر',.46),red=at(5,'الاحمر',.55),pc=at(5,'تسعين',.75),eg=at(5,'مصر',.06);
 const K=[[0,38,30,760],[eg+.3,38,30,760],[med-.6,31,29,1700],[med+.3,19,36,1500],[br-.5,19,36,1500],[br+.5,31,29.6,4300],[red,31,29.6,4300],[red+1.2,44,21,1500],[pc-.6,44,21,1500],[pc+.5,43,27,1800],[d+1,43,27,1900]];
 for(let i=1;i<K.length;i++)K[i][0]=Math.max(K[i][0],K[i-1][0]+.25);const c=cam(t,K),p=proj(c[0],c[1],c[2]);
 paper('#a9cdd4');drawMap(p,'#f3ecd9','#4b4436',t>eg?YEL:null);
 const lab=(s,ll,size,p0,col=INK)=>{if(p0<=0)return;const q=p(ll);txt(s,q[0],q[1],size,{c:col,stroke:PAPER,sw:9,a:cl(p0*3)})};
 for(const[r,pr]of[[EA_MED,(t-med+1)/(br-med+.8)],[EA_LAND,(t-br)/1],[EA_RED,(t-red+.2)/2.4]]){const land=r===EA_LAND;route(p,r,pr,INK,13,land?{dash:[20,14]}:{});const h=route(p,r,pr,RED,7,land?{dash:[20,14],glow:18}:{glow:14});if(h&&pr<1)glowDot(h[0],h[1],13,RED);if(pr>=1)pulses(p,r,t*(land?2:1),YEL,land?2:3,6)}
 lab('أوروبا',[10,47],62,t-.3);lab('آسيا',[68,31],62,t<pc?t-.5:0);lab('مصر',[28.6,26.6],c[2]>3000?110:74,t-eg);lab('البحر المتوسط',[18.5,33.2],44,c[2]<3000?t-med:0,'#0d4f73');lab('البحر الأحمر',[41,19],44,t-red,'#0d4f73');
 sticker('طب وليه مصر؟',960,120,70,t<med-.6?(t-.1)/.4:0,{bg:INK});sticker('البر المصري',960,130,70,t<red+.6?(t-br)/.4:0,{bg:RED});
 const q=(t-pc)/.45;if(q>0){x.save();x.translate(1440,400);const k=back(q);x.scale(k,k);x.shadowColor='rgba(0,0,0,.35)';x.shadowBlur=40;x.fillStyle=INK;rr(-380,-230,760,460,30);x.fill();x.shadowColor='transparent';txt('+'+Math.round(90*eo((t-pc)/1.2))+'%',0,-60,230,{c:YEL,dir:'ltr'});txt('من بيانات أوروبا وآسيا',0,90,52,{c:WHITE});txt('بتعدّي من مصر',0,165,52,{c:WHITE});x.restore()}
 source('المصدر: المصرية للاتصالات · CSIS · المسار توضيحي',(t-pc)*2)}
function s6(t,d){const cut=at(6,'قطع',.3),wd=at(6,'العالم',.6),fish=at(6,'الصيد',.85);const sh=t>cut&&t<cut+.6?(cut+.6-t)*40:0;
 x.save();x.translate(Math.sin(t*90)*sh,Math.cos(t*73)*sh);paper(DEEP,true);sea(850,t);const top=230,by=800;
 const sx=lerp(350,900,cl(t/cut))+(t>cut?(t-cut)*20:0);x.fillStyle='#111';x.beginPath();x.moveTo(sx-220,top-30);x.lineTo(sx+220,top-30);x.lineTo(sx+170,top+35);x.lineTo(sx-180,top+35);x.fill();x.fillRect(sx-170,top-110,100,80);x.fillStyle=RED;x.fillRect(sx-150,top-150,36,42);
 seabed(by,t,t<cut?4:0);const hx=sx+60,drop=eo((t-.4)/Math.max(.5,cut-.6)),hy=lerp(top+40,by+10,drop);
 x.strokeStyle='#c9ced6';x.lineWidth=7;x.setLineDash([16,8]);x.beginPath();x.moveTo(sx,top+30);x.quadraticCurveTo(sx+10,hy-80,hx,hy-70);x.stroke();x.setLineDash([]);x.lineWidth=16;x.lineCap='round';x.beginPath();x.moveTo(hx,hy-70);x.lineTo(hx,hy+20);x.moveTo(hx-28,hy-45);x.lineTo(hx+28,hy-45);x.moveTo(hx-60,hy-18);x.quadraticCurveTo(hx,hy+55,hx+60,hy-18);x.stroke();
 if(t>cut){const u=t-cut,cx=960,cy=by+cableY(cx)+18;x.fillStyle='#241d18';x.fillRect(cx-36,cy-18,72,36);const r=rng(Math.floor(t*30));for(let i=0;i<22;i++){const a=r()*6.283,l=(30+r()*110)*Math.max(.25,1-u);x.strokeStyle=i%2?YEL:'#fff';x.lineWidth=4;x.beginPath();x.moveTo(cx,cy);x.lineTo(cx+Math.cos(a)*l,cy+Math.sin(a)*l);x.stroke()}}
 x.restore();if(t>cut&&t<cut+.3){x.fillStyle=`rgba(228,65,47,${(cut+.3-t)*2})`;x.fillRect(0,0,W,H)}
 sticker('فبراير 2024 · البحر الأحمر',1420,130,54,t<wd?(t-.8)/.4:0,{bg:WHITE,fg:INK});sticker('3 كابلات اتقطعت',1420,260,70,t<wd?(t-cut-.2)/.4:0,{bg:RED});
 const q=(t-wd)/.4;if(q>0){x.fillStyle=`rgba(4,12,22,${.82*cl(q)})`;x.fillRect(0,0,W,H);x.save();x.translate(960,300);const k=back(q);x.scale(k,k);txt('≈200',0,0,300,{c:YEL,dir:'ltr'});x.restore();txt('عطل في الكابلات كل سنة',960,500,68,{c:WHITE,a:cl(q)});
  const f=(t-fish+.3)/1;if(f>0){x.fillStyle='rgba(255,255,255,.15)';x.fillRect(360,650,1200,70);const w=1200*.86*eo(f);x.fillStyle=RED;x.fillRect(1560-w,650,w,70);txt('86% من الصيد والهلابات',960,790,58,{c:WHITE,a:cl(f*2)})}source('المصدر: اللجنة الدولية لحماية الكابلات (ICPC)',q,true)}
 else source('المصدر: APNIC — السبب الأرجح: هلب السفينة Rubymar',(t-cut)*2,true)}
function s7(t,d){const dive=at(7,'افتكر',.35),cloud=at(7,'السحابه',.7),water=at(7,'طلعت',.82);const k=eio((t-dive)/2),camY=k*1500;paper(DEEP,true);stars(camY*.6);
 if(k<1){x.save();x.translate(0,-camY);phone(960,500,'وصلت يا صاحبي؟',1,t>.9);x.restore();sticker('في ثانية',1450,400,80,(t-at(7,'ثانيه',.2))/.4,{bg:YEL,fg:INK})}
 if(k>0){sea(camY*.9,t);seabed(2320-camY,t,7)}
 if(t>dive+1&&t<cloud){const u=cl((t-dive-1)/(cloud-dive-1)),a=lerp(120,1800,eio(u));glowDot(a,2320-camY+cableY(a)+18,26,YEL);hl('رسالتك عدّت من هنا',960,400,90,(t-dive-1.2)/.5)}
 const q=(t-cloud)/.5;if(q>0){x.save();x.translate(960,310);const s=back(q);x.scale(s,s);x.fillStyle=WHITE;for(const[a,b,r]of[[-190,20,105],[-60,-50,150],[110,-20,125],[210,40,90],[0,50,130]]){x.beginPath();x.arc(a,b,r,0,7);x.fill()}txt('«السحابة»',0,20,100,{c:INK});x.restore()}
 hl('طلعت تحت المية',960,590,130,(t-water)/.5);sticker('تحب نشرح إيه بعد كده؟ اكتب في التعليقات',960,130,48,(t-d+2)/.4,{bg:INK})}
const FN=[s0,s1,s2,s3,s4,s5,s6,s7];

const CH=[];SC.forEach((s,i)=>{let g=[];s.words.forEach((w,j)=>{g.push(w);const n=s.words[j+1];if(g.length>=7||(g.length>=5&&s.words.length-j>2)||!n||n.t-(w.t+w.d)>.28){CH.push({s:s.start+g[0].t,e:s.start+w.t+w.d+.25,w:g.map(q=>({...q,t:q.t+s.start}))});g=[]}})});
function captions(t){const c=CH.filter(c=>t>=c.s-.05&&t<c.e).pop();if(!c)return;let size=54;x.font=`900 ${size}px Cairo`;const sp=16,ws=c.w.map(w=>x.measureText(w.w).width),tot=ws.reduce((a,b)=>a+b,0)+sp*(ws.length-1);
 x.fillStyle='rgba(10,10,10,.86)';rr(960-tot/2-30,948,tot+60,94,16);x.fill();let r=960+tot/2;c.w.forEach((w,i)=>{const n=c.w[i+1],on=t>=w.t&&(!n||t<n.t);txt(w.w,r-ws[i]/2,993,size,{c:on?YEL:WHITE});r-=ws[i]+sp})}
function render(t){let i=SC.findIndex(s=>t<s.start+s.dur);if(i<0)i=SC.length-1;const s=SC[i],l=t-s.start,z=1+.025*cl(l/s.dur);
 x.save();x.fillStyle=INK;x.fillRect(0,0,W,H);x.translate(960,540);x.scale(z,z);x.translate(-960,-540);FN[i](l,s.dur);x.restore();captions(t);
 for(let j=1;j<SC.length;j++){const u=(t-SC[j].start+.3)/.6;if(u>0&&u<1){const o=lerp(2220,-2900,eio(u));const band=(a,w,c)=>{x.fillStyle=c;x.beginPath();x.moveTo(a+200,0);x.lineTo(a+w+200,0);x.lineTo(a+w,H);x.lineTo(a,H);x.fill()};band(o-90,2780,INK);band(o,2600,YEL)}}}
function cues(){const q=[],add=(i,t,type,dur)=>q.push({t:SC[i].start+t,type,dur:dur||0});SC.forEach((s,i)=>{if(i)add(i,-.28,'whoosh')});
 add(0,0,'pop');add(0,at(0,'للفضا',.6)+.15,'zap');add(0,at(0,'قاع',.85)-.7,'splash');add(0,at(0,'قاع',.85)-.5,'amb',SC[0].dur-at(0,'قاع',.85)+.5);add(1,at(1,'تسعه',.08),'rise');add(1,at(1,'اقمار',.85),'pop');
 add(2,at(2,'ستميه',.1),'pop');add(2,at(2,'مليون',.5),'pop');add(2,at(2,'يلف',.72),'rise');add(3,at(3,'خرطوم',.25),'pop');for(let k=0;k<4;k++)add(3,at(3,'طبقات',.45)+k*.32,'tick');add(3,at(3,'زجاج',.6),'rise');
 add(4,.55,'thud');add(4,at(4,'رساله',.4),'morse');for(let k=0;k<12;k++)add(4,at(4,'ستاشر',.85)-.5+k*.15,'tick');add(5,at(5,'البر',.46),'thud');add(5,at(5,'تسعين',.75),'thud');
 add(6,0,'amb',at(6,'العالم',.6));add(6,at(6,'قطع',.3),'crash');add(6,at(6,'العالم',.6),'thud');add(7,at(7,'افتكر',.35),'splash');add(7,at(7,'افتكر',.35)+.5,'amb',SC[7].dur-at(7,'افتكر',.35)-.5);add(7,at(7,'السحابه',.7),'pop');add(7,at(7,'طلعت',.82),'thud');return q}
function thumb(){paper('#a9cdd4');const p=proj(30,28,2300);drawMap(p,'#f3ecd9','#4b4436',YEL);for(const r of[EA_MED,EA_LAND,EA_RED]){route(p,r,1,INK,30);route(p,r,1,RED,18,{glow:40})}
 x.save();x.translate(1340,300);x.rotate(-.03);x.fillStyle=INK;x.fillRect(-520,-200,1040,400);txt('ليه الإنترنت',0,-80,150,{c:WHITE});txt('بيعدّي من مصر؟',0,100,140,{c:YEL});x.restore();const q=p([28.5,26.5]);txt('مصر',q[0],q[1],130,{stroke:PAPER,sw:16})}
window.ready=Promise.all(FONTS.map(f=>{const ff=new FontFace('Cairo','url(data:font/woff2;base64,'+f.d+')',{weight:f.w,unicodeRange:f.r});document.fonts.add(ff);return ff.load()}));
window.frame=(t,q)=>{render(t);return cv.toDataURL('image/jpeg',q||.93)};window.thumbnail=()=>{x.save();thumb();x.restore();return cv.toDataURL('image/jpeg',.92)};window.cues=cues;

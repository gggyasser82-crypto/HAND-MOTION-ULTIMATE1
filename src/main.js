import * as THREE from 'three';
import { startTracking } from './hands.js';
import { clamp } from './filters.js';

const $ = (s) => document.querySelector(s);
const video = $('#cam'), canvas = $('#scene'), skeleton = $('#skeleton');
const statusEl = $('#status'), hud = $('#hud'), hint = $('#hint'), dot = $('#dot'), stateLabel = $('#stateLabel');
const sk = skeleton.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.7));
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-innerWidth/2, innerWidth/2, innerHeight/2, -innerHeight/2, .1, 3000);
camera.position.set(0, 0, 900); camera.lookAt(0,0,0);
scene.add(new THREE.HemisphereLight(0xb9eaff, 0x152036, 2.1));
const key = new THREE.DirectionalLight(0xffffff, 2.5); key.position.set(-250,380,500); key.castShadow = true; scene.add(key);
const fill = new THREE.PointLight(0x367cff, 1.4, 1400); fill.position.set(280,150,300); scene.add(fill);
let floorY = -innerHeight/2 + 95;
const floor = new THREE.Mesh(new THREE.BoxGeometry(innerWidth*1.8,22,180), new THREE.MeshStandardMaterial({color:0x182b42,metalness:.45,roughness:.55}));
floor.position.set(0,floorY-15,-20); floor.receiveShadow=true; scene.add(floor);
const grid = new THREE.GridHelper(Math.max(innerWidth,innerHeight)*1.7,34,0x287e91,0x1b344b); grid.rotation.x=Math.PI/2; grid.position.set(0,floorY-3,-12); scene.add(grid);
const matColors=[0x49dbe5,0x9b83ff,0xffbd68,0x62e5a8,0xff77b7,0xff6b5e,0x8eb7ff];
let objects=[], tracker=null, stream=null, running=false, paused=false, held=null, last=performance.now(), fps=60, frame=0, activeFacing='user';
let gravity=980, bounce=.62, twoHandBase=null, lastHandPoint=null;

function makeGeometry(type){
  if(type==='box') return new THREE.BoxGeometry(76,76,76);
  if(type==='ring') return new THREE.TorusGeometry(39,13,16,64);
  if(type==='crystal') return new THREE.OctahedronGeometry(52,1);
  if(type==='cone') return new THREE.ConeGeometry(42,86,32);
  if(type==='cylinder') return new THREE.CylinderGeometry(34,34,78,32);
  if(type==='knot') return new THREE.TorusKnotGeometry(30,10,96,12);
  return new THREE.SphereGeometry(42,32,24);
}
function addObject(type='sphere',x=(Math.random()-.5)*innerWidth*.48,y=innerHeight*.16){
  if(objects.length>=35){hint.textContent='وصلت للحد الأقصى: 35 مجسماً';return null;}
  const color=matColors[objects.length%matColors.length];
  const material=new THREE.MeshStandardMaterial({color,metalness:.48,roughness:.24,emissive:color,emissiveIntensity:.12});
  const mesh=new THREE.Mesh(makeGeometry(type),material); mesh.castShadow=true; mesh.receiveShadow=true;
  mesh.position.set(x,y,35+objects.length*2); scene.add(mesh);
  const radius=type==='ring'||type==='knot'?49:type==='crystal'?52:type==='cone'?48:44;
  const o={mesh,type,vx:(Math.random()-.5)*100,vy:0,spin:(Math.random()-.5)*1.8,r:radius,mass:type==='box'||type==='cylinder'?1.35:1,held:false};
  objects.push(o); return o;
}
function removeAll(){for(const o of objects){scene.remove(o.mesh);o.mesh.geometry.dispose();o.mesh.material.dispose();}objects=[];held=null;twoHandBase=null;}
function reset(){removeAll();addObject('sphere',-125,100);addObject('box',0,175);addObject('ring',130,80);hint.textContent='قرّب الإبهام والسبابة من مجسم للإمساك به';}
function resize(){const w=innerWidth,h=innerHeight;camera.left=-w/2;camera.right=w/2;camera.top=h/2;camera.bottom=-h/2;camera.updateProjectionMatrix();renderer.setSize(w,h,false);const d=Math.min(devicePixelRatio||1,1.7);skeleton.width=Math.round(w*d);skeleton.height=Math.round(h*d);sk.setTransform(d,0,0,d,0,0);floorY=-h/2+95;floor.geometry.dispose();floor.geometry=new THREE.BoxGeometry(w*1.8,22,180);floor.position.set(0,floorY-15,-20);grid.position.set(0,floorY-3,-12);}
addEventListener('resize',resize);
function setStatus(msg,sub='',visible=true){statusEl.innerHTML=`${msg}${sub?`<small>${sub}</small>`:''}`;statusEl.style.opacity=visible?1:0;}
function screenPoint(hand){return{x:hand.x-innerWidth/2,y:innerHeight/2-hand.y};}
function pick(point){let best=null,bestD=Infinity;for(const o of objects){const d=Math.hypot(o.mesh.position.x-point.x,o.mesh.position.y-point.y);if(d<o.r+85&&d<bestD){best=o;bestD=d;}}return best;}
function releaseHeld(){if(!held)return;held.held=false;held.vx=clamp(held.vx,-1800,1800);held.vy=clamp(held.vy,-1800,1800);held=null;}
function handleHands(input,dt){
  const lead=input?.lead, tool=input?.tool;
  if(!lead){if(held)releaseHeld();twoHandBase=null;lastHandPoint=null;return;}
  const p=screenPoint(lead), pinching=!!lead.pinch;
  if(pinching){
    if(!held){held=pick(p);if(held){held.held=true;lastHandPoint=p;hint.textContent='تم الإمساك — حرّك يدك لسحب المجسم';}}
    if(held){const tx=clamp(p.x,-innerWidth/2+held.r,innerWidth/2-held.r),ty=clamp(p.y+20,floorY-4+held.r,innerHeight/2-held.r);const dx=tx-held.mesh.position.x,dy=ty-held.mesh.position.y;held.vx=dx/Math.max(dt,.008);held.vy=dy/Math.max(dt,.008);held.mesh.position.x+=dx*(1-Math.exp(-22*dt));held.mesh.position.y+=dy*(1-Math.exp(-22*dt));held.mesh.rotation.z+=clamp(held.vx*.0007,-.09,.09);lastHandPoint=p;}
  } else if(held){releaseHeld();hint.textContent='تم الإفلات — الجاذبية والارتداد يعملان';}
  // Two-hand gesture: pinch both hands and move apart/together to scale the held object; twist to rotate.
  if(held&&tool&&tool.fresh&&tool.pinch&&pinching){
    const q=screenPoint(tool),distance=Math.max(20,Math.hypot(q.x-p.x,q.y-p.y)),angle=Math.atan2(q.y-p.y,q.x-p.x);
    if(!twoHandBase)twoHandBase={distance,scale:held.mesh.scale.x,angle,rotation:held.mesh.rotation.z};
    const scale=clamp(twoHandBase.scale*(distance/twoHandBase.distance),.45,2.5);held.mesh.scale.setScalar(scale);held.mesh.rotation.z=twoHandBase.rotation+(angle-twoHandBase.angle);hint.textContent='تحكم باليدين: باعد/قرّب لتغيير الحجم ولفّ لتدوير المجسم';
  }else twoHandBase=null;
  if(lead.fingers===0&&!pinching)hint.textContent='قبضة اليد: أوقف الحركة مؤقتاً أو أظهر أصابعك للتحكم';
}
function physics(dt){
  if(paused)return;
  const minX=-innerWidth/2+45,maxX=innerWidth/2-45,ground=floorY-4;
  for(const o of objects){if(o===held)continue;o.vy-=gravity*dt;o.mesh.position.x+=o.vx*dt;o.mesh.position.y+=o.vy*dt;o.mesh.rotation.x+=o.spin*dt;o.mesh.rotation.y+=o.spin*.7*dt;
    if(o.mesh.position.y-o.r<ground){o.mesh.position.y=ground+o.r;if(o.vy<0)o.vy=-o.vy*bounce;if(Math.abs(o.vy)<34)o.vy=0;o.vx*=Math.pow(.84,dt*60);o.spin*=.985;}
    if(o.mesh.position.x-o.r<minX){o.mesh.position.x=minX+o.r;o.vx=Math.abs(o.vx)*.72;}if(o.mesh.position.x+o.r>maxX){o.mesh.position.x=maxX-o.r;o.vx=-Math.abs(o.vx)*.72;}
  }
  for(let i=0;i<objects.length;i++)for(let j=i+1;j<objects.length;j++){const a=objects[i],b=objects[j];if(a===held||b===held)continue;const dx=b.mesh.position.x-a.mesh.position.x,dy=b.mesh.position.y-a.mesh.position.y,dist=Math.hypot(dx,dy),min=(a.r*a.mesh.scale.x+b.r*b.mesh.scale.x);if(dist>0&&dist<min){const nx=dx/dist,ny=dy/dist,overlap=min-dist;a.mesh.position.x-=nx*overlap*.5;a.mesh.position.y-=ny*overlap*.5;b.mesh.position.x+=nx*overlap*.5;b.mesh.position.y+=ny*overlap*.5;const rel=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny;if(rel<0){const impulse=-(1+.62)*rel/(1/a.mass+1/b.mass);a.vx-=impulse*nx/a.mass;a.vy-=impulse*ny/a.mass;b.vx+=impulse*nx/b.mass;b.vy+=impulse*ny/b.mass;}}}
}
const BONES=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
function drawHands(hands=[]){sk.clearRect(0,0,innerWidth,innerHeight);hands.forEach((pts,i)=>{sk.strokeStyle=i?'rgba(255,120,210,.75)':'rgba(73,225,236,.85)';sk.fillStyle=sk.strokeStyle;sk.lineWidth=2.2;sk.beginPath();for(const[a,b]of BONES){sk.moveTo(pts[a].x,pts[a].y);sk.lineTo(pts[b].x,pts[b].y);}sk.stroke();for(const p of pts){sk.beginPath();sk.arc(p.x,p.y,3,0,Math.PI*2);sk.fill();}});}
async function startCamera(facing=activeFacing){if(!navigator.mediaDevices?.getUserMedia)throw new Error('المتصفح لا يدعم الكاميرا. افتح الموقع عبر HTTPS.');if(stream)stream.getTracks().forEach(t=>t.stop());stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:facing},width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30}}});video.srcObject=stream;await video.play();activeFacing=facing;}
async function start(){try{setStatus('جارٍ تشغيل الكاميرا…','اسمح بإذن الكاميرا عند ظهوره');await startCamera($('#cameraMode').value);if(!tracker)tracker=await startTracking(video,{get W(){return innerWidth;},get H(){return innerHeight;}});running=true;dot.classList.add('on');stateLabel.textContent='الكاميرا تعمل';setStatus('أظهر يدك أمام الكاميرا','قرّب الإبهام والسبابة للإمساك',false);$('#start').innerHTML='<b>✓</b>الكاميرا تعمل';}catch(e){console.error(e);setStatus('تعذّر تشغيل الكاميرا',e.name==='NotAllowedError'?'اسمح للمتصفح باستخدام الكاميرا ثم أعد المحاولة':e.message);dot.classList.remove('on');stateLabel.textContent='خطأ بالكاميرا';}}
$('#start').addEventListener('click',()=>{if(!running)start();});
$('#cameraMode').addEventListener('change',async e=>{if(running){try{await startCamera(e.target.value);setStatus('تم تبديل الكاميرا','',false);}catch(err){setStatus('تعذّر تبديل الكاميرا',err.message);}}});
document.querySelectorAll('[data-add]').forEach(b=>b.addEventListener('click',()=>{addObject(b.dataset.add);hint.textContent='تمت إضافة المجسم إلى الساحة';}));
$('#reset').addEventListener('click',reset);
$('#clear').addEventListener('click',()=>{removeAll();hint.textContent='الساحة فارغة — أضف مجسماً جديداً';});
$('#pause').addEventListener('click',()=>{paused=!paused;$('#pause').innerHTML=paused?'▶ متابعة':'Ⅱ إيقاف مؤقت';hint.textContent=paused?'المحاكاة متوقفة مؤقتاً':'عادت المحاكاة للعمل';});
$('#gravity').addEventListener('input',e=>{gravity=Number(e.target.value);$('#gravityValue').textContent=gravity;});
$('#bounce').addEventListener('input',e=>{bounce=Number(e.target.value)/100;$('#bounceValue').textContent=`${e.target.value}%`;});
$('#fullscreen').addEventListener('click',()=>document.documentElement.requestFullscreen?.());
$('#landscape').addEventListener('click',async()=>{try{await screen.orientation?.lock?.('landscape');hint.textContent='تم طلب الوضع الأفقي';}catch{hint.textContent='دوّر الهاتف يدوياً للوضع الأفقي؛ بعض المتصفحات تمنع القفل';}});
reset();
function loop(now){requestAnimationFrame(loop);const raw=(now-last)/1000;last=now;const dt=Math.min(raw,.035);let input={lead:null,tool:null,hands:[]};if(running&&tracker)input=tracker.read(now);handleHands(input,dt);physics(dt);drawHands(input.hands);renderer.render(scene,camera);fps+=(1/Math.max(raw,.001)-fps)*.05;if(frame++%12===0){hud.textContent=`الأيدي: ${input.hands.length} · الأجسام: ${objects.length}/35 · ${Math.round(fps)} FPS`;if(input.lead){dot.classList.add('on');stateLabel.textContent=held?'تمسك مجسماً':input.hands.length===2?'يدان متصلتان':'تم تتبع اليد';if(!held)hint.textContent=input.lead.pinch?'وجّه إيماءة القرص إلى مجسم للإمساك':'قرّب الإبهام والسبابة فوق أحد المجسمات للإمساك';}else if(running){stateLabel.textContent='ابحث عن اليد';}}}
requestAnimationFrame(loop);

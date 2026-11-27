import * as THREE from '/vendor/three.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import '/vehicle-physics.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const mount = document.getElementById('world3d');
const errorPanel = document.getElementById('world3dError');
if (!mount) throw new Error('3D mount not found');

const WORLD = { width: 1600, depth: 1000 };
const VehiclePhysics = window.CityRPVehiclePhysics;
if (!VehiclePhysics) throw new Error('Shared vehicle physics module did not load');
const BUILDINGS = [
  { id:'labour', x:110, z:100, w:180, d:108, h:92, name:'БИРЖА ТРУДА', color:0x737a7c, trim:0xc3c0b5 },
  { id:'hotel', x:105, z:402, w:180, d:82, h:112, name:'ОТЕЛЬ', color:0x77736d, trim:0xc7beb0 },
  { id:'market', x:660, z:100, w:200, d:108, h:86, name:'СУПЕРМАРКЕТ', color:0x68776e, trim:0xbac2b4 },
  { id:'cityhall', x:1095, z:100, w:210, d:108, h:125, name:'МЭРИЯ • АВТОШКОЛА', color:0x77766f, trim:0xc9c0ad },
  { id:'clinic', x:660, z:402, w:180, d:82, h:92, name:'ПОЛИКЛИНИКА', color:0x887774, trim:0xd0c4bb },
  { id:'agency', x:1300, z:402, w:190, d:82, h:90, name:'НЕДВИЖИМОСТЬ', color:0x817b70, trim:0xc7bca8 },
  { id:'academy', x:1100, z:665, w:200, d:95, h:102, name:'IT-АКАДЕМИЯ', color:0x687a80, trim:0xb5c2c2 },
  { id:'university', x:60, z:665, w:170, d:95, h:104, name:'УНИВЕРСИТЕТ', color:0x857d6d, trim:0xc8bda4 },
  { id:'warehouse', x:665, z:665, w:160, d:95, h:88, name:'СКЛАД', color:0x666d70, trim:0xb6b9b5 },
  { id:'casino', x:1320, z:665, w:220, d:95, h:112, name:'КАЗИНО', color:0x5d5960, trim:0xc9b69a }
];
const LOCATIONS = [
  {id:'labour',name:'Биржа труда',x:200,z:220,icon:'▣',color:'#78a8e5'},
  {id:'hotel',name:'Отель',x:195,z:500,icon:'H',color:'#c59be8'},
  {id:'market',name:'Супермаркет',x:760,z:220,icon:'₽',color:'#78d5a2'},
  {id:'cityhall',name:'Мэрия / Автошкола',x:1200,z:220,icon:'★',color:'#f1c36d'},
  {id:'clinic',name:'Поликлиника',x:750,z:500,icon:'+',color:'#f08e96'},
  {id:'agency',name:'Недвижимость',x:1395,z:500,icon:'⌂',color:'#dfbd82'},
  {id:'academy',name:'IT-Академия',x:1200,z:780,icon:'</>',color:'#80c6ed'},
  {id:'taxi',name:'Таксопарк',x:857,z:960,icon:'T',color:'#f4d35e'},
  {id:'park',name:'Городской парк',x:380,z:718,icon:'♣',color:'#8ad48a'},
  {id:'university',name:'Университет',x:145,z:780,icon:'🎓',color:'#e1c48b'},
  {id:'warehouse',name:'Склад',x:745,z:780,icon:'▣',color:'#b8c4d0'},
  {id:'casino',name:'Казино',x:1400,z:780,icon:'♠',color:'#e8a2d5'}
];

const scene = new THREE.Scene();
const CITY_SCALE = 1.3; // expanded city blocks; server coordinates and collision geometry use the same scale.
scene.scale.set(CITY_SCALE, 1, CITY_SCALE);
scene.background = null;
scene.fog = new THREE.FogExp2(0xaab1ae, 0.00018);
// Procedural atmospheric sky: physically based Rayleigh/Mie scattering and soft cloud sprites.
const sky = new Sky();
sky.scale.setScalar(5200); // within the 9 km camera far plane after CITY_SCALE
sky.renderOrder = -1000;
scene.add(sky);
const skyUniforms = sky.material.uniforms;
skyUniforms['turbidity'].value = 5.2;
skyUniforms['rayleigh'].value = 2.1;
skyUniforms['mieCoefficient'].value = 0.0036;
skyUniforms['mieDirectionalG'].value = 0.82;
const sunDirection = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(66), THREE.MathUtils.degToRad(225));
skyUniforms['sunPosition'].value.copy(sunDirection);
const cloudCanvas=document.createElement('canvas');cloudCanvas.width=512;cloudCanvas.height=256;
const cloudCtx=cloudCanvas.getContext('2d');
for(let i=0;i<26;i++){
  const x=30+(i*83)%470, y=54+((i*47)%135), rx=34+((i*19)%58), ry=8+((i*11)%17);
  const grad=cloudCtx.createRadialGradient(x,y,2,x,y,rx);
  grad.addColorStop(0,'rgba(255,255,255,0.34)');grad.addColorStop(.55,'rgba(255,255,255,0.18)');grad.addColorStop(1,'rgba(255,255,255,0)');
  cloudCtx.fillStyle=grad;cloudCtx.beginPath();cloudCtx.ellipse(x,y,rx,ry,0,0,Math.PI*2);cloudCtx.fill();
}
const cloudTexture=new THREE.CanvasTexture(cloudCanvas);
const cloudMaterial=new THREE.SpriteMaterial({map:cloudTexture,transparent:true,opacity:0.52,depthWrite:false,fog:false});
for(const [x,y,z,scale] of [[-250,430,180,1.1],[260,500,850,1.25],[820,470,-220,1.05],[1450,540,480,1.35],[1950,440,1120,1.0],[500,620,1450,1.1]]){
  const cloud=new THREE.Sprite(cloudMaterial);cloud.position.set(x,y,z);cloud.scale.set(260*scale,88*scale,1);cloud.renderOrder=-900;scene.add(cloud);
}
// Lightweight procedural studio/sky reflection makes metallic vehicle paint read less flat.
const envCanvas=document.createElement('canvas');envCanvas.width=512;envCanvas.height=256;
const envCtx=envCanvas.getContext('2d');
const envGrad=envCtx.createLinearGradient(0,0,0,256);
envGrad.addColorStop(0,'#7fabc7');envGrad.addColorStop(0.48,'#d5e4e7');envGrad.addColorStop(0.52,'#f1e5c8');envGrad.addColorStop(1,'#536b58');
envCtx.fillStyle=envGrad;envCtx.fillRect(0,0,512,256);
for(const [x,y,w,h] of [[42,62,82,34],[190,40,104,52],[360,70,110,26],[115,162,135,16],[330,180,90,18]]){envCtx.fillStyle='rgba(255,255,245,.62)';envCtx.fillRect(x,y,w,h);}
// A richer studio-city reflection gives curved vehicle paint and glass something plausible to reflect.
for(let i=0;i<24;i++){
  const x=(i*47)%512,base=118+(i%4)*12,w=12+(i*13)%26,h=38+(i*17)%78;
  envCtx.fillStyle=i%3===0?'rgba(39,57,65,.48)':'rgba(68,83,88,.34)';envCtx.fillRect(x,base-h,w,h);
  for(let yy=base-h+7;yy<base-5;yy+=11)for(let xx=x+3;xx<x+w-2;xx+=7){envCtx.fillStyle='rgba(230,223,191,.42)';envCtx.fillRect(xx,yy,3,4);}
}
const envTexture=new THREE.CanvasTexture(envCanvas);envTexture.mapping=THREE.EquirectangularReflectionMapping;envTexture.colorSpace=THREE.SRGBColorSpace;scene.environment=envTexture;scene.environmentIntensity=0.68;
const camera = new THREE.PerspectiveCamera(57, 1, 0.5, 9000);
const renderer = new THREE.WebGLRenderer({ antialias:true, logarithmicDepthBuffer:true, powerPreference:'high-performance', alpha:false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.96;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
mount.appendChild(renderer.domElement);

const hemi = new THREE.HemisphereLight(0xdce6ef, 0x39352e, 0.72);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe8cf, 3.25);
sun.position.copy(sunDirection).multiplyScalar(1050);
sun.target.position.set(800, 0, 500);
scene.add(sun.target);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -1180;
sun.shadow.camera.right = 1180;
sun.shadow.camera.top = 820;
sun.shadow.camera.bottom = -820;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 1500;
sun.shadow.bias = -0.00025;
sun.shadow.normalBias = 0.025;
scene.add(sun);

// ACES + restrained bloom + FXAA: cinematic highlights without washing the entire image.
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
const ssaoPass = new SSAOPass(scene, camera, Math.max(1, mount.clientWidth), Math.max(1, mount.clientHeight));
ssaoPass.kernelRadius = 8;
ssaoPass.minDistance = 0.001;
ssaoPass.maxDistance = 0.035;
composer.addPass(ssaoPass);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(1,1), 0.11, 0.24, 0.94);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
const fxaaPass = new ShaderPass(FXAAShader);
composer.addPass(fxaaPass);
const renderPixelRatio = Math.min(window.devicePixelRatio || 1, 1.3);
let adaptivePixelRatio=renderPixelRatio;
let fpsWindowStart=performance.now(),fpsFrames=0;
renderer.setPixelRatio(renderPixelRatio);
composer.setPixelRatio(renderPixelRatio);
const pmremGenerator = new THREE.PMREMGenerator(renderer);
const environmentTarget = pmremGenerator.fromEquirectangular(envTexture);
scene.environment = environmentTarget.texture;
pmremGenerator.dispose();

function canvasHeightToNormal(sourceCanvas, strength=1.4) {
  const w=sourceCanvas.width,h=sourceCanvas.height;
  const src=sourceCanvas.getContext('2d').getImageData(0,0,w,h).data;
  const out=document.createElement('canvas');out.width=w;out.height=h;
  const ctx=out.getContext('2d'),image=ctx.createImageData(w,h),dst=image.data;
  const heightAt=(x,y)=>{x=(x+w)%w;y=(y+h)%h;const i=(y*w+x)*4;return (src[i]+src[i+1]+src[i+2])/765;};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const dx=(heightAt(x+1,y)-heightAt(x-1,y))*strength;
    const dy=(heightAt(x,y+1)-heightAt(x,y-1))*strength;
    let nx=-dx,ny=-dy,nz=1;const len=Math.hypot(nx,ny,nz)||1;nx/=len;ny/=len;nz/=len;
    const i=(y*w+x)*4;dst[i]=(nx*.5+.5)*255;dst[i+1]=(ny*.5+.5)*255;dst[i+2]=(nz*.5+.5)*255;dst[i+3]=255;
  }
  ctx.putImageData(image,0,0);
  const texture=new THREE.CanvasTexture(out);texture.colorSpace=THREE.NoColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);return texture;
}

function seededNoiseTexture(base, speckle, size=256, density=1800) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0,0,size,size);
  let seed = 87123;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i=0;i<density;i++) {
    g.globalAlpha = 0.08 + rand()*0.17;
    g.fillStyle = speckle;
    const r = 0.35 + rand()*1.5;
    g.fillRect(rand()*size, rand()*size, r, r);
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  return t;
}
function makeGrassTexture(){
  const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d');
  const base=g.createLinearGradient(0,0,512,512);base.addColorStop(0,'#526d48');base.addColorStop(.52,'#60794e');base.addColorStop(1,'#4a6542');g.fillStyle=base;g.fillRect(0,0,512,512);
  let seed=321987;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<260;i++){const x=rnd()*512,y=rnd()*512,rx=8+rnd()*45,ry=6+rnd()*35;g.globalAlpha=.035+rnd()*.07;g.fillStyle=rnd()>.5?'#a0a96a':'#263e2d';g.beginPath();g.ellipse(x,y,rx,ry,rnd()*Math.PI,0,Math.PI*2);g.fill();}
  for(let i=0;i<26000;i++){const x=rnd()*512,y=rnd()*512;g.globalAlpha=.08+rnd()*.17;g.strokeStyle=['#b3bc7a','#8eaa62','#314e36','#d0c58a'][i%4];g.lineWidth=.35+rnd()*.8;g.beginPath();g.moveTo(x,y);g.lineTo(x+(rnd()-.5)*1.8,y-1-rnd()*5);g.stroke();}
  g.globalAlpha=1;const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(9,6);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);return t;
}
const grassTex = makeGrassTexture();
// Layered asphalt grain, darker aggregate, subtle repair patches and fine hairline wear.
function makeAsphaltSurfaceTexture(){
  const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d');
  g.fillStyle='#30373b';g.fillRect(0,0,512,512);
  let seed=190734;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<170;i++){g.globalAlpha=.025+rnd()*.07;g.fillStyle=rnd()>.5?'#b7bdba':'#080d11';g.beginPath();g.ellipse(rnd()*512,rnd()*512,8+rnd()*48,5+rnd()*30,rnd()*Math.PI,0,Math.PI*2);g.fill();}
  for(let i=0;i<18000;i++){const v=Math.floor(35+rnd()*70);g.globalAlpha=.12+rnd()*.25;g.fillStyle=`rgb(${v},${v+2},${v+4})`;const r=.25+rnd()*1.4;g.fillRect(rnd()*512,rnd()*512,r,r);}
  for(let i=0;i<14;i++){let x=rnd()*512,y=rnd()*512;g.globalAlpha=.09;g.strokeStyle='#101518';g.lineWidth=.5+rnd()*1.1;g.beginPath();g.moveTo(x,y);for(let k=0;k<4;k++){x+=(rnd()-.5)*28;y+=(rnd()-.5)*22;g.lineTo(x,y);}g.stroke();}
  // Subtle, irregular utility cuts and old asphalt repairs — avoid a perfectly tiled toy-road look.
  for(let i=0;i<18;i++){
    const x=rnd()*512,y=rnd()*512,w=18+rnd()*74,h=5+rnd()*18;
    g.globalAlpha=.10+rnd()*.09;g.fillStyle=rnd()>.5?'#151b1f':'#697074';
    g.beginPath();g.ellipse(x,y,w,h,rnd()*Math.PI,0,Math.PI*2);g.fill();
    g.globalAlpha=.12;g.strokeStyle='#9ba09d';g.lineWidth=.45;g.stroke();
  }
  for(let i=0;i<90;i++){
    const x=rnd()*512,y=rnd()*512;g.globalAlpha=.07+rnd()*.1;g.strokeStyle='#111719';g.lineWidth=.35+rnd()*.45;
    g.beginPath();g.moveTo(x,y);g.lineTo(x+(rnd()-.5)*9,y+(rnd()-.5)*13);g.stroke();
  }
  g.globalAlpha=1;const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(11,8);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);return t;
}
function makeSidewalkTexture(){
  const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d');g.fillStyle='#969c9b';g.fillRect(0,0,512,512);
  let seed=81521;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  const tile=64;
  for(let y=0;y<512;y+=tile)for(let x=0;x<512;x+=tile){const shade=145+Math.floor(rnd()*27);g.fillStyle=`rgb(${shade},${shade+3},${shade+2})`;g.fillRect(x+1,y+1,tile-2,tile-2);g.globalAlpha=.1;g.fillStyle='#ffffff';g.fillRect(x+3,y+3,tile-6,2);g.globalAlpha=1;}
  for(let i=0;i<12000;i++){const v=Math.floor(90+rnd()*100);g.globalAlpha=.08+rnd()*.13;g.fillStyle=`rgb(${v},${v},${v})`;g.fillRect(rnd()*512,rnd()*512,.6+rnd()*1.2,.6+rnd()*1.2);}
  g.globalAlpha=1;const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(8,5);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);return t;
}
const asphaltTex=makeAsphaltSurfaceTexture();
const sidewalkTex=makeSidewalkTexture();
function makeRoughnessHeightTexture(base=205,contrast=34,seedStart=731){
  const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d');g.fillStyle=`rgb(${base},${base},${base})`;g.fillRect(0,0,512,512);
  let seed=seedStart;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<22000;i++){const v=Math.max(80,Math.min(250,Math.round(base+(rnd()-.5)*contrast*2)));g.globalAlpha=.12+rnd()*.2;g.fillStyle=`rgb(${v},${v},${v})`;const r=.3+rnd()*1.5;g.fillRect(rnd()*512,rnd()*512,r,r);}
  for(let i=0;i<80;i++){const x=rnd()*512,y=rnd()*512;g.globalAlpha=.06+rnd()*.12;g.strokeStyle='#777777';g.lineWidth=.5+rnd()*1.3;g.beginPath();g.moveTo(x,y);g.lineTo(x+(rnd()-.5)*22,y+(rnd()-.5)*18);g.stroke();}
  g.globalAlpha=1;const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.NoColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);return t;
}
const asphaltBump=makeRoughnessHeightTexture(218,28,731);
const sidewalkBump=makeRoughnessHeightTexture(205,36,912);
const asphaltNormal=canvasHeightToNormal(asphaltBump.image,1.45);
const sidewalkNormal=canvasHeightToNormal(sidewalkBump.image,1.25);
const grassNormal=canvasHeightToNormal(grassTex.image,0.8);
const grassMat = new THREE.MeshStandardMaterial({ map:grassTex, normalMap:grassNormal, normalScale:new THREE.Vector2(.34,.34), color:0xffffff, roughness:1 });
const roadMat = new THREE.MeshStandardMaterial({ map:asphaltTex, normalMap:asphaltNormal, normalScale:new THREE.Vector2(.48,.48), roughnessMap:asphaltBump, bumpMap:asphaltBump, bumpScale:0.018, color:0xffffff, roughness:0.98, metalness:0.0, envMapIntensity:0.12 });
const sidewalkMat = new THREE.MeshStandardMaterial({ map:sidewalkTex, normalMap:sidewalkNormal, normalScale:new THREE.Vector2(.3,.3), roughnessMap:sidewalkBump, bumpMap:sidewalkBump, bumpScale:.016, color:0xffffff, roughness:0.96, metalness:0.0 });
const curbMat = new THREE.MeshStandardMaterial({ color:0x777e7b, roughness:0.85 });
const lineMat = new THREE.MeshStandardMaterial({ color:0xe9e4cf, roughness:0.8 });
const yellowLineMat = new THREE.MeshStandardMaterial({ color:0xe4c56d, roughness:0.8 });

function addMesh(geometry, material, x, y, z, parent=scene, cast=true, receive=true) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x,y,z);
  m.castShadow = cast; m.receiveShadow = receive;
  parent.add(m);
  return m;
}
function addPlane(width, depth, material, x, z, y=0.04) {
  const m = addMesh(new THREE.PlaneGeometry(width,depth), material, x,y,z,scene,false,true);
  m.rotation.x = -Math.PI/2;
  return m;
}

// Explicit scene-local surface layers. There is exactly ONE base ground PlaneGeometry:
// the dark grass surface at Y=0. No second lawn/earth sheet is stacked over it.
// Asphalt is lifted to Y=0.04, paint to Y=0.06 and sidewalks to Y=0.08.
const WORLD_GROUND_Y = 0.000;
const ROAD_Y = 0.040;
const ROAD_MARKING_Y = 0.060;
const SIDEWALK_Y = 0.080;
const worldGroundPlane = addPlane(WORLD.width, WORLD.depth, grassMat, WORLD.width/2, WORLD.depth/2, WORLD_GROUND_Y);
worldGroundPlane.name = 'WorldGroundPlane';
worldGroundPlane.userData.surfaceRole = 'single-world-ground';
worldGroundPlane.userData.surfaceY = WORLD_GROUND_Y;
const roadRows = [ {z:310,w:112/CITY_SCALE}, {z:575,w:108/CITY_SCALE}, {z:845,w:84/CITY_SCALE} ];
const roadCols = [ {x:550,w:108/CITY_SCALE}, {x:1000,w:108/CITY_SCALE} ];

// Build the complete road network explicitly. The previous scene declared road
// materials and lane markings but never laid the main asphalt planes, so the
// grass base remained visible through every city street.
function splitRoadAxis(length, blockedRanges) {
  const ranges=blockedRanges.map(([a,b])=>[Math.max(0,a),Math.min(length,b)]).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]);
  const out=[];let cursor=0;
  for(const [a,b] of ranges){if(a>cursor+0.01)out.push([cursor,a]);cursor=Math.max(cursor,b);}
  if(cursor<length-0.01)out.push([cursor,length]);
  return out;
}
const colBlocks=roadCols.map(r=>[r.x-r.w/2,r.x+r.w/2]);
const rowBlocks=roadRows.map(r=>[r.z-r.w/2,r.z+r.w/2]);
// Road strips stop at junction edges; dedicated asphalt patches close every intersection.
for(const r of roadRows){
  for(const [a,b] of splitRoadAxis(WORLD.width,colBlocks))
    addPlane(b-a,r.w,roadMat,(a+b)/2,r.z,ROAD_Y);
}
for(const r of roadCols){
  for(const [a,b] of splitRoadAxis(WORLD.depth,rowBlocks))
    addPlane(r.w,b-a,roadMat,r.x,(a+b)/2,ROAD_Y);
}
// Fill every road intersection explicitly. The horizontal and vertical strips are
// split at each other to avoid coplanar overlap; without these junction patches the
// underlying lawn was visible as green rectangles in the middle of crossings.
for(const row of roadRows)for(const col of roadCols){
  addPlane(col.w,row.w,roadMat,col.x,row.z,ROAD_Y);
}

// Wide continuous sidewalks, interrupted only where a perpendicular road crosses.
// Sidewalk slabs are separated from asphalt by raised kerbs and use a distinct Y layer.
const SIDEWALK_WIDTH=32/CITY_SCALE;
const CURB_HEIGHT=0.78;
const sidewalkRanges=[];
for(const r of roadRows){
  const segments=splitRoadAxis(WORLD.width,colBlocks);
  for(const side of [-1,1]){
    const zEdge=r.z+side*r.w/2;
    const zWalk=zEdge+side*(SIDEWALK_WIDTH/2+1.15);
    for(const [a,b] of segments){
      addPlane(b-a,SIDEWALK_WIDTH,sidewalkMat,(a+b)/2,zWalk,SIDEWALK_Y);
      const curb=addMesh(new THREE.BoxGeometry(b-a,CURB_HEIGHT,1.8),curbMat,(a+b)/2,CURB_HEIGHT/2,zEdge+side*0.15,scene,true,true);
      sidewalkRanges.push({axis:'x',a,b,center:zWalk,edge:zEdge});
    }
  }
}
for(const r of roadCols){
  const segments=splitRoadAxis(WORLD.depth,rowBlocks);
  for(const side of [-1,1]){
    const xEdge=r.x+side*r.w/2;
    const xWalk=xEdge+side*(SIDEWALK_WIDTH/2+1.15);
    for(const [a,b] of segments){
      addPlane(SIDEWALK_WIDTH,b-a,sidewalkMat,xWalk,(a+b)/2,SIDEWALK_Y);
      addMesh(new THREE.BoxGeometry(1.8,CURB_HEIGHT,b-a),curbMat,xEdge+side*0.15,CURB_HEIGHT/2,(a+b)/2,scene,true,true);
      sidewalkRanges.push({axis:'z',a,b,center:xWalk,edge:xEdge});
    }
  }
}
// Corner pads connect the sidewalk segments cleanly around both signalised junctions.
for(const row of roadRows)for(const col of roadCols){
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const x=col.x+sx*(col.w/2+SIDEWALK_WIDTH/2+1.15);
    const z=row.z+sz*(row.w/2+SIDEWALK_WIDTH/2+1.15);
    addPlane(SIDEWALK_WIDTH,SIDEWALK_WIDTH,sidewalkMat,x,z,SIDEWALK_Y);
  }
}
// Dedicated taxi access lane meets the northern edge of the parking lot exactly;
// it must not overlap the parking slab, otherwise different materials can Z-fight.
const taxiLaneStart=845+roadRows[2].w/2;
const taxiLaneEnd=925;
addPlane(84/CITY_SCALE,taxiLaneEnd-taxiLaneStart,roadMat,857,(taxiLaneStart+taxiLaneEnd)/2,ROAD_Y);
// Batch all repeated lane paint in InstancedMeshes. Crosswalk/road paint is visual only,
// flat to the asphalt and never participates in collision or vehicle physics.
const markDummy=new THREE.Object3D();
const horizontalDashes=[],verticalDashes=[],taxiDashes=[],horizontalEdges=[],verticalEdges=[];
for(const r of roadRows){
  for(let x=24;x<WORLD.width-12;x+=66){markDummy.position.set(x,ROAD_MARKING_Y,r.z);markDummy.rotation.set(0,0,0);markDummy.updateMatrix();horizontalDashes.push(markDummy.matrix.clone());}
  for(const sign of [-1,1]){markDummy.position.set(WORLD.width/2,ROAD_MARKING_Y,r.z+sign*(r.w/2-5));markDummy.updateMatrix();horizontalEdges.push(markDummy.matrix.clone());}
}
for(const r of roadCols){
  for(let z=25;z<WORLD.depth-12;z+=66){markDummy.position.set(r.x,ROAD_MARKING_Y,z);markDummy.updateMatrix();verticalDashes.push(markDummy.matrix.clone());}
  for(const sign of [-1,1]){markDummy.position.set(r.x+sign*(r.w/2-5),ROAD_MARKING_Y,WORLD.depth/2);markDummy.updateMatrix();verticalEdges.push(markDummy.matrix.clone());}
}
for(let z=852;z<taxiLaneEnd;z+=32){markDummy.position.set(857,ROAD_MARKING_Y,z);markDummy.updateMatrix();taxiDashes.push(markDummy.matrix.clone());}
function addInstancedMark(geometry,material,matrices){
  const mesh=new THREE.InstancedMesh(geometry,material,matrices.length);
  matrices.forEach((matrix,index)=>mesh.setMatrixAt(index,matrix));
  mesh.instanceMatrix.needsUpdate=true;mesh.castShadow=false;mesh.receiveShadow=false;scene.add(mesh);return mesh;
}
addInstancedMark(new THREE.BoxGeometry(30,0.018,0.9),yellowLineMat,horizontalDashes);
addInstancedMark(new THREE.BoxGeometry(0.9,0.018,30),yellowLineMat,verticalDashes);
addInstancedMark(new THREE.BoxGeometry(2/CITY_SCALE,0.018,15/CITY_SCALE),yellowLineMat,taxiDashes);
addInstancedMark(new THREE.BoxGeometry(WORLD.width,0.012,0.55),lineMat,horizontalEdges);
addInstancedMark(new THREE.BoxGeometry(0.55,0.012,WORLD.depth),lineMat,verticalEdges);

// Flush cast-iron drain grates at selected curb edges; kept away from zebra approaches.
const drainDummy=new THREE.Object3D(),drainMatrices=[];
for(const r of roadRows)for(const x of [230,390,760,900,1220,1450])for(const side of [-1,1]){
  drainDummy.position.set(x,ROAD_Y+0.006,r.z+side*(r.w/2-3));drainDummy.rotation.set(0,0,0);drainDummy.updateMatrix();drainMatrices.push(drainDummy.matrix.clone());
}
const drainMat=new THREE.MeshStandardMaterial({color:0x343b3e,metalness:0.72,roughness:0.78});
const drainMesh=new THREE.InstancedMesh(new THREE.BoxGeometry(8,0.008,1.5),drainMat,drainMatrices.length);
drainMatrices.forEach((m,i)=>drainMesh.setMatrixAt(i,m));drainMesh.instanceMatrix.needsUpdate=true;drainMesh.castShadow=false;scene.add(drainMesh);

// One consistent zebra system: every crossing is flat and consists of white
// bars spanning the full carriageway, with one orientation per road axis.
const zebraMaterial = new THREE.MeshStandardMaterial({
  color:0xe7e5dc, roughness:0.96, metalness:0, side:THREE.DoubleSide,
  polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1
});
const zebraDummy=new THREE.Object3D();
const mainJunctions=[{x:550,z:575},{x:1000,z:575}];
const zebraBar=4.4, zebraPitch=6.4, zebraN=7;
const zebraGeoHorizontal=new THREE.PlaneGeometry(zebraBar,roadRows[1].w-6);
const zebraGeoVertical=new THREE.PlaneGeometry(roadCols[0].w-6,zebraBar);
const zebraH=new THREE.InstancedMesh(zebraGeoHorizontal,zebraMaterial,zebraN*mainJunctions.length*2);
const zebraV=new THREE.InstancedMesh(zebraGeoVertical,zebraMaterial,zebraN*mainJunctions.length*2);
let zhi=0,zvi=0;
for(const junction of mainJunctions){
  const col=roadCols.find(r=>Math.abs(r.x-junction.x)<1),row=roadRows.find(r=>Math.abs(r.z-junction.z)<1);
  for(const side of [-1,1]){
    const crossingX=junction.x+side*(col.w/2+10);
    for(let i=0;i<zebraN;i++){
      zebraDummy.position.set(crossingX+(i-(zebraN-1)/2)*zebraPitch,ROAD_MARKING_Y,junction.z);
      zebraDummy.rotation.set(-Math.PI/2,0,0);zebraDummy.updateMatrix();zebraH.setMatrixAt(zhi++,zebraDummy.matrix);
    }
  }
  for(const side of [-1,1]){
    const crossingZ=junction.z+side*(row.w/2+10);
    for(let i=0;i<zebraN;i++){
      zebraDummy.position.set(junction.x,ROAD_MARKING_Y,crossingZ+(i-(zebraN-1)/2)*zebraPitch);
      zebraDummy.rotation.set(-Math.PI/2,0,0);zebraDummy.updateMatrix();zebraV.setMatrixAt(zvi++,zebraDummy.matrix);
    }
  }
}
zebraH.instanceMatrix.needsUpdate=true;zebraV.instanceMatrix.needsUpdate=true;
zebraH.castShadow=false;zebraH.receiveShadow=false;zebraV.castShadow=false;zebraV.receiveShadow=false;
scene.add(zebraH,zebraV);

// The park uses the continuous WORLD_GROUND_Y surface above; no duplicate coplanar grass plane is created.
function makeBarkMaps(){
  const c=document.createElement('canvas');c.width=512;c.height=512;const g=c.getContext('2d');
  const base=g.createLinearGradient(0,0,512,0);base.addColorStop(0,'#39291e');base.addColorStop(.28,'#76543a');base.addColorStop(.58,'#5b3d2b');base.addColorStop(1,'#30261e');g.fillStyle=base;g.fillRect(0,0,512,512);
  let seed=45117;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<320;i++){const x=rnd()*512,w=.5+rnd()*4;g.globalAlpha=.08+rnd()*.2;g.strokeStyle=rnd()>.5?'#d3a477':'#170f0b';g.lineWidth=w;g.beginPath();g.moveTo(x,0);g.bezierCurveTo(x+(rnd()-.5)*18,150,x+(rnd()-.5)*20,350,x+(rnd()-.5)*12,512);g.stroke();}
  for(let i=0;i<35;i++){const x=rnd()*512,y=rnd()*512;g.globalAlpha=.1;g.strokeStyle='#24170f';g.lineWidth=1+rnd()*1.8;g.beginPath();g.ellipse(x,y,2+rnd()*5,5+rnd()*14,rnd(),0,Math.PI*2);g.stroke();}
  g.globalAlpha=1;const color=new THREE.CanvasTexture(c);color.colorSpace=THREE.SRGBColorSpace;color.wrapS=color.wrapT=THREE.RepeatWrapping;color.repeat.set(1,1);color.anisotropy=8;
  const normal=canvasHeightToNormal(c,.7);return {color,normal};
}
const barkMaps=makeBarkMaps();
const woodMat = new THREE.MeshStandardMaterial({map:barkMaps.color,normalMap:barkMaps.normal,normalScale:new THREE.Vector2(.45,.3),color:0xffffff,roughness:0.96});
const leafMats = [0x294b2d,0x38613a,0x4a7140,0x587d49,0x687f4c].map(c=>new THREE.MeshStandardMaterial({color:c,roughness:0.98,metalness:0}));
const treeTrunkGeo=new THREE.CylinderGeometry(1.15,2.75,36,16,5);
const treeBranchMaterial=woodMat;
function makeNaturalFoliageGeometry(radius=1) {
  const geo=new THREE.IcosahedronGeometry(radius,3);
  const pos=geo.attributes.position;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    const n=1
      +0.075*Math.sin(x*1.7+z*1.15)*Math.cos(y*1.9)
      +0.045*Math.sin(z*2.7-y*1.4)
      +0.028*Math.cos(x*3.8+y*2.3);
    pos.setXYZ(i,x*n,y*n,z*n);
  }
  pos.needsUpdate=true;geo.computeVertexNormals();return geo;
}
const treeLeafGeo=makeNaturalFoliageGeometry(1);
const treeLeafPalette=[0x24482d,0x315c35,0x3f6c3e,0x527b47,0x668750,0x789457].map(color=>
  new THREE.MeshStandardMaterial({color,roughness:0.94,metalness:0,vertexColors:false})
);
function addTreeBranch(parent,start,end,radius){
  const a=new THREE.Vector3(...start),b=new THREE.Vector3(...end),direction=b.clone().sub(a),length=direction.length();
  const branch=new THREE.Mesh(new THREE.CylinderGeometry(radius*.48,radius,length,10,2),treeBranchMaterial);
  branch.position.copy(a).add(b).multiplyScalar(.5);
  branch.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());
  branch.castShadow=true;branch.receiveShadow=true;parent.add(branch);return branch;
}
function createTree(x,z,scale=1,variant=0) {
  const group=new THREE.Group();
  group.name=`Tree_${variant}`;
  group.position.set(x,WORLD_GROUND_Y,z);
  group.scale.setScalar(scale);
  group.rotation.set(0,0,0);

  // Flared root collar and a single vertical trunk. Both bottoms touch Y=0.
  const rootFlare=new THREE.Mesh(new THREE.CylinderGeometry(2.3,5.0,7,20,3),woodMat);
  rootFlare.position.set(0,3.5,0);
  rootFlare.castShadow=true;rootFlare.receiveShadow=true;group.add(rootFlare);
  const trunk=new THREE.Mesh(treeTrunkGeo,woodMat);
  trunk.position.set(0,18,0);
  trunk.castShadow=true;trunk.receiveShadow=true;group.add(trunk);

  // Main boughs rise outward from the trunk; every branch is aligned between
  // two explicit local-space points, never rotated as a whole tree.
  const branchSpecs=[
    [[0,18,0],[-8,34,2],1.65], [[0,20,0],[8,36,1],1.55],
    [[0,23,0],[-5,39,-8],1.25], [[0,25,0],[6,41,8],1.2],
    [[0,28,0],[-2,44,6],0.95], [[0,28,0],[3,44,-6],0.95]
  ];
  for(const [a,b,r] of branchSpecs)addTreeBranch(group,a,b,r);

  // Four dense tiers of foliage. Each tier uses a large central crown and
  // overlapping satellite clusters so no bare branch silhouette remains.
  const tiers=[
    {y:32,r:13.0,side:7.0},
    {y:42,r:11.5,side:6.2},
    {y:52,r:9.4,side:5.1},
    {y:61,r:7.1,side:3.8}
  ];
  tiers.forEach((tier,tierIndex)=>{
    const clusters=[
      [0,0,0,1.0],[-tier.side,0,1,.80],[tier.side,.2,-1,.83],
      [0,-.5,tier.side,.79],[1,.3,-tier.side,.80]
    ];
    clusters.forEach(([ox,oy,oz,k],clusterIndex)=>{
      const leaves=new THREE.Mesh(treeLeafGeo,treeLeafPalette[(variant+tierIndex+clusterIndex)%treeLeafPalette.length]);
      const radius=tier.r*k;
      leaves.position.set(ox, tier.y+oy, oz);
      leaves.scale.set(radius*1.05,radius*.84,radius*.98);
      leaves.rotation.set(0,(variant*.71+tierIndex*1.19+clusterIndex*1.73)%(Math.PI*2),0);
      leaves.castShadow=true;leaves.receiveShadow=true;
      group.add(leaves);
    });
  });
  // Two smaller crown caps close gaps above the upper branches.
  for(let i=0;i<2;i++){
    const cap=new THREE.Mesh(treeLeafGeo,treeLeafPalette[(variant+i+3)%treeLeafPalette.length]);
    cap.position.set(i===0?-3.0:3.2,66+i*.8,i===0?1.5:-1.5);
    cap.scale.set(5.8,5.0,5.5);
    cap.castShadow=true;cap.receiveShadow=true;group.add(cap);
  }

  group.rotation.x=0;group.rotation.z=0;
  group.userData={assetType:'tree',groundY:WORLD_GROUND_Y,trunkAxis:'Y'};
  scene.add(group);
  return group;
}
[
 [320,685,0.9,0],[370,690,1.05,1],[425,685,0.95,2],[430,720,0.85,1],
 [320,745,1.0,3],[360,750,0.9,2],[405,750,1.0,0],[430,740,1.0,1]
].forEach(v=>createTree(...v));

// Street lamps are built as one hierarchy: ground-mounted pole -> top mount -> arm/head.
// All geometry uses local Y as its vertical axis and the root remains at world Y=0.
const poleMat = new THREE.MeshStandardMaterial({color:0x27343b,metalness:0.68,roughness:0.38});
const lampHousingMat = new THREE.MeshStandardMaterial({color:0x35434b,metalness:0.58,roughness:0.42});
const lampMat = new THREE.MeshPhysicalMaterial({color:0xfff3d2,emissive:0xffd78a,emissiveIntensity:1.35,roughness:0.28,metalness:0.04,clearcoat:0.7});
const LAMP_POLE_HEIGHT=34;
function createLamp(x,z,rotation=0) {
  const root=new THREE.Group();
  root.name='StreetLamp';
  root.position.set(x,SIDEWALK_Y,z);
  root.rotation.set(0,rotation,0);

  const poleAssembly=new THREE.Group();
  poleAssembly.name='PoleAssembly';
  poleAssembly.position.set(0,0,0);
  poleAssembly.rotation.set(0,0,0);
  root.add(poleAssembly);

  // Base spans Y=0..1.2. Shaft spans Y=1.2..34 exactly.
  addMesh(new THREE.CylinderGeometry(2.0,2.65,1.2,20,2),poleMat,0,0.6,0,poleAssembly,true,true);
  const shaftHeight=LAMP_POLE_HEIGHT-1.2;
  const shaft=new THREE.Mesh(new THREE.CylinderGeometry(0.56,1.02,shaftHeight,16,6),poleMat);
  shaft.name='VerticalLampPole';
  shaft.position.set(0,1.2+shaftHeight/2,0);
  shaft.rotation.set(0,0,0);
  shaft.castShadow=true;shaft.receiveShadow=true;
  poleAssembly.add(shaft);

  const poleCap=new THREE.Mesh(new THREE.CylinderGeometry(0.62,0.72,0.8,14),lampHousingMat);
  poleCap.position.set(0,LAMP_POLE_HEIGHT-0.1,0);
  poleCap.castShadow=true;poleCap.receiveShadow=true;
  poleAssembly.add(poleCap);

  // The lamp head is parented to the exact top of the pole, not positioned
  // independently with scene-space offsets. Its complete assembly follows yaw only.
  const headAssembly=new THREE.Group();
  headAssembly.name='LampHeadAssembly';
  headAssembly.position.set(0,LAMP_POLE_HEIGHT,0);
  headAssembly.rotation.set(0,0,0);
  poleAssembly.add(headAssembly);

  const arm=new THREE.Mesh(new THREE.CylinderGeometry(0.30,0.46,9.2,14,2),poleMat);
  arm.position.set(4.05,0.35,-1.05);
  arm.rotation.set(0,0,Math.PI/2);
  arm.castShadow=true;arm.receiveShadow=true;
  headAssembly.add(arm);

  const housing=new THREE.Mesh(new RoundedBoxGeometry(8.4,1.7,3.8,4,0.28),lampHousingMat);
  housing.position.set(8.1,0.42,-1.05);
  housing.castShadow=true;housing.receiveShadow=true;
  headAssembly.add(housing);

  const diffuser=new THREE.Mesh(new RoundedBoxGeometry(7.25,0.22,3.05,4,0.08),lampMat);
  diffuser.position.set(8.1,-0.55,-1.05);
  diffuser.castShadow=false;diffuser.receiveShadow=false;
  headAssembly.add(diffuser);

  const capLine=new THREE.Mesh(new THREE.BoxGeometry(7.8,0.16,3.25),poleMat);
  capLine.position.set(8.1,1.25,-1.05);
  capLine.castShadow=true;capLine.receiveShadow=true;
  headAssembly.add(capLine);

  root.userData={assetType:'streetLamp',groundY:SIDEWALK_Y,poleHeight:LAMP_POLE_HEIGHT,headAnchorY:LAMP_POLE_HEIGHT};
  scene.add(root);
  return root;
}
for (const road of roadRows) for (const x of [140,360,730,880,1160,1400]) {
  if (!(road.z===845 && x>900)) for(const side of [-1,1])
    createLamp(x,road.z+side*(road.w/2+SIDEWALK_WIDTH/2+1.15),0);
}
for (const road of roadCols) for (const z of [130,465,720]) for(const side of [-1,1])
  createLamp(road.x+side*(road.w/2+SIDEWALK_WIDTH/2+1.15),z,Math.PI/2);

// Only tree geometry is instantiated on green verges. Street lamps remain on paved sidewalks.
function onCarriageway(x,z,margin=0){
  return roadRows.some(r=>Math.abs(z-r.z)<=r.w/2+margin)
    || roadCols.some(r=>Math.abs(x-r.x)<=r.w/2+margin)
    || (Math.abs(x-857)<=42/CITY_SCALE+margin&&z>=845- margin&&z<=1000+margin);
}
function clearForRoadsideTree(x,z,pad=24){
  if(onCarriageway(x,z,10))return false;
  if(BUILDINGS.some(b=>x>b.x-pad&&x<b.x+b.w+pad&&z>b.z-pad&&z<b.z+b.d+pad))return false;
  if(Math.hypot(x-380,z-718)<105)return false;
  return true;
}
const roadsideTrees=[];
for(const r of roadRows){
  for(const side of [-1,1]){
    const z=r.z+side*(r.w/2+SIDEWALK_WIDTH/2+25);
    for(const x of [90,250,435,690,900,1180,1450]) if(clearForRoadsideTree(x,z,34))roadsideTrees.push([x,z]);
  }
}
for(const r of roadCols){
  for(const side of [-1,1]){
    const x=r.x+side*(r.w/2+SIDEWALK_WIDTH/2+25);
    for(const z of [100,250,430,700,900]) if(clearForRoadsideTree(x,z,34))roadsideTrees.push([x,z]);
  }
}
const vergeTreeTrunk=new THREE.InstancedMesh(new THREE.CylinderGeometry(1.15,3.5,25,16,5),woodMat,roadsideTrees.length);
const propDummy=new THREE.Object3D();
const leafClusterGeometry=makeNaturalFoliageGeometry(7.8);
const leafClusterMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.99,metalness:0});
const clustersPerTree=11;
const leafClusterCount=roadsideTrees.length*clustersPerTree;
const vergeTreeCanopy=new THREE.InstancedMesh(leafClusterGeometry,leafClusterMaterial,leafClusterCount);
const foliageColors=[0x294d30,0x355f37,0x416c3e,0x527746,0x63824d,0x718c50];
let leafIndex=0;
const canopyLayout=[[0,34,0,1.12],[-7,29,1,.86],[7,30,2,.9],[0,42,-2,.82],[-9,38,3,.77],[9,38,-4,.79],[-2,27,8,.8],[1,30,-9,.82],[-5,45,1,.62],[6,44,3,.64],[0,36,9,.72]];
roadsideTrees.forEach(([x,z],i)=>{
  propDummy.position.set(x,12.5+WORLD_GROUND_Y,z);propDummy.scale.set(1,1,1);propDummy.rotation.set(0,0,0);propDummy.updateMatrix();vergeTreeTrunk.setMatrixAt(i,propDummy.matrix);
  for(let j=0;j<canopyLayout.length;j++){
    const [ox,oy,oz,k]=canopyLayout[j];
    propDummy.position.set(x+ox+(i%3-1)*1.2,oy+WORLD_GROUND_Y+(i%2)*1.1,z+oz);
    propDummy.scale.set(k*(1.16+(i%3)*.05),k*(.87+(j%2)*.12),k*(.84+(j%4)*.04));
    propDummy.rotation.set(0,(i*1.31+j*1.73)%(Math.PI*2),0);propDummy.updateMatrix();
    vergeTreeCanopy.setMatrixAt(leafIndex,propDummy.matrix);
    vergeTreeCanopy.setColorAt(leafIndex,new THREE.Color(foliageColors[(i+j)%foliageColors.length]));leafIndex++;
  }
});
vergeTreeTrunk.instanceMatrix.needsUpdate=true;vergeTreeCanopy.instanceMatrix.needsUpdate=true;
vergeTreeCanopy.instanceColor.needsUpdate=true;
vergeTreeTrunk.castShadow=true;vergeTreeTrunk.receiveShadow=true;vergeTreeCanopy.castShadow=true;vergeTreeCanopy.receiveShadow=true;
scene.add(vergeTreeTrunk,vergeTreeCanopy);

function makeTextTexture(text, width=512, height=96, background='#172638', foreground='#fff5db') {
  const c=document.createElement('canvas');c.width=width;c.height=height;
  const g=c.getContext('2d');
  g.fillStyle=background;g.beginPath();g.roundRect(4,4,width-8,height-8,18);g.fill();
  g.strokeStyle='rgba(255,255,255,.38)';g.lineWidth=4;g.stroke();
  g.fillStyle=foreground;g.font='800 37px system-ui, sans-serif';g.textAlign='center';g.textBaseline='middle';
  g.fillText(text,width/2,height/2,width-32);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;
}
// Procedural architectural glazing: deep neutral tint, broad sky reflections,
// subtle vertical building reflections and a dedicated low-roughness map.
function makeArchitecturalGlassMaps(){
  const size=256;
  const colorCanvas=document.createElement('canvas');
  const roughCanvas=document.createElement('canvas');
  colorCanvas.width=colorCanvas.height=roughCanvas.width=roughCanvas.height=size;
  const cg=colorCanvas.getContext('2d'),rg=roughCanvas.getContext('2d');
  const gradient=cg.createLinearGradient(0,0,size,size);
  gradient.addColorStop(0,'#15242d');
  gradient.addColorStop(.24,'#304954');
  gradient.addColorStop(.48,'#1b303a');
  gradient.addColorStop(.72,'#263e48');
  gradient.addColorStop(1,'#101d25');
  cg.fillStyle=gradient;cg.fillRect(0,0,size,size);
  // Soft bands are reflected buildings/sky, not bright white cartoon panes.
  for(let i=0;i<9;i++){
    const x=8+i*31;
    cg.globalAlpha=.07+(i%3)*.025;
    cg.fillStyle=i%2?'#b7d0d4':'#819ba5';
    cg.fillRect(x,0,7+(i%3)*4,size);
  }
  cg.globalAlpha=.18;
  const reflection=cg.createLinearGradient(0,0,size*.72,size);
  reflection.addColorStop(0,'rgba(215,234,235,0)');
  reflection.addColorStop(.44,'rgba(215,234,235,.52)');
  reflection.addColorStop(.58,'rgba(215,234,235,.08)');
  reflection.addColorStop(1,'rgba(215,234,235,0)');
  cg.fillStyle=reflection;cg.fillRect(0,0,size,size);
  cg.globalAlpha=.22;cg.fillStyle='#09131a';cg.fillRect(0,size*.88,size,size*.12);
  cg.globalAlpha=.12;cg.strokeStyle='#d6e6e4';cg.lineWidth=1.2;
  for(let y=12;y<size;y+=52){cg.beginPath();cg.moveTo(0,y);cg.lineTo(size,y+8);cg.stroke();}
  cg.globalAlpha=1;
  rg.fillStyle='#343434';rg.fillRect(0,0,size,size);
  for(let i=0;i<1700;i++){
    const x=(i*73)%size,y=(i*137)%size,v=28+(i%5)*5;
    rg.globalAlpha=.12;rg.fillStyle=`rgb(${v},${v},${v})`;rg.fillRect(x,y,1+(i%3),1+(i%2));
  }
  rg.globalAlpha=1;
  const color=new THREE.CanvasTexture(colorCanvas);color.colorSpace=THREE.SRGBColorSpace;color.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);
  const rough=new THREE.CanvasTexture(roughCanvas);rough.colorSpace=THREE.NoColorSpace;rough.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);
  return {color,rough};
}
const architecturalGlassMaps=makeArchitecturalGlassMaps();

// Fine plaster/concrete grain shared across facades to break the flat plastic look.
function makeFacadeMaps(){
  const size=512, colorCanvas=document.createElement('canvas'), roughCanvas=document.createElement('canvas'), heightCanvas=document.createElement('canvas');
  colorCanvas.width=colorCanvas.height=roughCanvas.width=roughCanvas.height=heightCanvas.width=heightCanvas.height=size;
  const cg=colorCanvas.getContext('2d'), rg=roughCanvas.getContext('2d'), hg=heightCanvas.getContext('2d');
  cg.fillStyle='#bdbbb2';cg.fillRect(0,0,size,size);rg.fillStyle='#c9c9c9';rg.fillRect(0,0,size,size);hg.fillStyle='#808080';hg.fillRect(0,0,size,size);
  let seed=428191;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  // Broad, low-contrast mineral stains and weathering clouds.
  for(let i=0;i<88;i++){
    const x=rnd()*size,y=rnd()*size,r=12+rnd()*92;
    const gradient=cg.createRadialGradient(x,y,2,x,y,r);
    const dark=rnd()>.5;
    gradient.addColorStop(0,dark?'rgba(67,72,70,.13)':'rgba(244,239,222,.20)');
    gradient.addColorStop(1,'rgba(130,128,118,0)');
    cg.fillStyle=gradient;cg.beginPath();cg.arc(x,y,r,0,Math.PI*2);cg.fill();
  }
  // Fine aggregate and independently varied roughness/height information.
  for(let i=0;i<26000;i++){
    const x=rnd()*size,y=rnd()*size,r=.25+rnd()*1.7,v=Math.floor(152+rnd()*85);
    cg.globalAlpha=.025+rnd()*.11;cg.fillStyle=`rgb(${v},${v},${v-4})`;cg.fillRect(x,y,r,r);
    rg.globalAlpha=.06+rnd()*.24;const q=Math.floor(130+rnd()*115);rg.fillStyle=`rgb(${q},${q},${q})`;rg.fillRect(x,y,r*1.4,r*1.4);
    hg.globalAlpha=.05+rnd()*.2;const hv=Math.floor(95+rnd()*70);hg.fillStyle=`rgb(${hv},${hv},${hv})`;hg.fillRect(x,y,r*1.3,r*1.3);
  }
  // Rain streaks, facade panel joints and subtle dirt accumulated close to grade.
  for(let i=0;i<72;i++){
    const x=rnd()*size,y=rnd()*size*.8,len=18+rnd()*150,w=.35+rnd()*1.4;
    cg.globalAlpha=.025+rnd()*.075;cg.strokeStyle=rnd()>.5?'#37403f':'#f0eee6';cg.lineWidth=w;cg.beginPath();cg.moveTo(x,y);cg.lineTo(x+(rnd()-.5)*3,y+len);cg.stroke();
  }
  cg.globalAlpha=.1;cg.strokeStyle='#6d716b';cg.lineWidth=1;
  for(let y=64;y<size;y+=64){cg.beginPath();cg.moveTo(0,y);cg.lineTo(size,y);cg.stroke();}
  for(let x=64;x<size;x+=128){cg.beginPath();cg.moveTo(x,0);cg.lineTo(x,size);cg.stroke();}
  const grime=cg.createLinearGradient(0,size*.65,0,size);grime.addColorStop(0,'rgba(40,43,40,0)');grime.addColorStop(1,'rgba(40,43,40,.20)');cg.fillStyle=grime;cg.fillRect(0,size*.65,size,size*.35);
  cg.globalAlpha=rg.globalAlpha=hg.globalAlpha=1;
  const color=new THREE.CanvasTexture(colorCanvas);color.colorSpace=THREE.SRGBColorSpace;color.wrapS=color.wrapT=THREE.RepeatWrapping;color.repeat.set(2,1.5);color.anisotropy=8;
  const rough=new THREE.CanvasTexture(roughCanvas);rough.colorSpace=THREE.NoColorSpace;rough.wrapS=rough.wrapT=THREE.RepeatWrapping;rough.repeat.set(2,1.5);rough.anisotropy=8;
  const normal=canvasHeightToNormal(heightCanvas,.78);normal.repeat.set(2,1.5);
  return {color,rough,normal};
}
const facadeMaps=makeFacadeMaps();
const signMatCache=new Map();
function createBuilding(def) {
  const group=new THREE.Group();
  group.position.set(def.x,0,def.z);
  const facade=new THREE.MeshStandardMaterial({color:def.color,map:facadeMaps.color,roughnessMap:facadeMaps.rough,normalMap:facadeMaps.normal,normalScale:new THREE.Vector2(.34,.34),roughness:0.91,metalness:0.025,envMapIntensity:0.58});
  const trim=new THREE.MeshStandardMaterial({color:def.trim,roughness:0.62});
  const base=new THREE.MeshStandardMaterial({color:0xc8c4b8,map:facadeMaps.color,roughnessMap:facadeMaps.rough,normalMap:facadeMaps.normal,normalScale:new THREE.Vector2(.22,.22),roughness:.96,metalness:.01});
  const windowFrameMat=new THREE.MeshStandardMaterial({color:0x252f35,metalness:0.62,roughness:0.38,envMapIntensity:0.8});
  const glass=new THREE.MeshPhysicalMaterial({color:0xffffff,map:architecturalGlassMaps.color,roughnessMap:architecturalGlassMaps.rough,metalness:0.22,roughness:0.16,emissive:0x08131a,emissiveIntensity:0.025,clearcoat:1,clearcoatRoughness:0.08,envMapIntensity:1.85,reflectivity:1});
  // Raised foundation, main facade and roof parapet.
  addMesh(new RoundedBoxGeometry(def.w+8,4,def.d+8,3,1.1),base,def.w/2,2,def.d/2,group,true,true);
  addMesh(new RoundedBoxGeometry(def.w,def.h,def.d,4,1.5),facade,def.w/2,def.h/2+4,def.d/2,group,true,true);
  addMesh(new RoundedBoxGeometry(def.w+3,3,def.d+3,3,.8),trim,def.w/2,def.h+5,def.d/2,group,true,true);
  addMesh(new RoundedBoxGeometry(def.w+7,5,def.d+7,3,1.0),base,def.w/2,def.h+9,def.d/2,group,true,true);
  const bandMat=new THREE.MeshStandardMaterial({color:def.trim,roughness:0.62,metalness:0.12});
  for(let floor=1;floor<Math.max(2,Math.floor(def.h/30));floor++) {
    const y=4+floor*(def.h/Math.max(2,Math.floor(def.h/30)));
    addMesh(new THREE.BoxGeometry(def.w+1.5,0.8,def.d+1.5),bandMat,def.w/2,y,def.d/2,group,false,true);
  }
  // Ground-floor glazing, mullions and recessed entrance surround.
  const shopGlass=new THREE.MeshPhysicalMaterial({color:0xffffff,map:architecturalGlassMaps.color,roughnessMap:architecturalGlassMaps.rough,metalness:0.16,roughness:0.14,transparent:true,opacity:0.97,clearcoat:1,clearcoatRoughness:0.08,envMapIntensity:1.9,reflectivity:1});
  for(const sx of [def.w*0.18,def.w*0.82]) {
    addMesh(new THREE.BoxGeometry(Math.min(34,def.w*0.28),19,0.8),shopGlass,sx,14,def.d+0.82,group,false,true);
    addMesh(new THREE.BoxGeometry(1.0,19,1.0),trim,sx,14,def.d+1.34,group,false,false);
    addMesh(new THREE.BoxGeometry(Math.min(36,def.w*0.30),1.0,1.1),trim,sx,23.5,def.d+1.35,group,false,false);
  }
  addMesh(new THREE.BoxGeometry(36,32,2.2),base,def.w/2,19,def.d+1.0,group,false,true);
  addMesh(new THREE.BoxGeometry(25,25,1.0),glass,def.w/2,18,def.d+2.25,group,false,true);
  // Architectural pilasters, cornices and entrance canopy break up the simple block silhouette.
  const pilasterMat=new THREE.MeshStandardMaterial({color:def.trim,roughness:0.58,metalness:0.08});
  for(const x of [8,def.w-8]) addMesh(new THREE.BoxGeometry(4,def.h-10,5),pilasterMat,x,def.h/2+4,def.d+1.8,group,true,true);
  addMesh(new THREE.BoxGeometry(def.w+2,2.8,2.8),pilasterMat,def.w/2,def.h-1,def.d+1.6,group,true,true);
  const canopyMat=new THREE.MeshStandardMaterial({color:0x384a57,metalness:0.38,roughness:0.42});
  addMesh(new THREE.BoxGeometry(Math.min(56,def.w*0.45),3,14),canopyMat,def.w/2,17,def.d+7,group,true,true);
  addMesh(new THREE.BoxGeometry(Math.min(68,def.w*0.5),1.2,15),trim,def.w/2,15.1,def.d+7.2,group,false,false);
  for(const x of [5,def.w-5]) addMesh(new THREE.BoxGeometry(1.4,def.h+10,2.2),trim,x,def.h/2+4,def.d+3,group,false,true);
  // Instanced windows keep the detailed facades light for weaker GPUs.
  const floors=Math.max(2,Math.floor(def.h/25));
  const cols=Math.max(3,Math.floor(def.w/42));
  const rows=Math.max(2,Math.floor(def.d/48));
  const frontCount=cols*floors;
  const frameGeo=new THREE.BoxGeometry(22,15,0.65);
  const glassGeo=new THREE.BoxGeometry(18.5,11.5,0.35);
  const barGeo=new THREE.BoxGeometry(0.8,11.5,0.5);
  const frontFrames=new THREE.InstancedMesh(frameGeo,windowFrameMat,frontCount);
  const frontGlass=new THREE.InstancedMesh(glassGeo,glass,frontCount);
  const frontBars=new THREE.InstancedMesh(barGeo,windowFrameMat,frontCount);
  const dummy=new THREE.Object3D();
  let wi=0;
  for(let c=0;c<cols;c++) for(let r=0;r<floors;r++) {
    const wx=13+c*((def.w-26)/(cols-1));
    const wy=18+r*((def.h-35)/floors);
    const wz=def.d+0.72;
    dummy.position.set(wx,wy,wz);dummy.rotation.set(0,0,0);dummy.updateMatrix();frontFrames.setMatrixAt(wi,dummy.matrix);
    dummy.position.set(wx,wy,wz+0.42);dummy.updateMatrix();frontGlass.setMatrixAt(wi,dummy.matrix);
    dummy.position.set(wx,wy,wz+0.72);dummy.updateMatrix();frontBars.setMatrixAt(wi,dummy.matrix);
    wi++;
  }
  frontFrames.instanceMatrix.needsUpdate=true;
  frontGlass.instanceMatrix.needsUpdate=true;
  frontBars.instanceMatrix.needsUpdate=true;
  frontFrames.computeBoundingSphere();frontGlass.computeBoundingSphere();frontBars.computeBoundingSphere();
  frontFrames.castShadow=false;frontFrames.receiveShadow=true;
  frontGlass.castShadow=false;frontGlass.receiveShadow=true;
  frontBars.castShadow=false;frontBars.receiveShadow=true;
  group.add(frontFrames,frontGlass,frontBars);
  // Fine facade articulation: recessed vertical joints, floor lips, balcony rails and service details.
  const jointMat=new THREE.MeshStandardMaterial({color:0x4b555b,roughness:0.88,metalness:0.06});
  const ledgeMat=new THREE.MeshStandardMaterial({color:0xb9b7ad,roughness:0.86,metalness:0.025});
  const balconyMat=new THREE.MeshStandardMaterial({color:0x65747a,roughness:0.52,metalness:0.48});
  for(let x=22;x<def.w-10;x+=Math.max(34,def.w/5)){
    addMesh(new THREE.BoxGeometry(0.8,def.h-12,1.25),jointMat,x,def.h/2+4,def.d+1.18,group,false,true);
  }
  for(let floor=1;floor<Math.floor(def.h/28);floor++){
    const y=4+floor*28;
    addMesh(new THREE.BoxGeometry(def.w+2,0.85,2.4),ledgeMat,def.w/2,y,def.d+1.35,group,false,true);
    if(floor%2===1){
      for(let c=0;c<Math.max(2,Math.floor(def.w/68));c++){
        const bx=26+c*((def.w-52)/Math.max(1,Math.floor(def.w/68)-1));
        addMesh(new THREE.BoxGeometry(27,1.0,5.8),balconyMat,bx,y-2.6,def.d+4.2,group,false,true);
        addMesh(new THREE.BoxGeometry(27,1.2,.8),balconyMat,bx,y+1.6,def.d+7.0,group,false,true);
        for(const side of [-1,1])addMesh(new THREE.BoxGeometry(.75,4.2,.75),balconyMat,bx+side*12.2,y-.4,def.d+7.0,group,false,true);
      }
    }
  }
  // A second window row on the opposite side avoids blank toy-like walls when viewed from behind.
  const backFrames=new THREE.InstancedMesh(new THREE.BoxGeometry(22,15,.65),windowFrameMat,frontCount);
  const backGlass=new THREE.InstancedMesh(new THREE.BoxGeometry(18.5,11.5,.35),glass,frontCount);
  wi=0;
  for(let c=0;c<cols;c++)for(let r=0;r<floors;r++){
    const wx=13+c*((def.w-26)/(cols-1)),wy=18+r*((def.h-35)/floors);
    dummy.position.set(wx,wy,-.72);dummy.updateMatrix();backFrames.setMatrixAt(wi,dummy.matrix);
    dummy.position.set(wx,wy,-1.15);dummy.updateMatrix();backGlass.setMatrixAt(wi,dummy.matrix);wi++;
  }
  backFrames.instanceMatrix.needsUpdate=true;backGlass.instanceMatrix.needsUpdate=true;
  backFrames.castShadow=false;backGlass.castShadow=false;group.add(backFrames,backGlass);
  // Side windows are instanced too.
  const sideFrameGeo=new THREE.BoxGeometry(0.65,14,20);
  const sideGlassGeo=new THREE.BoxGeometry(0.35,10.5,16);
  const sideCount=floors*rows;
  const sideFrames=new THREE.InstancedMesh(sideFrameGeo,windowFrameMat,sideCount);
  const sideGlass=new THREE.InstancedMesh(sideGlassGeo,glass,sideCount);
  wi=0;
  for(let r=0;r<floors;r++) for(let c=0;c<rows;c++) {
    const wz=14+c*((def.d-28)/Math.max(1,rows-1));
    const wy=18+r*((def.h-35)/floors);
    dummy.position.set(-0.4,wy,wz);dummy.updateMatrix();sideFrames.setMatrixAt(wi,dummy.matrix);
    dummy.position.set(-0.82,wy,wz);dummy.updateMatrix();sideGlass.setMatrixAt(wi,dummy.matrix);
    wi++;
  }
  sideFrames.instanceMatrix.needsUpdate=true;
  sideGlass.instanceMatrix.needsUpdate=true;
  sideFrames.computeBoundingSphere();sideGlass.computeBoundingSphere();
  sideFrames.castShadow=false;sideFrames.receiveShadow=true;
  sideGlass.castShadow=false;sideGlass.receiveShadow=true;
  group.add(sideFrames,sideGlass);
  const rightSideFrames=new THREE.InstancedMesh(sideFrameGeo,windowFrameMat,sideCount);
  const rightSideGlass=new THREE.InstancedMesh(sideGlassGeo,glass,sideCount);
  wi=0;
  for(let r=0;r<floors;r++)for(let c=0;c<rows;c++){
    const wz=14+c*((def.d-28)/Math.max(1,rows-1));
    const wy=18+r*((def.h-35)/floors);
    dummy.position.set(def.w+.4,wy,wz);dummy.updateMatrix();rightSideFrames.setMatrixAt(wi,dummy.matrix);
    dummy.position.set(def.w+.82,wy,wz);dummy.updateMatrix();rightSideGlass.setMatrixAt(wi,dummy.matrix);wi++;
  }
  rightSideFrames.instanceMatrix.needsUpdate=true;rightSideGlass.instanceMatrix.needsUpdate=true;
  rightSideFrames.castShadow=false;rightSideGlass.castShadow=false;group.add(rightSideFrames,rightSideGlass);
  // Entrance: steps, glass door, canopy and columns.
  const doorX=def.w/2;
  addMesh(new THREE.BoxGeometry(30,28,1.2),trim,doorX,18,def.d+0.7,group,false,true);
  addMesh(new THREE.BoxGeometry(23,23,0.8),glass,doorX,17,def.d+1.4,group,false,true);
  addMesh(new THREE.BoxGeometry(44,3,12),trim,doorX,34,def.d+6,group,true,true);
  addMesh(new THREE.BoxGeometry(7,2,2),base,doorX-25,0.9,def.d+8,group,false,true);
  addMesh(new THREE.BoxGeometry(7,2,2),base,doorX+25,0.9,def.d+8,group,false,true);
  // Storefront strip and illuminated sign.
  const signKey=def.name;
  if(!signMatCache.has(signKey)) signMatCache.set(signKey,new THREE.MeshBasicMaterial({map:makeTextTexture(def.name),transparent:true,side:THREE.DoubleSide}));
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(Math.min(def.w-20,150),23),signMatCache.get(signKey));
  sign.position.set(doorX,def.h-8,def.d+2.0);group.add(sign);
  // Roof plant: HVAC cabinets, raised service plinths, ducts and a low safety rail.
  const unitMat=new THREE.MeshStandardMaterial({color:0x68747b,metalness:0.36,roughness:0.72});
  const ductMat=new THREE.MeshStandardMaterial({color:0x858b88,metalness:0.52,roughness:0.64});
  for(let i=0;i<3;i++){
    const ux=def.w*(.19+i*.30), uz=def.d*(i%2?.66:.34);
    addMesh(new THREE.BoxGeometry(19,1.4,18),base,ux,def.h+11,uz,group,false,true);
    addMesh(new THREE.BoxGeometry(15,7,13),unitMat,ux,def.h+15,uz,group,true,true);
    addMesh(new THREE.BoxGeometry(11,1.1,1.2),ductMat,ux,def.h+19.1,uz-7.2,group,false,true);
  }
  for(const side of [7,def.w-7]){
    const downpipe=addMesh(new THREE.CylinderGeometry(.75,.75,def.h-8,8),ductMat,side,def.h/2+3,def.d+3.2,group,false,true);
    downpipe.castShadow=false;
    addMesh(new THREE.BoxGeometry(3,2,4),unitMat,side,5,def.d+3.2,group,false,true);
  }
  scene.add(group);
  return group;
}

BUILDINGS.forEach(createBuilding);

// Residential plots: all parcels are placed on grass between the street corridors.
const HOME_LOTS = [
  ...[50,135,220].flatMap(z=>[340,440].map(x=>({x,z}))),
  ...[50,135,220].flatMap(z=>[1355,1455,1550].map(x=>({x,z}))),
  {x:340,z:470},{x:440,z:470},{x:900,z:470},{x:900,z:735},
  ...[55,150,245,340,435].map(x=>({x,z:940})),
  ...[1105,1205,1305,1405,1505].map(x=>({x,z:940}))
];
const houseObjects=new Map();
const homeBodyMat=new THREE.MeshStandardMaterial({color:0xe0d4bc,roughness:0.88});
const homeRoofMat=new THREE.MeshStandardMaterial({color:0x694b3f,roughness:0.92});
const homeTrimMat=new THREE.MeshStandardMaterial({color:0xf0e8d7,roughness:0.72});
const homeDoorMat=new THREE.MeshStandardMaterial({color:0x604534,roughness:0.88});
const homeGlassMat=new THREE.MeshPhysicalMaterial({color:0x315b70,metalness:0.25,roughness:0.15,clearcoat:1});
function createHomePlot(home,index) {
  const group=new THREE.Group();
  const lot=HOME_LOTS[index % HOME_LOTS.length];
  group.position.set(lot.x,0,lot.z);
  group.scale.set(2.0,1.7,2.0);
  addMesh(new THREE.BoxGeometry(48,1.2,42),new THREE.MeshStandardMaterial({color:0x799b65,roughness:1}),0,0.6,0,group,false,true);
  addMesh(new THREE.BoxGeometry(40,2,34),homeTrimMat,0,2,0,group,true,true);
  addMesh(new THREE.BoxGeometry(36,22,30),homeBodyMat,0,14,0,group,true,true);
  // Four-sided roof with a clean silhouette and visible eaves.
  const roof=addMesh(new THREE.ConeGeometry(27,15,4),homeRoofMat,0,32,0,group,true,true);
  roof.rotation.y=Math.PI/4;roof.scale.z=0.83;
  addMesh(new THREE.BoxGeometry(8,13,1.3),homeDoorMat,0,8.5,15.3,group,true,true);
  addMesh(new THREE.BoxGeometry(9.8,1.2,2.1),homeTrimMat,0,15.4,15.3,group,false,true);
  for(const x of [-10,10]) {
    addMesh(new THREE.BoxGeometry(7.2,7.2,0.9),homeGlassMat,x,16.2,15.35,group,false,true);
    addMesh(new THREE.BoxGeometry(8.6,1,1.3),homeTrimMat,x,16.2,15.9,group,false,true);
    addMesh(new THREE.BoxGeometry(1,8.5,1.3),homeTrimMat,x,16.2,15.9,group,false,true);
  }
  addMesh(new THREE.BoxGeometry(3,1.2,2),homeTrimMat,3.6,8.5,16.1,group,false,false);
  const porch=addMesh(new THREE.BoxGeometry(16,1.5,7),homeTrimMat,0,1.0,20,group,false,true);
  porch.receiveShadow=true;
  const name=makeLabelSprite(home.title || `${home.nickname} ДОМ`,'#253b32','#fff3d4');
  name.scale.set(58,9.5,1);name.position.set(0,43,0);group.add(name);
  scene.add(group);
  return {group,index};
}
function updateHomePlots(homes) {
  const list=Array.isArray(homes)?homes:[];
  const alive=new Set(list.map(h=>h.id));
  for(const [id,entry] of houseObjects) if(!alive.has(id)) {scene.remove(entry.group);disposeObject(entry.group);houseObjects.delete(id);}
  list.forEach((home,index)=>{
    let entry=houseObjects.get(home.id);
    if(!entry){entry=createHomePlot(home,index);houseObjects.set(home.id,entry);}
    else {
      const sprite=entry.group.children.find(o=>o.isSprite);
      if(sprite){sprite.material.map?.dispose();sprite.material.map=makeTextTexture(home.title || `${home.nickname} ДОМ`);sprite.material.needsUpdate=true;}
    }
  });
}

// Taxi stand / parking bays at the south edge, separated from the avenue.
const parkingMat=new THREE.MeshStandardMaterial({color:0x747c79,roughness:0.95});
addPlane(250,70,parkingMat,775,960,ROAD_Y);
for(let i=0;i<6;i++) {
  const x=650+i*46;
  addMesh(new THREE.BoxGeometry(1.2,0.12,60),lineMat,x,0.12,960,scene,false,false);
}

const locationGroups=new Map();
function makeLabelSprite(text, bg='#172638', fg='#fff5de') {
  const tex=makeTextTexture(text,512,100,bg,fg);
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,transparent:true,depthWrite:false}));
  sprite.scale.set(64,12.5,1);return sprite;
}
for(const loc of LOCATIONS) {
  if(loc.id==='park') continue; // park remains grass and trees only
  const g=new THREE.Group();g.position.set(loc.x,0,loc.z);
  const color=new THREE.Color(loc.color);
  const ring=addMesh(new THREE.TorusGeometry(13,1.9,8,36),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:0.25,roughness:0.4}),0,0.55,0,g,false,false);
  ring.rotation.x=Math.PI/2;
  addMesh(new THREE.CylinderGeometry(1.4,2.8,13,10),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:0.12}),0,7,0,g,false,false);
  const icon=makeLabelSprite(loc.icon,'#26394d',loc.color);icon.scale.set(14,14,1);icon.position.set(0,23,0);g.add(icon);
  const label=makeLabelSprite(loc.name);label.scale.set(54,10,1);label.position.set(0,35,0);g.add(label);
  scene.add(g);locationGroups.set(loc.id,g);
}

function makeCharacterSurfaceMaps(){
  const size=512,skin=document.createElement('canvas'),fabric=document.createElement('canvas'),height=document.createElement('canvas');
  skin.width=skin.height=fabric.width=fabric.height=height.width=height.height=size;
  const sg=skin.getContext('2d'),fg=fabric.getContext('2d'),hg=height.getContext('2d');
  const skinGrad=sg.createLinearGradient(0,0,size,size);skinGrad.addColorStop(0,'#d7ad91');skinGrad.addColorStop(.52,'#c89579');skinGrad.addColorStop(1,'#dfb99b');sg.fillStyle=skinGrad;sg.fillRect(0,0,size,size);
  let seed=44321;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<6200;i++){const warm=rnd()>.48;sg.globalAlpha=.025+rnd()*.05;sg.fillStyle=warm?'#f5d1b5':'#855f50';const r=.35+rnd()*1.25;sg.beginPath();sg.arc(rnd()*size,rnd()*size,r,0,Math.PI*2);sg.fill();}
  sg.globalAlpha=1;
  // Fine woven fabric grain and a restrained diagonal twill pattern.
  fg.fillStyle='#b8b8b2';fg.fillRect(0,0,size,size);hg.fillStyle='#808080';hg.fillRect(0,0,size,size);
  for(let y=-size;y<size*2;y+=7){fg.globalAlpha=.035+rnd()*.04;fg.strokeStyle=rnd()>.5?'#ffffff':'#464b4f';fg.lineWidth=.7;fg.beginPath();fg.moveTo(0,y);fg.lineTo(size,y-size*.22);fg.stroke();}
  for(let x=0;x<size;x+=13){fg.globalAlpha=.018+rnd()*.025;fg.strokeStyle='#ffffff';fg.lineWidth=.45;fg.beginPath();fg.moveTo(x,0);fg.lineTo(x+size*.12,size);fg.stroke();}
  for(let i=0;i<18000;i++){const x=rnd()*size,y=rnd()*size,v=Math.round(116+rnd()*92);hg.globalAlpha=.12+rnd()*.2;hg.fillStyle=`rgb(${v},${v},${v})`;hg.fillRect(x,y,.4+rnd()*1.1,.4+rnd()*1.1);}
  fg.globalAlpha=1;hg.globalAlpha=1;
  const skinTex=new THREE.CanvasTexture(skin);skinTex.colorSpace=THREE.SRGBColorSpace;skinTex.wrapS=skinTex.wrapT=THREE.RepeatWrapping;
  const fabricTex=new THREE.CanvasTexture(fabric);fabricTex.colorSpace=THREE.SRGBColorSpace;fabricTex.wrapS=fabricTex.wrapT=THREE.RepeatWrapping;fabricTex.repeat.set(1.4,1.4);
  return {skinTex,fabricTex,fabricHeight:height};
}
const characterMaps=makeCharacterSurfaceMaps();
const fabricNormal=canvasHeightToNormal(characterMaps.fabricHeight,0.75);
characterMaps.skinTex.userData.shared=true;
characterMaps.fabricTex.userData.shared=true;
fabricNormal.userData.shared=true;
const skinMat=new THREE.MeshStandardMaterial({color:0xffffff,map:characterMaps.skinTex,roughness:0.83,metalness:0,normalScale:new THREE.Vector2(.1,.1)});
const hairMat=new THREE.MeshStandardMaterial({color:0x211e1b,roughness:0.9,metalness:0});
const shoeMat=new THREE.MeshStandardMaterial({color:0x171d22,roughness:0.76,metalness:0.02});
const soleMat=new THREE.MeshStandardMaterial({color:0x080d12,roughness:0.98});
const sunglassFrameMat=new THREE.MeshStandardMaterial({color:0x111a20,metalness:.3,roughness:.34});
const sunglassLensMat=new THREE.MeshPhysicalMaterial({color:0x243d4b,metalness:.36,roughness:.17,clearcoat:1,clearcoatRoughness:.08,envMapIntensity:1.0});
const shirtMat=new THREE.MeshStandardMaterial({color:0xd8d9d4,roughness:.88});
for(const sharedMaterial of [skinMat,hairMat,shoeMat,soleMat,sunglassFrameMat,sunglassLensMat,shirtMat]) sharedMaterial.userData.shared=true;
const jacketColors=[0x344b5b,0x4c6652,0x765344,0x514a68,0x315d5b,0x78613e];
function colorForId(id) {let h=0;for(const ch of String(id||'x'))h=(h*31+ch.charCodeAt(0))|0;return jacketColors[Math.abs(h)%jacketColors.length];}
const characterBoxCache=new Map();
function characterBoxGeometry(width,height,depth,radius=.32){
  const key=[width,height,depth,radius].map(v=>Number(v).toFixed(2)).join(':');
  if(!characterBoxCache.has(key)){
    const geometry=new RoundedBoxGeometry(width,height,depth,3,radius);
    geometry.userData.shared=true;
    characterBoxCache.set(key,geometry);
  }
  return characterBoxCache.get(key);
}
function characterBox(parent,width,height,depth,material,x,y,z,radius=.32,cast=true,receive=true){
  return addMesh(characterBoxGeometry(width,height,depth,radius),material,x,y,z,parent,cast,receive);
}
function createHuman(id,nickname,isLocal=false,isAdmin=false) {
  // Stylised modern low-poly avatar: feet at local Y=0, forward along local -Z.
  // Proportions target ~35 world units tall with a compact torso, natural shoulders,
  // long articulated legs and a deliberately minimal face (no painted eyes/mouth).
  const root=new THREE.Group();root.position.y=0;
  const coatColor=isLocal?0x425d70:colorForId(id);
  const jacket=new THREE.MeshStandardMaterial({color:coatColor,map:characterMaps.fabricTex,normalMap:fabricNormal,normalScale:new THREE.Vector2(.24,.24),roughness:.9,metalness:.008});
  const jacketDark=new THREE.MeshStandardMaterial({color:new THREE.Color(coatColor).multiplyScalar(.66),roughness:.92});
  const pantsMat=new THREE.MeshStandardMaterial({color:0x26313a,map:characterMaps.fabricTex,normalMap:fabricNormal,normalScale:new THREE.Vector2(.22,.22),roughness:.96});
  const seamMat=new THREE.MeshStandardMaterial({color:0x1d2931,roughness:.93});
  const trimMat=new THREE.MeshStandardMaterial({color:0xb6b7b0,metalness:.32,roughness:.42});

  // Waist and jacket shell have broad, clean bevels rather than exposed primitive cylinders.
  const pelvis=characterBox(root,7.4,4.4,4.5,pantsMat,0,11.9,0,.72);
  const torso=characterBox(root,8.8,11.2,5.0,jacket,0,18.8,0,.95);
  characterBox(root,3.25,8.1,.22,shirtMat,0,18.3,-2.53,.16,false,false);
  characterBox(root,.28,8.2,.18,trimMat,0,18.25,-2.68,.08,false,false);
  // Restrained pocket flaps and cuffs provide clothing detail without noisy decoration.
  for(const side of [-1,1]){
    characterBox(root,2.35,1.55,.22,jacketDark,side*2.35,17.2,-2.58,.16,false,false);
    characterBox(root,2.4,.18,.24,trimMat,side*2.35,18.05,-2.62,.06,false,false);
  }
  characterBox(root,2.0,2.05,2.0,skinMat,0,25.15,0,.48);
  const head=new THREE.Group();head.position.set(0,29.75,-.05);root.add(head);
  characterBox(head,6.25,7.15,5.15,skinMat,0,0,0,.94);
  // Ears are small and sit flush with the head silhouette.
  for(const side of [-1,1]) characterBox(head,.78,1.42,.52,skinMat,side*3.12,-.05,-.02,.24);
  // Volumetric hair cap, back volume and a shaped front fringe.
  const hairCap=new THREE.Mesh(new THREE.SphereGeometry(3.38,20,14,0,Math.PI*2,0,Math.PI*.57),hairMat);
  hairCap.position.set(0,2.55,.18);hairCap.scale.set(1.0,.72,1.02);hairCap.castShadow=true;hairCap.receiveShadow=true;head.add(hairCap);
  characterBox(head,5.8,2.35,4.45,hairMat,0,1.1,.88,.85);
  const fringe=characterBox(head,5.5,1.22,1.0,hairMat,0,1.95,-2.05,.42);fringe.rotation.x=-.12;
  for(const side of [-1,1]) characterBox(head,1.0,2.35,1.35,hairMat,side*2.55,.55,-1.15,.42);
  // Minimal geometric sunglasses replace cartoon eyes and the exaggerated drawn mouth.
  characterBox(head,5.0,.94,.25,sunglassFrameMat,0,.18,-2.62,.22,false,false);
  for(const side of [-1,1]){
    characterBox(head,1.92,.68,.16,sunglassLensMat,side*1.18,.2,-2.77,.16,false,false);
    characterBox(head,.16,.12,.12,trimMat,side*2.12,.2,-2.86,.04,false,false);
  }
  characterBox(head,.5,.88,.7,skinMat,0,-.85,-2.7,.2,false,false);
  // Arms: shoulder pivot -> upper sleeve -> elbow pivot -> forearm -> hand.
  const arms=[],legs=[];
  for(const sign of [-1,1]){
    const shoulder=new THREE.Group();shoulder.position.set(sign*5.15,21.2,0);root.add(shoulder);
    const upper=characterBox(shoulder,2.72,5.75,2.9,jacket,0,-2.85,0,.62);upper.rotation.z=sign*.025;
    characterBox(shoulder,2.84,1.65,2.95,jacketDark,0,-.55,0,.55);
    const elbow=new THREE.Group();elbow.position.set(0,-5.55,0);shoulder.add(elbow);
    characterBox(elbow,2.34,4.95,2.48,jacket,0,-2.42,0,.52);
    characterBox(elbow,2.42,.54,2.54,jacketDark,0,-.4,0,.18);
    characterBox(elbow,1.55,1.68,1.36,skinMat,0,-5.02,-.04,.38);
    characterBox(elbow,.62,.9,.58,skinMat,sign*.78,-5.13,-.25,.22);
    arms.push({shoulder,elbow,sign});

    const hip=new THREE.Group();hip.position.set(sign*1.92,10.1,0);root.add(hip);
    characterBox(hip,3.0,5.8,3.45,pantsMat,0,-2.9,0,.52);
    const knee=new THREE.Group();knee.position.set(0,-5.8,0);hip.add(knee);
    characterBox(knee,2.58,4.3,2.88,pantsMat,0,-2.15,0,.46);
    characterBox(knee,3.35,1.4,5.0,shoeMat,0,-3.58,-.72,.48);
    characterBox(knee,3.38,.34,4.92,soleMat,0,-4.25,-.7,.14);
    characterBox(knee,2.55,.16,1.2,trimMat,0,-3.15,-2.55,.06,false,false);
    legs.push({hip,knee,sign});
  }
  // Belt and collar are subtle silhouette breaks, not floating decorations.
  characterBox(root,7.0,.56,4.64,seamMat,0,13.95,0,.16,false,false);
  characterBox(root,3.7,.82,3.2,shirtMat,0,24.1,-.08,.28);
  const carriedBox=characterBox(root,5.8,5.8,5.8,new THREE.MeshStandardMaterial({color:0xb8844e,roughness:.95}),0,15,-5.3,.35);carriedBox.visible=false;
  const label=makeLabelSprite(isAdmin?`★ ADMIN • ${nickname||'Игрок'}`:(nickname||'Игрок'),isAdmin?'#553a16':'#172638','#ffffff');label.scale.set(isAdmin?68:52,10,1);label.position.set(0,39,0);root.add(label);
  const healthBg=addMesh(new THREE.BoxGeometry(24,1.4,.5),new THREE.MeshBasicMaterial({color:0x26343b}),0,36.0,0,root,false,false);
  const healthFg=addMesh(new THREE.BoxGeometry(23,.9,.6),new THREE.MeshBasicMaterial({color:0x55d69a}),0,36.0,-.35,root,false,false);
  root.userData={arms,legs,label,healthFg,healthBg,carriedBox,torso,torsoBaseY:18.8,head,walk:0,lastX:0,lastZ:0,isLocal,pelvis,mixer:null,gltfModel:null,animationActions:null,activeAction:null,activeAnimation:'Idle',proceduralBoneRig:null};
  // The procedural character is visible immediately. It is retained as a complete
  // offline/CORS fallback and removed only after Michelle.glb has loaded successfully.
  const fallbackVisual=new THREE.Group();
  fallbackVisual.name='ProceduralHumanFallback';
  const alwaysVisible=new Set([label,healthBg,healthFg,carriedBox]);
  for(const child of [...root.children]){
    root.remove(child);
    if(alwaysVisible.has(child)) root.add(child);
    else fallbackVisual.add(child);
  }
  root.add(fallbackVisual);
  root.userData.fallbackVisual=fallbackVisual;
  if(michelleAsset) attachMichelleModel(root); else ensureMichelleAssets();
  return root;
}

const tireMat=new THREE.MeshStandardMaterial({color:0x171b20,roughness:0.94});
const rimMat=new THREE.MeshStandardMaterial({color:0x9da8ad,metalness:0.78,roughness:0.28});
const windowMat=new THREE.MeshStandardMaterial({color:0x315064,metalness:0.5,roughness:0.18});
const headlightMat=new THREE.MeshStandardMaterial({color:0xffefc7,emissive:0xffd88a,emissiveIntensity:1.4});
// These materials are shared by parked bot cars and the procedural taxi fallback.
for (const sharedCarMaterial of [tireMat, rimMat, windowMat, headlightMat]) sharedCarMaterial.userData.shared = true;
function createCar(taxi=false,color=0x477c9a) {
  const root=new THREE.Group();
  const fallbackVisual=new THREE.Group();fallbackVisual.name='ProceduralTaxiFallback';root.add(fallbackVisual);
  const underShadow=new THREE.Mesh(new THREE.CircleGeometry(15,32),new THREE.MeshBasicMaterial({color:0x101820,transparent:true,opacity:0.24,depthWrite:false}));
  underShadow.rotation.x=-Math.PI/2;underShadow.position.y=0.18;underShadow.scale.set(1,1.9,1);root.add(underShadow);
  const paint=new THREE.MeshPhysicalMaterial({color:taxi?0xe7b72f:color,metalness:0.38,roughness:0.24,clearcoat:0.92,clearcoatRoughness:0.18,envMapIntensity:1.25});
  const paintDark=new THREE.MeshStandardMaterial({color:taxi?0xb88417:0x263746,metalness:0.58,roughness:0.34});
  const glass=new THREE.MeshPhysicalMaterial({color:0x1b303b,metalness:0.22,roughness:0.14,transparent:true,opacity:0.9,clearcoat:1,clearcoatRoughness:0.08,envMapIntensity:1.75});
  const rubber=new THREE.MeshStandardMaterial({color:0x101418,roughness:0.98});
  const chrome=new THREE.MeshStandardMaterial({color:0xc0c9cc,metalness:0.92,roughness:0.2});
  const lampFront=new THREE.MeshStandardMaterial({color:0xfff2cf,emissive:0xffd982,emissiveIntensity:1.8,metalness:0.1,roughness:0.18});
  const lampRear=new THREE.MeshStandardMaterial({color:0x9d211c,emissive:0x7a100c,emissiveIntensity:1.1,roughness:0.25});
  const grillMat=new THREE.MeshStandardMaterial({color:0x151d22,metalness:0.65,roughness:0.48});
  const cabinDark=new THREE.MeshStandardMaterial({color:0x18232a,roughness:0.9});
  // Beveled, rounded lower body shell (front points to local -Z).
  const silhouette=new THREE.Shape();
  silhouette.moveTo(-9.4,4.6); silhouette.lineTo(9.4,4.6); silhouette.lineTo(9.8,7.0);
  silhouette.quadraticCurveTo(9.7,8.6,7.8,9.0); silhouette.lineTo(5.8,9.35);
  silhouette.lineTo(4.7,9.5); silhouette.lineTo(-5.8,9.5); silhouette.lineTo(-7.8,9.0);
  silhouette.quadraticCurveTo(-9.7,8.6,-9.8,7.0); silhouette.closePath();
  const shellGeometry=new THREE.ExtrudeGeometry(silhouette,{depth:39,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:0.55,bevelThickness:0.48,curveSegments:8});
  shellGeometry.translate(0,0,-19.5);
  addMesh(shellGeometry,paint,0,0,0,fallbackVisual,true,true);
  addMesh(new THREE.BoxGeometry(18.0,2.8,12.5),paint,0,8.55,-12.8,fallbackVisual,true,true);
  addMesh(new THREE.BoxGeometry(18.2,3.1,10.5),paint,0,8.7,14.1,fallbackVisual,true,true);
  // Hood ridges, lower valances and rocker panels make the silhouette less box-like.
  for(const x of [-5.9,5.9]) {
    const ridge=addMesh(new THREE.BoxGeometry(0.48,0.32,11.5),paintDark,x,9.98,-14.1,fallbackVisual,false,false);
    ridge.rotation.x=-0.025;
    addMesh(new THREE.BoxGeometry(1.1,2.0,18.0),paintDark,x*1.43,4.9,0.7,fallbackVisual,true,true);
    addMesh(new THREE.BoxGeometry(0.55,1.0,14.0),chrome,x*1.53,5.9,0.4,fallbackVisual,false,false);
  }
  addMesh(new THREE.BoxGeometry(13.8,0.7,1.0),chrome,0,5.1,-20.95,fallbackVisual,false,false);
  addMesh(new THREE.BoxGeometry(13.8,0.65,1.0),chrome,0,5.1,20.95,fallbackVisual,false,false);
  addMesh(new THREE.BoxGeometry(18.8,1.8,2.2),paintDark,0,5.0,-20.2,fallbackVisual,true,true);
  addMesh(new RoundedBoxGeometry(18.8,1.8,2.2,3,.6),paintDark,0,5.0,20.2,fallbackVisual,true,true);
  addMesh(new RoundedBoxGeometry(13.7,6.8,20.5,4,1.4),paintDark,0,11.2,-1.4,fallbackVisual,true,true);
  addMesh(new RoundedBoxGeometry(12.9,5.8,18.7,4,1.2),glass,0,12.0,-1.6,fallbackVisual,true,true);
  // Dashboard, seats and a centre console are visible through the glazing.
  addMesh(new THREE.BoxGeometry(11.8,1.0,5.2),cabinDark,0,9.1,-7.0,fallbackVisual,false,false);
  for(const x of [-4.7,4.7]){
    addMesh(new THREE.BoxGeometry(3.8,3.1,3.2),cabinDark,x,10.0,-5.0,fallbackVisual,false,false);
    addMesh(new THREE.BoxGeometry(3.8,3.1,3.2),cabinDark,x,10.0,5.1,fallbackVisual,false,false);
  }
  addMesh(new THREE.BoxGeometry(1.0,2.0,5.5),paintDark,0,9.5,0.5,fallbackVisual,false,false);
  // Front and rear windscreens, side glass, pillars and chrome window trim.
  addMesh(new THREE.BoxGeometry(13.7,5.1,0.65),glass,0,12.0,-11.65,fallbackVisual,true,true).rotation.x=-0.16;
  addMesh(new THREE.BoxGeometry(13.7,5.1,0.65),glass,0,12.0,8.7,fallbackVisual,true,true).rotation.x=0.16;
  for(const x of [-7.15,7.15]) {
    addMesh(new THREE.BoxGeometry(0.75,6.8,20.6),paint, x,11.2,-1.4,fallbackVisual,true,true);
    addMesh(new THREE.BoxGeometry(0.35,5.4,17.8),chrome,x*1.02,11.7,-1.6,fallbackVisual,false,false);
    // Door seams and handles make the side silhouette read as a real vehicle.
    for(const z of [-4.5,4.8]) addMesh(new THREE.BoxGeometry(0.22,5.1,0.28),paintDark,x*1.03,7.1,z,fallbackVisual,false,false);
    addMesh(new THREE.BoxGeometry(0.45,0.45,2.1),chrome,x*1.04,9.4,-3.7,fallbackVisual,false,false);
  }
  // Grille, logo, headlights, turn signals, tail lamps and registration plate.
  addMesh(new THREE.BoxGeometry(8.0,2.1,0.55),grillMat,0,6.5,-20.55,fallbackVisual,false,false);
  for(let i=0;i<5;i++) addMesh(new THREE.BoxGeometry(0.18,1.35,0.25),chrome,-3.2+i*1.6,6.5,-20.86,fallbackVisual,false,false);
  addMesh(new THREE.CylinderGeometry(0.85,0.85,0.28,16),chrome,0,7.0,-20.9,fallbackVisual,false,false).rotation.x=Math.PI/2;
  for(const x of [-6.8,6.8]) {
    addMesh(new THREE.BoxGeometry(4.0,1.65,0.9),lampFront,x,7.2,-20.5,fallbackVisual,false,false);
    addMesh(new THREE.BoxGeometry(1.05,0.8,0.7),new THREE.MeshStandardMaterial({color:0xffa342,emissive:0x693000}),x*1.28,6.8,-20.45,fallbackVisual,false,false);
    addMesh(new THREE.BoxGeometry(4.2,1.8,0.9),lampRear,x,7.1,20.45,fallbackVisual,false,false);
  }
  addMesh(new THREE.BoxGeometry(6.0,1.1,0.35),chrome,0,5.5,20.8,fallbackVisual,false,false);
  // Mirrors, wipers, roof and a subtle dashboard/interior visible through glass.
  for(const x of [-9.7,9.7]) {
    addMesh(new THREE.BoxGeometry(2.2,1.2,2.8),paint,x,12.2,-8.6,fallbackVisual,true,true);
    addMesh(new THREE.BoxGeometry(2.4,1.3,1.1),glass,x*1.02,12.35,-9.5,fallbackVisual,false,false);
  }
  addMesh(new THREE.BoxGeometry(11.8,0.55,0.8),chrome,0,9.25,-11.0,fallbackVisual,false,false);
  addMesh(new THREE.BoxGeometry(12.5,1.0,4.0),cabinDark,0,9.0,0,fallbackVisual,false,false);
  addMesh(new THREE.BoxGeometry(8.0,0.32,8.5),new THREE.MeshPhysicalMaterial({color:0x182d3b,metalness:0.24,roughness:0.16,clearcoat:1}),0,15.45,1.0,fallbackVisual,false,false);
  addMesh(new THREE.CylinderGeometry(0.12,0.2,5.0,8),chrome,7.8,17.0,6.0,fallbackVisual,false,false).rotation.z=-0.12;
  addMesh(new THREE.BoxGeometry(6.0,1.2,0.4),new THREE.MeshStandardMaterial({color:0xe6e9e8,roughness:0.7}),0,5.3,21.05,fallbackVisual,false,false);
  for(const x of [-9.9,9.9]) addMesh(new THREE.BoxGeometry(0.8,0.75,2.1),lampFront,x,6.1,0,fallbackVisual,false,false);
  for(const x of [-4.8,4.8]) for(const z of [-5.7,4.7]) addMesh(new THREE.BoxGeometry(3.3,3.0,3.0),cabinDark,x,10.0,z,fallbackVisual,false,false);
  // Four detailed wheels; front pair steer with the server-replicated steering angle.
  const wheels=[];
  for(const x of [-10.0,10.0]) for(const z of [-13.0,13.0]) {
    const steerPivot=new THREE.Group();steerPivot.position.set(x,3.35,z);fallbackVisual.add(steerPivot);
    const spin=new THREE.Group();steerPivot.add(spin);
    const tire=addMesh(new THREE.CylinderGeometry(3.25,3.25,2.5,24),rubber,0,0,0,spin,true,true);tire.rotation.z=Math.PI/2;
    const rim=addMesh(new THREE.CylinderGeometry(2.15,2.15,2.62,20),chrome,0,0,0,spin,true,true);rim.rotation.z=Math.PI/2;
    const hub=addMesh(new THREE.CylinderGeometry(0.75,0.75,2.75,16),paintDark,0,0,0,spin,false,false);hub.rotation.z=Math.PI/2;
    const disc=addMesh(new THREE.CylinderGeometry(1.75,1.75,1.1,24),new THREE.MeshStandardMaterial({color:0x69747a,metalness:0.78,roughness:0.32}),0,0,0,spin,false,false);disc.rotation.z=Math.PI/2;
    // Keep the fallback sedan wheels clean and flush: no oversized external arches or protruding brake blocks.
    for(let spoke=0;spoke<8;spoke++){
      const a=spoke*Math.PI/4;
      const bar=addMesh(new THREE.BoxGeometry(0.38,3.0,0.38),chrome,Math.cos(a)*1.15,Math.sin(a)*1.15,0,spin,false,false);
      bar.rotation.z=a;
    }
    wheels.push({steerPivot,spin,front:z<0});
  }
  // Taxi roof beacon and side checker stripe; bot cars use discreet chrome trim.
  if(taxi) {
    addMesh(new THREE.BoxGeometry(8.2,1.0,4.8),paintDark,0,15.2,-1.5,fallbackVisual,true,true);
    addMesh(new THREE.BoxGeometry(7.3,2.2,4.0),new THREE.MeshStandardMaterial({color:0xffdf54,emissive:0x9a6b0a,emissiveIntensity:0.75}),0,16.5,-1.5,fallbackVisual,false,false);
    const stripeMat=new THREE.MeshStandardMaterial({color:0x171c20,roughness:0.7});
    for(const x of [-9.9,9.9]) for(let z=-7;z<=7;z+=4) addMesh(new THREE.BoxGeometry(0.2,1.0,2.3),stripeMat,x,7.2,z,fallbackVisual,false,false);
    const sign=makeLabelSprite('TAXI','#f4d95b','#1e2730');sign.scale.set(11,2.2,1);sign.position.set(0,18.2,-1.5);root.add(sign);
  }
  root.userData={wheels,taxi,bodyColor:color,fallbackVisual,gltfModel:null,gltfWheels:[],gltfWheelSpin:0};
  if(taxi){if(ferrariAsset)attachFerrariToTaxi(root,true);else ensureFerrariAsset();}
  return root;
}

// Parked cars: add scale and visual life without placing them on sidewalks.
const staticCars=[];
[
  {x:673,z:960,yaw:0,c:0x477c9a},{x:719,z:960,yaw:0,c:0x9b5960},{x:765,z:960,yaw:0,c:0x637f9d},{x:811,z:960,yaw:0,c:0x76845f}

].forEach(v=>{const c=createCar(false,v.c);c.position.set(v.x,0,v.z);c.rotation.y=v.yaw;scene.add(c);staticCars.push(c);});

// The warehouse loading table and truck are rendered only in the separate interior scene.
const warehouseScene = new THREE.Scene();
warehouseScene.background = new THREE.Color(0x8796a2);
warehouseScene.fog = new THREE.Fog(0x8796a2, 480, 1100);
warehouseScene.add(new THREE.HemisphereLight(0xe5f0ff,0x414b52,1.45));
const warehouseSun = new THREE.DirectionalLight(0xffedcf,2.0);
warehouseSun.position.set(120,260,80);
warehouseScene.add(warehouseSun);
const whFloorMat=new THREE.MeshStandardMaterial({color:0x70777b,roughness:0.94});
const whWallMat=new THREE.MeshStandardMaterial({color:0x78848d,roughness:0.88});
const whRoofMat=new THREE.MeshStandardMaterial({color:0x46535d,metalness:0.25,roughness:0.76});
const whLineMat=new THREE.MeshStandardMaterial({color:0xe5c56e,roughness:0.85});
const whWoodMat=new THREE.MeshStandardMaterial({color:0xb47c42,roughness:0.98});
const whCardboard=new THREE.MeshStandardMaterial({color:0xc9955d,roughness:0.96});
const whMetal=new THREE.MeshStandardMaterial({color:0x52616c,metalness:0.35,roughness:0.72});
const whTruckPaint=new THREE.MeshStandardMaterial({color:0xe0e4e5,metalness:0.22,roughness:0.58});
const whGlass=new THREE.MeshStandardMaterial({color:0x27495d,metalness:0.35,roughness:0.2});
function whBox(w,h,d,mat,x,y,z,cast=true){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=cast;m.receiveShadow=true;warehouseScene.add(m);return m;}
// Large enclosed loading bay, clearly separated from the street.
whBox(390,1,240,whFloorMat,190,-0.6,115,false);
whBox(390,2,8,whLineMat,190,0.2,12,false);
whBox(390,2,8,whLineMat,190,0.2,218,false);
whBox(8,42,240,whWallMat,-6,21,115);
whBox(8,42,240,whWallMat,386,21,115);
whBox(390,42,8,whWallMat,190,21,235);
whBox(390,5,240,whRoofMat,190,46,115,false);
for(let x=22;x<=358;x+=56){whBox(2,3,220,whMetal,x,43,115,false);}
// Closed wall behind table; entrance shutter at the front for an unmistakable indoor location.
whBox(72,34,2,whRoofMat,190,18,8,false);
for(let x=154;x<=226;x+=8)whBox(1.2,34,1.2,whMetal,x,18,8,false);
// Ceiling lamps.
const whLamp=new THREE.MeshStandardMaterial({color:0xfff0c6,emissive:0xffd98c,emissiveIntensity:1.7});
for(const x of [70,190,310]){const light=new THREE.PointLight(0xffe5b7,95,150,2);light.position.set(x,39,112);warehouseScene.add(light);whBox(22,1,8,whLamp,x,40,112,false);}
// Loading table and ordered stacks of boxes.
whBox(48,5,34,whMetal,112,16,108);
for(const x of [92,132])for(const z of [94,122])whBox(3,15,3,whMetal,x,7.5,z);
for(let i=0;i<8;i++){const x=96+(i%4)*10,z=100+Math.floor(i/4)*15;whBox(8,8,8,whCardboard,x,23,z);whBox(8.15,.35,.45,whWoodMat,x,23,z-4.2,false);}
const palletMat=new THREE.MeshStandardMaterial({color:0x8a663e,roughness:1});
whBox(58,3,42,palletMat,112,2,108,false);
// Cargo truck: cab and open cargo bed waiting for the boxes.
whBox(35,13,54,whTruckPaint,285,9,108);
whBox(31,17,21,whGlass,285,20,92);
whBox(34,2,3,whTruckPaint,285,15,80);
whBox(34,1,52,whMetal,285,2,111,false);
for(const z of [90,130])for(const x of [266,304]){
 const tire=new THREE.Mesh(new THREE.CylinderGeometry(5,5,3.5,18),tireMat);tire.position.set(x,5,z);tire.rotation.z=Math.PI/2;tire.castShadow=true;warehouseScene.add(tire);
}
whBox(37,1,36,whMetal,285,4,145,false);
// Walking lane and safety markings.
for(let z=42;z<190;z+=18)whBox(3,.15,8,whLineMat,190,.15,z,false);


const playerObjects=new Map();

// Official Three.js example assets. The project is pinned to three@0.180.0.
// Character appearance: Michelle.glb (civilian). Locomotion clips are retargeted
// from the official Xbot.glb Mixamo rig because Michelle.glb only contains SambaDance.
// Vehicle appearance: ferrari.glb. The primary Draco decoder is Google's 1.5.6 CDN;
// a decoder shipped with the pinned local Three.js package is used as a retry path.
const OFFICIAL_GLTF_URLS = Object.freeze({
  michelle: 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Michelle.glb',
  locomotion: 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Xbot.glb',
  ferrari: 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb'
});

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
dracoLoader.setWorkerLimit(2);

const localDracoFallback = new DRACOLoader();
localDracoFallback.setDecoderPath('/vendor/addons/libs/draco/');
localDracoFallback.setWorkerLimit(2);

const gltfLoader = new GLTFLoader();
gltfLoader.setCrossOrigin('anonymous');
gltfLoader.setDRACOLoader(dracoLoader);

const localGltfFallbackLoader = new GLTFLoader();
localGltfFallbackLoader.setCrossOrigin('anonymous');
localGltfFallbackLoader.setDRACOLoader(localDracoFallback);

let michelleAsset = null;
let locomotionAsset = null;
let ferrariAsset = null;
let humanAssetsPromise = null;
let ferrariAssetPromise = null;
let michelleAssetFailed = false;
let ferrariAssetFailed = false;

async function loadOfficialGLTF(url) {
  try {
    return await gltfLoader.loadAsync(url);
  } catch (primaryError) {
    console.warn(`[CITY RP] Primary GLTF/Draco load failed for ${url}; retrying with the local Three.js Draco decoder.`, primaryError);
    try {
      return await localGltfFallbackLoader.loadAsync(url);
    } catch (localError) {
      throw new AggregateError(
        [primaryError, localError],
        `Could not load ${url} with either the remote or local Draco decoder.`
      );
    }
  }
}

function markGLTFTexturesShared(material) {
  if (!material) return;
  for (const key of Object.keys(material)) {
    const value = material[key];
    if (value && value.isTexture) value.userData.shared = true;
  }
}

function makeGLTFInstanceMaterials(model, materialTransform = null) {
  model.traverse(object => {
    if (!object.isMesh) return;
    if (object.geometry) object.geometry.userData.shared = true;
    const cloneOne = source => {
      const material = source.clone();
      markGLTFTexturesShared(material);
      return materialTransform ? materialTransform(object, material, source) || material : material;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(cloneOne)
      : cloneOne(object.material);
    object.castShadow = true;
    object.receiveShadow = true;
    object.frustumCulled = true;
  });
}

function fitModelToGround(model, targetHeight) {
  model.updateMatrixWorld(true);
  let bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  if (!(size.y > 0.0001)) throw new Error('GLTF model has an invalid vertical bound');
  model.scale.multiplyScalar(targetHeight / size.y);
  model.updateMatrixWorld(true);
  bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.y -= bounds.min.y;
  model.position.z -= center.z;
  model.updateMatrixWorld(true);
  bounds = new THREE.Box3().setFromObject(model);
  return bounds;
}

function findAnimationClip(clips, expression, fallbackIndex = -1) {
  const re = new RegExp(expression, 'i');
  return clips.find(clip => re.test(clip.name)) || clips[fallbackIndex] || null;
}

function collectSkinnedMeshes(root) {
  const result = [];
  root.traverse(object => {
    if (object.isSkinnedMesh && object.skeleton) result.push(object);
  });
  return result;
}

function canonicalBoneName(name) {
  return String(name || '')
    .replace(/^mixamorig[:_]?/i, '')
    .replace(/^armature[:_]?/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

function buildRetargetBoneMap(targetSkeleton, sourceSkeleton) {
  const sourceByName = new Map();
  const sourceByCanonical = new Map();
  for (const bone of sourceSkeleton.bones) {
    sourceByName.set(bone.name, bone.name);
    const canonical = canonicalBoneName(bone.name);
    if (canonical && !sourceByCanonical.has(canonical)) sourceByCanonical.set(canonical, bone.name);
  }
  const names = {};
  for (const targetBone of targetSkeleton.bones) {
    const sourceName = sourceByName.get(targetBone.name) || sourceByCanonical.get(canonicalBoneName(targetBone.name));
    if (sourceName) names[targetBone.name] = sourceName;
  }
  return names;
}

function createProceduralMichelleRig(skinnedMesh) {
  const bones = skinnedMesh?.skeleton?.bones || [];
  if (!bones.length) return null;
  const get = (...patterns) => {
    for (const pattern of patterns) {
      const found = bones.find(bone => pattern.test(canonicalBoneName(bone.name)));
      if (found) return { bone: found, base: found.quaternion.clone() };
    }
    return null;
  };
  const rig = {
    time: 0,
    hips: get(/^(hips|pelvis)$/),
    spine: get(/^(spine2|upperchest|chest)$/,/^spine$/),
    head: get(/^head$/),
    leftUpperLeg: get(/^leftupleg$/,/^leftupperleg$/,/^leftthigh$/),
    rightUpperLeg: get(/^rightupleg$/,/^rightupperleg$/,/^rightthigh$/),
    leftLowerLeg: get(/^leftleg$/,/^leftlowerleg$/,/^leftcalf$/),
    rightLowerLeg: get(/^rightleg$/,/^rightlowerleg$/,/^rightcalf$/),
    leftArm: get(/^leftarm$/,/^leftupperarm$/),
    rightArm: get(/^rightarm$/,/^rightupperarm$/),
    leftForeArm: get(/^leftforearm$/,/^leftlowerarm$/),
    rightForeArm: get(/^rightforearm$/,/^rightlowerarm$/)
  };
  const limbCount = [rig.leftUpperLeg, rig.rightUpperLeg, rig.leftArm, rig.rightArm].filter(Boolean).length;
  if (limbCount < 3) return null;
  const euler = new THREE.Euler();
  const offset = new THREE.Quaternion();
  const set = (entry, x = 0, y = 0, z = 0) => {
    if (!entry) return;
    euler.set(x, y, z, 'XYZ');
    offset.setFromEuler(euler);
    entry.bone.quaternion.copy(entry.base).multiply(offset);
  };
  rig.update = (moving, speed, delta) => {
    const run = moving && speed > 142;
    const gait = moving ? (run ? 10.5 : 7.4) : 1.25;
    rig.time += Math.max(0, delta) * gait;
    const amount = moving ? (run ? 0.82 : 0.58) : 0.025;
    const swing = Math.sin(rig.time) * amount;
    const kneeLeft = Math.max(0, -Math.sin(rig.time)) * (run ? 0.72 : 0.48);
    const kneeRight = Math.max(0, Math.sin(rig.time)) * (run ? 0.72 : 0.48);
    set(rig.leftUpperLeg, swing);
    set(rig.rightUpperLeg, -swing);
    set(rig.leftLowerLeg, kneeLeft);
    set(rig.rightLowerLeg, kneeRight);
    set(rig.leftArm, -swing * 0.72);
    set(rig.rightArm, swing * 0.72);
    set(rig.leftForeArm, 0.12 + Math.max(0, swing) * 0.2);
    set(rig.rightForeArm, 0.12 + Math.max(0, -swing) * 0.2);
    set(rig.hips, 0, 0, Math.sin(rig.time * 2) * (moving ? 0.035 : 0.008));
    set(rig.spine, Math.sin(rig.time * 2) * (moving ? 0.018 : 0.004));
    set(rig.head, 0, Math.sin(rig.time * 0.5) * 0.012, 0);
  };
  return rig;
}

function createMichelleLocomotion(targetSkin) {
  const sourceSkin = collectSkinnedMeshes(locomotionAsset?.scene || new THREE.Group())[0];
  if (!sourceSkin || !targetSkin?.skeleton) return null;
  const names = buildRetargetBoneMap(targetSkin.skeleton, sourceSkin.skeleton);
  const mappedCount = Object.keys(names).length;
  const sourceHip = sourceSkin.skeleton.bones.find(bone => /hips|pelvis/i.test(canonicalBoneName(bone.name)));
  if (mappedCount < 10 || !sourceHip) {
    console.warn('[CITY RP] Michelle/Xbot bone map is incomplete; using procedural animation on Michelle.', { mappedCount });
    return null;
  }
  const sourceClips = locomotionAsset.animations || [];
  const definitions = [
    ['Idle', /idle/i],
    ['Walk', /walk/i],
    ['Run', /run/i]
  ];
  targetSkin.updateWorldMatrix(true, false);
  const targetWorldScale = new THREE.Vector3();
  targetSkin.getWorldScale(targetWorldScale);
  const retargetScale = 1 / Math.max(0.0001, targetWorldScale.y);
  const clips = {};
  for (const [actionName, pattern] of definitions) {
    const sourceClip = findAnimationClip(sourceClips, pattern.source);
    if (!sourceClip) continue;
    try {
      const retargeted = SkeletonUtils.retargetClip(
        targetSkin,
        sourceSkin.skeleton,
        sourceClip,
        {
          names,
          hip: sourceHip.name,
          preserveBoneMatrix: true,
          preserveBonePositions: true,
          useFirstFramePosition: false,
          scale: retargetScale
        }
      );
      retargeted.name = actionName;
      if (retargeted.tracks.length) clips[actionName] = retargeted;
    } catch (error) {
      console.warn(`[CITY RP] Could not retarget ${actionName} animation to Michelle; procedural bone animation will be used for this character.`, error);
    }
  }
  return ['Idle', 'Walk', 'Run'].every(name => clips[name]) ? clips : null;
}

function attachMichelleModel(characterRoot) {
  if (!michelleAsset || !characterRoot || characterRoot.userData.gltfModel) return false;
  let model = null;
  try {
    model = SkeletonUtils.clone(michelleAsset.scene);
    model.name = 'OfficialThreeJSMichelleCivilian';
    // Michelle's source asset faces +Z. The game character forward axis is local -Z.
    model.rotation.y = Math.PI;
    const bounds = fitModelToGround(model, 33.5);
    makeGLTFInstanceMaterials(model);
    const skins = collectSkinnedMeshes(model);
    const targetSkin = skins[0];
    if (!targetSkin) throw new Error('Michelle.glb has no SkinnedMesh/skeleton');
    characterRoot.add(model);

    const retargetedClips = createMichelleLocomotion(targetSkin);
    let mixer = null;
    let actions = null;
    let proceduralRig = null;
    if (retargetedClips) {
      mixer = new THREE.AnimationMixer(targetSkin);
      actions = {};
      for (const name of ['Idle', 'Walk', 'Run']) {
        if (retargetedClips[name]) actions[name] = mixer.clipAction(retargetedClips[name]);
      }
      const idleAction = actions.Idle || actions.Walk || actions.Run;
      if (idleAction) {
        idleAction.reset().fadeIn(0.15).play();
        characterRoot.userData.activeAction = idleAction;
        characterRoot.userData.activeAnimation = actions.Idle ? 'Idle' : (actions.Walk ? 'Walk' : 'Run');
      }
    }
    if (!mixer || !actions || !Object.keys(actions).length) {
      proceduralRig = createProceduralMichelleRig(targetSkin);
    }
    if (!mixer && !proceduralRig) throw new Error('Michelle.glb could not be animated by retargeted or procedural humanoid animation');

    const data = characterRoot.userData;
    data.gltfModel = model;
    data.mixer = mixer;
    data.animationActions = actions;
    data.proceduralBoneRig = proceduralRig;
    data.animationHeight = bounds.max.y - bounds.min.y;
    if (data.fallbackVisual) {
      characterRoot.remove(data.fallbackVisual);
      disposeObject(data.fallbackVisual);
      data.fallbackVisual = null;
    }
    console.info('[CITY RP] Michelle civilian model attached. Retargeted locomotion:', Object.keys(actions || {}).join(', ') || 'procedural bone rig', 'Michelle source clips:', (michelleAsset.animations || []).map(a => a.name).join(', '));
    return true;
  } catch (error) {
    if (model?.parent) model.parent.remove(model);
    console.warn('[CITY RP] Michelle GLB could not be attached; procedural fallback remains active.', error);
    return false;
  }
}

function ensureMichelleAssets() {
  if (michelleAsset) return Promise.resolve({ michelle: michelleAsset, locomotion: locomotionAsset });
  if (michelleAssetFailed) return Promise.resolve(null);
  if (!humanAssetsPromise) {
    humanAssetsPromise = Promise.allSettled([
      loadOfficialGLTF(OFFICIAL_GLTF_URLS.michelle),
      loadOfficialGLTF(OFFICIAL_GLTF_URLS.locomotion)
    ]).then(results => {
      if (results[0].status === 'fulfilled') michelleAsset = results[0].value;
      else {
        michelleAssetFailed = true;
        console.warn('[CITY RP] Michelle.glb unavailable; using built-in civilian fallback.', results[0].reason);
      }
      if (results[1].status === 'fulfilled') locomotionAsset = results[1].value;
      else console.warn('[CITY RP] Xbot locomotion source unavailable; Michelle will use procedural bone animation.', results[1].reason);
      if (michelleAsset) {
        for (const item of playerObjects.values()) if (item.type === 'human') attachMichelleModel(item.root);
        console.info('[CITY RP] Michelle.glb loaded:', (michelleAsset.animations || []).map(a => a.name).join(', '));
      }
      return michelleAsset ? { michelle: michelleAsset, locomotion: locomotionAsset } : null;
    });
  }
  return humanAssetsPromise;
}

function inferFerrariForwardRotation(model) {
  model.updateMatrixWorld(true);
  const names = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
  const wheels = Object.fromEntries(names.map(name => [name, model.getObjectByName(name)]));
  if (Object.values(wheels).some(wheel => !wheel)) return 0;
  const front = new THREE.Vector3();
  const rear = new THREE.Vector3();
  wheels.wheel_fl.getWorldPosition(front);
  const frontRight = new THREE.Vector3(); wheels.wheel_fr.getWorldPosition(frontRight);
  wheels.wheel_rl.getWorldPosition(rear);
  const rearRight = new THREE.Vector3(); wheels.wheel_rr.getWorldPosition(rearRight);
  front.add(frontRight).multiplyScalar(0.5);
  rear.add(rearRight).multiplyScalar(0.5);
  const direction = front.sub(rear);
  if (Math.abs(direction.x) > Math.abs(direction.z)) return direction.x > 0 ? Math.PI / 2 : -Math.PI / 2;
  return direction.z > 0 ? Math.PI : 0;
}

function addTaxiRoofSign(parent, roofY) {
  const sign = new THREE.Group();
  sign.name = 'TaxiRoofSign';
  const base = new THREE.Mesh(
    new THREE.RoundedBoxGeometry(8.2, 0.75, 3.6, 3, 0.28),
    new THREE.MeshStandardMaterial({ color: 0x20262b, metalness: 0.48, roughness: 0.42 })
  );
  base.position.y = 0.2;
  base.castShadow = true;
  base.receiveShadow = true;
  sign.add(base);
  const beacon = new THREE.Mesh(
    new THREE.RoundedBoxGeometry(7.4, 2.0, 3.0, 4, 0.52),
    new THREE.MeshPhysicalMaterial({
      color: 0xf5b000,
      emissive: 0xf5a000,
      emissiveIntensity: 0.85,
      roughness: 0.22,
      metalness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.14
    })
  );
  beacon.position.y = 1.48;
  beacon.castShadow = true;
  sign.add(beacon);
  const label = makeLabelSprite('TAXI', '#f5b000', '#17212a');
  label.scale.set(6.6, 1.9, 1);
  label.position.set(0, 1.48, 1.58);
  sign.add(label);
  const glow = new THREE.PointLight(0xffca48, 0.8, 32, 2);
  glow.position.set(0, 2.7, 0);
  sign.add(glow);
  sign.position.set(0, roofY + 0.35, 0);
  parent.add(sign);
  return sign;
}

function fitModelToTaxiFootprint(model) {
  model.updateMatrixWorld(true);
  let bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const longSide = Math.max(size.x, size.z);
  const shortSide = Math.max(0.001, Math.min(size.x, size.z));
  if (!(longSide > 0.001) || !(size.y > 0.001)) throw new Error('Ferrari GLB has invalid dimensions');

  // Match the existing taxi collider without distorting the Ferrari's proportions.
  // The 42 x 22 x 16.5 world-unit envelope leaves room for wheels and the roof sign.
  const scale = Math.min(42 / longSide, 22 / shortSide, 16.5 / size.y);
  model.scale.multiplyScalar(scale);
  model.updateMatrixWorld(true);
  bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.y -= bounds.min.y;
  model.position.z -= center.z;
  model.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(model);
}

function attachFerrariToTaxi(carRoot, isTaxi = true, trafficColor = 0x477c9a) {
  if (!ferrariAsset || !carRoot || carRoot.userData.gltfModel) return false;
  try {
    const model = SkeletonUtils.clone(ferrariAsset.scene);
    model.name = isTaxi ? 'OfficialThreeJSFerrariTaxi' : 'OfficialThreeJSFerrariTraffic';
    const rotation = inferFerrariForwardRotation(model);
    model.rotation.y = rotation;
    const bodyPaint = new THREE.MeshPhysicalMaterial({
      color: isTaxi ? 0xf5b000 : trafficColor,
      metalness: 0.62,
      roughness: isTaxi ? 0.22 : 0.27,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35
    });
    let bodyPaintAttached = false;
    makeGLTFInstanceMaterials(model, (object, clonedMaterial, sourceMaterial) => {
      const partName = `${object.name || ''} ${sourceMaterial?.name || ''}`.toLowerCase();
      if (/(^|[_ .-])(body|carpaint|paint|exterior)([_ .-]|$)/i.test(partName) || object.name.toLowerCase() === 'body') {
        clonedMaterial.dispose();
        if (!bodyPaintAttached) { bodyPaintAttached = true; return bodyPaint; }
        return bodyPaint.clone();
      }
      if (object.name.toLowerCase().includes('glass') || sourceMaterial?.name?.toLowerCase().includes('glass')) {
        clonedMaterial.color.set(0x1a2b35);
        clonedMaterial.metalness = 0.32;
        clonedMaterial.roughness = 0.13;
        clonedMaterial.transparent = false;
        clonedMaterial.opacity = 1;
        if ('clearcoat' in clonedMaterial) clonedMaterial.clearcoat = 1;
      }
      return clonedMaterial;
    });
    const fittedBounds = fitModelToTaxiFootprint(model);

    const wheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
    const gltfWheels = wheelNames.map(name => {
      const object = model.getObjectByName(name);
      if (!object) return null;
      return {
        object,
        front: name === 'wheel_fl' || name === 'wheel_fr',
        baseX: object.rotation.x,
        baseY: object.rotation.y,
        baseZ: object.rotation.z
      };
    }).filter(Boolean);
    carRoot.add(model);
    const finalBounds = fittedBounds;
    if (isTaxi) addTaxiRoofSign(carRoot, finalBounds.max.y);
    carRoot.userData.gltfModel = model;
    carRoot.userData.gltfWheels = gltfWheels;
    carRoot.userData.gltfWheelSpin = 0;
    if (carRoot.userData.fallbackVisual) {
      carRoot.remove(carRoot.userData.fallbackVisual);
      disposeObject(carRoot.userData.fallbackVisual);
      carRoot.userData.fallbackVisual = null;
    }
    console.info(`[CITY RP] Official Ferrari GLB attached as ${isTaxi ? 'yellow taxi' : 'civilian traffic vehicle'}.`);
    return true;
  } catch (error) {
    console.warn('[CITY RP] Ferrari GLB could not be attached; built-in vehicle fallback remains active.', error);
    return false;
  }
}

function ensureFerrariAsset() {
  if (ferrariAsset) return Promise.resolve(ferrariAsset);
  if (ferrariAssetFailed) return Promise.resolve(null);
  if (!ferrariAssetPromise) {
    ferrariAssetPromise = loadOfficialGLTF(OFFICIAL_GLTF_URLS.ferrari)
      .then(gltf => {
        ferrariAsset = gltf;
        for (const car of staticCars) attachFerrariToTaxi(car, false, car.userData.bodyColor || 0x477c9a);
        for (const item of playerObjects.values()) if (item.type === 'car' && item.player?.taxi) attachFerrariToTaxi(item.root, true);
        return gltf;
      })
      .catch(error => {
        ferrariAssetFailed = true;
        console.warn('[CITY RP] ferrari.glb unavailable; using the built-in sedan fallback.', error);
        return null;
      });
  }
  return ferrariAssetPromise;
}

function updateLoadedHumanAnimation(root, moving, speed, delta) {
  const data = root.userData;
  const wanted = !moving ? 'Idle' : (speed > 142 ? 'Run' : 'Walk');
  if (data.mixer && data.animationActions) {
    const action = data.animationActions[wanted] || data.animationActions.Walk || data.animationActions.Idle || data.animationActions.Run;
    if (action) {
      if (data.activeAction !== action) {
        const previous = data.activeAction;
        action.reset();
        action.enabled = true;
        action.setEffectiveTimeScale(wanted === 'Run' ? 1.12 : 1.0);
        action.setEffectiveWeight(1);
        action.fadeIn(0.22).play();
        if (previous && previous !== action) previous.fadeOut(0.22);
        data.activeAction = action;
        data.activeAnimation = wanted;
      }
      data.mixer.update(delta);
      return true;
    }
  }
  if (data.proceduralBoneRig) {
    data.activeAnimation = wanted;
    data.proceduralBoneRig.update(moving, speed, delta);
    return true;
  }
  return false;
}

function updateVehicleWheels(root, signedDistance, steeringAngle) {
  const data = root.userData;
  if (data.gltfWheels?.length) {
    data.gltfWheelSpin = (data.gltfWheelSpin || 0) + signedDistance / 3.1;
    for (const wheel of data.gltfWheels) {
      wheel.object.rotation.x = wheel.baseX + data.gltfWheelSpin;
      wheel.object.rotation.y = wheel.baseY + (wheel.front ? -steeringAngle : 0);
      wheel.object.rotation.z = wheel.baseZ;
    }
    return;
  }
  for (const wheel of data.wheels || []) {
    if (wheel.front) wheel.steerPivot.rotation.y = -steeringAngle;
    wheel.spin.rotation.x += signedDistance / 3.25;
  }
}
let activeState={me:null,players:[],taxiOrder:null,houses:[]};
let localDriveInput={x:0,y:0,mode:'walk'};
const { vehicleSteeringAngle, advanceVehicle } = VehiclePhysics;
let renderedScene=scene;
let cameraYaw=0;
let cameraPitch=0.48;
let cameraDistance=108;
let isDragging=false;
let lastPointer={x:0,y:0};
const cameraTarget=new THREE.Vector3(520,12,470);
const cameraDesired=new THREE.Vector3();

function addTaxiOrderMarker(order) {
  const group=new THREE.Group();
  const ring=addMesh(new THREE.TorusGeometry(19,2.1,8,40),new THREE.MeshStandardMaterial({color:0xffd84e,emissive:0x6e5012,emissiveIntensity:0.6}),0,0.8,0,group,false,false);
  ring.rotation.x=Math.PI/2;
  const markerText=order.stage==='route'?`КРУГ ${order.index+1}/50`:order.stage==='return'?'ВОЗВРАТ В ПАРК':'ТОЧКА';
  const label=makeLabelSprite(markerText,'#4a3b14','#fff2a8');label.scale.set(42,8,1);label.position.y=28;group.add(label);
  const p=order.target || (order.stage==='pickup'?order.pickup:order.destination);
  group.position.set(p.x/CITY_SCALE,0,p.y/CITY_SCALE);
  scene.add(group);return group;
}
let taxiTargetMarker=null;
let taxiMarkerKey='';

function disposeObject(root) {
  // Character rounded-box geometries and selected avatar materials/textures are shared
  // across multiple network players. Disposing one player's root must never invalidate
  // another player's meshes. Instance-owned resources are still released normally.
  const textureSlots=['map','alphaMap','aoMap','bumpMap','normalMap','roughnessMap','metalnessMap','emissiveMap','envMap'];
  root.traverse(obj=>{
    if(obj.geometry && !obj.geometry.userData?.shared) obj.geometry.dispose();
    if(obj.material) {
      const materials=Array.isArray(obj.material)?obj.material:[obj.material];
      materials.forEach(material=>{
        if(material.userData?.shared) return;
        for(const slot of textureSlots){
          const texture=material[slot];
          if(texture && !texture.userData?.shared) texture.dispose();
        }
        material.dispose();
      });
    }
  });
}
function setState(next) {
  activeState={
    me:next.me||activeState.me,
    players:Array.isArray(next.players)?next.players:activeState.players,
    taxiOrder:next.taxiOrder===undefined?activeState.taxiOrder:next.taxiOrder,
    houses:Array.isArray(next.houses)?next.houses:activeState.houses
  };
  updateHomePlots(activeState.houses);
  const roster=activeState.players.filter(p=>p?.interior!=='warehouse' || p.id===activeState.me?.id).slice();
  if(activeState.me && !roster.some(p=>p.id===activeState.me.id)) roster.push(activeState.me);
  const alive=new Set();
  for(const p of roster) {
    if(!p?.id) continue;
    alive.add(p.id);
    let item=playerObjects.get(p.id);
    const local=p.id===activeState.me?.id;
    const targetScene=local && p.interior==='warehouse' ? warehouseScene : scene;
    const positionScale=(local && p.interior==='warehouse')?1:CITY_SCALE;
    const isTaxi=!!(p.taxi || (local && activeState.taxiOrder));
    const type=isTaxi?'car':'human';
    if(!item || item.type!==type) {
      if(item) { scene.remove(item.root); disposeObject(item.root); }
      const root=type==='car'?createCar(true):createHuman(p.id,p.nickname,local,!!p.isAdmin);
      targetScene.add(root);
      item={root,type,targetX:(Number(p.x)||0)/positionScale,targetZ:(Number(p.y)||0)/positionScale,targetYaw:Number(p.vehicleYaw)||0,steer:Number(p.vehicleSteer)||0,wheelAngle:Number(p.vehicleWheelAngle)||0,vehicleSpeed:Number(p.vehicleSpeed)||0,predictedX:(Number(p.x)||0)/positionScale,predictedZ:(Number(p.y)||0)/positionScale,predictedYaw:Number(p.vehicleYaw)||0,predictedSteer:Number(p.vehicleSteer)||0,predictedSpeed:Number(p.vehicleSpeed)||0,physicsAccumulator:0,visualOffsetX:0,visualOffsetZ:0,visualOffsetYaw:0,angle:0,lastDistance:0,gait:0,walk:0,lastAuthCorrectionAt:0};
      root.position.set(item.targetX,0,item.targetZ);
      playerObjects.set(p.id,item);
    }
    if(item.root.parent!==targetScene){item.root.parent?.remove(item.root);targetScene.add(item.root);}
    item.targetX=(Number(p.x)||0)/positionScale;
    item.targetZ=(Number(p.y)||0)/positionScale;
    if (type==='car') {
      item.targetYaw=Number.isFinite(Number(p.vehicleYaw))?Number(p.vehicleYaw):item.targetYaw;
      item.steer=Number(p.vehicleSteer)||0;
      item.wheelAngle=Number(p.vehicleWheelAngle)||vehicleSteeringAngle(p.vehicleSpeed,p.vehicleSteer);
      item.vehicleSpeed=Number(p.vehicleSpeed)||0;
      // Smooth client reconciliation: never reset the 120 Hz accumulator on
      // an ordinary 30 Hz snapshot. Doing so discarded fractional physics steps
      // and caused a visible hitch every time a packet arrived. Small authority
      // errors are blended into the predicted state; only a true teleport snaps.
      if(local){
        const errX=item.targetX-item.predictedX, errZ=item.targetZ-item.predictedZ;
        const authDistance=Math.hypot(errX,errZ);
        if(authDistance>150){
          item.root.position.set(item.targetX,0,item.targetZ);
          item.predictedX=item.targetX;item.predictedZ=item.targetZ;
          item.predictedYaw=item.targetYaw;item.predictedSteer=item.steer;item.predictedSpeed=item.vehicleSpeed;
          item.visualOffsetX=0;item.visualOffsetZ=0;item.visualOffsetYaw=0;
          item.physicsAccumulator=0;
        }else{
          const blend=1-Math.exp(-10*(1/30));
          item.predictedX+=errX*blend;
          item.predictedZ+=errZ*blend;
          const yawError=Math.atan2(Math.sin(item.targetYaw-item.predictedYaw),Math.cos(item.targetYaw-item.predictedYaw));
          item.predictedYaw+=yawError*blend;
          item.predictedSteer+=(item.steer-item.predictedSteer)*blend;
          item.predictedSpeed+=(item.vehicleSpeed-item.predictedSpeed)*blend;
          item.visualOffsetX=0;item.visualOffsetZ=0;item.visualOffsetYaw=0;
        }
        item.lastAuthCorrectionAt=performance.now();
      }
    }
    item.player=p;
  }
  for(const [id,item] of playerObjects) if(!alive.has(id)) {item.root.parent?.remove(item.root);disposeObject(item.root);playerObjects.delete(id);}
  const order=activeState.taxiOrder;
  const orderPoint=order?(order.target || (order.stage==='pickup'?order.pickup:order.destination)):null;
  const nextMarkerKey=order&&orderPoint?`${order.stage}:${orderPoint.x}:${orderPoint.y}`:'';
  if(nextMarkerKey!==taxiMarkerKey) {
    if(taxiTargetMarker) {
      scene.remove(taxiTargetMarker);
      taxiTargetMarker.traverse(obj=>{
        if(obj.geometry) obj.geometry.dispose();
        if(obj.material) {
          const materials=Array.isArray(obj.material)?obj.material:[obj.material];
          materials.forEach(m=>{if(m.map)m.map.dispose();m.dispose();});
        }
      });
      taxiTargetMarker=null;
    }
    taxiMarkerKey=nextMarkerKey;
    if(order && orderPoint) taxiTargetMarker=addTaxiOrderMarker(order);
  }
}

function mapMovement(screenX,screenY) {
  const x=screenX*Math.cos(cameraYaw)+screenY*Math.sin(cameraYaw);
  const z=-screenX*Math.sin(cameraYaw)+screenY*Math.cos(cameraYaw);
  const len=Math.hypot(x,z)||1;
  return {x:x/len,z:z/len};
}
window.City3D={setState,mapMovement,getCameraYaw:()=>cameraYaw,sceneVersion:'2.3.6',setLocalInput(input){localDriveInput=input&&typeof input==='object'?input:{x:0,y:0,mode:'walk'};}};
window.dispatchEvent(new Event('city3d-ready'));

// Load official civilian character and locomotion donor asynchronously. The built-in avatar remains visible during loading.
ensureMichelleAssets();
// Load the official Ferrari asynchronously; parked traffic keeps its fallback until the GLB is ready.
ensureFerrariAsset();

function resize() {
  const w=Math.max(1,mount.clientWidth),h=Math.max(1,mount.clientHeight);
  camera.aspect=w/h;camera.updateProjectionMatrix();
  renderer.setSize(w,h,false);
  composer.setPixelRatio(adaptivePixelRatio);
  composer.setSize(w,h);
  fxaaPass.material.uniforms.resolution.value.set(1/(w*adaptivePixelRatio),1/(h*adaptivePixelRatio));
}
new ResizeObserver(resize).observe(mount);
resize();

renderer.domElement.addEventListener('pointerdown',e=>{
  if(e.button!==0) return;
  isDragging=true;lastPointer.x=e.clientX;lastPointer.y=e.clientY;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove',e=>{
  if(!isDragging)return;
  const dx=e.clientX-lastPointer.x,dy=e.clientY-lastPointer.y;
  lastPointer.x=e.clientX;lastPointer.y=e.clientY;
  cameraYaw+=dx*0.006;
  cameraPitch=THREE.MathUtils.clamp(cameraPitch+dy*0.0035,0.22,0.92);
});
function stopDrag(){isDragging=false;}
renderer.domElement.addEventListener('pointerup',stopDrag);
renderer.domElement.addEventListener('pointercancel',stopDrag);
renderer.domElement.addEventListener('lostpointercapture',stopDrag);
renderer.domElement.addEventListener('wheel',e=>{
  e.preventDefault();cameraDistance=THREE.MathUtils.clamp(cameraDistance+e.deltaY*0.06,78,190);
},{passive:false});

const clock=new THREE.Clock();
function smoothAngle(current,target,t) {
  const delta=Math.atan2(Math.sin(target-current),Math.cos(target-current));
  return current+delta*t;
}
function adaptRenderQuality(){
  fpsFrames++;const now=performance.now();
  if(now-fpsWindowStart>=2200){
    const fps=fpsFrames*1000/(now-fpsWindowStart);fpsFrames=0;fpsWindowStart=now;
    const next=fps<42?Math.max(.82,adaptivePixelRatio-.12):fps>58?Math.min(renderPixelRatio,adaptivePixelRatio+.04):adaptivePixelRatio;
    if(fps<31)ssaoPass.enabled=false;else if(fps>44)ssaoPass.enabled=true;
    if(Math.abs(next-adaptivePixelRatio)>.005){
      adaptivePixelRatio=next;composer.setPixelRatio(adaptivePixelRatio);
      composer.setSize(mount.clientWidth,mount.clientHeight);
      fxaaPass.material.uniforms.resolution.value.set(1/(mount.clientWidth*adaptivePixelRatio),1/(mount.clientHeight*adaptivePixelRatio));
    }
  }
}
function animate() {
  const frameDelta=clock.getDelta();
  const dt=Math.min(frameDelta,0.20);
  const me=activeState.me;
  const localId=me?.id;
  let followItem=localId?playerObjects.get(localId):null;
  if(!followItem && me) followItem=[...playerObjects.values()][0];

  for(const [id,item] of playerObjects) {
    const root=item.root;
    let dx=item.targetX-root.position.x;
    let dz=item.targetZ-root.position.z;
    let dist=Math.hypot(dx,dz);
    const isLocal=id===localId;
    let moving=dist>0.16;
    if(item.type==='car' && isLocal && localDriveInput.mode==='vehicle'){
      // Fixed 120 Hz client physics. Render FPS no longer changes the car's
      // acceleration, turn radius or position integration.
      item.physicsAccumulator=Math.min((item.physicsAccumulator||0)+dt,0.25);
      let travelled=0,lastWheelAngle=item.wheelAngle;
      while(item.physicsAccumulator>=1/120){
        const next=advanceVehicle(
          {yaw:item.predictedYaw,speed:item.predictedSpeed,steer:item.predictedSteer},
          localDriveInput,
          item.predictedX*CITY_SCALE,
          item.predictedZ*CITY_SCALE,
          1/120,
          8
        );
        item.predictedYaw=next.yaw;item.predictedSpeed=next.speed;item.predictedSteer=next.steer;
        item.predictedX=next.x/CITY_SCALE;item.predictedZ=next.y/CITY_SCALE;
        lastWheelAngle=next.wheelAngle;
        travelled+=next.speed/120/CITY_SCALE;
        item.physicsAccumulator-=1/120;
      }
      const offsetDecay=Math.exp(-dt/0.115);
      item.visualOffsetX*=offsetDecay;item.visualOffsetZ*=offsetDecay;item.visualOffsetYaw*=offsetDecay;
      root.position.x=item.predictedX+item.visualOffsetX;
      root.position.z=item.predictedZ+item.visualOffsetZ;
      root.rotation.y=item.predictedYaw+item.visualOffsetYaw;
      item.steer=item.predictedSteer;item.wheelAngle=lastWheelAngle;
      dist=travelled;
      moving=Math.abs(item.predictedSpeed)>1;
      updateVehicleWheels(item.root,travelled,item.wheelAngle);
    } else {
      const smoothing=1-Math.exp(-(isLocal?27:13)*dt);
      root.position.x+=dx*smoothing;
      root.position.z+=dz*smoothing;
      if(item.type==='car'){
        root.rotation.y=smoothAngle(root.rotation.y,item.targetYaw,1-Math.exp(-15*dt));
        updateVehicleWheels(item.root, item.vehicleSpeed*dt/CITY_SCALE, item.wheelAngle);
      } else if(moving) {
        const targetYaw=Math.atan2(-dx,-dz);
        root.rotation.y=smoothAngle(root.rotation.y,targetYaw,1-Math.exp(-16*dt));
      }
    }
    if(item.type==='human') {
      const u=root.userData;
      const visualSpeed=dt>0?dist/dt:0;
      const gltfAnimated=updateLoadedHumanAnimation(root,moving&&visualSpeed>1.0,visualSpeed,dt);
      if(!gltfAnimated){
        item.gait+=( (moving?1:0)-item.gait )*(1-Math.exp(-10.5*dt));
        if(item.gait>0.002) item.walk+=dt*(6.8+item.gait*3.6);
        const stride=Math.min(1,item.gait);
        const swing=Math.sin(item.walk)*0.62*stride;
        u.legs?.forEach((l,i)=>{l.hip.rotation.x=swing*l.sign;l.knee.rotation.x=Math.max(0,-swing*l.sign)*1.05;});
        u.arms?.forEach((a,i)=>{a.shoulder.rotation.x=-swing*a.sign*0.96;a.elbow.rotation.x=0.10+Math.max(0,swing*a.sign)*0.34;});
        if(u.torso) { u.torso.rotation.z=Math.sin(item.walk*2)*0.018*stride; u.torso.rotation.x=0.025*stride; u.torso.position.y=(u.torsoBaseY??18.8)+Math.abs(Math.sin(item.walk*2))*0.13*stride; }
        if(u.head) u.head.rotation.z=Math.sin(item.walk)*0.025*stride;
      }
      root.position.y=0;
      if(u.healthFg && item.player) u.healthFg.scale.x=Math.max(0.02,Number(item.player.health??100)/100);
      if(u.carriedBox) u.carriedBox.visible=!!item.player?.carrying;
    } else if(!(isLocal && localDriveInput.mode==='vehicle')) {
      updateVehicleWheels(item.root, item.vehicleSpeed*dt/CITY_SCALE, item.wheelAngle);
    }
  }

  if(followItem) {
    const p=followItem.root.position;
    cameraTarget.set(p.x,10,p.z);
    const horizontal=cameraDistance*Math.cos(cameraPitch);
    const room=me?.interior==='warehouse';
    const localHorizontal=room?Math.min(cameraDistance,92)*Math.cos(cameraPitch):horizontal;
    const followYaw=followItem.type==='car'?followItem.root.rotation.y+cameraYaw:cameraYaw;
    const worldScale=room?1:CITY_SCALE;
    cameraDesired.set(
      p.x*worldScale+Math.sin(followYaw)*localHorizontal,
      (room?15:10)+(room?Math.min(cameraDistance,92):cameraDistance)*Math.sin(cameraPitch),
      p.z*worldScale+Math.cos(followYaw)*localHorizontal
    );
    // Follow the already-smoothed character transform directly. A second camera spring
    // created visible oscillation against 8 Hz authoritative position packets.
    camera.position.copy(cameraDesired);
    const lookPoint=new THREE.Vector3(p.x*(room?1:CITY_SCALE),me?.interior==='warehouse'?12:11,p.z*(room?1:CITY_SCALE));
    camera.lookAt(lookPoint);
  }
  if(taxiTargetMarker) taxiTargetMarker.rotation.y+=dt*0.55;
  renderedScene=me?.interior==='warehouse'?warehouseScene:scene;
  renderPass.scene=renderedScene;
  ssaoPass.scene=renderedScene;
  composer.render();
  adaptRenderQuality();
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

// Keep an actionable error visible instead of silently showing an empty panel.
window.addEventListener('error',e=>{
  if(String(e.message||'').toLowerCase().includes('three') || String(e.filename||'').includes('three-world') || String(e.filename||'').includes('three.module')) {
    errorPanel?.classList.remove('hidden');
  }
});
window.addEventListener('unhandledrejection',e=>{
  if(String(e.reason||'').toLowerCase().includes('three') || String(e.reason||'').includes('vendor/three')) errorPanel?.classList.remove('hidden');
});

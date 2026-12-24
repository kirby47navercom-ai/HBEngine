// A generated large level for checks: one hilly terrain, foliage, scattered blocks with collision, loose crates and an
// optional navigation mesh. Same numbers in, same level out.
import {createWorldAsset,terrainMesh,terrainHeight} from '../prototype/world-assets.js';
import {bakeNavigationMesh} from '../prototype/navigation-mesh.js';
import {place,sunRotation} from './native-shot.mjs';

export function largeLevel({size=2048,resolution=257,props=4000,plants=20000,crates=60,seed=1,origin=[0,0,0],navigation=false,settings={}}={}){
  let state=seed>>>0;const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296),half=size/2,hill=(x,z)=>Math.sin(x/90)*7+Math.cos(z/130)*9+Math.sin((x+z)/37)*1.5;
  const terrain=createWorldAsset('terrain','Land');terrain.size=[size,size];terrain.resolution=[resolution,resolution];terrain.layers=[{name:'Grass',color:[.25,.42,.16]},{name:'Rock',color:[.42,.4,.37]}];terrain.heights=[];terrain.weights=[];
  for(let y=0;y<resolution;y++)for(let x=0;x<resolution;x++){const h=hill((x/(resolution-1)-.5)*size,(y/(resolution-1)-.5)*size),w=Math.min(1,Math.max(0,(h-6)/5));terrain.heights.push(h);terrain.weights.push([1-w,w]);}
  const plant=createWorldAsset('mesh','Bush');plant.vertices=plant.vertices.map(([x,y,z])=>[x*.6,(y+.5)*.9,z*.6]);
  const spot=()=>{const x=(random()-.5)*(size-20),z=(random()-.5)*(size-20);return [x,terrainHeight(terrain,x,z),z];},world=p=>p.map((v,i)=>v+origin[i]);
  const foliage={...createWorldAsset('foliage','Bushes'),mesh:'Assets/Bush.hbmesh.json',instances:Array.from({length:plants},(_,i)=>({id:'b'+i,position:spot(),rotation:[0,random()*360,0],scale:[1,1,1].map(()=>.7+random()*.8)}))};
  const colors=['#8d8478','#6f7a68','#a08e70','#7b6a5c'],files={'Assets/Land.hbterrain.json':terrain,'Assets/Bush.hbmesh.json':plant,'Assets/Bushes.hbfoliage.json':foliage};
  const objects=[place('directionalLight',{id:'sun',rotation:sunRotation([.4,1,.6])},{DirectionalLight:{intensity:3}}),
    place('cube',{id:'land',name:'Land',position:[...origin],asset:'Assets/Land.hbterrain.json'},{MeshRenderer:{mesh:'Assets/Land.hbterrain.json'},WorldCollision:{}}),
    place('cube',{id:'bushes',name:'Bushes',position:[...origin],asset:'Assets/Bushes.hbfoliage.json',materialSurface:{light:3.2,color:'#3f6d2c',metalness:0,roughness:1}},{MeshRenderer:{mesh:'Assets/Bushes.hbfoliage.json'}})];
  for(let i=0;i<props;i++){const p=spot(),h=1+random()*6;objects.push(place('cube',{id:'block'+i,position:world([p[0],p[1]+h/2-.3,p[2]]),rotation:[0,random()*360,0],scale:[1+random()*3,h,1+random()*3],materialSurface:{light:3.2,color:colors[i%4],metalness:0,roughness:.9}},{BoxCollider:{}}));}
  for(let i=0;i<crates;i++){const p=spot();objects.push(place('cube',{id:'crate'+i,position:world([p[0],p[1]+1.5,p[2]])},{BoxCollider:{},Rigidbody:{}}));}
  if(navigation){files['Assets/Land.hbnavmesh.json']=bakeNavigationMesh(terrainMesh(terrain),{name:'Land'});objects.push(place('navigation',{id:'nav',position:[...origin]},{NavigationMesh:{asset:'Assets/Land.hbnavmesh.json'}}));}
  return {objects,files,terrain,height:(x,z)=>terrainHeight(terrain,x-origin[0],z-origin[2])+origin[1],runtime:{worldPartition:true,partitionCellSize:128,partitionRange:256,...settings}};
}

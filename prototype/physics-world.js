import {characterVelocity} from './character-velocity.js';
import {objectRevision,touchComponents,objectMapOf,objectsWhere,touchTransform,revisionTrust,revisionConfig,revisionSnapshot,sameRevision,reportRevisionMismatch,subscribeObjectChanges,unsubscribeObjectChanges,listVersion,watchObjectList} from './object-revision.js';
import {JointRuntimeRecords} from './joint-runtime-records.js';
import {validActorScale} from './transform-scale.js';
import {DeformableWorld} from './deformable-physics.js';
import {jointLockedAxes,configureJointDOFs} from './joint-dofs.js';
import {RaycastVehicles} from './vehicle-physics.js';
import {jointFrames,applyJointFrames} from './joint-frames.js';
import {valid2DAsset} from './two-d-assets.js';
import {Vector3,Quaternion,Euler} from 'three';
import {componentDefaultValues,objectComponents,enabledComponent,validComponentProperties} from './scene-components.js';
import {sceneWorldMatrix,sceneWorldPosition,setSceneWorldPosition} from './scene-runtime.js';
import {geometryColliderTypes,geometryDescriptor,colliderGeometryRadius,geometryContract} from './collision-geometry.js';
import {sameRuntimeData,runtimeDataMatcher} from './runtime-data-equal.js';
import {swimVelocity} from './swimming.js';
// Compiled field-by-field comparisons for cached static colliders (one per component schema).
const staticMatchers=new Map(),matchStatic=(match,snapshot,current)=>match?match.test(snapshot,current):sameRuntimeData(snapshot,current);

export const colliderTypes=new Set(['BoxCollider','SphereCollider','CapsuleCollider','BoxCollider2D','CircleCollider2D','CapsuleCollider2D',...geometryColliderTypes]);
const physicsDimensionUsed=(o,d)=>{for(const c of objectComponents(o))if((colliderTypes.has(c.type)||physicsBodyTypes.has(c.type))&&(c.type.endsWith('2D')?2:3)===d)return true;if(o.tileColliders)for(const c of o.tileColliders)if(colliderTypes.has(c.type)&&(c.type.endsWith('2D')?2:3)===d)return true;return false;};
const physicsBodyTypes=new Set(['Rigidbody','Rigidbody2D','CharacterMovement','CharacterMovement2D','PhysicsConstraint','PhysicsConstraint2D','Cloth','Rope2D','RaycastVehicle']);
export const physicsQueryKeys=new Set(['physicsRaycast','physicsRaycastAll','physicsSphereCast','physicsBoxCast','physicsOverlapSphere','physicsOverlapBox','physicsClosestPoint']);
export const physicsContract={backend:'rapier',version:'0.21.0',dimensions:[2,3],geometry:geometryContract,units:{distance:'m',mass:'kg',transformRotation:'degree',jointAngle:'degree',jointAngularSpeed:'degree/s',angularVelocity:'rad/s',force:'N',torque:'N*m'},forceModes:['force','acceleration','impulse','velocityChange'],massBehavior:'automatic density mass with active shapes; configured mass without colliders; no shape-free inertia editing',queryKeys:[...physicsQueryKeys],queryDefaults:{dimension:3,mask:-1,includeTriggers:false,ignore:null},queryBehavior:{geometry:'exact primitive, convex/triangle mesh, concave 2D polygons and open edges',algorithm:'linear collider candidates, exact narrow phase',results:'HitResult or HitResult[]; overlaps deduplicate actor IDs',closestPointNormal:[0,0,0],teleports:'visible before next step',crossDimension:false},limits:{collidersPerDimension:null,querySnapshotColliders:null,querySnapshotObjects:null,jointsPerDimension:null,queryResults:null,cppQueriesPerCall:128,cppQueryBytes:4000000},cpp:{softQueries:{geometry:'current live cloth/rope shapes merged with immutable per-call rigid snapshot; no particle arrays copied',filter:'matching dimension/mask/ignore and snapshot collisionEnabled; retained disabled soft shape may be queried after a local C++ enable',transforms:'local C++ rigid transforms apply immediately; soft particles remain at their actual physical positions until queued changes/simulation run',transport:'one live callback only when matching soft actors exist; no extra IPC for rigid-only or excluded masks',lifetime:'authorized actor IDs and finite typed results; closed query scope rejects late callback; missing live channel rejects explicitly'},queries:'synchronous read-only world, current C++ transforms/collision flags',writes:'queued and applied by VM after function returns'},rope2D:{dimension:2,plane:'XY; world Z kept for drawing',particles:'2..4096 per rope; no rope actor count cap',pins:'none/start/end/both plus per-index overrides; same mouse/keyboard pin editor',render:'reused triangle ribbon, material assignment, dynamic vertex stream',limitations:['no tearing/plasticity, skinned tube or GPU solver','C++ surface queries use live shape callback; particle arrays are not in snapshots']},cloth:{dimension:3,distribution:"Optional tensionOnly structural edges and sparse normalized massWeights; ordinary component authoring/queued C++ setters, actual mass in requested particle pages; changing distribution rebuilds rest state, hot materials preserve it.",index:'u*rows+v',pins:'preset plus per-index overrides; moving owner follows pinned local points',force:'world total N; impulses N*s, per-particle index or -1 whole',collision:'same Rapier world and symmetric layer/mask filters; self contacts optional',diagnostics:'summary in gameplayDebug.cloth; runtime.cloth reads at most256 requested particles',limits:['rectangular 2..256 grid per axis; no cloth actor count cap','property/topology/scale changes rebuild rest state; external force does not','no skinned clothing, painted distance tether, tearing, GPU cloth']},jointAxes:'positive relative owner movement; 2D Z rotation, XY translation',jointBreakage:{thresholds:['breakDistance m; 0 off','breakAngle shortest degrees from captured relative pose; 0 off'],commands:['physicsJointBreak / hb::Physics::SetJointBroken'],sampling:'Pre/post fixed step; actual anchor world distance and relative body orientation. XY only in 2D; not solver reaction-force estimation.',lifetime:'Sticky for matching component and body generations; explicit repair or disable/re-enable recaptures current pose. Authored properties unchanged.',inspection:'runtime.physics.joints copied broken/breakState; gameplayDebug.jointBreaks keeps one last state per component, cleaned on retirement/dispose'},jointIndex:{storage:'Reference-only per-owner order and breakable candidate membership; replaced/retired records removed.',work:'Pre/post substep scans configured intact break candidates only. Target joint pages/manual break use owner membership. Ordinary whole-world synchronization and solver costs remain.',identity:'Opaque paired owner/component key prevents separator collisions; no new actor or joint count cap.'},jointLimitations:['legacy slider requires aligned frames; independent local frames are opt-in','2D ball is an unconstrained revolute joint','no solver reaction-force threshold, plasticity or multi-body articulation']};
// Per-object helpers for sync(): plain loops, no closure or temporary array per object per frame.
const hasComponentType=(list,type)=>{for(const c of list)if(c.type===type)return true;return false;};
const physicsSourceComponents=list=>{const out=[];for(const c of list)if(colliderTypes.has(c.type)||physicsBodyTypes.has(c.type))out.push(c);return out;};
const samePoseInput=(input,o)=>{if(!input)return false;for(let i=0;i<input.length;i++)if(input[i]!==(i<3?o.position[i]:i<6?o.rotation[i-3]:o.scale[i-6]))return false;return true;};
const copy=structuredClone,rad=Math.PI/180,vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const xyz=v=>({x:v[0],y:v[1],z:v[2]}),array=v=>[v.x,v.y,v.z??0],emptyHit=()=>({hit:false,position:[0,0,0],normal:[0,0,0],actor:null});
const qValue=q=>({x:q.x,y:q.y,z:q.z,w:q.w});
const poseValues=p=>[p.position.x,p.position.y,p.position.z,p.rotation.x,p.rotation.y,p.rotation.z,p.rotation.w];
const sameValues=(a,b)=>{if(!a||!b||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;};
const pose=(object,objects)=>{const position=new Vector3(),rotation=new Quaternion(),scale=new Vector3();sceneWorldMatrix(object,objects).decompose(position,rotation,scale);return {position,rotation,scale};};
// world.step() re-maps every body, collider and joint through per-handle WASM callbacks after each step (O(n) with
// ~4n boundary crossings). The JS sets already stay in sync for everything created/removed through the API; only soft
// body topology changes inside the step can add or remove handles. So the full re-map runs only when soft bodies exist
// or a raw count differs from its JS map.
const stepWorld=(world,events,hooks)=>{world.physicsPipeline.step(world.gravity,world.integrationParameters,world.islands,world.broadPhase,world.narrowPhase,world.bodies,world.colliders,world.softBodies,world.impulseJoints,world.multibodyJoints,world.ccdSolver,events,hooks);
 if(world.softBodies.len()||world.softBodies.raw.len()||world.bodies.raw.len()!==world.bodies.len()||world.colliders.raw.len()!==world.colliders.len()||world.impulseJoints.raw.len()!==world.impulseJoints.len())world.mapNewSoftBodies();};
const libraries=new Map();
export function loadPhysicsLibraries(dimensions=[2,3]){
  if(!Array.isArray(dimensions)||dimensions.some(dim=>dim!==2&&dim!==3))throw Error('물리 라이브러리 차원을 확인하세요.');
  return Promise.all(dimensions.map(dim=>{if(!libraries.has(dim)){const module=dim===2?import('../node_modules/@dimforge/rapier2d-compat/dist/rapier.mjs'):import('../node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs');libraries.set(dim,module.then(async m=>{await m.init();return m.default;}).catch(error=>{libraries.delete(dim);throw error;}));}return libraries.get(dim);}));
}

// Each dimension has its own narrow phase and solver. Object IDs remain shared
// with the editor, VM and C++ world; a collider never crosses dimensions.
// Rigid bodies keep every solver step; the points of soft bodies, many and light, are content with half of them.
function limitSolverSteps(world,steps,dim){
  const few=dim===3?Math.min(4,steps):steps;world.numSolverIterations=few;if(steps===few)return;
  const create=world.createRigidBody.bind(world);world.createRigidBody=desc=>create(desc.setAdditionalSolverIterations(steps-few));
}
export function createRigidPhysics(objects,options={}){
  const dt=options.fixedStep??options.fixedDeltaTime??1/60,maxSubsteps=options.maxSubsteps??8,gravity=options.gravity??[0,-9.81,0];
  if(!vector(gravity)||!Number.isFinite(dt)||dt<=0||dt>1||!Number.isInteger(maxSubsteps)||maxSubsteps<1||maxSubsteps>128)throw Error('물리 설정을 확인하세요.');
  const rootMotions=new Map(),rootDriven=new Set();const spaces=new Map(),materials=new Map(options.materials||[]),inputs=new Map(),keys=new Map(),jumps=new Set();
  // Character state owned by physics: crouch requests/shapes, launches waiting for the next fixed step, objects still in a
  // launch, airborne tracking and landings waiting to be read (takeLandings).
  const crouches=new Map(),launches=[],launched=new Map(),airborne=new Map(),landings=[],standing=new Map(),rides=new Map();
  const crouchShapes={CapsuleCollider:1,BoxCollider:1,CapsuleCollider2D:1,BoxCollider2D:1};
  // forceObjects: ConstantForce owners found by the latest sync (the force loop runs right after it).
  const forceObjects=new Set(),movementObjects=new Set();
  // Objects whose own body and colliders are replaced by bodies of a feature (ragdoll, broken pieces, soft body): object ->
  // record that receives impulses and velocities meant for the object.
  const bodyOwners=new Map();
  // Partial sync (docs/CHANGE_TRACKING_DESIGN.md): while physics revisions are trusted, a sync visits only announced
  // objects plus bodies with physics properties (scripts may set their velocities) and parented bodies (parents move
  // them). Membership changes of the object list (watched methods, index replacement, length), material count,
  // deformables, verify mode, query worlds and every FULL_SYNC_EVERY-th sync take the full path.
  // Opt-in (options.partialSync, set by the game runtime whose writers announce): other users keep full syncs.
  // Partial syncs also force a full check on a rotating window of SAMPLE_WINDOW unvisited objects, so an unannounced write
  // is found, reported and switches trust off (full syncs again).
  const FULL_SYNC_EVERY=30,SAMPLE_WINDOW=64,partialSyncEnabled=options.partialSync===true&&!options.queryOnly,pendingChanges=partialSyncEnabled?subscribeObjectChanges():null,forcedChecks=new Set();if(partialSyncEnabled)watchObjectList(objects);let sampleCursor=0;
  let objectIndex=null,lastListVersion=-1,lastListLength=-1,lastMaterialCount=-1,syncsSinceFull=0;
  function syncList(){
    let partial=!!pendingChanges&&!!objectIndex&&revisionTrust.physics&&!revisionConfig.verify&&listVersion(objects)===lastListVersion&&objects.length===lastListLength&&materials.size===lastMaterialCount&&syncsSinceFull<Math.max(FULL_SYNC_EVERY,Math.ceil(objects.length/SAMPLE_WINDOW))&&![...spaces.values()].some(s=>s.deformables?.items?.size);
    if(partial)for(const o of pendingChanges){const components=objectComponents(o);if(hasComponentType(components,'Cloth')||hasComponentType(components,'Rope2D')){partial=false;break;}}
    if(!partial){syncsSinceFull=0;forcedChecks.clear();pendingChanges?.clear();objectIndex=new Map();objects.forEach((o,i)=>objectIndex.set(o,i));lastListVersion=listVersion(objects);lastListLength=objects.length;lastMaterialCount=materials.size;return objects;}
    syncsSinceFull++;const set=new Set();for(const o of pendingChanges)if(objectIndex.has(o))set.add(o);pendingChanges.clear();
    for(const s of spaces.values()){for(const r of s.pRecords??[])if(objectIndex.has(r.object))set.add(r.object);for(const r of s.childRecords??[])if(objectIndex.has(r.object))set.add(r.object);}
    forcedChecks.clear();for(let i=0;i<SAMPLE_WINDOW&&i<objects.length;i++){const o=objects[(sampleCursor+i)%objects.length];if(!set.has(o)){set.add(o);forcedChecks.add(o);}}sampleCursor=(sampleCursor+SAMPLE_WINDOW)%Math.max(1,objects.length);
    // Same visiting order as a full sync (object list order): creation order decides collider handles and contact order.
    return [...set].sort((a,b)=>objectIndex.get(a)-objectIndex.get(b));
  }let revisionSamples=0,dimensionScans=0,prepared=false,disposed=false,accumulator=0,elapsed=0,lastContacts=[],nonce=0,writingBatch=false;const pendingSpaces=new Map(),timing={syncCalls:0,staticReused:0,staticRefreshed:0,syncMs:0,stepMs:0,solverMs:0};
  const alive=()=>{if(disposed)throw Error('종료된 물리 월드예요.');};
  const properties=(o,dim)=>{
    const type=dim===2?'Rigidbody2D':'Rigidbody',movement=enabledComponent(o,dim===2?'CharacterMovement2D':'CharacterMovement');
    const rb=enabledComponent(o,type),other=enabledComponent(o,dim===2?'Rigidbody':'Rigidbody2D');
    if(rb&&other)throw Error(o.name+': 한 오브젝트에는 한 차원의 Rigidbody만 사용할 수 있어요.');
    // netProxy: moved by the network (network-world.js), so forces and gravity must not pull it away.
    if(rb)return o.netProxy?{...rb,movement,bodyType:'kinematic',isKinematic:true}:{...rb,movement};
    return movement?{...componentDefaultValues(type),movement,...(o.netProxy?{bodyType:'kinematic',isKinematic:true}:{})}:null;
  };
  const typeOf=p=>options.queryOnly||!p?'static':p.isKinematic?'kinematic':p.bodyType||'dynamic';
  const record=(o,dim)=>spaces.get(dim)?.bodies.get(o.id);
  const constrained=(r,v,angular=false)=>v.map((value,i)=>(angular?(r.p?.movement?[1,1,1]:r.p?.freezeRotation)?.[i]||r.dim===2&&i!==2:r.p?.freezePosition?.[i]||r.dim===2&&i===2)?0:value);
  const dynamic=o=>{alive();if(bodyOwners.has(o))return bodyOwners.get(o);if(!writingBatch)sync();const r=record(o,2)?.p?record(o,2):record(o,3);if(!r?.p||!r.body.isDynamic())throw Error('활성화된 동적 Rigidbody가 필요해요.');return r;};
  // Mass and CCD are read again only after the body's colliders/configuration changed (massValue/ccdValue reset).
  const mirror=(r,sleeping)=>{
    if(options.queryOnly||!r.p)return;
    const velocity=array(r.body.linvel()),angular=r.dim===2?[0,0,r.body.angvel()]:array(r.body.angvel());
    if(r.p){r.object.velocity=velocity;r.object.angularVelocity=angular;r.lastVelocity=velocity.slice();r.lastAngular=angular.slice();r.object.gameplayDebug={...r.object.gameplayDebug,physics:{dimension:r.dim,bodyType:typeOf(r.p),mass:r.massValue??=r.body.mass(),sleeping:sleeping??r.body.isSleeping(),velocity,angularVelocity:angular,ccd:r.ccdValue??=r.body.isCcdEnabled(),colliders:r.colliders.size}};}
  };
  const coefficients=(p,R)=>{const merged={...p,...materials.get(p.physicalMaterial)};return {...merged,frictionCombine:R.CoefficientCombineRule[{average:'Average',min:'Min',max:'Max',multiply:'Multiply'}[merged.frictionCombine]||'Average']};};
  function shape(component,scale,R,dim){
    const p={...componentDefaultValues(component.type),...component.properties},s=scale.toArray().map(Math.abs);
    if(geometryColliderTypes.has(component.type))return geometryDescriptor(component.type,p,s,R);
    if(component.type.includes('Sphere')||component.type.includes('Circle'))return R.ColliderDesc.ball(p.radius*Math.max(...s.slice(0,dim)));
    if(component.type.startsWith('Capsule')){const radius=p.radius*(dim===2?s[0]:Math.max(s[0],s[2]));return R.ColliderDesc.capsule(Math.max(0,p.height*s[1]/2-radius),radius);}
    return dim===2?R.ColliderDesc.cuboid(p.extent[0]*s[0],p.extent[1]*s[1]):R.ColliderDesc.cuboid(...p.extent.map((v,i)=>v*s[i]));
  }
  const crouchCollider=o=>objectComponents(o).find(c=>crouchShapes[c.type]&&c.properties?.enabled!==false&&!c.properties?.trigger&&!['none','query'].includes(c.properties?.collisionMode));
  const characterOf=o=>enabledComponent(o,'TopDownMovement2D')?null:enabledComponent(o,'CharacterMovement2D')||enabledComponent(o,'CharacterMovement');
  // The lowered copy of a crouching character's collider; its bottom stays where the authored one is. The authored
  // component is never changed, so saves and property reads keep the standing size.
  function crouchedComponent(o,state,component){
    const p={...componentDefaultValues(component.type),...component.properties},wanted=characterOf(o)?.crouchHeight??1,key=JSON.stringify([p,wanted,o.scale]);if(state.key===key&&state.source===component)return state.component;
    const capsule=component.type.startsWith('Capsule'),s=o.scale.map(Math.abs),least=capsule?2*p.radius*(component.type.endsWith('2D')?s[0]:Math.max(s[0],s[2]))/s[1]:0,full=capsule?Math.max(p.height,least):p.extent[1]*2,height=Math.min(full,Math.max(least,wanted));
    const properties={...p,center:p.center.map((v,i)=>i===1?v-(full-height)/2:v),...(capsule?{height}:{extent:p.extent.map((v,i)=>i===1?height/2:v)})};
    Object.assign(state,{key,source:component,component:{...component,properties}});return state.component;
  }
  // Room to stand: the authored shape, slightly smaller so the floor and walls it touches do not count.
  function canStand(o,r,component){
    const {R,colliders}=spaces.get(r.dim),transform=pose(o,objects),p={...componentDefaultValues(component.type),...component.properties},solid=shape(component,transform.scale,R,r.dim).shape,margin=.02,own=[...r.colliders.values()].find(c=>c.component.id===component.id)??[...r.colliders.values()][0];
    if(!own)return true;if(solid.radius!==undefined)solid.radius=Math.max(solid.radius*.5,solid.radius-margin);else solid.halfExtents=xyz(array(solid.halfExtents).map(v=>Math.max(v*.5,v-margin)));
    const q=r.dim===2?new Quaternion().setFromAxisAngle(new Vector3(0,0,1),r.body.rotation()):new Quaternion().copy(r.body.rotation()),at=new Vector3(...p.center).multiply(transform.scale).applyQuaternion(q).add(new Vector3(...array(r.body.translation()))),turn=r.dim===2?r.body.rotation():qValue(q);
    for(const c of colliders.values())if(c.object!==o&&!c.collider.isSensor()&&pairAllowed(spaces.get(r.dim),own.collider.handle,c.collider.handle)&&c.collider.intersectsShape(solid,xyz(at.toArray()),turn))return false;
    return true;
  }
  function characterRequests(){
    let resized=false;
    for(const [o,state] of crouches){
      const r=o.poolActive===false||!objects.includes(o)||!characterOf(o)?null:record(o,2)?.p?record(o,2):record(o,3),component=r&&crouchCollider(o);
      if(!component){crouches.delete(o);o.crouched=o.standBlocked=false;if(r){r.synced=undefined;resized=true;}continue;}
      if(state.wanted){o.standBlocked=false;if(!o.crouched){o.crouched=true;r.synced=undefined;resized=true;}}
      else if(o.crouched&&!canStand(o,r,component))o.standBlocked=true;
      else{crouches.delete(o);if(o.crouched){r.synced=undefined;resized=true;}o.crouched=o.standBlocked=false;}
    }
    for(const {o,velocity,horizontal,vertical} of launches.splice(0)){
      const r=o.poolActive===false||!objects.includes(o)?null:record(o,2)?.p?record(o,2):record(o,3);if(!r?.body.isDynamic())continue;
      const now=array(r.body.linvel()),up=r.dim===3||!enabledComponent(o,'TopDownMovement2D')?1:-1;r.body.setLinvel(xyz(constrained(r,velocity.map((v,i)=>(i===up?vertical:horizontal)?v:now[i]+v))),true);launched.set(o,0);
    }
    return resized;
  }
  // Landing: a walking character that was off the ground for at least 3 steps (steps over seams and bumps do not count).
  function trackLandings(){
    for(const o of movementObjects){const move=characterOf(o);if(!move||move.movementMode==='flying'||o.swimming){airborne.delete(o);continue;}
      const y=o.position[1],air=airborne.get(o);
      if(!o.grounded){if(air){air.steps++;air.top=Math.max(air.top,y);air.speed=Math.max(0,-(o.velocity?.[1]??0));}else airborne.set(o,{steps:1,top:y,speed:0});}
      else if(air){airborne.delete(o);if(air.steps>=3)landings.push({object:o,speed:air.speed,height:Math.max(0,air.top-y)});if(landings.length>1000)landings.shift();}}
    for(const [o,steps] of launched)if(steps>=2&&(o.grounded||!objects.includes(o)))launched.delete(o);else launched.set(o,steps+1);
  }
  function setPose(r,p,kinematic=false){
    const rotation=r.dim===2?new Euler().setFromQuaternion(p.rotation).z:qValue(p.rotation),position=xyz(p.position.toArray());
    if(kinematic){r.body.setNextKinematicTranslation(position);r.body.setNextKinematicRotation(rotation);}
    else{r.body.setTranslation(position,true);r.body.setRotation(rotation,true);}
  }
  // Component kinds sync() needs per object, kept per announced component revision in the game runtime (trusted, not
  // verify mode); otherwise read every time.
  const kindCache=new WeakMap();
  function componentKinds(o,list){
    const rev=options.staticCache&&revisionTrust.physics&&!revisionConfig.verify?objectRevision(o)?.components:undefined,cached=rev!==undefined?kindCache.get(o):null;
    if(cached&&cached.rev===rev&&cached.list===list)return cached;
    const kinds={rev,list,PhysicsConstraint:hasComponentType(list,'PhysicsConstraint'),PhysicsConstraint2D:hasComponentType(list,'PhysicsConstraint2D'),force:hasComponentType(list,'ConstantForce')||hasComponentType(list,'ConstantForce2D'),movement:hasComponentType(list,'TopDownMovement2D')||hasComponentType(list,'CharacterMovement2D')||hasComponentType(list,'CharacterMovement')||hasComponentType(list,'PawnMovement'),Cloth:hasComponentType(list,'Cloth'),Rope2D:hasComponentType(list,'Rope2D')};
    if(rev!==undefined)kindCache.set(o,kinds);return kinds;
  }
  function sync(){
    alive();if(!spaces.size)return;const list=syncList(),partial=list!==objects;if(partial){for(const o of list){forceObjects.delete(o);movementObjects.delete(o);}}else{forceObjects.clear();movementObjects.clear();}const at=options.profile?performance.now():0;if(options.profile){timing.syncCalls++;if(partial)timing.partialSyncs=(timing.partialSyncs||0)+1;}
    try{
    for(const [dim,space] of spaces){
      space.syncSerial=(space.syncSerial||0)+1;const {R,world}=space,active=new Set(),deformableObjects=[],jointOwners=space.jointOwners??=new Set(),deformableType=dim===2?'Rope2D':'Cloth',jointType=dim===2?'PhysicsConstraint2D':'PhysicsConstraint';if(!partial)jointOwners.clear();
      for(const o of list){
        if(partial)jointOwners.delete(o);if(o.poolActive===false||bodyOwners.has(o))continue;const authoredComponents=objectComponents(o),kinds=componentKinds(o,authoredComponents);if(kinds[jointType])jointOwners.add(o);if(kinds.force)forceObjects.add(o);if(kinds.movement)movementObjects.add(o);if(!options.queryOnly&&kinds[deformableType])deformableObjects.push(o);if(o.kind==='component'||o.kind==='widget')continue;
        const previous=space.bodies.get(o.id),fixed=previous?.staticState;let source;const sourceOf=()=>source??=(options.staticCache?physicsSourceComponents(authoredComponents):null);
        // Revisions (docs/CHANGE_TRACKING_DESIGN.md): an announced-unchanged static collider is reused without the deep
        // check while physics is trusted; verify mode always checks, and one in (sampleMask+1) skips is sampled.
        const announced=!!fixed&&previous.object===o&&!o.parentId&&!o.parent&&fixed.collisionEnabled===o.collisionEnabled&&fixed.materialCount===materials.size&&sameRevision(fixed.revision,o,'components')&&sameRevision(fixed.revision,o,'transform');
        const check=!announced||!revisionTrust.physics||revisionConfig.verify||forcedChecks.has(o)||((++revisionSamples)&revisionConfig.sampleMask)===0;
        const reuse=!check||fixed&&previous.object===o&&!o.parentId&&!o.parent&&samePoseInput(previous.poseInput,o)&&fixed.collisionEnabled===o.collisionEnabled&&fixed.materialCount===materials.size&&matchStatic(fixed.componentMatch??=runtimeDataMatcher(fixed.components,staticMatchers),fixed.components,sourceOf())&&(fixed.tiles===null?!o.tileColliders:matchStatic(fixed.tileMatch??=(fixed.tiles?runtimeDataMatcher(fixed.tiles,staticMatchers):null),fixed.tiles,o.tileColliders||null));
        if(announced&&check&&!reuse){reportRevisionMismatch('physicsStatic',o,{pose:!samePoseInput(previous.poseInput,o),components:!matchStatic(fixed.componentMatch??=runtimeDataMatcher(fixed.components,staticMatchers),fixed.components,sourceOf()),tiles:!(fixed.tiles===null?!o.tileColliders:matchStatic(fixed.tileMatch??=(fixed.tiles?runtimeDataMatcher(fixed.tiles,staticMatchers):null),fixed.tiles,o.tileColliders||null))});if(!revisionConfig.verify)revisionTrust.physics=false;}
        if(reuse){active.add(o.id);if(options.profile)timing.staticReused++;continue;}
        // Unchanged body (game runtime): same announced components, collision flag, material count, root pose inputs and
        // velocities as at its last full pass (or as physics itself wrote them) needs nothing applied. Sampled like above.
        if(previous?.synced!==undefined&&previous.object===o&&previous.p&&!o.parentId&&!o.parent&&revisionTrust.physics&&!revisionConfig.verify&&!forcedChecks.has(o)&&previous.synced===objectRevision(o)?.components&&previous.syncedCollision===o.collisionEnabled&&previous.syncedMaterials===materials.size&&samePoseInput(previous.poseInput,o)&&sameValues(o.velocity,previous.lastVelocity)&&sameValues(o.angularVelocity,previous.lastAngular)&&((++revisionSamples)&revisionConfig.sampleMask)!==0){active.add(o.id);previous.mirrored=space.syncSerial;continue;}
        const p=properties(o,dim),components=[...authoredComponents,...(o.tileColliders||[])].filter(c=>colliderTypes.has(c.type)&&c.type.endsWith('2D')===(dim===2)&&c.properties?.enabled!==false&&c.properties?.collisionMode!=='none'&&o.collisionEnabled!==false);
        if(!p&&!components.length)continue;active.add(o.id);
        let r=space.bodies.get(o.id);const root=!o.parentId&&!o.parent,cached=root&&samePoseInput(r?.poseInput,o),transform=cached?r.pose:pose(o,objects),transformKey=cached?r.poseKey:poseValues(transform);
        if(!r){const desc=R.RigidBodyDesc.fixed();r={object:o,p,body:world.createRigidBody(desc),colliders:new Map(),dim,nonce:++nonce};space.structure=(space.structure||0)+1;space.fixedVersion=(space.fixedVersion||0)+1;space.bodies.set(o.id,r);setPose(r,transform);r.lastPose=transformKey;}
        // Root scalar comparison also catches in-place C++/script edits. Parented
        // actors still resolve the hierarchy on every sync, including parent motion.
        if(!cached){r.pose=transform;r.poseKey=transformKey;r.poseInput=root?[...o.position,...o.rotation,...o.scale]:null;}
        r.object=o;r.p=p;if(p){const set=space.pRecords??=new Set();if(!set.has(r)){set.add(r);space.pRecordsVersion=(space.pRecordsVersion||0)+1;}}else if(space.pRecords?.delete(r))space.pRecordsVersion=(space.pRecordsVersion||0)+1;if(root)space.childRecords?.delete(r);else(space.childRecords??=new Set()).add(r);
        const kind=typeOf(p),bodyType={static:R.RigidBodyType.Fixed,dynamic:R.RigidBodyType.Dynamic,kinematic:R.RigidBodyType.KinematicPositionBased}[kind];
        if(r.body.bodyType()!==bodyType){r.body.setBodyType(bodyType,true);space.structure=(space.structure||0)+1;space.fixedVersion=(space.fixedVersion||0)+1;}
        if(!sameValues(transformKey,r.lastPose)){setPose(r,transform,kind==='kinematic'&&!options.queryOnly);r.lastPose=transformKey;space.structure=(space.structure||0)+1;if(r.body.isFixed())space.fixedVersion=(space.fixedVersion||0)+1;}
        // Announced-unchanged components keep the body configuration and colliders without building their JSON (game
        // runtime only: options.staticCache, whose writers announce; trusted, not verify mode). One in (sampleMask+1)
        // syncs checks fully; a difference without an announcement is reported and switches physics trust off.
        const componentRev=options.staticCache?objectRevision(o)?.components:undefined,trusted=componentRev!==undefined&&revisionTrust.physics&&!revisionConfig.verify,sampled=trusted&&((++revisionSamples)&revisionConfig.sampleMask)===0,quick=trusted&&!sampled;
        const unchangedConfig=r.configRev===componentRev&&r.configMovement===p?.movement&&r.configuration!==undefined;
        const configuration=quick&&unchangedConfig?r.configuration:JSON.stringify(p);
        if(sampled&&unchangedConfig&&configuration!==r.configuration){reportRevisionMismatch('physicsBody',o,{configuration:true});revisionTrust.physics=false;}
        r.configRev=componentRev;r.configMovement=p?.movement;
        if(configuration!==r.configuration){
          r.body.setLinearDamping(p?.drag??0);r.body.setAngularDamping(p?.angularDrag??.05);
          r.body.setGravityScale(p?.movement?.movementMode==='flying'||p?.movement&&o.swimming?0:p?.useGravity?(p.gravityScale??1)*(p.movement&&gravity[1]?p.movement.gravity/Math.abs(gravity[1]):1):0,true);r.body.enableCcd(p?.collisionDetection==='continuous');
          const freeze=p?.freezePosition??[0,0,0];if(dim===2)r.body.setEnabledTranslations(!freeze[0],!freeze[1],true);else r.body.setEnabledTranslations(...freeze.map(v=>!v),true);
          const rotations=p?.movement?[1,1,1]:p?.freezeRotation??[0,0,0];if(dim===2)r.body.lockRotations(!!rotations[2],true);else r.body.setEnabledRotations(...rotations.map(v=>!v),true);
          r.configuration=configuration;r.massDirty=true;r.ccdValue=undefined;
        }
        const activeColliders=new Set();
        if(o.crouched){const state=crouches.get(o),at=state?components.indexOf(crouchCollider(o)):-1;if(at>=0)components[at]=crouchedComponent(o,state,components[at]);}
        for(const component of components){
          // Root bodies use their authored scale: the decomposed scale of a rotating body drifts in the last digits and
          // would rebuild its collider (and drop its contacts) on every sync.
          const scaleKey=root?o.scale:transform.scale.toArray();activeColliders.add(component.id);
          const known=r.colliders.get(component.id),unchangedCollider=!!known&&known.component===component&&known.rev===componentRev&&known.materialCount===materials.size&&sameValues(known.scaleKey,scaleKey);
          if(quick&&unchangedCollider){known.object=o;continue;}
          const cp={...componentDefaultValues(component.type),...component.properties},signature=JSON.stringify([cp,scaleKey,materials.get(cp.physicalMaterial)]);
          if(sampled&&unchangedCollider&&signature!==known.signature){reportRevisionMismatch('physicsCollider',o,{component:component.id});revisionTrust.physics=false;}
          if(p&&!p.isKinematic&&(p.bodyType||'dynamic')==='dynamic'&&(component.type==='EdgeCollider2D'||component.type==='MeshCollider'&&cp.mode==='mesh'))throw Error(o.name+': 동적 강체에는 볼록 메시 또는 다각형 충돌을 사용하세요.');
          let c=r.colliders.get(component.id);
          if(c?.signature===signature){c.object=o;c.component=component;c.rev=componentRev;c.materialCount=materials.size;c.scaleKey=[...scaleKey];continue;}
          if(c){space.colliders.delete(c.collider.handle);world.removeCollider(c.collider,true);space.structure=(space.structure||0)+1;space.fixedVersion=(space.fixedVersion||0)+1;}
          const material=coefficients(cp,R),desc=shape(component,transform.scale,R,dim),center=cp.center.map((v,i)=>v*transform.scale.getComponent(i));
          desc.setTranslation(...center.slice(0,dim)).setSensor(cp.trigger||cp.collisionMode==='query').setFriction(material.friction).setRestitution(material.restitution);
          desc.setFrictionCombineRule(material.frictionCombine).setRestitutionCombineRule(R.CoefficientCombineRule[{average:'Average',min:'Min',max:'Max',multiply:'Multiply'}[material.restitutionCombine]||'Average']);
          desc.setDensity(p?.autoMass?(material.density??1):1);
          desc.setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS|R.ActiveHooks.FILTER_INTERSECTION_PAIRS).setActiveCollisionTypes(R.ActiveCollisionTypes.ALL);
          space.structure=(space.structure||0)+1;space.fixedVersion=(space.fixedVersion||0)+1;c={object:o,component,p:cp,signature,collider:world.createCollider(desc,r.body),is2D:dim===2,radius:geometryColliderTypes.has(component.type)?colliderGeometryRadius(component.type,cp,transform.scale.toArray().map(Math.abs)):null,rev:componentRev,materialCount:materials.size,scaleKey:[...scaleKey]};r.colliders.set(component.id,c);space.colliders.set(c.collider.handle,c);r.massDirty=true;
        }
        for(const [id,c] of r.colliders)if(!activeColliders.has(id)){space.structure=(space.structure||0)+1;space.fixedVersion=(space.fixedVersion||0)+1;space.colliders.delete(c.collider.handle);world.removeCollider(c.collider,true);r.colliders.delete(id);r.massDirty=true;}
        if(r.massDirty&&p){
          for(const c of r.colliders.values())c.collider.setDensity(p.autoMass?(coefficients(c.p,R).density??1):1);
          r.body.setAdditionalMass(0,true);r.body.recomputeMassPropertiesFromColliders();
          if(!p.autoMass||!r.colliders.size){const mass=r.body.mass();if(mass>0)for(const c of r.colliders.values())c.collider.setDensity(p.mass/mass);else r.body.setAdditionalMass(p.mass,true);r.body.recomputeMassPropertiesFromColliders();}
          r.massDirty=false;r.massValue=undefined;
        }
        if(p&&!options.queryOnly){
          o.velocity??=copy(p.velocity);o.angularVelocity??=copy(p.angularVelocity??[0,0,0]);
          const velocity=constrained(r,o.velocity),angular=constrained(r,o.angularVelocity,true);
          if(!sameValues(velocity,r.lastVelocity)){r.body.setLinvel(xyz(velocity),true);r.lastVelocity=velocity.slice();}
          if(!sameValues(angular,r.lastAngular)){r.body.setAngvel(dim===2?angular[2]:xyz(angular),true);r.lastAngular=angular.slice();}
        }
        if(componentRev!==undefined&&p){r.synced=componentRev;r.syncedCollision=o.collisionEnabled;r.syncedMaterials=materials.size;}else r.synced=undefined;
        if(options.staticCache&&!p&&root&&r.body.isFixed()&&!sourceOf().some(c=>physicsBodyTypes.has(c.type))){const components=JSON.parse(JSON.stringify(sourceOf())),tiles=o.tileColliders?JSON.parse(JSON.stringify(o.tileColliders)):null;r.staticState={components,tiles,revision:revisionSnapshot(o),componentMatch:undefined,tileMatch:undefined,collisionEnabled:o.collisionEnabled,materialCount:materials.size};if(options.profile)timing.staticRefreshed++;}else delete r.staticState;
      }
      const removeBody=(id,r)=>{space.structure=(space.structure||0)+1;space.fixedVersion=(space.fixedVersion||0)+1;for(const c of r.colliders.values())space.colliders.delete(c.collider.handle);space.vehicles?.remove(id);space.deformables?.detachBody(r.body.handle);world.removeRigidBody(r.body);space.bodies.delete(id);if(space.pRecords?.delete(r))space.pRecordsVersion=(space.pRecordsVersion||0)+1;space.childRecords?.delete(r);};
      if(partial){for(const o of list){const r=space.bodies.get(o.id);if(r&&r.object===o&&!active.has(o.id))removeBody(o.id,r);}}else for(const [id,r] of space.bodies)if(!active.has(id))removeBody(id,r);
      world.propagateModifiedBodyPositionsToColliders();if(!options.queryOnly)syncJoints(space,dim,[...jointOwners]);space.vehicles?.sync();space.deformables?.sync(deformableObjects);for(const r of space.pRecords??[])if(r.mirrored!==space.syncSerial)mirror(r);
    }
    }finally{if(options.profile)timing.syncMs+=performance.now()-at;}
  }
  // owners: objects with joint components (sync collects them); inactive pooled objects have no body, so they add nothing.
  function syncJoints(space,dim,owners=objects){
    const {R,world}=space,active=new Set();
    for(const o of owners)for(const component of objectComponents(o).filter(c=>c.type===(dim===2?'PhysicsConstraint2D':'PhysicsConstraint')&&c.properties?.enabled!==false)){
      const p={...componentDefaultValues(component.type),...component.properties},a=space.bodies.get(o.id),b=p.connectedBody?space.bodies.get(p.connectedBody):null,key=JSON.stringify([o.id,component.id]);
      if(!a||p.connectedBody&&!b)continue;
      if(a===b)throw Error('관절을 자기 자신에게 연결할 수 없어요.');
      active.add(key);const signature=JSON.stringify([p,a.nonce,b?.nonce,p.useFrames?[o.scale,b?.object.scale]:null]);const previous=space.joints.get(key);if(previous?.broken&&previous.component===component&&previous.aNonce===a.nonce&&previous.bNonce===b?.nonce||previous?.signature===signature&&previous.joint.isValid())continue;
      const pa=pose(o,objects),pb=b?pose(b.object,objects):{position:new Vector3(),rotation:new Quaternion(),scale:new Vector3(1,1,1)},anchorA=new Vector3(...p.anchor).multiply(pa.scale),worldAnchor=anchorA.clone().applyQuaternion(pa.rotation).add(pa.position),anchorB=p.autoConnectedAnchor?worldAnchor.clone().sub(pb.position).applyQuaternion(pb.rotation.clone().invert()):new Vector3(...p.connectedAnchor).multiply(pb.scale);
      const vA=xyz(anchorA.toArray()),vB=xyz(anchorB.toArray()),axis=new Vector3(...p.axis).normalize(),relative=pb.rotation.clone().invert().multiply(pa.rotation);
      // Motor/limit edits retain the captured zero. Round decompose noise below solver precision.
      let baseFrames,basisSignature;if(p.useFrames){basisSignature=JSON.stringify([p.jointType,p.connectedBody,p.anchor,p.connectedAnchor,p.autoConnectedAnchor,p.axis,p.connectedAxis,p.frameRotation,p.connectedFrameRotation,p.autoConnectedFrame,a.nonce,b?.nonce,pa.scale.toArray().map(v=>Math.round(v*1e8)/1e8),pb.scale.toArray().map(v=>Math.round(v*1e8)/1e8)]);baseFrames=previous?.basisSignature===basisSignature?previous.baseFrames:jointFrames({...p,referenceAngle:0},pa,pb,dim);}
      let data;
      if(p.jointType==='fixed')data=R.JointData.fixed(vA,dim===2?0:qValue(new Quaternion()),vB,dim===2?new Euler().setFromQuaternion(relative).z:qValue(relative));
      else if(p.jointType==='hinge')data=dim===2?R.JointData.revolute(vA,vB):R.JointData.revoluteWithAxes(vA,vB,xyz(axis.toArray()),xyz(axis.clone().applyQuaternion(relative).toArray()));
      else if(p.jointType==='slider')data=R.JointData.prismatic(vA,vB,xyz(axis.toArray()));
      else if(p.jointType==='spring')data=R.JointData.spring(p.distance,p.stiffness,p.damping,vA,vB);
      else if(p.jointType==='rope')data=R.JointData.rope(p.distance,vA,vB);
      else if(p.jointType==='generic'&&dim===3)data=R.JointData.generic(vA,vB,xyz(axis.toArray()),jointLockedAxes(p.jointDOFs));
      else if(p.jointType==='ball')data=dim===2?R.JointData.revolute(vA,vB):R.JointData.spherical(vA,vB);
      else throw Error('지원하지 않는 관절 형식이에요.');
      const joint=world.createImpulseJoint(data,a.body,b?.body||space.anchorBody,true);try{if(p.useFrames&&['fixed','hinge','slider','generic'].includes(p.jointType)){const frames={...baseFrames,second:baseFrames.second.clone()};if(p.jointType==='hinge'&&p.referenceAngle)frames.second.multiply(new Quaternion().setFromAxisAngle(dim===2?new Vector3(0,0,1):new Vector3(1,0,0),p.referenceAngle*rad));applyJointFrames(R,joint,frames,dim);}joint.setContactsEnabled(p.enableCollision);if(p.jointType==='generic')configureJointDOFs(joint,p.jointDOFs);
      // Rapier's zero-stiffness/zero-damping spring motor otherwise freezes
      // velocity. Its physically inactive limit must deliver zero impulse.
      if(p.jointType==='spring'&&p.stiffness===0&&p.damping===0)for(let axis=0;axis<(dim===2?3:6);axis++)joint.rawSet.jointSetMotorMaxForce(joint.handle,axis,0);
      const factor=p.jointType==='hinge'?rad:1;
      // Rapier measures body 2 relative to body 1. Expose owner-positive axes.
      if(p.enableLimit&&joint.setLimits)joint.setLimits(-p.upperLimit*factor,-p.lowerLimit*factor);
      if(p.useMotor&&joint.configureMotor){joint.configureMotor(-p.motorPosition*factor,-p.motorVelocity*factor,p.motorStiffness,p.motorDamping);if(p.motorMaxForce>0)joint.setMotorMaxForce(p.motorMaxForce);}
      if(previous?.joint.isValid())world.removeImpulseJoint(previous.joint,true);if(previous)clearJointBreak(previous);space.joints.set(key,{signature,joint,object:o,component,baseFrames,basisSignature,aNonce:a.nonce,bNonce:b?.nonce,anchorA,anchorB,a:a.body,b:b?.body||space.anchorBody,breakReference:previous?.component===component&&previous.aNonce===a.nonce&&previous.bNonce===b?.nonce?previous.breakReference:dim===2?new Quaternion().setFromAxisAngle(new Vector3(0,0,1),a.body.rotation()-(b?.body||space.anchorBody).rotation()):relative.clone(),broken:false});}catch(error){if(joint.isValid())world.removeImpulseJoint(joint,true);throw error;}
    }
    for(const [key,j] of space.joints)if(!active.has(key)||!j.broken&&!j.joint.isValid()){if(j.joint.isValid())world.removeImpulseJoint(j.joint,true);clearJointBreak(j);space.joints.delete(key);}
  }
  // An enabled joint motor keeps its dynamic bodies awake: otherwise they can fall asleep short of the motor target
  // (low velocity under strong damping) and the motor stops driving them.
  function wakeMotorJoints(space){for(const j of space.joints.values()){if(j.broken||!j.component.properties?.useMotor)continue;if(j.a?.isDynamic())j.a.wakeUp();if(j.b?.isDynamic())j.b.wakeUp();}}
  function clearJointBreak(j){if(j.object.gameplayDebug?.jointBreaks?.[j.component.id]){const rows={...j.object.gameplayDebug.jointBreaks};delete rows[j.component.id];j.object.gameplayDebug={...j.object.gameplayDebug,jointBreaks:rows};}}
  function publishJointBreak(j,broken,reason,measurement={}){j.broken=broken;j.breakState={broken,reason,time:elapsed,...measurement};j.object.gameplayDebug={...j.object.gameplayDebug,jointBreaks:{...j.object.gameplayDebug?.jointBreaks,[j.component.id]:{...j.breakState}}};}
  function breakJoint(space,j,reason,measurement){if(j.broken)return;space.world.removeImpulseJoint(j.joint,true);space.joints.markBroken(j);publishJointBreak(j,true,reason,measurement);}
  function checkJointBreaks(space,dimension,time=elapsed){for(const j of space.joints.breakCandidates()){
    if(j.broken)continue;const p=j.component.properties;if(!(p.breakDistance>0||p.breakAngle>0))continue;
    const rotation=body=>dimension===2?new Quaternion().setFromAxisAngle(new Vector3(0,0,1),body.rotation()):new Quaternion().copy(body.rotation()),qa=rotation(j.a),qb=rotation(j.b),a=(dimension===2?j.anchorA.clone().setZ(0):j.anchorA.clone()).applyQuaternion(qa).add(new Vector3(...array(j.a.translation()))),b=(dimension===2?j.anchorB.clone().setZ(0):j.anchorB.clone()).applyQuaternion(qb).add(new Vector3(...array(j.b.translation()))),distance=a.distanceTo(b),angle=j.breakReference.angleTo(qb.invert().multiply(qa))/rad;
    if(p.breakDistance>0&&distance>p.breakDistance||p.breakAngle>0&&angle>p.breakAngle)breakJoint(space,j,p.breakDistance>0&&distance>p.breakDistance?'distance':'angle',{distance,angle,time});
  }}
  // Fixed contacts depend only on fixed bodies/colliders: a pose change of a moving body does not rebuild them.
  const fixedKey=space=>space.fixedVersion||0;
  const matrix=Array.isArray(options.collisionMatrix)&&options.collisionMatrix.length===32?options.collisionMatrix:null,layerMask=p=>matrix?((p.mask>>>0)&(matrix[p.layer]>>>0))>>>0:p.mask>>>0;
  const pairAllowed=(space,a,b)=>{const x=space.colliders.get(a),y=space.colliders.get(b);return !!x&&!!y&&(x.object!==y.object||x.part!==undefined&&y.part!==undefined&&!x.apart?.has(y.part)&&!y.apart?.has(x.part))&&(layerMask(x.p)&(1<<y.p.layer))!==0&&(layerMask(y.p)&(1<<x.p.layer))!==0&&!(x.p.collisionMode==='query'&&y.p.collisionMode==='physics'||y.p.collisionMode==='query'&&x.p.collisionMode==='physics');};
  function fixedContacts(space,dim){
    // Rapier skips fixed/fixed event pairs. Preserve editor-authored static
    // trigger/hit events with cached exact tests, using a conservative sweep.
    // Fixed colliders only change when sync changes a body or collider (space.structure); otherwise reuse the contacts.
    if(space.fixedContacts&&space.fixedStructure===fixedKey(space))return space.fixedContacts;space.fixedStructure=fixedKey(space);
    // Flat value list compared element-wise: no per-frame JSON of every static collider.
    const fixed=[...space.colliders.values()].filter(c=>!c.softBody&&c.part===undefined&&c.collider.parent()?.isFixed()),signature=[];
    for(const c of fixed){const t=c.collider.translation(),r=c.collider.rotation(),at=signature.length;signature.push(c.collider.handle,c.signature,t.x,t.y,t.z??0);if(typeof r==='number')signature.push(r);else signature.push(r.x,r.y,r.z,r.w);const now=signature.slice(at+2);if(!c.fixedPose||now.some((v,i)=>v!==c.fixedPose[i]))c.fixedPose=now;}
    const old=space.fixedSignature;if(old&&old.length===signature.length&&old.every((v,i)=>v===signature[i]))return space.fixedContacts;space.fixedSignature=signature;
    const bounds=fixed.map(c=>{const p=c.collider.translation(),shape=c.collider.shape,radius=c.radius??(shape.radius!==undefined?shape.radius+(shape.halfHeight||0):Math.hypot(...array(shape.halfExtents).slice(0,dim)));return {c,position:array(p),radius,min:p.x-radius,max:p.x+radius};}).sort((a,b)=>a.min-b.min),contacts=[];
    for(let i=0;i<bounds.length;i++)for(let j=i+1;j<bounds.length&&bounds[j].min<=bounds[i].max;j++){
      const a=bounds[i],b=bounds[j],c=a.c,d=b.c,dx=a.position[0]-b.position[0],dy=a.position[1]-b.position[1],dz=dim===2?0:a.position[2]-b.position[2],reach=a.radius+b.radius;if(dx*dx+dy*dy+dz*dz>reach*reach||!pairAllowed(space,c.collider.handle,d.collider.handle))continue;
      // Pairs whose colliders did not move keep their result: streaming a cell in tests only what is new.
      const known=(c.fixedPairs??=new WeakMap()).get(d);if(known?.a===c.fixedPose&&known.b===d.fixedPose){if(known.contact)contacts.push(known.contact);continue;}
      const hit=c.collider.contactCollider(d.collider,0);if(!hit||hit.distance>0){c.fixedPairs.set(d,{a:c.fixedPose,b:d.fixedPose,contact:null});continue;}
      contacts.push({a:c.object.id,b:d.object.id,componentA:c.component.id,componentB:d.component.id,colliderA:c,colliderB:d,trigger:c.collider.isSensor()||d.collider.isSensor(),normal:array(hit.normal1).map(v=>-v),position:array(hit.point1),penetration:-hit.distance});c.fixedPairs.set(d,{a:c.fixedPose,b:d.fixedPose,contact:contacts.at(-1)});
    }contacts.grounds=[];for(const c of contacts)if(!c.trigger){if(c.normal[1]>.5)contacts.grounds.push(c.colliderA);if(c.normal[1]<-.5)contacts.grounds.push(c.colliderB);}space.fixedContacts=contacts;return contacts;
  }
  const groundedList={version:-1,length:-1,objects:[]};
  function collectContacts(){
    // Each collider pair is handled once per collection (reached from both colliders; without a contact the second query
    // gives the same answer), tracked by collider handles per dimension instead of string keys.
    const result=[];
    for(const [dim,space] of spaces){
    // Rapier reports no fixed/fixed pairs (even with ActiveCollisionTypes.ALL), so only colliders on non-fixed bodies and
    // their partners can have pairs. The loop below keeps the original collider order and skips only pair-less colliders.
    // Colliders on non-fixed bodies, rebuilt only when sync changed a body or collider (space.structure).
    if(!space.nonFixed||space.nonFixedStructure!==space.structure){space.nonFixed=[...space.colliders.values()].filter(c=>!c.collider.parent()?.isFixed());space.colliderOrder=new Map();space.colliderHandles=[];let n=0;for(const h of space.colliders.keys()){space.colliderOrder.set(h,n++);space.colliderHandles.push(h);}space.nonFixedStructure=space.structure;}
    // Partners of non-fixed colliders are kept from this pass (same queries, same state, same order) and reused below.
    const involved=new Set(),partners=new Map();for(const c of space.nonFixed){const contactsOf=[],intersectionsOf=[];involved.add(c.collider.handle);space.world.contactPairsWith(c.collider,other=>{contactsOf.push(other);involved.add(other.handle);});space.world.intersectionPairsWith(c.collider,other=>{intersectionsOf.push(other);involved.add(other.handle);});partners.set(c.collider.handle,[contactsOf,intersectionsOf]);}
    // Only involved colliders, in the original collider order.
    const order=space.colliderOrder,handles=space.colliderHandles,indexes=new Int32Array(involved.size);let count=0;for(const h of involved){const k=order.get(h);if(k!==undefined)indexes[count++]=k;}const sorted=indexes.subarray(0,count).sort(),ordered=new Array(count);for(let i=0;i<count;i++)ordered[i]=handles[sorted[i]];const seen=new Map();
    for(const h of ordered){
      const c=space.colliders.get(h);
      const add=(other,trigger)=>{const o=other.handle,low=h<o?h:o,high=h<o?o:h;let pairs=seen.get(low);if(!pairs)seen.set(low,pairs=new Set());else if(pairs.has(high))return;pairs.add(high);const d=space.colliders.get(o);if(!d||!pairAllowed(space,h,o))return;
        // Positions are read only for an actual contact (midpoint unless a solver contact point was found).
        let normal=[0,0,0],position=null,penetration=0,contact=false;
        if(trigger)contact=space.world.intersectionPair(c.collider,d.collider);
        else space.world.contactPair(c.collider,d.collider,(manifold,flipped)=>{if(!manifold.numContacts())return;contact=true;normal=array(manifold.normal()).map(v=>v*(flipped?1:-1));penetration=Math.max(penetration,...Array.from({length:manifold.numContacts()},(_,i)=>-manifold.contactDist(i)));if(manifold.numSolverContacts())position=array(manifold.solverContactPoint(0));});
        if(contact&&!position){const otherPosition=array(d.collider.translation());position=array(c.collider.translation()).map((v,i)=>(v+otherPosition[i])/2);}
        if(contact)result.push({a:c.object.id,b:d.object.id,componentA:c.component.id,componentB:d.component.id,colliderA:c,colliderB:d,trigger,normal,position,penetration:Math.max(0,penetration)});
      };
      const known=partners.get(h);if(known){for(const other of known[0])add(other,false);for(const other of known[1])add(other,true);}
      else{space.world.contactPairsWith(c.collider,other=>add(other,false));space.world.intersectionPairsWith(c.collider,other=>add(other,true));}
    }}
    // Cached static contacts carry their grounding colliders (computed once per rebuild); concat avoids re-spreading them.
    const fixed=[...spaces].map(([dim,space])=>fixedContacts(space,dim));let list=result;for(const f of fixed)list=list.concat(f);lastContacts=list;
    // grounded: every object is reset when the object list changed, otherwise only those grounded last time.
    watchObjectList(objects);if(groundedList.version!==listVersion(objects)||groundedList.length!==objects.length){for(const o of objects)o.grounded=false;groundedList.version=listVersion(objects);groundedList.length=objects.length;}else for(const o of groundedList.objects)o.grounded=false;
    standing.clear();for(const c of result)if(!c.trigger){const a=c.colliderA.object,b=c.colliderB.object;if(c.normal[1]>.5){a.grounded=true;standing.set(a,b);}if(c.normal[1]<-.5){b.grounded=true;standing.set(b,a);}}for(const f of fixed)for(const r of f.grounds)r.object.grounded=true;groundedList.objects.length=0;for(const c of result)if(!c.trigger){groundedList.objects.push(c.colliderA.object,c.colliderB.object);}for(const f of fixed)for(const r of f.grounds)groundedList.objects.push(r.object);
  }
  let updateOrder={token:null,records:null};
  function updateObjects(){
    // Record order (parents first) is rebuilt only when a space's body records change or parented bodies exist; awake
    // dynamic bodies come from one island query per space instead of two body calls each (kinematic bodies count as awake).
    const token=[...spaces.values()].map(s=>s.pRecordsVersion||0).join();let records=updateOrder.token===token?updateOrder.records:null;
    if(!records||[...spaces.values()].some(s=>s.childRecords?.size)){records=[...spaces.values()].flatMap(s=>[...(s.pRecords??[])]);
     const depth=o=>{let n=0,at=o;while(at.parent||at.parentId){at=objectMapOf(objects).get(at.parentId||at.parent);if(!at)break;if(++n>64)throw Error('부모 계층 깊이 제한 초과');}return n;};records.sort((a,b)=>depth(a.object)-depth(b.object));updateOrder={token,records};}
    const awake=new Map();for(const [dim,s] of spaces){const set=new Set();s.world.islands.forEachActiveRigidBodyHandle(h=>set.add(h));awake.set(dim,set);}
    for(const r of records){if(!r.p)continue;const parent=(r.object.parentId||r.object.parent)?objectMapOf(objects).get(r.object.parentId||r.object.parent):null,parentKey=parent?sceneWorldMatrix(parent,objects).elements.join():null,sleeping=!awake.get(r.dim)?.has(r.body.handle)&&!r.body.isKinematic();if(sleeping&&parentKey===r.lastParentKey){if(!r.lastSleeping)mirror(r);r.lastSleeping=true;continue;}r.lastSleeping=sleeping;r.lastParentKey=parentKey;const position=array(r.body.translation());if(r.dim===2)position[2]=sceneWorldPosition(r.object,objects)[2];setSceneWorldPosition(r.object,position,objects);touchTransform(r.object);
      const rotation=r.dim===2?new Quaternion().setFromAxisAngle(new Vector3(0,0,1),r.body.rotation()):new Quaternion().copy(r.body.rotation());
      if(parent)rotation.premultiply(pose(parent,objects).rotation.invert());r.object.rotation=new Euler().setFromQuaternion(rotation).toArray().slice(0,3).map(v=>v/rad);
      // Root body: its world pose is exactly what was just written (position, body rotation, authored scale).
      const p=parent||r.object.parentId||r.object.parent?pose(r.object,objects):{position:new Vector3().fromArray(r.object.position),rotation,scale:new Vector3().fromArray(r.object.scale)};r.lastPose=poseValues(p);
      // Same pose and key sync() computes from these inputs: a root body's next sync takes its cached path.
      if(!parent&&!r.object.parentId&&!r.object.parent){const o=r.object;r.pose=p;r.poseKey=r.lastPose;r.poseInput=[...o.position,...o.rotation,...o.scale];}
      mirror(r,sleeping&&!r.body.isFixed()?undefined:false);(options.moved||options.update)?.(r.object);
    }
  }
  function rootMotionStep(step){
    let changed=false;rootDriven.clear();
    for(const [o,state] of rootMotions){
      if(!objects.includes(o)||o.poolActive===false||o.destroying){rootMotions.delete(o);continue;}
      const r=record(o,2)?.p?record(o,2):record(o,3),character=enabledComponent(o,'CharacterMovement2D')||enabledComponent(o,'CharacterMovement'),top=!!enabledComponent(o,'TopDownMovement2D'),walk=character&&character.movementMode!=='flying',axes=r?.dim===2?(walk&&!top?[0]:[0,1]):walk?[0,2]:[0,1,2];rootDriven.add(o);
      const delta=new Vector3(),rotation=new Quaternion();let left=step;
      while(left>1e-9&&state.segments.length){const row=state.segments[0],take=Math.min(left,row.remaining),fraction=take/row.duration;delta.addScaledVector(row.position,fraction);rotation.multiply(new Quaternion().slerp(row.rotation,fraction));row.remaining-=take;left-=take;if(row.remaining<1e-9)state.segments.shift();}
      const amount=constrained(r||{dim:3},delta.toArray()).map((v,i)=>axes.includes(i)?v:0),euler=new Euler().setFromQuaternion(rotation);if(walk&&r?.dim!==2){euler.x=0;euler.z=0;}if(r?.dim===2){euler.x=0;euler.y=0;}if(r?.p&&!character){const angles=constrained(r,[euler.x,euler.y,euler.z],true);euler.set(...angles);}rotation.setFromEuler(euler);
      if(r?.p){
        const velocity=array(r.body.linvel());for(const i of axes)velocity[i]=amount[i]/step;
        if(r.body.isDynamic())r.body.setLinvel(xyz(constrained(r,velocity)),true);
        else if(r.body.isKinematic()){
          const space=spaces.get(r.dim);let translation=amount;if(r.p.useGravity&&!top&&character?.movementMode!=='flying'&&!o.swimming)translation[1]+=(array(r.body.linvel())[1]+gravity[1]*(r.p.gravityScale??1)*(character&&gravity[1]?character.gravity/Math.abs(gravity[1]):1)*step)*step;translation=constrained(r,translation);
          const solid=[...r.colliders.values()].filter(c=>!c.collider.isSensor());
          if(solid.length){space.rootController??=space.world.createCharacterController(.001);space.world.propagateModifiedBodyPositionsToColliders();for(const c of solid){space.rootController.computeColliderMovement(c.collider,xyz(translation),undefined,undefined,other=>{const hit=space.colliders.get(other.handle);return !!hit&&!hit.p.trigger&&hit.p.collisionMode!=='query'&&pairAllowed(space,c.collider.handle,other.handle);});translation=array(space.rootController.computedMovement());}}
          r.body.setNextKinematicTranslation(xyz(array(r.body.translation()).map((v,i)=>v+translation[i])));
        }
        if(!r.body.isFixed()&&rotation.angleTo(new Quaternion())>1e-10){const before=r.dim===2?new Quaternion().setFromAxisAngle(new Vector3(0,0,1),r.body.rotation()):new Quaternion().copy(r.body.rotation()),next=rotation.multiply(before);r.body[r.body.isKinematic()?'setNextKinematicRotation':'setRotation'](r.dim===2?new Euler().setFromQuaternion(next).z:qValue(next),true);}
        if(!state.segments.length&&left===step){rootMotions.delete(o);rootDriven.delete(o);}
      }else if(r){rootMotions.delete(o);rootDriven.delete(o);}else{
        setSceneWorldPosition(o,sceneWorldPosition(o,objects).map((v,i)=>v+amount[i]),objects);const transform=pose(o,objects);transform.rotation.premultiply(rotation);const parent=objectMapOf(objects).get(o.parentId||o.parent);if(parent)transform.rotation.premultiply(pose(parent,objects).rotation.invert());o.rotation=new Euler().setFromQuaternion(transform.rotation).toArray().slice(0,3).map(v=>v/rad);touchTransform(o);o.velocity=amount.map(v=>v/step);options.update?.(o);changed=true;if(!state.segments.length&&left===step)rootMotions.delete(o);
      }
    }return changed;
  }
  // Velocity of what a character stands on, measured from how far it really moved (spline, timeline or script driven alike).
  // ponytail: follows the platform's movement only, not its turning.
  function rideVelocity(o,step){
    const ground=standing.get(o);if(!ground){rides.delete(o);return null;}
    const now=sceneWorldPosition(ground,objects),old=rides.get(o),same=old?.ground===ground,moved=same?now.map((v,i)=>(v-old.position[i])/step):[0,0,0],velocity=Math.hypot(...moved)>50?[0,0,0]:moved,before=same?old.velocity:[0,0,0];
    rides.set(o,{ground,position:now,velocity});return {velocity,before};
  }
  // Commands of network characters (object id -> {direction,jump}) replace local input for the next fixed steps.
  const commands=new Map();
  const characterSpeed=(o,move)=>o.swimming?Math.min(o.navigationControl?.speed??Infinity,o.swimming.speed):o.crouched&&move.crouchSpeed!==undefined?Math.min(o.navigationControl?.speed??Infinity,move.crouchSpeed):o.navigationControl?.speed??move.speed;
  const characterAxes=(o,r,top)=>top||o.navigationControl&&r?.dim===2?[0,1]:r?.dim===2?[0]:[0,2];
  const mover=o=>enabledComponent(o,'TopDownMovement2D')||enabledComponent(o,'CharacterMovement2D')||enabledComponent(o,'CharacterMovement')||enabledComponent(o,'PawnMovement');
  function movement(step){
    let changedPose=characterRequests();if(changedPose)sync();changedPose=rootMotionStep(step);
    // Movement owners come from the sync that runs right before movement (objects without these components never move here).
    for(const o of movementObjects){if(o.poolActive===false||rootDriven.has(o))continue;const move=enabledComponent(o,'TopDownMovement2D')||enabledComponent(o,'CharacterMovement2D')||enabledComponent(o,'CharacterMovement')||enabledComponent(o,'PawnMovement');if(!move)continue;
      const r=record(o,2)?.p?record(o,2):record(o,3),top=!!enabledComponent(o,'TopDownMovement2D'),controller=objectMapOf(objects).get(state.gameplay?.controller),control=controller&&enabledComponent(controller,'PlayerController'),allow=!control||control.inputEnabled,controlled=state.gameplay?.pawn===o.id||move.autoPossess;
      const command=commands.get(o.id),stick=key=>{const v=keys.get(key)||0;return Math.abs(v)<.2?0:v;},keyboard=controlled&&allow?[(keys.get('d')||keys.get('arrowright')||0)-(keys.get('a')||keys.get('arrowleft')||0)+stick('gamepad_leftx'),top?(keys.get('w')||keys.get('arrowup')||0)-(keys.get('s')||keys.get('arrowdown')||0)+stick('gamepad_lefty'):0,top?0:(keys.get('s')||keys.get('arrowdown')||0)-(keys.get('w')||keys.get('arrowup')||0)-stick('gamepad_lefty')]:[0,0,0],direction=command?.direction||o.navigationControl?.direction||new Vector3(...(inputs.get(o.id)||[0,0,0])).add(new Vector3(...keyboard)).toArray(),before=r?.p?array(r.body.linvel()):o.velocity??[0,0,0];
      const ride=!top&&r?.body.isDynamic()?rideVelocity(o,step):null;
      const wantsJump=command?command.jump:jumps.has(o.id),velocity=characterVelocity({move,velocity:before,direction,maxSpeed:characterSpeed(o,move),axes:characterAxes(o,r,top),step,ride,launch:launched.get(o),instant:!command&&!!o.navigationControl?.instant,jump:wantsJump&&o.grounded&&!o.crouched});
      if(r&&!!o.swimming!==!!r.swam){r.swam=!!o.swimming;r.configuration=undefined;}if(o.swimming&&!top)velocity[1]=swimVelocity(o.swimming,velocity[1],sceneWorldPosition(o,objects)[1],controlled&&allow&&!command?keys:null,wantsJump,step);
      if(r?.body.isDynamic())r.body.setLinvel(xyz(constrained(r,velocity)),true);else if(!r?.p){setSceneWorldPosition(o,sceneWorldPosition(o,objects).map((v,i)=>v+velocity[i]*step),objects);o.velocity=velocity;options.update?.(o);changedPose=true;}
    }
    return changedPose;
  }
  function query(key,args,{softOnly=false,allowed,withFraction=false,allowDisabledSoft=false}={}){
    const output=(value,fraction=0)=>withFraction?{value,fraction}:value;
    alive();sync();const dim=args.dimension??3;if(![2,3].includes(dim))throw Error('물리 질의 차원은 2 또는 3이에요.');const space=spaces.get(dim);if(!space)throw Error('물리 월드를 먼저 준비하세요.');
    if(!physicsQueryKeys.has(key))throw Error('등록되지 않은 물리 질의예요.');
    const {R}=space,mask=args.mask??-1;if(!Number.isInteger(mask)||mask< -2147483648||mask>4294967295)throw Error('질의 레이어 마스크를 확인하세요.');
    // The native adapter already selected enabled snapshot IDs. A C++ enable
    // can query a retained soft shape without changing the live collision flag.
    const predicate=collider=>{const c=space.colliders.get(collider.handle);return !!c&&(!softOnly||c.softBody)&&(!allowed||allowed.has(c.object.id))&&(softOnly&&allowDisabledSoft&&allowed?.has(c.object.id)||c.object.collisionEnabled!==false)&&c.p.collisionMode!=='physics'&&((mask>>>0)&(1<<c.p.layer))!==0&&(args.includeTriggers||!c.p.trigger)&&c.object.id!==args.ignore;};
    const checked=(v,label)=>{if(!vector(v)||v.some(x=>Math.abs(x)>1000000))throw Error(label+' 좌표를 확인하세요.');return xyz(v);};
    const size=(n,label)=>{if(!Number.isFinite(n)||n<=0||n>10000)throw Error(label+' 크기를 확인하세요.');return n;};
    // Direct collider queries use the exact narrow-phase geometry. They also
    // see teleports/BeginPlay edits before the world's next broad-phase step.
    const candidates=[...space.colliders.values()].filter(c=>predicate(c.collider));
    const hit=(h,c,start,direction)=>({hit:true,position:start.map((v,i)=>v+direction[i]*h.timeOfImpact),normal:array(h.normal),actor:c.object.id});
    if(key==='physicsRaycast'||key==='physicsRaycastAll'){
      const start=checked(args.start,'시작'),end=checked(args.end,'끝'),direction=[end.x-start.x,end.y-start.y,dim===2?0:end.z-start.z];if(!Math.hypot(...direction))return output(key==='physicsRaycastAll'?[]:emptyHit());
      const ray=new R.Ray(start,xyz(direction)),hits=[];const skip=new Set(Array.isArray(args.ignore)?args.ignore:[]);for(const c of candidates){if(skip.has(c.object.id))continue;const h=c.collider.castRayAndGetNormal(ray,1,true);if(h)hits.push({...hit(h,c,args.start,direction),toi:h.timeOfImpact});}hits.sort((a,b)=>a.toi-b.toi||a.actor.localeCompare(b.actor));if(key==='physicsRaycast'){if(!hits.length)return output(emptyHit());const {toi,...value}=hits[0];return output(value,toi);}return output(hits.map(({toi,...h})=>h));
    }
    if(args.rotation&&!vector(args.rotation))throw Error('질의 회전을 확인하세요.');
    const position=checked(args.center||args.point||args.start,'질의'),rotation=dim===2?(args.rotation?.[2]??0)*rad:qValue(new Quaternion().setFromEuler(new Euler(...(args.rotation||[0,0,0]).map(v=>v*rad))));
    if(key==='physicsClosestPoint'){let best;for(const c of candidates){const p=c.collider.projectPoint(position,true);if(!p)continue;const distance=Math.hypot(...array(p.point).slice(0,dim).map((v,i)=>v-array(position)[i]));if(!best||distance<best.distance)best={distance,p,c};}return output(best?{hit:true,position:array(best.p.point),normal:[0,0,0],actor:best.c.object.id}:emptyHit(),best?.distance||0);}
    const sphere=key.includes('Sphere'),extent=args.extent||[.5,.5,.5];if(!sphere&&(!vector(extent)||extent.some(v=>v<=0||v>10000)))throw Error('상자 반 크기를 확인하세요.');
    const shape=sphere?new R.Ball(size(args.radius,'반지름')):dim===2?new R.Cuboid(extent[0],extent[1]):new R.Cuboid(...extent);
    if(key.startsWith('physicsOverlap'))return output([...new Set(candidates.filter(c=>c.collider.intersectsShape(shape,position,rotation)).map(c=>c.object.id))].sort());
    const end=checked(args.end,'끝'),direction=[end.x-position.x,end.y-position.y,dim===2?0:end.z-position.z];let best;
    for(const c of candidates){const h=c.collider.castShape(xyz([0,0,0]),shape,position,rotation,xyz(direction),0,1,true);if(h&&(!best||h.time_of_impact<best.h.time_of_impact))best={h,c};}
    if(!best)return output(emptyHit());const {h,c}=best,rotationQ=dim===2?new Quaternion().setFromAxisAngle(new Vector3(0,0,1),c.collider.rotation()):new Quaternion().copy(c.collider.rotation());
    return output({hit:true,position:new Vector3(...array(h.witness1)).applyQuaternion(rotationQ).add(new Vector3(...array(c.collider.translation()))).toArray(),normal:new Vector3(...array(h.normal1)).applyQuaternion(rotationQ).toArray(),actor:c.object.id},h.time_of_impact);
  }
  const state={backend:'rapier',objects,gameplay:options.gameplay||null,
    // Called before every fixed step with (step seconds, physics clock): forces that must not depend on the frame rate.
    // afterStep runs right after every fixed step with the same arguments, before positions and contacts are published.
    stepForces:new Set(),afterStep:new Set(),get elapsed(){return elapsed;},
    space(dimension){alive();return spaces.get(dimension);},
    ownBodies(o,record){alive();if(record)bodyOwners.set(o,record);else if(!bodyOwners.delete(o))return;touchComponents(o);},
    // One collider of a feature-owned body: shares filters, queries, hits and events with authored colliders. part numbers
    // colliders of one object that may touch each other, apart lists the ones that may not.
    addPart(space,row){space.colliders.set(row.collider.handle,{is2D:false,signature:'',...row,p:{layer:0,mask:-1,collisionMode:'both',trigger:false,...row.p}});space.structure=(space.structure||0)+1;},
    removePart(space,handle){if(space.colliders.delete(handle))space.structure=(space.structure||0)+1;},
    bodyState(o){const r=dynamic(o);return {dimension:r.dim,mass:r.body.mass(),gravity:Math.hypot(...gravity)*Math.abs(r.p.gravityScale??1),center:array(r.body.worldCom()),rotation:r.dim===2?new Quaternion().setFromAxisAngle(new Vector3(0,0,1),r.body.rotation()):new Quaternion().copy(r.body.rotation()),velocity:array(r.body.linvel()),angularVelocity:r.dim===2?[0,0,r.body.angvel()]:array(r.body.angvel())};},
    // Only consecutive synchronous velocity/force/sleep writes share a sync.
    // Scene edits and queries remain outside this scope and synchronize normally.
    writeBatch(callback){alive();if(writingBatch)throw Error('물리 쓰기 묶음 중첩');sync();writingBatch=true;try{return callback();}finally{writingBatch=false;}},
    async ready(dimension){
      alive();if(dimension!==undefined&&dimension!==2&&dimension!==3)throw Error('물리 차원은 2 또는 3이에요.');
      const required=new Set(options.lazyDimensions?[options.dimension===2?2:3]:[2,3]);if(dimension!==undefined)required.add(dimension);
      // Another dimension's colliders (tile colliders are announced as component changes).
      // Filtered lists (object-revision.js) re-test only announced objects, so this costs nothing while nothing changes.
      if(options.lazyDimensions&&!options.queryOnly&&spaces.size<2)for(const d of [2,3])if(!required.has(d)&&objectsWhere(objects,'physicsDimension'+d,o=>physicsDimensionUsed(o,d)).length)required.add(d);
      const missing=[...required].filter(dim=>!spaces.has(dim));if(!missing.length){prepared=true;return state;}
      try{await Promise.all(missing.map(dim=>{if(!pendingSpaces.has(dim))pendingSpaces.set(dim,loadPhysicsLibraries([dim]).then(([R])=>{alive();const world=new R.World(xyz(gravity));world.timestep=dt;limitSolverSteps(world,options.solverIterations??8,dim);const space={R,world,bodies:new Map(),colliders:new Map(),joints:new JointRuntimeRecords(),eventQueue:new R.EventQueue(true),anchorBody:world.createRigidBody(R.RigidBodyDesc.fixed())};if(dim===3)space.vehicles=new RaycastVehicles(space,objects,{queryOnly:options.queryOnly,frame:options.vehicleFrame});space.deformables=new DeformableWorld(space,objects,{queryOnly:options.queryOnly,type:dim===2?'Rope2D':'Cloth',frame:dim===2?options.ropeFrame:options.clothFrame});space.hooks={filterContactPair:(a,b)=>pairAllowed(space,a,b)?R.SolverFlags.COMPUTE_IMPULSE:null,filterIntersectionPair:(a,b)=>pairAllowed(space,a,b)};spaces.set(dim,space);}));return pendingSpaces.get(dim);}));alive();if(spaces.size===2){const two=spaces.get(2),three=spaces.get(3);spaces.clear();spaces.set(2,two);spaces.set(3,three);}prepared=true;sync();return state;}catch(error){state.dispose();throw error;}
    },
    async loadMaterials(read){for(const o of objects)for(const c of objectComponents(o)){const path=c.properties?.physicalMaterial;if(!path||materials.has(path))continue;const data=await read(path);if(data?.version!==1||!['friction','restitution','density'].every(k=>Number.isFinite(data[k]))||data.friction<0||data.friction>10||data.restitution<0||data.restitution>1||data.density<=0)throw Error('물리 머테리얼 검증 실패: '+path);materials.set(path,data);}return state.ready();},
    input(key,value){keys.set(key.toLowerCase(),value);if((key===' '||/^gamepad_facebutton_bottom$/i.test(key))&&value&&state.gameplay?.pawn)jumps.add(state.gameplay.pawn);},releaseInput(){keys.clear();inputs.clear();jumps.clear();},
    rootMotion(o,motion,duration){alive();if(options.queryOnly||!objects.includes(o)||o.poolActive===false)return;if(!Number.isFinite(duration)||duration<0||duration>86400||!motion||motion.length!==7||!Array.from(motion).every(Number.isFinite)||Array.from(motion.slice(0,3)).some(v=>Math.abs(v)>1000000)||Math.abs(Math.hypot(...motion.slice(3))-1)>.001)throw Error('루트 모션 이동량·시간 오류');if(!duration)return;let state=rootMotions.get(o);if(!state){state={segments:[]};rootMotions.set(o,state);}const pending=state.segments.reduce((v,s)=>v+s.remaining,0),accepted=Math.max(0,Math.min(duration,dt*maxSubsteps-pending));if(!accepted)return;const transform=pose(o,objects),position=new Vector3(...motion.slice(0,3)).multiply(transform.scale).applyQuaternion(transform.rotation),rotation=new Quaternion().fromArray(motion,3).premultiply(transform.rotation).multiply(transform.rotation.clone().invert());state.segments.push({position,rotation,duration,remaining:accepted});},
    clearRootMotion(o){if(!rootMotions.has(o))return;rootMotions.delete(o);const r=record(o,2)?.p?record(o,2):record(o,3);if(r?.body.isDynamic()){const v=array(r.body.linvel()),move=enabledComponent(o,'CharacterMovement2D')||enabledComponent(o,'CharacterMovement'),axes=r.dim===2?[0,1]:[0,1,2];for(const i of axes)if(i!==1||!move||move.movementMode==='flying'||enabledComponent(o,'TopDownMovement2D'))v[i]=0;r.body.setLinvel(xyz(v),true);}else if(!r?.p)o.velocity=[0,0,0];},
    commands,
    // What a locally controlled character was told to do since the last fixed step: Add Movement Input, held keys, jump, crouch.
    characterIntent(o){
      const move=mover(o),top=!!enabledComponent(o,'TopDownMovement2D'),controller=objectMapOf(objects).get(state.gameplay?.controller),control=controller&&enabledComponent(controller,'PlayerController'),key=name=>keys.get(name)||0,stick=name=>Math.abs(key(name))<.2?0:key(name);
      const held=move&&(!control||control.inputEnabled)&&(state.gameplay?.pawn===o.id||move.autoPossess),up=(key('w')||key('arrowup'))-(key('s')||key('arrowdown'))+stick('gamepad_lefty'),typed=held?[(key('d')||key('arrowright'))-(key('a')||key('arrowleft'))+stick('gamepad_leftx'),top?up:0,top?0:-up]:[0,0,0];
      const direction=o.navigationControl?.direction?[...o.navigationControl.direction]:typed.map((v,i)=>v+(inputs.get(o.id)?.[i]||0)),length=Math.max(1,Math.hypot(...direction));
      return {direction:direction.map(v=>v/length),jump:jumps.has(o.id),crouch:crouches.get(o)?.wanted===true};
    },
    // Everything that decides how a character moves in the next step. ground: the object it stands on.
    characterState(o){const r=record(o,2)?.p?record(o,2):record(o,3);return {position:r?.p?array(r.body.translation()):sceneWorldPosition(o,objects),velocity:r?.p?array(r.body.linvel()):[...(o.velocity||[0,0,0])],grounded:!!o.grounded,crouched:!!o.crouched,launched:launched.get(o)??-1,ground:standing.get(o)?.id||''};},
    setCharacterState(o,s){
      alive();const r=record(o,2)?.p?record(o,2):record(o,3);if(s.launched>=0)launched.set(o,s.launched);else launched.delete(o);o.grounded=s.grounded;
      setSceneWorldPosition(o,s.position,objects);o.velocity=[...s.velocity];touchTransform(o);
      if(r?.p){r.body.setTranslation(xyz(s.position),true);r.body.setLinvel(xyz(s.velocity),true);const p=pose(o,objects);r.pose=p;r.lastPose=poseValues(p);r.poseKey=r.lastPose;if(!o.parentId&&!o.parent)r.poseInput=[...o.position,...o.rotation,...o.scale];mirror(r);}
      (options.moved||options.update)?.(o);
    },
    characterMove(o){const move=mover(o),r=record(o,2)?.p?record(o,2):record(o,3);return move?{move,record:r?.p?r:null,maxSpeed:characterSpeed(o,move),axes:characterAxes(o,r,!!enabledComponent(o,'TopDownMovement2D')),gravity,step:dt,flying:move.movementMode==='flying'}:null;},
    collides(dim,a,b){const space=spaces.get(dim);return !!space&&pairAllowed(space,a,b);},
    movement(o,direction,value=1){if(!vector(direction)||!Number.isFinite(value))throw Error('이동 입력을 확인하세요.');inputs.set(o.id,new Vector3(...(inputs.get(o.id)||[0,0,0])).addScaledVector(new Vector3(...direction),value).toArray());},jump(o){jumps.add(o.id);},
    crouch(o,wanted){alive();if(!characterOf(o))throw Error((o.name||o.id)+': 웅크리기에는 Character Movement 컴포넌트가 필요해요.');if(!crouchCollider(o))throw Error((o.name||o.id)+': 웅크리기에는 Capsule 또는 Box 충돌이 필요해요.');const state=crouches.get(o);if(state)state.wanted=wanted;else if(wanted)crouches.set(o,{wanted});},
    launch(o,velocity,horizontal=false,vertical=false){if(!vector(velocity)||velocity.some(v=>Math.abs(v)>10000))throw Error('발사 속도를 확인하세요 (축마다 ±10000 m/s).');if(!['CharacterMovement','CharacterMovement2D','TopDownMovement2D','PawnMovement'].some(t=>enabledComponent(o,t)))throw Error((o.name||o.id)+': 발사에는 캐릭터·폰 이동 컴포넌트가 필요해요.');dynamic(o);if(launches.length<1000)launches.push({o,velocity:[...velocity],horizontal,vertical});},
    takeLandings(){return landings.splice(0);},
    ropePin(o,index,pinned){alive();sync();spaces.get(2)?.deformables.pin(o,index,pinned);},
    ropeImpulse(o,impulse,index=-1){alive();sync();spaces.get(2)?.deformables.impulse(o,impulse,index);},
    ropeAttach(o,index,target){alive();sync();spaces.get(2)?.deformables.attach(o,index,target);},
    ropeResetPlasticity(o){alive();sync();spaces.get(2)?.deformables.resetPlasticity(o);},
    ropeReset(o){alive();sync();spaces.get(2)?.deformables.reset(o);},
    ropePage(o,params){alive();sync();const ropes=spaces.get(2)?.deformables;if(!ropes)throw Error('2D 물리 월드를 준비하세요.');return ropes.page(o,params);},
    clothPin(o,index,pinned){alive();sync();spaces.get(3)?.deformables.pin(o,index,pinned);},
    clothImpulse(o,impulse,index=-1){alive();sync();spaces.get(3)?.deformables.impulse(o,impulse,index);},
    clothAttach(o,index,target){alive();sync();spaces.get(3)?.deformables.attach(o,index,target);},
    clothResetPlasticity(o){alive();sync();spaces.get(3)?.deformables.resetPlasticity(o);},
    clothReset(o){alive();sync();spaces.get(3)?.deformables.reset(o);},
    clothPage(o,params){alive();sync();const cloths=spaces.get(3)?.deformables;if(!cloths)throw Error('3D 물리 월드를 준비하세요.');return cloths.page(o,params);},
    vehicleInput(o,throttle,steering,brake=0,handbrake=0){alive();sync();spaces.get(3)?.vehicles.input(o,throttle,steering,brake,handbrake);},
    vehicleGear(o,gear){alive();sync();const vehicles=spaces.get(3)?.vehicles;if(!vehicles)throw Error('활성 3D 차량이 필요해요.');vehicles.gear(o,gear);},
    velocity(o,v){if(!vector(v))throw Error('속도를 확인하세요.');const r=dynamic(o);r.body.setLinvel(xyz(constrained(r,v)),true);mirror(r);},
    angularVelocity(o,v){if(!vector(v))throw Error('각속도를 확인하세요.');const r=dynamic(o),angular=constrained(r,v,true);r.body.setAngvel(r.dim===2?angular[2]:xyz(angular),true);mirror(r);},
    impulse(o,v){return state.applyForce(o,v,'impulse');},force(o,v){return state.applyForce(o,v,'force');},
    applyForce(o,v,mode='force',point){if(!vector(v)||point&&!vector(point)||!['force','acceleration','impulse','velocityChange'].includes(mode))throw Error('힘·모드·작용점을 확인하세요.');const r=dynamic(o),mass=['acceleration','velocityChange'].includes(mode)?r.body.mass():1,force=xyz(v.map(x=>x*mass)),impulse=['impulse','velocityChange'].includes(mode),wake=v.some(x=>x!==0);if(point)r.body[impulse?'applyImpulseAtPoint':'addForceAtPoint'](force,xyz(point),wake);else r.body[impulse?'applyImpulse':'addForce'](force,wake);mirror(r);},
    torque(o,v,impulse=false){if(!vector(v))throw Error('토크를 확인하세요.');const r=dynamic(o);r.body[impulse?'applyTorqueImpulse':'addTorque'](r.dim===2?v[2]:xyz(v),v.some(x=>x!==0));mirror(r);},
    sleeping(o,value){const r=dynamic(o);value?r.body.sleep():r.body.wakeUp();mirror(r);},
    synchronize(){alive();sync();},
    // Every 3D collider with its object and settings, for code that asks many times per frame (crowds); R is the physics library.
    solids(){alive();sync();const space=spaces.get(3);return {R:space?.R,list:space?[...space.colliders.values()].filter(c=>!c.softBody):[]};},
    query,contacts(){return lastContacts;},
    debug(){alive();return [...spaces].map(([dimension,s])=>{const data=s.world.debugRender();if(dimension===3)return {dimension,...data};const vertices=new Float32Array(data.vertices.length/2*3);for(let i=0;i<data.vertices.length/2;i++)vertices.set([data.vertices[i*2],data.vertices[i*2+1],0],i*3);return {dimension,vertices,colors:data.colors};});},
    jointBroken(o,component,broken=true){alive();if(typeof component!=='string'||!component||typeof broken!=='boolean')throw Error('관절 컴포넌트와 파손 상태를 확인하세요.');sync();for(const space of spaces.values())for(const[key,j]of space.joints.entriesForOwner(o.id))if(j.object===o&&j.component.id===component){if(broken)breakJoint(space,j,'manual');else if(j.broken){space.joints.delete(key);sync();publishJointBreak(space.joints.get(key),false,'rearmed');}return;}throw Error('활성 물리 관절이 필요해요.');},
    jointPage({target,offset=0,limit=64}={}){alive();if(target!==undefined&&typeof target!=='string'||!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>256)throw Error('관절 조회 대상·페이지를 확인하세요.');sync();const items=[];let total=0;for(const[dimension,space]of spaces)for(const j of space.joints.valuesForOwner(target)){const index=total++;if(index>=offset&&items.length<limit){const p=j.component.properties;items.push({owner:j.object.id,component:j.component.id,dimension,type:p.jointType,connectedBody:p.connectedBody||null,broken:!!j.broken,...(j.breakState?{breakState:{...j.breakState}}:{}),...(p.jointType==='generic'?{axes:structuredClone(p.jointDOFs)}:{})});}}return{offset,total,items,nextOffset:offset+limit<total?offset+limit:null};},
    inspect(){alive();sync();return {backend:'rapier',fixedStep:dt,elapsed,dimensions:[...spaces].map(([dimension,s])=>({dimension,breakCandidates:s.joints.breakableCount,bodies:[...s.bodies.values()].map(r=>({id:r.object.id,bodyType:typeOf(r.p),position:array(r.body.translation()),velocity:array(r.body.linvel()),angularVelocity:dimension===2?[0,0,r.body.angvel()]:array(r.body.angvel()),mass:r.body.mass(),sleeping:r.body.isSleeping(),colliders:r.colliders.size})),joints:[...s.joints.values()].map(j=>({owner:j.object.id,component:j.component.id,type:j.component.properties.jointType,connectedBody:j.component.properties.connectedBody||null}))}))};},
    timings(){return {...timing};},
    step(delta,limit=maxSubsteps){alive();if(!prepared)throw Error('물리 월드를 먼저 준비하세요.');if(!Number.isFinite(delta)||delta<0)throw Error('물리 시간을 확인하세요.');const at=options.profile?performance.now():0;accumulator=Math.min(accumulator+delta,dt*maxSubsteps);let count=0;
      while(accumulator+1e-9>=dt&&count<limit){sync();if(movement(dt))sync();if(state.stepForces.size)state.writeBatch(()=>{for(const f of state.stepForces)f(dt,elapsed);});for(const o of forceObjects)for(const c of objectComponents(o).filter(c=>['ConstantForce','ConstantForce2D'].includes(c.type)&&c.properties?.enabled!==false)){const p={...componentDefaultValues(c.type),...c.properties},r=record(o,c.type.endsWith('2D')?2:3);if(!r?.body.isDynamic())continue;r.body.addForce(xyz(p.force),p.force.some(v=>v!==0));r.body.addTorque(r.dim===2?p.torque[2]:xyz(p.torque),p.torque.some(v=>v!==0));}
        for(const[dimension,s]of spaces){wakeMotorJoints(s);checkJointBreaks(s,dimension);s.vehicles?.step(dt);s.deformables?.step(dt);const solverAt=options.profile?performance.now():0;stepWorld(s.world,s.eventQueue,s.hooks);if(options.profile)timing.solverMs+=performance.now()-solverAt;s.deformables?.postStep(dt);checkJointBreaks(s,dimension,elapsed+dt);}for(const f of state.afterStep)f(dt,elapsed);updateObjects();for(const s of spaces.values()){s.vehicles?.publish();s.deformables?.publish();}collectContacts();trackLandings();elapsed+=dt;accumulator=Math.max(0,accumulator-dt);count++;jumps.clear();
        inputs.clear();for(const s of spaces.values())for(const r of s.pRecords??[])if(r.p){r.body.resetForces(false);r.body.resetTorques(false);}
      }
      if(count){inputs.clear();for(const s of spaces.values())for(const r of s.pRecords??[])if(r.p){r.body.resetForces(false);r.body.resetTorques(false);}}
      if(state.gameplay){state.gameplay.elapsed=elapsed;for(const type of ['GameMode','GameState']){const o=objectMapOf(objects).get(state.gameplay[type==='GameMode'?'gameMode':'gameState']),c=o&&objectComponents(o).find(c=>c.type===type);if(c){c.properties.elapsed=elapsed;c.properties.matchState=state.gameplay.matchState;}}}if(options.profile)timing.stepMs+=performance.now()-at;return count;
    },
    async advance(delta,before,after){await state.ready();if(!Number.isFinite(delta)||delta<0)throw Error('물리 시간을 확인하세요.');accumulator=Math.min(accumulator+delta,dt*maxSubsteps);let count=0;while(accumulator+1e-9>=dt&&count<maxSubsteps){await before?.(dt);state.step(0,1);await after?.(dt);count++;}return count;},
    dispose(){if(disposed)return;disposed=true;if(pendingChanges)unsubscribeObjectChanges(pendingChanges);state.releaseInput();rootMotions.clear();crouches.clear();launches.length=0;launched.clear();airborne.clear();landings.length=0;rootDriven.clear();standing.clear();rides.clear();for(const s of spaces.values()){for(const j of s.joints.values())clearJointBreak(j);s.vehicles?.dispose();s.deformables?.dispose();if(s.rootController)s.world.removeCharacterController(s.rootController);s.world.free();s.eventQueue.free();}spaces.clear();lastContacts=[];}
  };return state;
}

export function validPhysicsSnapshot(objects){
  if(!Array.isArray(objects)||new Set(objects.map(o=>o?.id)).size!==objects.length)return false;
  const byId=new Map(objects.map(o=>[o?.id,o]));
  for(const o of objects){
    if(!o||o.runtimeTilemap!==undefined&&!valid2DAsset('tilemap',o.runtimeTilemap)||o.tilemapDirty!==undefined&&typeof o.tilemapDirty!=='boolean'||typeof o.id!=='string'||!o.id.length||o.id.length>160||!['position','rotation','scale'].every(k=>vector(o[k])&&o[k].every(v=>Math.abs(v)<=10000))||!validActorScale(o.scale)||o.components!==undefined&&(!Array.isArray(o.components)||o.components.length>100)||o.tileColliders!==undefined&&!Array.isArray(o.tileColliders))return false;
    const generatedTiles=o.runtimeTilemap&&o.tileColliders?.length?new Set(o.tileColliders):null;const components=[...(o.components||[]),...(o.tileColliders||[])];if(new Set(components.map(c=>c?.id)).size!==components.length)return false;
    for(const c of components){if(!c||typeof c.type!=='string'||typeof c.id!=='string'||!c.id.length||c.id.length>160)return false;if((colliderTypes.has(c.type)||['Rigidbody','Rigidbody2D','CharacterMovement','CharacterMovement2D','PhysicsConstraint','PhysicsConstraint2D','RaycastVehicle','Cloth','Rope2D'].includes(c.type))&&!validComponentProperties(c.type,generatedTiles?.has(c)&&/^tile_/.test(c.id)&&['BoxCollider2D','PolygonCollider2D'].includes(c.type)&&vector(c.properties?.center)&&c.properties.center[2]===0&&c.properties.center.every(v=>Math.abs(v)<=1000000)?{...c.properties,center:[0,0,0]}:c.properties||{}))return false;}
    const seen=new Set([o.id]);let parent=o.parentId||o.parent,depth=0;while(parent){if(typeof parent!=='string'||seen.has(parent)||!byId.has(parent)||++depth>64)return false;seen.add(parent);parent=byId.get(parent).parentId||byId.get(parent).parent;}
  }return true;
}

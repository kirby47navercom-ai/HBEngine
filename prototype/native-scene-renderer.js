import {densePixelError} from './dense-mesh-source.js';
import {staticGroupSphere,staticGroupRecord,staticGroupBox,staticConfig} from './static-groups.js';
import {materialRevision,revisionTrust,revisionConfig,reportRevisionMismatch,objectRevision,subscribeObjectChanges,revisionSerialNow} from './object-revision.js';
import {NativeUploadBytes} from './native-upload-bytes.js';
import {ALL_LAYERS,layerVisible} from './camera-view-rendering.js';
import {NativeDrawHistory} from './native-draw-history.js';
import {nativeUploadBatches} from './native-upload-batches.js';
import {nativeSpriteTextureSource,spriteTextureUploadKey} from './sprite-texture-source.js';
import {createPixelCanvas} from './pixel-canvas.js';
import {ProbeCandidateIndex} from './reflection-probe-spatial.js';
import {reflectionProbeMeshBounds} from './reflection-probe-bounds.js';
import {prepareDistanceFieldAO} from './mesh-distance-field-scene.js';
import {authoredTextureLevels} from './texture-authored-mips.js';
import {packedTextureRegionUpdates} from './texture-region-updates.js';
import {createNativeParticlePreparation} from './native-particle-preparation.js';
import {updateNativePathPreparation,nativePathPreparationInfo,pollNativePathPreparation} from './native-path-preparation.js';
import {cancelGPUPathPreparation} from './gpu-path-preparation.js';
import {textureUploadBytes,packedTextureMips} from './native-texture-mips.js';
import {geometryStreamStamp,packedDynamicVertices} from './native-geometry-stream.js';
import {nativeSamplerState} from './sampler-state.js';
import {NativeLinePool,NativePointPool} from './native-lines.js';
import {SoftwareOcclusion} from './occlusion-culling.js';
import {AdaptiveQuality,QualityChoice,qualityLevels} from './adaptive-quality.js';
import {usesVolumetricFog,volumetricFogPacket} from './fog-volumes.js';
import {naturePacket} from './scene-nature.js';
import {NativeShadowCache} from './native-shadow-cache.js';
import {sharedRayInfo} from './shared-ray-geometry.js';
import {ProgressivePathState,bindTransport,configurePathLens,pathFilterKey} from './path-tracing.js';
import {GeometryGIWorld} from './geometry-gi.js';
import {screenEffectsEnabled,ScreenFrameState} from './screen-effects.js';
import {native2DSettings,native2DTextures,native2DTarget,nativeMaskMaterial,nativeShadowMaterials,nativeOffscreenDraw} from './native-2d.js';
import {packRayMaterial} from './native-ray-materials.js';
import {neutralPostSettings} from './post-volume.js';
import {postProcessActive,postProcessSettings,packedPostProcess,lookupSize} from './post-processing.js';
import {collectReflectionProbes,selectReflectionProbes,reflectionProbeDrawBindings,probeCaptureViews,probeCaptureKey,probeCaptureProperties} from './reflection-probes.js';
import {NativeParticleSimulation} from './native-particles.js';
import * as THREE from 'three';
import {createNativeMaterial} from './native-materials.js';
import {bloomSettings} from './bloom-rendering.js';
const cellFrames={serial:0};

const clipDepth=new THREE.Matrix4().set(1,0,0,0,0,1,0,0,0,0,.5,.5,0,0,0,1);
const isDeformed=node=>{if(node.isSkinnedMesh)return true;const morph=node.geometry?.morphAttributes;if(morph)for(const key in morph)if(Object.hasOwn(morph,key)&&morph[key].length)return true;return false;};
const visible=node=>{for(let p=node;p;p=p.parent)if(!p.visible)return false;return true;};
export function rgbaBase64(bytes){if(typeof Buffer!=='undefined'&&ArrayBuffer.isView(bytes)&&bytes.BYTES_PER_ELEMENT===1)return Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength).toString('base64');let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(text);}
export function packedRaySceneUpdates(texture,encode=rgbaBase64){
 const {data,width,height}=texture.image||{},stride=width*4;
 if(!texture.userData.hbRayScene||texture.type!==THREE.FloatType||texture.format!==THREE.RGBAFormat||texture.flipY||texture.generateMipmaps||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>16384||height>16384||!(data instanceof Float32Array)||data.length!==stride*height||!texture.updateRanges.length)throw Error('광선 atlas 변경 구간을 확인하세요.');
 const spans=[];for(const r of [...texture.updateRanges].sort((a,b)=>a.start-b.start)){if(!Number.isSafeInteger(r.start)||!Number.isSafeInteger(r.count)||r.start<0||r.count<=0||r.start%stride||r.count%stride||r.start+r.count>data.length)throw Error('광선 atlas 변경 행을 확인하세요.');const last=spans.at(-1);if(last&&r.start<=last.start+last.count)last.count=Math.max(last.count,r.start+r.count-last.start);else spans.push({...r});}
 for(const r of spans)if(!data.subarray(r.start,r.start+r.count).every(Number.isFinite))throw Error('광선 atlas 변경 값이 유한하지 않아요.');
 return {kind:'raySceneUpdates',width,height,patches:spans.map(r=>({row:r.start/stride,rows:r.count/stride,rgbaBase64:encode(new Uint8Array(data.buffer,data.byteOffset+r.start*4,r.count*4))}))};
}
export function packedRaySceneUpdate(texture,encode=rgbaBase64){if(texture.image?.data?.some(v=>!Number.isFinite(v)))throw Error('광선 atlas 값이 유한하지 않아요.');const value=packedRaySceneUpdates(texture,encode),first=value.patches[0].row,last=value.patches.at(-1),rows=last.row+last.rows-first;const {data,width,height}=texture.image,stride=width*4;const selected=data.subarray(first*stride,(first+rows)*stride);if(!selected.every(Number.isFinite))throw Error('광선 atlas 구간이 유한하지 않아요.');return {kind:'raySceneUpdate',width,height,row:first,rows,rgbaBase64:encode(new Uint8Array(selected.buffer,selected.byteOffset,selected.byteLength))};}
export function packedTexture(texture,allowUV1=false,encode=rgbaBase64){
  if(texture.userData?.hbVideo)return {kind:'videoTexture',video:texture.userData.hbVideo}; // pictures come from the host's decoder
  if(texture.channel!==0&&!(allowUV1&&texture.channel===1))throw Error('DirectX 추가 UV 채널 변환이 필요해요.');
  const cube=!!texture.isCubeTexture,volume=!!texture.isData3DTexture,array=!!texture.isDataArrayTexture,images=cube?texture.image:[texture.image],first=images?.[0]?.isDataTexture?images[0].image:images?.[0],w=first?.width||first?.videoWidth,h=first?.height||first?.videoHeight,layers=cube?6:volume||array?first?.depth:1;
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<=0||h<=0||!Number.isSafeInteger(layers)||layers<=0||w>(volume?2048:16384)||h>(volume?2048:16384)||layers>(volume||array?2048:6)||cube&&(images.length!==6||w!==h))throw Error('DirectX 텍스처 크기와 슬라이스를 확인하세요.');
  const channels=texture.format===THREE.RGBAFormat?4:texture.format===THREE.RGFormat?2:0,half=texture.type===THREE.HalfFloatType,floating=texture.type===THREE.FloatType||half;
  if(w*h*layers*channels*(half?2:floating?4:1)>2147483647)throw Error('텍스처 데이터 크기를 확인하세요.');
  if(!channels||channels!==4&&!floating||!floating&&texture.type!==THREE.UnsignedByteType||floating&&texture.colorSpace===THREE.SRGBColorSpace)throw Error('DirectX 텍스처 형식을 확인하세요.');
  if(cube&&texture.userData?.hbAuthoredMips){const base=authoredTextureLevels(texture)[0];return {kind:'dataTexture',width:w,height:h,layers:6,array:false,dimension:'cube',channels:4,floating:false,srgb:texture.colorSpace===THREE.SRGBColorSpace,mipmaps:false,mipLevels:packedTextureMips(texture,w,h,encode),rgbaBase64:encode(textureUploadBytes(base.data,h,w*4,texture.flipY))};}
  const data=first.data;if(!cube&&data){
    if(data.length!==w*h*layers*channels||!(half?data instanceof Uint16Array:floating?data instanceof Float32Array:data instanceof Uint8Array||data instanceof Uint8ClampedArray)||floating&&data.some(v=>half?(v&0x7c00)===0x7c00:!Number.isFinite(v)))throw Error('DirectX 텍스처 자료 크기와 값을 확인하세요.');
    const mipLevels=packedTextureMips(texture,w,h,encode),bytes=textureUploadBytes(data,h,w*channels*(half?2:floating?4:1),texture.flipY);
    return {kind:'dataTexture',width:w,height:h,layers,array,dimension:volume?'volume':'2d',channels,floating,...(half?{half:true}:{}),srgb:texture.colorSpace===THREE.SRGBColorSpace,mipmaps:texture.generateMipmaps,...(mipLevels?{mipLevels}:{}),rgbaBase64:encode(bytes)};
  }
  if(floating||channels!==4||volume||array)throw Error('DirectX 텍스처 자료 변환을 확인하세요.');
  const bytes=new Uint8Array(w*h*layers*4),off=createPixelCanvas();off.width=w;off.height=h;const context=off.getContext('2d',{willReadFrequently:true});if(!context)throw Error('텍스처 이미지 변환을 시작할 수 없어요.');
  try{for(const [z,face] of images.entries()){const image=face.isDataTexture?face.image:face;if((image.width||image.videoWidth)!==w||(image.height||image.videoHeight)!==h)throw Error('큐브맵 이미지 크기를 맞춰 주세요.');context.clearRect(0,0,w,h);if(image.data){if(face.type!==THREE.UnsignedByteType||face.format!==THREE.RGBAFormat||image.data.length!==w*h*4)throw Error('큐브맵 RGBA8 자료를 확인하세요.');context.putImageData(new ImageData(new Uint8ClampedArray(image.data),w,h),0,0);}else if(image&&typeof image==="object"&&"data" in image&&!image.data){/* image without pixels (not loaded): stays blank instead of failing the whole frame */if(!packedTexture.warned){packedTexture.warned=true;console.error("텍스처 이미지에 픽셀이 없어 빈 텍스처로 그려요.");}}else context.drawImage(image,0,0);bytes.set(context.getImageData(0,0,w,h).data,z*w*h*4);}
    if(texture.flipY){const row=w*4;for(let z=0;z<layers;z++)for(let y=0;y<Math.floor(h/2);y++){const a=(z*h+y)*row,b=(z*h+h-y-1)*row,top=bytes.slice(a,a+row);bytes.copyWithin(a,b,b+row);bytes.set(top,b);}}
  }finally{off.width=off.height=0;}
  return {kind:'dataTexture',width:w,height:h,layers,array:false,dimension:cube?'cube':'2d',channels:4,floating:false,srgb:texture.colorSpace===THREE.SRGBColorSpace,mipmaps:texture.generateMipmaps,rgbaBase64:encode(bytes)};
}
// Sphere enclosing a view-projection's frustum (centroid of its 8 corners, max corner distance): a caster sphere that
// misses it cannot be inside the frustum, so the plane tests are skipped.
const frustumCorner=new THREE.Vector3(),frustumInverse=new THREE.Matrix4();
function frustumSphere(vp){frustumInverse.copy(vp).invert();const corners=[];for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])corners.push(frustumCorner.set(x,y,z).applyMatrix4(frustumInverse).clone());const center=corners.reduce((a,c)=>a.add(c),new THREE.Vector3()).multiplyScalar(1/8);let radius=0;for(const c of corners)radius=Math.max(radius,c.distanceTo(center));return Number.isFinite(radius)?new THREE.Sphere(center,radius):null;}
// Cascaded directional shadows (Unreal/Unity CSM): the camera frustum up to the shadow distance is split (practical split,
// lambda .75) and each split gets its own texel-snapped orthographic map; the shader walks the cascades near to far.
// userData.hbShadowCascades (1-4, default 3) and userData.hbShadowDistance (default max(60, 4x the shadow extent)) tune it.
// A flat surface shadows itself in stripes unless the lookup moves off it by more than a shadow texel, so that much is always applied.
const shadowTexelBias=1.5;
const cascadeLook=new THREE.Matrix4(),cascadeInverse=new THREE.Matrix4(),cascadeView=new THREE.Matrix4(),cascadeProjection=new THREE.Matrix4();
function cascadeShadows(light,camera,count){
  const shadow=light.shadow,map=shadow.mapSize.toArray().map(v=>Math.max(256,Math.round(v*qualityShadowScale))),records=[];
  const from=light.getWorldPosition(new THREE.Vector3()),dir=light.target.getWorldPosition(new THREE.Vector3()).sub(from);if(dir.lengthSq()<1e-12)dir.set(0,-1,0);dir.normalize();
  cascadeLook.lookAt(new THREE.Vector3(),dir,Math.abs(dir.y)>.99?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0));cascadeInverse.copy(cascadeLook).invert();
  camera.updateMatrixWorld();const near=Math.max(camera.near,.01),far=Math.max(near+1,Math.min(camera.far,light.userData.hbShadowDistance??Math.max(60,(shadow.camera.right-shadow.camera.left)*2)));
  const nearC=[],farC=[];for(const x of [-1,1])for(const y of [-1,1]){nearC.push(new THREE.Vector3(x,y,-1).applyMatrix4(camera.projectionMatrixInverse));farC.push(new THREE.Vector3(x,y,1).applyMatrix4(camera.projectionMatrixInverse));}
  const at=(i,depth)=>{const a=nearC[i],b=farC[i],t=(depth+a.z)/(a.z-b.z);return a.clone().lerp(b,t).applyMatrix4(camera.matrixWorld);};
  const baseTexel=Math.max(1e-6,(shadow.camera.right-shadow.camera.left)/map[0]);let previous=near;
  for(let i=1;i<=count;i++){
    const split=.75*near*Math.pow(far/near,i/count)+.25*(near+(far-near)*i/count),points=[];for(let c=0;c<4;c++)points.push(at(c,previous),at(c,split));previous=split;
    const center=points.reduce((sum,p)=>sum.add(p),new THREE.Vector3()).multiplyScalar(1/8);let radius=0;for(const p of points)radius=Math.max(radius,p.distanceTo(center));radius=Math.ceil(radius*16)/16;
    const texel=2*radius/map[0],local=center.clone().applyMatrix4(cascadeInverse);local.x=Math.round(local.x/texel)*texel;local.y=Math.round(local.y/texel)*texel;center.copy(local.applyMatrix4(cascadeLook));
    const back=Math.max(100,radius*2),eye=center.clone().addScaledVector(dir,-(radius+back));
    cascadeView.copy(cascadeLook).setPosition(eye).invert();cascadeProjection.makeOrthographic(-radius,radius,radius,-radius,0,2*radius+back);
    const vp=new THREE.Matrix4().multiplyMatrices(cascadeProjection,cascadeView);
    records.push({frustum:new THREE.Frustum().setFromProjectionMatrix(vp),sphere:frustumSphere(vp),packed:[...clipDepth.clone().multiply(vp).toArray(),shadow.bias,Math.max(shadow.normalBias*Math.max(1,texel/baseTexel),texel*shadowTexelBias),shadow.radius,shadow.intensity,...map,count,0],casters:[]});
  }
  return records;
}
export function nativeShadows(light,camera=null){
  if(!light.castShadow||!light.shadow||!['DirectionalLight','PointLight','SpotLight'].includes(light.type))return [];
  light.target?.updateWorldMatrix(true,false);const shadow=light.shadow,records=[];
  const cascades=light.isDirectionalLight&&light.target&&camera?.isPerspectiveCamera?Math.max(1,Math.min(4,Math.round(light.userData.hbShadowCascades??3))):1;
  if(cascades>1)return cascadeShadows(light,camera,cascades);
  for(let face=0;face<shadow.getViewportCount();face++){shadow.updateMatrices(light,face);const vp=new THREE.Matrix4().multiplyMatrices(shadow.camera.projectionMatrix,shadow.camera.matrixWorldInverse);records.push({frustum:new THREE.Frustum().setFromProjectionMatrix(vp),sphere:frustumSphere(vp),packed:[...clipDepth.clone().multiply(vp).toArray(),shadow.bias,light.isDirectionalLight?Math.max(shadow.normalBias,(shadow.camera.right-shadow.camera.left)/shadow.camera.zoom/Math.max(256,Math.round(shadow.mapSize.x*qualityShadowScale))*shadowTexelBias):shadow.normalBias,shadow.radius,shadow.intensity,...shadow.mapSize.toArray().map(v=>Math.max(256,Math.round(v*qualityShadowScale))),0,0],casters:[]});}return records;
}
// uploadBytes: a big mesh travels as raw bytes instead of JSON numbers.
export function packedGeometry(geometry,uploadBytes=null){
  const p=geometry.attributes.position,n=geometry.attributes.normal,u=geometry.attributes.uv,c=geometry.attributes.color;
  if(!p||p.itemSize!==3)throw Error('DirectX 메시 위치 자료를 확인하세요.');
  if(uploadBytes)return packedGeometryBytes(geometry,uploadBytes);
  const vertices=[];for(let i=0;i<p.count;i++)vertices.push(p.getX(i),p.getY(i),p.getZ(i),n?.getX(i)??0,n?.getY(i)??0,n?.getZ(i)??1,u?.getX(i)??0,u?.getY(i)??0,geometry.attributes.extrude?.getX(i)??c?.getX(i)??1,geometry.attributes.turn?.getX(i)??c?.getY(i)??1,geometry.attributes.weight?.getX(i)??c?.getZ(i)??1,c?.itemSize===4?c.getW(i):1);
  const indices=geometry.index?Array.from({length:geometry.index.count},(_,i)=>geometry.index.getX(i)):Array.from({length:p.count},(_,i)=>i);
  if(indices.length%3||vertices.some(v=>!Number.isFinite(v))||indices.some(i=>!Number.isInteger(i)||i<0||i>=p.count))throw Error('DirectX 삼각형 자료를 확인하세요.');const secondary=geometry.attributes.uv1;if(secondary&&(secondary.itemSize!==2||secondary.count!==p.count))throw Error('DirectX UV 1 개수를 확인하세요.');const uv1=secondary?Array.from({length:p.count},(_,i)=>[secondary.getX(i),secondary.getY(i)]).flat():null;if(uv1?.some(v=>!Number.isFinite(v)))throw Error('DirectX UV 1 좌표를 확인하세요.');return {vertices,indices,...(uv1?{uv1}:{})};
}
function packedGeometryBytes(geometry,uploadBytes){
  const a=geometry.attributes,p=a.position,c=a.color,uv=a.uv1,at=(attribute,i,k,fallback)=>attribute&&k<attribute.itemSize?attribute.getComponent(i,k):fallback,vertices=new Float32Array(p.count*12),stroke=[a.extrude,a.turn,a.weight];
  for(let i=0,o=0;i<p.count;i++,o+=12){for(let k=0;k<3;k++)vertices[o+k]=p.getComponent(i,k);for(let k=0;k<3;k++)vertices[o+3+k]=at(a.normal,i,k,k===2?1:0);vertices[o+6]=at(a.uv,i,0,0);vertices[o+7]=at(a.uv,i,1,0);for(let k=0;k<4;k++)vertices[o+8+k]=stroke[k]?stroke[k].getX(i):at(c,i,k,1);}
  const indices=geometry.index?Uint32Array.from(geometry.index.array):Uint32Array.from({length:p.count},(_,i)=>i);
  if(indices.length%3||indices.some(i=>i>=p.count)||vertices.some(v=>!Number.isFinite(v)))throw Error('DirectX 삼각형 자료를 확인하세요.');if(uv&&(uv.itemSize!==2||uv.count!==p.count))throw Error('DirectX UV 1 개수를 확인하세요.');
  const second=uv?Float32Array.from({length:p.count*2},(_,i)=>uv.getComponent(i>>1,i&1)):null;if(second?.some(v=>!Number.isFinite(v)))throw Error('DirectX UV 1 좌표를 확인하세요.');
  const bytes=array=>uploadBytes(new Uint8Array(array.buffer));return {vertexBytes:bytes(vertices),indexBytes:bytes(indices),...(second?{uv1Bytes:bytes(second)}:{})};
}
export function packedInstances(node){
  const shots=node.geometry?.attributes.shotPosition,projectile=node.material?.userData.hbNativeProjectile,capacity=node.isInstancedMesh?node.instanceMatrix.count:shots?.count,count=node.isInstancedMesh?node.count:node.geometry.instanceCount;
  if(!Number.isSafeInteger(capacity)||capacity<=0||!Number.isSafeInteger(count)||count<0||count>capacity||!node.isInstancedMesh&&(!projectile||shots.itemSize!==3))throw Error('DirectX 인스턴스 개수/자료를 확인하세요.');
  if(!node.isInstancedMesh){const values=[];for(let i=0;i<count;i++)values.push(shots.getX(i),shots.getY(i),shots.getZ(i),1);if(values.some(v=>!Number.isFinite(v)))throw Error('DirectX 투사체 위치가 유한해야 해요.');return {capacity:Math.min(capacity,2**Math.ceil(Math.log2(Math.max(1,count)))),positionsOnly:true,values};}
  const values=[],matrix=new THREE.Matrix4(),normal=new THREE.Matrix4(),color=new THREE.Color();
  for(let i=0;i<count;i++){
    node.getMatrixAt(i,matrix);
    if(!Number.isFinite(matrix.determinant())||matrix.determinant()===0)throw Error('DirectX 인스턴스의 변환은 역행렬이 있어야 해요.');normal.copy(matrix).invert().transpose();if(node.instanceColor)node.getColorAt(i,color);else color.setRGB(1,1,1);values.push(...matrix.toArray(),...normal.toArray(),...color.toArray(),1);
  }
  if(values.some(v=>!Number.isFinite(v)))throw Error('DirectX 인스턴스 값이 유한해야 해요.');return {capacity,values};
}
export function packedDeformation(node){
  const geometry=node.geometry,vertexCount=geometry.attributes.position?.count,boneCount=node.isSkinnedMesh?node.skeleton?.bones.length:0,morph=geometry.morphAttributes;
  const morphCount=Math.max(0,...Object.values(morph).map(a=>a.length)),skin=[],targets=[];
  if(!Number.isSafeInteger(vertexCount)||vertexCount<=0||node.isSkinnedMesh&&!boneCount||!boneCount&&!morphCount)throw Error('DirectX 뼈대·모프 자료를 확인하세요.');
  if(Object.keys(morph).some(k=>!['position','normal','color'].includes(k))||Object.values(morph).some(a=>a.length!==morphCount))throw Error('DirectX 모프 채널/개수가 맞지 않아요.');
  const indices=geometry.attributes.skinIndex,weights=geometry.attributes.skinWeight;
  if(boneCount){if(indices?.itemSize!==4||weights?.itemSize!==4||indices.count!==vertexCount||weights.count!==vertexCount)throw Error('DirectX 정점당 네 뼈 자료가 필요해요.');for(let i=0;i<vertexCount;i++){const js=Array.from({length:4},(_,j)=>indices.getComponent(i,j)),ws=Array.from({length:4},(_,j)=>weights.getComponent(i,j));if(js.some(j=>!Number.isInteger(j)||j<0||j>=boneCount)||ws.some(w=>!Number.isFinite(w)||w<0)||!ws.some(w=>w>0))throw Error('DirectX 뼈 인덱스/가중치를 확인하세요.');skin.push(...js,...ws);}}
  for(let t=0;t<morphCount;t++)for(let i=0;i<vertexCount;i++)for(const key of ['position','normal','color']){
    const attribute=morph[key]?.[t],base=geometry.attributes[key],size=key==='color'?4:3;
    if(attribute&&(attribute.count!==vertexCount||attribute.itemSize<3||attribute.itemSize>size))throw Error('DirectX 모프 정점/채널 크기가 맞지 않아요.');
    for(let j=0;j<4;j++){let v=0;const original=j<(base?.itemSize||0)?base.getComponent(i,j):key==='color'?1:key==='normal'&&j===2?1:0;if(attribute&&j<attribute.itemSize)v=attribute.getComponent(i,j)-(geometry.morphTargetsRelative?0:original);else if(attribute&&key==='color'&&j===3&&base?.itemSize===4)v=1-(geometry.morphTargetsRelative?0:base.getW(i));targets.push(v);}
  }
  if(targets.some(v=>!Number.isFinite(v)))throw Error('DirectX 모프 값이 유한해야 해요.');return {vertexCount,boneCount,morphCount,skin,targets};
}
// Everything a pose sends, in one row: bones, morph weights and bind translation.
const poseMatrix=new THREE.Matrix4();
export function packedPose(node){
  const bones=node.isSkinnedMesh?node.skeleton.bones.length:0,count=Math.max(0,...Object.values(node.geometry.morphAttributes).map(a=>a.length)),weights=node.morphTargetInfluences||[],out=new Float32Array(bones*16+count+3),at=bones*16;
  if(bones){node.skeleton.update();for(let i=0;i<bones;i++)poseMatrix.fromArray(node.skeleton.boneMatrices,i*16).premultiply(node.bindMatrixInverse).multiply(node.bindMatrix).toArray(out,i*16);}
  if(weights.length===count){out.set(weights,at);if(node.isSkinnedMesh)out.set(node.bindMatrixInverse.elements.slice(12,15),at+count);}
  if(weights.length!==count||!out.every(Number.isFinite))throw Error('DirectX 애니메이션 포즈/모프 가중치를 확인하세요.');return {row:out,bones,weights:count};
}
const poseBytes=row=>rgbaBase64(new Uint8Array(row.buffer,row.byteOffset,row.byteLength)),sameRow=(a,b)=>{if(a===b)return true;if(!a||!b||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;};
export function createNativeProjectileMaterial(style){
  const size=64,bytes=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*4,d=Math.hypot((x+.5)/size-.5,(y+.5)/size-.5),t=THREE.MathUtils.clamp((d-.42)/.08,0,1);bytes.set([255,255,255,Math.round(255*(1-t*t*(3-2*t)))],i);}
  const fallback=new THREE.DataTexture(bytes,size,size);fallback.needsUpdate=true;const material=new THREE.MeshBasicMaterial({color:new THREE.Color(...style.color.slice(0,3)),opacity:style.color[3],map:fallback,transparent:true,depthWrite:false,side:THREE.DoubleSide,alphaTest:.001});
  let source=null;material.uniforms={uvRect:{value:new THREE.Vector4(0,0,1,1)},shape:{value:new THREE.Vector2(1,1)},size:{value:style.size},planeXZ:{value:style.plane==='XZ'},hasMap:{value:false},map:{get value(){return source;},set value(value){source=value;material.map=value||fallback;material.needsUpdate=true;}}};material.userData.hbNativeProjectile=true;material.addEventListener('dispose',()=>fallback.dispose());return material;
}
const nativeTextureSlots=['map','normalMap','roughnessMap','metalnessMap','emissiveMap','aoMap'],nativeIdentityUV=[1,0,0,0,1,0,0,0,1];
export function nativeMaterial(material){
  if(material.isShaderMaterial&&material.uniforms.topColor){const u=material.uniforms;return {color:[1,1,1,1],emissive:[0,0,0,0],roughness:1,metalness:0,alphaCutoff:0,unlit:true,toneMapped:false,depthTest:true,depthWrite:false,doubleSided:true,backSide:false,vertexColors:false,blend:2,uvX:Array.from({length:6},()=>[1,0,0,0]),uvY:Array.from({length:6},()=>[0,1,0,0]),normalScale:[1,1],sky:true,skyTop:[...u.topColor.value.toArray(),1],skyHorizon:[...u.horizonColor.value.toArray(),1],sunDirection:[...u.sunDirection.value.toArray(),u.sunDiskPower.value],sunColor:[...u.sunColor.value.toArray(),1],moonDirection:[...(u.moonDirection?.value?.toArray?.()||[0,-1,0]),0],moonColor:[...(u.moonColor?.value?.toArray?.()||[0,0,0]),1]};}
  checkNativeMaterial(material);
  return nativeMaterialInto(material,{},{changed:false});
}
export function checkNativeMaterial(material){
  // Imported OBJ/FBX models arrive with Phong/Lambert/Toon materials: shade them as PBR (roughness from Phong shininess, no metal).
  if(!material.isMeshStandardMaterial&&!material.isMeshBasicMaterial&&!material.isSpriteMaterial&&!material.isMeshPhongMaterial&&!material.isMeshLambertMaterial&&!material.isMeshToonMaterial)throw Error('DirectX 셰이더 변환이 필요해요: '+material.type);
  if(material.userData.hbMaterial&&!material.userData.hbNativeProgram)throw Error('DirectX 머테리얼·마스크·2D 조명 변환이 필요해요.');
  if(material.transmissionMap||material.thicknessMap)throw Error('투과·두께 텍스처는 머테리얼 그래프에 연결하세요.');if(material.sheenColorMap||material.sheenRoughnessMap||material.anisotropyMap||material.iridescenceMap||material.iridescenceThicknessMap||material.specularIntensityMap||material.specularColorMap)throw Error('추가 셰이딩 텍스처는 머테리얼 그래프에 연결하세요.');if(material.clearcoatMap||material.clearcoatRoughnessMap||material.clearcoatNormalMap)throw Error('코팅 텍스처는 머테리얼 그래프에 연결하세요.');
  if(material.lightMap&&material.lightMap.channel!==1)throw Error('라이트맵은 UV 1을 사용해요.');
}
// Writes the non-sky material record into `out` (same keys, order and values as a fresh record) and sets
// tracker.changed when any value differs from what `out` held. Retained draws reuse `out` across frames.
function put(o,k,v,w){if(o[k]!==v){o[k]=v;w.changed=true;}}
function put4(o,k,a,b,c,d,w){const t=o[k];if(!t){o[k]=[a,b,c,d];w.changed=true;}else if(t[0]!==a||t[1]!==b||t[2]!==c||t[3]!==d){t[0]=a;t[1]=b;t[2]=c;t[3]=d;w.changed=true;}}
// Packet data is plain arrays/objects/primitives: a direct copy is several times cheaper than structuredClone.
function copyData(v){if(v===null||typeof v!=='object')return v;if(Array.isArray(v)){const out=new Array(v.length);for(let i=0;i<v.length;i++)out[i]=copyData(v[i]);return out;}const out={};for(const k in v)if(Object.hasOwn(v,k))out[k]=copyData(v[k]);return out;}
// Deep write of plain packet data; a new shape stores a private copy (inputs may share arrays with probes).
function syncData(o,k,v,w){const t=o[k];if(t===v)return;if(t&&v&&typeof t==='object'&&typeof v==='object'&&Array.isArray(t)===Array.isArray(v)){const keys=Array.isArray(v)?null:Object.keys(v);if(keys?(()=>{const old=Object.keys(t);return old.length===keys.length&&old.every((x,n)=>x===keys[n]);})():t.length===v.length){if(keys)for(const key of keys)syncData(t,key,v[key],w);else for(let n=0;n<v.length;n++)syncData(t,n,v[n],w);return;}}o[k]=v!==null&&typeof v==='object'?copyData(v):v;w.changed=true;}
function putList(o,k,v,w){const t=o[k];if(!t||t.length!==v.length){o[k]=v.slice();w.changed=true;return;}for(let i=0;i<v.length;i++)if(t[i]!==v[i]){t[i]=v[i];w.changed=true;}}
const noRoot=[0,0,0,0],uvValues=new Float64Array(48),white=new THREE.Color(1,1,1);
export function nativeMaterialInto(material,o,w,wi=w){
  for(let slot=0;slot<6;slot++){const map=material[nativeTextureSlots[slot]];if(map?.matrixAutoUpdate)map.updateMatrix();const uv=map?.matrix.elements||nativeIdentityUV,i=slot*8;uvValues[i]=uv[0];uvValues[i+1]=uv[3];uvValues[i+2]=uv[6];uvValues[i+3]=0;uvValues[i+4]=uv[1];uvValues[i+5]=uv[4];uvValues[i+6]=uv[7];uvValues[i+7]=0;}
  const effects=material.userData.hbSpriteEffects,u=material.userData.hbNativeProjectile?material.uniforms:null;if(u){const r=u.uvRect.value;uvValues[0]=r.z;uvValues[1]=0;uvValues[2]=r.x;uvValues[3]=0;uvValues[4]=0;uvValues[5]=r.w;uvValues[6]=r.y;uvValues[7]=0;}
  const flash=Math.min(1,Math.max(0,effects?.hbSpriteFlash.value||0)),sourceColor=material.color;let c0,c1,c2;
  if(!sourceColor||sourceColor.constructor===THREE.Color&&sourceColor.clone===THREE.Color.prototype.clone){const r=sourceColor?sourceColor.r:1,g=sourceColor?sourceColor.g:1,b=sourceColor?sourceColor.b:1;c0=r+(1-r)*flash;c1=g+(1-g)*flash;c2=b+(1-b)*flash;}
  else{const c=sourceColor.clone().lerp(white,flash).toArray();c0=c[0];c1=c[1];c2=c[2];}
  put4(o,'color',c0,c1,c2,material.opacity,wi);
  const emission=effects?.hbSpriteEmission.value||0,e=material.emissive;
  put4(o,'emissive',(e?e.r:0)+c0*emission,(e?e.g:0)+c1*emission,(e?e.b:0)+c2*emission,material.emissiveIntensity??1,w);
  put(o,'lightmapIntensity',material.lightMapIntensity??1,w);put(o,'lightmapReflectionMix',material.userData?.hbProbeLightmapMixing===true,w);
  put(o,'roughness',material.roughness??(material.isMeshPhongMaterial?Math.sqrt(2/((material.shininess??30)+2)):1),w);put(o,'metalness',material.metalness??0,w);put(o,'alphaCutoff',material.alphaTest||0,w);
  put4(o,'physical',material.clearcoat||0,material.clearcoatRoughness??.1,material.ior??1.5,material.dispersion||0,w);
  put4(o,'volume',material.transmission||0,material.thickness||0,0,0,w);
  const at=material.attenuationColor;put4(o,'absorption',at?at.r:1,at?at.g:1,at?at.b:1,Number.isFinite(material.attenuationDistance)?material.attenuationDistance:0,w);
  const sc=material.sheenColor;put4(o,'sheenColor',sc?sc.r:1,sc?sc.g:1,sc?sc.b:1,material.sheenRoughness??.5,w);
  put4(o,'lobes',material.sheen||0,material.anisotropy||0,material.anisotropyRotation||0,material.iridescence||0,w);
  put4(o,'film',material.iridescenceIOR??1.3,material.iridescenceThicknessRange?.[1]??400,material.specularIntensity??1,0,w);
  const sp=material.specularColor;put4(o,'specular',sp?sp.r:1,sp?sp.g:1,sp?sp.b:1,0,w);
  put(o,'unlit',!material.isMeshStandardMaterial,w);put(o,'toneMapped',material.toneMapped,w);put(o,'depthTest',material.depthTest,w);put(o,'depthWrite',material.depthWrite,w);put(o,'doubleSided',material.side===THREE.DoubleSide,w);put(o,'backSide',material.side===THREE.BackSide,w);put(o,'vertexColors',material.vertexColors,w);put(o,'blend',material.blending===THREE.AdditiveBlending?1:material.transparent?0:2,w);
  let list=o.uvX;if(!list){o.uvX=list=[];w.changed=true;}for(let slot=0,i=0;slot<6;slot++,i+=8)put4(list,slot,uvValues[i],uvValues[i+1],uvValues[i+2],uvValues[i+3],wi);
  list=o.uvY;if(!list){o.uvY=list=[];w.changed=true;}for(let slot=0,i=4;slot<6;slot++,i+=8)put4(list,slot,uvValues[i],uvValues[i+1],uvValues[i+2],uvValues[i+3],wi);
  const ns=material.normalScale;if(ns){const t=o.normalScale;if(!t||t.length!==2){o.normalScale=[ns.x,ns.y];w.changed=true;}else if(t[0]!==ns.x||t[1]!==ns.y){t[0]=ns.x;t[1]=ns.y;w.changed=true;}}else putList(o,'normalScale',[1,1],w);
  if(u)put4(o,'shotShape',u.size.value*u.shape.value.x,u.size.value*u.shape.value.y,u.planeXZ.value?1:0,0,w);else put4(o,'shotShape',1,1,0,0,w);
  return o;
}
// ponytail: one shadow-size scale per process (quality preset of the last scene applied); per-renderer if several scenes need different presets.
let qualityShadowScale=1;
export async function createNativeSceneRenderer(canvas,onError=()=>{},platform={}){
  const bridge=platform.bridge||globalThis.window?.chrome?.webview;if(!bridge)throw Error('DirectX 실행 파일에서 열어 주세요.');
  const pending=new Map();let sequence=0,disposed=false,ratio=1,width=canvas.clientWidth||1,height=canvas.clientHeight||1;
  // Render scale (screen percentage): ratio = baseRatio*renderScale sizes every internal target; the window output keeps baseRatio
  // and the D3D12 bridge upscales. Dynamic resolution moves renderScale between min and scale from the GPU frame time.
  // Display gamma/brightness/HDR request (null = defaults).
  let displaySettings=null;
  // Quality preset (Unreal scalability): 0 low .. 3 epic. Caps the render scale and trims costly post effects.
  let quality=3,playerSettings=null,sceneQuality='epic',sceneDisplay={},sceneResolution={};
  let baseRatio=1,renderScale=1,outputSize=[width,height],windowSize=[width,height],stereoSize=null,resolution={scale:1,dynamic:false,min:.5,targetMs:0,sharpness:.4},sceneLevel=3,gameAdaptive=null,qualityChoice=null;const adaptive=new AdaptiveQuality();
  const viewport=new THREE.Vector4(0,0,width,height),scissor=viewport.clone(),clearColor=new THREE.Color(0);let scissorTest=false,clearAlpha=1,explicitClear=null;
  const surface=platform.surface;
  const receive=event=>{const m=event.data;if(m?.channel!=='hb.render'||m.surface!==surface)return;const r=pending.get(m.id);if(!r)return;pending.delete(m.id);clearTimeout(r.timer);m.ok?r.resolve(m.value):r.reject(Error(m.error));};bridge.addEventListener('message',receive);
  function send(op,data,serializedData,buffers){if(disposed)return Promise.reject(Error('DirectX 렌더러가 닫혔어요.'));const id=++sequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('DirectX 응답 시간이 초과됐어요: '+op));},op==='init'?120000:15000);pending.set(id,{resolve,reject,timer});try{const message={channel:'hb.render',id,op,surface};if(buffers?.length&&typeof bridge.postBinaryMessage==='function')bridge.postBinaryMessage(JSON.stringify(message).slice(0,-1)+',"data":'+serializedData+'}',buffers);else if(serializedData!==undefined&&typeof bridge.postSerializedMessage==='function')bridge.postSerializedMessage(JSON.stringify(message).slice(0,-1)+',"data":'+serializedData+'}');else bridge.postMessage({...message,data});}catch(error){pending.delete(id);clearTimeout(timer);reject(error);}});}
  // Embedded: the host window's swap chain sits behind a transparent WebView, so the frame covers the whole client area
  // and the canvas becomes a viewport rectangle inside it. Outside the canvas the surface is cleared to platform.outsideColor (sRGB).
  function embed(data){
    const rect=canvas.getBoundingClientRect(),dpr=globalThis.devicePixelRatio||1,w=Math.max(1,Math.round(globalThis.innerWidth*dpr)),h=Math.max(1,Math.round(globalThis.innerHeight*dpr)),x=Math.round(rect.left*dpr),y=Math.round(rect.top*dpr);
    const shift=r=>r&&[r[0]+x,r[1]+y,r[2],r[3]];data.width=w;data.height=h;data.viewport=shift(data.viewport);if(data.scissor)data.scissor=shift(data.scissor);else data.scissor=[x,y,canvas.width,canvas.height];
    if(data.clear){if(!data.viewportClear)data.viewportClear=[...new THREE.Color(data.clear[0],data.clear[1],data.clear[2]).convertSRGBToLinear().toArray(),data.clear[3]];data.clear=[...(platform.outsideColor||[0,0,0]),1];}
  }
  let capabilities;try{capabilities=await send('init',{width:Math.max(1,width),height:Math.max(1,height),asyncShaderPreparation:true,asyncD3D12:true,backend:platform.graphicsAPI||'d3d11'});}catch(error){bridge.removeEventListener('message',receive);throw error;}
  const binaryUploads=capabilities.binaryResourceUpload===1&&typeof bridge.postBinaryMessage==='function',uploadBytes=binaryUploads?bytes=>new NativeUploadBytes(bytes):rgbaBase64;
  if(!surface)globalThis.document?.documentElement?.classList.add('native-scene');
  // Node-graph effects (effect-rendering.js): commands for the next frame and what the GPU last said about each effect.
  const effectCommands=[];let effectStats={};
  // Baked crowds (crowd-rendering.js): their buffers for the next frame; they never count as a change of the scene around them.
  const crowdCommands=[];let crowdStats=null;
  const particleCommands=[],nativeParticles=new Set(),offscreenResources=[],offscreenPasses=[],offscreenUsed={meshes:new Set(),textures:new Set()},maskPassCache=new Map(),probeCache=new Map(),probeCandidateIndex=new ProbeCandidateIndex(),shadowCache=new NativeShadowCache();let renderTarget=null,globalProbeStamp=null;const particlePreparation=createNativeParticlePreparation(send,{isDisposed:()=>disposed,onState:packet=>{renderer.hbPathPreparation=updateNativePathPreparation(renderer.hbPathPreparation,packet);}});
  // Retained draws go into the packet without a copy: a frame packet is serialized when sent (or at encode for capture
  // views), and render() refuses to encode again while the previous frame job is pending, so no later write reaches it.
  // Draw id strings are reused per node (a rebuilt string is rehashed on every Map lookup).
  const retainTracker={changed:false},instanceTracker={changed:false},materialTracker={changed:false},materialInstanceTracker={changed:false},drawIds=new WeakMap();let materialSamples=0;
  // Sprite batching (2D): consecutive sorted sprites with identical non-instance draw values become one instanced draw.
  // Per instance: world, normal, colour (material colour incl. opacity) and the map's UV rows; the batch draw keeps an
  // identity world/normal, white colour and identity UV rows. renderer.hbSpriteBatching=false turns it off.
  const spriteCandidates=new Map(),batchedSprites=new Set(),spriteInstances=new Map(),spriteStateKeys=new Map(),identity16=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],SPRITE_STRIDE=44;
  function batchableSpriteUV(d){const x=d.material.uvX,y=d.material.uvY;for(let k=1;k<6;k++)if(d.maps[k]){const a=x[k],b=x[0],c=y[k],e=y[0];if(a[0]!==b[0]||a[1]!==b[1]||a[2]!==b[2]||c[0]!==e[0]||c[1]!==e[1]||c[2]!==e[2])return false;}return true;}
  // Geometry part of the batch key: an unmodified built-in parametric geometry is identified by type and parameters (the
  // batch draws the first member's identical mesh); anything else must be the same geometry object.
  function batchGeometryKey(g){const dense=denseOf(g);if(dense&&!dense.place)return 'dense:'+dense.id;if(g.type!=='BufferGeometry'&&g.parameters&&!g.index?.version&&!Object.keys(g.morphAttributes).length){let fresh=true;for(const name in g.attributes){const a=g.attributes[name];if((a.isInterleavedBufferAttribute?a.data.version:a.version)!==0){fresh=false;break;}}if(fresh)return [g.type,g.parameters];}return g.uuid;}
  // Batch state key: draws equal in every value except id, world, normal, mesh and material colour/UV rows (and of the
  // same batch geometry) share a key. A new state is compared value by value (no string building) with the known states
  // of its bucket (part range and first map), the last match first; a state matching none gets a new key.
  const sameStateValue=(a,b)=>{if(a===b)return true;if(typeof a!=='object'||typeof b!=='object'||a===null||b===null)return false;if(Array.isArray(a)){if(!Array.isArray(b)||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(!sameStateValue(a[i],b[i]))return false;return true;}if(Array.isArray(b))return false;for(const k in a)if(!sameStateValue(a[k],b[k]))return false;for(const k in b)if(!(k in a)&&b[k]!==undefined)return false;return true;};
  const skipDraw={id:1,world:1,normal:1,mesh:1,material:1},skipMaterial={color:1,uvX:1,uvY:1};
  const sameStateExcept=(a,b,skip)=>{for(const k in a)if(skip[k]!==1&&!sameStateValue(a[k],b[k]))return false;for(const k in b)if(skip[k]!==1&&!(k in a)&&b[k]!==undefined)return false;return true;};
  let stateKeySerial=0;
  function spriteStateKey(c){const entry=c.entry;if(entry.stateKey!=null)return entry.stateKey;const d=entry.draw,geometry=batchGeometryKey(c.geometry),bucketKey=d.first+'|'+d.count+'|'+(d.maps[0]||'');let bucket=spriteStateKeys.get(bucketKey);if(!bucket){if(spriteStateKeys.size>4096)spriteStateKeys.clear();spriteStateKeys.set(bucketKey,bucket={last:null,states:[]});}
   const same=t=>sameStateValue(t.geometry,geometry)&&sameStateExcept(d,t.draw,skipDraw)&&sameStateExcept(d.material,t.draw.material,skipMaterial);
   let state=bucket.last&&same(bucket.last)?bucket.last:null;if(!state)for(const t of bucket.states)if(t!==bucket.last&&same(t)){state=t;break;}
   if(!state){if(bucket.states.length>=256)bucket.states.shift();bucket.states.push(state={draw:copyData(d),geometry:copyData(geometry),key:++stateKeySerial});}
   bucket.last=state;return entry.stateKey=state.key;}
  function emitSpriteBatch(run,resources,used,items){
    const first=run[0],batchId='sprites:'+first.item.id,instId=batchId+':instances',n=run.length;let cache=spriteInstances.get(instId);
    if(!cache||cache.values.length<n*SPRITE_STRIDE){cache={values:new Float64Array(2**Math.ceil(Math.log2(n))*SPRITE_STRIDE),count:-1};spriteInstances.set(instId,cache);}
    const v=cache.values;let changed=cache.count!==n;
    // Compare-on-write per instance row (inline: this runs for every visible batched draw each frame).
    for(let i=0;i<n;i++){const d=run[i].c.entry.draw,m=d.material,o=i*SPRITE_STRIDE,w=d.world,nm=d.normal,c=m.color,x=m.uvX[0],y=m.uvY[0];let same=true;
     for(let k=0;k<16;k++)if(v[o+k]!==w[k]||v[o+16+k]!==nm[k]){same=false;break;}
     if(same)for(let k=0;k<4;k++)if(v[o+32+k]!==c[k]){same=false;break;}
     if(same)for(let k=0;k<3;k++)if(v[o+36+k]!==x[k]||v[o+40+k]!==y[k]){same=false;break;}
     if(same&&v[o+39]===0&&v[o+43]===0)continue;changed=true;
     for(let k=0;k<16;k++){v[o+k]=w[k];v[o+16+k]=nm[k];}for(let k=0;k<4;k++)v[o+32+k]=c[k];for(let k=0;k<3;k++){v[o+36+k]=x[k];v[o+40+k]=y[k];}v[o+39]=0;v[o+43]=0;}
    if(changed){cache.count=n;resources.push({kind:'instances',id:instId,capacity:cache.values.length/SPRITE_STRIDE,uv:true,...(denseOf(first.c.geometry)?{rows:true}:{}),bytes:uploadBytes(new Uint8Array(v.buffer,0,n*SPRITE_STRIDE*8).slice())});}
    cache.used=true;used.instances.add(instId);
    const draw=copyData(first.c.entry.draw);draw.id=batchId;draw.world=identity16.slice();draw.normal=identity16.slice();draw.material.color=[1,1,1,1];draw.material.uvX=draw.material.uvX.map(()=>[1,0,0,0]);draw.material.uvY=draw.material.uvY.map(()=>[0,1,0,0]);draw.instances=instId;if(draw.ray)draw.ray=0;// the members already are in the ray scene
    const stamp=drawHistory.stamp(batchId,draw);if(previous.get(batchId)!==stamp){batchUpdates.push(draw);previous.set(batchId,stamp);}batchSeen.add(batchId);items.push({...first.item,id:batchId});
  }
  // Main-pass order after sorting: opaque items group same-key candidates within one (phase, renderOrder) block at the
  // first member's place; transparent and transmissive items only merge sorted neighbours (their order is visible).
  let batchUpdates=null,batchSeen=null;
  function emitSpriteDraws(items,updates,seen,resources,used){
    batchUpdates=updates;batchSeen=seen;const list=items.splice(0),phase=item=>item.transmissive?1:item.transparent?2:0;
    const emit=run=>{if(run.length>1)emitSpriteBatch(run,resources,used,items);else items.push(run[0].item);};
    for(let start=0;start<list.length;){
      let end=start+1;while(end<list.length&&phase(list[end])===phase(list[start])&&(phase(list[start])!==0||list[end].order===list[start].order))end++;
      if(phase(list[start])===0){const groups=new Map(),rows=[];for(let i=start;i<end;i++){const item=list[i],c=spriteCandidates.get(item.id);if(!c){rows.push({item});continue;}const key=spriteStateKey(c);let group=groups.get(key);if(!group){groups.set(key,group=[]);rows.push({group});}group.push({item,c,key});}
       for(const row of rows)if(row.item)items.push(row.item);else emit(row.group);}
      else{let run=[];for(let i=start;i<end;i++){const item=list[i],c=spriteCandidates.get(item.id);if(!c){if(run.length){emit(run);run=[];}items.push(item);continue;}const key=spriteStateKey(c);if(run.length&&run[0].key!==key){emit(run);run=[];}run.push({item,c,key});}if(run.length)emit(run);}
      start=end;
    }
    spriteCandidates.clear();
  }
  function releaseSpriteInstances(){for(const [id,cache] of spriteInstances){if(cache.used){cache.used=false;continue;}spriteInstances.delete(id);released.instances.add(id);}}let retainSerial=0,probeEpoch=0,lastProbeKey=null;
  const linePool=new NativeLinePool(),pointPool=new NativePointPool(),occlusion=new SoftwareOcclusion(),geometries=new Map(),textures=new Map(),programs=new Map(),instances=new Map(),deformations=new Map(),previous=new Map(),spriteGeometry=new THREE.PlaneGeometry(1,1),normalMatrix=new THREE.Matrix4(),at=new THREE.Vector3(),cameraAt=new THREE.Vector3(),cameraBack=new THREE.Vector3(),lightAt=new THREE.Vector3(),targetAt=new THREE.Vector3(),frustum=new THREE.Frustum(),projectionView=new THREE.Matrix4();
  // staticDrawEpoch: host draws are reset with the scene, so cached static group draws of an older epoch are invalid.
  const defaultDrawHistory=new NativeDrawHistory();let staticDrawEpoch=0,drawHistory=defaultDrawHistory,captureViews=null,activeView=null;const cameraContexts=new Map();
  const cameraKeys=['hbScreenState','hbScreenSettings','hbScreenArea','hbPathState','hbGeometryWorld','hbFilterKey','hbPostCamera','hbPostScene','hbPostTime'];
  // Camera views share draw records: a draw leaves the host only when no view of the frame saw it, decided by the last
  // view (removing per view made every view re-upload the others' draws, and Direct3D12 lost earlier views' draws).
  function removedDraws(seen){if(!activeView)return [...previous.keys()].filter(id=>!seen.has(id));const all=captureViews.seen??=new Set();for(const id of seen)all.add(id);return activeView.index===activeView.count-1?[...previous.keys()].filter(id=>!all.has(id)):[];}
  function useCameraContext(id,fn){let state=cameraContexts.get(id);if(!state)cameraContexts.set(id,state={history:new NativeDrawHistory()});const saved=cameraKeys.map(key=>renderer[key]),history=drawHistory;for(const key of cameraKeys)renderer[key]=state[key];drawHistory=state.history;try{return fn();}finally{for(const key of cameraKeys)state[key]=renderer[key];cameraKeys.forEach((key,index)=>renderer[key]=saved[index]);drawHistory=history;}}
  function pruneCameraContexts(ids){for(const [id,state] of cameraContexts)if(!ids.includes(id)){state.hbScreenState?.reset();state.hbPathState?.reset();state.hbGeometryWorld?.dispose();cameraContexts.delete(id);}}
  // Screen fracture state from the game (state.screenFracture): {id>0, phase capture|animate, time, duration}; anything else is off.
  let screenFracture=null;
  let frameJob=null,oldOrder='',oldLights='',oldShadows='',oldCasters='',lastUpdateCount=0,lastTransformCount=0,stats={calls:0,meshes:0,textures:0,uploads:0,captures:0,presents:0};
  const uploadTotals={packets:0,bytes:0,maxPacketBytes:0};
  const sharedTextureGroups=new Map(),subscriptions=new Set(),released={meshes:new Set(),textures:new Set(),programs:new Set(),instances:new Set(),deformations:new Set()};
  let tracked=new WeakMap(),disposeJob=null;
  function subscribeDisposal(resource,release){const ref=new WeakRef(resource),record={ref,listener:null};record.listener=event=>{const target=event.target||ref.deref();target?.removeEventListener('dispose',record.listener);subscriptions.delete(record);release(target);};subscriptions.add(record);resource.addEventListener('dispose',record.listener);}
  function clearDisposalSubscriptions(){for(const record of subscriptions)record.ref.deref()?.removeEventListener('dispose',record.listener);subscriptions.clear();tracked=new WeakMap();}
  const attributes=new WeakMap();let nextAttribute=0;const attributeId=a=>{if(!a)return 0;if(!attributes.has(a))attributes.set(a,++nextAttribute);return attributes.get(a);};
  function track(resource,kind,id,cache){let entries=tracked.get(resource);if(!entries){entries=new Set();tracked.set(resource,entries);}const key=kind+':'+id;if(entries.has(key))return;entries.add(key);subscribeDisposal(resource,target=>{tracked.get(target)?.delete(key);cache.delete(id);maskPassCache.delete(id);released[kind].add(id);});}
  const info={autoReset:false,memory:{geometries:0,textures:0},render:{calls:0,triangles:0,points:0,lines:0},reset(){this.render.calls=this.render.triangles=0;}};
  // Unchanged geometry (same index/attribute objects and versions) skips the JSON stamp entirely.
  const geometryVersions=new WeakMap();
  // Same comparison as geometryVersionKey(...).every(===) without building the key array on every draw.
  function sameGeometryVersion(known,geometry){let i=0;if(known[i++]!==geometry.index||known[i++]!==geometry.index?.version)return false;for(const name in geometry.attributes){const a=geometry.attributes[name];if(known[i++]!==name||known[i++]!==a||known[i++]!==(a.isInterleavedBufferAttribute?a.data.version:a.version)||known[i++]!==a.usage)return false;}return i===known.length;}
  function geometryVersionKey(geometry){const out=[geometry.index,geometry.index?.version];for(const name in geometry.attributes){const a=geometry.attributes[name];out.push(name,a,a.isInterleavedBufferAttribute?a.data.version:a.version,a.usage);}return out;}
  // Dense meshes: one cluster file per content on the host, shared by every geometry that names it. A lightmapped copy
  // only has its own second UV set.
  const denseGroups=new Map();
  function denseResource(geometry,dense,resources){
    const base='dense:'+dense.id;let group=denseGroups.get(base);if(!group)denseGroups.set(base,group=new Set());
    if(!group.has(geometry)){group.add(geometry);subscribeDisposal(geometry,target=>{group.delete(target);if(!group.size&&denseGroups.get(base)===group){denseGroups.delete(base);geometries.delete(base);released.meshes.add(base);}});}
    if(!geometries.has(base)){released.meshes.delete(base);if(dense.file)resources.push({kind:'denseMesh',id:base,file:dense.file,skip:dense.skip});
      else for(let offset=0;offset<dense.bytes.length;offset+=48*1024*1024)resources.push({kind:'denseMesh',id:base,offset,total:dense.bytes.length,skip:dense.skip,bytes:uploadBytes(dense.bytes.subarray(offset,offset+48*1024*1024))});geometries.set(base,'dense');}
    if(!dense.place)return base;track(geometry,'meshes',geometry.uuid,geometries);if(!geometries.has(geometry.uuid)){resources.push({kind:'denseLightmap',id:geometry.uuid,source:base,place:dense.place});geometries.set(geometry.uuid,'dense');}return geometry.uuid;
  }
  const denseOf=geometry=>capabilities.denseMesh===1&&renderer.hbDenseMeshes!==false?geometry.userData.hbDense:undefined;
  function geometryResource(geometry,resources,plain=false){
    const dense=!plain&&denseOf(geometry);if(dense)return denseResource(geometry,dense,resources);
    const known=geometryVersions.get(geometry);
    if(known&&sameGeometryVersion(known,geometry)&&geometries.has(geometry.uuid))return geometry.uuid;
    const versions=geometryVersionKey(geometry);
    track(geometry,'meshes',geometry.uuid,geometries);
    const stamp=geometryStreamStamp(geometry,attributeId,capabilities?.dynamicMesh),previous=geometries.get(geometry.uuid);
    if(previous?.signature!==stamp.signature){if(stamp.dynamic&&previous?.layout===stamp.layout){resources.push({kind:'meshVertices',id:geometry.uuid,vertexBytes:uploadBytes(new Uint8Array(packedDynamicVertices(geometry).buffer))});geometries.set(geometry.uuid,stamp);}else{resources.push({kind:'mesh',id:geometry.uuid,...packedGeometry(geometry,uploadBytes),...(stamp.dynamic?{dynamic:true}:{})});geometries.set(geometry.uuid,stamp);}}geometryVersions.set(geometry,versions);return geometry.uuid;
  }
  function instanceResource(node,resources,objectMotion){
    const owner=node.isInstancedMesh?node:node.geometry,id=owner.uuid,u=node.material?.userData.hbNativeProjectile?node.material.uniforms:null,signature=JSON.stringify([rayKeep,node.count,node.geometry.instanceCount,node.instanceMatrix?.version,node.instanceColor?.version,node.geometry.attributes.shotPosition?.version,node.instanceMatrix?.count,node.geometry.attributes.shotPosition?.count,objectMotion?.pose?.instances,u?.size?.value,u?.shape?.value.toArray(),u?.planeXZ?.value]);track(owner,'instances',id,instances);if(node.isInstancedMesh)track(node.geometry,'instances',id,instances);
    if(instances.get(id)!==signature){resources.push({kind:'instances',id,...(rayKeep?{rayRows:true}:{}),...(denseOf(node.geometry)?{rows:true}:{}),...packedInstances(node),...(objectMotion?.pose?.instances?{previousMatrices:objectMotion.pose.instances}:{})});instances.set(id,signature);}return id;
  }
  function deformationResource(node,resources,poses,objectMotion){
    const id=node.uuid,geometry=node.geometry,signature=JSON.stringify([geometry.uuid,node.skeleton?.bones.length,geometry.morphTargetsRelative,...['position','normal','color','skinIndex','skinWeight'].map(k=>[k,attributeId(geometry.attributes[k]),geometry.attributes[k]?.isInterleavedBufferAttribute?geometry.attributes[k].data.version:geometry.attributes[k]?.version]),...Object.entries(geometry.morphAttributes).map(([k,a])=>[k,...a.map(v=>[attributeId(v),v.isInterleavedBufferAttribute?v.data.version:v.version])])]);
    track(node,'deformations',id,deformations);track(geometry,'deformations',id,deformations);let entry=deformations.get(id);
    if(entry?.signature!==signature){resources.push({kind:'deformation',id,...packedDeformation(node)});entry={signature,pose:null,previous:null};deformations.set(id,entry);}
const pose=packedPose(node),m=objectMotion?.pose,previous=m?Float32Array.from([...m.bones.flat(),...m.weights,...m.bindTranslation]):null;
    if(!entry.pose||!sameRow(entry.pose,pose.row)||!sameRow(entry.previous,previous)){poses.push({id,bones:pose.bones,weights:pose.weights,row:poseBytes(pose.row),...(previous?{previous:{bones:m.bones.length,weights:m.weights.length,row:poseBytes(previous)}}:{})});entry.pose=pose.row;entry.previous=previous;}return id;
  }
  function trackSharedTexture(resource,id){let group=sharedTextureGroups.get(id);if(!group){group=new Set();sharedTextureGroups.set(id,group);}if(group.has(resource))return;group.add(resource);subscribeDisposal(resource,target=>{group.delete(target);if(!group.size&&sharedTextureGroups.get(id)===group){sharedTextureGroups.delete(id);textures.delete(id);maskPassCache.delete(id);released.textures.add(id);}});}
  function textureResource(texture,resources,allowUV1=false){
    if(!texture)return '';if(texture.userData.hbNativeTarget)return targetResource(texture.userData.hbNativeTarget,resources);
    const source=nativeSpriteTextureSource(texture),key=source?spriteTextureUploadKey(texture,source.base):texture.uuid,version=source?source.revision:texture.version;if(source)trackSharedTexture(source.base,key);if(textures.get(key)!==version){
      if(!source)track(texture,'textures',key,textures);
      const regions=!source&&textures.has(key)?packedTextureRegionUpdates(texture,textures.get(key),uploadBytes):null;if(!regions||regions.patches.length)resources.push({id:key,...(regions||(textures.has(key)&&texture.userData.hbRayScene&&texture.updateRanges.length?packedRaySceneUpdates(texture,uploadBytes):packedTexture(texture,allowUV1,uploadBytes)))});textures.set(key,version);if(texture.userData.hbRayScene)texture.clearUpdateRanges();
    }return key;
  }
  function targetResource(target,resources){const id=target.texture.uuid,stamp='target:'+target.width+':'+target.height+':'+target.stencilBuffer;track(target,'textures',id,textures);if(textures.get(id)!==stamp){resources.push({kind:'target2d',id,width:target.width,height:target.height,stencil:target.stencilBuffer});textures.set(id,stamp);maskPassCache.delete(id);}return id;}
  function offscreen(scene,camera,clearOnly=false){
    if(frameJob)throw Error('DirectX 이전 프레임 전송이 진행 중이에요.');const target=renderTarget,id=targetResource(target,offscreenResources);offscreenUsed.textures.add(id);
    const v=target.viewport,s=target.scissor,pass={target:id,viewProjection:clipDepth.clone().multiply(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)).toArray(),viewport:[v.x,target.height-v.y-v.w,v.z,v.w],clear:clearOnly||renderer.autoClear,clearColor:[...clearColor.toArray(),clearAlpha],draws:[]};if(target.scissorTest)pass.scissor=[s.x,target.height-s.y-s.w,s.z,s.w];
    if(!clearOnly){scene.updateMatrixWorld();camera.updateWorldMatrix(true,false);pass.viewProjection=clipDepth.clone().multiply(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)).toArray();const nodes=[];scene.traverseVisible(n=>{if(n.isMesh&&visible(n)&&n.material.visible)nodes.push(n);});nodes.sort((a,b)=>a.renderOrder-b.renderOrder||a.uuid.localeCompare(b.uuid));for(const node of nodes){const draw=nativeOffscreenDraw(node,camera,(g,r)=>geometryResource(g,r,true),textureResource,offscreenResources);pass.draws.push(draw);offscreenUsed.meshes.add(draw.mesh);if(draw.map)offscreenUsed.textures.add(draw.map);}}
    const stamp=JSON.stringify(pass);if(renderer.autoClear&&!clearOnly&&offscreenResources.length===0&&maskPassCache.get(id)===stamp)return;if(renderer.autoClear)maskPassCache.set(id,stamp);offscreenPasses.push(pass);
  }
  // World bounding sphere exactly as Frustum.intersectsObject builds it (object.boundingSphere, else the geometry's).
  const worldSphere=new THREE.Sphere();
  function nodeWorldSphere(node){if(node.boundingSphere!==undefined){if(node.boundingSphere===null)node.computeBoundingSphere();worldSphere.copy(node.boundingSphere).applyMatrix4(node.matrixWorld);}else{const geometry=node.geometry;if(geometry.boundingSphere===null)geometry.computeBoundingSphere();worldSphere.copy(geometry.boundingSphere).applyMatrix4(node.matrixWorld);}if(node.userData.hbNature?.[1]>0)worldSphere.radius+=Math.min(worldSphere.radius,node.userData.hbNature[3]*node.matrixWorld.getMaxScaleOnAxis()*2);return worldSphere;}
  // traverseVisible with a subtree skip: same visit order; skip(node) is asked before visiting a visible node.
  // traverseVisible with a subtree skip: same visit order; skip(node) is asked before visiting a visible node.
  // marked(child) (optional) handles a child marked by a static cell this frame without a call per member.
  function traverseVisibleSkipping(node,callback,skip,leave,mark){if(node.visible===false||skip(node))return;callback(node);const children=node.children;for(let i=0;i<children.length;i++){const child=children[i];if(child.hbHostContainer===hostOwner&&hostActive)continue;const host=child.hbHost;if(host!==undefined&&hostActive&&host.owner===hostOwner&&hostKeep(child,host))continue;if(mark!==undefined&&child.hbCellMark===mark){if(child.visible!==false)skippedMarked(child);continue;}traverseVisibleSkipping(child,callback,skip,leave,mark);}leave?.(node);}
  let skippedMarked=null;
  // Host static sets (docs/HOST_SCENE_DESIGN.md stage 1). A clean static group whose draws are all opaque batch
  // candidates, unchanged for HOST_AGE encodes, moves into host sets keyed by batch state, render order and shadow casting:
  // its instance rows and bounding spheres go to the host once, the host culls them per frame and draws one instanced
  // draw per set, and the traversal skips the group with one property read. Any announced change, visibility, parent or
  // matrix flag change, leaving the scene, probes, verify mode or static skipping off moves the group back.
  // Upscaling modes: part of the output size the 3D scene renders at. Temporal needs one full-screen 3D camera on Direct3D 12.
  const upscaleRatios={quality:.67,balanced:.58,performance:.5};let gameUpscaling=null;
  const temporalBlocked=()=>globalThis.process?.env?.HB_TEMPORAL_UPSCALING==='0'?'HB_TEMPORAL_UPSCALING=0 설정으로 시간 업스케일을 껐어요.':capabilities?.backend!=='D3D12'?'Direct3D 12 그래픽이 아니라서 시간 업스케일을 쓸 수 없어요.':resolution.flat?'2D 레벨은 공간 업스케일로 그려요.':activeView||captureViews?'카메라 화면이 여러 개라 공간 업스케일로 그려요.':'';
  const temporalUpscaling=()=>!!upscaleRatios[resolution.mode]&&resolution.upscaler!=='spatial'&&renderScale<1&&!platform.embedded&&!temporalBlocked();
  // Hardware ray tracing (hbSetRayTracing). While on, off-screen draws stay on the host: mirrors and bounces see them.
  let sceneRays=null,levelRays={},gameRays=null,rayKeep=false,rayMaterialUpdates=[];const rayMaterialRows=new Map();const raysOn=()=>!!capabilities?.rayTracing?.supported&&!!sceneRays;
  const rayMaterialResource=(material,program,resources)=>{
    let packed;try{packed=packRayMaterial(material,renderer.hbTime||0,map=>{const id=textureResource(map,resources);if(!program.maps.includes(map))throw Error('texture not bound');return id;});}catch{return;}// textures still loading: hits use the plain colour
    packed.id=program.id;const text=JSON.stringify(packed);if(rayMaterialRows.get(program.id)===text)return;rayMaterialRows.set(program.id,text);rayMaterialUpdates.push(packed);};
  const rayMaskOf=(node,properties)=>node.userData.editorHelper||node.isSprite||node.userData.draw2d||properties.sky?0:1|(node.castShadow?2:0);
  const HOST_AGE=30,hostOwner={},hostSets=new Map(),hostGroups=new Map(),hostObjects=new WeakMap(),hostChanges=subscribeObjectChanges(),hostPending=new Map(),hostReleased=[],hostSets2D=new Map();let hostSeq2D=[],hostRuns2D=[],hostSeqDirty=false,hostSeqBlock=0;const hostToContain=[],hostContainers=new Map(),hostLoose=new Set(),HOST_CONTAINER_CHECK=4096;let hostMoving=false,hostContained=0;
  let hostActive=false,lastHostProbeKey='',hostSerial=0,hostEpoch=-1,hostFrame=0,hostBuildNode=null,hostForceLeft=0;const hostForce=new Set(),HOST_FORCE_BUDGET=4096;
  function hostDemote(group){const h=hostGroups.get(group);if(!h)return;hostGroups.delete(group);hostLoose.delete(group);group.hbHost=undefined;if(h.contained){hostContained++;renderer.hbHostContained=hostContained;}if(h.contained&&group.parent?.hbHostContainer===hostOwner&&h.parent){hostMoving=true;try{h.parent.add(group);}finally{hostMoving=false;}}for(const m of h.members){m.set.members.delete(m);m.set.dirty=true;m.set.removed=true;if(m.set.twoD)hostSeqDirty=true;}}
  // Host container (one per parent): 3D groups held by host sets move under it, so frame traversals see one child instead
  // of every held group. Anything else added to it goes to its parent; a group removed from it (destroyed or moved by
  // runtime code) leaves its sets. Its matrix update checks held groups (all of them up to HOST_CONTAINER_CHECK, then a
  // rotating window): a hidden group or one with a pending matrix update moves back; the rest run their own clean check.
  function hostContainer(parent){
   let c=hostContainers.get(parent);if(c&&c.parent===parent)return c;c=new THREE.Group();c.name='HBHostStatic';c.matrixAutoUpdate=false;c.hbHostContainer=hostOwner;let cursor=0;
   c.add=function(...objects){if(hostMoving)return THREE.Object3D.prototype.add.apply(this,objects);return (this.parent||parent).add(...objects);};
   c.remove=function(...objects){if(!hostMoving)for(const o of objects){const h=o.hbHost;if(h?.owner===hostOwner){h.contained=false;hostDemote(o);}}return THREE.Object3D.prototype.remove.apply(this,objects);};
   c.updateMatrixWorld=function(force){
    const p=this.parent?.matrixWorld.elements;if(p){this.matrixWorld.copy(this.parent.matrixWorld);}
    // One window per encode: further updates in the same frame (2D preparation, lighting, encode) skip it while the
    // parent stays the identity.
    const identity=!p||identityElements.every((v,i)=>p[i]===v);if(identity&&this.hbCheckedFrame===hostFrame)return;this.hbCheckedFrame=hostFrame;
    const children=this.children,n=children.length,count=Math.min(n,HOST_CONTAINER_CHECK),back=[];
    for(let k=0;k<count;k++){const child=children[(cursor+k)%n];if(!identity||child.visible===false||child.matrixWorldNeedsUpdate||child.hbHost?.owner!==hostOwner)back.push(child);else child.updateMatrixWorld(force);}
    cursor=n?(cursor+count)%n:0;for(const child of back){if(child.hbHost?.owner===hostOwner)hostDemote(child);else{hostMoving=true;try{(this.parent||parent).add(child);}finally{hostMoving=false;}}}
   };
   hostMoving=true;try{parent.add(c);}finally{hostMoving=false;}hostContainers.set(parent,c);return c;
  }
  // Moves this encode's promoted groups under their parents' containers at once: each parent's child list is compacted
  // in one pass (removing them one by one would shift a list of up to every group per removal).
  function hostContainPending(){
   if(!hostToContain.length)return;const byParent=new Map();for(const g of hostToContain.splice(0)){const h=g.hbHost;if(h?.owner!==hostOwner||g.parent!==h.parent)continue;let list=byParent.get(g.parent);if(!list)byParent.set(g.parent,list=new Set());list.add(g);}
   for(const [parent,moving] of byParent){const container=hostContainer(parent),children=parent.children;let n=0;for(let i=0;i<children.length;i++){const c=children[i];if(!moving.has(c))children[n++]=c;}children.length=n;
    for(const g of moving){g.parent=container;container.children.push(g);g.hbHost.contained=true;hostContained++;}renderer.hbHostContained=hostContained;}
  }
  function hostKeep(child,h){
   if(child.visible===false||child.matrixWorldNeedsUpdate||child.parent!==h.parent){hostDemote(child);return false;}
   const p=child.parent;if(p.hbIdentityFrame!==cellFrame){p.hbIdentityFrame=cellFrame;p.hbIdentity=identityWorld(p);}if(!p.hbIdentity){hostDemote(child);return false;}
   h.seen=hostFrame;return true;
  }
  function hostReset(){hostBorn=-1;for(const group of [...hostGroups.keys()])hostDemote(group);for(const group of hostGroups.keys())group.hbHost=undefined;hostLoose.clear();hostGroups.clear();hostSets.clear();hostSets2D.clear();hostSeq2D=[];hostRuns2D=[];hostSeqDirty=false;hostPending.clear();hostReleased.length=0;}
  // Objects unchanged since this renderer's first encode (all revisions not newer than hostBorn) need no waiting; later
  // changed ones wait HOST_AGE encodes with the same revisions.
  // HOST_AGE_MS: during slow (loading) frames the wait is also over after this much real time.
  const HOST_AGE_MS=500;let hostBorn=-1;const hostBornClean=(t,c)=>hostBorn>=0&&t<=hostBorn&&c<=hostBorn,hostAged=(r,t,c)=>hostBornClean(t,c)||hostFrame-r.hostSince>=HOST_AGE||performance.now()-r.hostSinceAt>=HOST_AGE_MS;
  // A visited clean group (its capture holds every draw id) waits HOST_AGE encodes with the same revisions.
  function hostConsider(group,capture){const r=capture.record,rev=objectRevision(r.object),t=rev?rev.transform:0,c=rev?rev.components:0;if(r.hostT!==t||r.hostC!==c){r.hostT=t;r.hostC=c;r.hostSince=hostFrame;r.hostSinceAt=performance.now();if(!hostBornClean(t,c)){hostPending.delete(group);return;}}if(!hostAged(r,t,c)||!capture.ids.length)return;const p=hostPending.get(group);if(p){p.ids=capture.ids;p.seen=hostFrame;}else hostPending.set(group,{group,record:r,ids:capture.ids,since:hostFrame,seen:hostFrame});}
  // withBoxes: probe AABBs are needed only with reflection probes (a probe change moves every group back, and a set without
  // a box is drawn whole in probe faces).
  function hostPromote({group,record,ids},promoted,withBoxes=true){
   const members=[];for(const id of ids){const c=spriteCandidates.get(id);if(!c||!c.node.parent)return;members.push(c);}
   // 2D: transparent sprites (no 3D shadow casting) go into ordered 2D sets; other groups must be opaque 3D meshes.
   const twoD=members.every(c=>c.node.userData.draw2d&&c.transparent&&!c.node.castShadow);if(!twoD&&members.some(c=>c.transparent||c.entry.twoD||c.node.userData.draw2d))return;
   const h={owner:hostOwner,parent:group.parent,members:[],seen:hostFrame,twoD};
   if(twoD){for(const c of members){const node=c.node,key=spriteStateKey(c);let set=hostSets2D.get(key);if(!set)hostSets2D.set(key,set={id:'host2d:'+(++hostSerial),twoD:true,members:new Set(),order:[],dirty:true,version:0,template:null,stamp:'',receives:false,source:null});
     const d=c.entry.draw,m=d.material,row=new Float32Array(44),sphere=nodeWorldSphere(node);row.set(d.world,0);row.set(d.normal,16);row.set(m.color,32);row.set(m.uvX[0].slice(0,3),36);row.set(m.uvY[0].slice(0,3),40);
     const member={set,row,sphere:[sphere.center.x,sphere.center.y,sphere.center.z,sphere.radius],box:null,node,group,receives:c.receives,twoD:true,index:-1};set.source??=copyData(d);set.members.add(member);set.dirty=true;h.members.push(member);}
    // 2D groups also move into the container: 2D preparation sorts the group list (not scene children), so order is kept.
    hostSeqDirty=true;hostGroups.set(group,h);group.hbHost=h;hostObjects.set(record.object,group);record.drawCache=null;for(const id of ids)promoted.add(id);if(group.parent===h.parent&&h.parent)hostToContain.push(group);else hostLoose.add(group);return;}
   for(const c of members){const node=c.node,key=spriteStateKey(c)+'|'+node.renderOrder+'|'+(node.castShadow?1:0);let set=hostSets.get(key);if(!set)hostSets.set(key,set={id:'host:'+(++hostSerial),members:new Set(),dirty:true,version:0,order:node.renderOrder,casts:!!node.castShadow,receives:false,template:null,stamp:'',source:null});
    const d=c.entry.draw,m=d.material,row=new Float32Array(44),sphere=nodeWorldSphere(node);row.set(d.world,0);row.set(d.normal,16);row.set(m.color,32);row.set(m.uvX[0].slice(0,3),36);row.set(m.uvY[0].slice(0,3),40);
    const box=withBoxes?reflectionProbeMeshBounds(node,new THREE.Box3()):null,member={set,row,sphere:[sphere.center.x,sphere.center.y,sphere.center.z,sphere.radius],box:box?box.clone():null,receives:c.receives};set.source??=copyData(d);set.members.add(member);set.dirty=true;h.members.push(member);}
   hostGroups.set(group,h);group.hbHost=h;hostObjects.set(record.object,group);record.drawCache=null;for(const id of ids)promoted.add(id);
   if(group.parent===h.parent&&h.parent)hostToContain.push(group);else hostLoose.add(group);
  }
  // Sends changed sets (rows and spheres as bytes), releases empty ones, and adds every set to this frame's draw lists.
  function hostEmit(items,updates,seen,resources,used,shadowRecords,probeDraws){let globalProbes=false;const probeEntries=[];
   for(const [key,set] of hostSets){
    if(!set.members.size){hostSets.delete(key);if(set.sent)hostReleased.push(set.id);continue;}
    // Only additions since the last send: append the new rows (members keep insertion order).
    if(set.dirty&&set.sent&&!set.removed&&set.members.size>set.sentCount){const list=[];let k=0;for(const m of set.members)if(k++>=set.sentCount)list.push(m);const rows=new Float32Array(list.length*44),spheres=new Float32Array(list.length*4);
     for(let i=0;i<list.length;i++){rows.set(list[i].row,i*44);spheres.set(list[i].sphere,i*4);set.receives||=list[i].receives;if(set.box&&list[i].box)set.box.union(list[i].box);else set.box=null;}
     resources.push({kind:'cullSetAppend',id:set.id,rows:uploadBytes(new Uint8Array(rows.buffer)),spheres:uploadBytes(new Uint8Array(spheres.buffer))});set.sentCount=set.members.size;set.version++;set.dirty=false;set.stamp=drawHistory.stamp(set.id,set.template)+':'+set.version;updates.push(set.template);previous.set(set.id,set.stamp);}
    if(set.dirty){const list=[...set.members],rows=new Float32Array(list.length*44),spheres=new Float32Array(list.length*4);let receives=false;set.box=new THREE.Box3();for(let i=0;i<list.length;i++){rows.set(list[i].row,i*44);spheres.set(list[i].sphere,i*4);receives||=list[i].receives;if(set.box&&list[i].box)set.box.union(list[i].box);else set.box=null;}
     resources.push({kind:'cullSet',id:set.id,rows:uploadBytes(new Uint8Array(rows.buffer)),spheres:uploadBytes(new Uint8Array(spheres.buffer))});
     const draw=copyData(set.source);draw.id=set.id;draw.world=identity16.slice();draw.normal=identity16.slice();draw.material.color=[1,1,1,1];draw.material.uvX=draw.material.uvX.map(()=>[1,0,0,0]);draw.material.uvY=draw.material.uvY.map(()=>[0,1,0,0]);delete draw.instances;draw.cullSet=set.id;
     set.template=draw;set.receives=receives;set.version++;set.dirty=false;set.sent=true;set.removed=false;set.sentCount=list.length;set.stamp=drawHistory.stamp(set.id,draw)+':'+set.version;updates.push(draw);previous.set(set.id,set.stamp);}
    const draw=set.template;seen.add(set.id);used.meshes.add(draw.mesh);if(draw.rayMesh)used.meshes.add(draw.rayMesh);for(const id of draw.maps)if(id)used.textures.add(id);if(draw.lightmap)used.textures.add(draw.lightmap);
    if(set.casts&&shadowRecords.length){shadowCache.draw(set.id,draw,set.stamp,false);for(const record of shadowRecords)record.casters.push(set.id);}
    items.push({id:set.id,order:set.order,transparent:false,transmissive:false,depth:-1e30});globalProbes||=!!draw.globalProbes;
    // Probe captures draw every row of a set whose member union box meets the face (rows outside are clipped).
    if(probeDraws)probeEntries.push({id:set.id,set,sky:false,deformed:false,node:null});
   }
   if(probeEntries.length)probeDraws.unshift(...probeEntries);return globalProbes;
  }
  // 2D sets keep their rows in render order. While the hosted sprites' renderOrder values (assigned by 2D sorting every
  // frame) stay increasing along the global hosted sequence, runs of consecutive members of one set are drawn as row
  // ranges; a non-hosted transparent item whose order falls inside a run splits it there, so the main pass keeps the
  // exact 2D order. A changed relative order rebuilds the sequence (and re-sends the affected sets).
  function hostEmit2D(items,updates,seen,resources,used){
   for(const [key,set] of hostSets2D)if(!set.members.size){hostSets2D.delete(key);hostSeqDirty=true;if(set.sent)hostReleased.push(set.id);}
   if(!hostSets2D.size){hostSeq2D=[];hostRuns2D=[];return;}
   // Members all held by the current 2D sort block keep their renderOrder while it lives (two-d-rendering.js): once the
   // sequence was found increasing for that block, the check is skipped until the block or the sequence changes.
   const blockToken=renderer.hbTwoDBlock||0;
   if(!hostSeqDirty&&!(blockToken&&blockToken===hostSeqBlock)){let last=-Infinity,inBlock=blockToken!==0;for(const m of hostSeq2D){const o=m.node.renderOrder;if(!(o>last)){hostSeqDirty=true;break;}last=o;if(inBlock&&m.group.hbBlock2D!==blockToken)inBlock=false;}hostSeqBlock=!hostSeqDirty&&inBlock?blockToken:0;}
   if(hostSeqDirty){
    hostSeqBlock=0;hostSeq2D=[];for(const set of hostSets2D.values())for(const m of set.members)hostSeq2D.push(m);hostSeq2D.sort((a,b)=>a.node.renderOrder-b.node.renderOrder);
    const orders=new Map();for(const m of hostSeq2D){let list=orders.get(m.set);if(!list)orders.set(m.set,list=[]);list.push(m);}
    for(const [set,list] of orders){if(list.length!==set.order.length||list.some((m,i)=>set.order[i]!==m))set.dirty=true;set.order=list;list.forEach((m,i)=>{m.index=i;});}
    hostRuns2D=[];for(const m of hostSeq2D){const run=hostRuns2D.at(-1);if(run&&run.set===m.set&&run.members.at(-1).index===m.index-1)run.members.push(m);else hostRuns2D.push({set:m.set,members:[m]});}
    hostSeqDirty=false;
   }
   const size=[canvas.width,canvas.height];
   for(const set of hostSets2D.values()){
    if(set.dirty){const list=set.order,rows=new Float32Array(list.length*44),spheres=new Float32Array(list.length*4);let receives=false;for(let i=0;i<list.length;i++){rows.set(list[i].row,i*44);spheres.set(list[i].sphere,i*4);receives||=list[i].receives;}
     resources.push({kind:'cullSet',id:set.id,rows:uploadBytes(new Uint8Array(rows.buffer)),spheres:uploadBytes(new Uint8Array(spheres.buffer))});
     const draw=copyData(set.source);draw.world=identity16.slice();draw.normal=identity16.slice();draw.material.color=[1,1,1,1];draw.material.uvX=draw.material.uvX.map(()=>[1,0,0,0]);draw.material.uvY=draw.material.uvY.map(()=>[0,1,0,0]);delete draw.instances;draw.cullSet=set.id;
     set.template=draw;set.receives=receives;set.version++;set.dirty=false;set.sent=true;set.stamp='';}
    // Frame-wide 2D values (light count, light textures, masks) are read again from a member material, as a visit would.
    const material=set.order[0].node.material,t=set.template.twoD;if(t){const settings=native2DSettings(material,size),maps=native2DTextures(material).map(x=>textureResource(x,resources)),mask=material.hbLight2DMaskTexture,maskSampling=mask?(mask.magFilter===THREE.NearestFilter?1:0)+wrap(mask.wrapS)*2+wrap(mask.wrapT)*6:16;
     if(JSON.stringify([settings,maps,maskSampling])!==JSON.stringify([t.settings,t.maps,t.maskSampling])){set.template={...set.template,twoD:{settings,maps,maskSampling}};set.stamp='';}for(const id of maps)if(id)used.textures.add(id);}
    if(!set.stamp)set.stamp=drawHistory.stamp(set.id,set.template)+':'+set.version;
    const draw=set.template;used.meshes.add(draw.mesh);if(draw.rayMesh)used.meshes.add(draw.rayMesh);for(const id of draw.maps)if(id)used.textures.add(id);
   }
   // An equal order (a non-2D transparent item with a sprite's renderOrder) is sorted by depth/id in the main pass;
   // that sprite's group leaves its set (from the next frame it is drawn as before).
   const ties=new Set();
   const dynamic=[];for(const item of items)if(item.transparent&&!item.transmissive)dynamic.push(item.order);dynamic.sort((a,b)=>a-b);
   const firstAbove=(list,value,get)=>{let lo=0,hi=list.length;while(lo<hi){const mid=(lo+hi)>>1;if(get(list[mid])>value)hi=mid;else lo=mid+1;}return lo;};
   const emit=(set,from,to)=>{const start=from.index,end=to.index+1,id=set.id+'@'+start+'-'+end,stamp=set.stamp+'#'+start+'-'+end;
    if(previous.get(id)!==stamp){updates.push({...set.template,id,cullRange:[start,end]});previous.set(id,stamp);}seen.add(id);items.push({id,order:from.node.renderOrder,transparent:true,transmissive:false,depth:0});};
   for(const run of hostRuns2D){const list=run.members,lo=list[0].node.renderOrder,hi=list.at(-1).node.renderOrder;let k=firstAbove(dynamic,lo,v=>v),from=0;
    for(;k<dynamic.length&&dynamic[k]<hi;k++){const at=firstAbove(list,dynamic[k],m=>m.node.renderOrder);if(list[at-1]?.node.renderOrder===dynamic[k])ties.add(list[at-1].group);if(at>from){emit(run.set,list[from],list[at-1]);from=at;}}
    emit(run.set,list[from],list.at(-1));}
   for(const group of ties)hostDemote(group);
  }
  // Static cells: clean static groups that were skipped once join a world grid cell (cell size from their radius). Each
  // frame a cell is tested once; when it misses the camera and every shadow frustum, its members that still match their
  // entry (visibility, revisions, parent, draw cache) are marked, and the traversal skips a marked group with a property
  // read, adding the same cached draws in the same order as the per-group skip.
  const STATIC_ENTRY=Symbol('hbStaticEntry'),staticCells=new Map();let cellFrame=0;// unique across renderers: node.hbCellMark is shared by every renderer
  function staticCellKey(sphere){const level=Math.max(4,Math.ceil(Math.log2(Math.max(sphere.radius*4,1)))),size=2**level,c=sphere.center;return level+':'+Math.floor(c.x/size)+','+Math.floor(c.y/size)+','+Math.floor(c.z/size);}
  function admitStatic(node,r,sphere,box,cache,probes){
   // Host age starts when the group is first seen clean here, so one later forced visit can move it into a host set.
   if(r.hostT===undefined){const rev=objectRevision(r.object);r.hostT=rev?rev.transform:0;r.hostC=rev?rev.components:0;r.hostSince=hostFrame;r.hostSinceAt=performance.now();}
   let e=node[STATIC_ENTRY];if(e&&e.cell.members.has(node))return;const key=staticCellKey(sphere);let cell=staticCells.get(key);if(!cell)staticCells.set(key,cell={members:new Set(),sphere:new THREE.Sphere(),box:new THREE.Box3(),dirty:true});
   const rev=objectRevision(r.object);e={cell,r,transform:rev?rev.transform:0,components:rev?rev.components:0,cache,probes,epoch:staticDrawEpoch,pre:0,main:0};Object.defineProperty(node,STATIC_ENTRY,{value:e,writable:true,configurable:true,enumerable:false});
   cell.members.add(node);if(cell.dirty)return;if(cell.sphere.isEmpty())cell.sphere.copy(sphere);else cell.sphere.union(sphere);if(box)cell.box.union(box);else cell.boxPartial=true;
  }
  // A never-visited group has no drawCache (undefined); its entry holds null.
  function staticEntryValid(node,e,probes){
   if(node.visible===false||!node.parent||node.matrixWorldNeedsUpdate||e.probes!==probes||e.epoch!==staticDrawEpoch||(e.r.drawCache??null)!==e.cache)return false;
   const p=node.parent;if(p.hbIdentityFrame!==cellFrame){p.hbIdentityFrame=cellFrame;p.hbIdentity=identityWorld(p);}if(!p.hbIdentity)return false;
   const rev=objectRevision(e.r.object);return (rev?rev.transform:0)===e.transform&&(rev?rev.components:0)===e.components;
  }
  // Marks the valid members of cells that pass offscreen(cell); invalid members leave their cell.
  function markStaticCells(probes,key,offscreen){
   for(const [id,cell] of staticCells){
    if(cell.dirty){cell.sphere.makeEmpty();cell.box.makeEmpty();cell.boxPartial=false;for(const node of cell.members){const r=node[STATIC_ENTRY].r,sphere=staticGroupSphere(node,r);if(!sphere){cell.members.delete(node);node[STATIC_ENTRY]=undefined;continue;}if(cell.sphere.isEmpty())cell.sphere.copy(sphere);else cell.sphere.union(sphere);const box=probes?staticGroupBox(node,r):null;if(box)cell.box.union(box);else cell.boxPartial=true;}cell.dirty=false;}
    if(!cell.members.size){staticCells.delete(id);continue;}if(probes&&cell.boxPartial||!offscreen(cell))continue;
    for(const node of cell.members){const e=node[STATIC_ENTRY];if(node.hbHost!==undefined){cell.members.delete(node);node[STATIC_ENTRY]=undefined;cell.dirty=true;continue;}if(staticEntryValid(node,e,probes)){e[key]=cellFrame;if(key==='main')node.hbCellMark=cellFrame;}else{cell.members.delete(node);node[STATIC_ENTRY]=undefined;cell.dirty=true;}}
   }
  }
  const identityElements=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],identityWorld=node=>{const e=node.matrixWorld.elements;for(let i=0;i<16;i++)if(e[i]!==identityElements[i])return false;return true;};
  const wrap=value=>value===THREE.RepeatWrapping?0:value===THREE.MirroredRepeatWrapping?1:2;
  // Scene matrices were updated by this frame's 2D preparation and no change was announced since (one in 64 encodes
  // updates anyway): the second whole-scene update is skipped.
  let matrixSkips=0;
  // The host gets 32-bit world matrices: 20 km from the origin they are 2 mm off, so edges crawl while the camera moves.
  // A camera that far away draws with the whole scene moved back toward the origin, in steps of 1 km (y stays, height fog
  // reads it). Costs nothing nearer than 4 km.
  // ponytail: water, wind and GPU particles keep absolute positions on the GPU, so scenes that show them are not moved.
  const drawOrigin=new THREE.Vector3(),FAR=4096,ORIGIN_STEP=1024;let moved=false;
  function nearOrigin(scene,camera,draw){
    if(moved)return draw();camera.updateWorldMatrix(true,false);const at=new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld),far=Math.hypot(at.x,at.z)>=FAR,nature=scene.userData.nature,last=drawOrigin.clone();if(!far&&!last.x&&!last.z)return draw();
    let fixed=!!(nature?.waters.length||nature?.wind||nativeParticles.size);const targets=[];if(far&&!fixed)scene.traverse(o=>{if(o.userData.hbNativeEffect)fixed=true;if(o.isLight&&o.target)targets.push(o.target);});
    if(fixed||!far)drawOrigin.set(0,0,0);else if(Math.hypot(at.x-last.x,at.z-last.z)>=FAR)drawOrigin.copy(at).divideScalar(ORIGIN_STEP).round().multiplyScalar(ORIGIN_STEP).setY(0);
    if(!last.equals(drawOrigin)){renderer.hbScreenState?.reset();for(const context of cameraContexts.values())context.hbScreenState?.reset();}
    if(!drawOrigin.x&&!drawOrigin.z)return draw();
    const loose=[],join=o=>{while(o.parent)o=o.parent;if(o!==scene){o.parent=scene;loose.push(o);}};join(camera);targets.forEach(join);
    const home=scene.position.clone();scene.position.sub(drawOrigin);moved=true;
    try{scene.updateMatrixWorld();for(const o of loose)o.updateMatrixWorld(true);return draw();}
    finally{moved=false;for(const o of loose)o.parent=null;scene.position.copy(home);scene.updateMatrixWorld();for(const o of loose)o.updateMatrixWorld(true);scene.userData.hbMatricesAt=-1;}
  }
  function encode(scene,camera){
    const layerMask=(camera.userData.cameraProperties?.cullingMask??ALL_LAYERS)>>>0,renderLayers=renderer.hbRenderLayers;
    const matricesAt=scene.userData.hbMatricesAt;scene.userData.hbMatricesAt=-1;if(matricesAt!==revisionSerialNow()||revisionConfig.verify||++matrixSkips%64===0)scene.updateMatrixWorld();camera.updateWorldMatrix(true,false);cameraAt.setFromMatrixPosition(camera.matrixWorld);cameraBack.setFromMatrixColumn(camera.matrixWorld,2).normalize();projectionView.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(projectionView);
    if(rayKeep!==raysOn()){rayKeep=raysOn();rayMaterialRows.clear();for(const g of [...hostGroups.keys()])hostDemote(g);hostPending.clear();if(hostEpoch===staticDrawEpoch)hostEpoch++;staticDrawEpoch++;}// cached static draws lack the ray field
    const materialsPending=!!stats.shaderPreparation?.raster?.pending;if(materialsPending)probeCache.clear();
    // Announced changes leave host sets before probes are collected (a probe added to a held group is seen at once).
    if(hostEpoch!==staticDrawEpoch){hostReset();hostEpoch=staticDrawEpoch;}for(const o of hostChanges){const g=hostObjects.get(o);if(g)hostDemote(g);}hostChanges.clear();
    let needsGlobalProbes=false;const probes=collectReflectionProbes(scene);probeCandidateIndex.update(probes);
    // A capture can run this frame only for an onChange probe or a probe whose capture key changed (new, moved, settings,
    // refresh request, cleared cache): otherwise meshes needed only by probe captures (off-screen, no shadow) are not
    // built or kept on the host (moving off-screen meshes no longer re-send their draw every frame). Static groups being
    // recorded still build every draw, so their cached probe entries stay complete.
    const probeCaptureDue=probes.some(probe=>probe.p.refreshMode==='onChange'||probeCache.get(probe.id)!==probeCaptureKey(probe));
    // Probe epoch: changes only when the probe list (its JSON wire values) changes; retained draws reuse bindings within one epoch.
    const probeKey=probes.length?JSON.stringify(probes.map(({group,...probe})=>probe)):'';if(probeKey!==lastProbeKey){lastProbeKey=probeKey;probeEpoch++;}const probeBounds=new THREE.Box3(),probeDraws=[],skyCapture=scene.userData.skyNative,skyNodes=new Set(),skyDraws=[];if(skyCapture)for(const group of [skyCapture.skyDome,skyCapture.cloudGroup])group?.traverseVisible(node=>{if(node.isMesh)skyNodes.add(node);});
    const resources=offscreenResources.splice(0),updates=[],items=[],seen=new Set(),lights=[],ambient=[0,0,0,1],parameters=[],poses=[],shadowRecords=[],shadowIndexes=new Map(),used={meshes:new Set(),textures:new Set(),programs:new Set(),instances:new Set(),deformations:new Set()};let animatedCaster=false;const windy=!!scene.userData.nature?.wind,sways=node=>windy&&node.userData.hbNature?.[1]>0;for(const kind of ['meshes','textures']){for(const id of offscreenUsed[kind])used[kind].add(id);offscreenUsed[kind].clear();}
    linePool.begin(),pointPool.begin();
    // Software occlusion culling for the main perspective view (renderer.hbOcclusionCulling=false or HB_OCCLUSION=0 turns it off).
    if(renderer.hbOcclusionCulling!==false&&camera.isPerspectiveCamera&&!probes.length)occlusion.begin(scene,camera,canvas.width/Math.max(1,canvas.height),frustum,!!(crowdCommands.length||crowdStats));else occlusion.active=false;const shadowLights=[];let receivers=usesVolumetricFog(scene.userData.resolvedEnvironment);
    // Retained draws whose only change is their world/normal matrix (state, material and instance values unchanged, the
    // host already holds the previous record): sent as one binary drawTransforms resource instead of full records.
    const transformIds=[],transformRows=[];
    // Static groups whose bounding sphere misses the camera and every shadow frustum are not visited (no reflection probes:
    // probe captures include off-screen objects). Same visit order as traverseVisible otherwise.
    // Clean static groups outside the camera and every shadow frustum are not visited. Their last visit's draws stay on the
    // host (marked seen) and their probe-capture entries are reused, so reflection probes see them unchanged. Without such a
    // cache (and with probes) the group is visited and its cache recorded (leaveStaticGroup).
    let capture=null;const reuseStatic=drawHistory===defaultDrawHistory;
    // With probes the per-mesh culling uses reflection-probe AABBs, so the group test uses their union (never tighter).
    skippedMarked=node=>{const cache=node[STATIC_ENTRY].cache;if(cache){for(const id of cache.ids)seen.add(id);for(const entry of cache.probeDraws)probeDraws.push(entry);}staticSkips++;cellSkips++;};
    const skipStaticGroup=node=>{const marked=node[STATIC_ENTRY];if(marked&&marked.main===cellFrame){skippedMarked(node);return true;}
     if(hostForce.has(node)){const r=staticGroupRecord(node);if(r&&!capture){capture={node,record:r,ids:[],probeDraws:[]};hostBuildNode=node;return false;}}
     if(!node.parent)return false;const r=staticGroupRecord(node),sphere=r&&staticGroupSphere(node,r),box=probes.length&&r?staticGroupBox(node,r):null;if(!sphere||probes.length&&!box)return false;
     let offscreen=box?!frustum.intersectsBox(box):!frustum.intersectsSphere(sphere);if(offscreen)for(const record of shadowRecords)if(box?(!record.sphere||box.distanceToPoint(record.sphere.center)<=record.sphere.radius)&&record.frustum.intersectsBox(box):(!record.sphere||record.sphere.center.distanceTo(sphere.center)<=record.sphere.radius+sphere.radius)&&record.frustum.intersectsSphere(sphere)){offscreen=false;break;}
     // Off-screen groups skipped one by one (their cell is not marked) also get forced host visits within the budget.
     if(offscreen&&hostActive&&hostForceLeft>0&&!capture&&!node.hbHost){const rev=objectRevision(r.object),t=rev?rev.transform:0,c=rev?rev.components:0;if(r.hostT!==t||r.hostC!==c||hostAged(r,t,c)){hostForceLeft--;capture={node,record:r,ids:[],probeDraws:[]};hostBuildNode=node;return false;}}
     const cache=reuseStatic&&r.drawCache?.epoch===staticDrawEpoch&&r.drawCache.transform===r.updatedTransform&&r.drawCache.components===r.updatedComponents?r.drawCache:null;
     if(offscreen&&cache){for(const id of cache.ids)seen.add(id);for(const entry of cache.probeDraws)probeDraws.push(entry);staticSkips++;if(staticCellsOn)admitStatic(node,r,sphere,box,cache,!!probes.length);return true;}
     if(offscreen&&!probes.length&&!rayKeep){staticSkips++;if(staticCellsOn)admitStatic(node,r,sphere,null,null,false);return true;}
     if(reuseStatic&&!capture)capture={node,record:r,ids:[],probeDraws:[]};return false;},
    leaveStaticGroup=node=>{if(capture?.node===node){capture.record.drawCache={epoch:staticDrawEpoch,transform:capture.record.updatedTransform,components:capture.record.updatedComponents,ids:capture.ids,probeDraws:capture.probeDraws};if(hostActive&&!node.hbHost)hostConsider(node,capture);capture=null;}if(hostBuildNode===node)hostBuildNode=null;},staticCellsOn=staticConfig.enabled&&!revisionConfig.verify&&reuseStatic,blockOffscreen=b=>{let offscreen=probes.length?!frustum.intersectsBox(b.box):!frustum.intersectsSphere(b.sphere);if(offscreen)for(const record of shadowRecords)if(probes.length?(!record.sphere||b.box.distanceToPoint(record.sphere.center)<=record.sphere.radius)&&record.frustum.intersectsBox(b.box):(!record.sphere||record.sphere.center.distanceTo(b.sphere.center)<=record.sphere.radius+b.sphere.radius)&&record.frustum.intersectsSphere(b.sphere)){offscreen=false;break;}return offscreen;},
    skipOffscreenOnly=node=>{if(node[STATIC_ENTRY]?.pre===cellFrame)return true;if(probes.length||!node.parent)return false;const sphere=staticGroupSphere(node);return !!sphere&&!frustum.intersectsSphere(sphere);};let staticSkips=0,cellSkips=0;cellFrame=++cellFrames.serial;if(staticCellsOn&&!probes.length)markStaticCells(false,'pre',cell=>!frustum.intersectsSphere(cell.sphere));
    hostFrame=cellFrame;if(hostBorn<0)hostBorn=revisionSerialNow();
    // Other camera contexts traverse host groups normally; anything else that rules sets out moves every group back.
    // Probe bindings held in sets depend on probe placement/influence, not on capture settings: a change of the former
    // moves every group back (its bindings are rebuilt on the next visit).
    const hostProbeKey=probes.length?JSON.stringify(probes.map(({group,p,...rest})=>{const q={...p};for(const k of probeCaptureProperties)delete q[k];return [rest,q];})):'';if(hostProbeKey!==lastHostProbeKey){lastHostProbeKey=hostProbeKey;if(reuseStatic&&hostGroups.size){for(const g of [...hostGroups.keys()])hostDemote(g);hostPending.clear();}}
    const hostAllowed=staticCellsOn&&renderer.hbSpriteBatching!==false&&renderer.hbHostStatic!==false;hostActive=hostAllowed&&reuseStatic;if(!hostAllowed&&reuseStatic&&hostGroups.size){for(const g of [...hostGroups.keys()])hostDemote(g);hostPending.clear();}
    traverseVisibleSkipping(scene,node=>{if(!visible(node)||node.userData.editorHelper)return;if(node.isLight)shadowLights.push(node);else if((node.isMesh||node.isSprite)&&node.receiveShadow&&node.layers.test(camera.layers)&&(probes.length||isDeformed(node)||!node.frustumCulled||node.isSprite||frustum.intersectsObject(node))&&(Array.isArray(node.material)?node.material:[node.material]).some(m=>m?.isMeshStandardMaterial&&m.visible))receivers=true;},skipOffscreenOnly);
    if(hostActive&&!receivers)for(const set of [...hostSets.values(),...hostSets2D.values()])if(set.receives&&set.members.size){receivers=true;break;}
    if(receivers)for(const node of shadowLights){const records=nativeShadows(node,!moved&&camera.userData.hbShadowCamera||camera);if(records.length){shadowIndexes.set(node.uuid,shadowRecords.length+1);shadowRecords.push(...records);}}
    if(staticCellsOn)markStaticCells(!!probes.length,'main',cell=>{const box=probes.length?cell.box:null,sphere=cell.sphere;if(box?frustum.intersectsBox(box):frustum.intersectsSphere(sphere))return false;for(const record of shadowRecords)if(box?(!record.sphere||box.distanceToPoint(record.sphere.center)<=record.sphere.radius)&&record.frustum.intersectsBox(box):(!record.sphere||record.sphere.center.distanceTo(sphere.center)<=record.sphere.radius+sphere.radius)&&record.frustum.intersectsSphere(sphere))return false;return true;});
    // Off-screen host candidates: up to HOST_FORCE_BUDGET marked cell members whose revisions are new to the host check or
    // old enough are visited this encode (draws built, not drawn), so they can move into host sets like visible groups.
    hostForce.clear();hostForceLeft=0;if(hostActive){let waiting=0;for(const cell of staticCells.values())waiting+=cell.members.size;let budget=Math.max(HOST_FORCE_BUDGET,Math.ceil(waiting/4));for(const cell of staticCells.values()){if(!budget)break;for(const node of cell.members){const e=node[STATIC_ENTRY];if(!e||e.main!==cellFrame||node.hbHost!==undefined)continue;const r=e.r,rev=objectRevision(r.object),t=rev?rev.transform:0,c=rev?rev.components:0;if(r.hostT===t&&r.hostC===c&&!hostAged(r,t,c))continue;e.main=0;node.hbCellMark=0;hostForce.add(node);if(!--budget)break;}}hostForceLeft=budget;}
    // Editor helpers (gizmo, selection box, guides) are drawn only when the host asks for them; games and captures skip them.
    traverseVisibleSkipping(scene,node=>{
      if(!visible(node)||node.userData.editorHelper&&!platform.drawEditorHelpers)return;
      if(node.isLight){
        if(node.isAmbientLight){const c=node.color.toArray();for(let i=0;i<3;i++)ambient[i]+=c[i]*node.intensity;return;}
        if(node.isHemisphereLight){node.getWorldPosition(lightAt);lights.push([0,0,0,3,...lightAt.normalize().toArray(),0,...node.color.toArray(),node.intensity,...node.groundColor.toArray(),0]);return;}
        if(node.isDirectionalLight||node.isPointLight||node.isSpotLight){node.getWorldPosition(lightAt);let dir;if(node.target){node.target.getWorldPosition(targetAt);dir=node.isDirectionalLight?lightAt.clone().sub(targetAt):targetAt.clone().sub(lightAt);}else dir=new THREE.Vector3(0,0,1);lights.push([...lightAt.toArray(),node.isDirectionalLight?0:node.isSpotLight?2:1,...dir.normalize().toArray(),node.distance||0,...node.color.toArray(),node.intensity,Math.cos(node.angle||0),Math.cos((node.angle||0)*(1-(node.penumbra||0))),node.decay??2,shadowIndexes.get(node.uuid)||0]);return;}throw Error('DirectX 광원 셰이더 변환이 필요해요: '+node.type);
      }
      // Camera cullingMask: off-layer draws keep their host records (other views still use them) but are not drawn here.
      // ponytail: pooled point/line meshes are rebuilt when they come back into a view.
      if((node.isMesh||node.isSprite||node.isPoints||node.isLine)&&layerMask!==ALL_LAYERS&&!layerVisible(layerMask,renderLayers,node)){const ids=drawIds.get(node);if(ids)for(const id of ids.list)if(id)seen.add(id);if(node.userData.hbNativeParticle)seen.add(node.uuid+':particles');if(node.userData.hbNativeEffect)seen.add(node.uuid+':effect');return;}
      if(node.isPoints){node=pointPool.mesh(node,camera,canvas.width,canvas.height);if(!node)return;}if(node.isLine){node=linePool.mesh(node,camera,canvas.width,canvas.height);if(!node)return;}if(!node.isMesh&&!node.isSprite)return;if(!node.layers.test(camera.layers))return;
      if(node.userData.hbNativeEffect){
        const effect=node.userData.hbNativeEffect,id=node.uuid+':effect',map=textureResource(effect.map,resources),draw={id,effect:effect.style(camera),texture:map},signature=JSON.stringify(draw);if(map)used.textures.add(map);
        if(previous.get(id)!==signature){updates.push(draw);previous.set(id,signature);}seen.add(id);at.setFromMatrixPosition(node.matrixWorld);items.push({id,order:node.renderOrder,transparent:!effect.opaque,depth:at.distanceToSquared(cameraAt)-effect.order*1e-4});return;
      }
      if(node.userData.hbNativeParticle){
        if(!node.userData.hbNativeParticle.remainingLifetime)return;
        const effect=node.userData.hbNativeParticle,id=node.uuid+':particles',map=textureResource(effect.map,resources),mask=native2DSettings(node.material,[canvas.width,canvas.height]),maskTexture=textureResource(native2DTextures(node.material)[0],resources),draw={twoD:mask.pass[1]?{settings:mask,maps:[maskTexture,'','','','','','','']}:undefined,id,particles:effect.id,style:effect.style(camera),texture:map,sampling:effect.map?(effect.map.magFilter===THREE.NearestFilter?1:0)+wrap(effect.map.wrapS)*2+wrap(effect.map.wrapT)*6:0},signature=JSON.stringify(draw);
        if(maskTexture)used.textures.add(maskTexture);if(map)used.textures.add(map);if(previous.get(id)!==signature){updates.push(draw);previous.set(id,signature);}seen.add(id);at.setFromMatrixPosition(node.matrixWorld);items.push({id,order:node.renderOrder,transparent:true,depth:at.distanceToSquared(cameraAt)});return;
      }
      node.onBeforeRender(renderer,scene,camera,node.geometry,node.material,null);
      if(node.morphTexture)throw Error('DirectX 인스턴스별 모프 변환이 필요해요.');const deformed=isDeformed(node);const instanced=node.isInstancedMesh||node.geometry?.isInstancedBufferGeometry;if(instanced&&!node.isInstancedMesh&&!node.material?.userData.hbNativeProjectile)throw Error('DirectX 사용자 인스턴스 셰이더 변환이 필요해요.');if(instanced&&(node.isInstancedMesh?node.count:node.geometry.instanceCount)===0)return;const bounds=probes.length&&node.isMesh?reflectionProbeMeshBounds(node,probeBounds):null;const unbounded=deformed&&!bounds||!node.frustumCulled||node.isSprite,sphere=unbounded||bounds?null:nodeWorldSphere(node),inView=unbounded||(bounds?frustum.intersectsBox(bounds):frustum.intersectsSphere(sphere)&&!occlusion.occludedSphere(sphere,node)),casts=node.castShadow?shadowRecords.filter(s=>unbounded||(bounds?s.frustum.intersectsBox(bounds):(!s.sphere||s.sphere.center.distanceTo(sphere.center)<=s.sphere.radius+sphere.radius)&&s.frustum.intersectsSphere(sphere))):[];if(!inView&&!casts.length&&!(probes.length&&(probeCaptureDue||capture))&&!(rayKeep&&!node.userData.draw2d)&&!skyNodes.has(node)&&!hostBuildNode)return;
      const geometry=node.isSprite?spriteGeometry:node.geometry,materials=Array.isArray(node.material)?node.material:[node.material],parts=Array.isArray(node.material)?geometry.groups:[{start:0,count:geometry.index?.count||geometry.attributes.position.count,materialIndex:0}];
      // Current CPU-deformed bounds select probes; unsupported deformation keeps its fallback.
      const objectMotion=renderer.hbScreenSettings?.motion[3]>0&&inView?renderer.hbScreenState.objects.get(node):null;const deformation=deformed?deformationResource(node,resources,poses,objectMotion):'';if(deformation)used.deformations.add(deformation);
      let world=node.matrixWorld;if(node.isSprite){const scale=new THREE.Vector3();node.matrixWorld.decompose(at,new THREE.Quaternion(),scale);world=new THREE.Matrix4().compose(at,camera.getWorldQuaternion(new THREE.Quaternion()),scale);world.multiply(new THREE.Matrix4().makeTranslation(.5-node.center.x,.5-node.center.y,0));}
      for(let index=0;index<parts.length;index++){
        const part=parts[index],material=materials[part.materialIndex];if(!material?.visible)continue;const start=Math.max(part.start,geometry.drawRange.start),end=Math.min(part.start+part.count,geometry.drawRange.start+geometry.drawRange.count),count=end-start;if(count<=0)continue;
        let ids=drawIds.get(node);if(ids?.uuid!==node.uuid)drawIds.set(node,ids={uuid:node.uuid,list:[]});const id=ids.list[index]??=node.uuid+':'+index,program=material.userData.hbNativeProgram;let draw,properties,transmissive,stamp=null,retainedEntry=null,matrixOnly=false;
        // Retained draw: plain static meshes keep one record per id and write only changed values, so an unchanged draw
        // allocates and compares nothing extra. Same keys, order, values and resource side-effect order as the full build below.
        if(!program&&!deformation&&!instanced&&!objectMotion&&!node.userData.hbCrowd&&!(material.isShaderMaterial&&material.uniforms?.topColor)){
         checkNativeMaterial(material);const w=retainTracker,wi=instanceTracker,settings=material.userData.hbSpriteMask||material.userData.hbLight2D?native2DSettings(material,[canvas.width,canvas.height]):null,twoDActive=!!(settings&&(settings.pass[1]||settings.pass[2]));let entry=drawHistory.retained.get(id);if(entry&&entry.twoD!==twoDActive)entry=null;w.changed=!entry;wi.changed=false;
         if(!entry){entry={stamp:'',twoD:twoDActive,draw:{...(twoDActive?{twoD:{settings:{},maps:[],maskSampling:0}}:{}),id,transmissive:false,mesh:'',world:[],normal:[],lightmap:'',maps:[],sampling:[],first:0,count:0,material:{},probes:[],globalProbes:false,shadowAlphaCutoff:0}};drawHistory.retained.set(id,entry);drawHistory.records.delete(id);}
         const d=entry.draw;
          // Material revision (docs/CHANGE_TRACKING_DESIGN.md stage 3): an announced-unchanged material keeps
          // its record without re-reading ~70 values. Verify mode always re-reads; otherwise one in (sampleMask+1) skips is
          // sampled, and a value change without a revision is reported and switches the skip off.
          const mrev=materialRevision(material),announced=mrev!==null&&!w.changed&&entry.material===material&&entry.materialRev===mrev;
          if(!announced||!revisionTrust.material||revisionConfig.verify||((++materialSamples)&revisionConfig.sampleMask)===0){const mt=materialTracker,mti=materialInstanceTracker;mt.changed=mti.changed=false;nativeMaterialInto(material,d.material,mt,mti);if(mt.changed)w.changed=true;if(mti.changed)wi.changed=true;if(announced&&(mt.changed||mti.changed)){reportRevisionMismatch('material',{id:node.userData.objectId,name:material.name},{material:material.uuid});if(!revisionConfig.verify)revisionTrust.material=false;}}
          entry.material=material;entry.materialRev=mrev;put(d.material,'receiveShadow',!!node.receiveShadow,w);if(node.userData.hbNature){put4(d.material,'nature',...node.userData.hbNature,w);put4(d.material,'natureRoot',...(node.userData.hbNatureRoot||noRoot),w);}
          // 2D pass record (sprite mask / 2D light): same values and texture order as the full build.
          if(twoDActive){const t=d.twoD,maps=native2DTextures(material);syncData(t,'settings',settings,w);for(let k=0;k<maps.length;k++){const key=textureResource(maps[k],resources);put(t.maps,k,key,w);if(key)used.textures.add(key);}const mask=material.hbLight2DMaskTexture;put(t,'maskSampling',mask?(mask.magFilter===THREE.NearestFilter?1:0)+wrap(mask.wrapS)*2+wrap(mask.wrapT)*6:16,w);}
         normalMatrix.copy(world).invert().transpose();transmissive=material.transmission>0;
         put(d,'transmissive',!!transmissive,w);put(d,'mesh',geometryResource(geometry,resources,!!node.userData.draw2d),w);const we=world.elements,ne=normalMatrix.elements,instanceBefore=wi.changed;for(let k=0;k<16;k++){put(d.world,k,we[k],wi);put(d.normal,k,ne[k],wi);}matrixOnly=renderer.hbMatrixOnlyUpdates!==false&&!instanceBefore&&wi.changed&&!!entry.stamp&&previous.get(id)===entry.stamp;
         put(d,'lightmap',material.lightMap?textureResource(material.lightMap,resources,true):'',w);for(let k=0;k<6;k++){const t=material[nativeTextureSlots[k]];put(d.maps,k,textureResource(t,resources),w);put(d.sampling,k,nativeSamplerState(THREE,t),w);}put(d,'first',start,w);put(d,'count',count,w);if(rayKeep||d.ray!==undefined){put(d,'ray',rayKeep?rayMaskOf(node,d.material):0,w);const dense=rayKeep&&denseOf(geometry);put(d,'rayMesh',dense?geometryResource(geometry,resources,true):'',w);put(d,'rayGap',dense?dense.fallbackError*2||0:0,w);}
         if(d.material.unlit){syncData(d,'probes',[],w);put(d,'globalProbes',false,w);entry.probeInput=null;}else{const m=node.matrixWorld.elements,k=entry.probeInput;
          // Same probe epoch, position and bounds select the same bindings already held in d.probes.
          if(!(k&&k.epoch===probeEpoch&&k.x===m[12]&&k.y===m[13]&&k.z===m[14]&&(bounds?k.bounds!==null&&k.bounds[0]===bounds.min.x&&k.bounds[1]===bounds.min.y&&k.bounds[2]===bounds.min.z&&k.bounds[3]===bounds.max.x&&k.bounds[4]===bounds.max.y&&k.bounds[5]===bounds.max.z:k.bounds===null))){const b=reflectionProbeDrawBindings(probes,at.setFromMatrixPosition(node.matrixWorld).toArray(),bounds,probeCandidateIndex);syncData(d,'probes',b.probes,w);put(d,'globalProbes',b.globalProbes,w);entry.probeInput={epoch:probeEpoch,x:m[12],y:m[13],z:m[14],bounds:bounds?[bounds.min.x,bounds.min.y,bounds.min.z,bounds.max.x,bounds.max.y,bounds.max.z]:null};}}
         put(d,'shadowAlphaCutoff',node.customDepthMaterial?.alphaTest??d.material.alphaCutoff,w);needsGlobalProbes||=d.globalProbes;if(w.changed)matrixOnly=false;if(w.changed)entry.stateKey=null;if(w.changed||wi.changed||!entry.stamp)entry.stamp='#'+(++retainSerial);draw=d;properties=d.material;stamp=entry.stamp;retainedEntry=entry;
        }else{
         drawHistory.retained.delete(id);
         const maps=[material.map,material.normalMap,material.roughnessMap,material.metalnessMap,material.emissiveMap,material.aoMap];properties=nativeMaterial(material);properties.receiveShadow=!!node.receiveShadow;if(node.userData.hbNature){properties.nature=node.userData.hbNature;properties.natureRoot=node.userData.hbNatureRoot||noRoot;}normalMatrix.copy(world).invert().transpose();
         transmissive=program?program.transmissive:material.transmission>0;if(program){track(material,'programs',program.id,programs);const signature=JSON.stringify(program.uniforms);if(!programs.has(program.id))resources.push({kind:'program',id:program.id,declarations:program.declarations,evaluation:program.evaluation,uniforms:program.uniforms});else if(programs.get(program.id)!==signature)parameters.push({id:program.id,values:program.uniforms});programs.set(program.id,signature);if(rayKeep)rayMaterialResource(material,program,resources);}
         // Plain 3D materials (no sprite mask / 2D light) never need the 2D pass record.
         const settings=material.userData.hbSpriteMask||material.userData.hbLight2D?native2DSettings(material,[canvas.width,canvas.height]):null,twoD=settings&&(settings.pass[1]||settings.pass[2])?{settings,maps:native2DTextures(material).map(t=>textureResource(t,resources)),maskSampling:material.hbLight2DMaskTexture?(material.hbLight2DMaskTexture.magFilter===THREE.NearestFilter?1:0)+wrap(material.hbLight2DMaskTexture.wrapS)*2+wrap(material.hbLight2DMaskTexture.wrapT)*6:16}:undefined;twoD?.maps.forEach(id=>{if(id)used.textures.add(id);});
         draw={...(objectMotion?{previousWorld:objectMotion.world.toArray(),motionFlag:objectMotion.flag}:{}),...(twoD?{twoD}:{}),id,transmissive:!!transmissive,mesh:geometryResource(geometry,resources,!!node.userData.draw2d),world:world.toArray(),normal:normalMatrix.toArray(),lightmap:material.lightMap?textureResource(material.lightMap,resources,true):'',maps:maps.map(t=>textureResource(t,resources)),sampling:maps.map(t=>nativeSamplerState(THREE,t)),first:start,count,material:properties,...(properties.unlit||properties.sky?{probes:[],globalProbes:false}:reflectionProbeDrawBindings(probes,at.setFromMatrixPosition(node.matrixWorld).toArray(),bounds,probeCandidateIndex)),shadowAlphaCutoff:node.customDepthMaterial?.alphaTest??properties.alphaCutoff,...(rayKeep?{ray:rayMaskOf(node,properties),...(denseOf(geometry)?{rayMesh:geometryResource(geometry,resources,true),rayGap:denseOf(geometry).fallbackError*2||0}:{})}:{})};needsGlobalProbes||=draw.globalProbes;
         if(node.userData.hbCrowd){const {rayMesh,...crowd}=node.userData.hbCrowd;draw.crowd=crowd;draw.motionFlag=1;if(draw.ray){if(rayMesh){draw.rayMesh=rayMesh;draw.rayGap=.12;}else draw.ray=0;}}
         if(deformation)draw.deformation=deformation;if(instanced){draw.instances=instanceResource(node,resources,objectMotion);used.instances.add(draw.instances);}if(program){draw.program=program.id;draw.programMaps=program.maps.map(t=>textureResource(t,resources));draw.programSampling=program.maps.map(t=>nativeSamplerState(THREE,t));}
        }
        // Batching candidates (sprites and meshes): the member draw stays on the host as usual (shadows and probe captures
        // keep using it); after sorting, the main-pass order replaces members sharing every non-instance value with one batch.
        if(retainedEntry&&renderer.hbSpriteBatching!==false&&(inView||capture)&&!transmissive&&!node.userData.hbNature&&node.isMesh&&!node.isSkinnedMesh&&!skyNodes.has(node)&&batchableSpriteUV(draw))spriteCandidates.set(id,{entry:retainedEntry,geometry,node,transparent:!!material.transparent,receives:!!node.receiveShadow&&material.isMeshStandardMaterial});
        used.meshes.add(draw.mesh);if(draw.rayMesh)used.meshes.add(draw.rayMesh);draw.maps.forEach(id=>used.textures.add(id));if(draw.program)used.programs.add(draw.program);draw.programMaps?.forEach(id=>used.textures.add(id));stamp??=drawHistory.stamp(id,draw);if(casts.length)shadowCache.draw(id,draw,stamp,!!program?.animated||sways(node)||!!draw.crowd);if(previous.get(id)!==stamp){if(retainedEntry&&matrixOnly){transformIds.push(id);transformRows.push(draw.world,draw.normal);}else updates.push(draw);previous.set(id,stamp);}seen.add(id);capture?.ids.push(id);if(skyNodes.has(node))skyDraws.push(id);if(probes.length&&!node.userData.draw2d&&!transmissive&&!draw.crowd){const entry={id,node,deformed,sky:!!properties.sky};probeDraws.push(entry);capture?.probeDraws.push(entry);}for(const record of casts)record.casters.push(id);if((casts.length||probes.length&&!node.userData.draw2d)&&(program?.animated||sways(node)))animatedCaster=true;if(inView){at.setFromMatrixPosition(node.matrixWorld);items.push({id,order:node.renderOrder,transparent:material.transparent,transmissive:!!transmissive,depth:at.distanceToSquared(cameraAt)});}
      }
    },skipStaticGroup,leaveStaticGroup,staticCellsOn?cellFrame:undefined);
    if(transformIds.length){const rows=new Float64Array(transformRows.length*16);for(let i=0;i<transformRows.length;i++)rows.set(transformRows[i],i*16);resources.push({kind:"drawTransforms",id:"drawTransforms",ids:transformIds,matrices:uploadBytes(new Uint8Array(rows.buffer))});}
    renderer.hbStaticSkips=staticSkips;renderer.hbStaticCellSkips=cellSkips;
    if(hostActive){let unseen=null;for(const g of hostLoose){const h=hostGroups.get(g);if(h&&h.seen!==hostFrame)(unseen??=[]).push(g);}if(unseen)for(const g of unseen)hostDemote(g);
     // Promotions are applied in groups (at least 256 waiting, or the oldest waiting 60 encodes) so sets are not re-sent
     // every frame while the camera reveals new groups; only groups visited this encode (current draw ids) move.
     let oldest=Infinity;for(const p of hostPending.values())oldest=Math.min(oldest,p.since);
     // Draws of groups promoted now leave this frame's lists: their set already holds them.
     const promoted=new Set();if(hostPending.size>=256||hostFrame-oldest>=60)for(const [g,p] of hostPending){if(p.seen===hostFrame){hostPending.delete(g);if(!g.hbHost&&g.parent)hostPromote(p,promoted,probes.length>0);}else if(hostFrame-p.seen>120)hostPending.delete(g);}
     hostContainPending();
     // Their member draw updates are not sent either (the host would build each record only to remove it again).
     if(promoted.size){let n=0;for(const item of items)if(!promoted.has(item.id))items[n++]=item;items.length=n;n=0;for(const draw of updates)if(!promoted.has(draw.id))updates[n++]=draw;updates.length=n;for(const record of shadowRecords){let k=0;for(const id of record.casters)if(!promoted.has(id))record.casters[k++]=id;record.casters.length=k;}{let k=0;for(const e of probeDraws)if(!promoted.has(e.id))probeDraws[k++]=e;probeDraws.length=k;}for(const id of promoted)seen.delete(id);}
     if(hostEmit(items,updates,seen,resources,used,shadowRecords,probes.length?probeDraws:null))needsGlobalProbes=true;hostEmit2D(items,updates,seen,resources,used);}
    renderer.hbHostStats={groups:hostGroups.size,sets:hostSets.size,sets2D:hostSets2D.size,runs2D:hostRuns2D.length,pending:hostPending.size};
    const phase=item=>item.transmissive?1:item.transparent?2:0;items.sort((a,b)=>phase(a)-phase(b)||a.order-b.order||(a.transmissive||a.transparent?b.depth-a.depth:a.depth-b.depth)||a.id.localeCompare(b.id));
    linePool.end(),pointPool.end();
    if(spriteCandidates.size)emitSpriteDraws(items,updates,seen,resources,used);releaseSpriteInstances();
    const order=items.map(item=>item.id),lightSignature=JSON.stringify(lights),remove=removedDraws(seen);for(const id of remove){previous.delete(id);if(!batchedSprites.has(id))drawHistory.delete(id);}batchedSprites.clear();
    const rect=viewport,bg=scene.background?.isColor?scene.background:clearColor;
    const data={transmission:items.some(item=>item.transmissive),width:canvas.width,height:canvas.height,...((renderScale!==1||stereoSize)&&!platform.embedded?{output:outputSize,upscaleSharpness:resolution.sharpness,...(renderer.hbPostSettings?.temporalUpscale?{temporalUpscaling:true}:{})}:{}),...(displaySettings?{display:displaySettings}:{}),...(rayMaterialUpdates.length?{rayMaterials:rayMaterialUpdates.splice(0)}:{}),...(rayKeep?{rayTracing:{...sceneRays,paused:!renderer.hbPostSettings?.rayTraced}}:{}),updates,remove,viewProjection:clipDepth.clone().multiply(projectionView).toArray(),clear:[...bg.clone().convertLinearToSRGB().toArray(),clearAlpha],eye:[...cameraAt.toArray(),1],viewDirection:[...cameraBack.toArray(),camera.isOrthographicCamera?1:0],ambient,fog:scene.fog?[...scene.fog.color.toArray(),scene.fog.density||0]:[0,0,0,0],fogRange:scene.fog?[scene.fog.near||0,scene.fog.far||100000,0,0]:[0,0,0,0],viewport:rect.x===0&&rect.y===0&&rect.z===width&&rect.w===height?[0,0,canvas.width,canvas.height]:[rect.x*ratio,canvas.height-(rect.y+rect.w)*ratio,rect.z*ratio,rect.w*ratio],exposure:renderer.toneMappingExposure};
    const shadows=shadowRecords.map(s=>s.packed),casters=shadowRecords.map(s=>s.casters),shadowSignature=JSON.stringify(shadows),casterSignature=JSON.stringify(casters);data.shadowRefresh=oldShadows!==shadowSignature||oldCasters!==casterSignature||updates.some(draw=>!draw.particles&&!draw.effect)||resources.length>0||parameters.length>0||poses.length>0||animatedCaster;if(oldShadows!==shadowSignature){data.shadows=shadows;oldShadows=shadowSignature;}if(oldCasters!==casterSignature){data.shadowCasters=casters;oldCasters=casterSignature;}
    data.shadowRefreshLayers=shadowCache.prepare(shadowRecords,resources,parameters,poses,remove);data.shadowRefresh=data.shadowRefreshLayers.length>0;
    if(materialsPending){data.shadowRefresh=true;delete data.shadowRefreshLayers;}
    const probeSceneChanged=updates.some(draw=>!draw.particles&&!draw.effect)||transformIds.length>0||resources.length>0||parameters.length>0||poses.length>0||animatedCaster;
    const probeIds=new Set(probes.map(p=>p.id));for(const id of probeCache.keys())if(!probeIds.has(id))probeCache.delete(id);
    data.probes=probes.map(probe=>{
      const p=probe.p,key=probeCaptureKey(probe,[lights,ambient,bg.toArray(),scene.userData.resolvedEnvironment]),old=probeCache.get(probe.id),refresh=old!==key||p.refreshMode==='onChange'&&(probeSceneChanged||data.shadowRefresh);
      const record={id:probe.id,size:p.resolution,bounces:p.bounces,refresh};if(refresh){record.eye=[...probe.center,1];record.clear=[...bg.toArray(),1];record.faces=probeCaptureViews(probe).map(view=>{const f=new THREE.Frustum().setFromProjectionMatrix(view.projection);return {viewProjection:clipDepth.clone().multiply(view.projection).toArray(),draws:probeDraws.filter(d=>{if(d.set)return !d.set.box||f.intersectsBox(d.set.box);if(p.excludeOwner&&d.node.userData.objectId===probe.owner)return false;if(d.sky||d.deformed||!d.node.frustumCulled)return true;const b=reflectionProbeMeshBounds(d.node,probeBounds);return b?f.intersectsBox(b):f.intersectsObject(d.node);}).map(d=>d.id)};});probeCache.set(probe.id,key);}return record;
    });
    const globalBindings=needsGlobalProbes?selectReflectionProbes(probes,null,null,Infinity,probeCandidateIndex):[];if(JSON.stringify(globalBindings)!==globalProbeStamp)data.globalProbeBindings=globalBindings;
    data.skyCapture=skyCapture?{key:skyCapture.key,size:skyCapture.size,intensity:skyCapture.intensity,tint:skyCapture.tint,clear:skyCapture.clear,faces:probeCaptureViews({center:[0,0,0],p:{near:.1,far:1000000}}).map(view=>clipDepth.clone().multiply(view.projection).toArray()),draws:skyDraws}:null;
    const sky=scene.userData.skyHDRI;data.skyEnvironment=null;if(sky?.texture&&sky.intensity>0){const texture=textureResource(sky.texture,resources);used.textures.add(texture);data.skyEnvironment={texture,size:sky.resolution||128,rotation:sky.rotation,intensity:sky.intensity};}data.rasterLightCulling=renderer.hbRasterLightCulling!==false;
    if(scissorTest)data.scissor=[scissor.x*ratio,canvas.height-(scissor.y+scissor.w)*ratio,scissor.z*ratio,scissor.w*ratio];
    if(explicitClear){data.clear=explicitClear;data.viewportClear=[...bg.toArray(),clearAlpha];explicitClear=null;}
    if(!Array.isArray(oldOrder)||oldOrder.length!==order.length||oldOrder.some((v,i)=>v!==order[i])){data.order=order;oldOrder=order;}if(oldLights!==lightSignature){data.lights=lights;oldLights=lightSignature;}data.release=Object.fromEntries(Object.entries(released).map(([kind,ids])=>{const keys=[...ids].filter(id=>!used[kind].has(id));ids.clear();return [kind,keys];}));shadowCache.release(data.release);if(hostReleased.length)data.release.cullSets=hostReleased.splice(0);const fog=scene.userData.resolvedEnvironment?.fog;if(fog&&!fog.legacy){data.fog=[...fog.color.slice(0,3),fog.density];data.fogRange=[fog.startDistance,fog.cutoffDistance,0,0];data.heightFog=[1,fog.heightFalloff,fog.height,fog.maxOpacity];}const nature=naturePacket(scene,camera,cameraAt,renderer.hbTime||0,lights,ambient);data.nature=nature.values;if(nature.fog){data.fog=[...nature.fog.color,nature.fog.density];data.fogRange=[0,1e6,0,0];data.heightFog=[2,0,0,1];data.clear=[...new THREE.Color(...nature.fog.color).convertLinearToSRGB().toArray(),1];}data.volumetricFog=nature.fog?null:volumetricFogPacket(scene.userData.resolvedEnvironment,renderer.hbQuality,cameraAt,moved?drawOrigin.toArray():undefined);const bloom=renderer.hbBloomSettings;data.bloom=bloom?[bloom.bloomThreshold,bloom.bloomStrength,bloom.bloomRadius,bloom.bloomResolutionScale]:null;data.screenEffects=renderer.hbScreenSettings||null;if(renderer.hbKeepDisplayColors)data.keepDisplayColors=true;if(screenFracture)data.screenFracture=screenFracture;if(denseGroups.size)data.dense={pixels:renderer.hbDensePixels??densePixelError[quality]??1,occlusion:renderer.hbDenseOcclusion!==false};data.distanceFieldScene="";const distanceTexture=prepareDistanceFieldAO(renderer,scene,renderer.hbPostSettings||{},data.screenEffects||{ambientAO:[0,0,0,0]});if(distanceTexture){data.distanceFieldScene=textureResource(distanceTexture,resources);used.textures.add(data.distanceFieldScene);}data.geometryScene="";data.pathEnvironmentScene="";if(!data.screenEffects?.path[0])renderer.hbPathState?.reset();if(data.screenEffects&&(data.screenEffects.geometry[0]>0||data.screenEffects.path[0]>0)){renderer.hbGeometryWorld??=new GeometryGIWorld();const p=bindTransport(data.screenEffects,renderer.hbGeometryWorld,scene);if(data.screenEffects.path[0]>0){renderer.hbPathState??=new ProgressivePathState();renderer.hbPathState.prepare(data.screenEffects,renderer.hbGeometryWorld);}const filterKey=pathFilterKey(data.screenEffects,renderer.hbGeometryWorld);if(renderer.hbFilterKey!==filterKey)data.screenEffects.pathFilter[2]=0;renderer.hbFilterKey=filterKey;data.screenEffects.rayPrograms=p.rayInfo.programs||[];data.screenEffects.noTransmission=p.rayInfo.transmission===false;data.geometryScene=textureResource(renderer.hbGeometryWorld.texture,resources);used.textures.add(data.geometryScene);if(renderer.hbGeometryWorld.environmentTexture){data.pathEnvironmentScene=textureResource(renderer.hbGeometryWorld.environmentTexture,resources);used.textures.add(data.pathEnvironmentScene);}data.screenEffects.geometryInfo=[p.width,p.height,p.nodeCount,p.triangleOffset];data.screenEffects.geometryLimits[2]=p.lightsOffset;data.screenEffects.geometryLimits[3]=p.lightCount;}else if(renderer.hbGeometryWorld){renderer.hbGeometryWorld.dispose();renderer.hbGeometryWorld=null;renderer.hbPathState?.reset();}data.postProcess=renderer.hbPostSettings?packedPostProcess(renderer.hbPostSettings,renderer.hbTime||0,camera):null;if(renderer.hbLdrAntiAliasing>0)data.ldrAntiAliasing=renderer.hbLdrAntiAliasing;const lut=scene.userData.hbPostLookup?.(renderer.hbPostSettings?.colorLookup);data.postLookup=lut?textureResource(lut,resources):'';if(data.postLookup)used.textures.add(data.postLookup);if(data.postProcess){data.postProcess.lookup[1]=lookupSize(lut);data.postProcess.adapt[2]=Math.min(.1,Math.max(0,(renderer.hbTime||0)-(renderer.hbPostTime||0)));data.postProcess.adapt[3]=renderer.hbPostScene===scene&&renderer.hbPostCamera===camera&&(renderer.hbTime||0)>=(renderer.hbPostTime||0)?1:0;}renderer.hbPostTime=renderer.hbTime||0;renderer.hbPostScene=scene;renderer.hbPostCamera=camera;data.passes2d=offscreenPasses.splice(0);data.particles=particleCommands.splice(0);if(effectCommands.length)data.effects=effectCommands.splice(0);data.parameters=parameters;data.poses=poses;data.time=renderer.hbTime||0;lastUpdateCount=updates.length;lastTransformCount=transformIds.length;
    if(crowdCommands.length||crowdStats){const packed=v=>ArrayBuffer.isView(v)?uploadBytes(new Uint8Array(v.buffer,v.byteOffset,v.byteLength)):Array.isArray(v)?v.map(packed):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,packed(x)])):v;if(occlusion.active)crowdCommands.unshift({kind:'crowdOccluders',id:'crowdOccluders',width:occlusion.width,height:occlusion.height,near:occlusion.near,view:occlusion.view.toArray(),projection:occlusion.projection.toArray(),depth:occlusion.eroded});for(const c of crowdCommands.splice(0))resources.push(packed(c));}
    return {resources,data};
  }
  const setRenderScale=next=>{next=Math.round(next*100)/100;if(next===renderScale||stereoSize)return;renderScale=next;renderer.setSize(...windowSize,false);};
  const applyQuality=level=>{quality=level;qualityShadowScale=[.25,.5,1,1][level];};
  // Render scale and quality follow the GPU time (adaptive-quality.js); a running measurement decides the level first.
  const adaptResolution=ms=>{if(qualityChoice){const level=qualityChoice.sample(ms);if(qualityChoice.done){const {finish,measured}=qualityChoice;qualityChoice=null;applyQuality(level);finish?.(qualityLevels[level],measured);}else applyQuality(level);return;}
    if(adaptive.sample(ms)){setRenderScale(adaptive.scale);applyQuality(adaptive.quality);}};
  const renderer={hbBackend:'d3d11',hbDisplayCounts:false,hbTextureLimits:{maxTextureDimension2D:16384,maxTextureDimension3D:2048,maxTextureArrayLayers:2048},hbBloomSettings:null,hbBloom(){return {render(r,scene,camera,objects){return nearOrigin(scene,camera,()=>this.renderMoved(r,scene,camera,objects));},renderMoved(r,scene,camera,objects){const volume=activeView?.overlay?null:postProcessSettings(objects,camera.getWorldPosition(new THREE.Vector3()).add(moved?drawOrigin:new THREE.Vector3()),scene.userData.hbPostWorld,true)||((raysOn()||temporalUpscaling())&&!activeView?.overlay?neutralPostSettings():null);if(volume)camera.userData.hbVolumeRule?.(volume);r.hbRasterLightCulling=volume?.rasterLightCulling!==false;if(volume){volume.rayTraced=raysOn()&&!volume.pathTracingEnabled?sceneRays:null;volume.temporalUpscale=temporalUpscaling();if(volume.temporalUpscale)volume.antiAliasing='none';}if(volume&&quality<2){volume.aoEnabled=false;volume.motionBlurEnabled=false;if(quality===0){volume.dofEnabled=false;if(volume.antiAliasing==='taa')volume.antiAliasing='fxaa';}}const aaOnly=volume?.antiAliasing==='fxaa'&&volume.aaStrength>0&&!volume.rayTraced&&!volume.temporalUpscale&&!postProcessActive({...volume,antiAliasing:'none'});r.hbLdrAntiAliasing=aaOnly?volume.aaStrength:0;r.hbPostSettings=!aaOnly&&(postProcessActive(volume)||volume?.rayTraced||volume?.temporalUpscale)?volume:null;r.hbKeepDisplayColors=!!(r.hbPostSettings&&(volume.rayTraced||volume.temporalUpscale)&&!postProcessActive({...volume,rayTraced:null,temporalUpscale:false,antiAliasing:'none'}));scene.userData.hbBeforeLighting?.(r.hbPostSettings);r.hbBloomSettings=r.hbPostSettings?.bloomEnabled?r.hbPostSettings:null;const state=r.hbScreenState??=new ScreenFrameState();const areaKey=viewport.x+":"+viewport.y;if(r.hbScreenArea!==areaKey){state.reset();r.hbPathState?.reset();r.hbScreenArea=areaKey;}const frame=screenEffectsEnabled(r.hbPostSettings)?state.begin(camera,r.hbPostSettings,viewport.z*ratio,viewport.w*ratio,r.hbTime||0,scene,true):null;r.hbScreenSettings=frame?.packed||null;if(frame?.pathReset)r.hbPathState?.reset();if(frame)configurePathLens(frame.packed,camera,r.hbPostSettings);if(frame)r.hbScreenSettings.camera=packedPostProcess(r.hbPostSettings,r.hbTime||0,camera).camera;else state.reset();let pathState,geometry;const commit=success=>{if(frame?.packed.path[0]>0)pathState?.commit(frame.packed,success);geometry?.commit(success);frame?.end(success);};try{const job=r.render(scene,camera);pathState=r.hbPathState;geometry=r.hbGeometryWorld;if(job)job.then(()=>commit(!r.hbPathPreparation?.pending&&!r.hbPathPreparation?.error),()=>commit(false));else commit(true);}catch(error){commit(false);throw error;}},disposeRenderer(r){r.hbPostSettings=null;r.hbBloomSettings=null;},dispose(){renderer.hbPostSettings=null;renderer.hbBloomSettings=null;}};},capabilities:{maxTextureSize:16384},hbMaskTarget:native2DTarget,hbShadowTarget:native2DTarget,hbMaskMaterial:nativeMaskMaterial,hbShadowMaterials:nativeShadowMaterials,domElement:canvas,info,shadowMap:{enabled:false},xr:{enabled:false},toneMappingExposure:1,autoClear:true,
    hbEffects:{supported:capabilities.backend==='D3D12',queue:command=>{effectCommands.push(command);},stats:()=>effectStats,async read(id,emitter=0,limit=100000){await renderer.hbFinishFrame();return send('effectRead',{id,emitter,limit});}},
    // uploadBytes values are typed arrays under the keys named in bytes; rayTraced asks for the posed stand-ins of rays.
    hbCrowds:{supported:capabilities.backend==='D3D12',get rayTraced(){return raysOn();},queue:command=>{crowdCommands.push(command);},stats:()=>crowdStats},
    hbNativeParticles:nativeParticles,hbQueueParticles:command=>{if(disposed)throw Error('DirectX 렌더러가 닫혔어요.');particleCommands.push(command);},hbParticles:(group,p,map)=>new NativeParticleSimulation(renderer,group,p,map),
    hbPrepareParticles:sorting=>particlePreparation.prepare(sorting),
    async hbParticleEvents(id){await this.hbFinishFrame();return send('particleEvents',{commands:particleCommands.splice(0),pool:id});},
    async hbParticleCount(id){await this.hbFinishFrame();let result=await send('particles',{commands:particleCommands.splice(0),count:id});while(result.pending){await new Promise(resolve=>setTimeout(resolve,25));result=await send('particles',{commands:[],count:id});}return result.count;},
    hbMaterial:(data,options)=>createNativeMaterial(THREE,data,{...options,renderer}),hbProjectile:createNativeProjectileMaterial,
    getPixelRatio:()=>ratio,setPixelRatio(value){baseRatio=platform.embedded?globalThis.devicePixelRatio||1:value;this.setSize(...windowSize,false);},
    // Player options from the game (Set Display Settings) override the scene's runtime settings.
    hbSetPlayerSettings(settings){playerSettings=settings&&typeof settings==='object'?settings:null;this.hbSetQuality(sceneQuality);this.hbSetDisplay(sceneDisplay);this.hbSetResolution(sceneResolution);},
    hbSetQuality(level='epic'){sceneQuality=level;level=playerSettings?.quality??level;sceneLevel=Math.max(0,qualityLevels.indexOf(level));if(!qualityChoice)applyQuality(adaptive.adaptQuality?Math.min(sceneLevel,adaptive.quality):sceneLevel);},
    get hbQuality(){return qualityLevels[quality];},
    hbSetResolution(options={}){sceneResolution=options;let {scale=1,dynamic=false,min=.5,targetMs=0,sharpness=.4,upscaling='off',upscaler='temporal',flat=false,adaptQuality=false,minQuality='low'}={...options,...(Number.isFinite(playerSettings?.screenPercentage)?{scale:playerSettings.screenPercentage/100}:{}),...gameAdaptive};if(platform.embedded)return;const unit=v=>Math.min(2,Math.max(.25,Number.isFinite(v)?v:1));const mode=gameUpscaling?.mode??upscaling;upscaler=gameUpscaling?.upscaler??upscaler;scale=Math.min(upscaleRatios[mode]??unit(scale),[.5,.71,.87,2][sceneLevel]);resolution={mode:upscaleRatios[mode]?mode:'off',upscaler,flat,scale,dynamic:!!dynamic,min:Math.min(scale,unit(min)),targetMs:Number.isFinite(targetMs)?targetMs:0,sharpness:Math.min(1,Math.max(0,Number.isFinite(sharpness)?sharpness:.4))};adaptive.configure({targetMs:Number(globalThis.process?.env?.HB_ADAPTIVE_TARGET_MS)||resolution.targetMs,scale:resolution.scale,minScale:resolution.min,quality:sceneLevel,minQuality:Math.max(0,qualityLevels.indexOf(minQuality)),adaptScale:resolution.dynamic,adaptQuality});setRenderScale(adaptive.scale);if(!qualityChoice)applyQuality(adaptive.quality);},
    // set: values that replace the level settings (null goes back to them); measure: picks a level from the current view.
    hbAdaptiveQuality:{set(options){gameAdaptive=options;renderer.hbSetResolution(sceneResolution);},measure(targetMs,finish){qualityChoice=Object.assign(new QualityChoice(3,targetMs),{finish});applyQuality(3);},get:()=>({...adaptive.state(),quality:qualityLevels[quality],renderScale,measuring:!!qualityChoice})},
    hbSetDisplay(options={}){sceneDisplay=options;let {gamma=1,brightness=1,hdr=false}={...options,...(playerSettings?Object.fromEntries(['gamma','brightness','hdr'].filter(key=>playerSettings[key]!==undefined).map(key=>[key,playerSettings[key]])):{})};if(platform.embedded)return;const g=Math.min(2.5,Math.max(.5,Number.isFinite(gamma)?gamma:1)),b=Math.min(2,Math.max(.5,Number.isFinite(brightness)?brightness:1));const colorblind=Math.max(0,Math.min(3,Math.round(Number(playerSettings?.colorblind)||0)));displaySettings=g===1&&b===1&&!hdr&&!colorblind?null:{gamma:g,brightness:b,hdr:!!hdr,colorblind};},
    // {reflections,shadows,globalIllumination,distance}; everything off costs nothing. hbRayTracing says what really runs.
    // game: true is the Set Ray Tracing node; it wins over the level's settings until it is set to null.
    hbSetRayTracing(options,game=false){if(game)gameRays=options;else levelRays=options||{};options=gameRays||levelRays;const on=k=>options?.[k]===true;sceneRays=on('reflections')||on('shadows')||on('globalIllumination')?{reflections:on('reflections'),shadows:on('shadows'),globalIllumination:on('globalIllumination'),distance:Number.isFinite(options.distance)?Math.min(100000,Math.max(1,options.distance)):300}:null;},
    get hbRayTracing(){const known=stats.rayTracing||capabilities?.rayTracing||{supported:false,reason:'이 실행 환경은 레이 트레이싱을 지원하지 않아요.'};return {...known,requested:!!sceneRays,active:!!known.active};},
    // {mode:'off'|'quality'|'balanced'|'performance',upscaler:'temporal'|'spatial'} from the Set Upscaling node; null goes back to the level.
    hbSetUpscaling(options){gameUpscaling=options&&upscaleRatios[options.mode]!==undefined||options?.mode==='off'?{mode:options.mode,upscaler:options.upscaler}:null;this.hbSetResolution(sceneResolution);},
    get hbUpscaling(){const temporal=stats.temporalUpscaled===true,scaled=renderScale<1&&!platform.embedded&&capabilities?.backend==='D3D12';return {mode:resolution.mode||'off',active:scaled?(temporal?'temporal':'spatial'):'off',reason:scaled&&!temporal&&resolution.mode!=='off'&&resolution.upscaler!=='spatial'?temporalBlocked()||'':platform.embedded?'편집기 화면은 원래 해상도로 그려요. 플레이할 때 적용돼요.':capabilities?.backend!=='D3D12'?'Direct3D 12 그래픽이 아니라서 업스케일을 쓸 수 없어요.':'',renderWidth:canvas.width,renderHeight:canvas.height,outputWidth:outputSize[0],outputHeight:outputSize[1],milliseconds:stats.upscaleMilliseconds||0};},
    // VR: both eyes side by side at this size, whatever the window size is; null goes back to the window (vr-rendering.js).
    hbSetStereoSize(size){if(size?.[0]===stereoSize?.[0]&&size?.[1]===stereoSize?.[1])return;stereoSize=size?[...size]:null;renderScale=1;this.setSize(...windowSize,false);if(!size)this.hbSetResolution(sceneResolution||{});},
    get hbResolution(){return {renderScale,internal:[canvas.width,canvas.height],output:outputSize,dynamic:resolution.dynamic};},
    setSize(w,h,style=false){windowSize=[w,h];outputSize=[Math.max(1,Math.round(w*baseRatio)),Math.max(1,Math.round(h*baseRatio))];ratio=stereoSize?1:baseRatio*renderScale;[width,height]=stereoSize||windowSize;canvas.width=Math.max(1,Math.round(width*ratio));canvas.height=Math.max(1,Math.round(height*ratio));viewport.set(0,0,width,height);scissor.copy(viewport);if(style){canvas.style.width=w+'px';canvas.style.height=h+'px';}},getSize:target=>target.set(width,height),getDrawingBufferSize:target=>target.set(canvas.width,canvas.height),
    getViewport:target=>target.copy(viewport),setViewport(x,y,w,h){if(x?.isVector4)viewport.copy(x);else viewport.set(x,y,w,h);},getScissor:target=>target.copy(scissor),setScissor(x,y,w,h){if(x?.isVector4)scissor.copy(x);else scissor.set(x,y,w,h);},getScissorTest:()=>scissorTest,setScissorTest:value=>scissorTest=value,
    getClearColor:target=>target.copy(clearColor),getClearAlpha:()=>clearAlpha,setClearColor(value,alpha=1){clearColor.set(value);clearAlpha=alpha;},clear(){if(renderTarget){offscreen(new THREE.Scene(),new THREE.OrthographicCamera(-1,1,1,-1),true);return;}explicitClear=[...clearColor.clone().convertLinearToSRGB().toArray(),clearAlpha];},getRenderTarget:()=>renderTarget,setRenderTarget(target){if(target&&!target.texture?.userData.hbNativeTarget)throw Error('DirectX 2D 렌더 타깃을 확인하세요.');renderTarget=target;},
    hbPruneCameraViews:pruneCameraContexts,
    hbWithCameraView:useCameraContext,
    hbSetCameraView(id,index,count,rect,polygon=null,overlay=false){if(!captureViews)throw Error('카메라 출력 묶음이 필요해요.');activeView={id,index,count,rect:[rect.x*ratio,canvas.height-(rect.y+rect.height)*ratio,rect.width*ratio,rect.height*ratio],polygon:polygon?polygon.map(([x,y])=>[x*canvas.width,y*canvas.height]):null,overlay:!!overlay};},
    hbCaptureViews(ids,draw){if(frameJob||captureViews)throw Error('DirectX 이전 프레임 전송이 진행 중이에요.');const entries=[];captureViews={ids,entries};pruneCameraContexts(ids);
      try{draw();if(entries.length!==ids.length)throw Error('카메라 출력 수가 일치하지 않아요.');}
      catch(error){for(const entry of entries)entry.reject(error);captureViews=activeView=null;throw error;}
      captureViews=activeView=null;frameJob=(async()=>{try{for(const entry of entries){await entry.submit();entry.resolve();}}catch(error){for(const entry of entries)entry.reject(error);throw error;}})();frameJob.catch(onError);return frameJob;
    },
    render(scene,camera){if(renderTarget){offscreen(scene,camera);return;}if(frameJob)throw Error('DirectX 이전 프레임 전송이 진행 중이에요.');const packet=nearOrigin(scene,camera,()=>encode(scene,camera));if(platform.embedded)embed(packet.data);
      // Capture immutable commands now: the next view may change scene uniforms and passes.
      const view=activeView;if(view)packet.data.cameraView={id:view.id,index:view.index,ids:captureViews.ids,rect:view.rect,...(view.polygon?{polygon:view.polygon}:{}),...(view.overlay?{overlay:true}:{})};
      const json=view?JSON.stringify(packet.data):undefined,batches=view?[...nativeUploadBatches(packet.resources,4*1024*1024,{binary:binaryUploads})]:null;
      const submit=async()=>{for(const batch of batches||nativeUploadBatches(packet.resources,4*1024*1024,{binary:binaryUploads})){await send('upload',batch.data,batch.json,batch.buffers);uploadTotals.packets++;uploadTotals.bytes+=batch.bytes;uploadTotals.maxPacketBytes=Math.max(uploadTotals.maxPacketBytes,batch.bytes);}stats=await send('frame',packet.data,json);effectStats=stats.effects||{};crowdStats=stats.crowds||null;adaptResolution(stats.gpuTimeMs);if(packet.data.globalProbeBindings)globalProbeStamp=JSON.stringify(packet.data.globalProbeBindings);if(stats.shaderPreparation?.raster?.basePending)maskPassCache.clear();renderer.hbPathPreparation=updateNativePathPreparation(renderer.hbPathPreparation,stats.shaderPreparation);pollNativePathPreparation(renderer,()=>send('prepareStatus',{}));info.render.calls=stats.calls;info.memory.geometries=stats.meshes;info.memory.textures=stats.textures;};
      if(view){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});promise.catch(()=>{});captureViews.entries.push({submit,resolve,reject});return promise;}
      frameJob=submit();frameJob.catch(onError);return frameJob;
    },
    get hbFrameBusy(){return !!frameJob;},
    // Numbers of the last drawn frame as the host sent them: gpuTimeMs, gpuStages, calls, videoMemoryBytes.
    get hbFrameStats(){return stats;},
    hbSetScreenFracture(f){screenFracture=f&&typeof f==='object'&&Number.isSafeInteger(f.id)&&f.id>0&&['capture','animate'].includes(f.phase)?{id:f.id,phase:f.phase,time:Math.max(0,Number.isFinite(f.time)?f.time:0),duration:Number.isFinite(f.duration)&&f.duration>0?Math.min(60,f.duration):1.2}:null;},
    hbPlaceSurface(data){return surface?send('placement',data):Promise.resolve();},
    hbSurfaceInfo(){return surface?send('surfaceInfo',{}):Promise.resolve(null);},
    async hbFinishFrame(){if(!frameJob)return;const job=frameJob;try{await job;}finally{frameJob=null;}},
    async hbReleaseScene(){particlePreparation.reset();try{await this.hbFinishFrame();await send('reset',{});}finally{pruneCameraContexts([]);clearDisposalSubscriptions();probeCandidateIndex.update([]);cancelGPUPathPreparation(this.hbPathPreparation);this.hbPathPreparation=null;linePool.dispose(),pointPool.dispose();this.hbDistanceFields?.dispose();this.hbDistanceFields=null;this.hbGeometryWorld?.dispose();this.hbGeometryWorld=null;for(const effect of [...nativeParticles])effect.dispose();particleCommands.length=effectCommands.length=crowdCommands.length=0;effectStats={};crowdStats=null;this.hbPostSettings=null;this.hbBloomSettings=null;this.hbScreenSettings=null;this.hbScreenState?.reset();renderTarget=null;offscreenResources.length=offscreenPasses.length=0;maskPassCache.clear();probeCache.clear();globalProbeStamp=null;for(const ids of Object.values(offscreenUsed))ids.clear();geometries.clear();textures.clear();sharedTextureGroups.clear();denseGroups.clear();programs.clear();instances.clear();deformations.clear();previous.clear();drawHistory.clear();staticDrawEpoch++;spriteInstances.clear();spriteCandidates.clear();batchedSprites.clear();for(const ids of Object.values(released))ids.clear();oldOrder=oldLights=oldShadows=oldCasters='';shadowCache.clear();}},
    hbDiagnostics:()=>({adaptiveQuality:renderer.hbAdaptiveQuality.get(),occlusion:{...occlusion.stats},cameraViews:cameraContexts.size,compositionBytes:stats.cameraViewBytes||0,uploadBatching:{...uploadTotals},lineMeshes:linePool.entries.size,resourceSubscriptions:subscriptions.size,backend:capabilities.backend||'D3D11',requestedBackend:capabilities.requestedBackend||'d3d11',backendFallback:capabilities.fallback||null,nativeCommandLists:capabilities.nativeCommandLists??false,device:capabilities.device||null,adapterVendor:capabilities.adapterVendor??null,adapterDevice:capabilities.adapterDevice??null,adapterDedicatedBytes:capabilities.adapterDedicatedBytes??null,software:capabilities.software??null,probeCandidates:probeCandidateIndex.info(),distanceFields:renderer.hbDistanceFields?.state()||null,pathSamples:renderer.hbPathState?.samples||0,pathNormalFootprint:renderer.hbScreenSettings?.pathNormalMode||0,pipelinePreparation:nativePathPreparationInfo(renderer.hbPathPreparation),rayGeometry:sharedRayInfo(renderer.hbGeometryWorld?.packed),bvh:renderer.hbGeometryWorld?{refits:renderer.hbGeometryWorld.bvhRefits,rebuilds:renderer.hbGeometryWorld.bvhRebuilds}:null,info:{calls:stats.calls},memory:{geometries:stats.meshes,textures:stats.textures},...stats,shaderCompilation:stats.shaderCompilation?Object.fromEntries(['compilations','cacheHits','cacheMisses','cacheEvictions','cacheBytes','cacheBudgetBytes','lastCompileMS','totalCompileMS','sourceBuilds'].map((key,i)=>[key,stats.shaderCompilation[i]])):null,shaderDiskCache:stats.shaderDiskCache?Object.fromEntries(['hits','misses','writes','evictions','lastScannedBytes','budgetBytes','invalid','errors','busy','configured'].map((key,i)=>[key,key==='configured'?Boolean(stats.shaderDiskCache[i]):stats.shaderDiskCache[i]])):null,drawUpdates:lastUpdateCount,drawTransforms:lastTransformCount,constantBuffers:3,maskCachedTargets:maskPassCache.size,probeCachedCaptures:probeCache.size,shadowTrackedDraws:shadowCache.draws.size,shadowTrackedResources:shadowCache.resources.size,automaticReadbacks:0}),
    async hbCaptureRGBA(){await this.hbFinishFrame();const result=await send('capture',{});return {width:result.width,height:result.height,rgba:Uint8Array.from(result.rgba)};},
    async hbCapture(){await this.hbFinishFrame();const result=await send('capture',{}),off=createPixelCanvas();off.width=result.width;off.height=result.height;off.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(result.rgba),result.width,result.height),0,0);return off.toDataURL('image/png');},
    dispose(){if(disposeJob)return disposeJob;if(disposed)return Promise.resolve();disposeJob=(async()=>{const errors=[];try{try{await this.hbReleaseScene();}catch(error){errors.push(error);}try{await send('dispose',{});}catch(error){errors.push(error);}}finally{disposed=true;clearDisposalSubscriptions();bridge.removeEventListener('message',receive);globalThis.document?.documentElement?.classList.remove('native-scene');spriteGeometry.dispose();for(const r of pending.values()){clearTimeout(r.timer);r.reject(Error('DirectX 렌더러 종료'));}pending.clear();}if(errors.length)throw new AggregateError(errors,'DirectX 렌더러 종료 실패: '+errors.map(error=>error?.stack||String(error)).join(' | '));})();return disposeJob;}
  };
  renderer.setSize(width,height,false);return renderer;
}

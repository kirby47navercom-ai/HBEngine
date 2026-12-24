import {createHash} from 'node:crypto';
import {normalizeModelImport,tagModelSubassets,applyModelImportTransform} from '../prototype/model-import.js';
import {applyModelOverrides} from '../prototype/model-subasset-overrides.js';
import {hashModelEmbeddedImages,tagModelMaterials} from '../prototype/model-material-extraction.js';
import {applyDenseMesh} from '../prototype/dense-mesh-source.js';
import {rememberAnimationBindPose} from '../prototype/animation-skeleton.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const poseLimit=64*1024*1024,geometryLimit=1024*1024*1024;
const gltfFilters={9728:THREE.NearestFilter,9729:THREE.LinearFilter,9984:THREE.NearestMipmapNearestFilter,9985:THREE.LinearMipmapNearestFilter,9986:THREE.NearestMipmapLinearFilter,9987:THREE.LinearMipmapLinearFilter};
const integer=value=>Number.isInteger(value)&&value>=0;
function glb(source){
  if(source.length<20||source.readUInt32LE(0)!==0x46546c67||source.readUInt32LE(4)!==2||source.readUInt32LE(8)!==source.length)throw Error('GLB 헤더 오류');
  let json,binary,offset=12,index=0;
  while(offset<source.length){
    if(offset+8>source.length)throw Error('GLB 청크 헤더 오류');const size=source.readUInt32LE(offset),type=source.readUInt32LE(offset+4);offset+=8;
    if(size%4||offset+size>source.length)throw Error('GLB 청크 범위 오류');
    if(index===0&&type!==0x4e4f534a)throw Error('GLB 첫 청크는 JSON이어야 해요.');
    if(type===0x4e4f534a){if(index!==0)throw Error('GLB JSON 청크 중복');json=JSON.parse(source.subarray(offset,offset+size).toString('utf8'));}
    else if(type===0x004e4942){if(index!==1||binary)throw Error('GLB BIN 청크 순서 오류');binary=source.subarray(offset,offset+size);}
    offset+=size;index++;
  }
  return {json,binary};
}
function checkHierarchy(nodes){
  const parents=new Uint8Array(nodes.length),roots=[];
  for(const node of nodes){if(!node||typeof node!=='object'||Array.isArray(node))throw Error('glTF 자식 노드 오류');const children=node.children||[];if(!Array.isArray(children)||children.length>10000)throw Error('glTF 자식 노드 오류');for(const child of children){if(!integer(child)||child>=nodes.length)throw Error('glTF 노드 참조 오류');if(parents[child])throw Error('glTF 노드 부모 중복');parents[child]=1;}}
  for(let i=0;i<nodes.length;i++)if(!parents[i])roots.push(i);
  const depth=new Uint16Array(nodes.length);for(const root of roots)depth[root]=1;let visited=0;for(let i=0;i<roots.length;i++){visited++;for(const child of nodes[roots[i]].children||[]){depth[child]=depth[roots[i]]+1;roots.push(child);}}if(visited!==nodes.length)throw Error('glTF 노드 순환');
}

// Reuse the game's loader for hierarchy, skins, names and interpolation. Meshes are
// pose targets only; buffer views are read lazily without fetching textures or URLs.
export async function loadHeadlessModel(project,name,{geometry=false,loadTexture,metadata:explicitMetadata,extract=false,dense=applyDenseMesh}={}){
  // Drawing needs the whole mesh; pose readers keep the small limit.
  const limit=geometry?geometryLimit:poseLimit,limitText=limit/1024/1024+' MiB';
  if(!/\.(gltf|glb)$/i.test(name))throw Error('화면 없는 모델 포즈 로드는 glTF/GLB를 사용하세요: '+name);
  const read=async source=>{const {file,size,bytes:data,readBytes}=await project.read(source);if(size>limit)throw Error('모델 원본은 '+limitText+'까지 지원해요.');const bytes=data??(readBytes?await readBytes():await fs.readFile(file));if(bytes.length>limit)throw Error('모델 원본은 '+limitText+'까지 지원해요.');return bytes;};
  const source=await read(name),{json,binary}=/\.glb$/i.test(name)?glb(source):{json:JSON.parse(source.toString('utf8'))};
  if(json?.asset?.version!=='2.0'||json.asset.minVersion&&json.asset.minVersion!=='2.0')throw Error('glTF 모델 포즈 버전 오류');
  for(const [key,max] of [['nodes',10000],['buffers',1024],['bufferViews',16384],['accessors',16384],['meshes',10000],['skins',1024],['animations',1024]])if(json[key]!==undefined&&(!Array.isArray(json[key])||json[key].length>max))throw Error('glTF 모델 포즈 개수 오류: '+key);
  checkHierarchy(json.nodes||[]);
  for(const accessor of json.accessors||[]){const components={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16}[accessor.type];if(!components||!integer(accessor.count)||accessor.count*components*4>limit)throw Error('glTF 포즈 접근자 크기 오류');}
  if((json.extensionsUsed||[]).includes('EXT_mesh_gpu_instancing'))throw Error('화면 없는 포즈 검사는 GPU 인스턴스 모델을 지원하지 않아요.');
  const buffers=new Map(),resources=new Set();let total=source.length;
  const loadBuffer=index=>{
    if(!buffers.has(index))buffers.set(index,(async()=>{
      const buffer=json.buffers?.[index];if(!buffer||!integer(buffer.byteLength)||!buffer.byteLength||buffer.byteLength>limit)throw Error('glTF 버퍼 길이 오류');let bytes;
      if(buffer.uri===undefined){if(index!==0||!binary||binary.length<buffer.byteLength||binary.length>buffer.byteLength+3)throw Error('glTF BIN 버퍼 길이 오류');bytes=binary.subarray(0,buffer.byteLength);}
      else if(typeof buffer.uri!=='string')throw Error('glTF 버퍼 주소 오류');
      else if(/^data:/i.test(buffer.uri)){if(!/^data:application\/(?:octet-stream|gltf-buffer);base64,/i.test(buffer.uri))throw Error('glTF data 버퍼 형식 오류');const encoded=buffer.uri.slice(buffer.uri.indexOf(',')+1);if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))throw Error('glTF base64 버퍼 오류');bytes=Buffer.from(encoded,'base64');}
      else {const uri=decodeURIComponent(buffer.uri);if(/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(uri)||uri.includes('\\')||/[?#]/.test(uri))throw Error('모델 버퍼는 프로젝트 내부 파일을 사용하세요.');bytes=await read(path.posix.normalize(path.posix.join(path.posix.dirname(name),uri)));}
      if(bytes.length<buffer.byteLength)throw Error('glTF 버퍼가 선언보다 짧아요.');total+=bytes.length;if(total>limit*2)throw Error('모델 버퍼는 모두 합해 '+limit*2/1024/1024+' MiB까지 지원해요.');return bytes.subarray(0,buffer.byteLength);
    })());return buffers.get(index);
  };
  const manager=new THREE.LoadingManager();manager.setURLModifier(()=>{throw Error('화면 없는 포즈 로드는 외부 주소를 읽지 않아요.');});
  const loader=new GLTFLoader(manager);
  // Native texture decoding must also own the WebP extension path.
  if(loadTexture)loader.register(parser=>({name:'EXT_texture_webp',loadTexture:index=>parser.json.textures?.[index]?.extensions?.EXT_texture_webp?parser.plugins.HB_HEADLESS_POSE.loadTexture(index):null}));
  loader.register(parser=>({name:'HB_HEADLESS_POSE',
    loadBufferView:async index=>{const view=json.bufferViews?.[index],offset=view?.byteOffset??0;if(!view||!integer(offset)||!integer(view.byteLength)||!view.byteLength)throw Error('glTF 버퍼 뷰 범위 오류');if(view.extensions?.EXT_meshopt_compression||view.extensions?.KHR_meshopt_compression)throw Error('압축 포즈 버퍼에는 디코더가 필요해요.');const bytes=await loadBuffer(view.buffer);if(offset+view.byteLength>bytes.length)throw Error('glTF 버퍼 뷰 범위 오류');const result=bytes.subarray(offset,offset+view.byteLength);return result.buffer.slice(result.byteOffset,result.byteOffset+result.byteLength);},
    ...(loadTexture?{loadTexture:async index=>{const definition=json.textures?.[index],image=json.images?.[definition?.extensions?.EXT_texture_webp?.source??definition?.source];if(!image)throw Error('glTF 텍스처 원본이 없어요.');let bytes;if(image.bufferView!==undefined)bytes=await parser.getDependency('bufferView',image.bufferView);else if(image.uri?.startsWith('data:')){const comma=image.uri.indexOf(',');if(!image.uri.slice(0,comma).endsWith(';base64'))throw Error('glTF 이미지 인코딩 오류');bytes=Buffer.from(image.uri.slice(comma+1),'base64');}else{const uri=decodeURIComponent(image.uri||'');if(/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(uri)||uri.includes('\\')||/[?#]/.test(uri))throw Error('모델 이미지는 프로젝트 내부 파일을 사용하세요.');bytes=await read(path.posix.normalize(path.posix.join(path.posix.dirname(name),uri)));}const texture=await loadTexture(bytes),sampler=json.samplers?.[definition.sampler]||{};texture.flipY=false;texture.magFilter=gltfFilters[sampler.magFilter]??THREE.LinearFilter;texture.minFilter=gltfFilters[sampler.minFilter]??THREE.LinearMipmapLinearFilter;texture.generateMipmaps=texture.minFilter!==THREE.NearestFilter&&texture.minFilter!==THREE.LinearFilter;texture.wrapS={33071:THREE.ClampToEdgeWrapping,33648:THREE.MirroredRepeatWrapping,10497:THREE.RepeatWrapping}[sampler.wrapS]??THREE.RepeatWrapping;texture.wrapT={33071:THREE.ClampToEdgeWrapping,33648:THREE.MirroredRepeatWrapping,10497:THREE.RepeatWrapping}[sampler.wrapT]??THREE.RepeatWrapping;if(extract)parser.associations.set(texture,{textures:index});resources.add(texture);return texture;}}:geometry?{loadMaterial:async index=>{const definition=json.materials?.[index]||{},material=new THREE.MeshBasicMaterial({transparent:definition.alphaMode==='BLEND',alphaTest:definition.alphaMode==='MASK'?(definition.alphaCutoff??.5):0});resources.add(material);return material;}}:{loadMesh:async index=>{
      const definition=parser.json.meshes[index],group=new THREE.Group();if(!Array.isArray(definition.primitives)||!definition.primitives.length||definition.primitives.length>256)throw Error('glTF 포즈 메시 개수 오류');
      for(const primitive of definition.primitives){const count=primitive.targets?.length||0;if(count>64)throw Error('glTF 모프 타깃 개수 제한64');const geometry=new THREE.BufferGeometry(),material=new THREE.MeshBasicMaterial();resources.add(geometry);resources.add(material);const mesh=definition.isSkinnedMesh?new THREE.SkinnedMesh(geometry,material):new THREE.Mesh(geometry,material);mesh.name=parser.createUniqueName(definition.name||'mesh_'+index);
        if(count){mesh.morphTargetInfluences=Array.from({length:count},(_,i)=>definition.weights?.[i]??0);mesh.morphTargetDictionary=Object.fromEntries(Array.from({length:count},(_,i)=>[definition.extras?.targetNames?.[i]||String(i),i]));}group.add(mesh);
      }return group.children.length===1?group.children[0]:group;
    }})
  }));
  try{const result=await loader.parseAsync(JSON.stringify(json),'');if(!result.scene)throw Error('glTF 기본 장면이 없어요.');for(const scene of result.scenes)scene.traverse(node=>{if(node.skeleton)resources.add(node.skeleton);if(geometry){if(node.geometry)resources.add(node.geometry);for(const m of node.material?(Array.isArray(node.material)?node.material:[node.material]):[])resources.add(m);}});result.scene.userData.headlessResources=resources;let loaded={object:result.scene,animations:result.animations};
    if(extract){
      loaded.sourceHash=createHash('sha256').update(source).digest('hex');
      const {associations,json:parsed}=result.parser;
      tagModelMaterials(result.scene,{format:'gltf',associations,json:parsed,source:name});
      await hashModelEmbeddedImages(result.scene,{
        json:parsed,
        getDependency:async (_type,index)=>{
          const bytes=await loadBuffer(index);
          return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
        }
      });
    }
    tagModelSubassets(result.scene,{format:'gltf',associations:result.parser.associations,json:result.parser.json});let metadata=explicitMetadata;if(metadata===undefined)try{metadata=normalizeModelImport(JSON.parse((await read(name+'.import.json')).toString('utf8')));}catch(error){if(error.code!=='ENOENT')throw error;}if(metadata){if(metadata.sourceHash&&metadata.sourceHash!==createHash('sha256').update(source).digest('hex'))throw Error('모델 원본이 변경됐어요. 다시 가져오세요: '+name);applyModelOverrides(loaded.object,metadata.subassets,{trustedIndices:!!metadata.sourceHash});loaded=applyModelImportTransform(loaded,metadata,{format:'gltf'});if(geometry&&dense&&metadata.settings?.denseMesh)await dense(loaded.object,name);}rememberAnimationBindPose(loaded.object);return loaded;}
  catch(error){for(const resource of resources)resource.dispose();throw error;}
}
export function disposeHeadlessModel(group){const resources=group?.userData.headlessResources;if(resources){for(const resource of resources)resource.dispose();resources.clear();}}

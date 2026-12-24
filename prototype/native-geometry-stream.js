import {DynamicDrawUsage} from 'three';
// Positions/normals change without rebuilding immutable UV/index buffers.
export function geometryStreamStamp(geometry,attributeId,dynamicSupported=false){const p=geometry.attributes.position,n=geometry.attributes.normal,dynamic=!!(dynamicSupported&&p?.usage===DynamicDrawUsage&&p.itemSize===3&&n?.itemSize===3&&n.count===p.count),attributes=Object.entries(geometry.attributes).filter(([name])=>!['shotPosition','skinIndex','skinWeight'].includes(name)),base=[attributeId(geometry.index),geometry.index?.version,dynamic],stamp=a=>a.isInterleavedBufferAttribute?a.data.version:a.version;return{dynamic,layout:JSON.stringify([...base,...attributes.map(([name,a])=>[name,attributeId(a),a.count,a.itemSize,dynamic&&['position','normal'].includes(name)?null:stamp(a)])]),signature:JSON.stringify([...base,...attributes.map(([name,a])=>[name,attributeId(a),a.count,a.itemSize,stamp(a)])])};}
export function packedDynamicVertices(geometry){
  const {position:p,normal:n}=geometry.attributes,plain=a=>!a.isInterleavedBufferAttribute&&!a.normalized&&a.array instanceof Float32Array,out=new Float32Array(p.count*6);let finite=0;
  if(plain(p)&&plain(n))for(let i=0,at=0,a=p.array,b=n.array;i<p.count*3;i+=3,at+=6){out[at]=a[i];out[at+1]=a[i+1];out[at+2]=a[i+2];out[at+3]=b[i];out[at+4]=b[i+1];out[at+5]=b[i+2];}
  else for(let i=0;i<p.count;i++)for(let k=0;k<3;k++){out[i*6+k]=p.getComponent(i,k);out[i*6+3+k]=n.getComponent(i,k);}
  for(let i=0;i<out.length;i++)finite+=out[i]*0;// 0, or NaN when any value is not finite
  if(finite!==0)throw Error('동적 메시 위치·법선이 유한해야 해요.');return out;
}

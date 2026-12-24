// Node materials for hardware ray hits: the instruction lists of ray-materials.js as float rows for native/shaders/RayTracing.hlsl.
// Fields: 0 metal/roughness, 1 base colour/opacity, 2 emission. Normal maps and lobes other than these are not used on ray hits.
import {SRGBColorSpace} from 'three';
import {cachedRayMaterial} from './ray-materials.js';
const registers=24;
// textureId(map) returns the renderer's texture resource id. Result: {rows:[floats], maps:[[row,texture id]]}.
export function packRayMaterial(material,time,textureId){
  const m=cachedRayMaterial(material,time),rows=[],maps=[],head=6;let at=head;
  const programs=[0,1,2].map(field=>{const p=m.programs[field]||[];return p.some(i=>i[1]>=registers||i.slice(4,8).some(r=>r>=registers))?[]:p;});// too wide: the constant value
  for(let field=0;field<3;field++){rows.push(...m.defaults[field].slice(0,4).map(Number),at,programs[field].length,0,0);at+=programs[field].length*3;}
  for(const program of programs)for(const instruction of program){const i=instruction.slice(0,12).map(Number);
    if(i[0]===9){const slot=m.textures[i[8]];if(i[10]!==0){i[0]=0;i[4]=i[5]=i[6]=i[7]=-1;i[8]=i[9]=i[10]=.5;i[11]=1;}// cube, array and volume textures: mid grey
      else{maps.push([rows.length/4+2,textureId(slot.map)]);i[8]=0;i[9]=i[9]&&slot.map.colorSpace!==SRGBColorSpace?1:0;i[10]=i[11]=0;}}
    rows.push(...i);}
  return {rows,maps};
}

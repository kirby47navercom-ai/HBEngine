import * as THREE from 'three';

// Software occlusion culling (Intel MOC / Umbra style, runtime only): the camera's big opaque meshes are rasterized into
// a small CPU depth buffer, then objects whose bounding sphere is fully behind it skip the main pass (shadows still draw).
// Conservative: triangles are written by pixel centre at their farthest vertex depth, then the buffer is eroded by one
// pixel (each pixel keeps the farthest depth of its 3x3 neighbourhood) so occluder edges never over-cover; a tested
// sphere uses its nearest depth and every pixel its screen rect touches.
// ponytail: CPU raster of up to 16 occluders at 128 px wide; a GPU Hi-Z readback if occluder counts must grow.
export class SoftwareOcclusion {
  constructor({width=128,maxOccluders=16,maxTriangles=4000,frameTriangles=6000,minScreenRadius=.08,refreshFrames=30,idleFrames=10}={}){
    Object.assign(this,{width,maxOccluders,maxTriangles,frameTriangles,minScreenRadius,refreshFrames,idleFrames});
    this.height=0;this.depth=null;this.view=new THREE.Matrix4();this.projection=new THREE.Matrix4();this.matrix=new THREE.Matrix4();
    this.p=new THREE.Vector3();this.frame=0;this.refreshAt=0;this.idle=0;this.resting=false;this.candidates=[];this.occluders=new Set();
    this.stats={occluders:0,triangles:0,tested:0,culled:0};this.active=false;
  }
  // Candidate occluders: visible opaque, static-shaped, indexed meshes with few triangles (refreshed every refreshFrames).
  static candidate(node){
    if(!node.isMesh||node.isSkinnedMesh||node.isInstancedMesh||node.morphTargetInfluences?.length||!node.visible||!node.frustumCulled||node.userData.hbStandIn)return false;
    const m=node.material;if(Array.isArray(m)||!m||m.transparent||m.alphaTest>0||m.opacity<1||m.side===THREE.BackSide||m.isShaderMaterial||m.isPointsMaterial||m.isLineBasicMaterial)return false;
    const g=node.geometry,position=g?.attributes?.position;if(!position||g.isInstancedBufferGeometry)return false;
    const triangles=(g.index?g.index.count:position.count)/3;return triangles>=2;
  }
  // always: something besides the caller reads the depth (crowds), so it cannot take frames off.
  begin(scene,camera,aspect,frustum,always=false){
    // Nothing hidden for a while: look again only every idleFrames-th frame. What is hidden is never visible, so the picture stays the same.
    this.idle=this.stats.culled||!this.active&&!this.resting?0:this.idle+1;this.frame++;
    this.active=false;this.occluders.clear();this.stats={occluders:0,triangles:0,tested:0,culled:0};
    if(!camera.isPerspectiveCamera||!(aspect>0))return;
    this.resting=!always&&this.idle>this.idleFrames&&this.frame%this.idleFrames!==0;if(this.resting)return;
    this.height=Math.max(8,Math.round(this.width/aspect));const size=this.width*this.height;if(this.depth?.length!==size)this.depth=new Float32Array(size);this.depth.fill(Infinity);
    this.view.copy(camera.matrixWorldInverse);this.projection.copy(camera.projectionMatrix);this.near=camera.near;
    if(!(this.frame<this.refreshAt))this.refresh(scene);
    // Rank by the spheres of the last refresh; only the chosen nodes are looked at again.
    const v=this.view.elements,scale=this.projection.elements[5],spheres=this.spheres,scored=[],planes=frustum?.planes;
    for(let i=0,k=0;i<this.candidates.length;i++,k+=4){const x=spheres[k],y=spheres[k+1],z=spheres[k+2],r=spheres[k+3],depth=-(v[2]*x+v[6]*y+v[10]*z+v[14]);if(depth<=this.near)continue;const screen=r*scale/depth;if(screen<this.minScreenRadius)continue;
      let inside=true;if(planes)for(const p of planes)if(p.normal.x*x+p.normal.y*y+p.normal.z*z+p.constant<-r){inside=false;break;}if(inside)scored.push([screen,this.candidates[i]]);}
    scored.sort((a,b)=>b[0]-a[0]);
    let used=0;for(const [,node] of scored){if(used>=this.maxOccluders)break;if(!SoftwareOcclusion.shown(node,scene)||!SoftwareOcclusion.candidate(node))continue;used++;
      const g=node.geometry,tris=(g.index?g.index.count:g.attributes.position.count)/3;if(tris>this.maxTriangles||this.stats.triangles+tris>this.frameTriangles)continue;this.rasterize(node);this.occluders.add(node);}
    if(this.occluders.size)this.erode();
    this.stats.occluders=this.occluders.size;this.active=this.occluders.size>0;
  }
  static shown(node,scene){let at=node;for(;at&&at!==scene;at=at.parent)if(!at.visible)return false;return at===scene;}
  refresh(scene){
    this.refreshAt=this.frame+this.refreshFrames;const list=[],sphere=new THREE.Sphere();
    scene.traverseVisible(node=>{if(SoftwareOcclusion.candidate(node)&&(node.geometry.index?node.geometry.index.count:node.geometry.attributes.position.count)/3<=this.maxTriangles)list.push(node);});
    this.candidates=list;if(!(this.spheres?.length>=list.length*4))this.spheres=new Float64Array(list.length*4);
    list.forEach((node,i)=>{const g=node.geometry;if(!g.boundingSphere)g.computeBoundingSphere();sphere.copy(g.boundingSphere).applyMatrix4(node.matrixWorld);this.spheres.set([sphere.center.x,sphere.center.y,sphere.center.z,sphere.radius],i*4);});
  }
  rasterize(node){
    const g=node.geometry,position=g.attributes.position,index=g.index,count=index?index.count:position.count,W=this.width,H=this.height,depth=this.depth,near=this.near;
    this.matrix.multiplyMatrices(this.view,node.matrixWorld);const m=this.matrix.elements,e=this.projection.elements;
    // Screen x, screen y and view depth of every vertex, once.
    const points=this.points?.length>=position.count*3?this.points:(this.points=new Float64Array(position.count*3)),plain=!position.isInterleavedBufferAttribute&&!position.normalized&&position.itemSize===3?position.array:null;
    for(let i=0,k=0;i<position.count;i++,k+=3){const x=plain?plain[k]:position.getX(i),y=plain?plain[k+1]:position.getY(i),z=plain?plain[k+2]:position.getZ(i),vx=m[0]*x+m[4]*y+m[8]*z+m[12],vy=m[1]*x+m[5]*y+m[9]*z+m[13],vz=m[2]*x+m[6]*y+m[10]*z+m[14];
      points[k]=((e[0]*vx+e[4]*vy+e[8]*vz+e[12])/-vz*.5+.5)*W;points[k+1]=(1-((e[1]*vx+e[5]*vy+e[9]*vz+e[13])/-vz*.5+.5))*H;points[k+2]=-vz;}
    const indices=index?index.array:null;
    for(let t=0;t+2<count;t+=3){
      const a=(indices?indices[t]:t)*3,b=(indices?indices[t+1]:t+1)*3,c=(indices?indices[t+2]:t+2)*3,da=points[a+2],db=points[b+2],dc=points[c+2];
      if(da<=near||db<=near||dc<=near)continue; // crossing the near plane: dropped (never adds occlusion)
      const far=Math.max(da,db,dc),ax=points[a],ay=points[a+1],bx=points[b],by=points[b+1],cx=points[c],cy=points[c+1],area=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);if(Math.abs(area)<1e-9)continue;const s=area>0?-1:1;
      const minX=Math.max(0,Math.floor(Math.min(ax,bx,cx))),maxX=Math.min(W-1,Math.ceil(Math.max(ax,bx,cx))),minY=Math.max(0,Math.floor(Math.min(ay,by,cy))),maxY=Math.min(H-1,Math.ceil(Math.max(ay,by,cy)));
      const x0=(by-ay)*s,y0=-(bx-ax)*s,w0=-(x0*ax+y0*ay),x1=(cy-by)*s,y1=-(cx-bx)*s,w1=-(x1*bx+y1*by),x2=(ay-cy)*s,y2=-(ax-cx)*s,w2=-(x2*cx+y2*cy);
      for(let y=minY;y<=maxY;y++){
        // A triangle covers one run of pixels per row: walk in from both ends, then fill.
        const py=y+.5,r0=y0*py,r1=y1*py,r2=y2*py;let from=minX,to=maxX;
        while(from<=to){const px=from+.5;if(x0*px+r0+w0<0||x1*px+r1+w1<0||x2*px+r2+w2<0)from++;else break;}
        while(to>from){const px=to+.5;if(x0*px+r0+w0<0||x1*px+r1+w1<0||x2*px+r2+w2<0)to--;else break;}
        for(let k=y*W+from,end=y*W+to;k<=end;k++)if(far<depth[k])depth[k]=far;
      }
      this.stats.triangles++;
    }
  }
  erode(){
    // Farthest depth of the 3x3 neighbourhood, rows first, then columns. The border has no neighbour, so it hides nothing.
    const W=this.width,H=this.height,src=this.depth,same=this.eroded?.length===src.length,out=same?this.eroded:(this.eroded=new Float32Array(src.length)),rows=same?this.rows:(this.rows=new Float32Array(src.length));
    for(let y=0;y<H;y++){const at=y*W;rows[at]=rows[at+W-1]=Infinity;for(let k=at+1;k<at+W-1;k++){const a=src[k-1],b=src[k],c=src[k+1],d=a>b?a:b;rows[k]=d>c?d:c;}}
    out.fill(Infinity,0,W);out.fill(Infinity,(H-1)*W);
    for(let k=W;k<(H-1)*W;k++){const a=rows[k-W],b=rows[k],c=rows[k+W],d=a>b?a:b;out[k]=d>c?d:c;}
  }
  // True when the world-space sphere is hidden behind the occluders everywhere it could appear on screen.
  occludedSphere(sphere,node){
    if(!this.active||this.occluders.has(node))return false;this.stats.tested++;
    this.p.copy(sphere.center).applyMatrix4(this.view);const nearest=-this.p.z-sphere.radius;if(nearest<=this.near)return false;
    const e=this.projection.elements,sx=e[0]*sphere.radius/nearest,sy=e[5]*sphere.radius/nearest,cx=e[0]*this.p.x/-this.p.z+e[8]*0,cy=e[5]*this.p.y/-this.p.z;
    const W=this.width,H=this.height,x0=Math.floor(((cx-sx)*.5+.5)*W),x1=Math.floor(((cx+sx)*.5+.5)*W),y0=Math.floor((1-((cy+sy)*.5+.5))*H),y1=Math.floor((1-((cy-sy)*.5+.5))*H);
    if(x1<0||y1<0||x0>=W||y0>=H)return false;if(x0<0||y0<0||x1>=W||y1>=H)return false; // partly off the buffer: keep
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(!(this.eroded[y*W+x]<nearest))return false;
    this.stats.culled++;return true;
  }
}

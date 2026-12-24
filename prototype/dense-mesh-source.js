// Dense meshes (docs: 고밀도 메시): assets marked denseMesh pass here right after loading. A native host installs `apply`,
// which replaces the full geometry with a light stand-in carrying userData.hbDense (the cluster file). Without a host
// (browser preview, asset tools) the plain mesh stays.
export const denseMeshSource={apply:null};
export async function applyDenseMesh(root,name){if(denseMeshSource.apply)await denseMeshSource.apply(root,name);return root;}
// Pixel error per graphics quality (low .. epic): a cluster is swapped only while the change stays below this on screen.
export const densePixelError=[3,2,1.5,1];

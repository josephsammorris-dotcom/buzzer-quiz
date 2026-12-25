import {NodeIO,Document} from '@gltf-transform/core'; import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {weld,simplify,prune,dedup,quantize,meshopt,resample,unpartition} from '@gltf-transform/functions';
import {MeshoptSimplifier,MeshoptEncoder} from 'meshoptimizer'; import fs from 'fs'; import path from 'path';
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder});
const OUT=process.argv[2], mode=process.argv[3], names=process.argv.slice(4); fs.mkdirSync(OUT,{recursive:true});
const AK=n=>14+n, KEEP={blinkL:AK(9),blinkR:AK(10),jaw:AK(25),smileL:AK(44),smileR:AK(45),frownL:AK(30),frownR:AK(31),browUp:AK(3),browDnL:AK(1),browDnR:AK(2),wideL:AK(21),wideR:AK(22),squintL:AK(19),squintR:AK(20),funnel:AK(32),press:AK(36)};
for(const c of names){
 const d=await io.read(`gl/${c}.glb`),r=d.getRoot(); r.listAnimations().forEach(a=>{a.listChannels().forEach(x=>x.dispose());a.listSamplers().forEach(x=>x.dispose());a.dispose()});
 r.listTextures().forEach(t=>t.dispose());
 for(const m of r.listMeshes()){ if(mode==='crowd') m.setExtras({}); 
  for(const p of m.listPrimitives()){ const mat=p.getMaterial(), nm=mat.getName(); const part=/opacity/.test(nm)?'opacity':/head/.test(nm)?'head':'body';
   mat.setName(part).setMetallicFactor(part==='body'?1:0).setRoughnessFactor(1).setBaseColorFactor([1,1,1,1]).setEmissiveFactor([0,0,0]);
   const T=(k,sfx)=>{const f=`tx/${c}/${part}_${sfx}.webp`; if(!fs.existsSync(f))return null; return d.createTexture(`${part}_${sfx}`).setImage(fs.readFileSync(f)).setMimeType('image/webp')};
   mat.setBaseColorTexture(T(0,'c')); const n=T(0,'n'),ro=T(0,'r'); if(n&&part!=='opacity')mat.setNormalTexture(n); if(ro&&part!=='opacity')mat.setMetallicRoughnessTexture(ro);
   if(part==='opacity')mat.setAlphaMode('MASK').setAlphaCutoff(.35).setDoubleSided(true);
   const t=p.listTargets(); const keep=(mode!=='crowd'&&part==='head')||(mode!=='crowd'&&part==='opacity')?Object.entries(KEEP).map(([n,i])=>t[i]&&t[i].setName(n)):[];
   t.forEach(x=>{p.removeTarget(x)}); 
   for(const k of keep) if(k){ k.setAttribute('NORMAL',null);k.setAttribute('TANGENT',null); p.addTarget(k);} t.forEach(x=>{if(!keep.includes(x))x.dispose()});
   for(const s of p.listSemantics()) if(/COLOR|TANGENT|TEXCOORD_1/.test(s))p.setAttribute(s,null);
  }
  const ps=m.listPrimitives(); if(mode!=='crowd'){ // glTF needs same target count on every primitive: split head/opacity from body
    const body=d.createMesh('body'); const face=ps.filter(p=>p.listTargets().length); const rest=ps.filter(p=>!p.listTargets().length);
    rest.forEach(p=>{m.removePrimitive(p);body.addPrimitive(p)}); m.setName('face').setExtras({targetNames:Object.keys(KEEP)}).setWeights([]);
    const node=r.listNodes().find(n=>n.getMesh()===m); const nb=d.createNode('body').setMesh(body).setSkin(node.getSkin()); node.setName('face'); (node.getParentNode()||r.listScenes()[0]).addChild(nb);
  }}
 const fx=[weld()]; if(mode==='crowd')fx.push(simplify({simplifier:MeshoptSimplifier,ratio:.17,error:.02}));
 fx.push(prune({keepAttributes:false}),dedup(),unpartition(),meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:14,quantizeTexcoord:12}));
 await d.transform(...fx); await io.write(`${OUT}/${c}.glb`,d);
 let tri=0;r.listMeshes().forEach(m=>m.listPrimitives().forEach(p=>tri+=p.getIndices().getCount()/3)); console.log(c,tri,'tris',(fs.statSync(`${OUT}/${c}.glb`).size/1e6).toFixed(2)+'MB');
}

import * as T from 'three'
import {loadGLBAsset} from './asset-pipeline.js'
import {roadPoint,groundPoint,heading,grade,bank,bridges,tunnels,towns,ranges,random} from './route.js'

const SHOWCASE_END=2600
const M=new T.Matrix4()
const Q=new T.Quaternion()
const E=new T.Euler()
const P=new T.Vector3()
const S=new T.Vector3()

function placeRoadAligned(d,l=0,h=0,yawOffset=0,sx=1,sy=1,sz=1){
  const p=l===0?roadPoint(d,0,h):groundPoint(d,l,h)
  P.copy(p)
  const a=heading(d)+yawOffset
  E.set(Math.atan(grade(d)),-a,Math.atan(bank(d)),'YXZ')
  Q.setFromEuler(E)
  S.set(sx,sy,sz)
  M.compose(P,Q,S)
  return M
}

/**
 * Curated Sector 0 Dolomites environment showcase using instanced PBR GLB props:
 * stratified dolomitic limestone rock formations along hillside cuts and authentic
 * European verge delineator posts.
 */
export async function loadDolomitesShowcase(u,pbrRig){
  const root=new T.Group()
  root.name='Dolomites Showcase Corridor'
  const asset=await loadGLBAsset('./models/dolomites_props.glb',u,{role:'world',pbrRig,envMapIntensity:0.65,exposure:0.95})
  const scene=asset.scene

  const rockSrc=scene.getObjectByName('Dolomites_Limestone_Outcrop')
  const postSrc=scene.getObjectByName('Dolomites_Delineator_Post')

  // 1. Stratified Limestone Outcrops embedded into the uphill cliff shoulder (l = +6.5..12.8m)
  if(rockSrc?.geometry){
    const rand=random(0x2026ae01)
    const sites=[]
    for(let d=65;d<1440;d+=52+rand()*34){
      if(ranges(d,bridges,42)||ranges(d,towns,45))continue
      const l=6.4+rand()*5.2
      sites.push({d,l,yaw:rand()*Math.PI*2,sx:0.95+rand()*0.95,sy:0.85+rand()*0.95,sz:0.95+rand()*0.95})
    }
    const rocks=new T.InstancedMesh(rockSrc.geometry,rockSrc.material,sites.length)
    rocks.name='Dolomites Limestone Cliffs'
    rocks.castShadow=true;rocks.receiveShadow=true
    sites.forEach((s,i)=>{
      rocks.setMatrixAt(i,placeRoadAligned(s.d,s.l,-0.55,s.yaw,s.sx,s.sy,s.sz))
    })
    rocks.instanceMatrix.needsUpdate=true
    root.add(rocks)
  }

  // 2. European Verge Delineator Posts outside pavement shoulders in Sector 0
  if(postSrc?.geometry){
    const postSites=[]
    for(let d=42;d<1440;d+=48){
      if(ranges(d,bridges,25)||ranges(d,tunnels,25)||ranges(d,towns,30))continue
      postSites.push({d,l:4.98})
    }
    const posts=new T.InstancedMesh(postSrc.geometry,postSrc.material,postSites.length)
    posts.name='Dolomites Delineator Posts'
    postSites.forEach((pt,i)=>{
      const rp=roadPoint(pt.d,pt.l,0)
      P.copy(rp)
      E.set(Math.atan(grade(pt.d)),-heading(pt.d),Math.atan(bank(pt.d)),'YXZ')
      Q.setFromEuler(E)
      S.set(1,1,1)
      M.compose(P,Q,S)
      posts.setMatrixAt(i,M)
    })
    posts.instanceMatrix.needsUpdate=true
    root.add(posts)
  }

  return {
    root,
    update(d){
      root.visible=d<SHOWCASE_END
    },
    dispose(){
      root.traverse(o=>{
        if(o.isMesh){
          o.geometry?.dispose()
          if(Array.isArray(o.material))o.material.forEach(m=>m.dispose())
          else o.material?.dispose()
        }
      })
      root.removeFromParent()
    }
  }
}

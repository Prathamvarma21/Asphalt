import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {DRACOLoader} from 'three/examples/jsm/loaders/DRACOLoader.js'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {colours} from './motor.js'
import {binary} from './asset.js'
import {designFor} from './livery.js'
import {upgradePBRMaterial} from './pbr-materials.js'
import {clamp} from './route.js'

const wheelKeys=['RL','RR','FL','FR']
const alloySwatches=[
  new T.Color('#2c3037'),
  new T.Color('#9ea5ae'),
  new T.Color('#181b1f'),
  new T.Color('#b6975c'),
]

let sharedLoader=null
function getLoader(){
  if(!sharedLoader){
    sharedLoader=new GLTFLoader()
    if(typeof Worker!=='undefined'&&typeof document!=='undefined'){
      const draco=new DRACOLoader()
      draco.setDecoderPath('./draco/')
      sharedLoader.setDRACOLoader(draco)
    }
  }
  return sharedLoader
}

export function pbrPaintColor(tint){
  const hex=typeof tint==='string'?tint:(colours[tint]?.[1]??'#e11d48')
  return new T.Color(hex)
}

function makeGaugeTexture(){
  if(typeof document==='undefined')return null
  const c=document.createElement('canvas')
  c.width=512;c.height=256
  const ctx=c.getContext('2d')
  if(!ctx)return null
  const tex=new T.CanvasTexture(c)
  tex.colorSpace=T.SRGBColorSpace
  return {canvas:c,ctx,tex,lastHash:''}
}

function drawGauges(g,s,imperial=true,label='ASPHALT ECHO'){
  if(!g)return
  const speed=Math.round(Math.abs(s?.vel??0)*(imperial?2.23694:3.6))
  const gear=s?.gear<0?'R':s?.gear===0?'N':String(s?.gear??1)
  const rpmRatio=clamp((s?.rpm??950)/Math.max(1000,s?.maxRPM??8200),0,1.05)
  const key=`${speed}|${gear}|${Math.round(rpmRatio*40)}|${imperial?1:0}`
  if(key===g.lastHash)return
  g.lastHash=key
  const {ctx,canvas,tex}=g
  const W=canvas.width,H=canvas.height
  ctx.fillStyle='#090a0d'
  ctx.fillRect(0,0,W,H)
  ctx.strokeStyle='#e11d48'
  ctx.lineWidth=3
  ctx.strokeRect(8,8,W-16,H-16)
  const bars=28,lit=Math.round(rpmRatio*bars)
  for(let i=0;i<bars;i++){
    ctx.fillStyle=i>=lit?'#1d2026':i>22?'#e11d48':i>16?'#ff4d6d':'#ffffff'
    ctx.fillRect(24+i*16.5,24,11,22)
  }
  ctx.fillStyle='#ffffff'
  ctx.font='700 108px Bahnschrift, Arial, sans-serif'
  ctx.textAlign='center'
  ctx.fillText(String(speed),W*0.38,162)
  ctx.fillStyle='#96a0ab'
  ctx.font='600 22px Bahnschrift, Arial, sans-serif'
  ctx.fillText(imperial?'MPH':'KM/H',W*0.38,196)
  ctx.fillStyle='#e11d48'
  ctx.fillRect(W*0.64,78,136,136)
  ctx.fillStyle='#ffffff'
  ctx.font='700 92px Bahnschrift, Arial, sans-serif'
  ctx.fillText(gear,W*0.64+68,176)
  ctx.fillStyle='#ffffff'
  ctx.font='600 20px Bahnschrift, Arial, sans-serif'
  ctx.fillText(label.toUpperCase(),W*0.5,232)
  tex.needsUpdate=true
}

/**
 * Downscale oversized Sketchfab textures cleanly onto Canvas so GPU VRAM stays
 * within ~15-25 MB on 2 GB GPUs (eliminating 4K PCIe texture thrashing).
 */
function downscaleTextureInPlace(tex,maxDim,cache){
  if(!tex?.image||typeof document==='undefined')return tex
  const img=tex.image
  const w=img.width||img.naturalWidth||0
  const h=img.height||img.naturalHeight||0
  if(!w||!h||(w<=maxDim&&h<=maxDim)){
    tex.anisotropy=2
    return tex
  }
  const key=tex.uuid+'|'+maxDim
  if(cache.has(key))return cache.get(key)
  const scale=maxDim/Math.max(w,h)
  const nw=Math.max(64,Math.round(w*scale))
  const nh=Math.max(64,Math.round(h*scale))
  const c=document.createElement('canvas')
  c.width=nw;c.height=nh
  const ctx=c.getContext('2d')
  if(!ctx)return tex
  try{
    ctx.drawImage(img,0,0,nw,nh)
    const out=new T.CanvasTexture(c)
    out.name=tex.name
    out.colorSpace=tex.colorSpace
    out.wrapS=tex.wrapS;out.wrapT=tex.wrapT
    out.flipY=tex.flipY
    out.repeat.copy(tex.repeat);out.offset.copy(tex.offset)
    out.anisotropy=2
    out.needsUpdate=true
    cache.set(key,out)
    tex.dispose?.()
    return out
  }catch{
    return tex
  }
}

/**
 * O(N) spatial vertex+UV clustering decimator. Reduces hyper-dense Sketchfab meshes
 * (e.g. 489k GT3 R or 1.27M SVJ) to crisp ~45k-75k triangle game-ready LODs in <60ms
 * without distorting UV decals or smooth panel contours.
 */
function decimateClusterGeometry(geom,cellMeters=0.012){
  const pos=geom.getAttribute('position')
  if(!pos)return geom
  const idx=geom.getIndex()
  const triCount=idx?idx.count/3:pos.count/3
  if(triCount<=2500)return geom
  const norm=geom.getAttribute('normal')
  const uv=geom.getAttribute('uv')
  const invCell=1/cellMeters

  const map=new Map()
  const vertRemap=new Int32Array(pos.count)
  const sumP=[],sumN=[],sumU=[],counts=[]

  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i)
    const gx=Math.round(x*invCell),gy=Math.round(y*invCell),gz=Math.round(z*invCell)
    const qu=uv?Math.round(uv.getX(i)*24):0
    const qv=uv?Math.round(uv.getY(i)*24):0
    // Pack into distinct string key preserving UV island seams
    const key=`${gx},${gy},${gz}|${qu},${qv}`
    let slot=map.get(key)
    if(slot===undefined){
      slot=counts.length
      map.set(key,slot)
      sumP.push(0,0,0)
      sumN.push(0,0,0)
      sumU.push(0,0)
      counts.push(0)
    }
    vertRemap[i]=slot
    counts[slot]++
    const s3=slot*3,s2=slot*2
    sumP[s3]+=x;sumP[s3+1]+=y;sumP[s3+2]+=z
    if(norm){sumN[s3]+=norm.getX(i);sumN[s3+1]+=norm.getY(i);sumN[s3+2]+=norm.getZ(i)}
    if(uv){sumU[s2]+=uv.getX(i);sumU[s2+1]+=uv.getY(i)}
  }

  const kept=[]
  for(let t=0;t<triCount;t++){
    const a=vertRemap[idx?idx.getX(t*3):t*3]
    const b=vertRemap[idx?idx.getX(t*3+1):t*3+1]
    const c=vertRemap[idx?idx.getX(t*3+2):t*3+2]
    if(a!==b&&b!==c&&a!==c)kept.push(a,b,c)
  }
  if(!kept.length)return geom

  const n=counts.length
  const pOut=new Float32Array(n*3),nOut=new Float32Array(n*3),uOut=new Float32Array(n*2)
  for(let i=0;i<n;i++){
    const w=1/counts[i],s3=i*3,s2=i*2
    pOut[s3]=sumP[s3]*w;pOut[s3+1]=sumP[s3+1]*w;pOut[s3+2]=sumP[s3+2]*w
    const nx=sumN[s3],ny=sumN[s3+1],nz=sumN[s3+2]
    const nl=Math.hypot(nx,ny,nz)||1
    nOut[s3]=nx/nl;nOut[s3+1]=ny/nl;nOut[s3+2]=nz/nl
    uOut[s2]=sumU[s2]*w;uOut[s2+1]=sumU[s2+1]*w
  }
  const out=new T.BufferGeometry()
  out.setAttribute('position',new T.BufferAttribute(pOut,3))
  out.setAttribute('normal',new T.BufferAttribute(nOut,3))
  if(uv)out.setAttribute('uv',new T.BufferAttribute(uOut,2))
  out.setIndex(kept)
  out.computeBoundingBox()
  out.computeBoundingSphere()
  geom.dispose()
  return out
}

function deduplicateMaterial(mat,pool,texCache){
  if(mat.map)mat.map=downscaleTextureInPlace(mat.map,1024,texCache)
  if(mat.emissiveMap)mat.emissiveMap=downscaleTextureInPlace(mat.emissiveMap,512,texCache)
  if(mat.normalMap)mat.normalMap=downscaleTextureInPlace(mat.normalMap,512,texCache)
  if(mat.roughnessMap)mat.roughnessMap=downscaleTextureInPlace(mat.roughnessMap,512,texCache)
  if(mat.metalnessMap)mat.metalnessMap=downscaleTextureInPlace(mat.metalnessMap,512,texCache)
  if(mat.aoMap)mat.aoMap=downscaleTextureInPlace(mat.aoMap,512,texCache)

  const mName=(mat.name||'').toLowerCase()
  const isGlass=/glass|window|windshield|visor/i.test(mName)||!!mat.transparent
  const isLamp=/headlight|taillight|drl|brake|reverse|emissive_light|rear_light|lights?\b/i.test(mName)
  const isPaint=/paint|car_body|body|carpaint|csr2_coloured|redbull_paint|exterior_body|chasis|coat/i.test(mName)&&!mName.includes('interior')&&!mName.includes('caliper')
  const tag=isPaint?'paint':isGlass?'glass':isLamp?'lamp':'trim'
  const sig=[
    tag,
    mat.color?.getHexString()??'fff',
    Math.round((mat.roughness??0.5)*10),
    Math.round((mat.metalness??0.1)*10),
    mat.transparent?Math.round((mat.opacity??1)*10):10,
    mat.map?.uuid??'',
    mat.normalMap?.uuid??'',
    mat.emissiveMap?.uuid??'',
  ].join('|')
  if(pool.has(sig))return pool.get(sig)
  pool.set(sig,mat)
  return mat
}

export async function loadGLBAsset(url,u=null,opts={}){
  const loader=getLoader()
  const res=await binary(url)
  if(!res.ok)throw Error('GLB unavailable: '+url)
  const gltf=await loader.parseAsync(await res.arrayBuffer(),'')
  const stats={meshes:0,vertices:0,triangles:0,materials:0}
  const seenMats=new Set()
  const role=opts.role??'world'
  gltf.scene.traverse(obj=>{
    if(!obj.isMesh)return
    const g=obj.geometry
    if(g){
      stats.meshes++
      const pos=g.getAttribute('position')
      if(pos)stats.vertices+=pos.count
      const idx=g.getIndex()
      stats.triangles+=idx?idx.count/3:(pos?pos.count/3:0)
      if(!g.getAttribute('normal'))g.computeVertexNormals()
      g.computeBoundingBox()
      g.computeBoundingSphere()
    }
    const mats=Array.isArray(obj.material)?obj.material:[obj.material]
    const upgraded=mats.map(m=>{
      if(!m)return m
      const next=upgradePBRMaterial(m,u,{
        role,
        lowQuality:opts.lowQuality,
        envMapIntensity:opts.envMapIntensity??0.75,
        exposure:opts.exposure??0.98,
      })
      seenMats.add(next)
      if(opts.pbrRig)opts.pbrRig.registerMaterial(next)
      return next
    })
    obj.material=Array.isArray(obj.material)?upgraded:upgraded[0]
  })
  stats.materials=seenMats.size
  return {gltf,scene:gltf.scene,stats,materials:[...seenMats]}
}

function normalizeGeometryAttrs(geom){
  const g=geom.index?geom.toNonIndexed():geom.clone()
  if(!g.getAttribute('normal'))g.computeVertexNormals()
  if(!g.getAttribute('uv')){
    const count=g.getAttribute('position').count
    g.setAttribute('uv',new T.BufferAttribute(new Float32Array(count*2),2))
  }
  const keep=new Set(['position','normal','uv'])
  for(const key of Object.keys(g.attributes)){
    if(!keep.has(key))g.deleteAttribute(key)
  }
  return g
}

function splitGeometryByQuadrant(geom,matrixWorld){
  const baked=geom.index?geom.toNonIndexed():geom.clone()
  baked.applyMatrix4(matrixWorld)
  if(!baked.getAttribute('normal'))baked.computeVertexNormals()
  const pos=baked.getAttribute('position')
  const norm=baked.getAttribute('normal')
  const uv=baked.getAttribute('uv')
  const bins={RL:[],RR:[],FL:[],FR:[]}
  for(let i=0;i+2<pos.count;i+=3){
    const cx=(pos.getX(i)+pos.getX(i+1)+pos.getX(i+2))/3
    const cz=(pos.getZ(i)+pos.getZ(i+1)+pos.getZ(i+2))/3
    const key=(cz<0?'F':'R')+(cx<0?'L':'R')
    bins[key].push(i)
  }
  baked.dispose()
  const out={}
  for(const k of wheelKeys){
    const list=bins[k]
    if(!list.length)continue
    const n=list.length*3
    const pArr=new Float32Array(n*3),nArr=new Float32Array(n*3),uArr=new Float32Array(n*2)
    for(let t=0;t<list.length;t++){
      const s=list[t]
      for(let v=0;v<3;v++){
        const si=s+v,di=t*3+v
        pArr[di*3]=pos.getX(si);pArr[di*3+1]=pos.getY(si);pArr[di*3+2]=pos.getZ(si)
        nArr[di*3]=norm.getX(si);nArr[di*3+1]=norm.getY(si);nArr[di*3+2]=norm.getZ(si)
        if(uv){uArr[di*2]=uv.getX(si);uArr[di*2+1]=uv.getY(si)}
      }
    }
    const sub=new T.BufferGeometry()
    sub.setAttribute('position',new T.BufferAttribute(pArr,3))
    sub.setAttribute('normal',new T.BufferAttribute(nArr,3))
    sub.setAttribute('uv',new T.BufferAttribute(uArr,2))
    sub.computeBoundingBox()
    out[k]=sub
  }
  return out
}

function mergeGroupMeshes(meshList,cellMeters=0.012){
  const byMat=new Map()
  for(const m of meshList){
    const mat=m.material
    if(!byMat.has(mat))byMat.set(mat,[])
    byMat.get(mat).push(m.geometry)
  }
  const out=[]
  for(const [mat,geoms] of byMat){
    let finalGeo=null
    if(geoms.length===1){
      finalGeo=geoms[0]
    }else{
      try{
        const normList=geoms.map(normalizeGeometryAttrs)
        const merged=mergeGeometries(normList,false)
        normList.forEach(ng=>ng.dispose())
        if(merged)finalGeo=merged
      }catch{}
    }
    if(finalGeo){
      finalGeo=decimateClusterGeometry(finalGeo,cellMeters)
      finalGeo.computeBoundingBox();finalGeo.computeBoundingSphere()
      out.push({geometry:finalGeo,material:mat})
    }else{
      for(const g of geoms){
        const dec=decimateClusterGeometry(g,cellMeters)
        dec.computeBoundingBox();dec.computeBoundingSphere()
        out.push({geometry:dec,material:mat})
      }
    }
  }
  return out
}

function findNamedWheelRole(obj,wheelNames){
  let cur=obj
  while(cur){
    const n=cur.name||''
    if(/RIM_BLUR/i.test(n))return 'SKIP'
    for(const k of wheelKeys){
      if(wheelNames[k]&&n===wheelNames[k])return k
    }
    cur=cur.parent
  }
  return null
}

/**
 * Load, normalize, texture-cap, material-deduplicate, and optimize any real GLB
 * vehicle for 60 FPS desktop gameplay.
 */
export async function loadGLBVehicleData(spec){
  const loader=getLoader()
  const res=await binary(spec.modelUrl)
  if(!res.ok)throw Error('Vehicle GLB unavailable: '+spec.modelUrl)
  const gltf=await loader.parseAsync(await res.arrayBuffer(),'')

  const normWrap=new T.Group()
  const rotGroup=new T.Group()
  rotGroup.scale.setScalar(spec.scale??1)
  rotGroup.rotation.y=spec.rotateY??0
  rotGroup.add(gltf.scene)
  normWrap.add(rotGroup)
  normWrap.updateMatrixWorld(true)

  const rawBox=new T.Box3().setFromObject(normWrap)
  normWrap.position.x-=(rawBox.min.x+rawBox.max.x)*0.5
  normWrap.position.y-=rawBox.min.y
  normWrap.updateMatrixWorld(true)

  const wheelBuckets={RL:[],RR:[],FL:[],FR:[]}
  const steerBuckets=[]
  const chassisBuckets=[]
  const matPool=new Map(),texCache=new Map()

  const vBox=new T.Box3(),vCenter=new T.Vector3(),vSize=new T.Vector3()
  normWrap.traverse(obj=>{
    if(!obj.isMesh||!obj.geometry)return
    const rawMat=Array.isArray(obj.material)?obj.material[0]:obj.material
    if(!rawMat)return
    const mat=deduplicateMaterial(rawMat,matPool,texCache)
    const mName=(mat.name||'').toLowerCase()
    const nName=(obj.name||'').toLowerCase()

    if(spec.steeringPattern&&(spec.steeringPattern.test(mName)||spec.steeringPattern.test(nName))){
      const baked=obj.geometry.clone()
      baked.applyMatrix4(obj.matrixWorld)
      if(!baked.getAttribute('normal'))baked.computeVertexNormals()
      steerBuckets.push({geometry:baked,material:mat})
      return
    }

    if(spec.wheelMode==='named'&&spec.wheelNames){
      const role=findNamedWheelRole(obj,spec.wheelNames)
      if(role==='SKIP')return
      if(role&&wheelBuckets[role]){
        const baked=obj.geometry.clone()
        baked.applyMatrix4(obj.matrixWorld)
        if(!baked.getAttribute('normal'))baked.computeVertexNormals()
        wheelBuckets[role].push({geometry:baked,material:mat})
        return
      }
    }

    if(spec.wheelMode==='splitQuadrant'&&spec.wheelMaterialPattern?.test(mName)){
      const parts=splitGeometryByQuadrant(obj.geometry,obj.matrixWorld)
      for(const k of wheelKeys){
        if(parts[k])wheelBuckets[k].push({geometry:parts[k],material:mat})
      }
      return
    }

    const baked=obj.geometry.clone()
    baked.applyMatrix4(obj.matrixWorld)
    if(!baked.getAttribute('normal'))baked.computeVertexNormals()
    baked.computeBoundingBox()

    if(spec.wheelMode==='spatialCluster'&&spec.wheelAnchors){
      vBox.copy(baked.boundingBox)
      vBox.getCenter(vCenter);vBox.getSize(vSize)
      const maxDim=Math.max(vSize.x,vSize.y,vSize.z)
      if(maxDim>0.06&&maxDim<0.86&&Math.abs(vCenter.x)>0.55){
        let bestKey=null,bestDist=0.52
        for(const k of wheelKeys){
          const a=spec.wheelAnchors[k]
          const dist=Math.hypot(vCenter.x-a[0],vCenter.y-a[1],vCenter.z-a[2])
          if(dist<bestDist){bestDist=dist;bestKey=k}
        }
        if(bestKey){
          wheelBuckets[bestKey].push({geometry:baked,material:mat})
          return
        }
      }
    }

    chassisBuckets.push({geometry:baked,material:mat})
  })

  // Aggressive decimation threshold cleanly tuned for 1.27M+ tri hypercars vs crisp silhouettes
  const bodyCell=spec.id===5?0.026:0.020
  const wheelCell=spec.id===5?0.020:0.014

  const normalizedRoot=new T.Group()
  normalizedRoot.name=spec.name

  const chassisGroup=new T.Group()
  chassisGroup.name='Chassis_Body'
  const mergedChassis=mergeGroupMeshes(chassisBuckets,bodyCell)
  let primaryGeo=null,primaryVerts=0
  for(const item of mergedChassis){
    const mesh=new T.Mesh(item.geometry,item.material)
    const mName=(item.material?.name||'mesh').slice(0,48)
    mesh.name=mName
    item.geometry.computeBoundingBox()
    const diag=item.geometry.boundingBox.getSize(vSize).length()
    mesh.userData.castShadow=diag>=0.55
    const vCount=item.geometry.getAttribute('position')?.count??0
    if(vCount>primaryVerts){primaryVerts=vCount;primaryGeo=item.geometry}
    chassisGroup.add(mesh)
  }
  normalizedRoot.add(chassisGroup)

  if(steerBuckets.length){
    const mergedSteer=mergeGroupMeshes(steerBuckets,0.008)
    const sBox=new T.Box3()
    for(const item of mergedSteer){
      item.geometry.computeBoundingBox()
      sBox.union(item.geometry.boundingBox)
    }
    const sc=sBox.getCenter(new T.Vector3())
    const swGroup=new T.Group()
    swGroup.name='Steering_Wheel'
    swGroup.position.copy(sc)
    for(const item of mergedSteer){
      item.geometry.translate(-sc.x,-sc.y,-sc.z)
      item.geometry.computeBoundingSphere()
      const m=new T.Mesh(item.geometry,item.material)
      m.name='Steering_Mesh'
      m.userData.castShadow=false
      swGroup.add(m)
    }
    chassisGroup.add(swGroup)
  }

  const computedHubs={}
  for(const k of wheelKeys){
    const wItems=mergeGroupMeshes(wheelBuckets[k],wheelCell)
    if(!wItems.length)continue
    const wBox=new T.Box3()
    for(const item of wItems){
      item.geometry.computeBoundingBox()
      wBox.union(item.geometry.boundingBox)
    }
    const wc=wBox.getCenter(new T.Vector3())
    const wy=wBox.getSize(new T.Vector3()).y*0.5
    const wg=new T.Group()
    wg.name='Wheel_'+k
    wg.position.copy(wc)
    for(const item of wItems){
      item.geometry.translate(-wc.x,-wc.y,-wc.z)
      item.geometry.computeBoundingSphere()
      const m=new T.Mesh(item.geometry,item.material)
      m.name='Wheel_'+k+'_Mesh'
      m.userData.castShadow=true
      wg.add(m)
    }
    normalizedRoot.add(wg)
    computedHubs[k]={pos:wc,radius:wy}
  }

  normalizedRoot.updateMatrixWorld(true)
  const finalBox=new T.Box3().setFromObject(normalizedRoot)
  const frontR=computedHubs.FL?.radius||spec.frontRadius||spec.radius
  const rearR=computedHubs.RL?.radius||spec.radius

  return {
    id:spec.id,
    variant:spec.id,
    label:spec.name,
    defaultTint:spec.tint,
    isGLB:true,
    lite:false,
    offset:computedHubs.FR?.pos.x??spec.offset,
    radius:rearR,
    frontRadius:frontR,
    rear:computedHubs.RL?.pos.z??spec.rear,
    front:computedHubs.FL?.pos.z??spec.front,
    tail:Math.abs(finalBox.max.z)||spec.tail,
    cockpitEye:spec.cockpitEye??[-0.35,0.98,0.08],
    body:primaryGeo,
    glbScene:normalizedRoot,
    bounds:finalBox
  }
}

export class GLBMotor extends T.Group{
  constructor(data,common,lib,tint=8,opts={}){
    super()
    this.data=data
    this.isGLB=true
    this.u=common
    const uniforms=this.params={
      ...common,
      paintRGB:{value:pbrPaintColor(tint)},
      brake:{value:0},
      lamps:{value:0},
      reverse:{value:0},
      interiorShade:{value:1},
      coachFinish:{value:new T.Vector4(0,0,0,data.id)},
      coatState:{value:new T.Vector4(0,.02,.02,0)},
      sillState:{value:new T.Vector3(.01,.01,0)},
    }
    this.paintMaterials=[]
    this.alloyMaterials=[]
    this.headlightMaterials=[]
    this.drlMaterials=[]
    this.taillightMaterials=[]
    this.brakeMaterials=[]
    this.reverseMaterials=[]
    this.materials=[]

    const cloneRoot=data.glbScene.clone(true)
    cloneRoot.name=data.label??'Vehicle GLB'
    this.shell=new T.Group()
    this.shell.name=data.label??'Vehicle Chassis'
    this.add(this.shell)

    this.rims=[null,null,null,null]
    this.steeringWheel=null
    this.gauges=null

    const clonedMats=new Map()
    cloneRoot.traverse(obj=>{
      if(!obj.isMesh)return
      const mList=Array.isArray(obj.material)?obj.material:[obj.material]
      const out=mList.map(orig=>{
        if(!orig)return orig
        if(clonedMats.has(orig))return clonedMats.get(orig)
        const c=orig.clone()
        c.userData={...orig.userData,origColor:orig.color?.clone(),origEmissive:orig.emissive?.clone()}
        const mName=(c.name||'').toLowerCase()
        let role='vehicle'
        if(/headlight|taillight|drl|brake|reverse|emissive_light|rear_light|lights?\b/i.test(mName)){
          role='lamp'
        }else if(/glass|window|windshield|visor/i.test(mName)||c.transparent){
          role='glass'
        }
        const isPaint=/paint|car_body|body|carpaint|csr2_coloured|redbull_paint|exterior_body|chasis|coat/i.test(mName)&&!mName.includes('interior')&&!mName.includes('caliper')
        // Keep expensive clearcoat strictly on paint/glass; strip unnecessary normal maps on interior/trim
        const useClearcoat=isPaint?0.9:undefined
        const up=upgradePBRMaterial(c,common,{
          role,
          lowQuality:opts.lowQuality,
          clearcoat:useClearcoat,
          clearcoatRoughness:isPaint?0.10:undefined,
          shadowReceive:isPaint||role==='glass',
          envMapIntensity:isPaint?1.08:role==='glass'?1.30:0.68,
          exposure:role==='lamp'?1.08:0.88,
        })
        if(!isPaint&&role!=='glass')up.normalMap=null
        if(opts.pbrRig)opts.pbrRig.registerMaterial(up)
        this.materials.push(up)
        clonedMats.set(orig,up)
        if(isPaint)this.paintMaterials.push(up)
        if(/rim|alloy|wheel_hub/i.test(mName))this.alloyMaterials.push(up)
        if(/headlight|front.*light|light.*front/i.test(mName))this.headlightMaterials.push(up)
        if(/drl/i.test(mName))this.drlMaterials.push(up)
        if(/taillight|rear.*light|light.*rear/i.test(mName))this.taillightMaterials.push(up)
        if(/brake/i.test(mName)&&role==='lamp')this.brakeMaterials.push(up)
        if(/reverse/i.test(mName))this.reverseMaterials.push(up)
        if(/lcd|gauge|screen|speedo/i.test(mName)){
          this.gauges=makeGaugeTexture()
          if(this.gauges){
            up.map=this.gauges.tex
            up.emissiveMap=this.gauges.tex
            up.emissive.setRGB(1,1,1)
            up.emissiveIntensity=0.95
            up.needsUpdate=true
          }
        }
        return up
      })
      obj.material=Array.isArray(obj.material)?out:out[0]
      obj.castShadow=obj.userData.castShadow!==false
      obj.receiveShadow=true
    })

    for(let i=0;i<4;i++){
      const key=wheelKeys[i]
      const w=cloneRoot.getObjectByName('Wheel_'+key)
      if(w){
        w.removeFromParent()
        const r=i>1?data.frontRadius:data.radius
        w.userData.radius=r
        w.userData.baseY=w.position.y
        w.userData.rideOffset=0
        w.userData.hubShift=0
        w.rotation.order='YXZ'
        this.rims[i]=w
        this.add(w)
      }else{
        const stub=new T.Group()
        stub.position.set(i%2===0?-data.offset:data.offset,data.radius,i>1?data.front:data.rear)
        stub.userData.radius=i>1?data.frontRadius:data.radius
        stub.userData.baseY=stub.position.y
        stub.userData.rideOffset=0
        stub.userData.hubShift=0
        this.rims[i]=stub
        this.add(stub)
      }
    }
    this.steeringWheel=cloneRoot.getObjectByName('Steering_Wheel')||null
    this.shell.add(cloneRoot)
    this.shell.geometry=data.body
    this.setPaint(tint)
    if(this.gauges)drawGauges(this.gauges,{vel:0,gear:1,rpm:950,maxRPM:8200},true,data.label)
  }
  setPaint(tint){
    const c=pbrPaintColor(tint)
    const srgb=c.clone().convertLinearToSRGB()
    this.params.paintRGB.value.copy(srgb)
    const isFactory=(tint===(this.data.defaultTint??8))
    for(const m of this.paintMaterials){
      if(isFactory&&m.userData.origColor){
        m.color.copy(m.userData.origColor)
      }else if(m.map){
        m.color.copy(c).lerp(new T.Color(1,1,1),0.25)
      }else{
        m.color.copy(c)
      }
      m.needsUpdate=true
    }
  }
  setDesign(order){
    const [livery,finish,rimChoice]=designFor(order)
    this.params.coachFinish.value.set(livery,finish,rimChoice,this.data.id)
    for(const m of this.paintMaterials){
      if(m.isMeshPhysicalMaterial){
        m.clearcoat=finish===1?0.24:0.9
        m.clearcoatRoughness=finish===1?0.42:finish===2?0.06:0.10
        m.roughness=finish===1?0.36:finish===2?0.18:0.22
      }else{
        m.roughness=finish===1?0.38:0.2
      }
      m.needsUpdate=true
    }
    if(rimChoice>0){
      const rimCol=alloySwatches[rimChoice%alloySwatches.length]
      for(const m of this.alloyMaterials){
        m.color.copy(rimCol)
        m.needsUpdate=true
      }
    }else{
      for(const m of this.alloyMaterials){
        if(m.userData.origColor){
          m.color.copy(m.userData.origColor)
          m.needsUpdate=true
        }
      }
    }
  }
  pose(rollRad,steer=0,pitch=0,roll=0,heave=0,brake=0,light=0,reverse=0,frontRad=rollRad,ride=null,shutter=null){
    const turn=ride?Math.tan(steer):0
    const rack=turn*this.data.offset/Math.max(.5,this.data.rear-this.data.front)
    for(let i=0;i<4;i++){
      const wheel=this.rims[i]
      if(!wheel)continue
      wheel.rotation.x=i>1?-frontRad:-rollRad
      const hub=wheel.userData,contact=ride?.wheels?.[(i+2)%4]
      hub.rideOffset=contact?.travel??0
      wheel.position.y=(hub.baseY??hub.radius)+hub.rideOffset+hub.hubShift
      if(i>1){
        wheel.rotation.y=ride?-Math.atan(turn/(1+(i===2?1:-1)*rack)):-steer
      }
    }
    this.shell.rotation.set(pitch,0,roll)
    this.shell.position.y=heave
    if(this.steeringWheel){
      this.steeringWheel.rotation.z=-steer*7.2
    }
    this.params.brake.value=brake
    this.params.lamps.value=light
    this.params.reverse.value=reverse?1:0
    const hlPower=0.7+light*3.0
    const drlPower=1.2+light*1.7
    const tailPower=0.9+light*1.6+brake*2.6
    const brkPower=0.2+brake*3.6
    const revPower=reverse?3.0:0.05
    for(const m of this.headlightMaterials)m.emissiveIntensity=hlPower
    for(const m of this.drlMaterials)m.emissiveIntensity=drlPower
    for(const m of this.taillightMaterials)m.emissiveIntensity=tailPower
    for(const m of this.brakeMaterials)m.emissiveIntensity=brkPower
    for(const m of this.reverseMaterials)m.emissiveIntensity=revPower
  }
  updateCockpit(s,imperial=true){
    if(this.gauges)drawGauges(this.gauges,s,imperial,this.data.label)
  }
  dispose(){
    for(const m of this.materials)m.dispose?.()
    if(this.gauges?.tex)this.gauges.tex.dispose()
  }
}

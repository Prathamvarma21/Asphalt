#!/usr/bin/env node
/**
 * Procedural Dolomites Environment Props GLB Builder for ASPHALT ECHO (TASK 07)
 * Generates curated Sector 0 (d = 0..2400m) instanced PBR rock formations & roadside
 * delineator markers complementing Strada's surveyed road, trees, and cut-stone tunnels.
 */
import {mkdirSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import * as T from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {exportSceneToGLB,makeProceduralTexture} from './glb-writer.mjs'

const {PI,sin,cos,abs}=Math
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))

function buildEnvironmentTextures(){
  const limestoneAlbedo=makeProceduralTexture(256,256,(d,w,h)=>{
    let seed=0x41239a7d
    const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const u=x/w,v=y/h,i=(y*w+x)*4
      const strata=sin(v*14*PI+sin(u*6*PI)*1.1)*.5+.5
      const crack=(abs(((u*5+(Math.floor(v*10)%2)*0.5)%1)-.5)<0.035)||(abs((v*10)%1-.5)<0.045)
      const grain=(rnd()-.5)*20
      const base=118+strata*36+(crack?-32:0)+grain
      d[i]=clamp(Math.round(base*1.04),48,195)
      d[i+1]=clamp(Math.round(base*0.99),46,188)
      d[i+2]=clamp(Math.round(base*0.90),42,175)
      d[i+3]=255
    }
  },{srgb:true,name:'dolomites_limestone_albedo',repeat:[2,2]})

  const limestoneNormal=makeProceduralTexture(256,256,(d,w,h)=>{
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const u=x/w,v=y/h,i=(y*w+x)*4
      const nx=Math.cos(u*16*PI+v*8*PI)*22
      const ny=Math.sin(v*22*PI+Math.cos(u*6*PI)*1.5)*30
      d[i]=clamp(Math.round(128+nx),70,186)
      d[i+1]=clamp(Math.round(128+ny),70,186)
      d[i+2]=238;d[i+3]=255
    }
  },{name:'dolomites_limestone_normal',repeat:[2,2]})

  const postAlbedo=makeProceduralTexture(64,128,(d,w,h)=>{
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const v=y/h,i=(y*w+x)*4
      // European alpine delineator: white body with oblique dark upper band
      const isBand=v>0.14&&v<0.28
      const c=isBand?26:212
      d[i]=c;d[i+1]=c;d[i+2]=c;d[i+3]=255
    }
  },{srgb:true,name:'dolomites_post_albedo'})

  return {limestoneAlbedo,limestoneNormal,postAlbedo}
}

function buildLimestoneOutcropGeometry(){
  const blocks=[
    [3.0,2.2,2.7,  0.0,0.85, 0.0,  0.12,-0.15, 0.08],
    [2.0,3.0,2.2, -0.7,1.35, 0.3, -0.08, 0.42, 0.14],
    [2.2,1.8,2.5,  0.9,0.75,-0.2,  0.05,-0.32,-0.11],
    [1.5,2.3,1.7,  0.1,1.75,-0.5,  0.16, 0.25,-0.09],
  ]
  const geos=[]
  for(const [w,h,d,tx,ty,tz,rx,ry,rz] of blocks){
    const g=new T.DodecahedronGeometry(0.5,1)
    const p=g.attributes.position
    for(let i=0;i<p.count;i++){
      let vx=p.getX(i)*w,vy=p.getY(i)*h,vz=p.getZ(i)*d
      const jag=1+0.14*sin(vy*4.2+vx*1.8)+0.08*cos(vz*3.1)
      vx*=jag;vz*=jag
      p.setXYZ(i,vx,vy,vz)
    }
    g.rotateX(rx);g.rotateY(ry);g.rotateZ(rz)
    g.translate(tx,ty,tz)
    g.computeVertexNormals()
    geos.push(g)
  }
  const merged=mergeGeometries(geos,false)
  merged.computeVertexNormals()
  return merged
}

function buildDelineatorGeometry(){
  const body=new T.BoxGeometry(0.11,0.92,0.038)
  body.translate(0,0.46,0)
  body.computeVertexNormals()
  return body
}

function buildDolomitesProps(){
  const tx=buildEnvironmentTextures()
  const mats={
    limestone:new T.MeshStandardMaterial({
      name:'Dolomites_Limestone',
      color:new T.Color('#8e867b'),
      map:tx.limestoneAlbedo,
      normalMap:tx.limestoneNormal,
      normalScale:new T.Vector2(0.95,0.95),
      metalness:0.04,
      roughness:0.88,
      side:T.DoubleSide,
    }),
    postWhite:new T.MeshStandardMaterial({
      name:'Dolomites_Post_White',
      color:new T.Color('#d2d4d8'),
      map:tx.postAlbedo,
      metalness:0.06,
      roughness:0.52,
    }),
  }

  const root=new T.Group()
  root.name='Dolomites_Showcase_Props'

  const outcropMesh=new T.Mesh(buildLimestoneOutcropGeometry(),mats.limestone)
  outcropMesh.name='Dolomites_Limestone_Outcrop'
  root.add(outcropMesh)

  const postMesh=new T.Mesh(buildDelineatorGeometry(),mats.postWhite)
  postMesh.name='Dolomites_Delineator_Post'
  root.add(postMesh)

  return root
}

const outPath=resolve('public/models/dolomites_props.glb')
mkdirSync(dirname(outPath),{recursive:true})
const scene=buildDolomitesProps()
const buf=exportSceneToGLB(scene,outPath)
console.log(`Built Dolomites Props GLB -> ${outPath} (${(buf.byteLength/1024).toFixed(1)} KB)`)

#!/usr/bin/env node
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'

const args=process.argv.slice(2)
const fileArg=args.find(a=>!a.startsWith('-'))
const isVehicle=args.includes('--vehicle')
const strict=args.includes('--strict')

if(!fileArg){
  console.error('Usage: node tools/validate-glb.mjs <file.glb> [--vehicle] [--strict]')
  process.exit(1)
}

const fullPath=resolve(fileArg)
const buf=readFileSync(fullPath)
const view=new DataView(buf.buffer,buf.byteOffset,buf.byteLength)

const issues=[]
const warnings=[]

if(buf.byteLength<20)issues.push('File smaller than 20 bytes')
const magic=view.getUint32(0,true)
const version=view.getUint32(4,true)
const totalLen=view.getUint32(8,true)
if(magic!==0x46546C67)issues.push(`Invalid GLB magic 0x${magic.toString(16)}`)
if(version!==2)issues.push(`Unsupported GLTF version ${version}`)
if(totalLen!==buf.byteLength)issues.push(`Declared length ${totalLen} !== actual ${buf.byteLength}`)

let json=null
let binChunk=null
let off=12
while(off+8<=buf.byteLength){
  const chunkLen=view.getUint32(off,true)
  const chunkType=view.getUint32(off+4,true)
  const dataOff=off+8
  if(dataOff+chunkLen>buf.byteLength){
    issues.push(`Chunk at ${off} overflows file`)
    break
  }
  if(chunkType===0x4E4F534A){
    json=JSON.parse(buf.subarray(dataOff,dataOff+chunkLen).toString('utf8'))
  }else if(chunkType===0x004E4942){
    binChunk=buf.subarray(dataOff,dataOff+chunkLen)
  }
  off=dataOff+chunkLen
}

if(!json)issues.push('Missing JSON chunk')

const meshes=json?.meshes??[]
const nodes=json?.nodes??[]
const accessors=json?.accessors??[]
const bufferViews=json?.bufferViews??[]
const materials=json?.materials??[]
const textures=json?.textures??[]
const images=json?.images??[]

function readAccessorFloats(accIdx){
  const acc=accessors[accIdx]
  if(!acc)return null
  const bv=bufferViews[acc.bufferView]
  if(!bv||!binChunk)return null
  const comps=acc.type==='VEC3'?3:acc.type==='VEC2'?2:acc.type==='VEC4'?4:1
  const out=new Float32Array(acc.count*comps)
  const base=(bv.byteOffset??0)+(acc.byteOffset??0)
  const stride=bv.byteStride||(comps*4)
  for(let i=0;i<acc.count;i++){
    const p=base+i*stride
    for(let k=0;k<comps;k++){
      out[i*comps+k]=view.getFloat32(binChunk.byteOffset-buf.byteOffset+p+k*4,true)
    }
  }
  return out
}

let totalVerts=0
let totalTris=0
let primCount=0
let min=[Infinity,Infinity,Infinity]
let max=[-Infinity,-Infinity,-Infinity]
const meshTrans=new Map()

function walkTrans(nodeIdx,ox,oy,oz){
  const n=nodes[nodeIdx]
  if(!n)return
  const t=n.translation??[0,0,0]
  const nx=ox+t[0],ny=oy+t[1],nz=oz+t[2]
  if(n.mesh!=null)meshTrans.set(n.mesh,[nx,ny,nz])
  for(const c of (n.children??[]))walkTrans(c,nx,ny,nz)
}
for(const rootIdx of (json?.scenes?.[0]?.nodes??[]))walkTrans(rootIdx,0,0,0)

for(let mi=0;mi<meshes.length;mi++){
  const m=meshes[mi]
  const mt=meshTrans.get(mi)??[0,0,0]
  for(let pi=0;pi<(m.primitives?.length??0);pi++){
    const prim=m.primitives[pi]
    primCount++
    const attrs=prim.attributes??{}
    if(attrs.POSITION==null)issues.push(`Mesh ${m.name||mi} prim ${pi} missing POSITION`)
    if(attrs.NORMAL==null)issues.push(`Mesh ${m.name||mi} prim ${pi} missing NORMAL`)
    if(attrs.TEXCOORD_0==null)warnings.push(`Mesh ${m.name||mi} prim ${pi} missing TEXCOORD_0`)
    if(prim.indices==null)issues.push(`Mesh ${m.name||mi} prim ${pi} is non-indexed`)
    if(attrs.POSITION!=null){
      const acc=accessors[attrs.POSITION]
      totalVerts+=acc.count
      const pos=readAccessorFloats(attrs.POSITION)
      if(pos){
        for(let k=0;k<pos.length;k+=3){
          const x=pos[k]+mt[0],y=pos[k+1]+mt[1],z=pos[k+2]+mt[2]
          if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z)){
            issues.push(`Non-finite vertex in ${m.name||mi}`)
            break
          }
          if(x<min[0])min[0]=x;if(y<min[1])min[1]=y;if(z<min[2])min[2]=z
          if(x>max[0])max[0]=x;if(y>max[1])max[1]=y;if(z>max[2])max[2]=z
        }
      }
    }
    if(prim.indices!=null){
      totalTris+=accessors[prim.indices].count/3
    }
  }
}

const nodeNames=new Set(nodes.map(n=>n.name).filter(Boolean))
if(isVehicle){
  const required=['Chassis_Body','Wheel_RL','Wheel_RR','Wheel_FL','Wheel_FR']
  for(const req of required){
    if(!nodeNames.has(req))issues.push(`Vehicle GLB missing required node: ${req}`)
  }
  const hasCaliper=['Caliper_RL','Caliper_RR','Caliper_FL','Caliper_FR'].every(n=>nodeNames.has(n))
  if(!hasCaliper)warnings.push('Missing one or more Caliper_* nodes')
  if(!nodeNames.has('Steering_Wheel'))warnings.push('Missing Steering_Wheel node')
}

if(strict&&warnings.length)issues.push(...warnings)

const mb=(buf.byteLength/(1024*1024)).toFixed(2)
console.log(`GLB Audit: ${fileArg}`)
console.log(`  Size:       ${mb} MB (${buf.byteLength} bytes)`)
console.log(`  Hierarchy:  ${nodes.length} nodes, ${meshes.length} meshes, ${primCount} primitives`)
console.log(`  Geometry:   ${totalVerts.toLocaleString()} vertices, ${Math.round(totalTris).toLocaleString()} triangles`)
console.log(`  Materials:  ${materials.length} materials, ${textures.length} textures, ${images.length} images`)
console.log(`  Local Box:  [${min.map(v=>v.toFixed(3)).join(', ')}] .. [${max.map(v=>v.toFixed(3)).join(', ')}]`)
if(warnings.length)console.log(`  Warnings:   ${warnings.join(' | ')}`)
if(issues.length){
  console.error(`  FAILED (${issues.length} issues):`)
  for(const e of issues)console.error(`   - ${e}`)
  process.exit(1)
}
console.log('  PASSED')

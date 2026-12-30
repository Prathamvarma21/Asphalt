import {writeFileSync} from 'node:fs'
import {deflateSync} from 'node:zlib'
import * as T from 'three'

// CRC32 table for valid PNG chunks
const crcTable=new Uint32Array(256)
for(let n=0;n<256;n++){
  let c=n
  for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1)
  crcTable[n]=c>>>0
}
function crc32(buf){
  let c=0xffffffff
  for(let i=0;i<buf.length;i++)c=crcTable[(c^buf[i])&0xff]^(c>>>8)
  return (c^0xffffffff)>>>0
}
function pngChunk(type,data){
  const len=data.length
  const out=Buffer.alloc(len+12)
  out.writeUInt32BE(len,0)
  out.write(type,4,4,'ascii')
  data.copy(out,8)
  const crc=crc32(out.subarray(4,len+8))
  out.writeUInt32BE(crc,len+8)
  return out
}

/**
 * Encode raw RGBA Uint8Array pixels into a valid uncompressed-wrapper lossless PNG Buffer.
 */
export function encodePNG(width,height,rgba){
  const stride=width*4+1
  const raw=Buffer.alloc(stride*height)
  for(let y=0;y<height;y++){
    raw[y*stride]=0
    const rowOff=y*width*4
    Buffer.from(rgba.buffer,rgba.byteOffset+rowOff,width*4).copy(raw,y*stride+1)
  }
  const ihdr=Buffer.alloc(13)
  ihdr.writeUInt32BE(width,0)
  ihdr.writeUInt32BE(height,4)
  ihdr[8]=8;ihdr[9]=6;ihdr[10]=0;ihdr[11]=0;ihdr[12]=0
  const idat=deflateSync(raw,{level:6})
  return Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),
    pngChunk('IHDR',ihdr),
    pngChunk('IDAT',idat),
    pngChunk('IEND',Buffer.alloc(0))
  ])
}

/**
 * Build a Three.js DataTexture attached with a pre-encoded PNG buffer so both
 * runtime Three and our headless GLB serializer share identical PBR maps.
 */
export function makeProceduralTexture(width,height,painter,{srgb=false,repeat=[1,1],name='tex'}={}){
  const data=new Uint8Array(width*height*4)
  painter(data,width,height)
  const pngBuffer=encodePNG(width,height,data)
  const tex=new T.DataTexture(data,width,height,T.RGBAFormat)
  tex.name=name
  tex.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace
  tex.wrapS=T.RepeatWrapping
  tex.wrapT=T.RepeatWrapping
  tex.repeat.set(repeat[0],repeat[1])
  tex.needsUpdate=true
  tex.userData={pngBuffer,width,height}
  return tex
}

/**
 * Combine metallic (B) and roughness (G) grayscale painters per exact glTF 2.0 spec.
 */
export function makeMetalRoughTexture(width,height,painter,name='metalRough'){
  const data=new Uint8Array(width*height*4)
  painter(data,width,height)
  const pngBuffer=encodePNG(width,height,data)
  const tex=new T.DataTexture(data,width,height,T.RGBAFormat)
  tex.name=name
  tex.colorSpace=T.NoColorSpace
  tex.wrapS=T.RepeatWrapping
  tex.wrapT=T.RepeatWrapping
  tex.needsUpdate=true
  tex.userData={pngBuffer,width,height}
  return tex
}

/**
 * Serialize a Three.js Group/Scene directly to a spec-compliant binary GLB 2.0 Buffer.
 */
export function exportSceneToGLB(root,outPath){
  root.updateMatrixWorld(true)
  const nodes=[]
  const meshes=[]
  const materials=[]
  const textures=[]
  const images=[]
  const samplers=[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}]
  const accessors=[]
  const bufferViews=[]
  const binChunks=[]
  let binLength=0

  const extensionsUsed=new Set()
  const matMap=new Map()
  const geomMap=new Map()
  const texMap=new Map()
  const imgMap=new Map()

  function pushBin(buf,target=undefined){
    const pad=(4-(binLength%4))%4
    if(pad){
      binChunks.push(Buffer.alloc(pad))
      binLength+=pad
    }
    const byteOffset=binLength
    binChunks.push(buf)
    binLength+=buf.byteLength
    const viewDef={buffer:0,byteOffset,byteLength:buf.byteLength}
    if(target)viewDef.target=target
    bufferViews.push(viewDef)
    return bufferViews.length-1
  }

  function addImage(pngBuf,name){
    if(imgMap.has(pngBuf))return imgMap.get(pngBuf)
    const bv=pushBin(pngBuf)
    const idx=images.length
    images.push({bufferView:bv,mimeType:'image/png',name})
    imgMap.set(pngBuf,idx)
    return idx
  }

  function addTexture(tex){
    if(!tex)return null
    if(texMap.has(tex))return texMap.get(tex)
    let png=tex.userData?.pngBuffer
    if(!png&&tex.image?.data&&tex.image?.width&&tex.image?.height){
      png=encodePNG(tex.image.width,tex.image.height,tex.image.data)
    }
    if(!png)return null
    const imgIdx=addImage(png,tex.name||'image')
    const idx=textures.length
    textures.push({sampler:0,source:imgIdx,name:tex.name||'texture'})
    texMap.set(tex,idx)
    return idx
  }

  function addMaterial(mat){
    if(!mat)return undefined
    if(matMap.has(mat))return matMap.get(mat)
    const col=mat.color?mat.color.clone().convertSRGBToLinear?mat.color:mat.color:new T.Color(1,1,1)
    // In Three.js v0.180, MeshStandardMaterial.color stores linear RGB components internally
    const alpha=mat.transparent?(mat.opacity??1):1
    const def={
      name:mat.name||'material',
      pbrMetallicRoughness:{
        baseColorFactor:[col.r,col.g,col.b,alpha],
        metallicFactor:mat.metalness??0.1,
        roughnessFactor:mat.roughness??0.5
      }
    }
    if(mat.side===T.DoubleSide)def.doubleSided=true
    if(mat.transparent)def.alphaMode='BLEND'
    else if(mat.alphaTest>0){def.alphaMode='MASK';def.alphaCutoff=mat.alphaTest}
    const baseTex=addTexture(mat.map)
    if(baseTex!=null)def.pbrMetallicRoughness.baseColorTexture={index:baseTex}
    const mrTex=addTexture(mat.roughnessMap||mat.metalnessMap)
    if(mrTex!=null)def.pbrMetallicRoughness.metallicRoughnessTexture={index:mrTex}
    const nTex=addTexture(mat.normalMap)
    if(nTex!=null){
      def.normalTexture={index:nTex}
      if(mat.normalScale&&(mat.normalScale.x!==1||mat.normalScale.y!==1)){
        def.normalTexture.scale=mat.normalScale.x
      }
    }
    const aoTex=addTexture(mat.aoMap)
    if(aoTex!=null)def.occlusionTexture={index:aoTex,strength:mat.aoMapIntensity??1}
    if(mat.emissive){
      const e=mat.emissive
      const ei=mat.emissiveIntensity??1
      if(e.r>0||e.g>0||e.b>0||mat.emissiveMap){
        if(ei>1){
          def.emissiveFactor=[e.r,e.g,e.b]
          def.extensions=def.extensions||{}
          def.extensions.KHR_materials_emissive_strength={emissiveStrength:ei}
          extensionsUsed.add('KHR_materials_emissive_strength')
        }else{
          def.emissiveFactor=[e.r*ei,e.g*ei,e.b*ei]
        }
        const eTex=addTexture(mat.emissiveMap)
        if(eTex!=null)def.emissiveTexture={index:eTex}
      }
    }
    if(mat.isMeshPhysicalMaterial&&mat.clearcoat>0){
      def.extensions=def.extensions||{}
      def.extensions.KHR_materials_clearcoat={
        clearcoatFactor:mat.clearcoat,
        clearcoatRoughnessFactor:mat.clearcoatRoughness??0.1
      }
      extensionsUsed.add('KHR_materials_clearcoat')
    }
    const idx=materials.length
    materials.push(def)
    matMap.set(mat,idx)
    return idx
  }

  function addAccessorFromArray(typed,target,componentType,type,computeMinMax=false){
    const bv=pushBin(Buffer.from(typed.buffer,typed.byteOffset,typed.byteLength),target)
    const count=type==='VEC3'?typed.length/3:type==='VEC2'?typed.length/2:type==='VEC4'?typed.length/4:typed.length
    const acc={bufferView:bv,componentType,count,type}
    if(computeMinMax&&type==='VEC3'){
      const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
      for(let i=0;i<typed.length;i+=3){
        for(let k=0;k<3;k++){
          const v=typed[i+k]
          if(v<min[k])min[k]=v
          if(v>max[k])max[k]=v
        }
      }
      acc.min=min;acc.max=max
    }
    accessors.push(acc)
    return accessors.length-1
  }

  function addMesh(meshObj){
    const g=meshObj.geometry
    const matIdx=addMaterial(Array.isArray(meshObj.material)?meshObj.material[0]:meshObj.material)
    const key=g.uuid+'|'+matIdx
    if(geomMap.has(key))return geomMap.get(key)
    const attrs={}
    const pos=g.getAttribute('position')
    if(pos){
      const arr=pos.array instanceof Float32Array?pos.array:Float32Array.from(pos.array)
      attrs.POSITION=addAccessorFromArray(arr,34962,5126,'VEC3',true)
    }
    const norm=g.getAttribute('normal')
    if(norm){
      const arr=norm.array instanceof Float32Array?norm.array:Float32Array.from(norm.array)
      attrs.NORMAL=addAccessorFromArray(arr,34962,5126,'VEC3',false)
    }
    const uv=g.getAttribute('uv')
    if(uv){
      const arr=uv.array instanceof Float32Array?uv.array:Float32Array.from(uv.array)
      attrs.TEXCOORD_0=addAccessorFromArray(arr,34962,5126,'VEC2',false)
    }
    let indicesAcc
    const index=g.getIndex()
    if(index){
      const count=pos?pos.count:65536
      if(count<=65535){
        const u16=Uint16Array.from(index.array)
        indicesAcc=addAccessorFromArray(u16,34963,5123,'SCALAR',false)
      }else{
        const u32=Uint32Array.from(index.array)
        indicesAcc=addAccessorFromArray(u32,34963,5125,'SCALAR',false)
      }
    }else if(pos){
      const count=pos.count
      if(count<=65535){
        const u16=new Uint16Array(count)
        for(let i=0;i<count;i++)u16[i]=i
        indicesAcc=addAccessorFromArray(u16,34963,5123,'SCALAR',false)
      }else{
        const u32=new Uint32Array(count)
        for(let i=0;i<count;i++)u32[i]=i
        indicesAcc=addAccessorFromArray(u32,34963,5125,'SCALAR',false)
      }
    }
    const prim={attributes:attrs,mode:4}
    if(indicesAcc!=null)prim.indices=indicesAcc
    if(matIdx!=null)prim.material=matIdx
    const mIdx=meshes.length
    meshes.push({name:meshObj.name||('mesh_'+mIdx),primitives:[prim]})
    geomMap.set(key,mIdx)
    return mIdx
  }

  function addNode(obj){
    const nodeIdx=nodes.length
    const def={}
    if(obj.name)def.name=obj.name
    if(obj.position.x||obj.position.y||obj.position.z){
      def.translation=[obj.position.x,obj.position.y,obj.position.z]
    }
    if(obj.quaternion.x||obj.quaternion.y||obj.quaternion.z||obj.quaternion.w!==1){
      def.rotation=[obj.quaternion.x,obj.quaternion.y,obj.quaternion.z,obj.quaternion.w]
    }
    if(obj.scale.x!==1||obj.scale.y!==1||obj.scale.z!==1){
      def.scale=[obj.scale.x,obj.scale.y,obj.scale.z]
    }
    nodes.push(def)
    if(obj.isMesh&&obj.geometry){
      def.mesh=addMesh(obj)
    }
    if(obj.children?.length){
      def.children=obj.children.map(addNode)
    }
    return nodeIdx
  }

  const rootChildren=root.children?.length?root.children.map(addNode):[addNode(root)]
  const gltf={
    asset:{version:'2.0',generator:'ASPHALT ECHO GLB Builder'},
    scene:0,
    scenes:[{name:root.name||'Scene',nodes:rootChildren}],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers:[{byteLength:binLength}],
  }
  if(textures.length)gltf.textures=textures
  if(images.length){gltf.images=images;gltf.samplers=samplers}
  if(extensionsUsed.size)gltf.extensionsUsed=[...extensionsUsed]

  const jsonStr=JSON.stringify(gltf)
  const jsonBufRaw=Buffer.from(jsonStr,'utf8')
  const jsonPad=(4-(jsonBufRaw.byteLength%4))%4
  const jsonBuf=jsonPad?Buffer.concat([jsonBufRaw,Buffer.alloc(jsonPad,0x20)]):jsonBufRaw

  const binPad=(4-(binLength%4))%4
  if(binPad){binChunks.push(Buffer.alloc(binPad));binLength+=binPad}
  const binBuf=Buffer.concat(binChunks)
  gltf.buffers[0].byteLength=binLength

  const totalLen=12+8+jsonBuf.byteLength+8+binBuf.byteLength
  const header=Buffer.alloc(12)
  header.writeUInt32LE(0x46546C67,0)
  header.writeUInt32LE(2,4)
  header.writeUInt32LE(totalLen,8)

  const jsonHdr=Buffer.alloc(8)
  jsonHdr.writeUInt32LE(jsonBuf.byteLength,0)
  jsonHdr.writeUInt32LE(0x4E4F534A,4)

  const binHdr=Buffer.alloc(8)
  binHdr.writeUInt32LE(binBuf.byteLength,0)
  binHdr.writeUInt32LE(0x004E4942,4)

  const out=Buffer.concat([header,jsonHdr,jsonBuf,binHdr,binBuf])
  if(outPath)writeFileSync(outPath,out)
  return out
}

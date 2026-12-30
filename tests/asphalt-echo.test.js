import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import * as T from 'three'
import {roster,glbVehicles,vehicleSpec} from '../src/vehicles.js'
import {setup} from '../src/chassis.js'
import {brakeSets} from '../src/thermals.js'
import {Drive} from '../src/drive.js'
import {LightRig} from '../src/light.js'
import {PBREnvironmentRig,upgradePBRMaterial} from '../src/pbr-materials.js'
import {brand} from '../src/icons.js'
import {hasAsset} from '../src/asset.js'

test('Third-party MIT notices and ASPHALT ECHO Red & White theme branding stay intact',()=>{
  const mit=readFileSync('LICENSE','utf8')
  assert.match(mit,/Copyright \(c\) 2026 Leonxlnx and Strada contributors/)
  assert.match(mit,/Permission is hereby granted, free of charge/)
  assert(existsSync('THIRD_PARTY_LICENSES.md'))
  const html=readFileSync('index.html','utf8')
  assert.match(html,/<title>ASPHALT ECHO<\/title>/)
  assert.match(html,/#E11D48/i)
  assert.match(brand,/ASPHALT ECHO/)
  assert.match(brand,/#E11D48/i)
  const css=readFileSync('src/style.css','utf8')
  assert.match(css,/--red:#E11D48/)
  assert.match(css,/--white:#ffffff/)
})

test('Three user GLB vehicles (Porsche 992 GT3 R, Red Bull RB22, Aventador SVJ) wire cleanly across physics and brakes',()=>{
  assert.equal(roster.length,6)
  assert.equal(glbVehicles.length,3)
  for(const spec of glbVehicles){
    assert(existsSync('public/'+spec.modelUrl.replace('./','')),'missing '+spec.modelUrl)
    assert(setup[spec.id],'missing chassis setup for '+spec.id)
    assert(brakeSets[spec.id],'missing brake setup for '+spec.id)
    assert.equal(vehicleSpec(spec.id).name,spec.name)
    const d=new Drive()
    d.select(spec.id)
    assert.equal(d.carId,spec.id)
    assert.equal(d.car.name,spec.name)
    assert.equal(d.maxRPM,setup[spec.id].redline)
    assert.equal(d.ride.wheels.length,4)
  }
})

test('PBR material upgrade and LightRig bridge assign proper roles, alpha tags, and lighting sync',()=>{
  const {u}=new LightRig({})
  const rig=new PBREnvironmentRig()
  rig.attach(null,null,u)
  rig.updateLights(0)
  assert(rig.sunLight.intensity>0)
  assert(rig.hemiLight.intensity>0)

  const carMat=upgradePBRMaterial(new T.MeshStandardMaterial({name:'Paint',color:0xffffff}),u,{role:'vehicle',clearcoat:1.0})
  assert.equal(carMat.isMeshPhysicalMaterial,true)
  assert.equal(carMat.clearcoat,1.0)
  assert.equal(carMat.userData.aeBridge.aeTag.value,0.04)

  const lowMat=upgradePBRMaterial(new T.MeshPhysicalMaterial({name:'PaintLow',clearcoat:1.0}),u,{role:'vehicle',lowQuality:true})
  assert.equal(lowMat.clearcoat,0)

  const worldMat=upgradePBRMaterial(new T.MeshStandardMaterial({name:'Stone'}),u,{role:'world'})
  assert.equal(worldMat.userData.aeBridge.aeTag.value,1.0)
})

test('Generated Dolomites environment GLB props binary chunk and generated vector_s6 cleanup verified',()=>{
  assert(!existsSync('public/models/vektor_s6.glb'))
  assert(existsSync('public/models/dolomites_props.glb'))
  const buf=readFileSync('public/models/dolomites_props.glb')
  assert.equal(buf.readUInt32LE(0),0x46546C67)
  assert.equal(buf.readUInt32LE(4),2)
  assert.equal(buf.readUInt32LE(8),buf.byteLength)

  assert.equal(hasAsset(glbVehicles[0].modelUrl),true)
  globalThis.__stradaFiles={'models/dolomites_props.glb':'blob:test'}
  try{
    assert.equal(hasAsset('./models/dolomites_props.glb'),true)
    assert.equal(hasAsset(glbVehicles[0].modelUrl),false)
  }finally{
    delete globalThis.__stradaFiles
  }
})

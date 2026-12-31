// Interactive WebGL2 gameplay & regression verifier for ASPHALT ECHO / Strada.
// Exercises acceleration, steering, braking, camera cycling, collisions, terrain
// streaming, audio initialization, and captures visual verification shots.
import {launchBrowser} from './browser-launch.mjs'
import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

const host=process.env.HOST||'http://127.0.0.1:5174'
const out=path.resolve('temp',process.env.OUT||'gameplay-verify')
const saveShots=process.env.SHOTS==='1'
await mkdir(out,{recursive:true})

const browser=await launchBrowser()
const errors=[],warnings=[]
const report={host,started:new Date().toISOString(),checks:{}}
try{
  const page=await browser.newPage({viewport:{width:1440,height:810},deviceScaleFactor:1})
  page.on('console',m=>{
    if(m.type()==='error')errors.push(m.text().slice(0,1200))
    if(m.type()==='warning')warnings.push(m.text().slice(0,360))
  })
  page.on('pageerror',m=>errors.push(String(m)))

  const url=new URL(host)
  url.searchParams.set('diagnostics','1')
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:25000})
  if(saveShots){
    await page.waitForFunction(()=>{const p=document.querySelector('#load .plate.visible');return p&&p.complete&&p.naturalWidth>0},null,{timeout:10000})
    await page.screenshot({path:path.join(out,'00_start_screen.png')})
  }
  await page.waitForFunction(()=>window.ready||document.querySelector('#load.error'),null,{polling:200,timeout:65000})
  assert(await page.evaluate(()=>!!window.ready),await page.locator('#loadMessage').textContent())

  report.gpu=await page.evaluate(()=>{
    const gl=game.r.getContext(),dbg=gl.getExtension('WEBGL_debug_renderer_info')
    return dbg?gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL):'Unknown'
  })
  assert.doesNotMatch(report.gpu,/swiftshader|llvmpipe/i,'Hardware GPU acceleration inactive')

  // Enable FPS overlay for verification
  await page.evaluate(()=>{app.prefs.fps=true;app.applyPrefs()})
  await page.waitForTimeout(350)

  // 1. Accelerate with W (also unlocks WebAudio on first trusted keydown)
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(1600)
  await page.keyboard.up('KeyW')
  const accel=await page.evaluate(()=>({
    d:state.d,vel:state.vel,kmh:state.kmh,rpm:state.rpm,carId:state.carId,
    gear:state.gear,page:app.menu.page,throttle:state.throttle,keys:[...app.input.keys],
    chunks:game.chunks.size,audioStarted:!!app.audio.ac,fps:app.fps
  }))
  assert(accel.vel>8&&accel.d>6,'Vehicle failed to accelerate on W: '+JSON.stringify({...accel,errors}))
  assert(accel.chunks>=6,'Terrain/road chunks did not stream')
  assert(accel.audioStarted,'AudioContext did not initialize on keydown')
  report.checks.acceleration=accel

  // 2. Steer left (A) and right (D)
  const lBefore=await page.evaluate(()=>state.l)
  await page.keyboard.down('KeyW')
  await page.keyboard.down('KeyA')
  await page.waitForTimeout(450)
  const lLeft=await page.evaluate(()=>({d:state.d,l:state.l,steer:state.steer,lat:state.lat}))
  await page.keyboard.up('KeyA')
  await page.keyboard.down('KeyD')
  await page.waitForTimeout(1350)
  const lRight=await page.evaluate(()=>({d:state.d,l:state.l,steer:state.steer,lat:state.lat}))
  await page.keyboard.up('KeyD')
  await page.keyboard.up('KeyW')
  assert(lLeft.steer<-.01&&lLeft.l<lBefore-.15,'Left steering did not steer left: '+JSON.stringify({lBefore,lLeft}))
  assert(lRight.steer>.01&&lRight.lat>0.5,'Right steering did not counter-steer right: '+JSON.stringify({lLeft,lRight}))
  report.checks.steering={lBefore,lLeft,lRight}

  // 3. Brake with S
  const velBeforeBrake=await page.evaluate(()=>state.vel)
  await page.keyboard.down('KeyS')
  await page.waitForTimeout(1000)
  await page.keyboard.up('KeyS')
  const velAfterBrake=await page.evaluate(()=>state.vel)
  assert(velAfterBrake<velBeforeBrake-3,'Braking with S did not decelerate')
  report.checks.braking={velBeforeBrake,velAfterBrake}

  // 4. Cycle all 5 cameras with C
  const cams=[]
  for(let i=0;i<5;i++){
    cams.push(await page.evaluate(()=>({
      camIndex:game.camIndex,cockpitVisible:game.cockpit.root.visible,
      carIsGLB:!!game.car?.isGLB,
      pos:game.camera.position.toArray().map(v=>+v.toFixed(2))
    })))
    await page.keyboard.press('KeyC')
    await page.waitForTimeout(180)
  }
  assert.equal(new Set(cams.map(c=>c.camIndex)).size,5,'Camera cycle did not visit all 5 views')
  assert(cams.some(c=>c.camIndex===4&&(c.cockpitVisible||c.carIsGLB)),'Cockpit camera did not activate cockpit view')
  report.checks.cameras=cams

  // 4b. Verify all 3 user GLB vehicles load, pose, and render cleanly
  const glbChecks=[]
  for(const carId of [3,4,5]){
    const t0=performance.now()
    await page.evaluate(id=>app.select(id),carId)
    await page.waitForTimeout(250)
    const info=await page.evaluate(()=>({
      id:state.carId,
      name:state.car?.name,
      wheels:game.car?.rims?.filter(Boolean).length??0,
      hasSteerWheel:!!game.car?.steeringWheel,
      tris:game.r.info.render.triangles,
      calls:game.r.info.render.calls
    }))
    info.switchMs=Math.round(performance.now()-t0)
    assert.equal(info.wheels,4,'Missing 4 wheel pivots for '+info.name)
    glbChecks.push(info)
  }
  await page.evaluate(()=>app.select(3))
  await page.waitForTimeout(200)
  report.checks.glbVehicles=glbChecks

  // 5. Collision & repair test: steer deliberately into the right guardrail at speed
  await page.evaluate(()=>{
    app.restart(80,'drive')
    state.vel=24;state.l=3.2;state.yaw=.28
  })
  await page.keyboard.down('KeyW')
  await page.keyboard.down('KeyD')
  await page.waitForTimeout(850)
  await page.keyboard.up('KeyD')
  await page.keyboard.up('KeyW')
  const hit=await page.evaluate(()=>({
    bodyWear:state.bodyWear,
    contact:state.contact?{deltaV:state.contact.deltaV,side:state.contact.side}:null
  }))
  assert(hit.bodyWear>0||hit.contact,'Expected guardrail collision was not detected')
  await page.keyboard.press('KeyR')
  await page.waitForTimeout(200)
  const repaired=await page.evaluate(()=>({bodyWear:state.bodyWear,l:state.l}))
  assert.equal(repaired.bodyWear,0,'Repair (R) did not reset bodyWear')
  report.checks.collision={hit,repaired}

  if(saveShots){
    // Capture 1..7 showcase views + Red & White UI + RB22 & SVJ shots
    await page.evaluate(async()=>{
      await app.select(3)
      app.restart(260,'drive')
      app.prefs.sky=0;app.prefs.camera=0;app.prefs.fps=true;app.applyPrefs()
      state.vel=24;state.started=true
      game.draw(state,state.time,null,false)
    })
    await page.waitForTimeout(350)
    // 2. Rear chase + 7. Performance overlay + Red & White HUD
    await page.screenshot({path:path.join(out,'02_rear_chase_fps.png')})
    await page.evaluate(()=>{app.menu.show('garage')})
    await page.waitForTimeout(350)
    await page.screenshot({path:path.join(out,'08_red_white_garage_ui.png')})
    await page.evaluate(()=>{app.menu.close()})
    // 1. Front vehicle view (Porsche 992 GT3 R in Dolomites golden hour)
    await page.evaluate(()=>{
      app.menu.show('photo')
      app.menu.orbit={azimuth:2.75,pitch:.18,height:.62,radius:5.4,fov:34,aperture:0,focus:0}
      app.invalidate()
    })
    await page.waitForTimeout(450)
    await page.screenshot({path:path.join(out,'01_front_vehicle.png')})
    // 4. Vehicle reflections (3/4 wet road + metallic clearcoat)
    await page.evaluate(()=>{
      app.prefs.weather=2;app.applyPrefs()
      app.menu.orbit={azimuth:-.68,pitch:.19,height:.64,radius:5.2,fov:33,aperture:0,focus:0}
      app.invalidate()
    })
    await page.waitForTimeout(550)
    await page.screenshot({path:path.join(out,'04_vehicle_reflections.png')})
    await page.evaluate(()=>{app.menu.close();app.prefs.weather=0;app.applyPrefs()})
    // 3. Dolomites Mountain Road & Stone Tunnel Approach (d = 1365 looking toward Tunnel 0 at 1472m)
    await page.evaluate(()=>{
      app.restart(1365,'drive')
      app.prefs.sky=0;app.prefs.camera=0;app.prefs.fps=true;app.applyPrefs()
      state.vel=22;state.started=true
      game.draw(state,state.time,null,false)
    })
    await page.waitForTimeout(450)
    await page.screenshot({path:path.join(out,'03_mountain_road.png')})
    // 5. Dolomites Terrain, Limestone Outcrops & Pine Vegetation
    await page.evaluate(()=>{
      app.restart(320,'drive')
      app.prefs.sky=0;app.prefs.camera=0;app.prefs.fps=true;app.applyPrefs()
      game.draw(state,state.time,null,false)
    })
    await page.waitForTimeout(450)
    await page.screenshot({path:path.join(out,'05_terrain_vegetation.png')})
    // 6. Cockpit view (Porsche GT3 R interior)
    await page.evaluate(()=>{
      app.restart(360,'drive')
      app.prefs.sky=0;app.prefs.camera=4;app.prefs.fps=true;app.applyPrefs()
      game.draw(state,state.time,null,false)
    })
    await page.waitForTimeout(450)
    await page.screenshot({path:path.join(out,'06_cockpit_view.png')})
    // Red Bull RB22 & Lamborghini SVJ showcase captures
    for(const [carId,fname] of [[4,'09_rb22_f1.png'],[5,'10_aventador_svj.png']]){
      await page.evaluate(async id=>{
        await app.select(id)
        app.restart(260,'drive')
        app.prefs.sky=0;app.prefs.camera=0;app.prefs.fps=true;app.applyPrefs()
        state.vel=24;state.started=true
        game.draw(state,state.time,null,false)
      },carId)
      await page.waitForTimeout(450)
      await page.screenshot({path:path.join(out,fname)})
    }
    // 7. Live Performance Overlay capture after active cruise measurement (>1.3s)
    await page.evaluate(async()=>{
      await app.select(3)
      app.restart(160,'drive')
      app.prefs.camera=0;app.prefs.fps=true;app.applyPrefs()
    })
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(1600)
    await page.keyboard.up('KeyW')
    await page.screenshot({path:path.join(out,'07_performance_overlay.png')})
  }

  assert.equal(errors.length,0,'Console/page errors: '+errors.join('; '))
  report.errors=errors
  report.warnings=warnings
  report.passed=true
  await writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2))
  console.log('GAMEPLAY VERIFY PASSED',JSON.stringify({gpu:report.gpu,checks:Object.keys(report.checks)}))
}finally{
  await browser.close()
}

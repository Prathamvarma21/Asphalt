import * as T from 'three'
import {clamp,mix} from './route.js'

const ENV_SIZE=128
const skyColorA=new T.Color()
const skyColorB=new T.Color()
const groundColorA=new T.Color()

function buildFallbackEnvTexture(){
  if(typeof document==='undefined')return null
  const c=document.createElement('canvas')
  c.width=ENV_SIZE*2;c.height=ENV_SIZE
  const ctx=c.getContext('2d')
  if(!ctx)return null
  const g=ctx.createLinearGradient(0,0,0,c.height)
  g.addColorStop(0,'#2b4a72')
  g.addColorStop(0.36,'#86a4c4')
  g.addColorStop(0.49,'#e5c8a2')
  g.addColorStop(0.51,'#53585e')
  g.addColorStop(0.75,'#292d31')
  g.addColorStop(1,'#141619')
  ctx.fillStyle=g
  ctx.fillRect(0,0,c.width,c.height)
  // Soft warm solar lobe for crisp clearcoat highlights prior to first cube probe update
  const sunG=ctx.createRadialGradient(c.width*.34,c.height*.38,2,c.width*.34,c.height*.38,c.height*.26)
  sunG.addColorStop(0,'rgba(255,246,224,0.95)')
  sunG.addColorStop(0.35,'rgba(255,214,158,0.45)')
  sunG.addColorStop(1,'rgba(255,214,158,0)')
  ctx.fillStyle=sunG
  ctx.fillRect(0,0,c.width,c.height)
  const tex=new T.CanvasTexture(c)
  tex.mapping=T.EquirectangularReflectionMapping
  tex.colorSpace=T.SRGBColorSpace
  tex.needsUpdate=true
  return tex
}

const aeInjectHeader=/*glsl*/`
uniform vec3 aeSun, aeKeyLight, aeBounce, aeMist, aeTunnelHue;
uniform sampler2DShadow aeShadeDepth, aeShadeLast;
uniform mat4 aeShadeVP, aeShadeLastVP;
uniform float aeShadeHistory, aeShadePixel, aePassId, aeUnder, aeSight, aeForest, aeRainCloud, aeExposure, aeTag;
varying vec3 vAeWorld;
float aeSat(float x){return clamp(x,0.,1.);}
float aeSunShaft(vec3 v){float k=max(0.,dot(v,aeSun));return k*k*k*k;}
vec3 aeFogTint(vec3 v){
  float k=aeSunShaft(v);
  return aeMist*(.78+.22*k)+vec3(.132,.082,.027)*k*(1.-aeRainCloud);
}
vec3 aeAerial(vec3 col,vec3 p){
  vec3 ray=p-cameraPosition;
  float dist=length(ray);
  float thick=.00082+aeForest*.00197+aeRainCloud*.00581;
  float haze=1.-exp(-dist*thick);
  float falloff=smoothstep(.64,1.,dist/max(1.,aeSight));
  return mix(col,aeFogTint(ray/max(.001,dist)),haze+falloff*(1.-haze)*.56);
}
float aeCoverageAt(sampler2DShadow atlas,vec3 s){
  float g=max(abs(s.x-.5),abs(s.y-.5));
  if(g>.50||s.z<0.||s.z>=1.)return 1.;
  return mix(texture(atlas,s),1.,smoothstep(.405,.50,g));
}
float aeStaticShadow(vec3 p){
  vec3 here=(aeShadeVP*vec4(p,1.)).xyz*.5+.5;
  float sunlit=aeCoverageAt(aeShadeDepth,here);
  if(aeShadeHistory>0.){
    vec3 last=(aeShadeLastVP*vec4(p,1.)).xyz*.5+.5;
    sunlit=mix(sunlit,aeCoverageAt(aeShadeLast,last),aeShadeHistory);
  }
  return sunlit;
}
vec3 aeTone(vec3 c){
  c=max(vec3(0.),c*aeExposure);
  c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
  return pow(clamp(c,vec3(0.),vec3(1.)),vec3(1./2.2));
}
`

export function pbrUniformBridge(u,role='vehicle',extra={}){
  return {
    aeSun:u.sun,
    aeKeyLight:u.keyLight,
    aeBounce:u.bounce,
    aeMist:u.mist,
    aeTunnelHue:u.tunnelHue,
    aeShadeDepth:u.shadeDepth,
    aeShadeLast:u.shadeLast,
    aeShadeVP:u.shadeVP,
    aeShadeLastVP:u.shadeLastVP,
    aeShadeHistory:u.shadeHistory,
    aeShadePixel:u.shadePixel,
    aePassId:u.passId,
    aeUnder:u.under,
    aeSight:u.sight,
    aeForest:u.forest,
    aeRainCloud:u.rainCloud,
    aeExposure:{value:extra.exposure??1.08},
    aeTag:{value:role==='vehicle'?0.04:role==='lamp'?0.04:role==='glass'?0.08:1.0},
  }
}

/**
 * Upgrade a Three.js MeshStandardMaterial or MeshPhysicalMaterial to match
 * Strada's linear-to-display mainTarget tone calibration, live staticShadow
 * waterfall, tunnel bounce, aerial fog, and Optics motion-blur alpha tagging.
 */
export function upgradePBRMaterial(material,u,opts={}){
  if(!material||material.userData?.aeUpgraded)return material
  const role=opts.role??'vehicle'
  const low=opts.lowQuality??false
  let mat=material
  if(!low&&opts.clearcoat!=null&&!mat.isMeshPhysicalMaterial){
    const phys=new T.MeshPhysicalMaterial()
    T.MeshStandardMaterial.prototype.copy.call(phys,mat)
    phys.name=mat.name
    phys.userData={...mat.userData}
    mat.dispose()
    mat=phys
  }
  if(mat.isMeshPhysicalMaterial&&opts.clearcoat!=null){
    mat.clearcoat=low?0:opts.clearcoat
    mat.clearcoatRoughness=opts.clearcoatRoughness??0.12
  }
  if(opts.envMapIntensity!=null)mat.envMapIntensity=opts.envMapIntensity
  if(opts.side!=null)mat.side=opts.side
  if(low){
    if(mat.isMeshPhysicalMaterial){
      mat.clearcoat=0
      mat.transmission=0
    }
    if(opts.dropNormalInLow&&mat.normalMap){
      mat.normalMap=null
    }
  }
  if(!u){
    mat.userData.aeUpgraded=true
    mat.userData.aeRole=role
    return mat
  }
  const bridge=pbrUniformBridge(u,role,opts)
  mat.userData.aeBridge=bridge
  mat.userData.aeRole=role
  mat.userData.aeUpgraded=true
  const key=`ae-pbr-${role}-${low?1:0}-${opts.shadowReceive!==false?1:0}`
  mat.customProgramCacheKey=()=>key
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,bridge)
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>\nvarying vec3 vAeWorld;`)
      .replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
#ifdef USE_INSTANCING
  vAeWorld=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
#else
  vAeWorld=(modelMatrix*vec4(transformed,1.)).xyz;
#endif`)
    const shadowMul=opts.shadowReceive!==false
      ?`float aeSh=mix(.38,1.,aeStaticShadow(vAeWorld+vec3(0.,.04,0.)));\n  gl_FragColor.rgb*=mix(1.,aeSh,.55);`
      :''
    const tunnelTerm=role==='vehicle'||role==='lamp'||role==='glass'
      ?`if(aeUnder>.01){gl_FragColor.rgb+=aeTunnelHue*aeUnder*.08;}`
      :''
    const tagExpr=role==='glass'
      ?`min(.32,gl_FragColor.a)`
      :`aeTag`
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>\n${aeInjectHeader}`)
      .replace('#include <dithering_fragment>',`
  #include <dithering_fragment>
  ${shadowMul}
  ${tunnelTerm}
  vec3 aeDisplay=aeTone(gl_FragColor.rgb);
  gl_FragColor=vec4(aeAerial(aeDisplay,vAeWorld),${tagExpr});
`)
  }
  mat.needsUpdate=true
  return mat
}

export class PBREnvironmentRig{
  constructor(){
    this.sunLight=new T.DirectionalLight(0xfff1dc,2.35)
    this.hemiLight=new T.HemisphereLight(0xb8cde4,0x555c63,1.05)
    this.ambientLight=new T.AmbientLight(0xdce6f2,0.28)
    this.group=new T.Group()
    this.group.name='PBR Environment Lights'
    this.group.add(this.sunLight,this.sunLight.target,this.hemiLight,this.ambientLight)
    for(const l of [this.sunLight,this.sunLight.target,this.hemiLight,this.ambientLight])l.layers.enableAll()
    this.pmrem=null
    this.envRT=null
    this.fallbackRT=null
    this.envTexture=null
    this.lastProbeStamp=-1
    this.materials=new Set()
  }
  attach(renderer,scene,u){
    this.scene=scene
    this.u=u
    if(scene&&!this.group.parent)scene.add(this.group)
    if(renderer&&!this.pmrem){
      this.pmrem=new T.PMREMGenerator(renderer)
      this.pmrem.compileCubemapShader()
      const equirect=buildFallbackEnvTexture()
      if(equirect){
        this.fallbackRT=this.pmrem.fromEquirectangular(equirect)
        this.envTexture=this.fallbackRT.texture
        equirect.dispose()
      }
      if(scene&&this.envTexture)scene.environment=this.envTexture
    }
  }
  registerMaterial(mat){
    if(mat)this.materials.add(mat)
    if(this.envTexture&&mat&&'envMap' in mat&&!mat.envMap){
      mat.envMap=this.envTexture
      mat.needsUpdate=true
    }
    return mat
  }
  updateLights(d=0){
    const u=this.u
    if(!u)return
    const sunDir=u.sun.value
    const px=u.playerPos.value.x,py=u.playerPos.value.y,pz=u.playerPos.value.z
    this.sunLight.position.set(px+sunDir.x*60,py+sunDir.y*60,pz+sunDir.z*60)
    this.sunLight.target.position.set(px,py,pz)
    this.sunLight.target.updateMatrixWorld()
    const dusk=clamp(u.dusk.value,0,1)
    const under=clamp(u.under.value,0,1)
    const rain=clamp(u.rainCloud.value,0,1)
    const kl=u.keyLight.value
    this.sunLight.color.setRGB(kl.x,kl.y,kl.z)
    this.sunLight.intensity=mix(2.55,2.25,dusk)*(1-.86*under)*(1-.55*rain)
    const bc=u.bounce.value
    skyColorA.setRGB(mix(.62,.92,dusk),mix(.77,.62,dusk),mix(.96,.44,dusk))
    skyColorB.setRGB(bc.x,bc.y,bc.z)
    skyColorA.lerp(skyColorB,rain*.62)
    groundColorA.setRGB(bc.x*.65,bc.y*.65,bc.z*.68)
    this.hemiLight.color.copy(skyColorA)
    this.hemiLight.groundColor.copy(groundColorA)
    this.hemiLight.intensity=mix(1.18,0.48,under)
    if(under>.05){
      const th=u.tunnelHue.value
      this.ambientLight.color.setRGB(mix(0.85,th.x,under),mix(0.88,th.y,under),mix(0.95,th.z,under))
      this.ambientLight.intensity=mix(0.24,0.62,under)
    }else{
      this.ambientLight.color.setRGB(0.86,0.9,0.96)
      this.ambientLight.intensity=0.22*(1-.2*rain)
    }
  }
  updateProbe(renderer,cubeTexture,force=false,stamp=0){
    if(!renderer||!cubeTexture||!this.pmrem)return
    if(!force&&this.lastProbeStamp>=0&&stamp-this.lastProbeStamp<24)return
    this.lastProbeStamp=stamp
    try{
      const next=this.pmrem.fromCubemap(cubeTexture)
      if(this.envRT&&this.envRT!==this.fallbackRT)this.envRT.dispose()
      this.envRT=next
      this.envTexture=next.texture
      if(this.scene)this.scene.environment=this.envTexture
      for(const m of this.materials){
        if(m.envMap!==this.envTexture){
          m.envMap=this.envTexture
        }
      }
    }catch{
      // Keep fallback equirectangular PMREM if cubemap isn't ready yet
    }
  }
  dispose(){
    this.group.removeFromParent()
    this.envRT?.dispose()
    this.fallbackRT?.dispose()
    this.pmrem?.dispose()
    this.materials.clear()
  }
}

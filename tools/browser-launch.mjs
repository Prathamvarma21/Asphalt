// Platform-specific Playwright Chromium launch options for hardware WebGL2.
// Windows uses ANGLE D3D11; macOS uses Chromium's native hardware ANGLE/GL
// backend without forcing Windows-only D3D11 or Metal flags that may fall back
// to SwiftShader on older macOS GPUs; Linux uses default GL/Vulkan/EGL.
import {chromium} from 'playwright'

export function browserArgs(extra=[]){
  const base=['--enable-gpu','--ignore-gpu-blocklist']
  const angle=process.env.BROWSER_ANGLE
  if(angle){
    base.push('--use-gl=angle','--use-angle='+angle)
  }else if(process.platform==='win32'){
    base.push('--use-angle=d3d11')
  }
  return [...base,...extra]
}

export function launchBrowser({channel=process.env.CHANNEL||'chrome',headless=true,extraArgs=[]}={}){
  return chromium.launch({
    channel,
    headless,
    args:browserArgs(extraArgs)
  })
}

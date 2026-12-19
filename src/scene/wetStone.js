import * as T from 'three'

export const TILE_DEPTH = .592
const LAMP_RADIUS = 12.2, LAMP_HEIGHT = 9

function texture(bytes, width, height, format) {
  const map = new T.DataTexture(bytes, width, height, format)
  map.wrapS = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

// 采样同一张小噪声图的不同尺度，分别表现积水、石纹和粗糙表面。
function stoneGrain() {
  const bytes = new Uint8Array(128 * 128 * 4)
  let seed = 3721
  for (let i = 0; i < bytes.length; i++) {
    seed = seed * 16807 % 2147483647
    bytes[i] = seed >>> 23
  }
  const map = texture(bytes, 128, 128, T.RGBAFormat)
  map.wrapT = T.RepeatWrapping
  return map
}

// 将围绕广场的灯、窗与檐下小灯珠投到圆柱上。只烘焙一次，旋转视角时
// 在地面按反射方向查表，避免为数百个光源单独布灯或重绘镜像场景。
function lanternStrip(lights) {
  const width = 512, height = 96
  const bytes = new Uint8Array(width * height)
  for (const [x,y,z,size] of lights) {
    if (size < .1) continue // 萤火虫不在墙面
    const distance = Math.hypot(x,z)
    const u = width * (.5 + Math.atan2(x,-z) / (Math.PI*2))
    const v = height * (y / LAMP_HEIGHT) * LAMP_RADIUS / distance
    const spread = size * LAMP_RADIUS / distance
    const power = Math.min(1,spread * .81)
    const sx = .59 + spread * 1.35, sy = 2.4 + spread * 4.2
    for (let j = Math.max(0,Math.floor(v-3*sy)); j <= Math.min(height-1,v+3*sy); j++) {
      const dy = ((j+.5-v)/sy)**2
      for (let i = Math.floor(u-3*sx); i <= u+3*sx; i++) {
        const r2 = dy + ((i+.5-u)/sx)**2
        const glow = power * (193*Math.exp(-r2*1.8) + 62*Math.exp(-r2*.33))
        const k = j * width + (i+width)%width
        bytes[k] = Math.min(255, bytes[k]+glow)
      }
    }
  }
  return texture(bytes, width, height, T.RedFormat)
}

export function wetStone(lights,clock,omen) {
  const grain = stoneGrain(), strip = lanternStrip(lights)
  const material = new T.ShaderMaterial({
    side: T.DoubleSide, lights: true, fog: true, vertexColors: true,
    uniforms: {
      ...T.UniformsUtils.merge([T.UniformsLib.lights,T.UniformsLib.fog]),
      grain: {value:grain}, strip: {value:strip}, clock, omen,
    },
    vertexShader: `
      #include <fog_pars_vertex>
      attribute vec4 slab;
      varying vec4 vSlab;
      varying vec3 point, albedo;
      void main() {
        point = position;
        albedo = color;
        vSlab = slab;
        vec4 mvPosition = modelViewMatrix * vec4(position,1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      #include <lights_pars_begin>
      uniform sampler2D grain, strip;
      uniform float clock, omen;
      varying vec4 vSlab;
      varying vec3 point, albedo;

      void main() {
        vec2 p = point.xz;
        vec4 pool = texture2D(grain,p*.0048);
        vec4 stone = texture2D(grain,p*.036);
        vec4 fleck = texture2D(grain,p*.28);
        float water = smoothstep(.38,.64,pool.r*.62 + stone.b*.25 + fleck.g*.13);
        float wet = (.26 + water*.74) * (1. - .33*vSlab.w);
        vec3 base = albedo * vec3(.54,.71,.86) * (.89 + .18*stone.a + .17*fleck.a - .32*wet);
        // 石缝内侧的窄切面有明暗两边，远处按像素覆盖率柔化。
        vec2 sides = min(vSlab.xy, vec2(vSlab.z,${TILE_DEPTH}) - vSlab.xy);
        float edge = min(sides.x,sides.y) + .016*(fleck.b-.5);
        float aa = min(.06, fwidth(edge));
        if (vSlab.z > 0.) {
          float bevel = 1.-smoothstep(.008,.035+aa,edge);
          float lip = smoothstep(.0,.014+aa,edge) * bevel;
          base *= 1.-.59*bevel;
          base += vec3(.043,.085,.12)*lip*(.4+.6*step(.29,vSlab.y));
          wet *= 1.-bevel;
        } else {
          // 石缝和木栈道不积水，花纹与金属嵌线保持清晰。
          wet *= point.y<0. ? .06 : .38;
        }

        vec2 view = p-cameraPosition.xz;
        float dist = max(.001,length(view));
        vec2 ray = view / dist;
        float grazing = dist / (dist+cameraPosition.y);
        float b = dot(ray,p);
        float reach = sqrt(max(0.,b*b+${LAMP_RADIUS**2}-dot(p,p))) - b;
        vec2 hit = p + ray*reach;
        vec2 uv = vec2(.5+atan(hit.x,-hit.y)/PI2, reach*cameraPosition.y/(dist*${LAMP_HEIGHT}.));
        // 破碎的金色灯影与冷色月光带。水洼中反射更清楚，干燥面上更散。
        vec2 ripple = .52*stone.rg + .26*fleck.rg + .22*pool.gb - .5;
        ripple.y += .04*sin(clock*1.9 + p.y*7. + stone.b*3.);
        uv += ripple*vec2(.025,.36)*(1.27-.65*water);
        float lantern = texture2D(strip,uv).r * (1.-smoothstep(.64,1.,uv.y));
        float arc = max(0., dot(ray,vec2(-.323,-.946)));
        float moon = .14*pow(arc,19.) + .34*pow(arc,180.);
        vec3 silver = mix(vec3(.62,.84,1.),vec3(.074,.86,.66),omen);
        vec3 gold = mix(vec3(1.,.34,.056),vec3(.072,.84,.45),omen);
        vec3 result = mix(base,base*vec3(.42,.79,.84) + vec3(.0,.32,.13)*base.r,omen);
        float gloss = wet * (.46 + fleck.b*.59) * grazing*grazing;
        result += gloss*(silver*(moon+.061) + gold*lantern*1.67);

        // 挥剑与命中闪光沿用场景中的短程点光，限制峰值，保留预警对比度。
        #if NUM_POINT_LIGHTS > 0
          vec3 pos = (viewMatrix * vec4(point,1.)).xyz;
          vec3 up = viewMatrix[1].xyz;
          for (int i=0; i<NUM_POINT_LIGHTS; i++) {
            IncidentLight flash;
            getPointLightInfo(pointLights[i],pos,flash);
            float incidence = max(0.,dot(up,flash.direction));
            result += min(flash.color,vec3(9.)) * incidence * (base*.26 + .018*wet);
          }
        #endif
        gl_FragColor = vec4(result,1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
  material.addEventListener('dispose', () => {
    grain.dispose()
    strip.dispose()
  })
  return material
}

import * as T from 'three'
import { wetStone, TILE_DEPTH } from './wetStone.js'

const { sin, cos, PI } = Math
const TAU = 2 * PI

// 天空、远山与倒影共用一个远景。方位固定在世界坐标中，跟随视角转动。
function nightSky(clock, omen, lift) {
  const material = new T.ShaderMaterial({
    uniforms: { clock, omen, lift },
    side: T.BackSide, depthWrite: false,
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform float clock, omen, lift;
      varying vec3 ray;
      float rand(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031, .103, .0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float noiseAt(vec2 v) {
        vec2 p = floor(v), w = fract(v);
        w *= w * (3.-2.*w);
        return mix(mix(rand(p),rand(p+vec2(1,0)),w.x),
                   mix(rand(p+vec2(0,1)),rand(p+vec2(1)),w.x),w.y);
      }
      float clouds(vec2 p) {
        return noiseAt(p)*.56 + noiseAt(2.13*p+1.68)*.3 + noiseAt(p*4.5)*.14;
      }
      float stars(vec2 p) {
        float seed = rand(floor(p));
        vec2 uv = fract(p) - .5;
        float sparkle = .73 + .27*sin(clock*1.9+78.*seed);
        float core = 1.-smoothstep(.0, .099, length(uv));
        float flare = max(0.,1.-abs(uv.x*uv.y)*248.) * (1.-smoothstep(0.,.25,length(uv)));
        return smoothstep(.895,.997,seed) * sparkle * (core+flare*step(.971,seed)*.65);
      }
      void main() {
        vec3 d = normalize(ray);
        // 镜头贴地时抬升远景，让月亮和近处檐口错开。
        vec3 moon = normalize(vec3(-.323, lift-.057, -.946));
        float angle = atan(d.x, -d.z);
        float h = d.y + .184 - .52 * lift;
        float dist = length(d-moon);
        vec3 tint = mix(vec3(1.,.55,.185),vec3(.026,1.,.55),omen);
        vec3 col;
        if (h < 0.) {
          float stripe = noiseAt(vec2(angle*28.,h*370.+clock*1.8));
          float ripple = noiseAt(vec2(angle*85.+clock*.69, h*612.));
          float shimmer = abs(angle+.329+(ripple-.5)*.136);
          float glint = (1.-smoothstep(.016,.16,shimmer)) * smoothstep(.39,.92,stripe);
          float lamps = pow(abs(cos(angle*11.+ripple*.35)),24.)*smoothstep(.56,.95,ripple);
          col = mix(vec3(.016,.135,.16),vec3(.002,.026,.053),smoothstep(.0,.18,-h));
          col = mix(col,col*vec3(.48,.68,.47),omen) + tint*(glint+lamps*.45);
        } else {
          vec2 sky = vec2(angle,h);
          float haze = smoothstep(.008,.285+.45*lift,h);
          vec3 horizon = mix(vec3(.068,.28,.32),vec3(.006,.095,.065),omen);
          vec3 zenith = mix(vec3(.003,.009,.044),vec3(.002,.003,.012),omen);
          col = mix(horizon,zenith,haze);
          col += haze * (stars(sky*53.)*.83 + stars(sky*84.)*.45);
          float halo = exp(-dist*11.);
          col += tint*(.7*halo+1.09*exp(-abs(dist-.065)*96.)*.45);
          vec2 flow = vec2(angle*4. + clock*.032, h*24.);
          float mist = clouds(flow + .32*noiseAt(flow*.67));
          float wisps = clouds(flow*1.75 + vec2(-clock*.103,4.1));
          float cover = smoothstep(.51,.83,mist+.16*wisps);
          vec3 cloud = mix(horizon*.35 + tint*halo*.95,zenith*3.,.68*cover);
          col = mix(col,cloud,cover*.74);
          if (dist < .073) {
            float mottling = clouds(d.xy*76.) * .22;
            vec3 disc = vec3(1.,.91,.61) - mottling * vec3(.08,.53,1.);
            float crescent = smoothstep(.051,.062,length(d-moon+vec3(.008,.011,0.)));
            vec3 eclipse = vec3(.001,.033,.042) + tint*(crescent+mottling*.38);
            col = mix(col,mix(disc,eclipse,omen),1.-smoothstep(.061,.063,dist));
          }
          col = mix(col,cloud,smoothstep(.64,.86,wisps)*.46);
          // 异变时，绿色天光和月环沿着流云起伏。
          if (omen > .001) {
            float folds = .18+.046*sin(angle*7.+clock)+.053*sin(angle*3.-clock*.81);
            float arc = h-folds-.068*mist;
            float veil = exp(-abs(arc)*12.)*smoothstep(-.016,.04,arc);
            float ring = abs(dist-.109-.006*sin(20.*angle+clock*2.7));
            col += vec3(.006,.83,.45)*omen*(veil*(.08+.64*wisps)+.48*exp(-ring*324.));
          }
          float ridge = .044 + .023*sin(angle*13.) + .01*sin(angle*39.) + .004*cos(angle*137.);
          if (h < ridge) col = horizon*.44;
          if (h < .029 + .014*sin(angle*24.) + .004*sin(angle*87.)) col = horizon*.19;
        }
        gl_FragColor = vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  })
  const sky = new T.Mesh(new T.SphereGeometry(1, 36, 24), material)
  sky.frustumCulled = false
  sky.renderOrder = 10
  return sky
}

// 灯晕和萤火虫用一批面向镜头的四边形绘制，近处缩小光晕，避免遮住角色。
function glints(lights, clock, cut, omen) {
  const vertices = [], params = []
  for (const [x,y,z,size] of lights) {
    for (const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) {
      vertices.push(x,y,z)
      params.push(u,v,size)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('spark', new T.Float32BufferAttribute(params, 3))
  const material = new T.ShaderMaterial({
    uniforms: { clock, cut, omen },
    transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: `
      uniform float clock, omen;
      uniform vec4 cut;
      attribute vec3 spark;
      varying vec2 coord;
      varying vec4 glow;
      void main() {
        coord = spark.xy;
        float t = position.x * 4. + position.z + clock;
        vec4 p = modelViewMatrix * vec4(position,1.);
        float r = spark.z;
        float nearFade = smoothstep(1.6, 5., -p.z);
        if (r < .1) {
          p.xy += vec2(sin(t),cos(.72*t)) * .39;
          p.y += omen*(.5+.22*sin(t));
          glow = vec4(1.,.84,.28,.5+.5*sin(1.6*t));
        } else {
          p.z += r*.33;
          glow = vec4(1.,.43,.09,.57+.048*cos(t*2.3));
        }
        glow.rgb = mix(glow.rgb, vec3(.03,1.,.63), omen);
        p.xy += (r<.1 ? r : 1.19*r)*coord;
        glow.a *= nearFade * smoothstep(0., .6, dot(cut, vec4(position,1.)));
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 coord;
      varying vec4 glow;
      void main() {
        float fade = max(0., 1.-length(coord));
        gl_FragColor = vec4(glow.rgb, glow.a * fade * fade);
      }`,
  })
  return new T.Mesh(geometry, material)
}

// 每次放置先旋转局部坐标系，让模型的 +Z 始终朝向场内。
// 所有不动的物件用顶点色烘焙明暗。地面和景物分开绘制，便于裁掉挡住镜头的景物。
function buildVillage(clock, omen) {
  const vertices = [], colors = [], lights = []
  const palette = new Map()
  let seed = 41019
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  let cx = 0, cz = 0, c = 1, s = 0
  function place(angle, radius) {
    c = cos(angle)
    s = sin(angle)
    cx = radius*s
    cz = -radius*c
  }
  function world([x,y,z]) { return [cx + c*x - s*z, y, cz + s*x + c*z] }
  function face(color, brightness, ...points) {
    if (!palette.has(color)) palette.set(color, new T.Color(color))
    const {r,g,b} = palette.get(color)
    for (const i of points.length===3 ? [0,1,2] : [0,1,2,0,2,3]) {
      vertices.push(...world(points[i]))
      colors.push(r*brightness, g*brightness, b*brightness)
    }
  }
  function box(color, x,y,z, w,h,d) {
    const l=x-w/2, r=x+w/2, a=y-h/2, b=y+h/2, f=z+d/2, k=z-d/2
    face(color,1.1,[l,b,k],[l,b,f],[r,b,f],[r,b,k])
    face(color,1,[l,a,f],[l,b,f],[r,b,f],[r,a,f])
    face(color,.55,[l,a,k],[l,b,k],[r,b,k],[r,a,k])
    face(color,.72,[l,a,k],[l,b,k],[l,b,f],[l,a,f])
    face(color,.51,[r,a,k],[r,b,k],[r,b,f],[r,a,f])
  }
  function cord(color, [x,y,z], [u,v,w], thickness) {
    const a = Math.atan2(z-w, u-x)
    const l = thickness * cos(a), k = thickness * sin(a)
    face(color,1,[x,y-thickness,z],[x,y+thickness,z],[u,v+thickness,w],[u,v-thickness,w])
    face(color,.8,[x+k,y,z+l],[x-k,y,z-l],[u-k,v,w-l],[u+k,v,w+l])
  }
  function round(color,x,y,z,r1,r2,h,steps=8) {
    function rim(i, r, dy) { return [x + r*sin(i*TAU/steps),y+dy,z + r*cos(i*TAU/steps)] }
    for(let i=0;i<steps;i++) {
      const p=rim(i,r1,0), q=rim(i+1,r1,0), a=rim(i,r2,h), b=rim(i+1,r2,h)
      const brightness = .79+.22*cos((i+.8)*TAU/steps)
      if (!r1) face(color,brightness,p,a,b)
      else if (!r2) face(color,brightness,p,q,a)
      else face(color,brightness,p,q,b,a)
    }
  }

  // 青石广场的地砖错缝排布。临近摊位的砖面带有暖色灯影。
  const polar = (a,r,y) => [r*sin(a), y, -r*cos(a)]
  function tile(color,r1,r2,y,a,b,gain=1) {
    face(color,gain,polar(a,r1,y),polar(b,r1,y),polar(b,r2,y),polar(a,r2,y))
  }
  const ring = (color,r1,r2,y) => {
    for(let i=0;i<128;i++) tile(color,r1,r2,y,i*TAU/128,(i+1)*TAU/128)
  }
  // 砖面局部坐标、砖宽和粗糙度。用着色器画切角，无需为每块砖叠加面片。
  const slabs = []
  for(let row=0;row<18;row++) {
    const radius = row*.6
    const count = 8+row*3
    for(let i=0;i<count;i++) {
      const a=(i+(row%2)*.5)*TAU/count, b=a+TAU/count
      const grain = rand()
      const gain=(.81+grain*.28)*(1.16-.54*row/17)
      const inset=.008/(radius+.6)
      const w=(b-a-2*inset)*(radius+.3)
      tile(0x38586a,radius,radius+TILE_DEPTH,0,a+inset,b-inset,gain)
      for (const j of [0,1,2,0,2,3]) {
        slabs.push(j===1 || j===2 ? w : 0, j>=2 ? TILE_DEPTH : 0, w, grain)
      }
    }
  }
  // 花瓣纹和细金属嵌线均低于战斗预警平面。
  for(const r of [.56,2.52,2.65,6.23,9.78]) ring(0x77878a,r,r+.035,.003)
  ring(0x243849,10.61,10.97,.002)
  ring(0xe6ae61,10.72,10.83,.005)
  for(let i=0;i<16;i++) {
    const a=i*TAU/16
    const leaf = (radius,spread,inner,outer,color) =>
      face(color,1,polar(a,inner,.004),polar(a-spread,radius,.004),polar(a,outer,.004),polar(a+spread,radius,.004))
    leaf(1.16,.146,.63,i%2?1.79:2.36,0x597480)
    if(i%2) leaf(2.06,.047,1.92,2.21,0x9c8c6e)
    leaf(9.35,.026,9.04,9.68,0x768381)
    leaf(10.15,.022,9.86,10.47,0x9c875d)
  }
  // 栈道伸出水面，木板只铺在界线之外。
  for(let i=0;i<156;i++) {
    tile(0x503737,10.97,14.65,-.012,i*TAU/156,(i+1)*TAU/156-.0019,.78+rand()*.36)
  }
  ring(0x192e39,0,14.65,-.035)
  const floorEnd = vertices.length

  const timber = 0x583937, dark = 0x291e2c, trim = 0xcc8044
  function lamp(x,y,z,size) {
    const a = size
    round(0xbe4527,x,y-.33*a,z,.16*a,.32*a,.12*a)
    round(0xffaf38,x,y-.21*a,z,.32*a,.35*a,.2*a)
    round(0xffdd87,x,y-.01*a,z,.35*a,.32*a,.2*a)
    round(0xe66124,x,y+.19*a,z,.32*a,.16*a,.15*a)
    round(0x7b3621,x,y+.34*a,z,.16*a,0,.09*a)
    round(0xb17135,x,y-.38*a,z,.17*a,.17*a,.06*a)
    round(0xe54a2b,x,y-.68*a,z,.077*a,.021*a,.31*a,5)
    for (let i=0;i<8;i++) {
      const edge = (t,h,r) => [x+a*r*sin(t),y+a*h,z+a*r*cos(t)]
      const t = i*PI/4
      for(const end of [-1,1]) {
        face(0x9d4824,1,edge(t-.034,-.01,.355),edge(t+.034,-.01,.355),
          edge(t+.034,end*.2,.324),edge(t-.034,end*.2,.324))
      }
    }
    lights.push([...world([x,y,z]),a*1.62])
  }

  // 灯串沿绳下垂，每颗灯珠有实体灯芯与柔光。
  function festoon(width,y,z,sag,count) {
    const point = i => [width*(i/count-.5), y-sag*sin(i*PI/count), z]
    for (let i=1;i<=count;i++) {
      const [x,b] = point(i)
      cord(dark,point(i-1),point(i),.014)
      if(i===count) continue
      const hue = i%3 ? 0xffdc85 : 0xff9140
      const r=i%3?.058:.078
      face(hue,1.4,[x-r,b-r,z],[x,b+.015,z],[x+r,b-r,z],[x,b-2.6*r,z])
      face(hue,1.2,[x,b-r,z-r],[x,b+.015,z],[x,b-r,z+r],[x,b-2.6*r,z])
      lights.push([...world([x,b-r,z]),r*6.4])
    }
  }

  // 布旗采用折面与双层菱花，底端收尖并悬铜坠。
  function banner(x,y,z,cloth) {
    const p = (u,v,offset=0) => [x+u,y-v,z+.115*v+offset]
    const gold = 0xf9c86b
    box(trim,x,y,z,.88,.055,.063)
    face(cloth,.87,p(-.353,0),p(.353,0),p(.353,1.23),p(-.353,1.23))
    face(cloth,1,p(-.353,1.23),p(.353,1.23),p(0,1.62))
    for (const sign of [-1,1]) {
      face(gold,1,p(sign*.341,.04,.01),p(sign*.3,.04,.01),p(sign*.3,1.22,.01),p(sign*.341,1.22,.01))
      face(gold,1,p(sign*.34,1.22,.01),p(sign*.30,1.20,.01),p(0,1.5,.01),p(0,1.57,.01))
    }
    for (const v of [.19, .658, 1.126]) {
      const r = v===.658 ? .242 : .089
      face(gold,1,p(-r,v,.016),p(0,v-r*1.34,.016),p(r,v,.016),p(0,v+r*1.34,.016))
    }
    face(cloth,.74,p(-.119,.658,.02),p(0,.449,.02),p(.119,.658,.02),p(0,.869,.02))
    round(gold,x,y-1.77,z+.19,.051,0,.19,5)
  }

  // 悬挂的灯笼、彩旗和湖边的木栏。
  function boardwalk(angle, radius, width) {
    place(angle,radius)
    const n = Math.ceil(width/2)
    for(let i=0;i<=n;i++) {
      const x = width*(i/n-.5)
      box(timber,x,.4,0,.18,.84,.18)
      box(trim,x,.86,0,.23,.07,.23)
    }
    box(timber,0,.63,0,width,.11,.14)
    for (const x of [-width/2,width/2]) {
      box(dark,x,2,-.16,.14,4,.14)
      box(trim,x,4,-.16,.2,.15,.2)
      const side=Math.sign(x)
      cord(timber,[x,3.92,-.16],[x+side*.84,3.92,-.16],.05)
      banner(x+side*.42,3.92,-.16,side<0?0x9b312a:0x147173)
    }
    const count = Math.ceil(width/.77)
    const point = i => [width*(i/count-.5),3.86-.72*sin(i*PI/count),-.14]
    for(let i=1;i<=count;i++) {
      const p = point(i-1),q = point(i)
      cord(dark,p,q,.021)
      if (i%3===2) {
        lamp(q[0],q[1]-.37,q[2],.82)
        cord(dark,q,[q[0],q[1]-.15,q[2]],.018)
      } else {
        face(i%2?0xe98b3c:0xb63930,.87,p,q,[(p[0]+q[0])*.5,p[1]-.51,-.14])
      }
    }
  }
  boardwalk(-.474,12.05,10.05)
  boardwalk(-1.85,12.1,4)
  boardwalk(1.19,12.1,4.5)
  boardwalk(3.13,12.1,5.65)

  // 高脚屋的主脊、雕花山墙、镂空百叶窗与外廊。
  function house(angle,radius,w,h,roof) {
    place(angle,radius)
    const half=w*.5, front=1.94, high=h+w*.42
    for(const x of [-half+.2,0,half-.2]) {
      box(dark,x,-.25,1.95,.22,4,.25)
      box(dark,x,-.25,-1.95,.22,4,.25)
    }
    box(0x503637,0,(h+1.27)/2,0,w,h-1.27,3.8)
    box(dark,0,1.29,.4,w+.55,.26,5.15)
    for(let i=-1;i<=1;i++) {
      const x=i*w*.31
      box(dark,x,2.73,front,w*.224,1.79,.13)
      const glow = rand()>.23
      if (glow) {
        box(0xffb452,x,2.76,2.02,w*.186,1.44,.04)
        lights.push([...world([x,2.76,2.1]),1.9])
      }
      for(const offset of [-1,0,1]) box(timber,x+offset*w*.057,2.77,2.08,.054,1.52,.06)
      box(timber,x,2.85,2.09,w*.2,.075,.048)
    }
    for(let i=0;i<=12;i++) box(timber,w*(i/12-.5),1.77,2.79,.085,.85,.084)
    box(trim,0,2.18,2.79,w+.2,.109,.118)
    face(timber,.66,[-half,h,front],[half,h,front],[0,high,front])
    box(dark,0,h-.66,2.03,w,.148,.25)
    box(trim,0,h-.54,2.04,w,.043,.25)
    for(let i=-5;i<=5;i++) {
      const height = 1.28-Math.abs(i)*.211
      box(0xffb857,i*.277,h+height*.5,2.08,.156,height,.048)
    }
    box(dark,0,h-.061,2.084,w,.123,.173)
    festoon(w,h-.42,3.12,.49,16)
    for (const sign of [-1,1]) {
      box(dark,sign*half,1+h/2,2.79,.154,h-1.34,.155)
      const tip = [sign*(half+.72),h-.5,3.22]
      cord(timber,[0,high-.4,2.054],[tip[0],tip[1]-.4,2.054],.113)
      face(roof,sign<0?.77:1,[0,high,3.22],tip,[tip[0],tip[1],-2.54],[0,high,-2.54])
      cord(trim,[0,high,3.22],tip,.095)
      cord(timber,[0,high-.29,3.22],[tip[0],tip[1]-.29,tip[2]],.081)
      for(let i=0;i<9;i++) {
        const x=i*.111*tip[0], y=high+(tip[1]-high)*i/9
        face(0xd2874d,.9,[x,y,3.19],[x,y-.29,3.19],[x+sign*.17,y-.25,3.19])
        cord(0x223743,[x,y+.015,3.21],[x,y+.015,-2.53],.036)
      }
      lamp(sign*half*.82,h-1.01,2.97,.93)
      box(dark,sign*half*.82,h-.14,2.97,.037,1.28,.037)
    }
    cord(0x764135,[0,high+.07,3.46],[0,high+.07,-2.78],.12)
  }

  function pantry(glaze) {
    const jars = [0x459086,0xc67741,0xc6b47e,glaze]
    for (const x of [-1.82,0,1.82]) box(timber,x,1.22,-.92,.119,2.51,.15)
    for (let row=0;row<2;row++) {
      const y = 1.055+.643*row
      box(0x86513a,0,y,-.92,3.93,.095,.54)
      box(trim,0,y-.031,-.64,3.93,.034,.036)
      for(let i=0;i<8;i++) {
        const x=(i-3.5)*.44, h=.235+((i+row)%3)*.068
        const color = jars[(i+row)%4]
        round(color,x,y+.048,-.875,.118,.19,h,6)
        round(color,x,y+.048+h,-.875,.19,.092,.088,6)
        round(0xb47332,x,y+.132+h,-.875,.104,0,.082,6)
      }
    }
  }

  // 成组的时令水果、竹筐、垂檐与条纹布棚。
  function stall(angle, cloth, fruit) {
    place(angle,13.53)
    pantry(cloth)
    box(timber,0,.43,.67,4.64,.87,1.14)
    box(0xa06a41,0,.89,.67,4.77,.13,1.27)
    box(cloth,0,.48,1.27,2.51,.79,.028)
    box(trim,0,.24,1.3,2.53,.058,.032)
    for(let i=-3;i<=3;i++) {
      const x=i*.337
      face(0xefbb72,1,[x-.11,.596,1.292],[x,.761,1.292],[x+.11,.596,1.292],[x,.43,1.292])
    }
    for(const sign of [-1,1]) {
      box(timber,sign*2.24,1.38,.95,.117,2.82,.124)
      box(dark,sign*2.24,1.64,-1.12,.117,3.35,.124)
      lamp(sign*2.04,2.096,1.47,.95)
    }
    box(timber,0,2.532,1.5,5.28,.12,.164)
    festoon(3.9,2.56,1.737,.426,10)
    for(let i=0;i<10;i++) {
      const x=i*.534-2.67, tone=i%2?0xe4b876:cloth
      face(tone,.8,[x,3.48,-1.52],[x+.534,3.48,-1.52],[x+.534,2.61,1.64],[x,2.61,1.64])
      face(tone,1,[x,2.61,1.64],[x+.534,2.61,1.64],[x+.46,2.36,1.71],[x+.07,2.36,1.71])
      face(tone,1,[x+.07,2.36,1.71],[x+.46,2.36,1.71],[x+.267,2.29,1.71])
    }
    for(let i=0;i<5;i++) {
      const x = (i-2)*.846, hue=fruit[i%fruit.length]
      round(0xa6693a,x,.95,.91,.267,.399,.26)
      round(0xe2a155,x,1.14,.91,.408,.422,.058)
      for(let j=0;j<5;j++) {
        const u=x+.226*sin(j*TAU/5),z=.91+.226*cos(j*TAU/5)
        round(hue,u,1.136,z,0,.162,.158,5)
        round(hue,u,1.294,z,.162,0,.126,5)
      }
      round(hue,x,1.285,.91,0,.196,.142,5)
      round(hue,x,1.427,.91,.196,0,.144,5)
    }
  }

  function palm(angle,r,height) {
    place(angle,r)
    const lean=(rand()-.5)*height*.46
    for(let i=0;i<8;i++) {
      const x = lean*i*i/64
      const top = lean*(i+1)*(i+1)/64
      const a=height*i/8, b=height*(i+1)/8
      face(timber,.6,[x-.185,a,0],[x+.185,a,0],[top+.15,b,0],[top-.15,b,0])
      face(dark,1,[x,a,-.17],[x,a,.17],[top,b,.13],[top,b,-.13])
    }
    for(let i=0;i<11;i++) {
      const a = i*2.4, length=height*(.31+rand()*.12), lift=i%2?.44:.81
      function leaf(t,w=0) {
        return [lean+length*(t*cos(a)+w*sin(a)),height+length*(lift*t-.825*t*t-Math.abs(w)*.55),length*(t*sin(a)-w*cos(a))]
      }
      for(let j=0;j<8;j++) {
        const t=j/8, u=(j+1)/8
        for(const side of [-1,1]) {
          const width=side*(.026+.106*sin(PI*t))
          face(side>0?0x165454:0x0f3d42,.7+rand()*.37,leaf(t),leaf(u),leaf(u+.03,width*.72),leaf(t+.037,width))
        }
      }
    }
  }
  function banana(angle) {
    place(angle,12.98)
    round(0x385538,0,0,0,.244,.12,.95)
    for(let i=0;i<9;i++) {
      const a=i*2.62, len=.74+rand()*.645, height=.2+rand()*1.79
      const leaf=(t,w)=>[cos(a)*t*len+sin(a)*w,.64+(height+1.2)*t-1.22*t*t-.45*Math.abs(w),sin(a)*t*len-cos(a)*w]
      for(const side of [-1,1]) {
        face(side>0?0x417e4c:0x265a4a,1,leaf(0,0),leaf(.46,side*.29),leaf(.76,side*.25),leaf(1,0))
      }
    }
  }
  const awnings=[0xae3834,0x137477,0xd75c2f,0x146473]
  const fruit=[0xf69e32,0x94bf46,0xed4523,0xffc654]
  const stalls=[.29,.79,1.548,2.19,2.67,3.63,4.05,4.87,5.31]
  stalls.forEach((a,i)=>{
    house(a+.064,18.35+1.8*rand(),6+rand()*1.37,4.54+rand(),i%2?0x334457:0x733642)
    stall(a,awnings[i%4],fruit)
    fruit.push(fruit.shift())
  })
  for(const a of [.041,.54,1.033,1.36,1.863,2.44,2.894,3.398,3.84,4.26,4.641,5.09,5.55]) {
    banana(a)
    palm(a+.023,16.65+rand()*2.56,5.36+rand()*3.97)
    palm(a-.125,21.41,6.3+rand()*3.7)
  }
  // 用最近一盏灯给桥面和青石烘焙柔和的光斑。
  const lowLights = lights.filter(([,height])=>height<3.3)
  for (let i=0;i<floorEnd;i+=3) {
    const x=vertices[i], z=vertices[i+2]
    if (x*x+z*z < 30) continue
    let nearest=100
    for (const [u,,v] of lowLights) nearest = Math.min(nearest,(x-u)**2+(z-v)**2)
    const f = Math.exp(-.23*nearest)
    colors[i]+=.196*f
    colors[i+1]+=.062*f
    colors[i+2]+=.008*f
  }
  // 沿街分区搜索灯源，在门廊、旗面和摊棚上烘焙暖光，上层树冠和屋脊留冷光。
  const sectors = Array.from({length:24},()=>[])
  const sector = (x,z) => Math.floor((Math.atan2(x,z)/TAU + .5)*sectors.length) % sectors.length
  for(const lamp of lights) {
    if(lamp[3]<1) continue
    const index = sector(lamp[0],lamp[2])
    for (const offset of [-1,0,1]) sectors[(index+offset+sectors.length)%sectors.length].push(lamp)
  }
  for(let i=floorEnd;i<vertices.length;i+=3) {
    const x=vertices[i], y=vertices[i+1], z=vertices[i+2]
    let nearest=16
    for(const lamp of sectors[sector(x,z)]) {
      nearest = Math.min(nearest,(lamp[0]-x)**2+(lamp[1]-y)**2+(lamp[2]-z)**2)
    }
    const light = Math.exp(-.54*nearest)
    const sky = T.MathUtils.smoothstep(y,1.7,6)
    const shade = .26 + .16*T.MathUtils.smoothstep(y,0,1.5)
    colors[i] = colors[i]*(shade+.71*light) + .068*light
    colors[i+1] = colors[i+1]*(shade+.34*light) + .019*light + .014*sky
    colors[i+2] = colors[i+2]*(shade+.22) + .004*light + .04*sky
  }
  for(let i=0;i<85;i++) {
    const a=rand()*TAU, r=7.7+rand()*4.37
    lights.push([r*sin(a),.29+rand()*2.36,r*cos(a),.04+.045*rand()])
  }
  function batch(start,end,material) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices.slice(start,end),3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors.slice(start,end),3))
    return new T.Mesh(geometry,material)
  }
  const floor = batch(0,floorEnd,wetStone(lights,clock,omen))
  floor.name = 'marketFloor'
  const slabData = new Float32Array(floorEnd / 3 * 4)
  slabData.set(slabs)
  floor.geometry.setAttribute('slab',new T.BufferAttribute(slabData,4))
  const props = batch(floorEnd,vertices.length,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
  return { floor, props, lights }
}

// 在顶点阶段按冷暖混合烘焙色，省去逐帧改写整座村落的顶点缓冲。
function enchant(material, omen) {
  material.onBeforeCompile = shader => {
    shader.uniforms.omen = omen
    shader.vertexShader = 'uniform float omen;\n' + shader.vertexShader.replace('#include <color_vertex>', `
      #include <color_vertex>
      vec3 lit = vColor.rgb;
      float warm = smoothstep(.018,.56,lit.r-lit.b);
      vec3 cold = vec3(.36,.83,.89)*lit;
      cold = mix(cold, vec3(.028,.9,.58)*lit.r + lit.b*.23, warm);
      vColor.rgb = mix(lit,cold,omen);
    `)
  }
}

export function createMarket(scene) {
  const clock = { value:0 }
  const omen = { value:0 }, lift = { value:0 }
  const cut = { value:new T.Vector4(0,0,0,1) }
  const { floor, props, lights } = buildVillage(clock,omen)
  enchant(props.material,omen)
  scene.background = new T.Color(0x07243a)
  scene.fog = new T.Fog(0x153d51,18,47)
  const warm = new T.Color(0xffd8ac), pale = new T.Color(0xc6ffe4)
  const blue = new T.Color(0x8addff), jade = new T.Color(0x4cffb5)
  const mist = scene.fog.color.clone(), shadow = new T.Color(0x05272b)
  const amber = new T.DirectionalLight(warm,2.58)
  amber.position.set(6,6,4)
  const rim = new T.DirectionalLight(blue,3.35)
  rim.position.set(-3.3,4,-8)
  scene.add(
    new T.HemisphereLight(0xdaf2ff,0x938da8,1.32),amber,rim,
    floor, props, nightSky(clock,omen,lift), glints(lights,clock,cut,omen)
  )
  return {
    props,
    update(time, camera, intensity=0) {
      clock.value = time
      lift.value = T.MathUtils.clamp((6-camera.position.y)*.063,0,.308)
      omen.value = T.MathUtils.clamp(intensity,0,1)
      amber.color.lerpColors(warm,pale,omen.value)
      rim.color.lerpColors(blue,jade,omen.value)
      rim.intensity = 3.35 + 1.42*omen.value
      scene.fog.color.lerpColors(mist,shadow,omen.value)
      const plane = props.material.clippingPlanes?.[0]
      if (plane) cut.value.copy(plane.normal).setW(plane.constant)
      else cut.value.set(0,0,0,1)
    },
  }
}

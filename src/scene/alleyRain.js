import * as T from 'three'
import { ALLEY } from '../game/combat.ts'

// 把霓虹灯、窗光和灯笼的颜色投到围绕街口的一条光带，一次采样得到整条街的彩色倒映。
function rainTextures(lights,random) {
  function make(w,h) {
    const map = new T.DataTexture(new Uint8Array(w*h*4),w,h)
    map.magFilter = T.LinearFilter
    map.minFilter = T.LinearMipmapLinearFilter
    map.generateMipmaps = true
    map.needsUpdate = true
    map.wrapS = T.RepeatWrapping
    return map
  }
  const noise = make(128,128)
  noise.wrapT = T.RepeatWrapping
  for(let i=0; i<noise.image.data.length; i++) noise.image.data[i] = random()*256

  const strip = make(512,96)
  const bytes = strip.image.data
  for(const {x,y,z,size,color} of lights) {
    const scale = 13/Math.hypot(x,z)
    const u = 512*(.5+Math.atan2(x,-z)/(Math.PI*2))
    const v = y*scale*9
    const width = 1.1+size*scale*1.95
    for (let j=0;j<96;j++) {
      const dy = ((j-v)/(width*2.5+4))**2
      if(dy>10) continue
      for(let i=Math.floor(u-width*3);i<=u+width*3;i++) {
        const index = ((i+512)%512+j*512)*4
        const d = ((i-u)/width)**2+dy
        const f = Math.min(1,size)*(.55+.45*scale)*(186*Math.exp(-1.34*d)+64*Math.exp(-.32*d))
        bytes[index] = Math.min(255,bytes[index]+color.r*f)
        bytes[index+1] = Math.min(255,bytes[index+1]+color.g*f)
        bytes[index+2] = Math.min(255,bytes[index+2]+color.b*f)
      }
    }
  }
  return {strip,noise}
}

// 路面、雨点、机关范围和沙地都在同一平面内完成，角色阴影和滑行预警始终在它们上方。
export function rainStreet(lights,random,clock,omen,trap) {
  const {strip,noise} = rainTextures(lights,random)
  const material = new T.ShaderMaterial({
    lights:true, fog:true,
    uniforms:{
      ...T.UniformsUtils.merge([T.UniformsLib.fog,T.UniformsLib.lights]),
      clock,omen,trap, strip:{value:strip}, grain:{value:noise},
      ropes:{value:new T.Vector2(ALLEY.ropeX,ALLEY.ropeZ)},
      reach:{value:ALLEY.reach}, radius:{value:ALLEY.sandRadius},
    },
    vertexShader:`
      #include <fog_pars_vertex>
      varying vec2 p;
      void main() {
        p=position.xz;
        vec4 mvPosition = modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      #include <common>
      #include <lights_pars_begin>
      #include <fog_pars_fragment>
      varying vec2 p;
      uniform sampler2D grain,strip;
      uniform float clock,omen,reach,radius;
      uniform vec2 ropes,trap;

      float band(float d,float w,float aa) {
        return 1.-smoothstep(w,w+aa,abs(d));
      }

      void main() {
        vec2 road = p * vec2(.769,1.43);
        road.x += .5*mod(floor(road.y),2.);
        vec4 paving = texture2D(grain,(floor(road)+.5)/128.);
        vec4 pool = texture2D(grain,p*.0044);
        vec4 water = texture2D(grain,p*.064);
        vec4 grit = texture2D(grain,p*.38);
        float aa = clamp(fwidth(p.y)+fwidth(p.x),.007,.08);
        vec2 side = (.5-abs(fract(road)-.5))*vec2(1.3,.7);
        float joint = min(side.x,side.y);
        float seam = smoothstep(.003,.017+aa*.55,joint);
        float lip = band(joint-.026,.005,aa*.34);
        float wet = smoothstep(.21,.72,pool.g*.62+water.a*.29+grit.b*.09);
        vec3 color=vec3(.053,.067,.124)*(.64+.41*paving.r+.26*grit.r-.37*wet)*(.54+.46*seam);
        color += lip*vec3(.014,.017,.026);
        float r = length(p);
        // 嵌铜水沟沿街延伸，细线与短刻度标明竞技场实际边界。
        float drain = abs(abs(p.x)-10.4);
        color *= 1.-.66*band(drain,.17,aa)*step(.23,fract(p.y*5.));
        color += vec3(.21,.16,.14)*band(drain-.19,.015,aa);
        float boundary = band(r-10.92,.052,aa)+.56*band(r-10.7,.019,aa);
        color += vec3(.57,.35,.17)*boundary;
        color += vec3(.22,.28,.42)*band(r-10.49,.068,aa)*step(.82,fract(atan(p.x,p.y)*12./PI));

        // 雨点在积水上晕开，每个小格有独立的落点和周期。
        vec2 q=p*.84;
        vec3 drop=texture2D(grain,(floor(q)+.5)/128.).rgb;
        float age=fract(clock*.86+drop.b);
        vec2 spot=fract(q)-.24-.52*drop.rg;
        float splash=band(length(spot)-.236*age,.002,aa*.72)*(1.-age)*wet;
        color += vec3(.069,.103,.163)*splash;

        vec2 gaze = p-cameraPosition.xz;
        float dist = max(.001,length(gaze));
        vec2 ray=gaze/dist;
        float b=dot(p,ray);
        float run=sqrt(max(0.,b*b+169.-dot(p,p)))-b;
        vec2 hit=p+run*ray;
        vec2 uv=vec2(.5+atan(hit.x,-hit.y)/PI2,run*cameraPosition.y/(dist*10.6667));
        vec2 slope=.47*water.rg + .39*grit.rg + .14*paving.gb - .5;
        uv += slope*vec2(.023,.42)*(1.15-.54*wet)+spot*splash*.023;
        vec3 neon=texture2D(strip,uv).rgb*(1.-smoothstep(.7,1.05,uv.y));
        float facing=dist/(dist+cameraPosition.y);
        float silver=pow(max(0.,dot(ray,vec2(.048,-.9988))),92.);
        float gloss=(.27+wet*.88)*(.43+.57*seam)*(.55+.54*grit.b)*facing*facing;
        color += gloss*(1.78*neon+vec3(.18,.42,.87)*(.093+.47*silver));
        color = mix(color,color*vec3(.77,.58,.97)+vec3(.013,.0,.029),omen);

        // trap.x 是铺沙剩余比例。即时消耗时同帧恢复湿路，绝不残留判定圈。
        if (trap.x>0. && r<radius+.16) {
          float decay = smoothstep(.0,.22,trap.x);
          float sand = 1.-smoothstep(radius-.21,radius+.12,r+.28*(water.r-.5));
          vec3 ochre = mix(vec3(.36,.149,.042),vec3(.94,.62,.217),grit.a*.76+.24*water.b);
          color = mix(color,ochre,sand*(.63+.32*decay));
          color += vec3(1.,.62,.18)*band(r-radius,.034,aa)*(.53+.47*decay);
        }
        // 两根拉绳的交互距离由战斗常量直接传入，冷却共享一条计时。
        vec2 local=vec2(abs(p.x),p.y)-ropes;
        float d=length(local);
        if (d<reach+.25) {
          float angle=atan(local.x,-local.y);
          float ready=step(1.,trap.y);
          float fill=step(fract(angle/PI2+1.),trap.y);
          float pulse=.89+.11*sin(clock*3.);
          float arc=band(d-reach+.028,.034,aa);
          float ticks=step(.42,fract(angle*8./PI)) * band(d-reach+.19,.021,aa);
          float diamond=band(abs(d-reach+.19)+min(abs(local.x),abs(local.y)),.135,aa);
          color *= .41+.59*smoothstep(.12,.56,d);
          vec3 gold=vec3(1.,.589,.12);
          color += (arc+ticks+diamond)*mix(vec3(.086,.105,.142),gold,fill*(.44+.56*ready))*pulse;
          color += gold*ready*(.27*exp(-abs(d-reach)*7.)+.34*exp(-d*d*2.));
        }
        #if NUM_POINT_LIGHTS > 0
          vec3 pos=(viewMatrix*vec4(p.x,0.,p.y,1.)).xyz;
          for(int i=0;i<NUM_POINT_LIGHTS;i++) {
            IncidentLight flash;
            getPointLightInfo(pointLights[i],pos,flash);
            color+=min(flash.color,vec3(9.))*max(0.,dot(viewMatrix[1].xyz,flash.direction))*.036;
          }
        #endif
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
  material.addEventListener('dispose',()=>{noise.dispose();strip.dispose()})
  const mesh=new T.Mesh(new T.PlaneGeometry(32,94).rotateX(-Math.PI/2),material)
  mesh.name='alleyStreet'
  return mesh
}

export function rainSky(clock,lift,omen) {
  const sky = new T.Mesh(new T.SphereGeometry(1,20,12),new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, uniforms:{clock,lift,omen},
    vertexShader:`
      varying vec3 ray;
      void main() {
        ray=position;
        vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=p.xyww;
      }`,
    fragmentShader:`
      varying vec3 ray;
      uniform float clock,lift,omen;
      float random(vec2 cell) {
        vec3 q=fract(cell.xyx*vec3(.1031,.117,.131));
        q+=dot(q,q.yzx+33.3);
        return fract((q.x+q.y)*q.z);
      }
      float mist(vec2 p) {
        vec2 f=fract(p);
        vec2 cell=floor(p);
        f=f*f*(3.-2.*f);
        return mix(mix(random(cell),random(cell+vec2(1,0)),f.x),
          mix(random(cell+vec2(0,1)),random(cell+vec2(1)),f.x),f.y);
      }
      void main() {
        vec3 d=normalize(ray);
        float h=d.y+.18;
        vec3 blue=mix(vec3(.128,.153,.388),vec3(.116,.062,.241),omen);
        vec3 sky=mix(blue,vec3(.005,.008,.054),smoothstep(.024,.484,h-.34*lift));
        vec3 moon=normalize(vec3(.046,-.029+lift,-1.));
        float r=length(d-moon);
        sky+=vec3(.43,.62,1.)*exp(-12.*r);
        float disc=1.-smoothstep(.053,.055,r);
        sky+=vec3(.68,.78,.91)*disc;
        vec2 p=vec2(atan(d.x,-d.z)*5.+.065*clock,h*28.);
        float cloud=.59*mist(p)+.29*mist(p*2.2)+.12*mist(p*5.4);
        sky=mix(sky,blue*.32,.65*smoothstep(.39,.81,cloud));
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`,
  }))
  sky.frustumCulled=false
  sky.renderOrder=10
  return sky
}

// 雨丝和光晕合成一批，雨丝在着色器内循环下落，镜头前的灯光与实体共用裁剪面。
export function shower(lights,random,clock,cut,reduced) {
  const vertices=[], dims=[], colors=[]
  function quad(x,y,z,size,color) {
    for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) {
      vertices.push(x,y,z)
      dims.push(u,v,size)
      colors.push(color.r,color.g,color.b)
    }
  }
  for(const light of lights) quad(light.x,light.y,light.z,light.size,light.color)
  const tint=new T.Color(0xabccff)
  if(!reduced) for(let i=0;i<1480;i++) {
    quad(random()*27-13.5,random()*12,random()*43-21.5,-.13-random()*.23,tint)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('corner',new T.Float32BufferAttribute(dims,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending, vertexColors:true, uniforms:{clock,cut},
    vertexShader:`
      attribute vec3 corner;
      uniform float clock;
      uniform vec4 cut;
      varying vec4 tint;
      varying vec2 st;
      void main() {
        st=corner.xy;
        vec3 p=position;
        float r=corner.z;
        if(r<0.) {
          p.y=mod(p.y-clock*(7.2-r*15.),12.);
          p.x+=.19*p.y;
        }
        vec4 mv=modelViewMatrix*vec4(p,1.);
        if(r>0.) {
          mv.z+=r*.315;
          mv.xy+=st*r;
          tint=vec4(color,.36*smoothstep(.0,.72,dot(cut,vec4(p,1.))));
        } else {
          mv.xyz+=mat3(viewMatrix)*vec3(.19,1.,0.)*(-r*st.y);
          mv.x+=st.x*.008;
          tint=vec4(color,.27*smoothstep(.14,.89,p.y));
        }
        tint.a*=smoothstep(1.35,4.,-mv.z)*(1.-smoothstep(17.,42.,-mv.z));
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      varying vec4 tint;
      varying vec2 st;
      void main() {
        float a=max(0.,1.-dot(st,st));
        gl_FragColor=vec4(tint.rgb,tint.a*a*a);
        #include <colorspace_fragment>
      }`,
  })
  const mist = new T.Mesh(geometry,material)
  mist.name='alleyRain'
  return mist
}

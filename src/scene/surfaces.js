import * as T from 'three'

// 营地换装和退出战斗都会卸载模型。一个角色的不同材质共用同一套骨骼纹理。
export function disposeModel(root) {
  const resources = new Set()
  root.traverse(node => {
    if (node.geometry) resources.add(node.geometry)
    if (node.material) resources.add(node.material)
    if (node.isSkinnedMesh) resources.add(node.skeleton)
    if (node.isInstancedMesh) resources.add(node)
  })
  for (const resource of resources) resource.dispose()
}

const groundVertex = `
  varying vec2 coord;
  void main(){
    coord = uv*2.-1.;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`

// 近脚的接触阴影和远离脚底的软边投影共用一个面片，颜色在透明合成前计算。
export function contactShadow(size, y) {
  const shadow = new T.Mesh(new T.PlaneGeometry(size,size), new T.ShaderMaterial({
    transparent: true, depthWrite: false, vertexShader: groundVertex,
    uniforms: { strength: { value: 1 } },
    fragmentShader: `
      varying vec2 coord;
      uniform float strength;
      void main(){
        vec2 p = coord * vec2(1., 1.32);
        float d = length(p);
        float feet = length(vec2(abs(p.x)-.16, p.y)*vec2(1.6,1.1));
        float shade = .46*exp(-5.*d*d) + .58*exp(-22.*feet*feet);
        shade += .29*exp(-7.*dot(p+vec2(.28,.21),p+vec2(.28,.21)));
        gl_FragColor = vec4(.006,.034,.087, min(.93,shade)*strength*(1.-smoothstep(.68,1.,length(coord))));
      }`,
  }))
  shadow.rotation.x = -Math.PI/2
  shadow.position.y = y
  shadow.renderOrder = -3
  return shadow
}

// 一圈实线标记脚下位置。内侧两道弧和四角菱纹在移动中仍能辨认阵营色。
export function groundRing(radius, color) {
  const ring = new T.Mesh(new T.PlaneGeometry(radius*2.65,radius*2.65),new T.ShaderMaterial({
    uniforms: { tint: { value: new T.Color(color) }, intensity:{value:1} },
    vertexShader: groundVertex, transparent: true, depthWrite: false,
    fragmentShader: `
      varying vec2 coord;
      uniform vec3 tint;
      uniform float intensity;
      void main() {
        vec2 p = coord*1.325;
        float r = length(p);
        float aa = max(.008, fwidth(r)*.59);
        float axis = min(abs(p.x), abs(p.y));
        float diamond = abs(r-1.)+axis*1.42;
        float contour = 1.-smoothstep(.017-aa,.017+aa,abs(r-1.));
        float arcs = (1.-smoothstep(.009-aa,.009+aa,abs(r-.89))) * smoothstep(.28,.55,axis);
        float glimmer = .36*exp(-12.*abs(r-1.))+.12*(1.-smoothstep(.59,1.,r));
        float opacity = max(.94*contour+.82*arcs, 1.-smoothstep(.099-aa,.099+aa,diamond));
        gl_FragColor = vec4(mix(tint,vec3(1.),.58*(1.-smoothstep(.0,.09,diamond))), max(opacity,glimmer)*intensity);
        #include <colorspace_fragment>
      }`,
  }))
  ring.rotation.x = -Math.PI/2
  ring.position.y = .04
  ring.renderOrder = -1
  return ring
}

// 正面一面金弧。两侧的菱纹随抬臂向中间闭合，生效后亮起双边，全程能看清双臂。
export function guardArc(halfAngle) {
  const arc=new T.Mesh(new T.CylinderGeometry(.94,.78,.71,32,1,true,-halfAngle,2*halfAngle),
    new T.ShaderMaterial({
      transparent:true, depthWrite:false, side:T.DoubleSide, forceSinglePass:true,
      uniforms:{ raise:{value:0} },
      vertexShader:groundVertex,
      fragmentShader:`
        varying vec2 coord;
        uniform float raise;
        void main() {
          vec2 p=abs(coord);
          float edge=max(p.x, p.y+.23*p.x);
          float aa=clamp(fwidth(edge),.012,.08);
          float rail=1.-smoothstep(.04,.04+aa,abs(edge-.91));
          float trim=1.-smoothstep(.012,.012+aa,abs(edge-.74));
          float diamond=abs(fract(coord.x*3.+.5)-.5)*2.+p.y;
          float motif=1.-smoothstep(.052,.052+2.*aa,abs(diamond-.59));
          float lock=step(1.,raise);
          float fill=smoothstep(.95,1.03,p.x+raise);
          float line=rail+.7*lock*trim+motif*fill;
          vec3 gold=mix(vec3(.83,.22,.01),vec3(1.,.88,.4),clamp(line,0.,1.));
          float alpha=(.08+.09*fill+line*(.55+.35*lock))*(1.-smoothstep(.96,1.,edge));
          gl_FragColor=vec4(gold,min(1.,alpha));
          #include <colorspace_fragment>
        }`,
    }))
  arc.position.y=.82
  return arc
}

export function guardShield(color,shadow=false) {
  const shield = new T.Mesh(new T.SphereGeometry(shadow ? 1.05 : 1.23,32,20),new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:shadow ? T.NormalBlending : T.AdditiveBlending,
    defines:shadow ? { SHADOW_WARD:1 } : {},
    uniforms:{ tint:{value:new T.Color(color)}, phase:{value:0} },
    vertexShader: `
      varying vec3 eye, norm;
      varying vec2 coord;
      void main(){
        coord = uv;
        norm = normalMatrix*normal;
        vec4 mv = modelViewMatrix*vec4(position,1.);
        eye = -mv.xyz;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      varying vec3 eye, norm;
      varying vec2 coord;
      uniform vec3 tint;
      uniform float phase;
      void main() {
        float edge = pow(1.-max(0.,dot(normalize(eye),normalize(norm))), 2.3);
        float scan = exp(-34.*abs(coord.y-phase));
        #ifdef SHADOW_WARD
          // 暗影护盾用交错的月牙纹和深色薄膜，中央保留小鬼的面部与动作。
          float arc=sin(coord.x*31.41593+coord.y*6.);
          float band=abs(coord.y-.5)-.146-.063*arc;
          float rune=exp(-122.*abs(band));
          float light=clamp(edge+.85*rune+.26*scan,.0,1.);
          vec3 skin=mix(vec3(.028,.003,.082),tint,light)+vec3(.32,.18,.42)*edge;
          gl_FragColor=vec4(skin,.16+.79*light);
          #include <colorspace_fragment>
        #else
          vec2 tile = fract(coord*vec2(16.,7.))-.5;
          float motif = 1.-smoothstep(.0,.043,abs(abs(tile.x)+abs(tile.y)-.45));
          float glow = .046+.96*edge+.24*scan+motif*(.065+.58*scan+.42*edge);
          gl_FragColor = vec4(tint+vec3(.12),glow);
        #endif
      }`,
  }))
  shield.position.y = shadow ? .94 : 1.08
  return shield
}

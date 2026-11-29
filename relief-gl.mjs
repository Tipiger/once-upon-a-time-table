// A single displaced mesh carries the artwork. CSS handles the rigid tilt and flip.
// With depth testing, overlapping relief is resolved once even at grazing angles.
const vertex = `
attribute vec2 uv;
uniform sampler2D relief;
uniform vec2 faceSize;
uniform vec3 view;
uniform float depth, surfaceHeight;
varying highp vec2 surfaceUV;
void main() {
  surfaceUV = uv;
  vec2 edge = min(uv, 1.-uv);
  float z = (texture2D(relief, uv).r * depth - surfaceHeight) * smoothstep(0.,.008,min(edge.x,edge.y));
  vec2 projected = uv + (view.xy / max(.6, view.z)) * z / faceSize;
  gl_Position = vec4(projected * vec2(2., -2.) + vec2(-1., 1.), -z/(depth+1.), 1.);
}`;
const fragment = `
precision highp float;
uniform sampler2D artwork, relief;
uniform vec2 faceSize;
uniform vec3 view;
uniform float depth, shine, cavityStrength;
uniform bool pressedFoil;
varying highp vec2 surfaceUV;
void main() {
  vec2 uv = surfaceUV;
  vec2 stepUV = 1. / faceSize;
  vec2 slope = .5 * depth * vec2(
    texture2D(relief, uv-vec2(stepUV.x,0.)).r - texture2D(relief, uv+vec2(stepUV.x,0.)).r,
    texture2D(relief, uv-vec2(0.,stepUV.y)).r - texture2D(relief, uv+vec2(0.,stepUV.y)).r);
  vec3 normal = normalize(vec3(slope,1.));
  vec3 light = vec3(-.41,-.48,.78);
  float diffuse = 1.+.58*(dot(normal, light)-light.z);
  float specular = pow(max(dot(normal,normalize(light+vec3(-view.xy,view.z))),0.),16.);
  float band = max(0.,1.-abs(uv.x+.35*uv.y-.65+view.x*.92-view.y*.45)*2.4);
  vec4 material = texture2D(relief,uv);
  diffuse *= 1. - cavityStrength * material.b;
  float gold = material.g * specular * band * (.13+.65*shine);
  if(pressedFoil){
    float offset = uv.x + .24*uv.y - .60 + view.x*1.18 + .055*normal.x;
    float satin = 1. - smoothstep(.05,.37,abs(offset));
    float crest = 1. - smoothstep(.012,.112,abs(offset));
    gold = material.g*(.37*satin + .53*crest)*(.65+.35*specular);
    diffuse *= 1.-.19*material.g*(1.-satin);
  }
  gl_FragColor = vec4(texture2D(artwork,uv).rgb*diffuse + gold*vec3(1.,.84,.68),1.);
}`;

// The mask follows the original strands. The atlas supplies the bark and snow
// previously hidden by them, including the corresponding relief height.
const tasselSampling = `
uniform sampler2D tasselAtlas;
uniform vec4 tasselBounds;
uniform vec2 atlasInset;
uniform vec4 bends;
uniform bool swinging;
vec2 atlasUV(vec2 p) { return (p - tasselBounds.xy) / tasselBounds.zw; }
bool inside(vec2 p) { return all(greaterThan(p,atlasInset)) && all(lessThan(p,1.-atlasInset)); }
vec3 underMaterial(vec2 p) { return texture2D(tasselAtlas,vec2(.5+.5*p.x,p.y)).rgb; }
vec2 restUV(vec2 uv,vec2 local) {
  float t = local.y;
  // Each joint contributes smoothly to the next. The small rise keeps the
  // apparent length of the swinging bundle close to its rest length.
  float dx = dot(bends,vec4(smoothstep(.045,.37,t),smoothstep(.15,.53,t),smoothstep(.465,.81,t),smoothstep(.64,.98,t)));
  return uv + vec2(-dx, dx*dx*.5/max(.05,t*tasselBounds.w));
}
bool nearSilk(vec2 local) {
  return swinging && local.y > .045 && local.y < 1. && local.x > -.65 && local.x < 1.65;
}
vec4 surfaceMaterial(vec2 uv) {
  vec2 local=atlasUV(uv);
  if (!nearSilk(local)) return texture2D(relief,uv);
  vec2 src=restUV(uv,local), silk=atlasUV(src);
  vec4 base=texture2D(relief,uv);
  if (inside(local)) base.rg=underMaterial(local).rb;
  float mask=inside(silk) ? underMaterial(silk).g : 0.;
  return mix(texture2D(relief,uv),mix(base,texture2D(relief,src),mask),smoothstep(0.,.002,abs(src.x-uv.x)));
}
`;
const tasselColor = `
vec3 surfaceColor(vec2 uv) {
  vec2 local=atlasUV(uv);
  if (!nearSilk(local)) return texture2D(artwork,uv).rgb;
  vec2 src=restUV(uv,local), silk=atlasUV(src);
  vec3 base=inside(local) ? texture2D(tasselAtlas,vec2(local.x*.5,local.y)).rgb : texture2D(artwork,uv).rgb;
  float mask=inside(silk) ? underMaterial(silk).g : 0.;
  return mix(texture2D(artwork,uv).rgb,mix(base,texture2D(artwork,src).rgb,mask),smoothstep(0.,.002,abs(src.x-uv.x)));
}
`;

function compile(gl,type,source) {
  const shader=gl.createShader(type);
  gl.shaderSource(shader,source);
  gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  return shader;
}

function mesh(gl,program,aspect) {
  const nx=192, ny=Math.min(335,Math.ceil(nx*aspect));
  const uv=new Float32Array((nx+1)*(ny+1)*2);
  const indices=new Uint16Array(6*nx*ny);
  let n=0,i=0;
  for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++){
    uv[n++]=x/nx; uv[n++]=y/ny;
    if(x===nx || y===ny)continue;
    const a=y*(nx+1)+x,b=a+nx+1;
    indices[i++]=a;indices[i++]=b;indices[i++]=a+1;
    indices[i++]=a+1;indices[i++]=b;indices[i++]=b+1;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,uv,gl.STATIC_DRAW);
  const attr=gl.getAttribLocation(program,'uv');
  gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
  gl.enableVertexAttribArray(attr);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
  return indices.length;
}

let cached;
export function getReliefGL(picture,map,depth,atlas=null,bounds=null,reverse=null) {
  if(cached?.picture===picture && cached.atlas===atlas && cached.map===map && cached.reverse===reverse && cached.depth===depth && !cached.gl.isContextLost()) return cached;
  cached?.gl.getExtension('WEBGL_lose_context')?.loseContext();
  cached=null;
  const canvas=document.createElement('canvas');
  canvas.className='relief-canvas';
  const gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:true,stencil:false});
  if(!gl)return null;
  try{
    if(!gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS))throw Error('Vertex textures unavailable');
    const hasTassel=Boolean(atlas && gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS)>=2);
    const p=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      let shaderSource=source;
      if(hasTassel) {
        shaderSource=source.replaceAll('texture2D(relief,','surfaceMaterial(')
          .replace('texture2D(artwork,uv).rgb','surfaceColor(uv)')
          .replace('void main()',tasselSampling+(type===gl.FRAGMENT_SHADER ? tasselColor : '')+'\nvoid main()');
      }
      const shader=compile(gl,type,shaderSource);
      gl.attachShader(p,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    const count=mesh(gl,p,map.naturalHeight/map.naturalWidth);
    const u=Object.fromEntries(['artwork','relief','faceSize','view','depth','shine','tasselAtlas','tasselBounds','atlasInset','bends','swinging','cavityStrength','surfaceHeight','pressedFoil'].map(name=>[name,gl.getUniformLocation(p,name)]));
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
    const textures=[[0,picture,u.artwork],[1,map,u.relief]];
    if(hasTassel){
      textures.push([2,atlas,u.tasselAtlas]);
      const [x,y,w,h]=bounds;
      // Keep bilinear samples inside their own tile in the packed atlas.
      gl.uniform2f(u.atlasInset,.5/w,.5/h);
      gl.uniform4f(u.tasselBounds,x/picture.naturalWidth,y/picture.naturalHeight,w/picture.naturalWidth,h/picture.naturalHeight);
    }
    function upload(unit,image){
      gl.activeTexture(gl.TEXTURE0+unit);
      const texture=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image);
      return texture;
    }
    const frontTextures=textures.map(([unit,image,sampler])=>{
      gl.uniform1i(sampler,unit);
      return upload(unit,image);
    });
    const backTextures=reverse && [upload(0,reverse.picture),upload(1,reverse.map)];
    let boundSide=Boolean(reverse);
    gl.uniform1f(u.depth,depth);
    gl.enable(gl.DEPTH_TEST);
    cached={picture,map,depth,atlas,reverse,hasTassel,canvas,gl,draw({width,height,w,h,yaw,pitch,shine,bends,back,surfaceHeight=0,pressedFoil=false,cavityStrength=0}){
      if(backTextures && boundSide!==back){
        (back ? backTextures : frontTextures).forEach((texture,unit)=>{
          gl.activeTexture(gl.TEXTURE0+unit);
          gl.bindTexture(gl.TEXTURE_2D,texture);
        });
        boundSide=back;
      }
      if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
      gl.viewport(0,0,w,h);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(u.surfaceHeight,(back && reverse) ? reverse.surfaceHeight : surfaceHeight);
      gl.uniform1f(u.cavityStrength,cavityStrength);
      gl.uniform2f(u.faceSize,width,height);
      gl.uniform3f(u.view,Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.abs(Math.cos(yaw)*Math.cos(pitch)));
      gl.uniform1f(u.shine,shine);
      gl.uniform1i(u.pressedFoil,pressedFoil?1:0);
      if(hasTassel){
        gl.uniform1i(u.swinging,bends ? 1 : 0);
        if(bends)gl.uniform4f(u.bends,...bends);
      }
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0);
    }};
    return cached;
  }catch(error){
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if(atlas)return getReliefGL(picture,map,depth);
    console.warn('Cover GPU rendering unavailable',error);
    return null;
  }
}

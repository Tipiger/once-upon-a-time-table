import { createTasselPatch } from './tassel-raster.mjs?v=cord-1';

function smoothstep(lo,hi,value){
  const t=Math.max(0,Math.min(1,(value-lo)/(hi-lo)));
  return t*t*(3-2*t);
}

function readPixels(image,w,h) {
  const canvas=typeof OffscreenCanvas==='function' ? new OffscreenCanvas(w,h) : document.createElement('canvas');
  canvas.width=w; canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,0,w,h);
  return ctx.getImageData(0,0,w,h).data;
}

function makeSurface(picture,map,w,h,cssWidth,cssHeight,scale,accessory,cavityStrength,surfaceHeight,pressedFoil) {
  const rgb=readPixels(picture,w,h), material=readPixels(map,w,h);
  const height=new Float32Array(w*h), nx=new Float32Array(w*h), ny=new Float32Array(w*h);
  const nz=new Float32Array(w*h), tint=new Float32Array(w*h);
  const px=w/cssWidth, py=h/cssHeight;
  const patch=accessory && createTasselPatch(w,h,picture,accessory.atlas,accessory.bounds,rgb,material);
  function refreshNormals(x0,y0,x1,y1){
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const i=y*w+x;
      height[i]=material[i*4]*scale/255;
    }
    for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
      const i=y*w+x;
      const dx=(height[i+(x>0?-1:0)]-height[i+(x<w-1?1:0)])*.5*px;
      const dy=(height[i+(y>0?-w:0)]-height[i+(y<h-1?w:0)])*.5*py;
      const length=Math.sqrt(dx*dx+dy*dy+1);
      nx[i]=dx/length; ny[i]=dy/length; nz[i]=1/length;
      // A fixed broad light brings out the bevel even when the card is still.
      const diffuse=1+.58*(-.41*nx[i]-.48*ny[i]+.78*(nz[i]-1));
      tint[i]=diffuse*(1-cavityStrength*material[i*4+2]/255);
    }
  }
  refreshNormals(0,0,w,h);
  // Start each ray just above the highest surface it could hit in this tile.
  // Keep the swinging patch conservative so these bounds also cover moving silk.
  const cols=Math.ceil(w/16), tileRows=Math.ceil(h/16);
  const peaks=new Float32Array(cols*tileRows), skip=new Uint16Array(peaks.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const tile=(y>>4)*cols+(x>>4);
    peaks[tile]=Math.max(peaks[tile],height[y*w+x]);
  }
  if(patch){
    for(let ty=patch.y0>>4;ty<Math.ceil(patch.y1/16);ty++)
      for(let tx=patch.x0>>4;tx<Math.ceil(patch.x1/16);tx++)peaks[ty*cols+tx]=scale;
  }
  let wasBent=false, previousPose='';
  const frame=new ImageData(w,h);
  const out=frame.data;
  const clampX=v=>Math.max(0,Math.min(w-1,v));
  const clampY=v=>Math.max(0,Math.min(h-1,v));
  return (yaw,pitch,shine,bends)=>{
    const changed=patch && (bends || wasBent);
    if(changed){
      patch.update(bends);
      refreshNormals(Math.max(0,patch.x0-1),Math.max(0,patch.y0-1),Math.min(w,patch.x1+1),Math.min(h,patch.y1+1));
    }
    wasBent=Boolean(bends);
    // Looking almost parallel to the plane, compress the displacement smoothly.
    // The native flip supplies the edge silhouette.
    const vx=Math.sin(yaw)*Math.cos(pitch), vy=Math.sin(pitch), vz=Math.abs(Math.cos(yaw)*Math.cos(pitch));
    const sx=px*vx/Math.max(.60,vz), sy=py*vy/Math.max(.60,vz);
    const hx=-.41-vx,hy=-.48-vy,hz=.78+vz,len=Math.hypot(hx,hy,hz);
    const lx=hx/len,ly=hy/len,lz=hz/len;
    // During the trailing swing the board often stands still. Repaint only
    // the changed rows plus the largest possible projected relief offset.
    const poseKey=[yaw,pitch,shine].join('/');
    const partial=changed && poseKey===previousPose;
    previousPose=poseKey;
    const marginX=Math.ceil(Math.abs(sx)*scale)+2, marginY=Math.ceil(Math.abs(sy)*scale)+2;
    const x0=partial?Math.max(0,patch.x0-marginX):0, x1=partial?Math.min(w,patch.x1+marginX):w;
    const y0=partial?Math.max(0,patch.y0-marginY):0, y1=partial?Math.min(h,patch.y1+marginY):h;
    // Each ray samples at the same fractional offset for a given depth.
    // Precompute the weights once per pose, then interpolate the height map.
    const ray=[];
    if(sx!==0 || sy!==0)for(let z=scale;z>=0;z--){
      const offset=z-surfaceHeight;
      const ox=-sx*offset,oy=-sy*offset,dx=Math.floor(ox),dy=Math.floor(oy);
      const fx=ox-dx,fy=oy-dy;
      ray.push({z,dx,dy,offset:dy*w+dx,a:(1-fx)*(1-fy),b:fx*(1-fy),c:(1-fx)*fy,d:fx*fy});
    }
    if(ray.length){
      const lowX=sx*surfaceHeight, highX=sx*(surfaceHeight-scale);
      const lowY=sy*surfaceHeight, highY=sy*(surfaceHeight-scale);
      for(let ty=y0>>4;ty<Math.ceil(y1/16);ty++)for(let tx=x0>>4;tx<Math.ceil(x1/16);tx++){
        const left=clampX(tx*16+Math.min(lowX,highX)-1)>>4;
        const right=clampX(tx*16+16+Math.max(lowX,highX)+1)>>4;
        const top=clampY(ty*16+Math.min(lowY,highY)-1)>>4;
        const bottom=clampY(ty*16+16+Math.max(lowY,highY)+1)>>4;
        let peak=0;
        for(let row=top;row<=bottom;row++)for(let col=left;col<=right;col++)peak=Math.max(peak,peaks[row*cols+col]);
        skip[ty*cols+tx]=Math.max(0,Math.floor(scale-peak));
      }
    }
    for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
      // First intersection from the viewer wins. No second, stationary artwork
      // exists underneath a raised silhouette, even where it hides nearby cloth.
      let z=0, prev=1;
      const pixel=y*w+x;
      const interior=x>=marginX && x<w-marginX && y>=marginY && y<h-marginY;
      for(let r=skip[(y>>4)*cols+(x>>4)];r<ray.length;r++){
        const s=ray[r];
        let h0;
        if(interior){
          const i=pixel+s.offset;
          h0=height[i]*s.a+height[i+1]*s.b+height[i+w]*s.c+height[i+w+1]*s.d;
        }else{
          const left=x+s.dx,top=y+s.dy;
          const ix=clampX(left),jx=clampX(left+1),iy=clampY(top)*w,jy=clampY(top+1)*w;
          h0=height[iy+ix]*s.a+height[iy+jx]*s.b+height[jy+ix]*s.c+height[jy+jx]*s.d;
        }
        const gap=s.z-h0;
        if(gap<=0){z=s.z-gap/(prev-gap||1);break;}
        prev=gap;
      }
      const u=clampX(x-sx*(z-surfaceHeight)),v=clampY(y-sy*(z-surfaceHeight)),ix=Math.floor(u),iy=Math.floor(v);
      const i=iy*w+ix,j=i+(ix<w-1?1:0),k=i+(iy<h-1?w:0),m=k+(ix<w-1?1:0);
      const fx=u-ix,fy=v-iy,a=(1-fx)*(1-fy),b=fx*(1-fy),c=(1-fx)*fy,d=fx*fy;
      const normalX=nx[i]*a+nx[j]*b+nx[k]*c+nx[m]*d;
      const normalY=ny[i]*a+ny[j]*b+ny[k]*c+ny[m]*d;
      const normalZ=nz[i]*a+nz[j]*b+nz[k]*c+nz[m]*d;
      const lit=Math.max(0,normalX*lx+normalY*ly+normalZ*lz);
      let diffuse=tint[i]*a+tint[j]*b+tint[k]*c+tint[m]*d;
      const reflectivity=material[i*4+1]*a+material[j*4+1]*b+material[k*4+1]*c+material[m*4+1]*d;
      let spec=lit*lit;spec*=spec;spec*=spec;spec*=spec;
      const band=Math.max(0,1-Math.abs(u/w+.35*v/h-.65+vx*.92-vy*.45)*2.4);
      let glint=reflectivity*spec*band*(.13+.65*shine);
      if(pressedFoil){
        const offset=Math.abs(u/w+.24*v/h-.60+vx*1.18+.055*normalX);
        const satin=1-smoothstep(.05,.37,offset);
        const crest=1-smoothstep(.012,.112,offset);
        glint=reflectivity*(.37*satin+.53*crest)*(.65+.35*spec);
        diffuse*=1-.19*(reflectivity/255)*(1-satin);
      }
      const dst=(y*w+x)*4;
      for(let c=0;c<3;c++){
        const top=rgb[i*4+c]*(1-fx)+rgb[j*4+c]*fx;
        const bottom=rgb[k*4+c]*(1-fx)+rgb[m*4+c]*fx;
        out[dst+c]=(top*(1-fy)+bottom*fy)*diffuse+glint*(1-c*.16);
      }
      out[dst+3]=255;
    }
    return frame;
  };
}


export function createReliefPainter(picture,map,depth,accessory=null,cavityStrength=0,surfaceHeight=0,pressedFoil=false) {
  // Two sizes coexist so alternating between dragging and rest reuses normals and pixels.
  const surfaces=new Map();
  return ({w,h,width,height,yaw,pitch,shine,bends})=>{
    const key=[w,h,width,height].join('/');
    let paint=surfaces.get(key);
    if(!paint){
      if(surfaces.size>=2) surfaces.delete(surfaces.keys().next().value);
      paint=makeSurface(picture,map,w,h,width,height,depth,accessory,cavityStrength,surfaceHeight,pressedFoil);
    }
    surfaces.delete(key);
    surfaces.set(key,paint);
    return paint(yaw,pitch,shine,bends);
  };
}

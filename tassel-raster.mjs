// Raster fallback. Rebuild only this small patch from immutable source pixels
// on every swing, so subpixel resampling never accumulates blur.
export function createTasselPatch(w,h,picture,atlas,bounds,rgb,material) {
  const [ax,ay,aw,ah]=bounds;
  const sx=w/picture.width, sy=h/picture.height;
  const left=Math.round(ax*sx), top=Math.round(ay*sy);
  const width=Math.round(aw*sx), height=Math.round(ah*sy);
  const pad=Math.ceil(w*.15);
  const x0=Math.max(0,left-pad), x1=Math.min(w,left+width+pad);
  const stride=x1-x0;
  const canvas=new OffscreenCanvas(width*2,height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(atlas,0,0,canvas.width,height);
  const data=ctx.getImageData(0,0,canvas.width,height).data;
  const orig=new Uint8ClampedArray(stride*height*4), mat=new Uint8ClampedArray(orig.length);
  for(let y=0;y<height;y++){
    const i=((top+y)*w+x0)*4, end=i+stride*4;
    orig.set(rgb.subarray(i,end),y*stride*4);
    mat.set(material.subarray(i,end),y*stride*4);
  }
  const smooth=(a,b,t)=>{
    const v=Math.max(0,Math.min(1,(t-a)/(b-a)));
    return v*v*(3-2*v);
  };
  const rows=Array.from({length:height},(_,y)=>{
    const t=(y+.5)/height;
    return [smooth(.045,.37,t),smooth(.15,.53,t),smooth(.465,.81,t),smooth(.64,.98,t)];
  });
  function mask(x,y) {
    return x>=left && x<left+width && y>=0 && y<height
      ? data[(y*width*2+width+x-left)*4+1]/255 : 0;
  }
  return {x0,x1,y0:top,y1:top+height, update(bends){
    for(let y=0;y<height;y++){
      const start=((top+y)*w+x0)*4;
      if(!bends) {
        rgb.set(orig.subarray(y*stride*4,(y+1)*stride*4),start);
        material.set(mat.subarray(y*stride*4,(y+1)*stride*4),start);
        continue;
      }
      const weights=rows[y];
      const dx=w*(bends[0]*weights[0]+bends[1]*weights[1]+bends[2]*weights[2]+bends[3]*weights[3]);
      if (!weights[0]) continue;
      const blend=smooth(0,.002,Math.abs(dx)/w);
      const srcY=Math.min(height-1,y+h*.5*(dx/w)**2/Math.max(.05,(y+.5)/h));
      const iy=Math.floor(srcY), fy=srcY-iy, ny=Math.min(height-1,iy+1);
      // The two narrow strands occupy only a small strip above the silk knot.
      const cordRow = (y+.5)/height < .40;
      const minX = cordRow ? Math.max(x0,left+Math.floor(.42*width)-Math.ceil(.06*w)) : x0;
      const maxX = cordRow ? Math.min(x1,left+Math.ceil(.83*width)+Math.ceil(.06*w)) : x1;
      for(let x=minX;x<maxX;x++){
        const dst=start+(x-x0)*4, j=(y*stride+x-x0)*4;
        const patch=x>=left && x<left+width;
        const clean=(y*width*2+x-left)*4, meta=clean+4*width;
        const srcX=Math.max(x0,Math.min(x1-1,x-dx)),ix=Math.floor(srcX),fx=srcX-ix;
        const nx=Math.min(x1-1,ix+1);
        const a=(iy*stride+ix-x0)*4,b=(iy*stride+nx-x0)*4;
        const c=(ny*stride+ix-x0)*4,d=(ny*stride+nx-x0)*4;
        const wa=(1-fx)*(1-fy)*mask(ix,iy), wb=fx*(1-fy)*mask(nx,iy);
        const wc=(1-fx)*fy*mask(ix,ny), wd=fx*fy*mask(nx,ny);
        const bg=1-wa-wb-wc-wd;
        for(let k=0;k<3;k++){
          rgb[dst+k]=(1-blend)*orig[j+k]+blend*(bg*(patch?data[clean+k]:orig[j+k])+wa*orig[a+k]+wb*orig[b+k]+wc*orig[c+k]+wd*orig[d+k]);
        }
        material[dst]=(1-blend)*mat[j]+blend*(bg*(patch?data[meta]:mat[j])+wa*mat[a]+wb*mat[b]+wc*mat[c]+wd*mat[d]);
        material[dst+1]=(1-blend)*mat[j+1]+blend*(bg*(patch?data[meta+2]:mat[j+1])+wa*mat[a+1]+wb*mat[b+1]+wc*mat[c+1]+wd*mat[d+1]);
      }
    }
  }};
}

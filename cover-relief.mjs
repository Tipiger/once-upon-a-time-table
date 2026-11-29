import { getReliefGL } from './relief-gl.mjs?v=moon-inlay-1';

import { createTasselMotion } from './tassel-motion.mjs?v=glint-1';

async function loadImage(src) {
  const image=new Image();
  image.src=src;
  await image.decode();
  return image;
}

let textureKey, textures;
function prepareTextures(art) {
  const key=JSON.stringify([art.cover,art.coverSurface]);
  if (textureKey!==key) {
    textureKey=key;
    const {artwork, map, tassel} = art.coverSurface;
    const motionAtlas = tassel && !matchMedia('(prefers-reduced-motion: reduce)').matches
      ? loadImage(tassel.atlas).catch(() => null) : null;
    textures=Promise.all([loadImage(artwork || art.cover),loadImage(map),motionAtlas]).catch(error=>{
      if(textureKey===key) textureKey=null;
      throw error;
    });
  }
  return textures;
}

// Start decoding while the gallery is open. Inspection shares this promise and can retry a failed preload.
export function preloadCoverRelief(art) {
  if (art?.coverSurface) prepareTextures(art).catch(()=>{});
}

export function enableCoverRelief(button,art) {
  if(!art?.coverSurface)return;
  button.setAttribute('data-relief-pending','');
  return enableSurface(button,prepareTextures(art),art.coverSurface,'.book-face');
}

// All cards of one kind share the same two materials, including cards from saved games.
const cardTextures=new Map();
export function enableCardRelief(button,art,kind) {
  const binding=art?.backSurfaces;
  if(binding?.[kind]){
    const sources=[art[kind+'Back'],binding[kind]];
    const key=JSON.stringify(sources);
    if(!cardTextures.has(key)){
      cardTextures.set(key,Promise.all(sources.map(loadImage)).catch(error=>{
        cardTextures.delete(key);
        throw error;
      }));
    }
    return enableSurface(button,cardTextures.get(key),binding,'.card',true);
  }
  const surface=art?.cardSurfaces?.[kind];
  if(!surface)return;
  const sources=[art[kind+'Frame'],surface.front,art[kind+'Back'],surface.back];
  const key=JSON.stringify([sources,art.cardSurfaces.backSurfaceHeight]);
  if(!cardTextures.has(key)){
    cardTextures.set(key,Promise.all(sources.map(loadImage)).then(([picture,map,back,backMap])=>
      [picture,map,null,{picture:back,map:backMap,surfaceHeight:art.cardSurfaces.backSurfaceHeight ?? 0}]).catch(error=>{
        cardTextures.delete(key);
        throw error;
      }));
  }
  return enableSurface(button,cardTextures.get(key),art.cardSurfaces,'.card');
}

async function enableSurface(button,textures,surface,selector,backOnly=false) {
  try {
    const [picture,map,atlas,reverse]=await textures;
    if(!button.isConnected)return;
    const tilt=button.querySelector('.display-tilt'),turn=button.querySelector('.card-turn');
    const faces=[...turn.querySelectorAll(':scope > '+selector)];
    if(!reverse && !backOnly)for(const face of faces)face.style.backgroundImage='url('+JSON.stringify(picture.src)+')';
    const pressedFoil = backOnly || surface.pressedFoil === true;
    const cavityStrength = surface.cavityStrength ?? (reverse ? .34 : 0);
    let gpu=getReliefGL(picture,map,surface.encodingDepth,atlas,surface.tassel?.bounds,reverse);
    const swing = atlas && (!gpu || gpu.hasTassel) ? createTasselMotion() : null;
    let worker=null,ready=false,busy=false,frame=0,until=0,submitted='',latest=null;
    const rasterFaces=[];

    function revealFirstFrame(){
      if(!button.hasAttribute('data-relief-pending'))return;
      button.removeAttribute('data-relief-pending');
      refresh(); // Track the entire entry animation even after slow first-frame preparation.
    }

    function submit(){
      if(!latest || latest.key===submitted || !button.isConnected)return;
      if(gpu){
        const face=faces[Number(latest.back)];
        if(gpu.canvas.parentElement!==face)face.prepend(gpu.canvas);
        gpu.draw(latest);
        if(!gpu.gl.isContextLost()){
          gpu.canvas.style.visibility='visible';
          revealFirstFrame();
        }
      }else{
        if(!worker || !ready || busy)return;
        busy=true;
        worker.postMessage({pose:latest});
      }
      submitted=latest.key;
    }
    function paint(time){
      frame=0;
      if(!button.isConnected)return;
      if(time<until)frame=requestAnimationFrame(paint);
      const width=button.clientWidth,height=button.clientHeight;
      if(!width || !height)return;
      const transform=getComputedStyle(tilt).transform;
      const m=new DOMMatrixReadOnly(transform==='none'?undefined:transform);
      const flip=Math.PI*(turn.readInspectionTurn());
      const angle=Math.atan2(m.m31,m.m11)+flip,back=Math.cos(angle)<0;
      if(backOnly && !back){ latest=null; return; }
      const yaw=angle-(back?Math.PI:0),pitch=-Math.atan2(m.m23,m.m22);
      // Use the displayed pose throughout drag, release and flip.
      const tiltAmount=Math.min(1,Math.hypot(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch))/.74);
      const shine=.20+.68*tiltAmount*tiltAmount*(3-2*tiltAmount);
      const zoom=Number(button.style.getPropertyValue('--card-zoom'))||1;
      // Same texture density while moving or resting. Allocate in steps during a pinch.
      const w=Math.min(picture.naturalWidth,Math.ceil(width*devicePixelRatio*zoom*1.15/128)*128);
      const h=Math.round(height*w/width);
      const key=[back,yaw.toFixed(4),pitch.toFixed(4),shine.toFixed(2),width,height,w].join('/');
      const bends = (gpu || worker) && swing ? swing(time, angle + pitch * .38) : null;
      if (bends && !frame) frame=requestAnimationFrame(paint);
      latest={w,h,width,height,back,pressedFoil,cavityStrength,surfaceHeight:surface.surfaceHeight ?? 0,yaw,pitch,shine,bends,
        key:bends ? key + '/' + bends.map(value=>value.toFixed(5)).join('/') : key};
      submit();
    }
    function refresh(){
      until=performance.now()+600;
      if(!frame && button.isConnected)frame=requestAnimationFrame(paint);
    }
    function stopWorker(){
      worker?.terminate();
      worker=null;
      for(const ctx of rasterFaces)ctx?.canvas.remove();
    }
    function fallbackToArtwork(){
      stopWorker();
      button.removeAttribute('data-relief-pending');
    }
    async function startWorker(){
      if(typeof Worker!=='function' || typeof OffscreenCanvas!=='function' || typeof createImageBitmap!=='function'){fallbackToArtwork();return;}
      try{
        worker=new Worker(new URL('./relief-worker.mjs?v=moon-inlay-1',import.meta.url),{type:'module'});
        worker.onerror=fallbackToArtwork;
        worker.onmessage=({data})=>{
          if(data.error){fallbackToArtwork();return;}
          if(data.bitmap){
            const {pose,bitmap}=data;
            // The worker coalesces input on the caller side; never queue an old series of tilts.
            if(button.isConnected && latest?.w===pose.w && latest.back===pose.back){
              const side=Number(pose.back);
              if(!rasterFaces[side]){
                const canvas=document.createElement('canvas');
                canvas.className='relief-canvas';
                faces[side].prepend(canvas);
                rasterFaces[side]=canvas.getContext('2d',{alpha:false});
              }
              const ctx=rasterFaces[side];
              if(!ctx){bitmap.close();fallbackToArtwork();return;}
              if(ctx.canvas.width!==pose.w || ctx.canvas.height!==pose.h){ctx.canvas.width=pose.w;ctx.canvas.height=pose.h;}
              ctx.drawImage(bitmap,0,0);
              ctx.canvas.style.visibility='visible';
              revealFirstFrame();
            }
            bitmap.close();
          }
          ready=true;busy=false;submit();
        };
        const [artwork,relief,silk,backArt,backMap]=await Promise.all(
          [picture,map,atlas,reverse?.picture,reverse?.map].map(image=>image && createImageBitmap(image))
        );
        const transfer=[artwork,relief,silk,backArt,backMap].filter(Boolean);
        if(!worker || !button.isConnected){for(const bitmap of transfer)bitmap.close();return;}
        const accessory=silk ? {atlas:silk,bounds:surface.tassel.bounds} : null;
        worker.postMessage({artwork,relief,depth:surface.encodingDepth,pressedFoil,cavityStrength,surfaceHeight:surface.surfaceHeight ?? 0,accessory,backArt,backMap,backSurfaceHeight:reverse?.surfaceHeight},transfer);
      }catch{fallbackToArtwork();}
    }
    function onContextLost(){
      gpu.canvas.remove();
      gpu=null;submitted='';
      if(button.isConnected)startWorker();
    }
    if(gpu)gpu.canvas.addEventListener('webglcontextlost',onContextLost,{once:true});
    else startWorker();
    for(const type of ['pointermove','pointerup','pointercancel','keydown'])button.addEventListener(type,refresh);
    const resize=new ResizeObserver(refresh);resize.observe(button);
    const cleanup=new MutationObserver(()=>{
      if(button.isConnected)return;
      gpu?.canvas.removeEventListener('webglcontextlost',onContextLost);
      stopWorker();resize.disconnect();cleanup.disconnect();cancelAnimationFrame(frame);
    });
    cleanup.observe(button.closest('#inspection'),{childList:true});
    refresh();
  }catch(error){
    button.removeAttribute('data-relief-pending');
    console.warn('Card relief unavailable',error);
  }
}

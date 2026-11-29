import { createReliefPainter } from './relief-surface.mjs?v=oak-relief-2';

let front, back, canvas, context;
self.onmessage=({data})=>{
  try {
    if(data.artwork){
      const cavityStrength=data.cavityStrength ?? 0;
      front=createReliefPainter(data.artwork,data.relief,data.depth,data.accessory,cavityStrength,data.surfaceHeight ?? 0,data.pressedFoil);
      back=data.backArt ? createReliefPainter(data.backArt,data.backMap,data.depth,null,cavityStrength,data.backSurfaceHeight) : front;
      canvas=new OffscreenCanvas(1,1);
      context=canvas.getContext('2d',{alpha:false});
      self.postMessage({ready:true});
      return;
    }
    const {pose}=data;
    const pixels=(pose.back ? back : front)(pose);
    if(canvas.width!==pose.w || canvas.height!==pose.h){
      canvas.width=pose.w;canvas.height=pose.h;
    }
    context.putImageData(pixels,0,0);
    const bitmap=canvas.transferToImageBitmap();
    self.postMessage({bitmap,pose},[bitmap]);
  }catch{self.postMessage({error:true});}
};

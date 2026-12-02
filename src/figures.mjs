import {pdfjs} from './pdf';
/** Locate painted images inside a PDF page and crop them from the rendered page. */
export function mulMatrix(m,n){
  return [m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];
}
function unitRect(m){
  const points=[[0,0],[1,0],[0,1],[1,1]].map(([x,y])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  return {x0:Math.min(...xs),y0:Math.min(...ys),x1:Math.max(...xs),y1:Math.max(...ys)};
}
/** Walk a page operator list and return the unit-square boxes of painted images (PDF user space). */
export function imageRectsFromOps(ops,OPS){
  const rects=[];let ctm=[1,0,0,1,0,0];const stack=[];
  const paint=new Set([OPS.paintImageXObject,OPS.paintJpegXObject,OPS.paintImageMaskXObject]);
  for(let i=0;i<ops.fnArray.length;i++){
    const fn=ops.fnArray[i],args=ops.argsArray[i];
    if(fn===OPS.save)stack.push(ctm);
    else if(fn===OPS.restore)ctm=stack.pop()??[1,0,0,1,0,0];
    else if(fn===OPS.transform)ctm=mulMatrix(ctm,args);
    else if(fn===OPS.paintFormXObjectBegin){stack.push(ctm);if(Array.isArray(args?.[0]))ctm=mulMatrix(ctm,args[0]);}
    else if(fn===OPS.paintFormXObjectEnd)ctm=stack.pop()??[1,0,0,1,0,0];
    else if(paint.has(fn))rects.push(unitRect(ctm));
  }
  return rects;
}
/** Merge tiled or overlapping image draws into a single box per figure. */
export function mergeRects(rects,gap=2){
  const merged=[];
  for(const rect of [...rects].sort((a,b)=>a.y0-b.y0||a.x0-b.x0)){
    const hit=merged.find(r=>rect.x0<=r.x1+gap&&rect.x1>=r.x0-gap&&rect.y0<=r.y1+gap&&rect.y1>=r.y0-gap);
    if(hit){hit.x0=Math.min(hit.x0,rect.x0);hit.y0=Math.min(hit.y0,rect.y0);hit.x1=Math.max(hit.x1,rect.x1);hit.y1=Math.max(hit.y1,rect.y1);}
    else merged.push({...rect});
  }
  return merged;
}
/** PDF user space (y up) -> normalized page rect (y down). */
export function normalizeRects(rects,width,height){
  return rects.map(r=>{
    const left=r.x0/width,right=r.x1/width,top=1-r.y1/height,bottom=1-r.y0/height;
    return {bbox:[left,top,right-left,bottom-top],width:Math.abs(r.x1-r.x0),height:Math.abs(r.y1-r.y0)};
  });
}
/** Map PDF user-space boxes through the page viewport so MediaBox offsets and rotation are honoured. */
export function viewportRects(rects,viewport){
  return rects.map(r=>{
    const a=viewport.convertToViewportPoint(r.x0,r.y0),b=viewport.convertToViewportPoint(r.x1,r.y1);
    const left=Math.min(a[0],b[0])/viewport.width,top=Math.min(a[1],b[1])/viewport.height;
    return {bbox:[left,top,Math.abs(b[0]-a[0])/viewport.width,Math.abs(b[1]-a[1])/viewport.height],width:Math.abs(b[0]-a[0]),height:Math.abs(b[1]-a[1])};
  });
}
export function pickFigures(rects,pageWidth,pageHeight,{minArea=.012,maxFigures=8}={}){
  const page=pageWidth*pageHeight;
  return rects
    .filter(r=>r.width>=pageWidth*.06&&r.height>=pageHeight*.03&&(r.width*r.height)/page>=minArea)
    .sort((a,b)=>b.width*b.height-a.width*a.height)
    .slice(0,maxFigures);
}
/** Render the page once and return cropped PNGs at the detected positions. */
export async function extractPageImages(pdf,pageNumber,bounds,textItems=[]){
  const page=await pdf.getPage(pageNumber);
  const base=page.getViewport({scale:1});
  const ops=await page.getOperatorList();
  const picked=pickFigures(viewportRects(mergeRects(imageRectsFromOps(ops,pdfjs.OPS)),base),base.width,base.height);
  if(!picked.length)return [];
  const scale=Math.min(2.4,1800/base.width);
  const viewport=page.getViewport({scale});
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext:context,viewport}).promise;
  const out=[];
  for(const figure of picked){
    const [bx,by,bw,bh]=figure.bbox;
    // Journal figures often draw labels beside the bitmap; wide figures span the column.
    const wide=bw>=.55;
    // Wide figures span the text column. The page watermark sits outside that column, so crop to it.
    const left=wide?Math.max(.015,bounds?.left??.02):bx,right=wide?Math.min(.985,bounds?.right??.98):bx+bw;
    // Include small labels sitting immediately above the bitmap, but only
    // inside its horizontal footprint.
    const labelTops=textItems.filter(item=>item.str?.trim()&&item.str.trim().length<=60&&item.transform).flatMap(item=>{
      const x=item.transform[4]/base.width;
      const top=1-(item.transform[5]+Math.abs(item.height))/base.height;
      const bottom=1-item.transform[5]/base.height;
      return x>=bx&&x+Math.abs(item.width)/base.width<=bx+bw+.005&&top>=by-.025&&top<by&&bottom>=by-.014?[top]:[];
    });
    const y=Math.min(by,...labelTops),x=left,w=Math.max(bw,right-left),h=by+bh-y;const pad=2;
    const sx=Math.max(0,x*canvas.width-pad),sy=Math.max(0,y*canvas.height-pad);
    const sw=Math.min(canvas.width-sx,w*canvas.width+pad*2),sh=Math.min(canvas.height-sy,h*canvas.height+pad*2);
    if(sw<8||sh<8)continue;
    const crop=document.createElement('canvas');crop.width=Math.round(sw);crop.height=Math.round(sh);
    const cropContext=crop.getContext('2d');cropContext.drawImage(canvas,sx,sy,sw,sh,0,0,crop.width,crop.height);
    // Masks, shading and blank placeholders paint white boxes; keep only crops with real ink.
    const pixels=cropContext.getImageData(0,0,crop.width,crop.height).data;let ink=0;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i]<243||pixels[i+1]<243||pixels[i+2]<243)ink++;
    if(ink/(crop.width*crop.height)<.004)continue;
    out.push({bbox:[bx,y,bw,h],imageBounds:[bx,y,bw,h],dataUrl:crop.toDataURL('image/png')});
  }
  return out;
}

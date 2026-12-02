import {useEffect,useRef} from 'react';

export type InkStroke={id:string;mode:'pdf'|'reflow';page:number;color:string;width:number;points:[number,number][]};

/**
 * 手写涂改层：铺在页面/正文上方的透明画布。
 * 关闭时 pointer-events:none，不影响选择与滚动；开启时只在按住拖动时绘制。
 *
 * 性能要点：笔迹按「增量线段」绘制（不重画整条路径）、指针坐标用按下时缓存的位置换算、
 * 合并派发事件并放进 rAF 批量绘制，这样落笔到显示只隔一帧。
 */
export function InkCanvas({strokes,active,color,width,onCommit,className=''}:{
  strokes:InkStroke[];active:boolean;color:string;width:number;onCommit:(stroke:Omit<InkStroke,'id'|'mode'|'page'>)=>void;className?:string;
}){
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const drawing=useRef<{points:[number,number][];rect:DOMRect;context:CanvasRenderingContext2D;last:[number,number]}|null>(null);
  const pending=useRef<[number,number][]>([]);
  const frame=useRef<number|null>(null);
  const transform=useRef({scale:1,offset:0});

  useEffect(()=>{
    const canvas=canvasRef.current;
    if(!canvas)return;
    const paint=()=>{
      const parent=canvas.parentElement;if(!parent)return;
      const rect=parent.getBoundingClientRect();
      const scroll=canvas.closest<HTMLElement>('.reflow-scroll');
      const viewport=scroll?.getBoundingClientRect();
      // Keep stored points relative to the whole document, but allocate only a
      // viewport bitmap. A full long-paper canvas exceeds Chromium limits and
      // can blank the entire composited reading layer, even with ink disabled.
      const offset=viewport?Math.min(rect.height,Math.max(0,viewport.top-rect.top)):0;
      const height=Math.max(1,viewport?Math.min(rect.height-offset,viewport.bottom-rect.top-offset):rect.height);
      canvas.style.top=`${offset}px`;canvas.style.height=`${height}px`;
      const dpr=Math.min(2,window.devicePixelRatio||1,8192/Math.max(1,rect.width),8192/height,Math.sqrt(16000000/Math.max(1,rect.width*height)));
      const bitmapWidth=Math.max(1,Math.round(rect.width*dpr)),bitmapHeight=Math.max(1,Math.round(height*dpr));
      if(canvas.width!==bitmapWidth)canvas.width=bitmapWidth;
      if(canvas.height!==bitmapHeight)canvas.height=bitmapHeight;
      const context=canvas.getContext('2d');
      if(!context)return;
      transform.current={scale:dpr,offset};
      context.setTransform(1,0,0,1,0,0);context.clearRect(0,0,canvas.width,canvas.height);
      context.setTransform(dpr,0,0,dpr,0,-offset*dpr);
      context.lineCap='round';context.lineJoin='round';
      for(const stroke of [...strokes,...(drawing.current?[{...drawing.current,color,width}]:[])]){
        if(!stroke.points.length)continue;
        context.strokeStyle=stroke.color;context.lineWidth=stroke.width;
        context.beginPath();
        stroke.points.forEach(([x,y],index)=>{const px=x*rect.width,py=y*rect.height;if(index)context.lineTo(px,py);else context.moveTo(px,py);});
        context.stroke();
      }
    };
    paint();
    const observer=new ResizeObserver(paint);
    if(canvas.parentElement)observer.observe(canvas.parentElement);
    const scroll=canvas.closest<HTMLElement>('.reflow-scroll');
    if(scroll)observer.observe(scroll);
    let scrollFrame:number|null=null;
    const update=()=>{if(scrollFrame===null)scrollFrame=requestAnimationFrame(()=>{scrollFrame=null;paint();});};
    scroll?.addEventListener('scroll',update,{passive:true});
    window.addEventListener('resize',paint);
    return()=>{observer.disconnect();scroll?.removeEventListener('scroll',update);if(scrollFrame!==null)cancelAnimationFrame(scrollFrame);window.removeEventListener('resize',paint);if(frame.current)cancelAnimationFrame(frame.current);frame.current=null;};
  },[strokes,color,width,active]);

  const flush=()=>{
    frame.current=null;
    const state=drawing.current;
    if(!state)return;
    const queued=pending.current;
    pending.current=[];
    if(!queued.length)return;
    const {context,rect}=state;
    context.strokeStyle=color;context.lineWidth=width;context.lineCap='round';context.lineJoin='round';
    context.beginPath();
    let [lx,ly]=state.last;
    context.moveTo(lx*rect.width,ly*rect.height);
    for(const [px,py] of queued){context.lineTo(px*rect.width,py*rect.height);lx=px;ly=py;state.points.push([px,py]);}
    context.stroke();
    state.last=[lx,ly];
  };
  const queue=(points:[number,number][])=>{
    if(!points.length||!drawing.current)return;
    pending.current.push(...points);
    if(frame.current===null)frame.current=requestAnimationFrame(flush);
  };
  const toPoint=(event:{clientX:number;clientY:number},rect:DOMRect):[number,number]=>[
    Math.min(1,Math.max(0,(event.clientX-rect.left)/Math.max(1,rect.width))),
    Math.min(1,Math.max(0,(event.clientY-rect.top)/Math.max(1,rect.height))),
  ];
  return <canvas ref={canvasRef}
    data-stroke-count={strokes.length}
    className={`ink-canvas ${active?'active':''} ${className}`}
    aria-label={active?'涂改画布：按住拖动书写':'涂改画布'}
    onPointerDown={event=>{
      if(!active||event.button!==0)return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const canvas=canvasRef.current;
      const context=canvas?.getContext('2d');
      if(!canvas||!context)return;
      const rect=canvas.parentElement!.getBoundingClientRect();
      const {scale,offset}=transform.current;
      context.setTransform(scale,0,0,scale,0,-offset*scale);
      const point=toPoint(event,rect);
      drawing.current={points:[point],rect,context,last:point};
      pending.current=[];
    }}
    onPointerMove={event=>{
      const state=drawing.current;
      if(!active||!state)return;
      const native=event.nativeEvent as PointerEvent&{getCoalescedEvents?:()=>PointerEvent[]};
      const events=typeof native.getCoalescedEvents==='function'?native.getCoalescedEvents():[];
      const samples=events.length?events:[native];
      queue(samples.map(sample=>toPoint(sample,state.rect)));
    }}
    onPointerUp={()=>{
      const state=drawing.current;
      if(frame.current!==null){cancelAnimationFrame(frame.current);frame.current=null;}
      flush();
      drawing.current=null;pending.current=[];
      if(!active||!state||state.points.length<2)return;
      onCommit({points:state.points.slice(0,4000),color,width});
    }}
    onPointerCancel={()=>{drawing.current=null;pending.current=[];if(frame.current!==null)cancelAnimationFrame(frame.current);frame.current=null;}}
  />;
}

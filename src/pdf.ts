import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc=workerUrl;
export {pdfjs};
export function loadPdf(bytes:Uint8Array){return pdfjs.getDocument({data:bytes.byteOffset===0&&bytes.buffer.byteLength===bytes.byteLength?bytes:bytes.slice(),isEvalSupported:false,cMapUrl:new URL('pdf-assets/cmaps/',document.baseURI).href,cMapPacked:true,standardFontDataUrl:new URL('pdf-assets/standard_fonts/',document.baseURI).href,wasmUrl:new URL('pdf-assets/wasm/',document.baseURI).href});}

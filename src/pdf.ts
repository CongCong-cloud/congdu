import * as pdfjs from 'pdfjs-dist';
import type {PDFDocumentProxy,PDFPageProxy} from 'pdfjs-dist';
import {recoverPdfText} from './pdf-glyphs.mjs';
export function readPdfText(page:PDFPageProxy,pdf:PDFDocumentProxy):ReturnType<PDFPageProxy['getTextContent']>{return recoverPdfText(page,pdf.fingerprints,pdfjs.OPS);}
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc=workerUrl;
export {pdfjs};
export function loadPdf(bytes:Uint8Array){return pdfjs.getDocument({data:bytes.byteOffset===0&&bytes.buffer.byteLength===bytes.byteLength?bytes:bytes.slice(),isEvalSupported:false,fontExtraProperties:true,cMapUrl:new URL('pdf-assets/cmaps/',document.baseURI).href,cMapPacked:true,standardFontDataUrl:new URL('pdf-assets/standard_fonts/',document.baseURI).href,wasmUrl:new URL('pdf-assets/wasm/',document.baseURI).href});}

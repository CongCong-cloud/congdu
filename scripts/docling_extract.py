"""Optional Docling adapter. PDF contents are never sent to a remote parser."""
import contextlib, json, sys

def main():
    with contextlib.redirect_stdout(sys.stderr):
        from docling.document_converter import DocumentConverter, PdfFormatOption
        from docling.datamodel.base_models import InputFormat
        from docling.datamodel.pipeline_options import PdfPipelineOptions
        options=PdfPipelineOptions(do_ocr=True,do_table_structure=True,enable_remote_services=False)
        result=DocumentConverter(format_options={InputFormat.PDF:PdfFormatOption(pipeline_options=options)}).convert(sys.argv[1])
        doc=result.document
        blocks=[]
        for item,_level in doc.iterate_items():
            text=getattr(item,'text','') or ''
            if not text and hasattr(item,'export_to_markdown'):
                try:text=item.export_to_markdown(doc=doc)
                except Exception:pass
            if not text.strip():continue
            for prov in getattr(item,'prov',[]):
                page=doc.pages[prov.page_no];box=prov.bbox
                x=box.l/page.size.width
                if 'BOTTOMLEFT' in str(box.coord_origin).upper():y=(page.size.height-box.t)/page.size.height
                else:y=box.t/page.size.height
                blocks.append({'page':prov.page_no,'kind':'heading' if str(getattr(item,'label','')).split('.')[-1].lower() in ('title','section_header') else 'text','text':text,'bbox':[max(0,x),max(0,y),abs(box.r-box.l)/page.size.width,abs(box.t-box.b)/page.size.height]})
        payload={'pages':len(doc.pages),'blocks':blocks}
    sys.stdout.write(json.dumps(payload,ensure_ascii=True))

if __name__=='__main__':main()

import base64, binascii, io, json, os, socket, struct, sys, zipfile, zlib
import xml.etree.ElementTree as ET
LIMIT=16*1024*1024

def inspect(data,mime):
    if not data or len(data)>LIMIT: raise ValueError('size')
    if b'EICAR-STANDARD-ANTIVIRUS-TEST-FILE' in data: raise ValueError('scanner_signature')
    if mime=='text/plain':
        text=data.decode('utf-8',errors='strict')
        if any(ord(c)<32 and c not in '\n\r\t' for c in text): raise ValueError('text_control')
    elif mime=='application/zip':
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries=archive.infolist()
            if len(entries)>100 or sum(e.file_size for e in entries)>LIMIT: raise ValueError('archive_bomb')
            for e in entries:
                if e.is_dir(): continue
                if e.flag_bits&1 or e.filename.startswith(('/', '\\')) or '..' in e.filename.replace('\\','/').split('/') or not e.filename.endswith('.txt') or e.file_size>1024*1024 or e.file_size>max(e.compress_size,1)*100: raise ValueError('archive_entry')
                inspect(archive.read(e),'text/plain')
    elif mime=='image/png':
        if data[:8]!=b'\x89PNG\r\n\x1a\n': raise ValueError('png_header')
        offset=8;compressed=bytearray();width=height=0;ended=False
        while offset<len(data):
            if offset+12>len(data): raise ValueError('png_truncated')
            length=struct.unpack('>I',data[offset:offset+4])[0];kind=data[offset+4:offset+8];end=offset+8+length
            if end+4>len(data) or zlib.crc32(data[offset+4:end])&0xffffffff!=struct.unpack('>I',data[end:end+4])[0]: raise ValueError('png_crc')
            chunk=data[offset+8:end]
            if kind==b'IHDR':
                if offset!=8 or length!=13: raise ValueError('png_ihdr')
                width,height,depth,color,compression,filtering,interlace=struct.unpack('>IIBBBBB',chunk)
                if not 1<=width<=8192 or not 1<=height<=8192 or width*height>10000000 or depth!=8 or color not in (0,2,6) or compression or filtering or interlace: raise ValueError('png_profile')
            elif kind==b'IDAT': compressed.extend(chunk)
            elif kind==b'IEND':
                if length or end+4!=len(data): raise ValueError('png_end')
                ended=True
            elif kind[0]&32==0: raise ValueError('png_chunk')
            offset=end+4
        if not ended or not width: raise ValueError('png_incomplete')
        channels={0:1,2:3,6:4}[color]
        expected=height*(1+width*channels)
        decoder=zlib.decompressobj();count=0
        for start in range(0,len(compressed),65536):
            block=compressed[start:start+65536]
            while block:
                count+=len(decoder.decompress(block,min(65536,expected-count+1)))
                if count>expected or decoder.unused_data: raise ValueError('png_pixels')
                block=decoder.unconsumed_tail
        if not decoder.eof or count!=expected: raise ValueError('png_pixels')
    elif mime in ('video/mp4','audio/wav'):
        from .media import transcode
        transcode({'operation':'media_import','bytes':base64.b64encode(data).decode('ascii'),'mime':mime})
    else: raise ValueError('mime')

def main():
    try:
        payload=sys.stdin.buffer.read(24*1024*1024+1)
        if len(payload)>24*1024*1024: raise ValueError('protocol_size')
        request=json.loads(payload)
        if request.get('operation')=='sandbox_probe':
            network=False
            try:
                with socket.create_connection(('1.1.1.1',443),timeout=.2): network=True
            except OSError: pass
            writable=True
            try:
                with open('/unexpected-write','w') as f: f.write('probe')
            except OSError: writable=False
            result={'network':network,'rootWritable':writable,'uid':os.getuid(),'secretPresent':any(k.startswith('VEGA_') for k in os.environ)}
        elif request.get('operation')=='inspect':
            if set(request)!={'operation','mime','bytes'}: raise ValueError('protocol_fields')
            inspect(base64.b64decode(request['bytes'],validate=True),request['mime']);result={'state':'clean','scanner':'vega-format-policy-v1'}
        elif request.get('operation')=='normalize_jpeg':
            if set(request)!={'operation','bytes'}: raise ValueError('protocol_fields')
            from .media import run
            import tempfile,pathlib
            data=base64.b64decode(request['bytes'],validate=True)
            if not data.startswith(b'\xff\xd8\xff') or len(data)>LIMIT: raise ValueError('jpeg_header')
            with tempfile.TemporaryDirectory(prefix='vega-image-') as directory:
                source=pathlib.Path(directory)/'source.jpg'
                source.write_bytes(data)
                png=run(['ffmpeg','-v','error','-nostdin','-threads','1','-f','mjpeg','-max_pixels','10000000','-i',str(source),'-frames:v','1','-pix_fmt','rgb24','-c:v','png','-threads','1','-f','image2pipe','pipe:1'])
                inspect(png,'image/png')
                result={'bytes':base64.b64encode(png).decode('ascii')}
        elif request.get('operation')=='creative_source':
            if set(request)!={'operation','format','bytes','encoding'}: raise ValueError('protocol_fields')
            from .imports.creative_source import extract
            try:
                result=extract(request['format'],base64.b64decode(request['bytes'],validate=True),request['encoding'])
            except Exception as error:
                known={'SOURCE_SIZE_LIMIT','SOURCE_FORMAT_INVALID','SOURCE_PAGE_LIMIT','SOURCE_TEXT_EMPTY','SOURCE_TEXT_LIMIT'}
                result={'state':'rejected','code':str(error) if str(error) in known else 'SOURCE_EXTRACTION_FAILED','failureKind':type(error).__name__}
        elif request.get('operation')=='import':
            if set(request)!={'operation','format','bytes','encoding'}: raise ValueError('protocol_fields')
            from .imports import parse
            result=parse(request['format'],base64.b64decode(request['bytes'],validate=True),request['encoding'])
        elif request.get('operation')=='edit_image':
            if set(request)!={'operation','bytes','spec','layers'}: raise ValueError('protocol_fields')
            from .renders.images import edit
            result=edit(request)
        elif request.get('operation') in ('render_book_docx','render_book_html'):
            if set(request)!={'operation','document'}: raise ValueError('protocol_fields')
            from .renders.books import docx,html
            if request['operation']=='render_book_html': result={'html':html(request['document'])}
            else: result={'bytes':base64.b64encode(docx(request['document'])).decode('ascii'),'toolchain':'vega-book-docx-1/python-'+sys.version.split()[0]}
        elif request.get('operation') in ('package_build','package_inspect'):
            from .imports.package import build,inspect as inspect_package
            if request['operation']=='package_build': result={'bytes':build(request['files'])}
            else: result=inspect_package(base64.b64decode(request['bytes'],validate=True))
        elif request.get('operation')=='release_pdf_inspect':
            if set(request)!={'operation','bytes','profile'}: raise ValueError('protocol_fields')
            from .preflight.release import inspect_pdf
            result=inspect_pdf(base64.b64decode(request['bytes'],validate=True),request['profile'])
        elif request.get('operation')=='image_fingerprint':
            from .renders.products import fingerprint
            result=fingerprint(base64.b64decode(request['bytes'],validate=True))
        elif request.get('operation')=='publication_pdf':
            from .preflight.publication import assemble
            result=assemble(request['inputs'],request['width'],request['height'],request['bleed'],request['blankBacks'])
        elif request.get('operation')=='product_pdf_boxes':
            from .renders.products import pdf_boxes
            result={'bytes':pdf_boxes(base64.b64decode(request['bytes'],validate=True),request['profile'])}
        elif request.get('operation')=='preflight_coloring_svg':
            from .preflight.coloring import inspect_svg
            result=inspect_svg(request['svg'])
        elif request.get('operation')=='studio_png_ppi':
            from .preflight.coloring import png_ppi
            result={'bytes':png_ppi(base64.b64decode(request['bytes'],validate=True),request['ppi'])}
        elif request.get('operation') in ('render_comic_html','render_comic_editable','studio_package'):
            from .renders.comics import render,editable,package
            if request['operation']=='render_comic_html':result=render(request)
            elif request['operation']=='render_comic_editable':result={'bytes':editable(request['document'])}
            else:result={'bytes':package({k:base64.b64decode(v,validate=True) for k,v in request['files'].items()})}
        elif request.get('operation')=='media_render':
            from .media.render import render
            result=render(request)
        elif request.get('operation')=='media_import':
            from .media import transcode
            result=transcode(request)
        elif request.get('operation')=='render_storyboard_html':
            if set(request)!={'operation','document'}: raise ValueError('protocol_fields')
            from .renders.storyboard import render
            result={'html':render(request['document'])}
        elif request.get('operation') in ('render_education_html','render_education_docx'):
            if set(request)!={'operation','document'}: raise ValueError('protocol_fields')
            from .renders.education import render_html,docx
            if request['operation']=='render_education_html':result={'html':render_html(request['document'])}
            else:result={'bytes':base64.b64encode(docx(request['document'])).decode('ascii')}
        elif request.get('operation')=='render_book_epub':
            if set(request)!={'operation','document'}: raise ValueError('protocol_fields')
            from .renders.books import epub
            result={'bytes':base64.b64encode(epub(request['document'])).decode('ascii'),'toolchain':'vega-book-epub-1/python-'+sys.version.split()[0]}
        elif request.get('operation')=='render_director_docx':
            if set(request)!={'operation','document'}: raise ValueError('protocol_fields')
            from .renders.director import docx
            result={'bytes':base64.b64encode(docx(request['document'])).decode('ascii'),'toolchain':'vega-director-docx-1/python-'+sys.version.split()[0]}
        elif request.get('operation')=='render_docx':
            if set(request)!={'operation','document'}: raise ValueError('protocol_fields')
            from .renders.screenplay import docx
            result={'bytes':base64.b64encode(docx(request['document'])).decode('ascii'),'toolchain':'vega-docx-1/python-'+sys.version.split()[0]}
        elif request.get('operation')=='source_page':
            if set(request)!={'operation','bytes','page'}: raise ValueError('protocol_fields')
            from .imports.source_page import render
            result=render(base64.b64decode(request['bytes'],validate=True),request['page'])
        else: raise ValueError('operation')
    except (ET.ParseError,ValueError,KeyError,TypeError,UnicodeError,zipfile.BadZipFile,binascii.Error,zlib.error,struct.error): result={'state':'rejected','scanner':'vega-format-policy-v1'}
    print(json.dumps(result))

if __name__=='__main__': main()

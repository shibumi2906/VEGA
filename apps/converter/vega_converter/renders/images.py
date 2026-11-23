"""Bounded PNG RGBA8 editor; deterministic non-destructive stack, stdlib only."""
import base64,struct,zlib
from ..__main__ import inspect

def decode(data):
    if len(data)>=24 and int.from_bytes(data[16:20],'big')*int.from_bytes(data[20:24],'big')>4000000:
        raise ValueError('image_size')
    inspect(data,'image/png');offset=8;compressed=b''
    while offset<len(data):
        size=struct.unpack('>I',data[offset:offset+4])[0];tag=data[offset+4:offset+8];chunk=data[offset+8:offset+8+size];offset+=12+size
        if tag==b'IHDR':w,h,depth,color,_,_,_=struct.unpack('>IIBBBBB',chunk)
        if tag==b'IDAT':compressed+=chunk
    channels={0:1,2:3,6:4}[color];raw=zlib.decompress(compressed);stride=w*channels;prior=bytearray(stride);pixels=bytearray()
    for y in range(h):
        f=raw[y*(stride+1)];row=bytearray(raw[y*(stride+1)+1:(y+1)*(stride+1)])
        if f>4:raise ValueError('png_filter')
        for i in range(stride):
            a=row[i-channels] if i>=channels else 0;b=prior[i];c=prior[i-channels] if i>=channels else 0
            if f==1:predict=a
            elif f==2:predict=b
            elif f==3:predict=(a+b)//2
            elif f==4:
                p=a+b-c;pa,pb,pc=abs(p-a),abs(p-b),abs(p-c);predict=a if pa<=pb and pa<=pc else b if pb<=pc else c
            else:predict=0
            row[i]=(row[i]+predict)&255
        for x in range(w):
            c=row[x*channels:(x+1)*channels];pixels.extend(c if channels==4 else c+b'\xff' if channels==3 else c*3+b'\xff')
        prior=row
    return w,h,pixels

def encode(w,h,pixels,ppi=96):
    def chunk(tag,data):return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data)&0xffffffff)
    raw=b''.join(b'\0'+pixels[y*w*4:(y+1)*w*4] for y in range(h))
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,6,0,0,0))+chunk(b'pHYs',struct.pack('>IIB',round(ppi/0.0254),round(ppi/0.0254),1))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b'')

def composite(pixels,i,color,opacity):
    source_alpha=color[3]/255*opacity;dest_alpha=pixels[i*4+3]/255;out_alpha=source_alpha+dest_alpha*(1-source_alpha)
    for c in range(3):pixels[i*4+c]=round((color[c]*source_alpha+pixels[i*4+c]*dest_alpha*(1-source_alpha))/out_alpha) if out_alpha else 0
    pixels[i*4+3]=round(out_alpha*255)

def edit(request):
    w,h,pixels=decode(base64.b64decode(request['bytes'],validate=True));mask=bytearray([255])*(w*h);spec=request['spec'];layers=request.get('layers',{})
    if len(spec['operations'])>200 or not 36<=spec['ppi']<=2400:raise ValueError('image_spec')
    for op in spec['operations']:
        kind=op['type']
        if kind in ('crop','scale'):
            nw,nh=op['width'],op['height']
            if not isinstance(nw,int) or not isinstance(nh,int) or min(nw,nh)<1 or max(nw,nh)>8192 or nw*nh>4000000:raise ValueError('image_size')
            if kind=='crop' and (op['x']<0 or op['y']<0 or op['x']+nw>w or op['y']+nh>h):raise ValueError('image_crop')
            out=bytearray(nw*nh*4);newmask=bytearray(nw*nh)
            for y in range(nh):
                for x in range(nw):
                    sx=x+op['x'] if kind=='crop' else x*w//nw;sy=y+op['y'] if kind=='crop' else y*h//nh
                    old=sy*w+sx;new=y*nw+x;out[new*4:new*4+4]=pixels[old*4:old*4+4];newmask[new]=mask[old]
            w,h,pixels,mask=nw,nh,out,newmask
        elif kind in ('mask','brush'):
            radius=op['radius'];cx,cy=op['x'],op['y']
            if not 1<=radius<=1024 or not 0<=cx<w or not 0<=cy<h:raise ValueError('image_brush')
            if kind=='brush':color=bytes.fromhex(op['color'][1:]);color=color+b'\xff' if len(color)==3 else color
            for y in range(max(0,cy-radius),min(h,cy+radius+1)):
                for x in range(max(0,cx-radius),min(w,cx+radius+1)):
                    if (x-cx)**2+(y-cy)**2>radius**2:continue
                    i=y*w+x
                    if kind=='mask':mask[i]=op['value']
                    else:
                        composite(pixels,i,color,mask[i]/255)
        elif kind=='color':
            brightness,saturation=op['brightness'],op['saturation']
            if not -1<=brightness<=1 or not 0<=saturation<=2:raise ValueError('image_color')
            for i in range(w*h):
                rgb=pixels[i*4:i*4+3];gray=sum(rgb)/3;a=mask[i]/255
                for c in range(3):v=max(0,min(255,gray+(rgb[c]-gray)*saturation+brightness*255));pixels[i*4+c]=round(v*a+rgb[c]*(1-a))
        elif kind=='layer':
            lw,lh,layer=decode(base64.b64decode(layers[op['assetVersionId']],validate=True));opacity=op['opacity']
            if not 0<=opacity<=1:raise ValueError('image_opacity')
            for y in range(min(lh,h-op['y'])):
                for x in range(min(lw,w-op['x'])):
                    i=(y+op['y'])*w+x+op['x'];j=y*lw+x
                    composite(pixels,i,layer[j*4:j*4+4],opacity*mask[i]/255)
        else:raise ValueError('image_operation')
    maskpixels=bytearray()
    for v in mask:maskpixels.extend([v,v,v,255])
    return {'bytes':base64.b64encode(encode(w,h,pixels,spec['ppi'])).decode('ascii'),'mask':base64.b64encode(encode(w,h,maskpixels,spec['ppi'])).decode('ascii'),'width':w,'height':h,'ppi':spec['ppi'],'widthMm':w*25.4/spec['ppi'],'heightMm':h*25.4/spec['ppi']}

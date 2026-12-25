# tga -> game textures: colour webp, normal webp, roughness from specular
import sys,glob,os
from concurrent.futures import ProcessPoolExecutor
from PIL import Image, ImageFilter
import numpy as np
def one(a):
    c,size,full=a
    d=glob.glob(f'/tmp/rb/f/Assets/Avatars/*/{c}/Textures')[0]; out=f'/tmp/rb/tx/{c}'; os.makedirs(out,exist_ok=True); r=[]
    for f in sorted(x for x in os.listdir(d) if x.lower().endswith('.tga')):
        k=f[:-4]; part=[p for p in('body','head','opacity') if p in k]
        if not part: r.append('?'+f); continue
        part=part[0]; im=Image.open(f'{d}/{f}')
        s=(2048 if full and part=='head' else size) if part!='opacity' else (1024 if full else 256)
        if 'glasses' in k: continue
        if 'color' in k:
            im=im.resize((s,s),Image.LANCZOS); 
            if part!='opacity': im=im.convert('RGB')
            im.save(f'{out}/{part}_c.webp',quality=86,method=5)
            r.append(part+im.mode)
        elif 'normal' in k and full: im.convert('RGB').resize((s,s),Image.LANCZOS).save(f'{out}/{part}_n.webp',quality=88,method=5)
        elif 'specular' in k and full:
            g=np.asarray(im.convert('L').resize((s//2,s//2),Image.LANCZOS)).astype(np.float32)/255
            ro=np.clip((.78 if part=='body' else .66)-g*(.55 if part=='body' else .5),.24,1)
            z=np.zeros_like(ro); Image.fromarray((np.dstack([z+1,ro,z])*255).astype('uint8')).save(f'{out}/{part}_r.webp',quality=82,method=5)
    return c,r
if __name__=='__main__':
    con=sys.argv[1].split(); cr=sys.argv[2].split()
    J=[('Business_Male_05',2048,1)]+[(c,1024,1) for c in con]+[(c,512,0) for c in cr]
    with ProcessPoolExecutor(2) as p:
        for x in p.map(one,J): print(x)

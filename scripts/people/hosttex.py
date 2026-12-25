# Tailors the host: gold sequin jacket, black satin lapels and pocket flaps, black shirt, patent shoes.
import numpy as np, cv2, os
from PIL import Image
D='/tmp/rb/f/Assets/Avatars/Adults/Male_Adult_03/Textures/m004_'; O='/tmp/rb/tx/Male_Adult_03/'; os.makedirs(O,exist_ok=True)
S=2048; k=S/1400
rd=lambda n:cv2.resize(np.asarray(Image.open(D+n+'.tga').convert('RGB'))[...,::-1].copy(),(S,S),interpolation=cv2.INTER_AREA)
c=rd('body_color').astype(np.float32)/255; n=rd('body_normal').astype(np.float32)/255; sp=rd('body_specular').astype(np.float32).mean(2)/255   # BGR
yy,xx=np.mgrid[0:S,0:S].astype(np.float32); X,Y=xx/k,yy/k
def poly(*pts):
    m=np.zeros((S,S),np.uint8)
    for p in pts: cv2.fillPoly(m,[np.round(np.array(p)*k).astype(np.int32)],255,cv2.LINE_AA)
    return m.astype(np.float32)/255
b,g,r=c[...,0],c[...,1],c[...,2]
red=((r>g*1.55)&(r<.62)&(Y>560)&(Y<1220)).astype(np.uint8)
red=cv2.morphologyEx(cv2.morphologyEx(red,cv2.MORPH_OPEN,np.ones((5,5))),cv2.MORPH_CLOSE,np.ones((25,25))).astype(np.float32)
torso=(X>452)&(X<948)&(Y<1262); sl=((X<392)&(Y>600)&(Y<1166))|((X>964)&(Y>600)&(Y<1166))
jacket=(torso|sl).astype(np.float32)
# keep the shoes' area and side strips of other parts out of the sleeves
jacket[(X>322)&(X<392)&(Y>975)]=0; jacket[(X>964)&(X<1075)&(Y>975)]=0
shirt=red*(1-0); shirt[(X<140)|(X>1260)]*=1
jacket*=1-shirt
lap=poly([(600,652),(645,652),(655,700),(672,770),(699,868),(698,897),(684,884),(648,812),(622,742),(606,690)],[(800,652),(753,652),(745,700),(726,770),(697,868),(698,897),(712,884),(752,812),(780,742),(794,690)],
         [(560,655),(604,652),(622,628),(660,606),(700,599),(740,606),(778,628),(797,652),(840,655),(838,640),(800,612),(760,590),(700,582),(640,590),(600,612),(562,640)][:0] or [(596,656),(622,628),(660,606),(700,599),(740,606),(778,628),(804,656),(770,660),(735,632),(700,670),(665,668),(630,660)],
         [(510,1006),(628,1008),(627,1054),(515,1052)],[(774,1008),(890,1006),(886,1052),(775,1054)])*(1-shirt)
seq=jacket*(1-lap)
lum=c.mean(2); num=cv2.GaussianBlur(lum*jacket,(0,0),14); den=cv2.GaussianBlur(jacket,(0,0),14)+1e-4; fold=np.clip(num/den/.27,.45,1.35)
# hex-packed sequins
P=7.6; ry=np.floor(Y*k/(P*.866)); sx=xx+(ry%2)*P/2; cx=np.floor(sx/P); u=(sx/P-cx-.5); v=(yy/(P*.866)-ry-.5)*.866
h=lambda a,b_,s: np.modf(np.abs(np.sin(a*12.9898+b_*78.233+s)*43758.5453))[0]
h1,h2,h3=h(cx,ry,0),h(cx,ry,3.1),h(cx,ry,7.7); d=np.sqrt(u*u+v*v); disc=np.clip((.5-d)*9,0,1); hole=np.clip((d-.09)*14,0,1)
gold=np.stack([.16+.1*h1,.56+.12*h1,.98-.06*h2],-1)                                     # BGR
pink=np.stack([.52+0*h1,.22+0*h1,.98+0*h1],-1); mixp=(h3>.93)[...,None]; gold=np.where(mixp,gold*.4+np.stack([.85+0*h1,.92+0*h1,1+0*h1],-1)*.6,gold)
sc=gold*((.5+.5*disc*hole)*(.72+.4*h2)*fold)[...,None]
satin=np.stack([.030,.022,.026],0)[None,None]*np.ones((S,S,1)); black=np.stack([.05,.035,.045],0)[None,None]*(np.clip(lum/.17,.5,1.6))[...,None]
A=lambda m:m[...,None]
out=c*(1-A(jacket))+0; out=out*1.0; out=c*(1-A(np.clip(seq+lap*jacket.clip(0,1)+shirt,0,1)))+sc*A(seq)+satin*A(lap*jacket)+black*A(shirt)
shoe=((Y>960)&(((X>318)&(X<590)&(Y>990))|((X>810)&(X<1078)&(Y>990)))).astype(np.float32)*(1-seq)*(1-lap)*(1-shirt)*(r<g*1.25); out=out*(1-A(shoe))+out*.28*A(shoe)
# tilt every sequin its own way so they catch light one by one
nx=(h1-.5)*.62+u*.55; ny=(h2-.5)*.62+v*.55; N=n[...,::-1]*2-1; N[...,0]=N[...,0]*(1-seq*.4)+nx*seq; N[...,1]=N[...,1]*(1-seq*.4)+ny*seq; flat=(lap*jacket)[...,None]; N=N*(1-flat*.6)+np.array([0,0,1.])*flat*.6
N/=np.linalg.norm(N,axis=2,keepdims=True)+1e-6
ro=np.clip(.78-sp*.55,.24,1); ro=ro*(1-seq)+.27*seq; ro=ro*(1-lap*jacket)+.3*lap*jacket; ro=ro*(1-shoe)+.2*shoe; ro=ro*(1-shirt)+.55*shirt
cv2.imwrite(O+'body_c.webp',(np.clip(out,0,1)*255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,88]); cv2.imwrite(O+'body_n.webp',((N[...,::-1]*.5+.5)*255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,86])
orm=np.stack([seq,ro,np.ones_like(ro)],-1); cv2.imwrite(O+'body_r.webp',(cv2.resize(orm,(1024,1024),interpolation=cv2.INTER_AREA)*255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,90])
cv2.imwrite('/tmp/shots/hb.jpg',cv2.resize((np.clip(out,0,1)*255).astype(np.uint8),(1200,1200)))

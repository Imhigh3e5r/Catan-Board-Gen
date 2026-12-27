# made-up number tokens: python3 gen.py out.bin N seed -> uint8 [label][2*32*32]
import sys, random, numpy as np, cv2, subprocess
from PIL import Image, ImageDraw, ImageFont
out,N,seed=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); R=random.Random(seed); npr=np.random.default_rng(seed)
fs=subprocess.run(['fc-list','--format','%{file}|%{family}|%{style}|%{lang}\n'],capture_output=True,text=True).stdout.split('\n')
bad=('math','mono caps','dunhill','symbol','emoji','icon','awesome','oblique','italic','slanted','thin','hairline','extralight','barcode','script','noto','gothic','cjk','dingbat','music')
F=[]
for l in fs:
    p=l.split('|')
    if len(p)<3 or 'en' not in p[3].split('|')[0:9999] and '|en' not in l and p[3]!='en': continue
    if any(b in (p[1]+p[2]).lower() for b in bad): continue
    F.append(p[0])
F=sorted(set(F)); ok=[]
for f in F:
    try:
        ft=ImageFont.truetype(f,40); a=[np.asarray(ft.getmask(c)).sum() for c in '0123456789']
        if min(a)>0 and len(set(a))>8: ok.append(f)
    except Exception: pass
F=ok; print(len(F),'fonts')
cache={}
def font(f,s):
    k=(f,s)
    if k not in cache: cache[k]=ImageFont.truetype(f,s)
    return cache[k]
NUM=[2,3,4,5,6,8,9,10,11,12]; PIP=dict(zip(NUM,[1,2,3,4,5,5,4,3,2,1]))
D=150; C=D/2; rad=54.
LAND=[(38,66,40),(95,140,70),(130,165,95),(205,165,60),(230,190,85),(150,85,55),(120,90,75),(95,100,115),(140,140,145),(225,200,150),(70,95,60)]
def ground():
    c=np.float32(R.choice(LAND))*R.uniform(.7,1.2); g=np.empty((D,D,3),np.float32); g[:]=c
    for s in (6,20,60):
        n=npr.normal(0,1,(D//s+2,D//s+2,3 if R.random()<.4 else 1)).astype(np.float32); n=cv2.resize(n,(D,D),interpolation=cv2.INTER_CUBIC); g+=(n if n.ndim==3 else n[...,None])*R.uniform(3,22)
    return np.clip(g,0,255)
def token(n):
    cream=np.array([R.uniform(222,250),R.uniform(205,240),R.uniform(160,222)]); im=Image.fromarray(ground().astype(np.uint8)); d=ImageDraw.Draw(im)
    if R.random()<.8: s=R.uniform(1,7); d.ellipse([C-rad+s,C-rad+s,C+rad+s,C+rad+s],fill=tuple(int(v*.35) for v in LAND[0]))
    d.ellipse([C-rad,C-rad,C+rad,C+rad],fill=tuple(int(v) for v in cream))
    if R.random()<.45: w=R.randint(1,5); g=R.uniform(0,9); d.ellipse([C-rad+g,C-rad+g,C+rad-g,C+rad-g],outline=tuple(int(v*R.uniform(.55,.9)) for v in cream),width=w)
    if n:
        red=PIP[n]==5 and R.random()<.96; ink=(R.randint(150,215),R.randint(10,70),R.randint(10,60)) if red else tuple([R.randint(5,70)]*3)
        f=R.choice(F); size=R.randint(44,78) if n<10 else R.randint(40,68); t=str(n); y=C+R.uniform(-10,5)
        ft=font(f,size); b=d.textbbox((0,0),t,font=ft); 
        k=(b[2]-b[0])
        if k>86: size=int(size*86/k); ft=font(f,size); b=d.textbbox((0,0),t,font=ft)
        d.text((C-(b[0]+b[2])/2+R.uniform(-3,3),y-(b[1]+b[3])/2),t,font=ft,fill=ink,stroke_width=1 if R.random()<.2 else 0)
        h=(b[3]-b[1])/2
        if R.random()<.93:
            py=min(y+h+R.uniform(6,13),C+rad-8); r=R.uniform(2.,4.2); gap=r*2+R.uniform(1.2,5)
            for i in range(PIP[n]): x=C+(i-(PIP[n]-1)/2)*gap; d.ellipse([x-r,py-r,x+r,py+r],fill=ink)
        if R.random()<.5:
            l=R.choice('ABCDEFGHIJKLMNOPQR'); lf=font(R.choice(F),R.randint(11,18)); lb=d.textbbox((0,0),l,font=lf); ly=max(y-h-R.uniform(7,13),C-rad+9); d.text((C-(lb[0]+lb[2])/2,ly-(lb[1]+lb[3])/2),l,font=lf,fill=ink if R.random()<.7 else (40,40,40))
    return np.float32(im)
def piece(a):
    c=R.choice([(200,40,30),(40,70,170),(235,235,230),(230,120,30),(40,40,45),(110,110,115)]); x,y=R.uniform(10,D-10),R.uniform(10,D-10); an=R.uniform(0,180)
    q=cv2.boxPoints(((x,y),(R.uniform(12,60),R.uniform(10,26)),an)); cv2.fillPoly(a,[np.int32(q)],tuple(float(v) for v in c)); return a
def features(p):   # 32x32x3 float RGB -> two channels, the same sums as in scan.js
    L=p@np.float32([.299,.587,.114]); yy,xx=np.mgrid[0:32,0:32]; m=(xx-15.5)**2+(yy-15.5)**2<12.5**2
    w=np.sort(L[m])[int(m.sum()*.8)]+1e-3; dark=np.clip(1-L/w,0,1); rd=(p[...,0]-(p[...,1]+p[...,2])/2)/w; base=np.median(rd[m]); return dark,np.clip((rd-base)*1.6,0,1)
def sample():
    lab=R.choice(range(10)) if R.random()<.88 else 10
    if lab<10: a=token(NUM[lab])
    elif R.random()<.35: a=token(0)
    else: a=ground()
    if R.random()<.14: a=piece(a)
    if lab==10 and R.random()<.5: a=piece(piece(a))
    # turn, tilt, wrong size, off center; 32 px shows 1.23 token widths
    an=R.uniform(0,2*np.pi); z=32/(2*rad*1.23)*R.uniform(.86,1.16); tilt=R.uniform(.78,1); t2=R.uniform(0,np.pi)
    rot=lambda q:np.array([[np.cos(q),-np.sin(q)],[np.sin(q),np.cos(q)]]); A=rot(t2)@np.diag([1,tilt])@rot(-t2)@rot(an)*z
    off=np.array([15.5+R.gauss(0,1.2),15.5+R.gauss(0,1.2)]); M=np.hstack([A,(off-A@[C,C])[:,None]])
    det=R.uniform(.45,1.3) if R.random()<.45 else 2  # how many source pixels a photo really has
    k=max(1,round(1/z)); a=cv2.GaussianBlur(a,(0,0),.42/z)
    p=cv2.warpAffine(a,M,(32,32),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT)
    if det<1.3: s=max(9,int(32*det)); p=cv2.resize(cv2.resize(p,(s,s),interpolation=cv2.INTER_AREA),(32,32),interpolation=cv2.INTER_CUBIC)
    if R.random()<.35: p=cv2.GaussianBlur(p,(0,0),R.uniform(.3,1.15))
    if R.random()<.15: L=R.randint(2,4); ker=np.zeros((5,5),np.float32); cv2.line(ker,(2-L//2,2),(2+L//2,2),1); ker=cv2.warpAffine(ker,cv2.getRotationMatrix2D((2,2),R.uniform(0,180),1),(5,5)); p=cv2.filter2D(p,-1,ker/ker.sum())
    gy,gx=np.mgrid[-1:1:32j,-1:1:32j]; q=R.uniform(0,6.3); p=p*(1+R.uniform(0,.3)*(gx*np.cos(q)+gy*np.sin(q)))[...,None].astype(np.float32)
    if R.random()<.12: s=(gx*np.cos(q*2)+gy*np.sin(q*2)>R.uniform(-.6,.6)); p[s]*=R.uniform(.5,.85)
    p=p*np.float32([R.uniform(.85,1.15),1,R.uniform(.7,1.2)])*R.uniform(.35,1.1)
    p=np.clip(p+npr.normal(0,R.uniform(0,9),p.shape),0,255).astype(np.float32); a,b=features(p); return lab,a,b
with open(out,'wb') as f:
    for i in range(N):
        l,a,b=sample(); f.write(bytes([l])+(a*255).astype(np.uint8).tobytes()+(b*255).astype(np.uint8).tobytes())

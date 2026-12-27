# made-up table photos of boards: python3 photo.py boards.json outdir hard count
import sys, json, random, numpy as np, cv2, os
args=sys.argv[:]
src=open('gen.py').read().split("with open(out,'wb')")[0].replace("out,N,seed=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])","out,N,seed='',0,5"); exec(src)
B=json.load(open(args[1])); outd=args[2]; hard=float(args[3]); os.makedirs(outd,exist_ok=True)
H3=3**.5
ED=[[((30,62,38),(70,95,50)),((165,85,50),(110,70,60)),((110,165,65),(150,190,100)),((215,170,60),(180,130,50)),((110,112,125),(70,75,95)),((222,195,140),(200,170,115))],
    [((45,80,45),(85,110,60)),((140,95,70),(95,75,65)),((125,160,85),(165,185,115)),((225,190,90),(170,140,70)),((95,100,120),(165,165,165)),((214,196,150),(195,175,130))],
    [((20,75,40),(50,110,55)),((190,80,40),(140,60,35)),((140,190,60),(175,210,100)),((240,190,50),(225,160,40)),((130,135,150),(90,95,110)),((235,210,150),(210,180,120))]]
S=170
def tex(c1,c2,n):
    m=np.zeros((n,n),np.float32)
    for s,w in ((n//3,.5),(n//8,.35),(n//22,.25)): m+=cv2.resize(npr.normal(0,1,(n//s+2,n//s+2)).astype(np.float32),(n,n),interpolation=cv2.INTER_CUBIC)*w
    m=np.clip(.35+.45*m,0,1)[...,None]; return np.float32(c1)*(1-m)+np.float32(c2)*m+npr.normal(0,R.uniform(3,14),(n,n,1)).astype(np.float32)
meta=[]
for bi,b in enumerate(B[:int(args[4])]):
    ed=R.choice(ED); xs=[h[0] for h in b['hexes']]; ys=[h[1] for h in b['hexes']]; pad=2.6
    W=int((max(xs)-min(xs)+2*pad)*S/2); H=int(((max(ys)-min(ys))/H3+2*pad)*S/2); ox=(pad-min(xs))*S/2; oy=(pad-min(ys)/H3)*S/2
    table=R.choice([(120,85,55),(200,190,180),(60,50,45),(225,205,170),(90,100,105)]); im=tex(table,tuple(v*.85 for v in table),max(W,H))[:H,:W].copy()
    hexp=lambda x,y,k:np.int32([[ox+x*S/2+dx*k*S/2,oy+(y/H3)*S/2+dy*k*S/2] for dx,dy in ((0,-2/H3),(1,-1/H3),(1,1/H3),(0,2/H3),(-1,1/H3),(-1,-1/H3))])
    sea=np.zeros((H,W),np.uint8)
    for x,y in b['hexes']: cv2.fillPoly(sea,[hexp(x,y,1.7)],255)
    im[sea>0]=tex((40,110,175),(70,150,205),max(W,H))[:H,:W][sea>0]
    face=R.choice(F); allF=F
    for (x,y),r,n in zip(b['hexes'],b['res'],b['num']):
        m=np.zeros((H,W),np.uint8); cv2.fillPoly(m,[hexp(x,y,.985)],255); im[m>0]=np.float32((232,214,165))*R.uniform(.93,1.02)
        m[:]=0; cv2.fillPoly(m,[hexp(x,y,.86)],255); p=np.argwhere(m); a,c=p.min(0),p.max(0)+1; t=tex(*ed[r],int(max(c-a)))[:c[0]-a[0],:c[1]-a[1]]; mm=m[a[0]:c[0],a[1]:c[1]]>0; im[a[0]:c[0],a[1]:c[1]][mm]=t[mm]
        if n:
            F=[face]; tk=token(n); F=allF; th=R.uniform(0,360); rt=R.uniform(.165,.19)*S
            cx,cy=ox+x*S/2+R.gauss(0,.045)*S,oy+y/H3*S/2+R.gauss(0,.045)*S; M=cv2.getRotationMatrix2D((C,C),th,rt/rad); M[0,2]+=cx-C; M[1,2]+=cy-C
            al=np.zeros((D,D),np.float32); cv2.circle(al,(int(C),int(C)),int(rad),1,-1,cv2.LINE_AA); tk=cv2.GaussianBlur(tk,(0,0),.8); tw=cv2.warpAffine(tk,M,(W,H),flags=cv2.INTER_AREA); aw=cv2.warpAffine(al,M,(W,H),flags=cv2.INTER_LINEAR)[...,None]; im=im*(1-aw)+tw*aw
    im=np.ascontiguousarray(np.float32(im))
    for _ in range(int(R.uniform(0,16)*hard)):
        x,y=R.choice(b['hexes']); k=R.randrange(6); q=hexp(x,y,1); p0,p1=q[k].astype(float),q[(k+1)%6].astype(float); c=R.choice([(200,40,30),(40,70,170),(240,240,235),(235,130,30)])
        if R.random()<.6: cv2.line(im,tuple(int(v) for v in p0*.8+p1*.2),tuple(int(v) for v in p0*.2+p1*.8),c,int(S*.07))
        else: cv2.fillPoly(im,[np.int32(cv2.boxPoints(((p0[0],p0[1]),(S*.13,S*.17),R.uniform(0,90))))],c)
    an=np.deg2rad(R.uniform(-25,25)*(0.4+hard*.6)); tl=R.uniform(0,.55)*hard
    q=np.float32([[0,0],[W,0],[W,H],[0,H]])-np.float32([W/2,H/2]); q=q@np.float32([[np.cos(an),np.sin(an)],[-np.sin(an),np.cos(an)]]); d=max(W,H)*1.6
    z=d-q[:,1]*tl; q=np.stack([q[:,0]*d/z,q[:,1]*np.sqrt(1-tl*tl)*d/z],1); q-=q.min(0); q*=1500*R.uniform(.8,.97)/q.max(); OW,OH=int(q[:,0].max()+R.uniform(20,160)),int(q[:,1].max()+R.uniform(20,160)); q+=[R.uniform(5,OW-q[:,0].max()),R.uniform(5,OH-q[:,1].max())]
    P=cv2.getPerspectiveTransform(np.float32([[0,0],[W,0],[W,H],[0,H]]),np.float32(q)); ph=cv2.warpPerspective(im,P,(OW,OH),flags=cv2.INTER_LINEAR,borderValue=tuple(float(v) for v in table))
    gy,gx=np.mgrid[-1:1:OH*1j,-1:1:OW*1j]; th=R.uniform(0,6.3); ph=ph*(1+R.uniform(0,.35)*hard*(gx*np.cos(th)+gy*np.sin(th)))[...,None]
    if R.random()<.5*hard: sh=cv2.GaussianBlur(((gx*np.cos(th*2)+gy*np.sin(th*2))>R.uniform(-.5,.5)).astype(np.float32),(0,0),25); ph=ph*(1-.35*sh)[...,None]
    ph=ph*[R.uniform(1,1+.18*hard),1,R.uniform(1-.35*hard,1.05)]*R.uniform(1-.5*hard,1.02); ph=cv2.GaussianBlur(ph,(0,0),R.uniform(.3,.5+hard)); ph=np.clip(ph+npr.normal(0,R.uniform(1,3+7*hard),ph.shape),0,255).astype(np.uint8)
    ok,j=cv2.imencode('.jpg',ph[...,::-1],[1,int(R.uniform(60,92))]); ph=cv2.imdecode(j,1)[...,::-1]
    np.dstack([ph,np.full(ph.shape[:2],255,np.uint8)]).tofile(f'{outd}/{bi}.rgba'); cv2.imwrite(f'{outd}/{bi}.jpg',ph[...,::-1])
    c=cv2.perspectiveTransform(np.float64([[[ox+x*S/2,oy+y/H3*S/2] for x,y in b['hexes']]]),P)[0]; meta.append({**b,'w':OW,'h':OH,'at':c.tolist()})
json.dump(meta,open(outd+'/meta.json','w'))

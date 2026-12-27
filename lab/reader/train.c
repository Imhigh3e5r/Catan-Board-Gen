// small convnet trainer. ./train test.bin out.bin epochs train1.bin train2.bin ...
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <pthread.h>
#define C1 12
#define C2 24
#define C3 32
#define H 48
#define K 11
#define NW1 (C1*(2*25+1))
#define NW2 (C2*(C1*25+1))
#define NW3 (C3*(C2*9+1))
#define NF1 (H*(C3*16+1))
#define NF2 (K*(H+1))
#define NW (NW1+NW2+NW3+NF1+NF2)
typedef float F;
F W[NW],M[NW],V[NW],E[NW];
typedef struct{F g[NW];double loss;int ok;unsigned rs;int id;}TH;
static inline void conv(const F*x,int ci,int s,int k,const F*w,int co,F*y){int p=k/2;for(int o=0;o<co;o++){const F*wo=w+o*(ci*k*k+1);F*yo=y+o*s*s;F b=wo[ci*k*k];for(int i=0;i<s*s;i++)yo[i]=b;
 for(int c=0;c<ci;c++)for(int a=0;a<k;a++)for(int d=0;d<k;d++){F v=wo[c*k*k+a*k+d];int dy=a-p,dx=d-p;int y0=dy<0?-dy:0,y1=dy>0?s-dy:s,x0=dx<0?-dx:0,x1=dx>0?s-dx:s;for(int r=y0;r<y1;r++){F*q=yo+r*s;const F*z=x+c*s*s+(r+dy)*s+dx;for(int t=x0;t<x1;t++)q[t]+=v*z[t];}}}}
static inline void convb(const F*x,int ci,int s,int k,const F*w,int co,const F*gy,F*gw,F*gx){int p=k/2;if(gx)memset(gx,0,sizeof(F)*ci*s*s);for(int o=0;o<co;o++){const F*wo=w+o*(ci*k*k+1);F*go=gw+o*(ci*k*k+1);const F*yo=gy+o*s*s;F b=0;for(int i=0;i<s*s;i++)b+=yo[i];go[ci*k*k]+=b;
 for(int c=0;c<ci;c++)for(int a=0;a<k;a++)for(int d=0;d<k;d++){F v=wo[c*k*k+a*k+d],acc=0;int dy=a-p,dx=d-p;int y0=dy<0?-dy:0,y1=dy>0?s-dy:s,x0=dx<0?-dx:0,x1=dx>0?s-dx:s;for(int r=y0;r<y1;r++){const F*q=yo+r*s;const F*z=x+c*s*s+(r+dy)*s+dx;for(int t=x0;t<x1;t++)acc+=q[t]*z[t];if(gx){F*gz=gx+c*s*s+(r+dy)*s+dx;for(int t=x0;t<x1;t++)gz[t]+=v*q[t];}}go[c*k*k+a*k+d]+=acc;}}}
static void pool(F*x,int c,int s,F*y,int*ix){int h=s/2;for(int o=0;o<c;o++)for(int r=0;r<h;r++)for(int t=0;t<h;t++){int b=o*s*s+2*r*s+2*t,m=b;if(x[b+1]>x[m])m=b+1;if(x[b+s]>x[m])m=b+s;if(x[b+s+1]>x[m])m=b+s+1;y[o*h*h+r*h+t]=x[m]>0?x[m]:0;ix[o*h*h+r*h+t]=m;}}
static void unpool(const F*gy,int c,int s,const F*x,const int*ix,F*gx){memset(gx,0,sizeof(F)*c*s*s);int n=c*s*s/4;for(int i=0;i<n;i++)if(x[ix[i]]>0)gx[ix[i]]+=gy[i];}
static int run(const unsigned char*d,const F*w,TH*t){F x[2048],y1[C1*1024],p1[C1*256],y2[C2*256],p2[C2*64],y3[C3*64],p3[C3*16],h[H],o[K];int i1[C1*256],i2[C2*64],i3[C3*16];int lab=d[0];for(int i=0;i<2048;i++)x[i]=d[1+i]/255.f;
 const F*w1=w,*w2=w1+NW1,*w3=w2+NW2,*f1=w3+NW3,*f2=f1+NF1;conv(x,2,32,5,w1,C1,y1);pool(y1,C1,32,p1,i1);conv(p1,C1,16,5,w2,C2,y2);pool(y2,C2,16,p2,i2);conv(p2,C2,8,3,w3,C3,y3);pool(y3,C3,8,p3,i3);
 int n=C3*16;F mask[H];for(int i=0;i<H;i++){const F*r=f1+i*(n+1);F s=r[n];for(int j=0;j<n;j++)s+=r[j]*p3[j];h[i]=s>0?s:0;mask[i]=1;if(t){t->rs=t->rs*1664525u+1013904223u;mask[i]=(t->rs>>16)%100<15?0:1/.85f;h[i]*=mask[i];}}
 F mx=-1e9;int am=0;for(int i=0;i<K;i++){const F*r=f2+i*(H+1);F s=r[H];for(int j=0;j<H;j++)s+=r[j]*h[j];o[i]=s;if(s>mx)mx=s,am=i;}
 if(!t)return am==lab;F z=0;for(int i=0;i<K;i++)z+=o[i]=expf(o[i]-mx);for(int i=0;i<K;i++)o[i]/=z;t->loss-=log(o[lab]+1e-9);t->ok+=am==lab;for(int i=0;i<K;i++)o[i]-=(i==lab?.95f:0)+.05f/K;
 F*g1=t->g,*g2=g1+NW1,*g3=g2+NW2,*q1=g3+NW3,*q2=q1+NF1;F gh[H]={0},gp3[C3*16]={0};for(int i=0;i<K;i++){F*q=q2+i*(H+1);const F*r=f2+i*(H+1);q[H]+=o[i];for(int j=0;j<H;j++){q[j]+=o[i]*h[j];gh[j]+=o[i]*r[j];}}
 for(int i=0;i<H;i++)if(h[i]>0){F v=gh[i]*mask[i];F*q=q1+i*(n+1);const F*r=f1+i*(n+1);q[n]+=v;for(int j=0;j<n;j++){q[j]+=v*p3[j];gp3[j]+=v*r[j];}}
 F gy3[C3*64],gp2[C2*64],gy2[C2*256],gp1[C1*256],gy1[C1*1024];unpool(gp3,C3,8,y3,i3,gy3);convb(p2,C2,8,3,w3,C3,gy3,g3,gp2);unpool(gp2,C2,16,y2,i2,gy2);convb(p1,C1,16,5,w2,C2,gy2,g2,gp1);unpool(gp1,C1,32,y1,i1,gy1);convb(x,2,32,5,w1,C1,gy1,g1,0);return 0;}
typedef struct{unsigned char*d;int*ix;int a,b;TH*t;}JOB;static void*work(void*v){JOB*j=v;for(int i=j->a;i<j->b;i++)run(j->d+(long)j->ix[i]*2049,W,j->t);return 0;}
static F gauss(){F u=(rand()+1.f)/(RAND_MAX+2.f),v=rand()/(F)RAND_MAX;return sqrtf(-2*logf(u))*cosf(6.2831853f*v);}
static unsigned char*rd(const char*f,int*n){FILE*p=fopen(f,"rb");fseek(p,0,2);long s=ftell(p);rewind(p);unsigned char*b=malloc(s);if(fread(b,1,s,p)!=s)exit(1);fclose(p);*n=s/2049;return b;}
int main(int c,char**v){int nt,n=0;unsigned char*te=rd(v[1],&nt),*tr=0;for(int i=4;i<c;i++){int m;unsigned char*b=rd(v[i],&m);tr=realloc(tr,(long)(n+m)*2049);memcpy(tr+(long)n*2049,b,(long)m*2049);free(b);n+=m;}
 int ep=atoi(v[3]);printf("%d train %d test %d weights\n",n,nt,NW);srand(7);F*p=W;int ls[5][3]={{C1,2*25,50},{C2,C1*25,C1*25},{C3,C2*9,C2*9},{H,C3*16,C3*16},{K,H,H*2}};for(int l=0;l<5;l++)for(int o=0;o<ls[l][0];o++){F s=sqrtf(2.f/ls[l][2]);for(int i=0;i<ls[l][1];i++)*p++=gauss()*s;*p++=0;}
 memcpy(E,W,sizeof W);int*ix=malloc(4L*n);for(int i=0;i<n;i++)ix[i]=i;static TH t[2];int B=64;long st=0,tot=(long)ep*(n/B);
 for(int e=0;e<ep;e++){for(int i=n-1;i>0;i--){int j=((long)rand()*RAND_MAX+rand())%(i+1);if(j<0)j+=i+1;int a=ix[i];ix[i]=ix[j];ix[j]=a;}double L=0;long ok=0,seen=0;
  for(int b=0;b+B<=n;b+=B){st++;pthread_t h[2];JOB j[2];for(int k=0;k<2;k++){memset(t[k].g,0,sizeof t[k].g);t[k].loss=0;t[k].ok=0;t[k].rs=st*2654435761u+k*77;j[k]=(JOB){tr,ix,b+k*B/2,b+(k+1)*B/2,t+k};pthread_create(h+k,0,work,j+k);}for(int k=0;k<2;k++){pthread_join(h[k],0);L+=t[k].loss;ok+=t[k].ok;}seen+=B;
   F lr=.0025f*(st<500?st/500.f:.5f*(1+cosf(3.14159f*st/tot)))+1e-6f,b1=1-powf(.9f,st),b2=1-powf(.999f,st);for(int i=0;i<NW;i++){F g=(t[0].g[i]+t[1].g[i])/B;M[i]=.9f*M[i]+.1f*g;V[i]=.999f*V[i]+.001f*g*g;W[i]-=lr*(M[i]/b1/(sqrtf(V[i]/b2)+1e-7f)+1e-4f*W[i]);E[i]+=.002f*(W[i]-E[i]);}}
  int good=0;for(int i=0;i<nt;i++)good+=run(te+(long)i*2049,E,0);printf("epoch %d loss %.3f train %.4f test %.4f\n",e+1,L/seen,(double)ok/seen,(double)good/nt);fflush(stdout);FILE*f=fopen(v[2],"wb");fwrite(E,sizeof E,1,f);fclose(f);}
}

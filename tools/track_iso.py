# Full circuit from Racing Kit track pieces, seen from a fixed 3/4 isometric camera, with cars lapping it.
import sys, math, random
import numpy as np, trimesh
from PIL import Image, ImageDraw
root, out, LAYOUT = sys.argv[1], sys.argv[2], sys.argv[3]
CARS = sys.argv[4].split(',')
R = root + '/Early access/Racing Kit/Models/GLB format/'
cache = {}
def load(path):
    if path in cache: return cache[path]
    sc = trimesh.load(path, force='scene'); V=[]; Cl=[]
    for node in sc.graph.nodes_geometry:
        T,g=sc.graph[node]; m=sc.geometry[g].copy(); m.apply_transform(T); vis=m.visual
        t=getattr(getattr(vis,'material',None),'baseColorTexture',None)
        if t is not None and getattr(vis,'uv',None) is not None:
            tex=np.asarray(t.convert('RGB')); uv=vis.uv[m.faces].mean(1); h,w,_=tex.shape
            col=tex[np.clip((1-uv[:,1]%1)*h,0,h-1).astype(int),np.clip((uv[:,0]%1)*w,0,w-1).astype(int)].astype(float)
        else: col=np.asarray(vis.to_color().face_colors)[:,:3].astype(float)
        V.append(m.vertices[m.faces]); Cl.append(col)
    cache[path]=(np.concatenate(V),np.concatenate(Cl)); return cache[path]
def xform(V, x, z, th, y=0.0, mirror=False, scale=1.0):
    V=V*scale
    if mirror: V=V*np.array([-1,1,1]); V=V[:,[0,2,1]]
    c,s=math.cos(th),math.sin(th)
    X=V[...,0]*c+V[...,2]*s; Z=-V[...,0]*s+V[...,2]*c
    return np.stack([X+x,V[...,1]+y,Z+z],-1)
# --- build the track with a turtle
pieces=[]; path=[]  # path: list of (x,z,heading) samples along the centreline
x=z=0.0; th=0.0
for p in LAYOUT:
    c,s=math.cos(th),math.sin(th)
    def world(lx,lz): return x+lx*c+lz*s, z-lx*s+lz*c
    if p=='S':
        V,C=load(R+'track-road-straight.glb'); pieces.append((xform(V,x,z,th),C))
        for u in np.linspace(0,1,8,endpoint=False): path.append((*world(0,4*u),th))
        nx,nz=world(0,4); th2=th
    else:
        sg=-1 if p=='A' else 1
        V,C=load(R+'track-road-corner-large.glb'); pieces.append((xform(V,x,z,th,mirror=(p=='B')),C))
        for u in np.linspace(0,1,10,endpoint=False):
            ph=u*math.pi/2; lx=sg*(4-4*math.cos(ph)); lz=4*math.sin(ph)
            path.append((*world(lx,lz),th+sg*ph))
        nx,nz=world(sg*4,4); th2=th+sg*math.pi/2
    x,z,th=nx,nz,th2
path=np.array(path)
seglen=np.r_[0,np.cumsum(np.hypot(np.diff(path[:,0]),np.diff(path[:,1])))]
total=seglen[-1]+math.hypot(path[0,0]-path[-1,0],path[0,1]-path[-1,1])
def at(d,lane):
    d%=total; i=np.searchsorted(seglen,d,side='right')-1; j=(i+1)%len(path)
    f=(d-seglen[i])/max(1e-6,(seglen[i+1] if i+1<len(seglen) else total)-seglen[i])
    px=path[i,0]+(path[j,0]-path[i,0])*f; pz=path[i,1]+(path[j,1]-path[i,1])*f
    h=path[i,2]; dh=(path[j,2]-h+math.pi)%(2*math.pi)-math.pi; h+=dh*f
    return px+lane*math.cos(h), pz-lane*math.sin(h), h
# --- scenery
random.seed(4); props=[]
lo=path[:,:2].min(0)-5; hi=path[:,:2].max(0)+5
def clear(px,pz,r):
    return np.min(np.hypot(path[:,0]-px,path[:,1]-pz))>r
for _ in range(400):
    px,pz=random.uniform(lo[0],hi[0]),random.uniform(lo[1],hi[1])
    if clear(px,pz,3.4) and len(props)<70:
        props.append((R+random.choice(['tree.glb','tree-tall.glb','tree.glb']),px,pz,random.uniform(0,6),1.0))
# grandstands and pit along the start straight (first piece runs along +z from origin)
for k in range(3):
    props.append((R+'grandstand-cover.glb',-4.2,2+4*k,math.pi/2,1.6))
for k in range(3):
    props.append((R+'pitstop-garage-open.glb',4.4,2+4*k,math.pi/2,1.6))
props.append((R+'overhead-arch-striped.glb',0,6,0,1.0))
props.append((R+'gantry-lights.glb',0,1,0,1.0))
for k in range(0,len(path),23):
    px,pz,h=path[k]; ox,oz=3.4*math.cos(h),-3.4*math.sin(h)
    for sgn in (1,-1):
        qx,qz=px+sgn*ox,pz+sgn*oz
        if clear(qx,qz,2.9): props.append((R+random.choice(['flag-green-tall.glb','flag-yellow-tall.glb','tent-open-square.glb','lights-high.glb','banners-green.glb']),qx,qz,h+(math.pi/2 if sgn>0 else -math.pi/2),1.0))
static=pieces+[(xform(load(p)[0],px,pz,r,scale=s),load(p)[1]) for p,px,pz,r,s in props if clear(px,pz,2.6) or 'tree' not in p]
# --- camera (orthographic 3/4 view)
yaw,el=math.radians(35),math.radians(38)
d=np.array([math.sin(yaw)*math.cos(el),math.sin(el),math.cos(yaw)*math.cos(el)])
cx=np.cross([0,1,0],d); cx/=np.linalg.norm(cx); cy=np.cross(d,cx)
L=np.array([0.5,0.9,0.3]); L/=np.linalg.norm(L)
W,H,SS=900,760,2
pts3=np.c_[path[:,0],np.zeros(len(path)),path[:,1]]
u=pts3@cx; v=pts3@cy; scale=min(W*SS/(u.max()-u.min()),H*SS/(v.max()-v.min()))*0.8
ou=(u.max()+u.min())/2; ov=(v.max()+v.min())/2+0.6
def draw(dr,V,C,sort_all=True):
    n=np.cross(V[:,1]-V[:,0],V[:,2]-V[:,0]); nl=np.linalg.norm(n,axis=1,keepdims=True); nl[nl==0]=1; n/=nl
    keep=(n@d)>0; shade=np.clip(0.62+0.45*(n@L),0.35,1.15)
    sx=W*SS/2+((V@cx)-ou)*scale; sy=H*SS/2-((V@cy)-ov)*scale; dep=(V@d).mean(1)
    for i in np.argsort(dep):
        if keep[i]:
            col=tuple(np.clip(C[i]*shade[i],0,255).astype(int)); dr.polygon(list(zip(sx[i],sy[i])),fill=col,outline=col)
bg=Image.new('RGB',(W*SS,H*SS),(88,160,84)); dr=ImageDraw.Draw(bg)
SV=np.concatenate([o[0] for o in static]); SC=np.concatenate([o[1] for o in static]); draw(dr,SV,SC)
# --- cars
random.seed(9)
cars=[]
for k,name in enumerate(CARS):
    cars.append(dict(m=load(root+'/'+name+'.glb'),d=-k*3.2,lane=(0.8 if k%2 else -0.8),v=0.32+random.uniform(-0.03,0.04)))
N=int(sys.argv[5]) if len(sys.argv)>5 else 90
frames=[]
for t in range(N):
    for c in cars: c['d']+=c['v']
    # simple overtaking: if close behind someone in the same lane, move to the other lane
    for a in cars:
        for b in cars:
            if a is not b and 0<(b['d']-a['d'])%total<2.6 and abs(a['lane']-b['lane'])<0.5: a['lane']=-b['lane']
    im=bg.copy(); dr=ImageDraw.Draw(im)
    objs=[]
    for c in cars:
        px,pz,h=at(c['d'],c['lane']); objs.append((xform(c['m'][0],px,pz,h,y=-0.7,scale=0.8),c['m'][1]))
    draw(dr,np.concatenate([o[0] for o in objs]),np.concatenate([o[1] for o in objs]))
    frames.append(im.resize((W,H),Image.LANCZOS))
pal=[f.quantize(colors=255,method=Image.MEDIANCUT) for f in frames]
pal[0].save(out,save_all=True,append_images=pal[1:],duration=60,loop=0)
frames[0].save(out.replace('.gif','.png'))

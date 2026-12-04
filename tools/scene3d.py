# Chase-camera race scene from low-poly GLB models (software renderer, painter's algorithm).
import sys, math
import numpy as np, trimesh
from PIL import Image, ImageDraw
root, out = sys.argv[1], sys.argv[2]
R = root + '/Early access/Racing Kit/Models/GLB format/'
C = root + '/3D assets/Car Kit/Models/GLB format/'
cache = {}
def load(path):
    if path in cache: return cache[path]
    sc = trimesh.load(path, force='scene'); V=[]; Cl=[]
    for node in sc.graph.nodes_geometry:
        T,g = sc.graph[node]; m = sc.geometry[g].copy(); m.apply_transform(T); vis=m.visual
        if hasattr(vis,'uv') and vis.uv is not None and getattr(vis.material,'baseColorTexture',None) is not None:
            tex=np.asarray(vis.material.baseColorTexture.convert('RGB')); uv=vis.uv[m.faces].mean(1); h,w,_=tex.shape
            col=tex[np.clip((1-uv[:,1]%1)*h,0,h-1).astype(int), np.clip((uv[:,0]%1)*w,0,w-1).astype(int)].astype(float)
        else:
            col=np.asarray(vis.to_color().face_colors)[:,:3].astype(float)
        V.append(m.vertices[m.faces]); Cl.append(col)
    cache[path]=(np.concatenate(V),np.concatenate(Cl)); return cache[path]
def place(path,x,z,rot=0.0,y=0.0):
    V,Cl=load(path); c,s=math.cos(rot),math.sin(rot)
    Rm=np.array([[c,0,s],[0,1,0],[-s,0,c]]); return V@Rm.T+np.array([x,y,z]), Cl
W,H,SS=300,520,2; BG=(150,200,235); GRASS=(96,170,90)
L=np.array([0.4,0.9,0.5]); L/=np.linalg.norm(L)
static=[]
for i in range(-6,26): static.append(place(R+'track-straight.glb',0,-4*i))
for i in range(0,26,3): static.append(place(R+'grandstand.glb',-3.2,-4*i,math.pi/2))
for i in range(1,26,2): static.append(place(R+'tree-tall.glb' if i%4==1 else R+'tree.glb',3.0,-4*i+1))
for i in range(0,26,5): static.append(place(R+'flag-green-tall.glb',2.4,-4*i-2))
static.append(place(R+'overhead-arch-striped.glb',0,-60))
static.append(place(R+'gantry-lights.glb',0,-20))
racers=[[C+'kart-oobi.glb',0.9,0.0,0.10],[C+'kart-oodi.glb',0.9,-3.0,0.075],[C+'kart-ooli.glb',-0.9,-7.0,0.08],[C+'kart-oopi.glb',-0.9,-14.0,0.07],[C+'kart-oozi.glb',0.9,-18.0,0.085]]
player=racers[0]; target=0.9
frames=[]
for t in range(120):
    for r in racers: r[2]-=r[3]
    ahead=[r for r in racers[1:] if abs(r[1]-player[1])<0.7 and 0<player[2]-r[2]<2.6]
    if ahead:
        other=-target
        if not [r for r in racers[1:] if abs(r[1]-other)<0.7 and -1.5<player[2]-r[2]<3]: target=other
        else: player[3]=max(ahead[0][3],player[3]-0.004)
    else: player[3]=min(0.10,player[3]+0.002)
    player[1]+=max(-0.06,min(0.06,target-player[1]))
    steer=(target-player[1])*-0.6
    objs=static+[place(r[0],r[1],r[2],math.pi+(steer if r is player else 0),0.3) for r in racers]
    V=np.concatenate([o[0] for o in objs]); Cl=np.concatenate([o[1] for o in objs])
    cam=np.array([player[1]*0.5,3.2,player[2]+5.2]); look=np.array([player[1]*0.5,0.6,player[2]-4])
    z=cam-look; z/=np.linalg.norm(z); x=np.cross([0,1,0],z); x/=np.linalg.norm(x); y=np.cross(z,x)
    P=V-cam; cx=P@x; cy=P@y; cz=-(P@z)
    n=np.cross(V[:,1]-V[:,0],V[:,2]-V[:,0]); nl=np.linalg.norm(n,axis=1,keepdims=True); nl[nl==0]=1; n/=nl
    keep=((n*(V.mean(1)-cam)).sum(1)<0)&(cz.min(1)>0.2)
    shade=np.clip(0.6+0.45*(n@L),0.35,1.15)
    f=1/math.tan(math.radians(50)/2); S=W*SS; HS=H*SS
    sx=S/2+cx/np.maximum(cz,1e-3)*f*S/2; sy=HS/2-cy/np.maximum(cz,1e-3)*f*S/2
    im=Image.new('RGB',(S,HS),BG); dr=ImageDraw.Draw(im)
    # horizon grass
    hz=HS/2-(-cam[1]*0+ ( (look-cam)@y )*0)
    gy=HS/2 + (cam[1]*0)  # approximate: fill lower area with grass below horizon line
    dirh=-(z); hor_y=HS/2 - (dirh@y)/max(1e-3,(dirh@-z))*f*S/2 if False else None
    far=cam+np.array([0,-cam[1],-400.0]); pf=far-cam; hy=HS/2-(pf@y)/(-(pf@z))*f*S/2
    dr.rectangle([0,hy,S,HS],fill=GRASS)
    order=np.argsort(-cz.mean(1))
    for i in order:
        if not keep[i]: continue
        col=tuple(np.clip(Cl[i]*shade[i],0,255).astype(int))
        dr.polygon(list(zip(sx[i],sy[i])),fill=col,outline=col)
    frames.append(im.resize((W,H),Image.LANCZOS))
pal=[fr.quantize(colors=255,method=Image.MEDIANCUT) for fr in frames]
pal[0].save(out,save_all=True,append_images=pal[1:],duration=50,loop=0)

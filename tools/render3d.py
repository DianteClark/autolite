# Software renderer: flat-shaded, painter's algorithm, colours sampled from the kit's texture.
import sys, math
import numpy as np, trimesh
from PIL import Image, ImageDraw
src, out = sys.argv[1], sys.argv[2]
names = sys.argv[3].split(','); cols = int(sys.argv[4]); N = int(sys.argv[5])
cell = int(sys.argv[6]) if len(sys.argv)>6 else 180
SS=3; BG=(40,42,54)
def load(name):
    sc = trimesh.load(f'{src}/{name}.glb', force='scene')
    V=[];C=[]
    for node in sc.graph.nodes_geometry:
        T,g = sc.graph[node]; m = sc.geometry[g].copy(); m.apply_transform(T)
        vis = m.visual
        if hasattr(vis,'uv') and vis.uv is not None and getattr(vis.material,'baseColorTexture',None) is not None:
            tex = np.asarray(vis.material.baseColorTexture.convert('RGB'))
            uv = vis.uv[m.faces].mean(1); h,w,_=tex.shape
            px = np.clip((uv[:,0]%1)*w,0,w-1).astype(int); py=np.clip((1-uv[:,1]%1)*h,0,h-1).astype(int)
            col = tex[py,px].astype(float)
        else:
            col = np.asarray(m.visual.to_color().face_colors)[:,:3].astype(float)
        V.append(m.vertices[m.faces]); C.append(col)
    V=np.concatenate(V); C=np.concatenate(C)
    lo,hi = V.reshape(-1,3).min(0), V.reshape(-1,3).max(0)
    return V-(lo+hi)/2, C, np.linalg.norm(hi-lo)
models=[load(n) for n in names]
L = np.array([0.5,0.9,0.6]); L/=np.linalg.norm(L)
def render(V,C,size,ang):
    R = np.array([[math.cos(ang),0,math.sin(ang)],[0,1,0],[-math.sin(ang),0,math.cos(ang)]])
    W = V@R.T
    n = np.cross(W[:,1]-W[:,0], W[:,2]-W[:,0]); nl=np.linalg.norm(n,axis=1,keepdims=True); nl[nl==0]=1; n/=nl
    shade = np.clip(0.55+0.5*(n@L),0.35,1.15)
    el=math.radians(28); d=size*1.6
    cam=np.array([0,d*math.sin(el),d*math.cos(el)]); z=cam/np.linalg.norm(cam)
    x=np.cross([0,1,0],z); x/=np.linalg.norm(x); y=np.cross(z,x)
    P=(W-cam); cx=P@x; cy=P@y; cz=-(P@z)
    view = (W.mean(1)-cam)
    keep = (n*view).sum(1) < 0
    f = 1/math.tan(math.radians(36)/2); S=cell*SS
    sx = S/2 + cx/cz*f*S/2; sy = S/2 - cy/cz*f*S/2
    depth = cz.mean(1)
    im = Image.new('RGB',(S,S),BG); dr=ImageDraw.Draw(im)
    for i in np.argsort(-depth):
        if not keep[i]: continue
        c = tuple(np.clip(C[i]*shade[i],0,255).astype(int))
        pts=list(zip(sx[i],sy[i])); dr.polygon(pts,fill=c,outline=c)
    return im.resize((cell,cell),Image.LANCZOS)
rows=math.ceil(len(names)/cols); frames=[]
for i in range(N):
    ang=2*math.pi*i/N
    canvas=Image.new('RGB',(cols*cell,rows*cell),BG)
    for k,(V,C,size) in enumerate(models):
        canvas.paste(render(V,C,size,ang),((k%cols)*cell,(k//cols)*cell))
    frames.append(canvas)
pal=[f.quantize(colors=255,method=Image.MEDIANCUT) for f in frames]
pal[0].save(out,save_all=True,append_images=pal[1:],duration=70,loop=0)

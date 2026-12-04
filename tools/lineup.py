# Isometric (orthographic 3/4) lineup of vehicle models at a shared scale, grouped by kit.
import sys, math, glob, os
import numpy as np, trimesh
from PIL import Image, ImageDraw, ImageFont
root, out = sys.argv[1], sys.argv[2]
def load(path):
    sc=trimesh.load(path,force='scene'); V=[];C=[]
    for node in sc.graph.nodes_geometry:
        T,g=sc.graph[node]; m=sc.geometry[g].copy(); m.apply_transform(T); vis=m.visual
        t=getattr(getattr(vis,'material',None),'baseColorTexture',None)
        if t is not None and getattr(vis,'uv',None) is not None:
            tex=np.asarray(t.convert('RGB')); uv=vis.uv[m.faces].mean(1); h,w,_=tex.shape
            col=tex[np.clip((1-uv[:,1]%1)*h,0,h-1).astype(int),np.clip((uv[:,0]%1)*w,0,w-1).astype(int)].astype(float)
        else:
            mat=getattr(vis,'material',None)
            if mat is not None and getattr(mat,'baseColorFactor',None) is not None and getattr(vis,'kind',None)!='face':
                col=np.tile(np.asarray(mat.baseColorFactor[:3],float)*(255 if max(mat.baseColorFactor[:3])<=1 else 1),(len(m.faces),1))
            else: col=np.asarray(vis.to_color().face_colors)[:,:3].astype(float)
        V.append(m.vertices[m.faces]); C.append(col)
    V=np.concatenate(V); lo,hi=V.reshape(-1,3).min(0),V.reshape(-1,3).max(0)
    V=V-np.array([(lo[0]+hi[0])/2,lo[1],(lo[2]+hi[2])/2])
    return V,np.concatenate(C)
L=np.array([0.5,0.9,0.4]); L/=np.linalg.norm(L)
def render(V,C,cell,scale,rot):
    c,s=math.cos(rot),math.sin(rot); V=V@np.array([[c,0,s],[0,1,0],[-s,0,c]]).T*scale
    n=np.cross(V[:,1]-V[:,0],V[:,2]-V[:,0]); nl=np.linalg.norm(n,axis=1,keepdims=True); nl[nl==0]=1; n/=nl
    yaw,el=math.radians(45),math.radians(32)
    d=np.array([math.sin(yaw)*math.cos(el),math.sin(el),math.cos(yaw)*math.cos(el)])  # toward camera
    x=np.cross([0,1,0],d); x/=np.linalg.norm(x); y=np.cross(d,x)
    keep=(n@d)>0; shade=np.clip(0.6+0.45*(n@L),0.35,1.15)
    SS=3; S=cell*SS; sx=S/2+(V@x)*SS; sy=S*0.62-(V@y)*SS; dep=(V@d).mean(1)
    im=Image.new('RGBA',(S,S),(0,0,0,0)); dr=ImageDraw.Draw(im)
    for i in np.argsort(dep):
        if keep[i]:
            col=tuple(np.clip(C[i]*shade[i],0,255).astype(int)); dr.polygon(list(zip(sx[i],sy[i])),fill=col,outline=col)
    return im.resize((cell,cell),Image.LANCZOS)
# groups: (title, kit scale, rotation fix, [paths])
G=lambda p: sorted(glob.glob(os.path.join(root,p),recursive=True))
CK='3D assets/Car Kit/Models/GLB format/'
groups=[
 ('Car Kit',1.0,0,[root+'/'+CK+n+'.glb' for n in ['race','race-future','sedan-sports','hatchback-sports','sedan','suv','suv-luxury','taxi','police','van','truck','truck-flat','delivery','delivery-flat','ambulance','firetruck','garbage-truck','tractor','tractor-police','tractor-shovel']]),
 ('Racing Kit (new)',2.3,0,G('Early access/Racing Kit/Models/GLB format/racer-*.glb')+G('Early access/Racing Kit/Models/GLB format/truck-*.glb')),
 ('Toy Car Kit',2.9,0,G('3D assets/Toy Car Kit/Models/GLB format/vehicle-*.glb')),
 ('Prototype / Mini Skate',1.9,math.pi/2,G('3D assets/Prototype Kit/**/vehicle*.glb')+G('3D assets/Mini Skate/**/vehicle.glb')),
 ('Retro Urban Kit',1.6,0,G('3D assets/Retro Urban Kit/**/truck*.glb')),
 ('Racing Kit (old)',1.9,0,G('3D assets/Racing Kit/**/raceCar*.glb')),
]
cell=170; cols=7; PX=26  # px per metre at Car Kit scale
font=ImageFont.load_default(size=13); big=ImageFont.load_default(size=20)
rows=sum(math.ceil(len(g[3])/cols) for g in groups)
H=rows*(cell+18)+len(groups)*40+20; W=cols*cell+20
sheet=Image.new('RGB',(W,H),(30,32,42)); dr=ImageDraw.Draw(sheet); yy=10
for title,ks,rot,paths in groups:
    dr.text((14,yy+8),f'{title}  ({len(paths)})',font=big,fill=(245,197,66)); yy+=40
    for k,p in enumerate(paths):
        V,C=load(p); im=render(V,C,cell,PX*ks,rot+math.pi)
        x=10+(k%cols)*cell; y=yy+(k//cols)*(cell+18)
        sheet.paste(im,(x,y),im); name=os.path.basename(p)[:-4]
        dr.text((x+cell/2,y+cell+2),name,font=font,fill=(200,204,216),anchor='mt')
    yy+=math.ceil(len(paths)/cols)*(cell+18)
sheet.save(out)

import sys, colorsys, math, random, os
from PIL import Image, ImageDraw
root, out = sys.argv[1], sys.argv[2]; os.makedirs(out+'/assets',exist_ok=True)
BG=(40,42,54,255)
def hue_shift(im, deg, sat=1.0, only=None):
    im=im.convert('RGBA'); px=im.load()
    for y in range(im.height):
        for x in range(im.width):
            r,g,b,a=px[x,y]
            if a==0: continue
            h,s,v=colorsys.rgb_to_hsv(r/255,g/255,b/255)
            if s<0.25: continue
            if only and not (only[0]<=h*360<=only[1]): continue
            h=(h+deg/360)%1; s=min(1,s*sat)
            r,g,b=colorsys.hsv_to_rgb(h,s,v); px[x,y]=(int(r*255),int(g*255),int(b*255),a)
    return im
def strip(path,w,h,row=0):
    im=Image.open(path).convert('RGBA'); return [im.crop((x,row*h,x+w,row*h+h)) for x in range(0,im.width,w)]
C=f'{root}/Cars'; P=f'{root}/Player sprite icons'
bodies={'red':strip(f'{C}/Player_red (16 x 16).png',16,16),'blue':strip(f'{C}/Player_blue (16 x 16).png',16,16),
 'yellow':strip(f'{C}/Player_yellow (16 x 16).png',16,16),'green':strip(f'{C}/Player_green (16 x 16).png',16,16),
 'police':strip(f'{C}/Police (16 x 16).png',16,16)}
SHIFTS=[0,60,120,180,240,300]
def grid_gif(seqs,cols,cell,pad,name,dur,S=5):
    n=max(len(s) for s in seqs); rows=math.ceil(len(seqs)/cols)
    W=cols*(cell+pad)+pad; H=rows*(cell+pad)+pad; fr=[]
    for i in range(n):
        c=Image.new('RGBA',(W,H),BG)
        for k,s in enumerate(seqs):
            f=s[i%len(s)]; c.alpha_composite(f,(pad+(k%cols)*(cell+pad)+(cell-f.width)//2,pad+(k//cols)*(cell+pad)+(cell-f.height)//2))
        fr.append(c.resize((W*S,H*S),Image.NEAREST).convert('RGB'))
    fr[0].save(f'{out}/{name}',save_all=True,append_images=fr[1:],duration=dur,loop=0)
# 1. car recolours: rows = body, cols = hue shift (police: only shift its accent lights, it has little colour)
seqs=[]
for name,fr in bodies.items():
    for d in SHIFTS: seqs.append([hue_shift(f,d) for f in fr])
grid_gif(seqs,6,18,4,'Recoloured_cars.gif',120)
# 2. driver recolours: rows = driver; col 0 original, cols 1-3 helmet-only swaps, cols 4-5 whole-body swaps
dnames=['Lemon','Carrot','Cherry','Slime','Cop']; seqs=[]
for n in dnames:
    fr=strip(f'{P}/{n} (32 x 32).png',32,32)
    seqs.append(fr)
    for d in (100,160,250): seqs.append([hue_shift(f,d,only=(180,260)) for f in fr])  # blue helmet only
    for d in (120,220): seqs.append([hue_shift(f,d) for f in fr])
grid_gif(seqs,6,32,4,'Recoloured_drivers.gif',220,S=4)
# assets for mockups
for name,fr in bodies.items():
    for d in SHIFTS: hue_shift(fr[0],d).save(f'{out}/assets/car_{name}_{d}.png')
for n in dnames:
    fr=strip(f'{P}/{n} (32 x 32).png',32,32); fr[0].save(f'{out}/assets/driver_{n.lower()}.png')
    hue_shift(fr[0],160,only=(180,260)).save(f'{out}/assets/driver_{n.lower()}_alt.png')

import sys
from PIL import Image
root=sys.argv[1]; out=sys.argv[2]
S=6; BG=(40,42,54,255)
def frames(path,w,h):
    im=Image.open(path).convert('RGBA')
    return [[im.crop((x,y,x+w,y+h)) for x in range(0,im.width,w)] for y in range(0,im.height,h)]
def save(seqs,cols,cell,pad,name,dur):
    n=max(len(s) for s in seqs); rows=(len(seqs)+cols-1)//cols
    W=cols*(cell+pad)+pad; H=rows*(cell+pad)+pad
    out_frames=[]
    for i in range(n):
        c=Image.new('RGBA',(W,H),BG)
        for k,s in enumerate(seqs):
            f=s[i%len(s)]
            x=pad+(k%cols)*(cell+pad)+(cell-f.width)//2; y=pad+(k//cols)*(cell+pad)+(cell-f.height)//2
            c.alpha_composite(f,(x,y))
        out_frames.append(c.resize((W*S,H*S),Image.NEAREST).convert('RGB'))
    out_frames[0].save(f'{out}/{name}',save_all=True,append_images=out_frames[1:],duration=dur,loop=0)
C=f'{root}/Cars'
seqs=[frames(f'{C}/Player_{c} (16 x 16).png',16,16)[0] for c in ['red','blue','yellow','green']]
seqs.append(frames(f'{C}/Police (16 x 16).png',16,16)[0])
npc=frames(f'{C}/NPC_cars (16 x 16).png',16,16)
# NPC rows have 4 directions; double each so they turn at the same pace as the 8-frame cars
seqs+=[[f for f in r for _ in (0,1)] for r in npc]
save(seqs,5,18,4,'All_cars_spinning.gif',120)
I=f'{root}/Player sprite icons'
seqs=[frames(f'{I}/{n} (32 x 32).png',32,32)[0] for n in ['Lemon','Carrot','Cherry','Slime','Cop']]
save(seqs,5,32,4,'Driver_icons.gif',200)

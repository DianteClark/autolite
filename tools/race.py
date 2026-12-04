import sys, colorsys
from PIL import Image
root,out=sys.argv[1],sys.argv[2]
def hue(im,deg):
    im=im.copy(); px=im.load()
    for y in range(im.height):
        for x in range(im.width):
            r,g,b,a=px[x,y]
            if a==0: continue
            h,s,v=colorsys.rgb_to_hsv(r/255,g/255,b/255)
            if s<0.25: continue
            r,g,b=colorsys.hsv_to_rgb((h+deg/360)%1,s,v); px[x,y]=(int(r*255),int(g*255),int(b*255),a)
    return im
C=f'{root}/Cars'
car=lambda f,i=0: Image.open(f'{C}/{f} (16 x 16).png').convert('RGBA').crop((i*16,0,i*16+16,16))
road=Image.open(f'{root}/Levels/Summer_road (64 x 64).png').convert('RGBA')
player=car('Player_red'); rival=hue(car('Player_blue'),250); rival2=hue(car('Player_yellow'),200)
npc=Image.open(f'{C}/NPC_cars (16 x 16).png').convert('RGBA'); van=npc.crop((0,0,16,16)); compact=npc.crop((0,16,16,32))
W,H=64,112; L,R=11,34  # lane x positions (car left edge)
S=5; frames=[]
# world: y increases upward. entities: [x, y, speed, sprite]
P=[R,0,2.0]; ents=[[R,26,1.5,rival],[L,95,0.7,van],[R,150,1.25,rival2],[L,210,0.8,compact]]
target=R
for t in range(170):
    for e in ents: e[1]+=e[2]
    P[1]+=P[2]
    # simple overtake AI: if a car is just ahead in our lane, switch lanes if the other is clear
    ahead=[e for e in ents if abs(e[0]-P[0])<10 and 0<e[1]-P[1]<24]
    if ahead:
        other=L if target==R else R
        if not [e for e in ents if abs(e[0]-other)<10 and -18<e[1]-P[1]<30]: target=other
        else: P[2]=max(ahead[0][2],P[2]-0.1)
    else: P[2]=min(2.0,P[2]+0.05)
    P[0]+= max(-1.5,min(1.5,target-P[0]))
    for e in ents:  # recycle cars that fall far behind
        if e[1]-P[1]<-60: e[1]=P[1]+130
    cam=P[1]-20  # player drawn 20px above bottom... screen y = H - (wy-cam) - 16 - 8
    fr=Image.new('RGBA',(W,H))
    off=int(cam)%64
    for ty in range(-1,H//64+2): fr.alpha_composite(road,(0,ty*64+off-64+0) if ty*64+off-64>-64 else (0,ty*64+off-64))
    def draw(sp,x,y):
        sy=int(H-(y-cam)-28); 
        if -16<sy<H: fr.alpha_composite(sp,(int(x),sy))
    for e in ents: draw(e[3],e[0],e[1])
    draw(player,P[0],P[1])
    frames.append(fr.resize((W*S,H*S),Image.NEAREST).convert('RGB'))
frames[0].save(f'{out}/Race_preview.gif',save_all=True,append_images=frames[1:],duration=50,loop=0)

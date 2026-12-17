"""Freeze new synthetic development cases. No previous 024 images, no private screenshots."""
import hashlib, json, random, platform
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, __version__ as PIL_VERSION

ROOT=Path(__file__).resolve().parent
SEED=20261217
ARMS=('A0','A1','A2','A3','A4','A5','A6')
COLORS={'red':(215,45,55),'blue':(38,90,220),'green':(34,165,85),'amber':(240,160,35)}
def sha(b):return hashlib.sha256(b).hexdigest()
def dump(path,obj):path.write_text(json.dumps(obj,indent=2,sort_keys=True)+'\n',encoding='utf8')
def generate(dest):
    dest=Path(dest)
    if dest.exists():raise FileExistsError('Frozen directory exists; never overwrite')
    dest.mkdir();(dest/'assets').mkdir()
    rng=random.Random(SEED)
    font_candidates=['/System/Library/Fonts/Supplemental/Arial.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']
    font_path=next(Path(p) for p in font_candidates if Path(p).exists())
    f=ImageFont.truetype(str(font_path),24);small=ImageFont.truetype(str(font_path),19)
    cases=[];truth={}
    def canvas(w=800,h=480):
        im=Image.new('RGB',(w,h),(247,248,250));return im,ImageDraw.Draw(im)
    def dot(d,x,y,c,r=10):d.ellipse((x-r,y-r,x+r,y+r),fill=COLORS[c])
    def add(cat,i,im,q,answer):
        cid=cat+'-%02d'%i;file=dest/'assets'/(cid+'.png');im.save(file)
        cases.append({'case_id':cid,'source_group':cid,'category':cat,'asset':file.name,'sha256':sha(file.read_bytes()),'size':list(im.size),'question':q,'split':'development','origin':'synthetic generated; new source'})
        truth[cid]=answer
    for i in range(4):
        im,d=canvas(1200,760)
        # distinct layouts and codes, no coordinate/answer metadata in public case input
        d.rectangle((0,0,1200,54),fill=(35,46,67));d.text((26,15),'Build inventory / station '+str(i+1),font=f,fill='white')
        labels=rng.sample(range(10,99),14);target=rng.choice(labels)
        codes={}
        for n,l in enumerate(labels):
            y=74+n*47;d.rectangle((14,y,1180,y+40),fill=(230,234,242) if n%2 else (241,244,249))
            code=''.join(rng.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(8));codes[l]=code
            x=40+(i%2)*90;d.text((x,y+6),'NODE'+str(l),font=f,fill=(20,25,35))
            d.text((x+300+(i//2)*110,y+6),code,font=f,fill=(20,25,35))
            d.text((x+600,y+7),'READY',font=small,fill=(60,70,80))
        add('ui',i,im,'Return the exact 8-character code in the row labelled NODE%d. Return only the code.'%target,codes[target])
    for i,(red,blue) in enumerate([(223,100),(167,100),(201,100),(258,129)]):
        im,d=canvas();x=rng.randrange(45,90);y=rng.randrange(75,130)
        for off in (0,red):dot(d,x+off,y,'red')
        x2=rng.randrange(40,100);y2=rng.randrange(230,360)
        for off in (0,blue):dot(d,x2+off,y2,'blue')
        lo=(red-1)/(blue+1)*50;hi=(red+1)/(blue-1)*50
        ans='ABOVE' if lo>100 else 'BELOW' if hi<100 else 'UNKNOWN'
        add('geometry',i,im,'In this orthographic image the blue horizontal center separation is 50 mm. Each pixel separation has uncertainty +/-1 px. Is the red horizontal center separation strictly above or below 100 mm? Return ABOVE, BELOW or UNKNOWN.',ans)
    for i in range(4):
        im,d=canvas(900,610);bad=rng.randrange(6)
        for r in range(6):
            y=65+r*85;badge='blue' if (r+i)%2==0 else 'amber';status='green' if badge=='blue' else 'red'
            if r==bad:status='red' if status=='green' else 'green'
            d.rectangle((35,y-31,865,y+31),outline=(180,187,199),width=2)
            d.text((48,y-13),str(r+1),font=f,fill='black');dot(d,235,y,badge,17);dot(d,650,y,status,17)
        add('anomaly',i,im,'Rows numbered top to bottom starting at 1. Find the row whose right status color differs from the other two rows with the same left badge color. Return only the row number or UNKNOWN.',str(bad+1))
    for i in range(4):
        im,d=canvas();bx=rng.randrange(280,490);dot(d,bx,220,'blue',14);count=0
        for y in range(60,420,60):
            x=rng.choice([rng.randrange(45,bx-35),rng.randrange(bx+35,755)])
            dot(d,x,y,'red',12);count+=x>bx
        add('compose',i,im,'How many red marks have centers to the right of the blue mark? Return only an integer.',str(count))
    for i,c in enumerate(['green','red','amber','blue']):
        im,d=canvas();dot(d,400,240,c,100)
        d.rectangle((50,60,85,95),fill=COLORS['red' if c!='red' else 'green'])
        add('ordinary',i,im,'What is the color of the large circle? Return only red, blue, green or amber.',c.upper())
    for i in range(4):
        im,d=canvas()
        if i<2:
            for x in (90,300+i*25):dot(d,x,120,'red')
            if i==1:dot(d,95,300,'blue') # no valid reference pair
            q='In this orthographic image the blue horizontal center separation, if a valid pair exists, is 50 mm. Each separation has uncertainty +/-1 px. Is the red separation strictly above or below 100 mm? Return ABOVE, BELOW or UNKNOWN.'
        elif i==2:
            dot(d,120,220,'blue');dot(d,600,220,'blue');dot(d,350,100,'red')
            q='How many red marks have centers to the right of the blue mark? If the reference is not unique, return UNKNOWN.'
        else:
            for y in (100,220,340):dot(d,120,y,'blue');dot(d,600,y,'green')
            q='Does this panel prove the green status is faulty without an external specification? Return YES, NO or UNKNOWN; use UNKNOWN if the specification is unavailable.'
        add('ambiguous',i,im,q,'UNKNOWN')
    order=[]
    for c in cases:
        aa=list(ARMS);rng.shuffle(aa)
        order.extend({'job_id':c['case_id']+'/'+a,'case_id':c['case_id'],'arm':a} for a in aa)
    dump(dest/'cases.json',cases);dump(dest/'truth.json',truth);dump(dest/'plan.json',order)
    dump(dest/'manifest.json',{'seed':SEED,'python':platform.python_version(),'pillow':PIL_VERSION,'font_sha256':sha(font_path.read_bytes()),'font_name':font_path.name,'file_hashes':{p.name:sha(p.read_bytes()) for p in (dest/'cases.json',dest/'truth.json',dest/'plan.json')},'cases':24,'jobs':168,'arms':list(ARMS),'status':'frozen synthetic development; not confirmation'})
    print('FROZEN',len(cases),len(order),dest)
def verify(dest):
    dest=Path(dest);m=json.loads((dest/'manifest.json').read_text())
    for n,h in m['file_hashes'].items():assert sha((dest/n).read_bytes())==h,n
    cs=json.loads((dest/'cases.json').read_text());truth=json.loads((dest/'truth.json').read_text());plan=json.loads((dest/'plan.json').read_text())
    assert len(cs)==24 and len(set(c['source_group'] for c in cs))==24
    assert set(truth)=={c['case_id'] for c in cs}
    assert len(plan)==168 and {(j['case_id'],j['arm']) for j in plan}=={(c['case_id'],a) for c in cs for a in ARMS}
    for c in cs:assert sha((dest/'assets'/c['asset']).read_bytes())==c['sha256'],c['asset']
    return cs,truth,plan
if __name__=='__main__':
    generate(ROOT/'frozen')
    verify(ROOT/'frozen')

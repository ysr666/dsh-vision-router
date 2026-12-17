"""Question-only routing. No case IDs, expected answers or target coordinates."""
import collections, math, re, time
from evidence import canonical

def node(nid,op,inputs=(),**params):return {'id':nid,'op':op,'inputs':list(inputs),'params':params}
def program(nodes,out):return {'nodes':nodes,'outputs':list(out)}
def make_plan(kind,q):
    if kind=='ui':
        m=re.search(r'\bNODE\d+\b',q,re.I)
        if not m:return None
        return program([node('words','ocr'),node('anchor','match',['words'],text=m.group().upper()),node('row','crop_row',['anchor'],pad=7)],['row'])
    if kind=='geometry':
        if not all(x in q.lower() for x in ('50 mm','100 mm','+/-1 px','blue','red','horizontal')):return None
        return program([node('red','components',color='red'),node('blue','components',color='blue'),node('r','span',['red'],axis='x'),node('b','span',['blue'],axis='x'),node('interval','ratio_interval',['r','b'],reference_mm=50,uncertainty_px=1)],['interval'])
    if kind=='compose':
        if not all(x in q.lower() for x in ('red','blue','right','center')):return None
        return program([node('red','components',color='red'),node('blue','components',color='blue'),node('count','relative_right',['red','blue'])],['count'])
    if kind=='anomaly':
        if not all(x in q.lower() for x in ('row','badge','status','other two','top to bottom')):return None
        return program([node(c,'components',color=c) for c in ('blue','amber','green','red')]+[node('peers','peer',['blue','amber','green','red'])],['peers'])
    return None
def deterministic(q):
    t=q.lower()
    if 'exact 8-character code' in t and 'row labelled' in t:kind='ui'
    elif 'orthographic' in t and 'separation' in t:kind='geometry'
    elif 'right of the blue' in t and 'how many' in t:kind='compose'
    elif 'other two rows' in t and 'badge' in t:kind='anomaly'
    elif 'color of the large circle' in t:kind='native'
    else:kind='fallback'
    p=make_plan(kind,q)
    return {'route':kind if p or kind=='native' else 'fallback','plan':p}
# Independent text-only training examples, deliberately no frozen case wording.
TRAIN={
 'ui':['locate NODE45 and read its identifier','find the code next to NODE63','extract a build code in the row containing NODE12','read the exact identifier from a table row'],
 'geometry':['measure the red span against a 50 mm blue calibration reference','orthographic distance in mm with pixel uncertainty','compare physical separation with threshold using a reference scale','calculate length from horizontal red and blue dots'],
 'compose':['count red centers to the right of a blue point','number of red objects beyond the blue reference','which red points are on the right hand side of blue','count relative positions of colored marks'],
 'anomaly':['find status outlier among rows with matching badge','identify a different status in a repeated panel','compare like badge colors and their status indicators','locate the row that differs from peers'],
 'native':['name the large circle color','what shape is pictured','describe the scene','identify the main color of this object'],
 'fallback':['is this a confirmed fault without a rule','interpret a complex diagram and explain','compare ambiguous references and unknown specifications','what does this image imply about an unavailable document']}
def features(q):
    s=' '.join(re.findall('[a-z]+',q.lower()))
    return collections.Counter(s[i:i+3] for i in range(max(0,len(s)-2)))
def cosine(a,b):
    n=math.sqrt(sum(v*v for v in a.values())*sum(v*v for v in b.values()))
    return sum(v*b.get(k,0) for k,v in a.items())/n if n else 0
class Learned:
    def __init__(self):
        t=time.perf_counter();self.centroids={}
        for k,qs in TRAIN.items():
            c=collections.Counter()
            for q in qs:c.update(features(q))
            self.centroids[k]=c
        self.train_ms=(time.perf_counter()-t)*1000
    def route(self,q):
        ranked=sorted(((cosine(features(q),c),k) for k,c in self.centroids.items()),reverse=True)
        score,k=ranked[0];margin=score-ranked[1][0];p=make_plan(k,q)
        # provisional thresholds frozen before any live run; not calibrated on real-world data
        if score<.20 or margin<.025 or (not p and k!='native'):k='fallback';p=None
        return {'route':k,'plan':p,'score':score,'margin':margin}

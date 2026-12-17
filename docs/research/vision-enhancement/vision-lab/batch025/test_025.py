import copy,json,tempfile,unittest
from pathlib import Path
from fixtures import ROOT,verify
from evidence import Runtime,InvalidPlan,digest
from routing import deterministic,Learned,node,program
from benchmark import score,MockBackend,Ledger,Experiment
from evaluate import dominance,evaluate,bootstrap
class Tests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):cls.cases,cls.truth,cls.plan=verify(ROOT/'frozen')
 def rt(self,cat,i=0,scope='test',cache=None):
    c=next(c for c in self.cases if c['case_id']==cat+'-%02d'%i)
    return Runtime((ROOT/'frozen/assets'/c['asset']).read_bytes(),scope,cache),c
 def test_frozen(self):self.assertEqual(len(self.plan),168)
 def test_geometry_and_ambiguity(self):
    for cat,ids in [('geometry',range(4)),('ambiguous',range(2))]:
     for i in ids:
      r,c=self.rt(cat,i);p=deterministic(c['question'])['plan'];self.assertIsNotNone(p)
      v=r.execute(p)[0]['value']['mm'];a='UNKNOWN' if v is None else 'ABOVE' if v[0]>100 else 'BELOW' if v[1]<100 else 'UNKNOWN'
      self.assertEqual(a,self.truth[c['case_id']])
 def test_composition(self):
    for i in range(4):
     r,c=self.rt('compose',i);self.assertEqual(str(r.execute(deterministic(c['question'])['plan'])[0]['value']['count']),self.truth[c['case_id']])
    r,c=self.rt('ambiguous',2);self.assertIsNone(r.execute(deterministic(c['question'])['plan'])[0]['value']['count'])
 def test_peers(self):
    for i in range(4):
     r,c=self.rt('anomaly',i);v=r.execute(deterministic(c['question'])['plan'])[0]['value'];self.assertEqual(v['review'],[int(self.truth[c['case_id']])]);self.assertFalse(v['uncertain'])
 def test_ocr_crop(self):
    for i in range(4):
     r,c=self.rt('ui',i);p=deterministic(c['question'])['plan'];v=r.execute(p,full=True)
     self.assertIsNotNone(v[-1]['value']['bbox'],c['case_id']);self.assertEqual(len(r.images),1);self.assertEqual(v[-1]['source_sha256'],r.hash)
 def test_ocr_collision(self):
    r,c=self.rt('ui')
    w=[{'text':'NODE58','bbox':[1,2,10,20],'confidence':90},{'text':'NODES8','bbox':[1,30,10,50],'confidence':81}]
    matches=r._op('match',{'text':'NODE58'},[w])
    self.assertEqual(len(matches['matches']),2)
    self.assertIsNone(r._op('crop_row',{'pad':7},[matches])['bbox'])
 def test_scope_and_invalidation(self):
    cache={};r,c=self.rt('geometry',0,'same',cache);p=deterministic(c['question'])['plan'];a=r.execute(p)
    q,_=self.rt('geometry',0,'same',cache);self.assertEqual(a,q.execute(p));self.assertEqual(q.hits,5)
    q,_=self.rt('geometry',0,'other',cache);q.execute(p);self.assertEqual(q.hits,0)
    q,_=self.rt('geometry',1,'same',cache);q.execute(p);self.assertEqual(q.hits,0)
 def test_lazy_and_reduction(self):
    r,c=self.rt('geometry');p=deterministic(c['question'])['plan'];p['nodes'].append(node('unused','components',color='green'))
    v=r.execute(p);self.assertEqual(len(r.trace),5);self.assertEqual(len(v),1)
    r,c=self.rt('geometry');self.assertEqual(len(r.execute(p,True)),5)
 def test_reject_bad_plans(self):
    r,c=self.rt('geometry');p=deterministic(c['question'])['plan']
    for change in ('shell','wrong_type','forward','extra','cycle','duplicate'):
     q=copy.deepcopy(p)
     if change=='shell':q['nodes'][0]['op']='shell'
     if change=='wrong_type':q['nodes'][-1]['inputs']=['red','blue']
     if change=='forward':q['nodes'][0]['inputs']=['interval']
     if change=='extra':q['nodes'][0]['params']['path']='/etc/passwd'
     if change=='cycle':q['nodes'][-1]['inputs']=['interval','b']
     if change=='duplicate':q['nodes'][1]['id']='red'
     with self.assertRaises(InvalidPlan):r.execute(q)
 def test_routing_and_strict(self):
    self.assertIsNone(deterministic('what is shown?')['plan'])
    self.assertEqual(deterministic('what is shown?')['route'],'fallback')
    self.assertFalse(score('answer: ABOVE','ABOVE','geometry')['valid'])
    self.assertTrue(score('ABOVE','ABOVE','geometry')['correct'])
    self.assertIsNone(Learned().route('arbitrary unrecognized task')['plan'])
 def test_dominance(self):
    a={'accuracy':1,'mean_tokens':20,'mean_end_to_end_ms':100}
    b={'accuracy':1,'mean_tokens':30,'mean_end_to_end_ms':90}
    self.assertTrue(dominance(a,b,['mean_tokens']));self.assertFalse(dominance(a,b,['mean_tokens','mean_end_to_end_ms']));self.assertFalse(dominance(a,a,['mean_tokens']))
    self.assertIsNone(bootstrap([('a',0,1)]))
 def test_mock_no_truth_or_usage(self):
    r,c=self.rt('geometry');j={'job_id':'test/A5','arm':'A5'}
    with tempfile.TemporaryDirectory() as t:
     ex=Experiment(MockBackend(),Ledger(Path(t),'mock',3));ans,rt,route,ev,imgs=ex.run(j,r.source,c['question'])
     self.assertEqual(ans['answer'],'MOCK_NOT_SCORED');self.assertIsNone(ans['usage']);self.assertEqual(ex.ledger.count,1)
if __name__=='__main__':unittest.main()

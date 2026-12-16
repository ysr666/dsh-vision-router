import unittest, pathlib, math
from pareto_024 import dominates, analyze, render
R=pathlib.Path(__file__).resolve().parent
class TestPareto(unittest.TestCase):
 def test_dominance_strict(self):
  a={'accuracy':.8,'mean_tokens':100,'mean_wall_ms':200}
  b={'accuracy':.8,'mean_tokens':101,'mean_wall_ms':200}
  self.assertTrue(dominates(a,b,['mean_tokens']))
  self.assertFalse(dominates(b,a,['mean_tokens']))
  self.assertFalse(dominates(a,a,['mean_tokens']))
 def test_tradeoff(self):
  a={'accuracy':.9,'mean_tokens':120,'mean_wall_ms':100}
  b={'accuracy':.8,'mean_tokens':100,'mean_wall_ms':200}
  self.assertFalse(dominates(a,b,['mean_tokens']))
  self.assertFalse(dominates(b,a,['mean_tokens']))
 def test_latency_extra_dimension(self):
  a={'accuracy':.9,'mean_tokens':100,'mean_wall_ms':300}
  b={'accuracy':.8,'mean_tokens':110,'mean_wall_ms':200}
  self.assertTrue(dominates(a,b,['mean_tokens']))
  self.assertFalse(dominates(a,b,['mean_tokens','mean_wall_ms']))
 def test_original_frozen(self):
  d=analyze(R/'dsh024-pilot-7xq2_oal',R.parent/'VisionLab-LocalTest/plan.json')
  self.assertEqual((d['jobs_finished'],d['groups_complete'],d['attempts'],d['failed_attempts'],d['known_total_tokens']),(79,10,83,2,174044))
  s={s['slice']:s for s in d['slices']}
  m={x['arm']:x for x in s['015_metrology']['points']}
  self.assertAlmostEqual(m['measurement']['token_delta_pct'],(6087/43622-1)*100)
  self.assertAlmostEqual(m['measurement']['accuracy_delta_pp'],100/6)
  self.assertTrue(m['measurement']['pareto_accuracy_tokens'])
  self.assertFalse(m['native']['pareto_accuracy_tokens'])
  a={p['arm']:p for p in s['001_prompt']['points']}
  self.assertTrue(a['baseline']['pareto_accuracy_tokens'])
  self.assertTrue(a['measurement_ledger']['pareto_accuracy_tokens'])
  self.assertFalse(a['ruler']['pareto_accuracy_tokens'])
  self.assertEqual(a['ruler']['failed_attempts'],1)
  self.assertFalse(next(p for p in s['013_logic']['points'] if p['arm']=='oracle')['pareto_accuracy_tokens'])
 def test_guide_smoke(self):
  d=analyze(R/'dsh024-guide-smoke-ckswc5fd',R.parent/'VisionLab-GuideAblation/plan.json',True)
  self.assertEqual((d['jobs_finished'],d['groups_complete']),(16,1))
  self.assertEqual(len(d['slices']),2)
  s=d['slices'][0];self.assertEqual(len(s['points']),16)
  self.assertEqual([p['arm'] for p in s['points'] if p['pareto_accuracy_tokens']],['baseline'])
  self.assertIn('Accuracy change (percentage points)',render([d]))
if __name__=='__main__':unittest.main()

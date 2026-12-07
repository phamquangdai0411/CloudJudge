import json,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from research_receipts import metric_values,metric_rate
class ResearchReceipts(unittest.TestCase):
 def test_real_legacy_rate_does_not_confuse_false_observations_with_mismatches(self):
  summary=json.loads((Path(__file__).parent/'fixtures/k6-legacy-metrics.json').read_text(encoding='utf-8'))
  self.assertEqual(metric_rate(summary,'cj_verdict_mismatch'),0)
  self.assertEqual(metric_values(summary,'cj_submissions_accepted')['count'],300)
 def test_wrapped_rate_and_missing_data(self):
  self.assertEqual(metric_rate({'metrics':{'m':{'values':{'rate':.125}}}},'m'),.125)
  for item in [{},{'value':True},{'value':'0'},{'value':float('nan')},{'rate':-1},{'rate':1.5}]:
   self.assertIsNone(metric_rate({'metrics':{'m':item}},'m'))
if __name__=='__main__':unittest.main()

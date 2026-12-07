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
class ResearchSchedule(unittest.TestCase):
 def test_thirty_runs_are_balanced_and_paired_with_nonzero_seed(self):
  from research_protocol import schedule,UINT32_MAX
  from collections import Counter
  jobs=schedule(UINT32_MAX,5)
  self.assertEqual(len(jobs),30)
  self.assertEqual(set(Counter((m,p) for m,p,s,r in jobs).values()),{5})
  for repeat in range(1,6):
   block=[j for j in jobs if j[3]==repeat]
   self.assertEqual(len({j[2] for j in block}),1)
   self.assertTrue(1<=block[0][2]<=UINT32_MAX)
  self.assertEqual(jobs,schedule(UINT32_MAX,5))
 def test_invalid_protocol_rejected_before_cluster_mutation(self):
  from research_protocol import schedule
  for seed,repeats in [(0,5),(1,4),(-1,5),(0x100000000,5)]:
   with self.assertRaises(ValueError):schedule(seed,repeats)
class ResearchObservation(unittest.TestCase):
 def test_readers_run_concurrently_and_missing_ready_is_zero(self):
  from threading import Barrier
  from research_observation import observe
  barrier=Barrier(3,timeout=2)
  def read(value):
   def call():barrier.wait();return value
   return call
  row=observe(read({'spec':{'replicas':2},'status':{'readyReplicas':1}}),read({'spec':{'replicas':1}}),read([7,2]))
  self.assertEqual((row['worker_desired'],row['worker_ready'],row['backend_ready'],row['pending'],row['inflight']),(2,1,0,7,2))
  self.assertGreaterEqual(row['observation_span_ms'],0)
 def test_reader_failure_is_not_a_zero_queue_sample(self):
  from research_observation import observe
  def failed():raise RuntimeError('unavailable')
  with self.assertRaises(RuntimeError):observe(failed,lambda:{'spec':{'replicas':1}},lambda:[0,0])
 def test_cadence_subtracts_observation_duration(self):
  from research_observation import sampling_delay
  self.assertEqual(sampling_delay(100,102),3)
  self.assertEqual(sampling_delay(100,108),0)
if __name__=='__main__':unittest.main()

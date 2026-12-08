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
class ClusterObservation(unittest.TestCase):
 def test_manifest_limits_named_read_permissions_and_private_network(self):
  from research_cluster_observer import manifests,RESOURCES
  root=Path(__file__).resolve().parents[1]
  items=manifests(root,'observer-test','192.168.49.2','10.96.0.1')['items']
  roles=[x for x in items if x['kind']=='Role']
  self.assertEqual(len(roles),2)
  self.assertEqual({tuple(x['rules'][0]['resourceNames']) for x in roles},{('backend',),('grading-worker',)})
  for role in roles:
   self.assertEqual(role['rules'][0]['verbs'],['get'])
   self.assertEqual(role['rules'][0]['resources'],['deployments'])
  pod=next(x for x in items if x['kind']=='Pod')['spec'];container=pod['containers'][0]
  self.assertEqual(container['resources'],RESOURCES)
  self.assertTrue(container['securityContext']['readOnlyRootFilesystem'])
  self.assertFalse(container['securityContext']['allowPrivilegeEscalation'])
  self.assertLessEqual(pod['activeDeadlineSeconds'],4900)
  self.assertNotIn('0.0.0.0/0',json.dumps(items))
 def test_drain_requires_fifty_seconds_of_actual_uninterrupted_samples(self):
  from research_cluster_observer import ClusterObserver
  from datetime import datetime,timezone,timedelta
  observer=object.__new__(ClusterObserver);start=datetime.now(timezone.utc)
  observer.frames=[{'type':'sample','time_utc':(start+timedelta(seconds=i*5)).isoformat(),'pending':0,'inflight':0,'worker_desired':1,'worker_ready':1} for i in range(11)]
  self.assertTrue(observer.stable_minimum())
  observer.frames[5]={'type':'error','error_class':'TimeoutError'}
  self.assertFalse(observer.stable_minimum())
 def test_export_retains_agent_timestamps_and_error_records(self):
  from research_cluster_observer import ClusterObserver,FIELDS
  from tempfile import TemporaryDirectory
  import csv
  observer=object.__new__(ClusterObserver);observer.name='observer-test';observer.exported=False
  row={key:0 for key in FIELDS};row['time_utc']='2026-12-07T00:00:00+00:00'
  frames=[{'type':'sample',**row},{'type':'error','utc':'2026-12-07T00:00:05+00:00','error_class':'TimeoutError'}]
  raw='\n'.join(json.dumps(x) for x in frames)+'\n';observer.run=lambda *args,**kwargs:raw
  with TemporaryDirectory() as directory:
   out=Path(directory);observer.export(out)
   rows=list(csv.DictReader((out/'samples.csv').read_text().splitlines()))
   self.assertEqual(rows[0]['time_utc'],row['time_utc'])
   self.assertEqual(len(rows),1)
   self.assertEqual(json.loads((out/'observer-errors.jsonl').read_text())['error_class'],'TimeoutError')
   self.assertEqual((out/'observer-raw.jsonl').read_text(),raw)
   self.assertTrue(observer.exported)
 def test_failed_export_preserves_bounded_pod_for_log_recovery(self):
  from research_cluster_observer import ClusterObserver
  from unittest.mock import Mock
  observer=object.__new__(ClusterObserver);observer.close=Mock();observer.started=True;observer.exported=False
  observer.__exit__(None,None,None);observer.close.assert_not_called()
  observer.exported=True;observer.__exit__(None,None,None);observer.close.assert_called_once()
 def test_export_window_is_replayed_and_tampering_is_rejected(self):
  from research_cluster_observer import ClusterObserver,FIELDS,validate_export
  from tempfile import TemporaryDirectory
  from datetime import datetime,timezone,timedelta
  import csv
  observer=object.__new__(ClusterObserver);observer.name='observer-test';observer.exported=False
  start=datetime(2026,12,7,tzinfo=timezone.utc)
  observer.window_start=start.isoformat();observer.window_end=(start+timedelta(seconds=60)).isoformat()
  observer.terminal_confirmed_at=(start+timedelta(seconds=10)).isoformat()
  frames=[]
  for i in range(-1,14):
   row={key:0 for key in FIELDS};row.update(type='sample',time_utc=(start+timedelta(seconds=5*i)).isoformat(),worker_desired=1,worker_ready=1)
   frames.append(row)
  observer.run=lambda *args,**kwargs:'\n'.join(json.dumps(row) for row in frames)+'\n'
  with TemporaryDirectory() as directory:
   out=Path(directory);observer.export(out)
   rows=list(csv.DictReader((out/'samples.csv').read_text().splitlines()))
   conditions={'measurement_window_start':observer.window_start}
   self.assertEqual(len(rows),13)
   self.assertEqual(json.loads((out/'observer-window.json').read_text())['all_samples'],15)
   self.assertTrue(validate_export(out,conditions,rows)['valid'])
   rows[3]['pending']='99'
   self.assertFalse(validate_export(out,conditions,rows)['valid'])
class BackgroundGitGuard(unittest.TestCase):
 def test_interrupted_guard_retries_and_preserves_dirty_output(self):
  import research_background as background
  import subprocess
  from unittest.mock import patch
  with patch.object(background.subprocess,'check_output',side_effect=[subprocess.CalledProcessError(0xc000013a,['git']), ' M file.txt\n']) as call, patch.object(background.time,'sleep'):
   self.assertTrue(background.git('status','--porcelain'))
   self.assertEqual(call.call_count,2)
 def test_other_failure_and_repeated_interruption_never_become_clean(self):
  import research_background as background
  import subprocess
  from unittest.mock import patch
  for code,count in [(128,1),(0xc000013a,3)]:
   with patch.object(background.subprocess,'check_output',side_effect=subprocess.CalledProcessError(code,['git'])) as call, patch.object(background.time,'sleep'):
    with self.assertRaises(subprocess.CalledProcessError):background.git('status','--porcelain')
    self.assertEqual(call.call_count,count)
if __name__=='__main__':unittest.main()

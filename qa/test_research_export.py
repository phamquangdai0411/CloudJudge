"""Evidence/host gates: retained bad trials stay incomplete and tampering must be rejected."""
import copy
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tools'))
from research_host_resources import require_headroom, fixed_condition
from verify_research_evidence import verify
from research_privacy import sanitized_summary


class MemoryGuard(unittest.TestCase):
    def test_commit_headroom_and_fixed_condition(self):
        value={'platform':'nt','physical_total_bytes':16*1024**3,'commit_limit_bytes':80*1024**3,
               'commit_available_bytes':16*1024**3,'paging_files':['F:\\pagefile.sys 65536 65536']}
        require_headroom(value)
        low=dict(value,commit_available_bytes=16*1024**3-1)
        with self.assertRaises(RuntimeError):require_headroom(low)
        self.assertEqual(fixed_condition(low),fixed_condition(value))
        self.assertNotEqual(fixed_condition(dict(value,commit_limit_bytes=40*1024**3)),fixed_condition(value))


class RetainedEvidence(unittest.TestCase):
    def test_final_matrix_replays_all_thirty_runs_and_nine_thousand_distinct_ids(self):
        import csv,gzip
        from collections import Counter
        folder=ROOT/'research/results/matrix-30-20261209'
        result=verify(folder)
        self.assertTrue(result['matrix_complete'])
        self.assertEqual(len(result['verified_runs']),30)
        rows=list(csv.DictReader((folder/'runs.csv').read_text(encoding='utf-8').splitlines()))
        self.assertEqual(set(Counter((r['mode'],r['profile']) for r in rows).values()),{5})
        ids=[]
        for path in folder.glob('*/submissions-with-corpus.csv.gz'):
            ids.extend(r['id'] for r in csv.DictReader(gzip.decompress(path.read_bytes()).decode().splitlines()))
        self.assertEqual(len(ids),9000)
        self.assertEqual(len(set(ids)),9000)

    def test_summary_allowlist_excludes_setup_data_and_preserves_metrics(self):
        metrics={'cj_submissions_accepted':{'count':300},'cj_verdict_mismatch':{'value':0}}
        value={'metrics':metrics,'setup_data':{'users':[{'token':'sensitive-placeholder'}]},'unknown':'private'}
        actual=sanitized_summary(value)
        self.assertEqual(actual['metrics'],metrics)
        self.assertNotIn('setup_data',actual)
        self.assertNotIn('sensitive-placeholder',json.dumps(actual))
        self.assertNotIn('unknown',actual)
        with self.assertRaises(ValueError):sanitized_summary({'setup_data':{}})

    def test_actual_incomplete_archive_replays_without_becoming_complete(self):
        result=verify(ROOT/'research/results/incomplete-matrix-20261208')
        self.assertEqual(len(result['verified_runs']),5)
        self.assertFalse(result['matrix_complete'])

    def test_altered_numeric_artifact_fails_checksum(self):
        source=ROOT/'research/results/incomplete-matrix-20261208'
        with tempfile.TemporaryDirectory() as temporary:
            target=Path(temporary)/'archive';shutil.copytree(source,target)
            path=next(target.glob('*/independent-analysis.json'))
            value=json.loads(path.read_text(encoding='utf-8'))
            value['end_to_end']['p95_ms']=0
            path.write_text(json.dumps(value),encoding='utf-8')
            with self.assertRaises(AssertionError):verify(target)


if __name__=='__main__':unittest.main()

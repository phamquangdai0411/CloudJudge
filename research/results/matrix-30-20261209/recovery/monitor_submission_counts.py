"""One bounded read-only aggregate for the current synthetic run; no source or credentials exported."""
import csv,json,os,re,subprocess
from datetime import datetime,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'audit/logs/research-resume/monitor-counts.json'
def now():return datetime.now(timezone.utc).isoformat()
def main():
    progress=json.loads((ROOT/'audit/logs/research-matrix/progress.json').read_text(encoding='utf-8'))
    run=progress['run_id'];assert re.fullmatch('[a-z0-9-]+',run)
    record={'observed_at':now(),'run_id':run,'available':False,'scope':'Live advisory counts only. Final300/300 verdict and raw/window checks remain authoritative. Read-only aggregate every15s, statement timeout1s.'}
    try:
        state=json.loads((ROOT/'audit/logs/research-resume/state.json').read_text(encoding='utf-8'))
        if state['status']!='running':raise RuntimeError('Pipeline not running; no DB query')
        args=['kubectl','--kubeconfig',str(ROOT/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation',
              '-n','cloudjudge','exec','-i','postgres-0','--','sh','-c',
              'psql -X -q --csv -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v run="$1"',
              'sh','k6-'+run+'-%']
        sql="""BEGIN READ ONLY;
SET LOCAL statement_timeout='1000ms';
SET LOCAL lock_timeout='100ms';
SELECT count(*) AS submitted,
 count(*) FILTER(WHERE s.finished_at IS NOT NULL) AS terminal,
 count(*) FILTER(WHERE s.status='queued') AS queued,
 count(*) FILTER(WHERE s.status='running') AS running,
 count(*) FILTER(WHERE s.status='accepted') AS accepted,
 count(*) FILTER(WHERE s.status='system_error') AS system_errors
FROM submissions s JOIN users u ON u.id=s.user_id WHERE u.email LIKE :'run';
COMMIT;"""
        p=subprocess.run(args,input=sql,capture_output=True,text=True,encoding='utf-8',timeout=8,
                         creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if p.returncode:raise RuntimeError('Read-only query failed')
        rows=list(csv.DictReader(p.stdout.splitlines()));assert len(rows)==1
        counts={key:int(value) for key,value in rows[0].items()}
        assert 0<=counts['terminal']<=counts['submitted']<=300
        record.update(counts,available=True,observed_at=now())
    except (subprocess.SubprocessError,RuntimeError,ValueError,AssertionError,OSError) as exc:
        record['error_class']=type(exc).__name__ # Never log SQL exception text, source, env, or credentials.
    temporary=OUT.with_suffix('.tmp');temporary.write_bytes((json.dumps(record,indent=2)+'\n').encode());os.replace(temporary,OUT)
    print(json.dumps(record))
if __name__=='__main__':main()

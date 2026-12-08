"""Run the authorized local research pipeline independently of a terminal session on Windows.

No settings, power plans or credentials are changed. The execution-state request lasts only
while this process runs. Existing controller gates remain authoritative for every workload.
"""
import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import uuid
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'audit/logs/research-background'


def now():
    return datetime.now(timezone.utc).isoformat()


def git(*args):
    command = ['git', '-c', 'safe.directory=' + ROOT.as_posix(), *args]
    for attempt in range(3):
        try:
            return subprocess.check_output(command, cwd=ROOT, text=True, timeout=20,
                                           creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)).strip()
        except subprocess.CalledProcessError as exc:
            # A read-only guard interrupted by Windows is not an empty/clean status.
            if exc.returncode & 0xffffffff != 0xc000013a or attempt == 2:
                raise
            print(json.dumps({'event': 'git_guard_retry', 'attempt': attempt + 1,
                              'exit_code': exc.returncode}), flush=True)
        except subprocess.TimeoutExpired:
            if attempt == 2:
                raise
            print(json.dumps({'event': 'git_guard_retry', 'attempt': attempt + 1,
                              'error_class': 'TimeoutExpired'}), flush=True)
        time.sleep(1)
    raise RuntimeError('Git guard did not produce an authoritative result')


def save(path, value):
    temporary = path.with_suffix('.tmp')
    temporary.write_bytes((json.dumps(value, indent=2) + '\n').encode('utf-8'))
    os.replace(temporary, path)


def phases(pipeline, seed, repeats):
    planned = []
    if pipeline in ['all', 'pilots']:
        planned.append(('pilot-fixed-steady', ['--pilot', '--mode', 'fixed', '--profile', 'steady', '--seed', str(seed)]))
    if pipeline in ['all', 'pilots', 'late-matrix']:
        planned.append(('pilot-keda-late', ['--pilot', '--mode', 'keda', '--profile', 'late', '--seed', str(seed % 0xffffffff + 1)]))
    if pipeline in ['all', 'matrix', 'late-matrix']:
        planned.append(('official-matrix', ['--matrix', '--repeats', str(repeats), '--seed', str(seed)]))
    return planned


def start(args):
    assert os.name == 'nt', 'Detached launcher is intended for this Windows lab'
    assert git('branch', '--show-current') == 'cong/complete-cloudjudge'
    assert not git('status', '--porcelain', '--untracked-files=no'), 'Commit tracked changes first'
    unknown = git('ls-files', '--others', '--exclude-standard').splitlines()
    assert all(p.startswith('audit/') for p in unknown), 'Commit new source first'
    folder = OUT / (datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8])
    folder.mkdir(parents=True, exist_ok=False)
    launch = {'pipeline': args.pipeline, 'seed': args.seed, 'repeats': args.repeats,
              'head': git('rev-parse', 'HEAD'), 'created_at': now(),
              'phases': phases(args.pipeline, args.seed, args.repeats),
              'detachment': 'DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB'}
    save(folder / 'launch.json', launch)
    flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_BREAKAWAY_FROM_JOB
    with (folder / 'launcher.log').open('ab') as log:
        child = subprocess.Popen([sys.executable, '-X', 'utf8', str(Path(__file__).resolve()),
                                  '--execute', '--run-dir', str(folder)],
                                 cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                 close_fds=True, creationflags=flags)
    launch['pid'] = child.pid
    save(folder / 'launch.json', launch)
    print(json.dumps({'pid': child.pid, 'run_dir': str(folder), 'pipeline': args.pipeline,
                      'head': launch['head'], 'note': 'Verify OS PID/command line and actual containers; state files alone do not prove liveness.'}))


def execute(folder):
    assert os.name == 'nt'
    folder = folder.resolve()
    assert folder.is_relative_to(OUT.resolve()) and folder != OUT.resolve()
    launch = json.loads((folder / 'launch.json').read_text(encoding='utf-8'))
    assert launch['phases'] == [list(p) for p in phases(launch['pipeline'], launch['seed'], launch['repeats'])]
    assert git('rev-parse', 'HEAD') == launch['head'], 'Source changed before detached process started'
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_wchar_p]
    kernel.CreateMutexW.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel.ReleaseMutex.argtypes = [ctypes.c_void_p]
    kernel.SetThreadExecutionState.argtypes = [ctypes.c_uint32]
    kernel.SetThreadExecutionState.restype = ctypes.c_uint32
    mutex_name = 'Local\\CloudJudgeResearch-' + hashlib.sha256(str(ROOT).lower().encode()).hexdigest()[:24]
    mutex = kernel.CreateMutexW(None, True, mutex_name)
    if not mutex:
        raise OSError('Unable to create local research mutex')
    if ctypes.get_last_error() == 183:
        kernel.CloseHandle(mutex)
        raise RuntimeError('Another background research pipeline is already running for this workspace')
    state = {'pid': os.getpid(), 'started_at': now(), 'head': launch['head'],
             'status': 'starting', 'completed_phases': [], 'mutex': mutex_name}
    try:
        awake = kernel.SetThreadExecutionState(0x80000001) # continuous + system required; display can sleep
        if not awake:
            raise OSError('Unable to request temporary system execution state')
        state['temporary_keep_awake'] = True
        for name, arguments in launch['phases']:
            assert git('rev-parse', 'HEAD') == launch['head'] and not git('status', '--porcelain', '--untracked-files=no'), 'Source changed during background pipeline'
            state.update(status='running', phase=name, phase_started_at=now())
            with (folder / (name + '.log')).open('wb') as log:
                child = subprocess.Popen([sys.executable, '-X', 'utf8', 'tools/run_research_matrix.py', *arguments],
                                         cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                         creationflags=subprocess.CREATE_NO_WINDOW)
                state['controller_pid'] = child.pid
                save(folder / 'state.json', state)
                code = child.wait()
            state['completed_phases'].append({'phase': name, 'exit_code': code, 'finished_at': now()})
            state['last_exit_code'] = code
            save(folder / 'state.json', state)
            if code:
                raise RuntimeError('Research phase failed: ' + name + '; retain logs and receipts')
        state.update(status='completed', finished_at=now())
    except BaseException as exc:
        state.update(status='failed', finished_at=now(), error_class=type(exc).__name__)
        raise
    finally:
        kernel.SetThreadExecutionState(0x80000000)
        state['temporary_keep_awake'] = False
        save(folder / 'state.json', state)
        kernel.ReleaseMutex(mutex)
        kernel.CloseHandle(mutex)


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--start', action='store_true')
    mode.add_argument('--execute', action='store_true')
    parser.add_argument('--pipeline', choices=['all', 'pilots', 'matrix', 'late-matrix'], default='all')
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--repeats', type=int, default=5)
    parser.add_argument('--run-dir', type=Path)
    args = parser.parse_args()
    if not 1 <= args.seed <= 0xffffffff or args.repeats < 5:
        parser.error('Require positive uint32 seed and at least five repetitions')
    if args.execute:
        if not args.run_dir:
            parser.error('--execute requires --run-dir')
        execute(args.run_dir)
    else:
        start(args)


if __name__ == '__main__':
    main()

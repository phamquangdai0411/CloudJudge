"""Prospective balanced experiment schedule, independent of cluster/tool side effects."""
import itertools,random
UINT32_MAX=0xffffffff

def schedule(seed,repeats):
    if not 1<=seed<=UINT32_MAX or repeats<5:raise ValueError('matrix requires positive uint32 seed and at least five repeats')
    jobs=[]
    for repeat in range(1,repeats+1):
        round_seed=(seed-1+repeat)%UINT32_MAX+1
        combos=list(itertools.product(['fixed','hpa','keda'],['steady','late']))
        random.Random(round_seed).shuffle(combos)
        jobs.extend((mode,profile,round_seed,repeat) for mode,profile in combos)
    return jobs

"""Plot all five paired observations from a verified compact archive; no synthetic data."""
import argparse,csv,statistics
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from verify_research_evidence import verify


def main():
    parser=argparse.ArgumentParser();parser.add_argument('archive',type=Path);args=parser.parse_args()
    result=verify(args.archive);assert result['matrix_complete']
    rows=list(csv.DictReader((args.archive/'runs.csv').read_text(encoding='utf-8').splitlines()))
    modes=['fixed','hpa','keda'];labels=['Fixed','CPU-HPA','KEDA'];colors=['#2563eb','#b45309','#047857','#7c3aed','#be185d']
    fig,axes=plt.subplots(2,2,figsize=(11,8),layout='constrained')
    for column,profile in enumerate(['steady','late']):
        for row_index,(metric,factor,ylabel) in enumerate([('e2e_p95_ms',.001,'p95 E2E (s)'),('ready_pod_minutes',1,'Ready worker pod-minutes')]):
            ax=axes[row_index,column]
            for repeat in range(1,6):
                block={r['mode']:r for r in rows if r['profile']==profile and int(r['repeat'])==repeat}
                assert set(block)==set(modes) and len({r['seed'] for r in block.values()})==1
                values=[float(block[mode][metric])*factor for mode in modes]
                ax.plot(range(3),values,color=colors[repeat-1],alpha=.7,linewidth=.9,marker='o',markersize=5,label='Seed '+block['fixed']['seed'])
            for x,mode in enumerate(modes):
                values=[float(r[metric])*factor for r in rows if r['profile']==profile and r['mode']==mode]
                ax.plot([x-.17,x+.17],[statistics.median(values)]*2,color='#111827',linewidth=3)
            ax.set_xticks(range(3),labels);ax.set_xlim(-.4,2.4);ax.set_ylim(bottom=0)
            ax.set_ylabel(ylabel);ax.grid(axis='y',alpha=.2);ax.spines[['top','right']].set_visible(False)
            ax.set_title(('Steady: 300 / 10 min' if profile=='steady' else 'Late: 60 / 8 min + 240 / 2 min') if row_index==0 else '')
    axes[0,0].legend(fontsize=8,frameon=False)
    fig.suptitle('CloudJudge: 30 trials, five paired seeds per condition\nDots/lines = individual trials; black bars = median. Shared 2 CPU / 6 GiB lab.',fontsize=13)
    fig.savefig(args.archive/'results.png',dpi=180,metadata={'Software':'matplotlib; tools/plot_research_evidence.py'})
    plt.close(fig)
    print('Saved results.png from verified runs.csv; outliers retained, no pooled submission quantiles.')


if __name__=='__main__':main()

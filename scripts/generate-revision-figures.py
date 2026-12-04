#!/usr/bin/env python3
"""Render revision figures from one verified G10 evidence ZIP (no EVM rerun).
Usage: python scripts/generate-revision-figures.py ZIP --out DIRECTORY
Requires matplotlib and Graphviz dot. All measurements come from manifest-selected files.
"""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import subprocess
import zipfile
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter, MaxNLocator
import numpy as np

P = ['domain-keyed', 'hierarchical-shared', 'care-v2']
LABEL = ['Domain-keyed', 'Hierarchical-shared', 'CARE']
COL = ['#64748b', '#ad7442', '#176d78', '#76538f']
HATCH = ['//', '..', '', 'xx']
plt.rcParams.update({'font.family':'DejaVu Sans','font.size':9,'axes.spines.top':False,
                     'axes.spines.right':False,'axes.labelsize':9,'axes.titlesize':10,
                     'legend.fontsize':8,'pdf.fonttype':42,'svg.fonttype':'none',
                     'savefig.dpi':300,'axes.axisbelow':True})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('evidence', type=Path)
    parser.add_argument('--out', type=Path, default=Path('results/revision-v2/figures'))
    args = parser.parse_args()
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()): raise SystemExit('Choose a new or empty output directory.')
    catalog = []
    with zipfile.ZipFile(args.evidence) as z:
        m = json.loads(z.read('manifest.json'))
        if m['status'] != 'passed-local-reproduction': raise ValueError('G10 incomplete')
        for field,prefix in [('sourceSHA256','source/'),('evidenceSHA256','')]:
            for path,h in m[field].items():
                if hashlib.sha256(z.read(prefix+path)).hexdigest()!=h: raise ValueError(f'Hash mismatch: {path}')
        def report(key):
            r=m['reports'][key]
            raw=z.read(r['path'])
            if hashlib.sha256(raw).hexdigest()!=r['sha256']: raise ValueError(key)
            return json.loads(raw)
        paths=[p for p in m['evidenceSHA256'] if p.endswith('/analysis/analysis.json')]
        if len(paths)!=1: raise ValueError('Expected exactly one analysis')
        a=json.loads(z.read(paths[0]))
        if a['sourceHead']!=m['head'] or a['fixtures']!=135: raise ValueError('Analysis provenance')
        for item,key in zip(a['inputs'],('core-g9','hermeneia-g9','uniswap-g9')):
            if item['sha256']!=m['reports'][key]['sha256']: raise ValueError('Analysis input mismatch')
        groups={(s['family'],s['cell'],s['profile']):s['gas'] for s in a['summary']}
        if len(groups)!=45: raise ValueError('Missing groups')
        def stat(f,c,p,k): return groups[f,c,p][k]
        def register(stem,title,source,caption):
            catalog.append(dict(id=stem,title=title,source=source,caption=caption))
        def save(fig,stem,title,source,caption):
            fig.tight_layout(pad=1.1, rect=(0,0,1,.91) if fig.legends else (0,0,1,1))
            for ext in ('pdf','svg','png'): fig.savefig(out/f'{stem}.{ext}',bbox_inches='tight',pad_inches=.08)
            plt.close(fig); register(stem,title,source,caption)
        def diagram(stem,title,body,source,caption):
            dot='''digraph G { graph [rankdir=TB, bgcolor="white", pad="0.16", nodesep="0.30", ranksep="0.42", fontname="DejaVu Sans", compound=true, newrank=true];
node [shape=box, style="rounded,filled", fillcolor="#f3f5f7", color="#536475", fontname="DejaVu Sans", fontsize=11, margin="0.15,0.10"];
edge [color="#526473", fontname="DejaVu Sans", fontsize=9, arrowsize=0.65];
'''+body+'\n}'
            p=out/f'{stem}.dot';p.write_text(dot)
            for ext in ('pdf','svg','png'):
                subprocess.run(['dot',f'-T{ext}','-Gdpi=300',str(p),'-o',str(out/f'{stem}.{ext}')],check=True)
            register(stem,title,source,caption)
        diagram('A01-care-architecture','Six-role CARE architecture', '''
client [label="Client",shape=oval]; rk [label="RK · Runtime Kernel\\nDomain registry / execution identity",fillcolor="#e2eef1"];
ra1 [label="RA A\\nLocal admin / admission / bindings"]; ra2 [label="RA B\\nLocal admin / admission / bindings"];
em1 [label="EM A\\nBusiness logic"]; em2 [label="EM B\\nBusiness logic"];
ss [label="SS\\nShared data and guards",fillcolor="#e7f2eb"]; sa [label="SA\\nService logic / private state",fillcolor="#e7f2eb"]; oh [label="OH\\nProducer policy / events",fillcolor="#f8efdf"];
client -> rk [label="(domain, capability, payload)"]; rk -> ra1 [label="resolve"]; rk -> ra2 [label="resolve"]; {rank=same;ra1;ra2}
ra1 -> em1 [label="binding",style=dashed]; ra2 -> em2 [label="binding",style=dashed]; {rank=same;em1;em2}
rk -> em1 [label="delegatecall",color="#176d78"]; rk -> em2 [color="#176d78",label="delegatecall"];
em1 -> ss; em2 -> ss; em1 -> sa; em2 -> sa; rk -> oh [label="observe"]; {rank=same;ss;sa;oh}
''','G2/G3: RuntimeKernel, ResolutionAuthority, D6','Logical dependencies and binding references (dashed); RA selects a target but RK executes it. Calls initiated by delegated code use RK identity. Two representative domains; six logical role types.')
        diagram('A02-matched-baselines','Matched routing architectures','''
subgraph cluster_flat { label="(a) Domain-keyed"; f [label="Dispatcher + shared table\\n(d,c) → EM"]; f1 [label="EM A"]; f2 [label="EM B"]; f -> f1 [label="delegatecall"]; f -> f2; }
subgraph cluster_h {label="(b) Hierarchical-shared"; h [label="Dispatcher"]; ht [label="One shared registry\\n(d,c) → EM"]; h1 [label="EM A"]; h2 [label="EM B"]; h -> ht [label="resolve"]; ht -> h1 [style=dashed]; ht -> h2 [style=dashed]; h -> h1 [label="delegatecall"]; h -> h2;}
subgraph cluster_c {label="(c) CARE"; c [label="RK\\nd → RA",fillcolor="#e2eef1"]; ca [label="RA A\\nc → EM"]; cb [label="RA B\\nc → EM"]; c1 [label="EM A"]; c2 [label="EM B"]; c -> ca [label="resolve"]; c -> cb; ca -> c1 [style=dashed]; cb -> c2 [style=dashed]; c -> c1 [label="delegatecall"]; c -> c2; }
{rank=same;f;h;c} {rank=same;f1;f2;h1;h2;c1;c2}
''','G5: DomainKeyedRegistry, HierarchicalRouter, SharedDomainRegistry, RuntimeKernel, ResolutionAuthority','Common local administrative semantics and workload code; only routing placement differs. Dashed arrows denote bindings, not calls. SS/SA/OH are held constant in matched application studies and omitted here for clarity.')
        diagram('A03-legacy-controls','Legacy direct and selector-based controls','''
subgraph cluster_d {label="(a) Direct"; u1 [label="Client",shape=oval]; d [label="DirectCompute\\nWorkload execution"]; u1 -> d [label="call"];}
subgraph cluster_e {label="(b) EIP-2535 Diamond"; u2 [label="Client",shape=oval]; dia [label="Diamond fallback\\nSelector → facet + bookkeeping"]; cut [label="DiamondCutFacet"]; loupe [label="DiamondLoupeFacet"]; work [label="Workload facet"]; u2 -> dia; dia -> cut [label="delegatecall"]; dia -> loupe; dia -> work;}
subgraph cluster_m {label="(c) DiamondCore"; u3 [label="Client",shape=oval]; dc [label="Minimal selector map\\nbind / bindBatch"]; w [label="Workload facet"]; u3 -> dc; dc -> w [label="delegatecall"];}
{rank=same;u1;u2;u3}
''','contracts/direct, contracts/diamond, contracts/diamondcore','Historical reference/control designs; not semantically matched domain-governance baselines. DiamondCore is not full EIP-2535.')
        diagram('A04-execution-sequence','CARE execution sequence','''
req [label="1. Client → RK\\nexecute(domain, capability, payload)"]; lookup [label="2. RK reads active RA\\nRA.resolve(capability)"]; guard [label="3. Resolution returns target\\nLocal admission invariant maintained on updates"]; exec [label="4. RK delegatecall EM\\nOriginal caller/value; RK storage and identity"]; app [label="5. Business calls to SS / SA\\nOwner-specific access checks"]; obs [label="6. Optional OH record\\nOrdinary observation failure handled"]; ret [label="7. Return result",shape=oval]; fail [label="Revert / bubble failure",fillcolor="#f8e6e2"];
req -> lookup -> guard -> exec -> app -> obs -> ret; lookup -> fail [label="inactive / unbound"]; exec -> fail [label="revert"]; app -> fail [label="revert"];
''','G3: RuntimeKernel._execute, executeObserved; G4 nested tests','Ordered logical execution flow, not a proof of runtime acyclicity. Observation step applies to executeObserved; normal business failure reverts the transaction.')
        diagram('A05-logical-dependencies','Allowed normal logical dependencies','''
rk [label="RK · rank 0"]; ra [label="RA · rank 1"]; em [label="EM · rank 1"]; sa [label="SA · rank 2"]; ss [label="SS · rank 2 (extended: 4)"]; oh [label="OH · rank 3"];
{rank=same;ra;em} rk -> ra; rk -> em; rk -> ss; em -> ss; em -> sa; rk -> oh; ra -> oh; em -> oh; sa -> oh; oh -> ss [style=dashed,color="#176d78",label="Hermeneia extension: read-only"];
''','G2 D6/P7 and G10 extended graph','Base logical relation excludes the dashed OH→SS edge. With it, SS moves to rank 4; all permitted arrows still ascend. Binding references, relinking and concrete EVM traces are separate relations.')
        diagram('A06-hermeneia','Hermeneia-derived six-role application','''
client [label="Client",shape=oval]; rk [label="HermeneiaKernel (RK)\\nSigner, fee, current OH",fillcolor="#e2eef1"];
ra [label="Three independent RAs\\nFactory · Issuance · Marketplace"]; f [label="CollectionFactory (EM)"]; i [label="CollectionMinting (EM)"]; m [label="Marketplace (EM)"];
ss [label="HermeneiaState (SS)\\nVersion registry / replay records",fillcolor="#e7f2eb"]; sa [label="Collection ERC1155 / ERC20 (SA)\\nBalances, approvals",fillcolor="#e7f2eb"]; oh [label="HermeneiaObservationHub (OH)\\nBusiness events / producer policy",fillcolor="#f8efdf"];
client -> rk; rk -> ra [label="resolve"]; ra -> f [style=dashed]; ra -> i [style=dashed]; ra -> m [style=dashed]; rk -> f [label="delegatecall"]; rk -> i; rk -> m; {rank=same;f;i;m}
f -> ss; i -> ss; m -> ss; f -> sa; i -> sa; m -> sa; rk -> oh [label="record"]; sa -> oh [label="direct service observation"]; oh -> ss [label="registered producer read",color="#176d78"];
''','G6a: contracts/case-studies/hermeneia','Adapted subset of author-developed Hermeneia; independent SS and OH. Direct Collection observations discover the current hub via RK (lookup not drawn).')
        diagram('A07-uniswap','Uniswap v2 upstream-core integration','''
client [label="Routed client",shape=oval]; direct [label="Direct client",shape=oval]; rk [label="RK\\nStable approval identity",fillcolor="#e2eef1"]; ra [label="Three independent RAs\\nPools · Liquidity · Swap"];
p [label="Pool EM"]; l [label="Liquidity EM"]; s [label="Swap EM"]; ss [label="UniswapStudyState (SS)\\nApplication pool registry",fillcolor="#e7f2eb"]; factory [label="Original UniswapV2Factory (SA)"]; pair [label="Original UniswapV2Pair (SA)\\nReserves / LP shares",fillcolor="#e7f2eb"]; token [label="ERC20 tokens (SA)"]; oh [label="OH\\nRouted result observations",fillcolor="#f8efdf"];
client -> rk; rk -> ra [label="resolve"]; ra -> p [style=dashed]; ra -> l [style=dashed]; ra -> s [style=dashed]; rk -> p [label="delegatecall"]; rk -> l; rk -> s; {rank=same;p;l;s}
p -> ss; l -> ss; s -> ss; p -> factory; ss -> factory [label="verify pair"]; factory -> pair [label="create"]; l -> pair; s -> pair; l -> token; s -> token; rk -> oh [label="observe"]; direct -> pair [label="native call / native events",color="#ad7442"];
''','G6b: UniswapStudy.sol and @uniswap/v2-core 1.0.1','Original Factory/Pair bytecode is retained. The wrapper does not implement a full Uniswap router; direct Pair execution bypasses application OH.')
        diagram('A08-policy-evolution','Independent resolution policy evolution','''
rk [label="RK\\nActive domain pointer",fillcolor="#e2eef1"]; other [label="Unrelated RA\\nUnchanged"]; adapter [label="G7 policy adapter\\nLocal capability pause",fillcolor="#e7f2eb"]; old [label="Original target RA\\nBindings retained"]; e [label="Existing EM"]; o [label="Other EM"];
rk -> other [label="domain B"]; rk -> adapter [label="domain A (new)"]; adapter -> old [label="resolve if enabled"]; rk -> old [label="restore original pointer",style=dashed]; old -> e [style=dashed]; other -> o [style=dashed]; rk -> e [label="delegatecall when resolved",color="#176d78"];
''','G7 S05: G7ResolutionPolicy','CARE native extension, not a matched comparison with a hypothetical extended baseline; restoration requires no reconstruction of original bindings.')
        diagram('A09-integrity','Optional integrity resolution adapter','''
global [label="Global admin",shape=oval]; local [label="Domain admin",shape=oval]; reviewer [label="Independent code reviewer",shape=oval]; rk [label="RK",fillcolor="#e2eef1"]; adapter [label="IntegrityResolutionAuthority\\nPinned table hash / approved EM hashes",fillcolor="#e7f2eb"]; table [label="Original RA\\nAdmission and bindings"]; em [label="EM runtime code"]; fail [label="Reject on mismatch / missing approval",fillcolor="#f8e6e2"];
global -> rk [label="install / replace"]; local -> table [label="admit / bind"]; reviewer -> adapter [label="approve / revoke"]; rk -> adapter [label="resolve"]; adapter -> table [label="verify table hash; resolve"]; adapter -> em [label="verify target hash"]; adapter -> fail [style=dashed]; rk -> em [label="delegatecall after success",color="#176d78"];
''','G8: IntegrityResolutionAuthority','Optional code-identity policy; not behavioral validation or a sandbox. Trusted global administrator can remove the adapter; approved malicious code is still trusted.')
        diagram('A10-migration','Recoverable SS / SA migration','''
start [label="Deploy empty frozen V2"]; freeze [label="begin: freeze V1\\nPause fixture writes"]; copy [label="copy(batch): persist cursor\\nTransform and verify values"]; done [label="All records copied?",shape=diamond]; commit [label="commit: switch owner / unfreeze V2",fillcolor="#e7f2eb"]; abort [label="abort: discard pending target\\nUnfreeze V1",fillcolor="#f8efdf"]; resume [label="Resume application writes\\nStable RK identity",shape=oval];
start -> freeze -> copy -> done; done -> copy [label="No / resume"]; done -> commit [label="Yes"]; copy -> abort [label="cancel"]; freeze -> abort; commit -> resume; abort -> resume;
''','G8: G8Migration.sol','Enumerable fixture only. Source freezes during copy; destination remains frozen until commit. Abort does not imply arbitrary rollback after successful activation.')
        diagram('A11-validation-pipeline','Evidence and verification pipeline','''
spec [label="G1–G2\\nSpecification / mathematical model"]; formal [label="G4\\nBounded TLC + implementation oracle"]; impl [label="G3\\nSolidity core"]; base [label="G5–G5.1\\nMatched baselines / differential / mutations"]; app [label="G6\\nTwo six-role applications"]; exp [label="G7–G9\\nEvolution / safety / lifecycle measurements"]; audit [label="G10\\nSingle-commit reproduction / hash audit",fillcolor="#e7f2eb"]; fig [label="Figures and tables\\nManifest-selected evidence",fillcolor="#e2eef1"];
spec -> formal; spec -> impl; impl -> formal; impl -> base; base -> app; app -> exp; formal -> audit; base -> audit; exp -> audit; audit -> fig;
''','G1–G10 validation plan','Different evidence classes address different claims. Bounded model checks do not prove all application or EVM behaviors.')
        diagram('A12-concern-placement','Concern placement controls','''
subgraph cluster_full {label="Separated"; rk1 [label="RK"]; ss1 [label="SS"]; sa1 [label="SA"]; oh1 [label="OH"]; rk1 -> {ss1 sa1 oh1} [dir=none];}
subgraph cluster_ss {label="SS inline"; rk2 [label="RK + SS"]; sa2 [label="SA"]; oh2 [label="OH"]; rk2 -> {sa2 oh2} [dir=none];}
subgraph cluster_sa {label="SA inline"; rk3 [label="RK + SA"]; ss3 [label="SS"]; oh3 [label="OH"]; rk3 -> {ss3 oh3} [dir=none];}
subgraph cluster_oh {label="OH inline"; rk4 [label="RK + OH"]; ss4 [label="SS"]; sa4 [label="SA"]; rk4 -> {ss4 sa4} [dir=none];}
{rank=same;rk1;rk2;rk3;rk4}
''','G7 G7ConcernControls','Physical ownership illustration only; connectors denote separation, not runtime calls. RA and EM unchanged and omitted. Logical responsibilities retained in every control. Not a redesign of either application.')
        # Plots use medians with observed min/max whiskers, not confidence intervals.
        def fmt(ax, unit=1):
            ax.yaxis.set_major_formatter(FuncFormatter(lambda v,_:f'{v:,.0f}'))
            ax.grid(axis='y',color='#dce2e6',linewidth=.65)
        def grouped(ax,labels,sets,ylabel,legend=LABEL):
            x=np.arange(len(labels));w=.78/len(sets)
            for j,series in enumerate(sets):
                vals=[float(s['median']) if isinstance(s,dict) else float(s) for s in series]
                err=[[v-float(s['min']) if isinstance(s,dict) else 0 for v,s in zip(vals,series)], [float(s['max'])-v if isinstance(s,dict) else 0 for v,s in zip(vals,series)]]
                color_index = {'CARE':2,'Integrity CARE':3,'Separated':2,'SS inline':0,'SA inline':1,'OH inline':3}.get(legend[j],j)
                ax.bar(x+(j-(len(sets)-1)/2)*w,vals,w,label=legend[j],color=COL[color_index],edgecolor='#263740',linewidth=.4,hatch=HATCH[color_index],yerr=err,capsize=2)
            ax.set_xticks(x,labels);ax.set_ylabel(ylabel);fmt(ax);ax.yaxis.set_major_locator(MaxNLocator(integer=True));ax.legend(frameon=False,ncol=min(len(sets),3),loc='upper center',bbox_to_anchor=(.5,1.18))
        cells=['D1-C1-B1','D1-C8-B1','D1-C32-B1','D4-C8-B1','D16-C8-B1','D16-C32-B1']
        fig,ax=plt.subplots(figsize=(7.1,3.2)); grouped(ax,[c[:-3].replace('-',' / ') for c in cells],[[stat('routing',c,p,'execute-v1') for c in cells] for p in P],'Gas per execution');save(fig,'E01-routing-execution','Routing scalability','G9 analysis','W0 execute-v1 across six routing configurations. Median and observed min–max (n=3); no asymptotic claim.')
        fig,ax=plt.subplots(figsize=(6.3,3.4)); cs=['D1-C8-B1','D4-C8-B1','D16-C8-B1'];grouped(ax,['1','4','16'],[[stat('routing',c,p,'setup') for c in cs] for p in P],'Setup gas');ax.set_xlabel('Domains (8 capabilities per domain)');save(fig,'E02-domain-setup','Domain setup scaling','G9 analysis','Complete setup costs, varying domains with C=8; median and observed min–max (n=3).')
        fig,ax=plt.subplots(figsize=(6.3,3.4));cs=['D1-C1-B1','D1-C8-B1','D1-C32-B1'];grouped(ax,['1','8','32'],[[stat('routing',c,p,'setup') for c in cs] for p in P],'Setup gas');ax.set_xlabel('Capabilities in one domain');save(fig,'E03-capability-setup','Capability setup scaling','G9 analysis','Complete setup costs for one domain; median and observed min–max (n=3).')
        cs=['D4-C8-B1','D4-C8-B4','D4-C8-B8','D4-C32-B32'];fig,ax=plt.subplots(figsize=(6.5,3.4));grouped(ax,['1','4','8','32*'],[[stat('routing',c,p,'upgrade') for c in cs] for p in P],'Complete upgrade gas');ax.set_xlabel('Replacement batch size (*C=32; otherwise C=8)');save(fig,'E04-upgrade-batch','Upgrade batch costs','G9 analysis','Deployment, admission and binding combined. Batch 32 also changes capability cardinality. Median and min–max (n=3).')
        fig,ax=plt.subplots(figsize=(6.5,3.4));grouped(ax,['1','4','8','32*'],[[stat('routing',c,p,'recovery') for c in cs] for p in P],'Recovery gas');ax.set_xlabel('Replacement batch size (*C=32)');save(fig,'E05-recovery-batch','Recovery batch costs','G9 analysis','Rollback plus revocation of replacement admission; median and observed min–max (n=3).')
        metrics=['w0','w0-observed','w1-zero-to-nonzero','w1-nonzero-to-nonzero','w2','w3-first-counter-write','w3-next-counter-write','w0-observation-failure']; labels=['W0','W0 + OH','W1\n0 → NZ','W1\nNZ → NZ','W2','W3\nfirst write','W3\nnext write','W0 +\nfailed OH'];fig,ax=plt.subplots(figsize=(8,3.7));grouped(ax,labels,[[stat('ladder','W0-W3',p,k) for k in metrics] for p in P],'Gas per operation');save(fig,'E06-workload-ladder','Matched workload ladder','G9 analysis','Same workload code, separate storage conditions (NZ = nonzero); median and min–max (n=3). W2 is external service read; W3 is stateful execution.')
        for family,cell,name in [('hermeneia','lazy-settlement','Hermeneia'),('uniswap','exact-input-swap','Uniswap')]:
            fig,axs=plt.subplots(1,2,figsize=(8,3.7),gridspec_kw={'width_ratios':[1,1.25]}); grouped(axs[0],['Setup','Upgrade'],[[stat(family,cell,p,k) for k in ['setup','upgrade']] for p in P],'Gas');grouped(axs[1],['V1','V2','Restored\nV1','Recovery'],[[stat(family,cell,p,k) for k in ['execute-v1','execute-v2','execute-restored','recovery']] for p in P],'Gas');axs[0].get_legend().remove();axs[1].get_legend().remove();axs[0].set_title('One-time costs');axs[1].set_title('Execution / recovery');fig.legend(*axs[0].get_legend_handles_labels(),loc='upper center',ncol=3,frameon=False);fig.subplots_adjust(top=.8);save(fig,'E07-hermeneia-lifecycle' if family=='hermeneia' else 'E08-uniswap-lifecycle',name+' lifecycle costs','G9 analysis', 'Complete application setup and upgrade, three executed stages and recovery; median and min–max (n=3). Execution stages have different business state; do not infer V2 optimization from the raw difference.')
        fig,ax=plt.subplots(figsize=(6.3,3.4));c='D4-C8-B1';ks=['execute-v1','execute-v2'];grouped(ax,['V1','V2'],[[stat('routing',c,p,k) for k in ks] for p in ['care-v2','care-integrity']],'Gas per execution',['CARE','Integrity CARE']);save(fig,'E09-integrity-execution','Integrity overhead','G9 analysis','Optional adapter, matched D4-C8-B1 workload; median and min–max (n=3).')
        fig,ax=plt.subplots(figsize=(6.5,3.6));grouped(ax,['Setup','Upgrade','Recovery'],[[stat('routing',c,p,k) for k in ['setup','upgrade','recovery']] for p in ['care-v2','care-integrity']],'Gas',['CARE','Integrity CARE']);save(fig,'E10-integrity-lifecycle','Integrity lifecycle costs','G9 analysis','Includes approval steps in enhanced profile; median and min–max (n=3).')
        fig,axs=plt.subplots(1,2,figsize=(8,3.2));
        for ax,role,cs,ns in [(axs[0],'SS',['SS-N1-B1','SS-N16-B16','SS-N64-B16','SS-N128-B16'],[1,16,64,128]),(axs[1],'SA',['SA-N2-B2','SA-N8-B8','SA-N16-B8'],[2,8,16])]:
            ss=[stat('migration',c,'care-v2-fixture','migration') for c in cs];v=[int(s['median']) for s in ss];ax.errorbar(ns,v,yerr=[[x-int(s['min']) for x,s in zip(v,ss)],[int(s['max'])-x for x,s in zip(v,ss)]],marker='o',color=COL[2],capsize=3);ax.set_xlabel('Records');ax.set_ylabel('Migration gas');ax.set_title(role);fmt(ax);ax.set_xticks(ns)
        save(fig,'E11-migration-scaling','SS and SA migration scaling','G9 analysis','Enumerable migration fixture, not full application state. SS batch ≤16; SA batch ≤8. Median and min–max (n=3).')
        fig,ax=plt.subplots(figsize=(5.3,3.4)); cs=['SS-N128-B16','SS-N128-B64'];grouped(ax,['16','64'],[[stat('migration',c,'care-v2-fixture','migration') for c in cs]],'Migration gas',['128 records']);ax.set_xlabel('Records per copy batch');save(fig,'E12-migration-batch','Migration batching','G9 analysis','Fixed 128 records, eight vs two copy transactions, median and min–max (n=3).')
        # Analytic boundaries: use all predeclared N1=N2 conditions, no recovery.
        fig,axs=plt.subplots(1,2,figsize=(8,3.4));
        for ax,fam in zip(axs,['hermeneia','uniswap']):
            for j,base in enumerate(P[:2]):
                rows=sorted((r for r in a['comparisons'] if r['family']==fam and r['baseline']==base and r['n1']==r['n2'] and r['recoveries']==0),key=lambda r:r['n1']);assert all(r['algebraicBoundary']['relation']=='U >=' for r in rows)
                ax.plot([2*r['n1'] for r in rows],[int(r['algebraicBoundary']['value']) for r in rows],marker=['o','s'][j],color=COL[j],linestyle=['-','--'][j],label=LABEL[j]);
            ax.set_xscale('symlog',linthresh=1000);ax.set_xticks([0,1000,10000,100000],['0','1k','10k','100k']);ax.set_yscale('symlog',linthresh=100);ax.set_ylim(bottom=0);ax.set_xlabel('Total executions (half V1, half V2)');ax.set_ylabel('Minimum upgrades');ax.set_title(fam.capitalize());fmt(ax);ax.legend(frameon=False)
        save(fig,'E13-application-break-even','Application lifecycle break-even','G9 analysis/comparisons','Analytic thresholds using median coefficients, no recovery, not measured repeated upgrades. Symlog axes include zero. Feasibility constraints are enforced.')
        fig,ax=plt.subplots(figsize=(7.0,3.5));rs=report('routing-evolution')['data'];ss=['S01-add-capability','S02-add-preallocated-domain','S03-local-replacement','S09-0-1'];lookup={(r['profile'],r['scenario']):r for r in rs};grouped(ax,['Add capability','Activate domain','Replace EM','Two updates'],[[len(lookup[p,s]['delta']['changed']) for s in ss] for p in P],'Changed snapshot fields');save(fig,'E14-change-locality','Common configuration locality','G7 routing-evolution','Count of observed net changes, not EVM SSTORE counts. All expected frame checks pass; no exclusive CARE advantage in these common operations.')
        fig,ax=plt.subplots(figsize=(6.8,3.5));grouped(ax,['Add capability','Add domain*','Replace EM','Two updates'],[[int(lookup[p,s]['cost']['gas'])+(int(lookup[p,s]['preallocatedDomainCost']['gas']) if s==ss[1] and lookup[p,s].get('preallocatedDomainCost') else 0) for s in ss] for p in P],'Gas');save(fig,'E15-change-cost','Configuration change costs','G7 routing-evolution','Single observed trace per profile. *Includes recorded deployment of preallocated RA when applicable. S03 uses already deployed replacement module; not complete G9 upgrade.')
        co=report('source-coupling')['profiles'];lookup2={r['profile']:r for r in co};fig,ax=plt.subplots(figsize=(5.8,3.4));grouped(ax,['Unique files','Local import edges'],[[lookup2[p]['uniqueFiles'],lookup2[p]['uniqueLocalImportEdges']] for p in P],'Count');save(fig,'E16-source-coupling','Routing source dependencies','G7 source-coupling','Source-import closure of selected routing roots; organization-dependent metric, not a general maintainability measure.')
        rows=report('concern-placement')['data'];fig,ax=plt.subplots(figsize=(6.8,3.5));grouped(ax,['Physical owners','Logical edges','Runtime self-call edges'],[[r['distinctOwners'],len(r['logicalEdges']),len(r['selfCalls'])] for r in rows],'Count',['Separated','SS inline','SA inline','OH inline']);save(fig,'E17-concern-placement','Concern placement measures','G7 concern-placement','Seven owners in full fixture because two RAs; equal logical edge counts. Runtime call edges are declared fixture relationships, not a full dynamic trace.')
        fig,ax=plt.subplots(figsize=(6.8,3.5));grouped(ax,['SS parameter','SA parameter','OH destination'],[[r['cost'][k]['transactions'] for k in ['ss','sa','oh']] for r in rows],'Transactions',['Separated','SS inline','SA inline','OH inline']);save(fig,'E18-concern-change','Concern configuration transactions','G7 concern-placement','Equal transaction counts in these controls; independent physical deployment does not inherently reduce transaction count.')
        stages=['before','committed','afterRollback','final'];labs=['Before','V2 committed','Rollback','V1 committed'];
        r=next(r for r in report('hermeneia-rollback')['rows'] if r['profile']=='care-v2');fig,axs=plt.subplots(1,2,figsize=(8,3.4));
        for j,k in enumerate(['buyerMoney','sellerMoney','feeMoney']):axs[0].plot(labs,[int(r[s][k]) for s in stages],marker='o',color=COL[j],label={'buyerMoney':'Buyer','sellerMoney':'Seller','feeMoney':'Fee'}[k]);
        axs[0].legend(frameon=False);axs[0].set_ylabel('Token units');fmt(axs[0]);axs[1].plot(labs,[int(r[s]['buyerNFT']) for s in stages],marker='s',color=COL[2]);axs[1].set_ylabel('Buyer NFT units');fmt(axs[1]);axs[1].set_yticks([0,1,2,3,4]);
        for ax in axs:ax.tick_params(axis='x',rotation=20)
        save(fig,'E19-hermeneia-rollback','Hermeneia committed-state preservation','G8 hermeneia-rollback','CARE trace shown; same business outcome across matched profiles. Committed payment and NFT balances survive restoration of V1; consumed voucher remains consumed.')
        r=next(r for r in report('uniswap-rollback')['rows'] if r['profile']=='care-v2');fig,ax=plt.subplots(figsize=(6.3,3.4));
        for j in (0,1):ax.plot(labs,[int(r[s]['reserves'][j]) for s in stages],marker=['o','s'][j],color=COL[j],label=f'Reserve {j}');
        ax.legend(frameon=False);ax.set_ylabel('Token units');fmt(ax);save(fig,'E20-uniswap-rollback','Uniswap committed-state preservation','G8 uniswap-rollback','CARE trace shown; identical reserve outcomes across matched profiles. Code rollback does not undo committed swaps.')
        fig,ax=plt.subplots(figsize=(6.6,3.5));traces=report('differential')['evidence'];
        def counts(p):
            steps=[s for r in traces if r['profile']==p for s in r['steps']];return [sum(s['outcome']=='accepted' for s in steps),sum(s['outcome']!='accepted' for s in steps)]
        grouped(ax,['Accepted','Rejected'],[counts(p) for p in P],'Profile-operation checks');save(fig,'E21-differential','Differential conformance coverage','G5.1 differential','1,060 operations per profile; rejected operations are expected negative cases. Selected mutations: 12/12 killed, not exhaustive fault coverage.')
        fig,ax=plt.subplots(figsize=(5.8,3.4));f=m['verification']['formal'];grouped(ax,['Smoke','Full'],[[f[k]['generated'] for k in ['smoke','full']],[f[k]['distinct'] for k in ['smoke','full']]],'States',['Generated','Distinct']);ax.set_yscale('log');ax.set_ylim(100,30000000);ax.set_yticks([100,1000,10000,100000,1000000,10000000]);ax.yaxis.set_major_formatter(FuncFormatter(lambda v,_:f'{v:,.0f}'));save(fig,'E22-formal-coverage','Bounded TLC coverage','G10 formal logs','Logarithmic axis; queue empty in both runs. Counts characterize finite model exploration only.')
        fig,ax=plt.subplots(figsize=(8.1,5.0));ax.set_xlim(-.55,5.55);ax.set_ylim(13,.0);ax.axis('off')
        lanes=['Client','RK','RA','EM code','SS / SA','OH']
        for i,name in enumerate(lanes):
            ax.text(i,.55,name,ha='center',va='center',bbox=dict(boxstyle='round,pad=.35',fc='#edf2f5',ec='#536475'),fontsize=10)
            ax.plot([i,i],[1,12.5],color='#a0aab3',linestyle='--',linewidth=.8,zorder=0)
        def msg(i,j,y,text,ret=False):
            ax.annotate('',(j,y),(i,y),arrowprops=dict(arrowstyle='->',color='#536475',lw=1,linestyle='--' if ret else '-'))
            ax.text((i+j)/2,y-.19,text,ha='center',va='bottom',fontsize=8,bbox=dict(fc='white',ec='none',pad=.3))
        msg(0,1,2,'executeObserved(d,c,payload)');msg(1,2,3,'resolve(c)');msg(2,1,4,'target address',True);msg(1,3,5,'delegatecall(payload)');msg(3,4,6.1,'business API (caller = RK)');msg(4,3,7.1,'result',True);msg(3,1,8.2,'return data',True);msg(1,5,9.3,'record(d,c,actor,resultHash)');msg(5,1,10.3,'success / handled revert',True);msg(1,0,11.4,'result',True)
        save(fig,'A13-execution-sequence-lanes','CARE execution sequence with lifelines','G3 RuntimeKernel.executeObserved','Successful business path with optional observation; failed business calls bubble reverts and skip subsequent observation. EM lane denotes code executed in RK context, not a separate caller.')
        fig,ax=plt.subplots(figsize=(6.3,3.4));cases=[('routing','D4-C8-B1'),('hermeneia','lazy-settlement'),('uniswap','exact-input-swap')];sets=[]
        for p in P[:2]:
            sets.append([100*(int(stat(f,c,'care-v2','execute-v1')['median'])/int(stat(f,c,p,'execute-v1')['median'])-1) for f,c in cases])
        grouped(ax,['Compute W0','Hermeneia','Uniswap'],sets,'CARE minus baseline (%)',LABEL[:2]);ax.axhline(0,color='#263740',linewidth=.8);ax.yaxis.set_major_formatter(FuncFormatter(lambda v,_:f'{v:.1f}'));save(fig,'E23-relative-overhead','Relative runtime overhead','G9 analysis','Relative difference of the two medians, for V1 of each workload. Negative values mean CARE used less gas. Not a paired confidence interval.')
        fig,ax=plt.subplots(figsize=(6.8,3.5));c='D4-C8-B1'
        for j,p in enumerate(P[:2]):
            rows=sorted((r for r in a['comparisons'] if r['family']=='routing' and r['cell']==c and r['baseline']==p and r['n1']==r['n2'] and r['recoveries']==0),key=lambda r:r['n1']);assert all(r['algebraicBoundary']['relation']=='U >=' for r in rows)
            ax.plot([2*r['n1'] for r in rows],[int(r['algebraicBoundary']['value']) for r in rows],marker=['o','s'][j],color=COL[j],linestyle=['-','--'][j],label=LABEL[j])
        ax.set_xscale('symlog',linthresh=1000);ax.set_xticks([0,1000,10000,100000],['0','1k','10k','100k']);ax.set_yscale('symlog',linthresh=100);ax.set_ylim(bottom=0);ax.set_xlabel('Total executions (half V1, half V2)');ax.set_ylabel('Minimum upgrades');fmt(ax);ax.legend(frameon=False);save(fig,'E24-routing-break-even','Routing lifecycle break-even','G9 analysis/comparisons','D4-C8-B1, no recovery. Analytic thresholds from median coefficients, not repeated-upgrade experiments.')
        catalog.sort(key=lambda r:r['id'])
        # Export the exact selected analysis and source manifest, plus tidy figure data.
        (out/'analysis.json').write_bytes(z.read(paths[0]));(out/'summary.csv').write_bytes(z.read(paths[0].replace('analysis.json','summary.csv')))
        (out/'evidence-manifest.json').write_bytes(z.read('manifest.json'))
        (out/'figure-catalog.json').write_text(json.dumps({'measuredHead':m['head'],'evidenceZipSHA256':hashlib.sha256(args.evidence.read_bytes()).hexdigest(),'matplotlib':matplotlib.__version__,'graphviz':subprocess.check_output(['dot','-V'],stderr=subprocess.STDOUT,text=True).strip(),'figures':sorted(catalog,key=lambda r:r['id'])},indent=2)+'\n')
        (out/'FIGURES.md').write_text('# CARE revision figure catalog\n\nMeasured commit: `'+m['head']+'`\n\nPDF = vector for LaTeX; SVG = editable vector; PNG = 300 dpi preview. DOT files are diagram sources. IDs are stable asset names, not manuscript numbering. Error bars are observed minimum and maximum, not confidence intervals. G7/G8 single-trace figures are labeled as such.\n\n'+'\n\n'.join(f"## {r['id']} — {r['title']}\n\nSource: {r['source']}.\n\n{r['caption']}\n\n![{r['title']}]({r['id']}.png)" for r in catalog)+'\n')
        (out/'SHA256SUMS').write_text(''.join(f'{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n' for p in sorted(out.iterdir()) if p.is_file()))
        print(f'{len(catalog)} figures generated in {out}')

if __name__=='__main__': main()

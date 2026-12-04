#!/usr/bin/env python3
"""Reproduce the revision evidence on a single clean Git commit (Python stdlib)."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'results/revision-v2'
PROFILES = {'domain-keyed', 'hierarchical-shared', 'care-v2'}
REGRESSION = ['Architecture', 'Security', 'CoreV2', 'ModelConformance',
              'MatchedBaselines', 'BaselineDifferential', 'HermeneiaCaseStudy',
              'UniswapCaseStudy', 'ArchitecturalEvolution', 'ConcernPlacement', 'SecurityUpgrade']
PATTERNS = {
    'pilot': 'baselines/pilot-*/gas.json',
    'differential': 'baseline-validation/differential-*/differential.json',
    'mutation': 'baseline-validation/mutation-*/mutations.json',
    'hermeneia': 'case-studies/hermeneia-*/regression.json',
    'uniswap': 'case-studies/uniswap-*/regression.json',
    'source-coupling': 'architecture/source-coupling-*/evaluation.json',
    'routing-evolution': 'architecture/routing-evolution-*/evaluation.json',
    'concern-placement': 'architecture/concern-placement-*/evaluation.json',
    'hermeneia-evolution': 'architecture/hermeneia-evolution-*/evaluation.json',
    'uniswap-evolution': 'architecture/uniswap-evolution-*/evaluation.json',
    'integrity-and-migration': 'security/integrity-and-migration-*/evaluation.json',
    'hermeneia-rollback': 'security/hermeneia-rollback-*/evaluation.json',
    'uniswap-rollback': 'security/uniswap-rollback-*/evaluation.json',
    'smoke': 'formal/smoke-*/tlc.txt',
    'full': 'formal/full-*/tlc.txt',
    'core-g9': 'performance/core-*/measurements.json',
    'hermeneia-g9': 'performance/hermeneia-*/measurements.json',
    'uniswap-g9': 'performance/uniswap-*/measurements.json',
}


def need(ok, message):
    if not ok:
        raise RuntimeError(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def command_argv(argv):
    # Some pnpm installations provide a shell launcher without an executable
    # format recognized by execve. Bash handles that launcher just as a shell
    # invocation does. Keep arguments positional; never interpolate shell code.
    if argv[0] == 'pnpm':
        return ['bash', '-c', 'pnpm "$@"', 'pnpm', *argv[1:]]
    return argv


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def source_hashes(doc):
    return doc.get('sha256', doc.get('sourceHashes', {}))


def provenance(doc):
    g = doc.get('git')
    if isinstance(g, dict):
        return g['head'], g['status']
    if isinstance(g, str):  # G7 source-import tool; runner checks cleanliness around it
        return g, None
    return doc.get('gitHead', doc.get('gitCommit')), doc.get('gitStatus')


def snapshot_sources():
    # Include all measured source, tests, formal inputs, scripts, docs and dependency config.
    # Do not publish .env or hash secret material. Git cleanliness is checked separately.
    paths = subprocess.check_output(['git', 'ls-files', '-z'], cwd=ROOT).decode().split('\0')
    prefixes = ('contracts/', 'test/', 'formal/', 'scripts/', 'docs/')
    configs = {'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'hardhat.config.ts', 'tsconfig.json',
               'README.md', 'LICENSE', 'CITATION.cff', '.gitignore', 'requirements-figures.txt', 'run-evaluation.sh'}
    return {p: digest(ROOT / p) for p in paths if p and (p.startswith(prefixes) or p in configs)
            and (ROOT / p).is_file()}


def inspect_costs_and_deltas(obj, counts):
    if isinstance(obj, list):
        for item in obj:
            inspect_costs_and_deltas(item, counts)
    elif isinstance(obj, dict):
        if {'before', 'after', 'expected', 'changed', 'unchanged', 'unexpected'} <= obj.keys():
            b, a, e = (obj[k] for k in ('before', 'after', 'expected'))
            need(set(a) == set(b), 'snapshot key universe mismatch')
            changed = sorted(k for k in b if b[k] != a[k])
            need(changed == sorted(e) == obj['changed'], 'unexpected or missing delta')
            need(all(a[k] == v for k, v in e.items()), 'delta target mismatch')
            need(obj['unchanged'] == len(b) - len(changed) and obj['unexpected'] == 0, 'delta totals mismatch')
            counts['deltas'] += 1
        if {'transactions', 'gas', 'receipts', 'observedSigners', 'transactionTargets', 'deployments'} <= obj.keys():
            rs = obj['receipts']
            need(len(rs) == obj['transactions'], 'receipt count mismatch')
            need(len({r['hash'] for r in rs}) == len(rs), 'duplicate receipt within cost group')
            need(sum(int(r['gas']) for r in rs) == int(obj['gas']), 'cost sum mismatch')
            need(sorted({r['from'] for r in rs}) == obj['observedSigners'], 'signer mismatch')
            need(sorted({r['to'] for r in rs if r['to']}) == obj['transactionTargets'], 'target mismatch')
            need([r['created'] for r in rs if r['created']] == obj['deployments'], 'deployment mismatch')
            counts['costGroups'] += 1
            counts['receiptReferences'] += len(rs)
        for v in obj.values():
            inspect_costs_and_deltas(v, counts)


def verify_payloads(paths):
    """Independent checks of report structure and selected claims, not EVM replay."""
    docs = {k: load(p) for k, p in paths.items() if p.suffix == '.json'}
    d = docs['differential']
    need(d['status'] == 'passed-bounded-common-contract', 'differential status')
    traces = d['evidence']
    need(len(traces) == 15 and sum(t['operations'] for t in traces) == 3180, 'differential coverage')
    labels = {'directed', *(f'seed-{s}' for s in d['seeds'])}
    need(len(labels) == 5 and {t['label'] for t in traces} == labels, 'trace labels')
    for label in labels:
        group = [t for t in traces if t['label'] == label]
        need(len(group) == 3 and {t['profile'] for t in group} == PROFILES, 'trace profiles')
        def logical(t):
            return [{k: v for k, v in step.items() if k != 'txHash'} for step in t['steps']]
        for t in group:
            need(t['operations'] == len(t['steps']) == (36 if label == 'directed' else 256), 'trace length')
            for k in ('traceSha256', 'stateSequenceSha256', 'workloadBytecodeSha256', 'outcomes'):
                need(t[k] == group[0][k], f'differential mismatch: {label}/{k}')
            need(logical(t) == logical(group[0]), f'logical trace mismatch: {label}')
    m = docs['mutation']
    need(m['status'] == 'passed-selected-faults' and m['originalInputsUnchanged'], 'mutation status')
    need(m['summary'] == {'selected': 12, 'killed': 12, 'survived': 0, 'unresolved': 0, 'scorePercent': 100}, 'mutation summary')
    need(m['control']['build']['exitCode'] == m['control']['test']['exitCode'] == 0, 'control failure')
    need(set(m['control']['markers']['passed']) == PROFILES and not m['control']['markers']['mismatched'], 'control markers')
    mutants = {v['id']: v for v in m['mutants']}
    need(set(mutants) == {f'{prefix}-{i:02}' for prefix in ('FH', 'C') for i in range(1, 7)}, 'mutant IDs')
    need(len(m['results']) == 12 and {r['id'] for r in m['results']} == set(mutants), 'mutation coverage')
    for r in m['results']:
        affected = set(mutants[r['id']]['targets'])
        need(r['classification'] == 'killed' and r['build']['exitCode'] == 0 and r['test']['exitCode'] not in (0, None), 'mutation result')
        need(not any(r[s]['signal'] or r[s]['error'] for s in ('build', 'test')), 'mutation infrastructure failure')
        need(set(r['markers']['mismatched']) == affected and set(r['markers']['passed']) == PROFILES-affected and r['markers']['witnesses'], 'mutation witnesses')
    for name in ('hermeneia', 'uniswap'):
        app = docs[name]
        rows = app['completed']
        need(len(rows) == 12 and len(app['receipts']) == 18, f'{name} regression coverage')
        scenarios = {r['scenario'] for r in rows}
        need(len(scenarios) == 4, f'{name} scenario coverage')
        for scenario in scenarios:
            g = [r for r in rows if r['scenario'] == scenario]
            need(len(g) == 3 and {r['profile'] for r in g} == PROFILES, f'{name} profile coverage')
            need(all(r['facts'] == g[0]['facts'] for r in g), f'{name} business facts mismatch')
    need(len(docs['pilot']['records']) == 69, 'G5 pilot receipt coverage')
    counts = {'deltas': 0, 'costGroups': 0, 'receiptReferences': 0}
    for name in ('routing-evolution', 'concern-placement', 'hermeneia-evolution', 'uniswap-evolution',
                 'integrity-and-migration', 'hermeneia-rollback', 'uniswap-rollback'):
        inspect_costs_and_deltas(docs[name], counts)
    need(len(docs['routing-evolution']['data']) == 18, 'routing evolution coverage')
    need(len(docs['concern-placement']['data']) == 4, 'concern coverage')
    need(len(docs['hermeneia-evolution']['data']) == 6 and len(docs['uniswap-evolution']['data']['rows']) == 7, 'application evolution coverage')
    need(len(docs['integrity-and-migration']['rows']) == 6, 'security coverage')
    for name in ('hermeneia-rollback', 'uniswap-rollback'):
        rows = docs[name]['rows']
        need(len(rows) == 3 and {r['profile'] for r in rows} == PROFILES, 'rollback profile coverage')
        need(all(r['committed'] == r['afterRollback'] for r in rows), 'committed data changed by rollback')
    formal = {}
    for name in ('smoke', 'full'):
        p = paths[name]
        log = p.read_text()
        need('Model checking completed. No error has been found.' in log, f'{name} TLC completion')
        result = re.findall(r'(\d+) states generated, (\d+) distinct states found, 0 states left on queue\.', log)
        need(bool(result), f'{name} TLC queue not empty')
        generated, distinct = map(int, result[-1])
        need(distinct == {'smoke': 162, 'full': 34992}[name], f'{name} distinct state count changed')
        for filename in ('CARECoreV2.tla', f'CARECoreV2-{name}.cfg'):
            need(digest(p.parent / filename) == digest(ROOT / 'formal/v2' / filename), f'{name} model snapshot mismatch')
            need(digest(p.parent / filename) in (p.parent / 'metadata.txt').read_text(), 'TLC metadata hash absent')
        depth = re.findall(r'The depth of the complete state graph search is (\d+)\.', log)
        formal[name] = {'generated': generated, 'distinct': distinct, 'queue': 0, 'depth': int(depth[-1]) if depth else None}
    rows = [r for k in ('core-g9', 'hermeneia-g9', 'uniswap-g9') for r in docs[k]['rows']]
    receipts = [t for r in rows for p in r['phases'] for t in p['receipts']]
    need(len(rows) == 135 and len({t['hash'] for t in receipts}) == len(receipts), 'G9 fixture count or cross-fixture duplicate receipts')
    return {'differentialTraces': len(traces), 'differentialOperations': 3180, 'selectedMutantsKilled': 12,
            'applicationScenarios': 24, **counts, 'formal': formal, 'g9Fixtures': len(rows), 'g9Receipts': len(receipts)}


def verify_analysis(paths, a):
    """Recalculate phase aggregates, medians and sensitivity boundaries in Python."""
    groups = {}
    for key in ('core-g9', 'hermeneia-g9', 'uniswap-g9'):
        for r in load(paths[key])['rows']:
            gas = {p['name']: sum(int(t['gas']) for t in p['receipts']) for p in r['phases']}
            intrinsic = {p['name']: sum(4*t['zeroBytes'] + 16*t['nonzeroBytes'] for t in p['receipts']) for p in r['phases']}
            if r['family'] in ('routing', 'hermeneia', 'uniswap'):
                gas['upgrade'] = gas['deploy-v2'] + gas['admit-v2'] + gas['replace'] + gas.get('approve-v2', 0)
                gas['recovery'] = gas['rollback'] + gas['revoke-v2'] + gas.get('revoke-approval', 0)
                gas['measuredPath'] = sum(gas[p['name']] for p in r['phases'])
            elif r['family'] == 'migration':
                gas['migration'] = sum(v for k, v in gas.items() if k.startswith('copy-') or k in ('deploy-destination', 'begin', 'commit'))
            groups.setdefault((r['family'], r['cell'], r['profile']), []).append((r['repeat'], gas, intrinsic))
    summaries = {(s['family'],s['cell'],s['profile']):s for s in a['summary']}
    need(len(a['summary']) == len(summaries) == len(groups) == 45 and set(summaries) == set(groups), 'analysis group coverage')
    checked = 0
    for k, rows in groups.items():
        rows.sort(key=lambda r:r[0])
        need([r[0] for r in rows] == [0,1,2], 'analysis repeat IDs')
        for name, pos in (('gas',1),('calldataIntrinsicComponent',2)):
            ref = summaries[k][name]
            need(set(ref) == set(rows[0][pos]), 'phase coverage')
            for metric, stat in ref.items():
                xs = [r[pos][metric] for r in rows]
                need(stat == {'n':3,'min':str(min(xs)),'median':str(sorted(xs)[1]),'max':str(max(xs)),'samples':list(map(str,xs))}, 'summary arithmetic')
                checked += 1
    count = 0
    seen = set()
    for c in a['comparisons']:
        k = (c['family'],c['cell'])
        identity = (*k,c['baseline'],c['n1'],c['n2'],c['recoveries'])
        need(identity not in seen, 'duplicate sensitivity condition'); seen.add(identity)
        n1,n2,r = c['n1'],c['n2'],c['recoveries']
        need((n1,n2) in ((0,0),(100,0),(0,100),(500,500),(5000,5000),(50000,50000)) and r in (0,1,10), 'unknown sensitivity condition')
        need(c['baseline'] in PROFILES-{'care-v2'}, 'unknown baseline')
        def coeff(profile):
            return [int(summaries[(*k,profile)]['gas'][phase]['median']) for phase in ('setup','execute-v1','execute-v2','upgrade','recovery')]
        x,y = coeff('care-v2'),coeff(c['baseline'])
        ds,de1,de2,du,dr = (i-j for i,j in zip(x,y))
        need([int(c[f]) for f in ('deltaSetup','deltaExecutionV1','deltaExecutionV2','deltaUpgrade','deltaRecovery')] == [ds,de1,de2,du,dr], 'sensitivity coefficients')
        low = max(r, int(n2>0)); fixed = ds+n1*de1+n2*de2+r*dr
        need(c['minimumFeasibleUpgrades'] == low, 'minimum feasible upgrade count')
        if du < 0:
            boundary = {'relation':'U >=','value':str(max(low, -((-fixed)//(-du))))}
        elif du == 0:
            boundary = {'relation':'all feasible U' if fixed<=0 else 'no feasible U'}
        elif fixed+low*du > 0:
            boundary = {'relation':'no feasible U'}
        else:
            boundary = {'relation':'U <=','value':str((-fixed)//du)}
        need(c['algebraicBoundary'] == boundary, 'break-even boundary arithmetic')
        need([q['upgrades'] for q in c['scenarios']] == [u for u in (0,1,10,100,1000) if u>=low], 'feasible grid')
        for q in c['scenarios']:
            def total(co): return sum(i*j for i,j in zip(co,(1,n1,n2,q['upgrades'],r)))
            need((int(q['care']),int(q['baseline']),int(q['difference'])) == (total(x),total(y),total(x)-total(y)), 'scenario arithmetic')
            count += 1
    need(len(seen) == 396 and count == 1496, 'sensitivity coverage')
    need(len(a['inputs']) == 3, 'analysis input coverage')
    for item,key in zip(a['inputs'],('core-g9','hermeneia-g9','uniswap-g9')):
        need(item['sha256'] == digest(paths[key]), 'analysis input digest')
    return {'recomputedStatisticalSummaries': checked, 'feasibleScenarioEvaluations': count}


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('tlc_jar', type=Path)
    parser.add_argument('--hermeneia-archive', type=Path, help='original pinned source ZIP, not the adapted repository')
    args = parser.parse_args()
    jar = args.tlc_jar.expanduser().resolve()
    need(jar.is_file(), f'missing TLC jar: {jar}')
    need(not git('status', '--porcelain'), 'commit changes and move patch files outside the repository first')
    need((ROOT / 'node_modules').is_dir(), 'install with pnpm install --frozen-lockfile first')
    head = git('rev-parse', 'HEAD')
    source = snapshot_sources()
    frozen = load(ROOT / 'docs/revision/G9_FROZEN_INPUTS.json')
    need(len(frozen['sha256']) == 91, 'G9 frozen-input manifest incomplete')
    for name, expected in frozen['sha256'].items():
        need(source.get(name) == expected, f'G9 frozen input changed: {name}; audit the change before rerunning')
    root = BASE / 'audit'; root.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='g10-', dir=root))
    manifest = {'schema': 'care-g10-v1', 'status': 'running', 'head': head, 'sourceSHA256': source,
                'tlcJarSHA256': digest(jar), 'frozenG9Head': frozen['measuredHead'], 'frozenG9InputsVerified': len(frozen['sha256']), 'commands': [], 'reports': {}, 'limitations': [
                    'Local reproducibility run; not an independent external replication.',
                    'Bounded model and selected tests, not EVM verification or security certification.',
                    'Original Hermeneia standalone suite and original Uniswap test suite are not run by this harness.',
                    'Full reviewer text, rendered manuscript, license distribution and Zenodo record require separate review.']}
    path = out / 'manifest.json'
    def save():
        path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + '\n')
    def clean():
        need(git('rev-parse', 'HEAD') == head and not git('status', '--porcelain'), 'source commit or cleanliness changed during run')
        need(snapshot_sources() == source, 'tracked source hashes changed during run')
    def stage(name, argv, keys=(), count=None, g9=False):
        argv = command_argv(argv)
        clean()
        before = {k: set(BASE.glob(PATTERNS[k])) for k in keys}
        log = out / f'{name}.log'
        env = dict(os.environ, NO_COLOR='1', FORCE_COLOR='0')
        env.pop('CARE_G9', None); env.pop('CARE_G51_MODE', None)
        if g9: env['CARE_G9'] = '1'
        rec = {'name': name, 'argv': argv, 'CARE_G9': g9, 'log': str(log.relative_to(ROOT))}
        manifest['commands'].append(rec); save()
        print(f'\n[G10] {name}', flush=True)
        with log.open('w') as stream:
            proc = subprocess.Popen(argv, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
            for line in proc.stdout:
                stream.write(line); print(line, end='', flush=True)
            rec['exitCode'] = proc.wait()
        rec['logSHA256'] = digest(log); save()
        need(rec['exitCode'] == 0, f'{name} failed: {log}')
        if count is not None:
            need(re.search(rf'\b{count} passing\b', log.read_text()), f'{name}: expected {count} passing')
        clean()
        for k in keys:
            fresh = set(BASE.glob(PATTERNS[k])) - before[k]
            need(len(fresh) == 1, f'{name}: expected one new {k} report, got {len(fresh)}')
            p = fresh.pop()
            manifest['reports'][k] = {'path': str(p.relative_to(ROOT)), 'sha256': digest(p)}
        save()
    try:
        save()
        manifest['toolchain'] = {name: subprocess.check_output(command_argv(cmd), cwd=ROOT, text=True, stderr=subprocess.STDOUT).strip()
                                 for name, cmd in [('node', ['node','--version']), ('pnpm', ['pnpm','--version']), ('java',['java','-version'])]}
        stage('dependencies', ['pnpm', 'install', '--frozen-lockfile'])
        dependencies = load(ROOT / 'package.json')['devDependencies']
        manifest['installedDirectDependencies'] = {}
        for name, expected in dependencies.items():
            actual = load(ROOT / 'node_modules' / name / 'package.json')['version']
            need(actual == expected, f'dependency version mismatch: {name}')
            manifest['installedDirectDependencies'][name] = actual
        stage('clean-build', ['pnpm', 'run', 'clean'])
        stage('check', ['pnpm', 'run', 'check'])
        # Hardhat 3 build-info records the compiler and actual standard JSON input.
        builds = []
        for p in sorted((ROOT / 'artifacts/build-info').glob('*.json')):
            if p.name.endswith('.output.json'): continue
            b = load(p)
            if 'input' not in b: continue
            cfg = b['input']['settings']
            need(b['solcVersion'] == '0.8.28' and cfg.get('evmVersion') == 'cancun', 'unexpected build-info compiler or EVM target')
            need(cfg['optimizer']['enabled'] is True and cfg['optimizer']['runs'] == 200, 'unexpected build-info optimizer')
            builds.append({'path': str(p.relative_to(ROOT)), 'sha256': digest(p), 'solcVersion': b['solcVersion'],
                           'solcLongVersion': b.get('solcLongVersion'), 'evmVersion': cfg['evmVersion'], 'optimizerRuns': 200})
            # Keep copies because artifacts are ignored and may be regenerated later.
            (out / 'build-info').mkdir(exist_ok=True)
            (out / 'build-info' / p.name).write_bytes(p.read_bytes())
        need(bool(builds), 'no standard-input build-info found; inspect Hardhat artifacts before claiming compiler provenance')
        manifest['buildInfo'] = builds
        stage('formal-smoke', ['bash','scripts/run-formal-v2.sh',str(jar),'smoke'], ['smoke'])
        stage('formal-full', ['bash','scripts/run-formal-v2.sh',str(jar),'full'], ['full'])
        regression_keys = [k for k in PATTERNS if k not in ('mutation','source-coupling','smoke','full','core-g9','hermeneia-g9','uniswap-g9')]
        stage('regression', ['pnpm','exec','hardhat','test','nodejs',*[f'test/{n}.test.ts' for n in REGRESSION]], regression_keys, 92)
        g4 = (out / 'regression.log').read_text()
        for label, n in [('directed',32),('seed=1128354373',100),('seed=20261204',100),('seed=2654435769',100),('A-then-B',6),('B-then-A',6)]:
            need(f'[G4] {label} operations={n} ' in g4, f'missing G4 trace: {label}')
        stage('mutation', ['node','scripts/run-g51-mutations.mjs'], ['mutation'])
        stage('coupling', ['node','scripts/g7-source-coupling.mjs'], ['source-coupling'])
        stage('performance', ['pnpm','exec','hardhat','test','nodejs','test/LifecycleBenchmark.test.ts','test/HermeneiaCaseStudy.test.ts','test/UniswapCaseStudy.test.ts'], ['core-g9','hermeneia-g9','uniswap-g9'], 166, True)
        paths = {k: ROOT / r['path'] for k, r in manifest['reports'].items()}
        for k,p in paths.items():
            if p.suffix != '.json':
                continue
            doc = load(p)
            h, status = provenance(doc)
            need(h == head and status in ('', None), f'{k}: wrong commit or dirty source')
            hashes = source_hashes(doc)
            need(bool(hashes), f'{k}: missing source hashes')
            for name, expected in hashes.items():
                need(source.get(name) == expected, f'{k}: source hash mismatch: {name}')
        for k in ('smoke','full'):
            need(digest(jar) in (paths[k].parent / 'metadata.txt').read_text(), f'{k}: TLC jar hash mismatch')
        manifest['verification'] = verify_payloads(paths)
        upstream = load(paths['uniswap'])['upstream']
        for name, expected in upstream['sha256'].items():
            need(digest(ROOT / 'node_modules/@uniswap/v2-core' / name) == expected, f'Uniswap upstream hash mismatch: {name}')
        manifest['upstreamUniswapFilesVerified'] = len(upstream['sha256'])
        prov = load(ROOT / 'contracts/case-studies/hermeneia/PROVENANCE.json')
        manifest['hermeneiaArchive'] = 'not supplied; original archive audit remains separate'
        if args.hermeneia_archive:
            p = args.hermeneia_archive.expanduser().resolve()
            need(digest(p) == prov['archiveSHA256'], 'Hermeneia archive hash mismatch')
            with zipfile.ZipFile(p) as z:
                for name, expected in prov['upstreamSourceSHA256'].items():
                    need(hashlib.sha256(z.read('Hermeneia-Protocol-main/' + name)).hexdigest() == expected, f'Hermeneia upstream mismatch: {name}')
            manifest['hermeneiaArchive'] = {'sha256': digest(p), 'filesVerified': len(prov['upstreamSourceSHA256'])}
        analysis = out / 'analysis'
        stage('analysis', ['node','scripts/g9-analyze.mjs',*[str(paths[k].relative_to(ROOT)) for k in ('core-g9','hermeneia-g9','uniswap-g9')],str(analysis.relative_to(ROOT))])
        a = load(analysis / 'analysis.json')
        need(len(a['summary']) == 45 and len(a['comparisons']) == 396 and a['fixtures'] == 135, 'G9 analysis coverage')
        manifest['verification'].update(verify_analysis(paths, a))
        manifest['verification'].update({'g9Groups': len(a['summary']), 'sensitivityConditions': len(a['comparisons'])})
        # Hash all selected run directories, not unrelated historical outputs. Include raw logs and snapshots.
        artifacts = [p for d in {p.parent for p in paths.values()} for p in d.rglob('*') if p.is_file() and 'states' not in p.relative_to(d).parts]
        artifacts += [p for p in out.rglob('*') if p.is_file() and p != path]
        manifest['evidenceSHA256'] = {str(p.relative_to(ROOT)): digest(p) for p in sorted(set(artifacts))}
        clean()
        manifest['status'] = 'passed-local-reproduction'
        save()
        # The bundle contains selected runs and the exact hashed source (no .env, .git or node_modules).
        bundle = out / 'g10-evidence.zip'
        with zipfile.ZipFile(bundle, 'x', compression=zipfile.ZIP_DEFLATED) as z:
            z.write(path, 'manifest.json')
            for name in manifest['evidenceSHA256']:
                z.write(ROOT / name, name)
            for name in source:
                z.write(ROOT / name, 'source/' + name)
        print(f'\n[G10] PASS: {path.relative_to(ROOT)}', flush=True)
        print(f'[G10] SEND THIS ZIP: {bundle.resolve()}', flush=True)
    except BaseException as e:
        manifest['status'] = 'failed-or-incomplete'; manifest['error'] = str(e); save()
        print(f'\n[G10] INCOMPLETE: {path.relative_to(ROOT)}', flush=True)
        raise


if __name__ == '__main__':
    run()

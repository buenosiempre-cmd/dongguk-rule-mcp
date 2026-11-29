#!/usr/bin/env python3
"""Build an opt-in JEV artifact using only repository public train46/dev25."""
import argparse, hashlib, json, os, subprocess, sys, time
from pathlib import Path

p=argparse.ArgumentParser();p.add_argument('--cache',required=True);p.add_argument('--output-dir',required=True)
a=p.parse_args();root=Path(__file__).resolve().parents[1];cache=Path(a.cache).resolve();out=Path(a.output_dir).resolve()
if out.exists():raise SystemExit('OUTPUT_DIRECTORY_EXISTS')
out.mkdir(parents=True);start=time.monotonic()
env=dict(os.environ);env['HF_HUB_OFFLINE']='1';env['TRANSFORMERS_OFFLINE']='1'
with (out/'collect.log').open('w') as log:
 subprocess.run(['node',str(root/'scripts/collect-jev-evidence.js'),'--corpus-dir',str(cache),'--vector-dir',str(cache),'--key-encoding','single','--output',str(out/'evidence.json')],cwd=root,env=env,stdout=log,stderr=log,check=True)
with (out/'evaluate.log').open('w') as log:
 subprocess.run([sys.executable,str(root/'scripts/evaluate-jev.py'),'--evidence',str(out/'evidence.json'),'--output',str(out/'report.json')],cwd=root,env=env,stdout=log,stderr=log,check=True)
r=json.loads((out/'report.json').read_text());model=r['model'];model['training']={k:r['metadata'][k] for k in ['corpusHash','vectorHash','sources','keyEncoding']};model['training']['evidenceSha256']=r['evidenceSha256'];model['scope']='Experimental development model; fitted on public train46/dev25 only. Not a legal confidence.'
modelpath=out/'model.json';modelpath.write_text(json.dumps(model,ensure_ascii=False,indent=2)+'\n')
summary={'elapsedSeconds':time.monotonic()-start,'modelBytes':modelpath.stat().st_size,'modelSha256':hashlib.sha256(modelpath.read_bytes()).hexdigest(),'fingerprint':model['fingerprint'],'trainingQuestions':71,'groups':r['groups'],'corpusHash':r['metadata']['corpusHash'],'vectorHash':r['metadata']['vectorHash'],'summary':r['summary'],'sensitivityC':r['sensitivityC'],'modelPath':str(modelpath)}
(out/'build-summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in summary.items() if k not in ['summary','sensitivityC']},ensure_ascii=False))

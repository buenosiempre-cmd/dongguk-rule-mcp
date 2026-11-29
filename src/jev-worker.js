'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { loadCorpus, corpusPath } = require('./corpus');
const { loadSemanticIndex } = require('./semantic');
const { createRetriever, experimentFingerprint, rerank } = require('./jev');

try {
  const started = performance.now();
  const corpus = loadCorpus(workerData.directory);
  const index = loadSemanticIndex(workerData.directory);
  const bytes = fs.readFileSync(workerData.modelPath);
  const artifact = JSON.parse(bytes);
  const fingerprint = experimentFingerprint(crypto.createHash('sha256')
    .update(fs.readFileSync(corpusPath(workerData.directory))).digest('hex'), index?.meta.vectorHash, false);
  if (artifact.fingerprint !== fingerprint) throw Error('JEV_FINGERPRINT_MISMATCH');
  if (!rerank([], artifact, fingerprint)) throw Error('JEV_MODEL_INVALID');
  const retriever = createRetriever(corpus, index, { extraDenseKeys: false });
  if (retriever.coverage.articles !== retriever.coverage.vectorArticles) throw Error('JEV_INDEX_MISMATCH');
  parentPort.postMessage({ ready: true, loadMs: performance.now() - started, modelBytes: bytes.length });
  parentPort.on('message', async ({ query, vector }) => {
    try {
      const gathered = await retriever.gather(query, async () => vector);
      const rules = rerank(gathered.candidates, artifact, fingerprint);
      if (!rules) throw Error('JEV_RESULT_INVALID');
      parentPort.postMessage({ rules: rules.map(rule => ({ ...rule, articles: rule.articles.map(a => ({
        article: a.article, position: retriever.docs[a.id].position, score: a.score,
      })) })) });
    } catch { parentPort.postMessage({ error: 'JEV_RETRIEVAL_FAILED' }); }
  });
} catch (error) { parentPort.postMessage({ error: /^JEV_[A-Z_]+$/.test(error.message) ? error.message : 'JEV_LOAD_FAILED' }); }

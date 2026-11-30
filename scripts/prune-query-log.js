#!/usr/bin/env node
'use strict';
const { main, codeOf } = require('./sync-query-log-notion');
// --prune never reads credentials or instantiates a network client.
main(['--prune', ...process.argv.slice(2)]).catch(e => { console.error(codeOf(e)); process.exitCode = 1; });

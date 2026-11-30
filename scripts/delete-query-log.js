#!/usr/bin/env node
'use strict';
const { main, codeOf } = require('./sync-query-log-notion');
// Local only by default. --notion explicitly requests remote archive too.
main(['--delete', ...process.argv.slice(2)]).catch(e => { console.error(codeOf(e)); process.exitCode = 1; });

'use strict';
const fs = require('node:fs');

const code = /^[APST][1-6]·R\d+·U\d+·P\d+·O\d+·E(?:100|[1-9]?\d)·M\d+·([YSN-]{3})$/;
const keys = { Y: 'yes', S: 'somewhat', N: 'no', '-': 'skipped' };

function summarize(input) {
  const questions = ['choicesMattered', 'understoodOutcome', 'wouldPlayTomorrow'];
  const counts = Object.fromEntries(questions.map(q => [q, { yes: 0, somewhat: 0, no: 0, skipped: 0 }]));
  const result = { sessions: 0, malformedLines: [], counts };
  input.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!/^Playtest code:|^[APST]\d+·|^\S+·R\d+·U/.test(line)) return;
    const match = code.exec(line.replace(/^Playtest code:\s*/, ''));
    if (!match) {
      result.malformedLines.push(index + 1);
      return;
    }
    result.sessions++;
    questions.forEach((q, i) => counts[q][keys[match[1][i]]]++);
  });
  return result;
}

if (require.main === module) {
  const result = summarize(fs.readFileSync(0, 'utf8'));
  console.log(JSON.stringify(result, null, 2));
  if (!result.sessions || result.malformedLines.length) process.exitCode = 1;
}
module.exports = { summarize };

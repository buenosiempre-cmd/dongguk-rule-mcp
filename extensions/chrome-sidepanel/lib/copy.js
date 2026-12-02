'use strict';

// Builds what the copy buttons put on the clipboard: the rule name, the
// article number and title, the text, and the revision date, as one block.
// Two forms are made from the same data. The plain text keeps a table as
// tab-separated rows, one line per table row. The HTML keeps it as a table
// with its merged cells, for pasting into a document. This module only builds
// strings; sidepanel.js writes them to the clipboard.
(function (root, factory) {
  const tables = typeof module === 'object' && module.exports ? require('./table') : root.DonggukRules.table;
  const api = factory(tables);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.copy = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (tables) {
  const text = value => (typeof value === 'string' ? value : '');

  function escapeHtml(value) {
    return text(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // A tab or a line break inside a cell would shift the columns of a pasted row.
  const oneLine = value => text(value).replace(/[\t\r\n]+/g, ' ').replace(/ {2,}/g, ' ').trim();

  // The full grid, row by row. A merged cell's text is in its first slot and
  // the slots it covers are empty, so every row has the same number of columns.
  function gridText(model) {
    const lines = [];
    const covered = new Set();
    model.rows.forEach((row, r) => {
      const cells = new Array(model.colCount).fill('');
      let c = 0;
      for (const cell of row) {
        while (covered.has(`${r},${c}`)) c++;
        cells[c] = oneLine(cell.text);
        for (let dr = 0; dr < cell.rowSpan; dr++) {
          for (let dc = 0; dc < cell.colSpan; dc++) if (dr || dc) covered.add(`${r + dr},${c + dc}`);
        }
        c += cell.colSpan;
      }
      lines.push(cells.join('\t'));
    });
    return lines.join('\n');
  }

  function gridHtml(model) {
    const rows = model.rows.map(row => {
      const cells = row.map(cell => {
        const tag = cell.header ? 'th' : 'td';
        const span = `${cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : ''}${cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : ''}`;
        return `<${tag}${span}>${escapeHtml(cell.text).replace(/\n/g, '<br>')}</${tag}>`;
      });
      return `<tr>${cells.join('')}</tr>`;
    });
    return `<table border="1" cellspacing="0" cellpadding="4">${rows.join('')}</table>`;
  }

  function tableForms(lines) {
    const model = tables.readTable(lines);
    if (model.kind === 'grid') return { text: gridText(model), html: gridHtml(model) };
    if (model.kind === 'rows') {
      return {
        text: model.lines.map(line => `${line.label}: ${line.text}`).join('\n'),
        html: `<ul>${model.lines.map(line => `<li><b>${escapeHtml(line.label)}</b> ${escapeHtml(line.text)}</li>`).join('')}</ul>`,
      };
    }
    if (model.kind === 'plain' && model.rows.length) {
      const plain = { rows: model.rows.map((row, r) => row.map(cell => ({ text: cell, rowSpan: 1, colSpan: 1, header: r === 0 }))), colCount: Math.max(...model.rows.map(row => row.length)) };
      return { text: gridText(plain), html: gridHtml(plain) };
    }
    return { text: '', html: '' };
  }

  // Article text as the panel shows it: paragraphs, and tables in between.
  function bodyForms(body) {
    const parts = [];
    for (const block of tables.blocks(body)) {
      if (block.type === 'table') parts.push(tableForms(block.lines));
      else parts.push({ text: block.text, html: `<p>${escapeHtml(block.text).replace(/\n/g, '<br>')}</p>` });
    }
    const kept = parts.filter(part => part.text);
    return { text: kept.map(part => part.text).join('\n\n'), html: kept.map(part => part.html).join('') };
  }

  // "제7조(운임의 지급)", and for an appendix "[별표 1] 국내 여비지급 구분표".
  function headingOf(part) {
    const label = text(part.label);
    const title = text(part.title);
    if (/^[\[〔<]/.test(label)) return [label, title].filter(Boolean).join(' ');
    return [label, title ? `(${title})` : ''].filter(Boolean).join('');
  }
  const datesOf = item => [text(item.revisedAt) ? `개정 ${text(item.revisedAt)}` : '', text(item.effectiveAt) ? `시행 ${text(item.effectiveAt)}` : ''].filter(Boolean).join(' · ');
  const ruleOf = name => (text(name) ? `「${text(name)}」` : '');

  function join(blocks) {
    const kept = blocks.filter(block => block && block.text);
    return { text: kept.map(block => block.text).join('\n\n'), html: kept.map(block => block.html).join('') };
  }

  const line = (value, bold) => (value ? { text: value, html: `<p>${bold ? '<b>' : ''}${escapeHtml(value)}${bold ? '</b>' : ''}</p>` } : null);

  function linkLine(url) {
    return text(url) ? { text: `원문: ${url}`, html: `<p>원문: <a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>` } : null;
  }

  // The appendices shown under an opened article.
  function annexBlocks(annexes) {
    return (Array.isArray(annexes) ? annexes : []).map(annex => join([
      line([text(annex.label), text(annex.title)].filter(Boolean).join(' '), true),
      bodyForms(annex.text),
    ]));
  }

  // One article. `source` says where it is from: { school, ruleName,
  // revisedAt, effectiveAt, url }. The school name and the link are given for
  // other universities only.
  function articleBundle(part, source = {}) {
    const title = [text(source.school), ruleOf(part.ruleName || source.ruleName), headingOf(part)].filter(Boolean).join(' ');
    const dates = datesOf({ revisedAt: part.revisedAt || source.revisedAt, effectiveAt: part.effectiveAt || source.effectiveAt });
    const head = join([line(title, true), line(dates)]);
    return join([
      { text: head.text.replace(/\n\n/g, '\n'), html: head.html },
      bodyForms(part.text),
      ...annexBlocks(part.annexes),
      linkLine(part.url || source.url),
    ]);
  }

  // A whole card: the source once, then each article, then for a delegation
  // comparison the rows read from the appendix.
  function cardBundle(card) {
    const parts = Array.isArray(card.parts) ? card.parts : [];
    const head = join([
      line([text(card.school), ruleOf(card.ruleName)].filter(Boolean).join(' '), true),
      line(datesOf(card)),
    ]);
    const blocks = [{ text: head.text.replace(/\n\n/g, '\n'), html: head.html }];
    for (const part of parts) {
      const ownRule = text(part.ruleName) && text(part.ruleName) !== text(card.ruleName) ? ruleOf(part.ruleName) : '';
      const own = join([
        line([ownRule, headingOf(part)].filter(Boolean).join(' '), true),
        line(card.sameSource ? '' : datesOf(part)),
      ]);
      blocks.push(join([
        { text: own.text.replace(/\n\n/g, '\n'), html: own.html },
        bodyForms(part.text),
        ...annexBlocks(part.annexes),
        card.sameSource ? null : linkLine(part.url),
      ]));
    }
    const rows = Array.isArray(card.appendixRows) ? card.appendixRows : [];
    if (rows.length) {
      const lines = rows.map(row => [text(row.matter), text(row.mark), text(row.meaning)].filter(Boolean).join(' · '));
      blocks.push({
        text: ['별표에서 읽은 행', ...lines.map(item => `- ${item}`)].join('\n'),
        html: `<p><b>별표에서 읽은 행</b></p><ul>${lines.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`,
      });
    } else if (Array.isArray(card.amounts) && card.amounts.length) {
      blocks.push({
        text: ['원문에 적힌 금액', ...card.amounts.map(item => `- ${item}`)].join('\n'),
        html: `<p><b>원문에 적힌 금액</b></p><ul>${card.amounts.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`,
      });
    }
    if (card.sameSource) blocks.push(linkLine(card.url));
    return join(blocks);
  }

  return { escapeHtml, gridText, gridHtml, tableForms, bodyForms, articleBundle, cardBundle };
});

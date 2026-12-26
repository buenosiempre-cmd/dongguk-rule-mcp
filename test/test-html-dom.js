'use strict';

const assert = require('node:assert/strict');
const { load } = require('../src/html-dom');

// 문서 순서로 찾고, 겹친 부모에서 찾은 요소는 한 번만 센다.
{
  const $ = load('<div class="a"><div class="a"><p>1</p></div><p>2</p></div><p>3</p>');
  assert.equal($('.a').find('p').text(), '12');
  assert.equal($('p').length, 3);
  assert.equal($('p').eq(1).text(), '2');
  assert.equal($('p').eq(-1).text(), '3');
  assert.equal($('p').eq(9).length, 0);
  assert.equal($('p').first().closest('.a')[0], $('.a')[1]);
}

// 속성·글자·HTML 읽기. 없는 값은 undefined 또는 null이다.
{
  const $ = load('<table><tr><td colspan=2 onclick="f(&quot;1&quot;)">제1조 &amp; <b>목적</b><!-- x --><td>&nbsp;</table>');
  const cell = $('td').first();
  assert.equal(cell.attr('colspan'), '2');
  assert.equal(cell.attr('onclick'), 'f("1")');
  assert.equal(cell.attr('toString'), undefined);
  assert.equal(cell.text(), '제1조 & 목적');
  assert.equal(cell.html(), '제1조 &amp; <b>목적</b><!-- x -->');
  assert.equal($.html(cell), '<td colspan="2" onclick="f(&quot;1&quot;)">제1조 &amp; <b>목적</b><!-- x --></td>');
  assert.equal($('tr').children('td').length, 2);
  assert.equal($('.none').html(), null);
  assert.equal($('.none').attr('id'), undefined);
  assert.equal($('.none').text(), '');
}

// 고치기: 복제본을 고쳐도 원본은 그대로이고, 끼운 뒤에도 앞뒤 연결이 맞는다.
{
  const $ = load('<div id="r">가<br>나<script>x</script><p>다</p><ul></ul></div>'), copy = $('#r').clone();
  copy.find('br').replaceWith(' ');
  copy.find('script').remove();
  copy.find('p').each((_, node) => { $(node).append('\n'); $(node).prepend('['); });
  assert.equal(copy.text(), '가 나[다\n');
  assert.equal(copy.find('p').next('ul').length, 1);
  assert.equal($('#r').html(), '가<br>나<script>x</script><p>다</p><ul></ul>');
  $('br').replaceWith('<i>1</i><i>2</i>');
  assert.equal($('i').first().next().text(), '2');
  assert.equal($('i').eq(1).next()[0], $('script')[0]);
}

// each는 false에서 멈추고, filter는 콜백의 this로 노드를 준다.
{
  const $ = load('<p>1</p><p>2</p><p>3</p>'), seen = [];
  $('p').each(function (i) { seen.push($(this).text()); return i < 1; });
  assert.deepEqual(seen, ['1', '2']);
  assert.equal($('p').filter(function () { return $(this).text() !== '2'; }).text(), '13');
}

// 깊게 겹친 문서에서 글자를 읽다가 호출 스택이 넘치지 않는다(GHSA-f3vc-4w2g-4762).
{
  const $ = load('<div>'.repeat(20000) + '끝');
  assert.equal($('body').text(), '끝');
}

console.log('html-dom: ok');

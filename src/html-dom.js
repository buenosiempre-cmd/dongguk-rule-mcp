'use strict';

// HTML 해석 창구. cheerio 1.2.0(2026-12 현재 최신)은 보안 권고가 있는 domutils 3·css-what 6·parse5 7에
// 묶여 있고 수정판이 없다. 같은 해석기(parse5)와 선택자 엔진(css-select)의 수정된 판을 직접 쓰고,
// 이 저장소가 쓰는 메서드만 cheerio와 같은 이름·같은 결과로 제공한다.
const { parse, parseFragment, serialize, serializeOuter } = require('parse5');
const { adapter: treeAdapter } = require('parse5-htmlparser2-tree-adapter');
const { selectAll, is } = require('css-select');
const { cloneNode, isTag, isDocument, hasChildren, Document } = require('domhandler');
const { textContent, uniqueSort, removeElement, nextElementSibling } = require('domutils');

const parseNodes = html => [...parseFragment(null, html, { treeAdapter }).children];

// children[index]부터 removeCount개를 nodes로 바꾸고 앞뒤·부모 연결을 다시 잇는다.
function splice(parent, index, removeCount, nodes) {
  const siblings = parent.children, before = siblings[index - 1] || null, after = siblings[index + removeCount] || null;
  for (const old of siblings.splice(index, removeCount, ...nodes)) old.parent = old.prev = old.next = null;
  nodes.forEach((node, i) => {
    node.parent = parent;
    node.prev = nodes[i - 1] || before;
    node.next = nodes[i + 1] || after;
  });
  if (before) before.next = nodes[0] || after;
  if (after) after.prev = nodes[nodes.length - 1] || before;
}

class Selection {
  constructor(nodes) {
    this.length = nodes.length;
    nodes.forEach((node, i) => { this[i] = node; });
  }
  toArray() { return Array.from(this); }
  slice(start, end) { return new Selection(this.toArray().slice(start, end)); }
  eq(index) { return index < 0 ? this.slice(index, index + 1 || undefined) : this.slice(index, index + 1); }
  first() { return this.slice(0, 1); }
  // 콜백이 false를 돌려주면 멈춘다.
  each(callback) {
    for (let i = 0; i < this.length; i++) if (callback.call(this[i], i, this[i]) === false) break;
    return this;
  }
  filter(callback) { return new Selection(this.toArray().filter((node, i) => callback.call(node, i, node))); }

  find(selector) {
    const found = selectAll(selector, this.toArray().flatMap(node => (hasChildren(node) ? node.children : [])));
    return new Selection(this.length > 1 ? uniqueSort(found) : found);
  }
  children(selector) {
    const nodes = this.toArray().flatMap(node => (hasChildren(node) ? node.children.filter(isTag) : []));
    return new Selection(selector ? nodes.filter(node => is(node, selector)) : nodes);
  }
  closest(selector) {
    const found = new Set();
    for (let node of this.toArray()) {
      while (node && !(isTag(node) && is(node, selector))) node = node.parent;
      if (node) found.add(node);
    }
    return new Selection([...found]);
  }
  next(selector) {
    const nodes = this.toArray().map(node => nextElementSibling(node)).filter(Boolean);
    return new Selection(selector ? nodes.filter(node => is(node, selector)) : nodes);
  }

  attr(name) {
    const node = this[0];
    return node && isTag(node) && Object.hasOwn(node.attribs, name) ? node.attribs[name] : undefined;
  }
  text() { return this.toArray().map(node => textContent(node)).join(''); }
  html() { return this[0] && hasChildren(this[0]) ? serialize(this[0], { treeAdapter }) : null; }

  clone() {
    const nodes = this.toArray().map(node => cloneNode(node, true));
    const root = new Document([]);
    splice(root, 0, 0, nodes);
    return new Selection(nodes);
  }
  remove() {
    for (const node of this.toArray()) { removeElement(node); node.parent = node.prev = node.next = null; }
    return this;
  }
  replaceWith(html) {
    for (const node of this.toArray()) if (node.parent) splice(node.parent, node.parent.children.indexOf(node), 1, parseNodes(html));
    return this;
  }
  append(html) {
    for (const node of this.toArray()) if (hasChildren(node)) splice(node, node.children.length, 0, parseNodes(html));
    return this;
  }
  prepend(html) {
    for (const node of this.toArray()) if (hasChildren(node)) splice(node, 0, 0, parseNodes(html));
    return this;
  }
}

// $(선택자)는 문서 전체에서 찾고, $(노드)는 그 노드를 감싼다.
function load(html) {
  const root = new Selection([parse(String(html ?? ''), { treeAdapter })]);
  const $ = target => {
    if (typeof target === 'string') return root.find(target);
    if (target instanceof Selection) return target;
    return new Selection(target ? [target] : []);
  };
  // 고른 요소 자체를 포함한 HTML.
  $.html = target => $(target).toArray()
    .map(node => (isDocument(node) ? serialize(node, { treeAdapter }) : serializeOuter(node, { treeAdapter }))).join('');
  return $;
}

module.exports = { load };

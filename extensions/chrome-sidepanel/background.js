'use strict';

importScripts('lib/sensitive.js');

const MENU_ID = 'dongguk-rule-search';
const sensitive = globalThis.DonggukRules.sensitive;

function setup() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: 'Dongguk 규정에서 검색',
      contexts: ['selection'],
    });
  });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  const selected = String(info.selectionText || '').trim();
  const pendingQuery = sensitive.hasSensitiveInput(selected)
    ? { blocked: true, at: Date.now() }
    : { text: selected, at: Date.now() };
  await chrome.storage.session.set({ pendingQuery });
  if (tab && Number.isInteger(tab.id)) {
    try { await chrome.sidePanel.open({ tabId: tab.id }); }
    catch { /* 패널을 바로 열지 못하면 아이콘으로 연 뒤 같은 검색어를 읽는다. */ }
  }
});

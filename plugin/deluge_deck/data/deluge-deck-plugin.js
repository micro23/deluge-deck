(() => {
// Deluge can re-execute plugin resources after connection or plugin changes.
if (window.__DELUGE_DECK_BRIDGE_READY__) return;
window.__DELUGE_DECK_BRIDGE_READY__ = true;
// Pre-React duties only. The initial ExtJS shell is marked before React's
// mount turn; later additions are limited to a LoginWindow with a login marker
// and its ExtJS mask, never generic native dialogs such as Preferences.
window.__DELUGE_DECK_PLUGIN__ = true;
window.__DELUGE_DECK_ROOT_ID__ = 'deluge-deck-root';
window.__DELUGE_DECK_OVERLAY_ROOT_ID__ = 'deluge-deck-viewport-overlay';
document.documentElement.classList.add('deluge-deck-hosted');
// Deluge can load its three plugin resources in a different order after a
// hard browser reload.  Never re-enable the first-paint gate after React has
// already made Deck ready: body-level dialogs would then be hidden while the
// main root remained visible.
if (!document.documentElement.classList.contains('deluge-deck-ready'))
  document.documentElement.classList.add('deluge-deck-loading');
const viewport = document.querySelector('meta[name="viewport"]') || document.createElement('meta');
viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
if (!viewport.parentNode) document.head.appendChild(viewport);
const earlyStyle = document.createElement('style');
earlyStyle.dataset.delugeDeck = 'preauth';
earlyStyle.textContent = 'html.deluge-deck-hosted #mainPanel,html.deluge-deck-hosted [data-deluge-deck-legacy="true"],html.deluge-deck-hosted [data-deluge-deck-stock-login="true"],html.deluge-deck-hosted [data-deluge-deck-stock-login-shadow="true"],html.deluge-deck-hosted [data-deluge-deck-stock-connection="true"],html.deluge-deck-hosted .x-window:has(.x-deluge-connect-window-icon),html.deluge-deck-hosted [class*="x-deluge-connect-window" i],html.deluge-deck-hosted [id*="connection-manager" i],html.deluge-deck-hosted [id*="connectionmanager" i] { display:none !important; visibility:hidden !important; } html.deluge-deck-hosted #deluge-deck-root { position:fixed !important; inset:0 !important; width:100vw !important; height:100vh !important; overflow:auto !important; }';
(document.head || document.documentElement).appendChild(earlyStyle);

const windowSelector = '.x-window,[role="dialog"]';
const nativeWindowMarker = /pref(erence)?|plugin|bandwidth|daemon/i;
const markerText = (node) => `${node?.id || ''} ${node?.className || ''} ${node?.getAttribute?.('aria-label') || ''}`;
const hasNativeWindowMarker = (node) => {
  if (!(node instanceof Element)) return false;
  return nativeWindowMarker.test(markerText(node))
    || nativeWindowMarker.test((node.textContent || '').slice(0, 500))
    || Boolean(node.querySelector?.('[id*="preference" i],[class*="preference" i],[id*="plugin" i],[class*="plugin" i]'));
};
const hasLoginMarker = (node) => {
  if (!(node instanceof Element) || hasNativeWindowMarker(node)) return false;
  const marker = markerText(node).toLowerCase();
  return /(^|[-_ ])login([-_ ]|$)|login-win|loginwindow/.test(marker)
    || Boolean(node.querySelector?.('[id*="login" i],[class*="login" i]'));
};
const hasStockConnectionMarker = (node) => {
  if (!(node instanceof Element)) return false;
  const marker = `${markerText(node)} ${(node.textContent || '').slice(0, 220)}`;
  return /connection\s*manager|connectionmanager|x-deluge-connect-window-icon/i.test(marker)
    || /\bstatus\b[\s\S]{0,160}\bhost\b[\s\S]{0,160}\bversion\b/i.test(marker)
    || Boolean(node.querySelector?.('.x-deluge-connect-window-icon'));
};
const deckOverlaySelector = () => `#${window.__DELUGE_DECK_OVERLAY_ROOT_ID__}`;
const isDeckOverlayNode = (node) => node?.closest?.(deckOverlaySelector());
const hideStockConnectionElement = (element) => {
  if (!(element instanceof Element) || isDeckOverlayNode(element)) return;
  element.dataset.delugeDeckStockConnection = 'true';
  element.hidden = true;
  element.style.setProperty('display', 'none', 'important');
  element.style.setProperty('visibility', 'hidden', 'important');
};
const loginWindowFor = (node) => {
  if (!(node instanceof Element)) return null;
  const candidates = [node, ...node.querySelectorAll?.(windowSelector) || []];
  return candidates.find((candidate) => !hasNativeWindowMarker(candidate) && hasLoginMarker(candidate) && candidate.matches?.(windowSelector))
    || (hasLoginMarker(node) ? node.closest?.(windowSelector) : null);
};
const isLegacyShellNode = (node) => {
  if (!(node instanceof Element) || node.id === window.__DELUGE_DECK_ROOT_ID__ || node.id === window.__DELUGE_DECK_OVERLAY_ROOT_ID__) return false;
  if (node.id === 'mainPanel') return true;
  // Do not hide an existing ExtJS window/panel while Deck is enabled live.
  if (node.matches?.('.x-window,[class*="x-window" i],.x-panel,[class*="x-panel" i]') || hasNativeWindowMarker(node)) return false;
  return node.id === 'main-viewport' || node.id === 'deluge-web' || node.classList.contains('x-viewport')
    || node.classList.contains('x-border-layout-ct') || Boolean(node.querySelector?.('#main-viewport,.x-viewport,.x-border-layout-ct'));
};
let stockLoginWindow = null;
const isAssociatedLoginMask = (mask) => {
  if (mask === window.deluge?.login?.mask?.dom) return true;
  if (!stockLoginWindow || !(mask instanceof Element)) return false;
  if (stockLoginWindow.contains(mask)) return true;
  const loginId = stockLoginWindow.id;
  const relation = `${markerText(mask)} ${mask.dataset.owner || ''} ${mask.dataset.ownerid || ''} ${mask.getAttribute('aria-controls') || ''}`;
  if (loginId && relation.includes(loginId)) return true;
  const parent = stockLoginWindow.parentElement;
  if (!parent || mask.parentElement !== parent) return false;
  return mask.nextElementSibling === stockLoginWindow || mask.previousElementSibling === stockLoginWindow
    || (mask.nextElementSibling?.matches('.x-shadow') && mask.nextElementSibling.nextElementSibling === stockLoginWindow);
};
const hideAssociatedLoginMasks = () => {
  document.querySelectorAll('.ext-el-mask').forEach((mask) => {
    if (isAssociatedLoginMask(mask)) {
      mask.dataset.delugeDeckStockLogin = 'true';
      const shadow = mask.nextElementSibling;
      if (shadow?.matches('.x-shadow') && shadow.nextElementSibling === stockLoginWindow)
        shadow.dataset.delugeDeckStockLoginShadow = 'true';
    }
  });
};
const suppressStockLogin = (node) => {
  if (!(node instanceof Element)) return;
  const loginWindow = loginWindowFor(node);
  if (loginWindow) { stockLoginWindow = loginWindow; loginWindow.dataset.delugeDeckStockLogin = 'true'; }
  hideAssociatedLoginMasks();
};
// Deck owns daemon selection in hosted mode. Deluge's stock UI can race the
// post-login auto-connect request and show its Connection Manager over Deck.
// Deluge may replace the manager object while its UI is being initialized, so
// track patched instances rather than treating the first one as permanent.
const patchedStockConnectionManagers = new WeakSet();
const disableStockConnectionManager = () => {
  const manager = window.deluge?.connectionManager;
  if (!manager) return false;
  const element = manager.getEl?.()?.dom || manager.el?.dom;
  if (element) hideStockConnectionElement(element);
  // Hiding the window with CSS can make isVisible() false before Ext removes
  // its modal mask. Hide only this manager's owned mask, never native dialogs.
  if (manager.mask?.dom) {
    manager.mask.dom.dataset.delugeDeckStockConnection = 'true';
    manager.mask.hide?.();
  }
  if (!patchedStockConnectionManagers.has(manager) && typeof manager.show === 'function') {
    manager.show = function suppressDeckStockConnectionManager() {
      const currentElement = this.getEl?.()?.dom || this.el?.dom;
      if (currentElement) hideStockConnectionElement(currentElement);
      if (this.rendered && this.hidden !== true) this.hide?.();
      return this;
    };
    patchedStockConnectionManagers.add(manager);
  }
  if (manager.isVisible?.() || (manager.rendered && manager.hidden !== true)) manager.hide?.();
  return true;
};
const suppressStockConnectionWindow = (node) => {
  if (!(node instanceof Element)) return;
  const candidates = [node, ...node.querySelectorAll?.(windowSelector) || []];
  // Deck's own React dialog is also announced as a dialog and contains the
  // words "Connection manager".  It lives in the dedicated overlay root, so
  // never classify it as the legacy ExtJS connection window.
  candidates.filter((candidate) =>
    candidate.matches?.(windowSelector)
    && !candidate.closest?.(`#${window.__DELUGE_DECK_OVERLAY_ROOT_ID__}`)
    && hasStockConnectionMarker(candidate)
  ).forEach((candidate) => {
    hideStockConnectionElement(candidate);
  });
  // The Connection Manager title can be absent during its first render, but
  // its icon class is stable. Walk back to the Ext.Window instead of waiting
  // for title text that may only appear on a later layout pass.
  const connectionIcon = node.matches?.('.x-deluge-connect-window-icon')
    ? node
    : node.querySelector?.('.x-deluge-connect-window-icon');
  const connectionWindow = connectionIcon?.closest?.(windowSelector);
  if (connectionWindow && !isDeckOverlayNode(connectionWindow)) hideStockConnectionElement(connectionWindow);
  node.querySelectorAll?.('[class*="x-deluge-connect-window" i],[id*="connection-manager" i],[id*="connectionmanager" i]').forEach((marker) => {
    const windowElement = marker.closest?.(windowSelector) || marker;
    if (!isDeckOverlayNode(windowElement)) hideStockConnectionElement(windowElement);
  });
  disableStockConnectionManager();
};
// Deluge's stock UI emits the same events for changes from other clients.
// Only a deliberate disable in this tab should navigate away from open work.
let localDisableTime = 0;
const watchedEvents = new WeakSet();
const watchPluginState = () => {
  const events = window.deluge?.events;
  if (!events?.on || watchedEvents.has(events)) return;
  watchedEvents.add(events);
  const update = (name, enabled) => {
    if (name !== 'DelugeDeck') return;
    window.__DELUGE_DECK_DISABLED__ = !enabled;
    if (!enabled && Date.now() - localDisableTime < 10000) {
      window.location.reload();
    } else {
      window.dispatchEvent(new Event('deluge-deck-plugin-state'));
    }
    localDisableTime = 0;
  };
  events.on('PluginDisabledEvent', name => update(name, false));
  events.on('PluginEnabledEvent', name => update(name, true));
};
// Use Ext's existing selection and click handlers for keyboard operations.
const preparePluginList = page => {
  const list = page.list;
  const body = list.el?.dom.querySelector('.x-list-body-inner');
  if (!body || body.dataset.deckPlugins) return;
  body.dataset.deckPlugins = 'true';
  body.setAttribute('role', 'list');
  body.setAttribute('aria-label', page.title);
  const sync = () => {
    for (const row of list.getNodes()) {
      const check = row.querySelector('[rel="chkbox"]');
      if (!check) continue;
      const record = list.getRecord(row);
      row.setAttribute('role', 'listitem');
      row.querySelectorAll('dt').forEach(cell => cell.setAttribute('role', 'presentation'));
      check.tabIndex = 0;
      check.setAttribute('role', 'checkbox');
      check.setAttribute('aria-label', record.get('plugin'));
      check.setAttribute('aria-checked', String(Boolean(record.get('enabled'))));
      check.setAttribute('aria-disabled', String(record.get('plugin') === 'WebUi'));
    }
  };
  body.addEventListener('focusin', event => {
    const row = event.target.closest('dl');
    if (row && !list.isSelected(row)) list.select(row);
  });
  body.addEventListener('click', event => {
    const check = event.target.closest('[rel="chkbox"]');
    if (check?.getAttribute('aria-label') === 'DelugeDeck')
      localDisableTime = check.getAttribute('aria-checked') === 'true' ? Date.now() : 0;
  }, true);
  body.addEventListener('keydown', event => {
    const check = event.target.closest('[rel="chkbox"]');
    if (!check || event.key !== ' ' || event.repeat) return;
    event.preventDefault();
    if (check.getAttribute('aria-disabled') === 'true') return;
    const record = list.getRecord(check.closest('dl'));
    check.click();
    // Ext replaces the row when the checkbox commits its new value.
    sync();
    list.getNode(record)?.querySelector('[rel="chkbox"]')?.focus();
  });
  const observer = new MutationObserver(sync);
  observer.observe(body, { childList:true, subtree:true });
  list.on('destroy', () => observer.disconnect());
  sync();
  const details = page.pluginInfo.body?.dom;
  if (details) {
    details.tabIndex = 0;
    details.setAttribute('role', 'region');
    details.setAttribute('aria-label', window._?.('Details') || 'Details');
  }
};
const prepareNativePage = page => {
  const root = page?.el?.dom;
  if (!root) return;
  root.querySelectorAll('img.x-form-spinner-trigger:not([alt])').forEach(img => { img.alt = ''; });
  for (const input of root.querySelectorAll('input:not([aria-label]):not([aria-labelledby]):not([type="hidden"])')) {
    if (Array.from(input.labels || []).some(label => label.textContent.trim())) continue;
    const fieldset = input.closest('fieldset');
    const label = input.closest('.x-toggle-field')?.closest('.x-form-item')?.querySelector('.x-form-item-label')
      || (input.name === 'stop_seed_ratio' && fieldset?.querySelector('[name="stop_seed_at_ratio"]')?.labels[0])
      || (['listen_interface', 'listen_port', 'outgoing_interface', 'language', 'theme'].includes(input.name) && fieldset?.querySelector('legend'));
    if (label && label.textContent.trim()) {
      label.id ||= input.id + '-deck-label';
      input.setAttribute('aria-labelledby', label.id);
    }
  }
  if (page.pluginInfo && page.list) preparePluginList(page);
};
const prepareCategoryNavigation = preferences => {
  const nav = preferences.items?.get?.(0)?.body?.dom;
  const list = preferences.list;
  if (!nav || !list?.getNodes || nav.querySelector('.deck-native-category')) return;
  const picker = document.createElement('select');
  picker.className = 'deck-native-category';
  picker.setAttribute('aria-label', 'Settings category');
  nav.appendChild(picker);
  picker.addEventListener('change', () => list.select(picker.selectedIndex));
  let nextCategoryId = 0;
  const sync = () => {
    const body = nav.querySelector('.x-list-body-inner');
    if (!body) return;
    const rows = Array.from(list.getNodes());
    const names = rows.map(row => list.getRecord(row).get('name'));
    if (names.length !== picker.length || names.some((name, i) => picker.options[i].value !== name)) {
      picker.replaceChildren(...names.map(name => new Option(name, name)));
    }
    picker.value = preferences.currentPage || '';
    body.setAttribute('role', 'listbox');
    body.setAttribute('aria-label', 'Settings categories');
    body.tabIndex = 0;
    body.removeAttribute('aria-activedescendant');
    rows.forEach((row, index) => {
      row.id ||= list.id + '-category-' + nextCategoryId++;
      const selected = names[index] === picker.value;
      row.setAttribute('role', 'option');
      row.querySelector('dt')?.setAttribute('role', 'presentation');
      row.setAttribute('aria-selected', String(selected));
      if (selected) body.setAttribute('aria-activedescendant', row.id);
    });
    prepareNativePage(preferences.pages?.[preferences.currentPage]);
  };
  nav.addEventListener('keydown', event => {
    if (event.target.getAttribute('role') !== 'listbox' || event.altKey || event.ctrlKey || event.metaKey) return;
    const index = picker.selectedIndex;
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: picker.length - 1 }[event.key];
    if (next === undefined || !picker.length) return;
    event.preventDefault();
    const position = Math.max(0, Math.min(picker.length - 1, next));
    list.select(position);
    list.getNode(position)?.scrollIntoView({ block: 'nearest' });
  });
  list.on('selectionchange', sync);
  const store = list.getStore();
  for (const event of ['add', 'remove', 'datachanged']) store.on(event, () => requestAnimationFrame(sync));
  // Ext deselects a removed row before Deluge can activate another card.
  // Deluge 2.1 and 2.2 both expect a selected record in that callback.
  const removePage = preferences.removePage;
  preferences.removePage = function (page) {
    if (this.currentPage === page.title && store.getCount() > 1) {
      if (page.el?.dom?.contains(document.activeElement)) {
        const category = picker.getClientRects().length ? picker : nav.querySelector('[role="listbox"]');
        category?.focus({ preventScroll:true });
      }
      list.select(store.getAt(0).get('name') === page.title ? 1 : 0);
    }
    const result = removePage.call(this, page);
    // Deluge caches card positions. Removing a plugin shifts every later card.
    for (const remaining of Object.values(this.pages)) remaining.index = -1;
    return result;
  };
  sync();
};

const layoutNativePreferences = (preferences) => {
  const element = preferences.getEl?.()?.dom;
  const navigation = preferences.items?.get?.(0);
  // Ext can report its old desktop size during a resize, while CSS has
  // already fitted the dialog to the phone. Use the painted width as well.
  const width = Math.min(window.innerWidth, window.visualViewport?.width || Infinity,
    element?.getBoundingClientRect().width || preferences.getWidth?.() || Infinity);
  prepareCategoryNavigation(preferences);
  const compact = Boolean(width < 600 && preferences.body && navigation && preferences.configPanel);
  const categoryControl = narrow => element?.querySelector(narrow ? '.deck-native-category' : '.deck-preferences-nav [role="listbox"]');
  const changingLayout = element && compact !== element.classList.contains('deck-preferences-compact');
  const followCategory = changingLayout && categoryControl(!compact)?.contains(document.activeElement);
  if (compact) {
    element?.classList.add('deck-preferences-compact');
    const bodyWidth = preferences.body.getWidth(true);
    const bodyHeight = preferences.body.getHeight(true);
    navigation.setPosition?.(0, 0);
    navigation.setSize?.(bodyWidth, 54);
    preferences.list?.setSize?.(bodyWidth, 52);
    preferences.configPanel.setPosition?.(0, 60);
    preferences.configPanel.setSize?.(bodyWidth, Math.max(80, bodyHeight - 60));
    preferences.configPanel.doLayout?.(false, true);
  } else {
    element?.classList.remove('deck-preferences-compact');
    if (navigation?.body) preferences.list?.setSize?.(navigation.body.getWidth(true), navigation.body.getHeight(true));
  }
  if (followCategory) categoryControl(compact)?.focus({ preventScroll: true });
};
const fittedPreferences = new WeakSet();
const observedPreferenceWindows = new WeakSet();
let nativeOpener;
let inertDeckRoots = [];
const showNativePreferences = () => {
  const preferences = window.deluge?.preferences;
  if (typeof preferences?.show !== 'function') return false;
  if (!fittedPreferences.has(preferences)) {
    // Ext's default focus anchor lives outside the document viewport. Focusing
    // it on first open can scroll the page thousands of pixels on phones.
    if (preferences.defaultButton == null) {
      preferences.defaultButton = {
        getEl: () => preferences.getEl(),
        focus: () => {
          const element = preferences.getEl()?.dom;
          if (!element || !preferences.isVisible()) return;
          const selector = element.classList.contains('deck-preferences-compact')
            ? '.deck-native-category' : '.deck-preferences-nav [role="listbox"]';
          element.querySelector(selector)?.focus({ preventScroll:true });
        },
      };
    }
    preferences.on?.('afterlayout', () => layoutNativePreferences(preferences));
    // CardLayout can reuse a page measured at a previous window width. Force
    // the newly active page's nested forms to measure their current container.
    preferences.configPanel?.on?.('afterlayout', () => {
      const page = preferences.configPanel.getLayout?.().activeItem;
      page?.doLayout?.(false, true);
      prepareNativePage(page);
    });
    preferences.on?.('hide', () => {
      inertDeckRoots.forEach(root => { root.inert = false; });
      inertDeckRoots = [];
      // The desktop opener can disappear when a phone rotates while editing.
      const opener = nativeOpener && nativeOpener !== document.body && nativeOpener.getClientRects().length
        ? nativeOpener
        : [...document.querySelectorAll('#deluge-deck-root button[aria-label="Preferences"],#deluge-deck-root button[aria-label="Open Deluge Preferences"]')]
          .find(button => button.getClientRects().length);
      opener?.focus({ preventScroll: true });
      nativeOpener = null;
    });
    fittedPreferences.add(preferences);
  }
  const fitAndReveal = () => {
    const element = preferences.getEl?.()?.dom;
    if (element) {
      element.dataset.delugeDeckNativeWindow = 'true';
      element.hidden = false;
      element.classList.add('deck-preferences-window');
      element.setAttribute('role', 'dialog');
      element.setAttribute('aria-modal', 'true');
      const title = element.querySelector('.x-window-header-text');
      if (title) {
        title.id ||= element.id + '-deck-title';
        element.setAttribute('aria-labelledby', title.id);
      }
      const focusAnchor = preferences.focusEl?.dom;
      focusAnchor?.removeAttribute('href');
      delete element.dataset.delugeDeckLegacy;
      delete element.dataset.delugeDeckStockLogin;
      element.style.removeProperty('display');
      element.style.removeProperty('visibility');
    }
    const viewport = window.visualViewport;
    const width = Math.min(800, Math.min(viewport?.width || Infinity, window.innerWidth) - 24);
    const height = Math.min(720, (viewport?.height || window.innerHeight) - 24);
    // Let Ext measure the same dimensions CSS paints, including nested plugin layouts.
    const navigation = preferences.items?.get?.(0);
    navigation?.setWidth?.(width < 600 ? 112 : 156);
    navigation?.getEl?.()?.addClass?.('deck-preferences-nav');
    preferences.configPanel?.getEl?.()?.setStyle?.('overflow', 'auto');
    Object.values(preferences.pages || {}).forEach((page) => {
      // A class on the page itself avoids treating nested plugin regions as navigation.
      if (page.rendered) page.getEl?.()?.addClass?.('deck-preferences-page');
      else if (!page.cls?.split(' ').includes('deck-preferences-page')) page.addClass?.('deck-preferences-page');
    });
    preferences.setSize?.(width, height);
    if (viewport) {
      preferences.setPosition?.(viewport.pageLeft + (viewport.width - width) / 2, viewport.pageTop + (viewport.height - height) / 2);
    } else preferences.center?.();
    preferences.doLayout?.(false, true);
    layoutNativePreferences(preferences);
  };
  if (!preferences.rendered && typeof preferences.on === 'function') {
    preferences.on('afterrender', fitAndReveal, null, { single: true });
  }
  if (!preferences.rendered || !preferences.isVisible?.()) {
    nativeOpener = document.activeElement;
    inertDeckRoots = [window.__DELUGE_DECK_ROOT_ID__, window.__DELUGE_DECK_OVERLAY_ROOT_ID__]
      .map(id => document.getElementById(id)).filter(root => root && !root.inert);
    inertDeckRoots.forEach(root => { root.inert = true; });
    preferences.show();
  }
  fitAndReveal();
  const element = preferences.getEl?.()?.dom;
  if (window.ResizeObserver && element && !observedPreferenceWindows.has(element)) {
    // CSS, Ext layout, and the visual viewport can settle on different
    // frames. Reconcile from the actual dialog after its size changes.
    const observer = new ResizeObserver(() => {
      if (preferences.isVisible?.()) layoutNativePreferences(preferences);
    });
    observer.observe(element);
    observedPreferenceWindows.add(element);
    preferences.on?.('destroy', () => observer.disconnect(), null, { single: true });
  }
  requestAnimationFrame(() => {
    if (preferences.isVisible?.()) fitAndReveal();
  });
  return true;
};
window.__DELUGE_DECK_SHOW_NATIVE_PREFERENCES__ = showNativePreferences;
let nativeResizeFrame;
const resizeNativePreferences = () => {
  if (nativeResizeFrame) return;
  nativeResizeFrame = requestAnimationFrame(() => {
    nativeResizeFrame = 0;
    if (window.deluge?.preferences?.isVisible?.()) showNativePreferences();
  });
};
window.addEventListener('resize', resizeNativePreferences);
window.visualViewport?.addEventListener('resize', resizeNativePreferences);
window.visualViewport?.addEventListener('scroll', resizeNativePreferences);
// ExtJS's native Preferences window does not consistently wire dismissal on
// touch layouts. Keep both Escape and clicks outside the panel reliable.
const closeNativePreferences = (event) => {
  const preferences = window.deluge?.preferences;
  const element = preferences?.getEl?.()?.dom;
  if (!preferences?.isVisible?.() || !element || element.dataset.delugeDeckNativeWindow !== 'true') return;
  // Let Ext dismiss the active dropdown or child dialog before its parent.
  if (event.type === 'keydown' && [...document.querySelectorAll('.x-combo-list,.x-menu,.x-window')]
    .some(node => {
      const rect = node.getBoundingClientRect();
      return node !== element && !element.contains(node) && rect.width > 0 && rect.height > 0
        && rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight
        && getComputedStyle(node).visibility !== 'hidden';
    })) return;
  // ExtJS appends combo menus and child windows to body. They still belong to
  // this settings interaction and must not trigger outside-click dismissal.
  if (event.type === 'pointerdown' && (element.contains(event.target)
    || event.target.closest?.('.x-combo-list,.x-menu,.x-window'))) return;
  event.preventDefault();
  event.stopPropagation();
  if (typeof preferences.hide === 'function') preferences.hide();
  else if (typeof preferences.close === 'function') preferences.close();
  if (element) {
    element.hidden = true;
    element.style.setProperty('display', 'none', 'important');
  }
};
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeNativePreferences(event); }, true);
document.addEventListener('pointerdown', closeNativePreferences, true);
const ensureRoot = () => {
  const body = document.body;
  if (!body) return null;
  const markLegacyNode = (node) => {
    if (!(node instanceof Element)) return;
    // React owns everything inside this layer.  Its dialogs intentionally use
    // accessible dialog semantics and words such as "daemon", so legacy
    // ExtJS detection must never annotate or style them.
    if (node.closest?.(`#${window.__DELUGE_DECK_ROOT_ID__},#${window.__DELUGE_DECK_OVERLAY_ROOT_ID__}`)) return;
    suppressStockLogin(node);
    suppressStockConnectionWindow(node);
    const infrastructure = ['SCRIPT', 'STYLE', 'LINK'].includes(node.tagName);
    const nativeWindow = node.matches?.(windowSelector) && !hasLoginMarker(node) && !hasStockConnectionMarker(node);
    const containingNativeWindow = nativeWindow ? node : node.closest?.(windowSelector);
    if (containingNativeWindow && !hasLoginMarker(containingNativeWindow) && !hasStockConnectionMarker(containingNativeWindow)) {
      containingNativeWindow.dataset.delugeDeckNativeWindow = 'true';
      delete containingNativeWindow.dataset.delugeDeckLegacy;
    }
    if (node.parentElement === body && !infrastructure && !nativeWindow && isLegacyShellNode(node) && node.id !== window.__DELUGE_DECK_ROOT_ID__ && node.id !== window.__DELUGE_DECK_OVERLAY_ROOT_ID__) node.dataset.delugeDeckLegacy = 'true';
  };
  Array.from(body.children).forEach(markLegacyNode);
  // The bridge may initialize just before Deluge assigns connectionManager,
  // and Deluge may replace that object during a cold login. Keep reconciling
  // for the page lifetime so every new instance is patched before (or quickly
  // after) an automatic checkConnected()/disconnect(true) tries to show it.
  disableStockConnectionManager();
  watchPluginState();
  // The observer handles added DOM. Only check for a replaced Ext object here.
  // Session restoration and daemon selection are owned by the React app.
  window.setInterval(() => {
    watchPluginState();
    const manager = window.deluge?.connectionManager;
    if (manager && !patchedStockConnectionManagers.has(manager)) disableStockConnectionManager();
  }, 1000);
  let root = document.getElementById(window.__DELUGE_DECK_ROOT_ID__);
  if (!root) {
    root = document.createElement('div');
    root.id = window.__DELUGE_DECK_ROOT_ID__;
    root.innerHTML = '<div class="deck-boot-splash" role="status" aria-label="Loading Deluge">Deluge</div>';
    body.appendChild(root);
  }
  // Preserve body-level Ext menus and child windows; only the known stock
  // shell, login and connection manager are suppressed.
  new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach(markLegacyNode))).observe(body, { childList: true, subtree: true });
  window.__DELUGE_DECK_BOOTSTRAP_READY__ = true;
  window.dispatchEvent(new Event('deluge-deck-bootstrap-ready'));
  return root;
};
// Deluge injects plugin scripts after body creation in normal hosted use, so
// this synchronous call hides the pre-existing shell before its next paint.
if (document.body) ensureRoot(); else document.addEventListener('DOMContentLoaded', ensureRoot, { once: true });

})();

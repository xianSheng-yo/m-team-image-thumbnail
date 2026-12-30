// ==UserScript==
// @name         m-team 馒头 列表缩略图
// @namespace    https://github.com/xianSheng-yo/m-team-image-thumbnail/edit/main/image-thumbnail.user.js
// @author       xianSheng-yo
// @version      2.0.2
// @description  馒头站列表显示缩略图，鼠标移入放大预览。
// @copyright    2025, xianSheng-yo (https://github.com/xianSheng-yo)
// @match        https://*.m-team.cc/*
// @grant        unsafeWindow
// @run-at       document-start
// @noframes
// @license      GPL-2.0
// @downloadURL  none
// ==/UserScript==

(function () {
  'use strict';

  const page = unsafeWindow;
  const slot = '.torrent-list__thumbnail-placeholder';
  const thumbnailClass = 'm-team-img-thumbnail';
  const thumbnailSelector = '.' + thumbnailClass;
  const images = new Map();
  const xhrUrls = new WeakMap();
  let frame = 0;
  let preview;
  let hovered;
  let previewWidth;
  let previewHeight;
  let viewportWidth;
  let viewportHeight;
  let pointerX;
  let pointerY;
  let previewFrame = 0;

  function parseUrl(value) {
    try {
      return new URL(value, location.href);
    } catch {
      return null;
    }
  }

  function isSearch(value) {
    const url = parseUrl(value);
    return url && /(^|\.)m-team\.(cc|io)$/.test(url.hostname) &&
      /^\/api\/torrent\/search\/?$/.test(url.pathname);
  }

  function readResults(payload) {
    const results = payload?.data?.data;
    if (!Array.isArray(results)) return;

    for (const result of results) {
      const id = String(result?.id ?? '');
      if (!/^\d+$/.test(id)) continue;

      const urls = Array.isArray(result.imageList) ? result.imageList : [];
      const image = urls
        .filter(value => typeof value === 'string' && value.trim())
        .map(parseUrl)
        .find(url => url && /^https?:$/.test(url.protocol));
      images.delete(id);
      if (image) images.set(id, image.href);
    }

    // Keep prior pages available for replayed or cached client-side navigation.
    while (images.size > 3000) images.delete(images.keys().next().value);
    scheduleRender();
  }

  const originalFetch = page.fetch;
  page.fetch = function (...args) {
    const response = Reflect.apply(originalFetch, this, args);
    if (isSearch(args[0]?.url ?? args[0])) {
      response.then(value => {
        if (value.ok) return value.clone().json().then(readResults);
      }).catch(() => {});
    }
    return response;
  };

  const xhr = page.XMLHttpRequest.prototype;
  const originalOpen = xhr.open;
  const originalSend = xhr.send;
  xhr.open = function (method, url, ...rest) {
    const result = Reflect.apply(originalOpen, this, [method, url, ...rest]);
    xhrUrls.set(this, url);
    return result;
  };
  xhr.send = function (...args) {
    if (isSearch(xhrUrls.get(this))) {
      this.addEventListener('loadend', () => {
        if (this.status < 200 || this.status >= 300) return;
        try {
          if (this.responseType === 'json') readResults(this.response);
          if (!this.responseType || this.responseType === 'text') {
            readResults(JSON.parse(this.responseText));
          }
        } catch {
          // A non-JSON response does not provide any thumbnails.
        }
      }, { once: true });
    }
    return Reflect.apply(originalSend, this, args);
  };

  function render() {
    frame = 0;
    if (!/^\/browse(?:\/|$)/.test(location.pathname)) {
      document.querySelectorAll(thumbnailSelector).forEach(image => image.remove());
      hidePreview();
      return;
    }

    for (const placeholder of document.querySelectorAll('tbody ' + slot)) {
      const link = placeholder.closest('td')?.querySelector('a[href^="/detail/"]');
      const id = parseUrl(link?.href)?.pathname.match(/^\/detail\/(\d+)\/?$/)?.[1];
      const url = images.get(id);
      const current = placeholder.querySelector(thumbnailSelector);
      if (current?.getAttribute('src') === url) continue;

      if (current === hovered) hidePreview();
      current?.remove();
      if (!url || placeholder.querySelector('img')) continue;

      const image = document.createElement('img');
      image.className = thumbnailClass;
      image.alt = '';
      image.width = 64;
      image.height = 46;
      image.loading = 'lazy';
      image.decoding = 'async';
      image.style.cssText = 'display:block;width:64px;height:46px;object-fit:contain;cursor:zoom-in';
      image.addEventListener('error', () => {
        if (image === hovered) hidePreview();
        image.hidden = true;
        image.style.display = 'none';
      }, { once: true });
      image.src = url;
      placeholder.append(image);
    }

    if (hovered && !hovered.isConnected) hidePreview();
  }

  function scheduleRender() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function hidePreview() {
    if (!hovered) return;
    hovered = null;
    preview.style.display = 'none';
    if (previewFrame) {
      cancelAnimationFrame(previewFrame);
      previewFrame = 0;
    }
  }

  function positionPreview() {
    previewFrame = 0;
    const x = pointerX + previewWidth + 10 <= viewportWidth || pointerX < viewportWidth / 2
      ? pointerX + 10 : pointerX - previewWidth - 10;
    const y = pointerY + previewHeight + 10 <= viewportHeight || pointerY < viewportHeight / 2
      ? pointerY + 10 : pointerY - previewHeight - 10;
    const left = Math.max(0, Math.min(x, viewportWidth - previewWidth));
    const top = Math.max(0, Math.min(y, viewportHeight - previewHeight));
    preview.style.transform = `translate(${left}px, ${top}px)`;
  }

  function movePreview(event) {
    if (!hovered) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (!previewFrame) previewFrame = requestAnimationFrame(positionPreview);
  }

  document.addEventListener('pointerover', event => {
    const image = event.target;
    if (event.pointerType === 'touch' || !image.matches?.(thumbnailSelector) ||
        !image.naturalWidth) return;

    if (!preview) {
      preview = document.createElement('img');
      preview.alt = '';
      preview.style.cssText = 'position:fixed;top:0;left:0;z-index:2147483647;pointer-events:none;' +
        'object-fit:contain;' +
        'background:#141414;border-radius:4px;box-shadow:0 2px 12px #0008';
      document.body.append(preview);
    }

    hovered = image;
    preview.src = image.currentSrc || image.src;
    const ratio = image.naturalWidth / image.naturalHeight;
    const targetWidth = ratio < 1 ? 420 : 720;
    viewportWidth = innerWidth;
    viewportHeight = innerHeight;
    previewWidth = Math.min(targetWidth, viewportWidth * 0.9, viewportHeight * 0.85 * ratio);
    previewHeight = previewWidth / ratio;
    preview.style.width = previewWidth + 'px';
    preview.style.height = previewHeight + 'px';
    movePreview(event);
    preview.style.display = 'block';
  });
  document.addEventListener('pointermove', movePreview);
  document.addEventListener('pointerout', event => {
    if (event.target === hovered) hidePreview();
  });
  window.addEventListener('scroll', hidePreview, true);
  window.addEventListener('resize', hidePreview);
  window.addEventListener('blur', hidePreview);
  window.addEventListener('popstate', scheduleRender);

  function affectsList(mutation) {
    const cell = mutation.target.closest?.('td');
    if (mutation.type === 'attributes') {
      return mutation.target.matches('a') && Boolean(cell?.querySelector(slot));
    }

    const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
    return nodes.some(node => {
      if (node.nodeType !== 1 || node.matches(thumbnailSelector)) return false;
      return node.matches(slot) || node.querySelector(slot) ||
        (cell?.querySelector(slot) && (node.matches('a, img') || node.querySelector('a, img')));
    });
  }

  new MutationObserver(mutations => {
    if (mutations.some(affectsList)) scheduleRender();
  }).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href']
  });
  scheduleRender();
})();

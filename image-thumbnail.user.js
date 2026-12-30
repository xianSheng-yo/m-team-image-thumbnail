// ==UserScript==
// @name         m-team 馒头 列表缩略图
// @namespace    https://github.com/xianSheng-yo/m-team-image-thumbnail/edit/main/image-thumbnail.user.js
// @author       xianSheng-yo
// @version      2.0.1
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
    hovered = null;
    if (preview) preview.style.display = 'none';
  }

  function positionPreview(event) {
    if (!hovered) return;
    const { width, height } = preview.getBoundingClientRect();
    const x = event.clientX + width + 10 <= innerWidth || event.clientX < innerWidth / 2
      ? event.clientX + 10 : event.clientX - width - 10;
    const y = event.clientY + height + 10 <= innerHeight || event.clientY < innerHeight / 2
      ? event.clientY + 10 : event.clientY - height - 10;
    preview.style.left = Math.max(0, Math.min(x, innerWidth - width)) + 'px';
    preview.style.top = Math.max(0, Math.min(y, innerHeight - height)) + 'px';
  }

  document.addEventListener('pointerover', event => {
    const image = event.target;
    if (event.pointerType === 'touch' || !image.matches?.(thumbnailSelector) ||
        !image.naturalWidth) return;

    if (!preview) {
      preview = document.createElement('img');
      preview.alt = '';
      preview.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;' +
        'object-fit:contain;' +
        'background:#141414;border-radius:4px;box-shadow:0 2px 12px #0008';
      document.body.append(preview);
    }

    hovered = image;
    preview.src = image.currentSrc || image.src;
    const ratio = image.naturalWidth / image.naturalHeight;
    const targetWidth = ratio < 1 ? 420 : 720;
    const width = Math.min(targetWidth, innerWidth * 0.9, innerHeight * 0.85 * ratio);
    preview.style.width = width + 'px';
    preview.style.height = width / ratio + 'px';
    preview.style.display = 'block';
    positionPreview(event);
  });
  document.addEventListener('pointermove', positionPreview);
  document.addEventListener('pointerout', event => {
    if (event.target === hovered) hidePreview();
  });
  window.addEventListener('scroll', hidePreview, true);
  window.addEventListener('resize', hidePreview);
  window.addEventListener('blur', hidePreview);
  window.addEventListener('popstate', scheduleRender);

  new MutationObserver(scheduleRender).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href']
  });
  scheduleRender();
})();

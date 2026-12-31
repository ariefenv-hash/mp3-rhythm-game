/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "686f141aecf5471c1d1437164de4eae7"
  }, {
    "url": "pwa-512x512.png",
    "revision": "198924ce8481d11fd547497989b54d10"
  }, {
    "url": "pwa-192x192.png",
    "revision": "727b0a0637d4d5650f68391d1312aeb2"
  }, {
    "url": "index.html",
    "revision": "67d8d749c0b6281cdfcfd438725285b6"
  }, {
    "url": "icon.svg",
    "revision": "d23f86437dfeb5c3f757da351bde69c9"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "21c4941c546cf6e74a48ac88e128ce76"
  }, {
    "url": "src/assets/images/stage_studio_backdrop_1798730932095.jpg",
    "revision": "d36134a6578c7b4356a23edf89dfef98"
  }, {
    "url": "src/assets/images/morning_etude_cover_1798730932158.jpg",
    "revision": "74c9cdb20d873c20988a7a41fc5e8785"
  }, {
    "url": "assets/index-DeBpF56M.js",
    "revision": null
  }, {
    "url": "assets/index-DDjuVDKt.css",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "21c4941c546cf6e74a48ac88e128ce76"
  }, {
    "url": "icon.svg",
    "revision": "d23f86437dfeb5c3f757da351bde69c9"
  }, {
    "url": "pwa-192x192.png",
    "revision": "727b0a0637d4d5650f68391d1312aeb2"
  }, {
    "url": "pwa-512x512.png",
    "revision": "198924ce8481d11fd547497989b54d10"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "686f141aecf5471c1d1437164de4eae7"
  }, {
    "url": "manifest.webmanifest",
    "revision": "f60579483e6df9b7dfabeaf30e747440"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));

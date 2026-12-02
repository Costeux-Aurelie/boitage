/* Service worker - Boîtage Faches-Thumesnil (étape 1) */
var VERSION = 'v1';
var CACHE_APPLI = 'boitage-appli-' + VERSION;
var CACHE_TUILES = 'boitage-tuiles';
var MAX_TUILES = 1500;

var FICHIERS_LOCAUX = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

var FICHIERS_LEAFLET = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/images/layers.png',
  'https://unpkg.com/leaflet@1.9.4/dist/images/layers-2x.png'
];

var HOTES_TUILES = ['tile.openstreetmap.org', 'data.geopf.fr'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_APPLI).then(function (cache) {
      var taches = FICHIERS_LOCAUX.concat(FICHIERS_LEAFLET).map(function (url) {
        return cache.add(new Request(url, { mode: url.indexOf('http') === 0 ? 'cors' : 'same-origin' }))
          .catch(function () { /* un fichier manquant ne bloque pas l'installation */ });
      });
      return Promise.all(taches);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (noms) {
      return Promise.all(noms.map(function (nom) {
        if (nom !== CACHE_APPLI && nom !== CACHE_TUILES) { return caches.delete(nom); }
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function limiterTuiles(cache) {
  return cache.keys().then(function (cles) {
    var surplus = cles.length - MAX_TUILES;
    var suppressions = [];
    for (var i = 0; i < surplus; i++) { suppressions.push(cache.delete(cles[i])); }
    return Promise.all(suppressions);
  });
}

function reponseTuile(requete) {
  return caches.open(CACHE_TUILES).then(function (cache) {
    return cache.match(requete).then(function (enCache) {
      if (enCache) { return enCache; }
      return fetch(requete).then(function (reponse) {
        if (reponse && reponse.ok && reponse.type !== 'opaque') {
          cache.put(requete, reponse.clone()).then(function () { limiterTuiles(cache); });
        }
        return reponse;
      });
    });
  });
}

function reponseReseauDabord(requete) {
  return fetch(requete).then(function (reponse) {
    if (reponse && reponse.ok) {
      var copie = reponse.clone();
      caches.open(CACHE_APPLI).then(function (cache) { cache.put(requete, copie); });
    }
    return reponse;
  }).catch(function () {
    return caches.match(requete, { ignoreSearch: true }).then(function (enCache) {
      return enCache || caches.match('./index.html');
    });
  });
}

self.addEventListener('fetch', function (event) {
  var requete = event.request;
  if (requete.method !== 'GET') { return; }
  var url = new URL(requete.url);

  if (HOTES_TUILES.indexOf(url.hostname) !== -1) {
    event.respondWith(reponseTuile(requete));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(reponseReseauDabord(requete));
    return;
  }

  if (url.hostname === 'unpkg.com') {
    event.respondWith(
      caches.match(requete).then(function (enCache) { return enCache || fetch(requete); })
    );
  }
});

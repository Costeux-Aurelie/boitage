/* Boîtage Faches-Thumesnil - étape 1 : page test */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var CENTRE = [50.5815, 3.0715]; // Faches-Thumesnil (approximatif, à affiner)

  function $(id) { return document.getElementById(id); }

  function etat(idPastille, idTexte, statut, texte) {
    var p = $(idPastille);
    p.className = 'pastille' + (statut ? ' ' + statut : '');
    $(idTexte).textContent = texte;
  }

  $('version').textContent = VERSION;

  /* ---------- Carte ---------- */
  var osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    crossOrigin: true,
    attribution: '&copy; contributeurs OpenStreetMap'
  });

  var planIGN = L.tileLayer(
    'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
    '&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM' +
    '&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    { maxZoom: 19, crossOrigin: true, attribution: '&copy; IGN' }
  );

  var photoIGN = L.tileLayer(
    'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
    '&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM' +
    '&FORMAT=image/jpeg&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    { maxZoom: 19, crossOrigin: true, attribution: '&copy; IGN' }
  );

  var carte = L.map('map', { layers: [osm] }).setView(CENTRE, 14);
  L.control.layers({
    'Plan OpenStreetMap': osm,
    'Plan IGN': planIGN,
    'Photo aérienne': photoIGN
  }).addTo(carte);
  L.control.scale({ imperial: false }).addTo(carte);

  /* ---------- Réseau ---------- */
  function majReseau() {
    if (navigator.onLine) {
      etat('c-reseau', 't-reseau', 'ok', 'en ligne');
    } else {
      etat('c-reseau', 't-reseau', 'ko', 'hors connexion');
    }
  }
  window.addEventListener('online', majReseau);
  window.addEventListener('offline', majReseau);
  majReseau();

  /* ---------- Appli installée ? ---------- */
  var installee = window.matchMedia('(display-mode: standalone)').matches ||
                  window.navigator.standalone === true;
  etat('c-install', 't-install', installee ? 'ok' : '', installee ? 'oui' : 'non (navigateur)');

  var promptInstall = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    promptInstall = e;
    $('btn-install').hidden = false;
  });
  $('btn-install').addEventListener('click', function () {
    if (!promptInstall) { return; }
    promptInstall.prompt();
    promptInstall.userChoice.then(function () {
      promptInstall = null;
      $('btn-install').hidden = true;
    });
  });
  window.addEventListener('appinstalled', function () {
    etat('c-install', 't-install', 'ok', 'installée');
  });

  /* ---------- Service worker ---------- */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      var sw = reg.installing || reg.waiting || reg.active;
      if (reg.active) {
        etat('c-sw', 't-sw', 'ok', 'actif');
      } else if (sw) {
        sw.addEventListener('statechange', function () {
          if (sw.state === 'activated') { etat('c-sw', 't-sw', 'ok', 'actif'); }
        });
        etat('c-sw', 't-sw', '', 'installation en cours…');
      }
    }).catch(function (err) {
      etat('c-sw', 't-sw', 'ko', 'erreur : ' + err.message);
    });
  } else {
    etat('c-sw', 't-sw', 'ko', 'non pris en charge');
  }

  /* ---------- IndexedDB : compteur d'ouvertures ---------- */
  function ouvrirBase() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open('boitage', 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore('meta', { keyPath: 'cle' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function compterOuverture(db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('meta', 'readwrite');
      var store = tx.objectStore('meta');
      var lecture = store.get('ouvertures');
      lecture.onsuccess = function () {
        var n = (lecture.result ? lecture.result.valeur : 0) + 1;
        store.put({ cle: 'ouvertures', valeur: n });
        tx.oncomplete = function () { resolve(n); };
      };
      tx.onerror = function () { reject(tx.error); };
    });
  }

  ouvrirBase().then(compterOuverture).then(function (n) {
    etat('c-db', 't-db', 'ok', 'fonctionne (ouverture n° ' + n + ')');
  }).catch(function (err) {
    etat('c-db', 't-db', 'ko', 'erreur : ' + (err && err.message ? err.message : err));
  });

  /* ---------- Géolocalisation ---------- */
  var suivi = null;
  var pointGPS = null;
  var cercleGPS = null;
  var premiereFois = true;

  function arreterGPS() {
    if (suivi !== null) { navigator.geolocation.clearWatch(suivi); }
    suivi = null;
    premiereFois = true;
    $('btn-gps').textContent = 'Ma position';
    $('btn-gps').classList.remove('actif');
    if (pointGPS) { carte.removeLayer(pointGPS); pointGPS = null; }
    if (cercleGPS) { carte.removeLayer(cercleGPS); cercleGPS = null; }
  }

  $('btn-gps').addEventListener('click', function () {
    if (suivi !== null) { arreterGPS(); etat('c-gps', 't-gps', '', 'arrêtée'); return; }
    if (!('geolocation' in navigator)) {
      etat('c-gps', 't-gps', 'ko', 'non pris en charge');
      return;
    }
    etat('c-gps', 't-gps', '', 'recherche de la position…');
    $('btn-gps').textContent = 'Arrêter la position';
    $('btn-gps').classList.add('actif');
    suivi = navigator.geolocation.watchPosition(function (pos) {
      var ll = [pos.coords.latitude, pos.coords.longitude];
      if (!pointGPS) {
        pointGPS = L.circleMarker(ll, {
          radius: 8, color: '#fff', weight: 3, fillColor: '#1f6feb', fillOpacity: 1
        }).addTo(carte);
        cercleGPS = L.circle(ll, {
          radius: pos.coords.accuracy, color: '#1f6feb', weight: 1, fillOpacity: 0.1
        }).addTo(carte);
      } else {
        pointGPS.setLatLng(ll);
        cercleGPS.setLatLng(ll);
        cercleGPS.setRadius(pos.coords.accuracy);
      }
      if (premiereFois) { carte.setView(ll, 17); premiereFois = false; }
      etat('c-gps', 't-gps', 'ok', 'précision ± ' + Math.round(pos.coords.accuracy) + ' m');
    }, function (err) {
      var msg = err.code === 1 ? 'refusée (autorise la position dans les réglages)'
              : err.code === 2 ? 'position indisponible'
              : 'délai dépassé';
      etat('c-gps', 't-gps', 'ko', msg);
      arreterGPS();
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  });

  /* ---------- Écran toujours allumé ---------- */
  var verrou = null;
  var veilleVoulue = false;

  function majBoutonVeille() {
    $('btn-veille').textContent = 'Écran allumé : ' + (veilleVoulue ? 'oui' : 'non');
    $('btn-veille').classList.toggle('actif', veilleVoulue);
  }

  function demanderVerrou() {
    if (!('wakeLock' in navigator)) { return Promise.reject(new Error('non pris en charge')); }
    return navigator.wakeLock.request('screen').then(function (v) {
      verrou = v;
      v.addEventListener('release', function () { verrou = null; });
    });
  }

  $('btn-veille').addEventListener('click', function () {
    if (veilleVoulue) {
      veilleVoulue = false;
      if (verrou) { verrou.release(); }
      majBoutonVeille();
      return;
    }
    demanderVerrou().then(function () {
      veilleVoulue = true;
      majBoutonVeille();
    }).catch(function (err) {
      alert('Impossible de garder l\'écran allumé : ' + err.message);
    });
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && veilleVoulue && !verrou) {
      demanderVerrou().catch(function () {});
    }
  });
})();

// =====================================================================
//  FRENTE DE ACERO — VISTA 3D (Three.js)
//  Tablero de maquetas: terreno, vegetación, tropas y animaciones suaves.
//  Solo dibuja: toda la lógica del juego sigue en juego.js.
// =====================================================================
'use strict';

const Vista3D = (() => {
  if (typeof THREE === 'undefined') return null;

  const W = CONFIG.ancho, H = CONFIG.alto;
  const calma = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const AMPL = calma ? 0 : 1;

  // ---------------- utilidades de modelado ----------------
  const cacheMat = new Map();
  function M(color, extra) {
    const k = color + (extra ? JSON.stringify(extra) : '');
    if (!cacheMat.has(k)) cacheMat.set(k, new THREE.MeshStandardMaterial(Object.assign({ color, flatShading: true, roughness: 0.85, metalness: 0 }, extra || {})));
    return cacheMat.get(k);
  }
  function malla(geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, typeof mat === 'string' ? M(mat) : mat);
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }
  const caja = (w, h, d, c, x, y, z) => malla(new THREE.BoxGeometry(w, h, d), c, x, y, z);
  const cil = (rt, rb, h, c, x, y, z, seg = 10) => malla(new THREE.CylinderGeometry(rt, rb, h, seg), c, x, y, z);
  const esf = (r, c, x, y, z, seg = 8) => malla(new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2)), c, x, y, z);
  const cono = (r, h, c, x, y, z, seg = 7) => malla(new THREE.ConeGeometry(r, h, seg), c, x, y, z);
  const wx = (x) => x - (W - 1) / 2;
  const wz = (y) => y - (H - 1) / 2;

  function tono(hex, f) {
    const c = new THREE.Color(hex);
    c.offsetHSL(0, 0, f);
    return '#' + c.getHexString();
  }

  // Altura del suelo de cada terreno y dónde se apoya una tropa
  const BASE = { llanura: 0.2, bosque: 0.21, colina: 0.2, montana: 0.2, ciudad: 0.22, trinchera: 0.2, barro: 0.17, agua: 0.05 };
  const PIE = { llanura: 0.2, bosque: 0.21, colina: 0.43, montana: 0.74, ciudad: 0.22, trinchera: 0.1, barro: 0.17, agua: 0.06 };

  // ---------------- escena ----------------
  let renderer, scene, camera, contenedor, lienzo;
  let gTablero, gUnidades, gEfectos, gMarcas;
  let mapaActual = null, batallaActual = null;
  const vis = new Map();      // id de unidad -> datos visuales
  const muriendo = [];        // modelos en animación de muerte
  const efectos = [];         // destellos, proyectiles, explosiones, números
  const agua = [], arboles = [], banderas = [];
  let marcas = [];            // una por casilla
  let eventosLeidos = 0;
  let cam = { az: 0, azObj: 0, elev: 0.95, elevObj: 0.95, zoom: 1, zoomObj: 1, cenital: false, tx: 0, tz: 0 };
  let arrastre = null, arrastro = false;
  let reloj0 = performance.now();
  let pickeables = [];

  function iniciar(cont) {
    contenedor = cont;
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    lienzo = renderer.domElement;
    lienzo.id = 'mapa3d';
    lienzo.setAttribute('aria-label', 'Campo de batalla en 3D');
    contenedor.appendChild(lienzo);

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#1b1e16');
    scene.fog = new THREE.Fog('#1b1e16', 22, 40);
    camera = new THREE.PerspectiveCamera(38, 4 / 3, 0.1, 100);

    scene.add(new THREE.HemisphereLight('#f4ecd2', '#4a4232', 0.7));
    const sol = new THREE.DirectionalLight('#fff1d6', 0.85);
    sol.position.set(-6, 12, 7);
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    const sc = sol.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 30;
    sol.shadow.bias = -0.0008;
    scene.add(sol);

    gTablero = new THREE.Group(); gUnidades = new THREE.Group(); gEfectos = new THREE.Group(); gMarcas = new THREE.Group();
    scene.add(gTablero, gMarcas, gUnidades, gEfectos);

    lienzo.addEventListener('click', (ev) => { if (arrastro) { arrastro = false; return; } const c = casillaEn(ev); if (c) clicCasilla(c.x, c.y); });
    // arrastrar para recorrer el tablero
    lienzo.addEventListener('pointerdown', (ev) => { arrastre = { x: ev.clientX, y: ev.clientY, id: ev.pointerId }; arrastro = false; });
    lienzo.addEventListener('pointermove', (ev) => {
      if (!arrastre || arrastre.id !== ev.pointerId) return;
      const dx = ev.clientX - arrastre.x, dy = ev.clientY - arrastre.y;
      if (!arrastro && Math.hypot(dx, dy) < 7) return;
      if (!arrastro) { arrastro = true; try { lienzo.setPointerCapture(ev.pointerId); } catch (e) { /* nada */ } }
      arrastre.x = ev.clientX; arrastre.y = ev.clientY;
      const r = lienzo.getBoundingClientRect();
      const escala = 2 * camera.position.distanceTo(new THREE.Vector3(cam.tx, 0, cam.tz)) * Math.tan(camera.fov * Math.PI / 360) / r.height;
      const az = cam.az;
      cam.tx += (-Math.cos(az) * dx - Math.sin(az) * dy / Math.max(0.5, Math.sin(cam.elev))) * escala;
      cam.tz += (Math.sin(az) * dx - Math.cos(az) * dy / Math.max(0.5, Math.sin(cam.elev))) * escala;
      cam.tx = Math.max(-W / 2, Math.min(W / 2, cam.tx));
      cam.tz = Math.max(-H / 2, Math.min(H / 2, cam.tz));
    });
    const soltar = (ev) => { if (arrastre && arrastre.id === ev.pointerId) arrastre = null; };
    lienzo.addEventListener('pointerup', soltar);
    lienzo.addEventListener('pointercancel', soltar);
    lienzo.addEventListener('mousemove', (ev) => {
      if (!B) return;
      const c = casillaEn(ev);
      if (!c) { if (B.hover) { B.hover = null; panelInfo(); } return; }
      if (!B.hover || B.hover.x !== c.x || B.hover.y !== c.y) { B.hover = c; panelInfo(); }
    });
    lienzo.addEventListener('mouseleave', () => { if (B) { B.hover = null; panelInfo(); } });
    lienzo.addEventListener('wheel', (ev) => { ev.preventDefault(); zoom(ev.deltaY > 0 ? 1 : -1); }, { passive: false });
    window.addEventListener('resize', ajustar);
    requestAnimationFrame(cuadro);
  }

  function ajustar() {
    if (!renderer || !contenedor) return;
    const ancho = contenedor.clientWidth || 672;
    const alto = Math.round(Math.min(ancho * 0.75, window.innerHeight * 0.72));
    renderer.setSize(ancho, alto, false);
    lienzo.style.width = ancho + 'px'; lienzo.style.height = alto + 'px';
    camera.aspect = ancho / alto;
    camera.updateProjectionMatrix();
  }

  // ---------------- cámara ----------------
  function girar(dir) { cam.azObj += dir * Math.PI / 2; }
  function alternarCenital() {
    cam.cenital = !cam.cenital;
    cam.elevObj = cam.cenital ? 1.5 : 0.95;
    return cam.cenital;
  }
  function zoom(d) { cam.zoomObj = Math.min(1.35, Math.max(0.45, cam.zoomObj + d * 0.1)); if (cam.zoomObj >= 1) { cam.tx = 0; cam.tz = 0; } }

  function ubicarCamara(dt) {
    const k = 1 - Math.pow(0.002, dt);
    cam.az += (cam.azObj - cam.az) * k;
    cam.elev += (cam.elevObj - cam.elev) * k;
    cam.zoom += (cam.zoomObj - cam.zoom) * k;
    const fov = camera.fov * Math.PI / 180;
    const giro = Math.abs(Math.sin(cam.az)) > 0.7;
    const ancho = (giro ? H : W) + 1.2, prof = (giro ? W : H) + 1.2;
    const sinE = Math.sin(cam.elev);
    const dAncho = ancho / 2 / Math.tan(fov / 2) / camera.aspect;
    const dProf = (prof * (0.55 + 0.45 * sinE)) / 2 / Math.tan(fov / 2);
    const dist = Math.max(dAncho, dProf) * 1.02 * cam.zoom;
    const horiz = Math.cos(cam.elev) * dist;
    camera.position.set(cam.tx + Math.sin(cam.az) * horiz, Math.sin(cam.elev) * dist, cam.tz + Math.cos(cam.az) * horiz);
    camera.lookAt(cam.tx, 0.1, cam.tz);
  }

  // ---------------- tablero ----------------
  function limpiar(g) {
    while (g.children.length) g.remove(g.children[0]);
  }

  function construirMapa(mapa, era) {
    limpiar(gTablero); limpiar(gMarcas);
    agua.length = 0; arboles.length = 0; banderas.length = 0; pickeables = [];
    const rng = mulberry32(mapa.t.flat().join('').length * 977 + era);

    // Mesa y marco de madera
    const marco = caja(W + 0.7, 0.34, H + 0.7, '#4a3524', 0, -0.05, 0);
    gTablero.add(marco);
    gTablero.add(caja(W + 0.1, 0.05, H + 0.1, '#2b2117', 0, 0.12, 0));

    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const clave = mapa.t[y][x];
      const ter = TERRENOS[clave];
      const g = new THREE.Group();
      g.position.set(wx(x), 0, wz(y));
      const h = BASE[clave];
      const color = tono(ter.color, (rng() - 0.5) * 0.05);
      if (clave === 'agua') {
        g.add(caja(0.99, 0.04, 0.99, '#24404f', 0, 0.12, 0));
        const sup = malla(new THREE.BoxGeometry(0.99, 0.06, 0.99), new THREE.MeshStandardMaterial({ color: '#3d7c99', roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.88 }), 0, h + 0.1, 0);
        sup.castShadow = false;
        g.add(sup);
        agua.push({ m: sup, x, y, base: h + 0.1 });
      } else if (clave === 'trinchera') {
        g.add(caja(0.97, 0.1, 0.97, '#4a3c27', 0, 0.1, 0));
        g.add(caja(0.97, 0.12, 0.22, color, 0, 0.17, -0.37));
        g.add(caja(0.97, 0.12, 0.22, color, 0, 0.17, 0.37));
        for (let i = 0; i < 6; i++) g.add(caja(0.15, 0.05, 0.09, '#b7a57a', -0.4 + i * 0.16, 0.255, -0.3 + (i % 2) * 0.01));
        for (let i = 0; i < 6; i++) g.add(caja(0.15, 0.05, 0.09, '#a9976c', -0.4 + i * 0.16, 0.255, 0.3));
        if (era === 1) {
          for (const px of [-0.35, 0, 0.35]) g.add(cil(0.012, 0.012, 0.2, '#5a4630', px, 0.33, 0.44, 5));
          const alambre = cil(0.005, 0.005, 0.72, '#8c8c8c', 0, 0.38, 0.44, 4);
          alambre.rotation.z = Math.PI / 2; g.add(alambre);
        }
      } else {
        g.add(caja(0.97, h, 0.97, color, 0, h / 2 + 0.1 - 0.1, 0));
      }
      decorar(g, clave, rng, era, x, y);
      gTablero.add(g);

      // caja invisible para tocar la casilla
      const alto = PIE[clave] + 0.25;
      const pick = new THREE.Mesh(new THREE.BoxGeometry(1, alto, 1), new THREE.MeshBasicMaterial({ visible: false }));
      pick.position.set(wx(x), alto / 2, wz(y));
      pick.userData.casilla = { x, y };
      gTablero.add(pick);
      pickeables.push(pick);

      // marca de casilla (movimiento / ataque / hover)
      const marca = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ color: '#78b4ff', transparent: true, opacity: 0.4, depthWrite: false }));
      marca.rotation.x = -Math.PI / 2;
      marca.position.set(wx(x), PIE[clave] + 0.025, wz(y));
      marca.visible = false;
      marca.renderOrder = 2;
      gMarcas.add(marca);
      marcas[y * W + x] = marca;
    }

    for (const c of mapa.ciudades) {
      const asta = cil(0.012, 0.012, c.hq ? 0.75 : 0.55, '#3a3a3a', wx(c.x) + 0.34, 0.22 + (c.hq ? 0.375 : 0.275), wz(c.y) - 0.34, 5);
      gTablero.add(asta);
      const tela = caja(0.2, 0.12, 0.012, '#dcd6c4', 0, 0, 0);
      const pivote = new THREE.Group();
      pivote.position.set(wx(c.x) + 0.34, 0.22 + (c.hq ? 0.68 : 0.49), wz(c.y) - 0.34);
      tela.position.x = 0.1;
      pivote.add(tela);
      if (c.hq) {
        const estrella = cil(0.035, 0.035, 0.014, '#f2c14e', 0.1, 0, 0.012, 5);
        estrella.rotation.x = Math.PI / 2;
        pivote.add(estrella);
      }
      gTablero.add(pivote);
      banderas.push({ c, tela, pivote, fase: rng() * 6, dueno: undefined });
    }
  }

  function arbol(g, rng, x, z, base) {
    const t = new THREE.Group();
    t.position.set(x, base, z);
    const esc = 0.8 + rng() * 0.5;
    t.scale.setScalar(esc);
    t.add(cil(0.025, 0.035, 0.12, '#5b3d24', 0, 0.06, 0, 6));
    if (rng() < 0.6) {
      t.add(cono(0.13, 0.22, tono('#2f5a2a', rng() * 0.06), 0, 0.2, 0));
      t.add(cono(0.1, 0.18, tono('#3a6b31', rng() * 0.06), 0, 0.31, 0));
    } else {
      t.add(esf(0.13, tono('#4a7a35', rng() * 0.06), 0, 0.22, 0, 7));
      t.add(esf(0.09, tono('#578a3e', rng() * 0.05), 0.06, 0.3, 0.02, 6));
    }
    g.add(t);
    arboles.push({ t, fase: rng() * 6 });
  }

  function decorar(g, clave, rng, era, x, y) {
    const top = BASE[clave] + 0.1 - 0.1;
    const libre = (px, pz) => Math.hypot(px, pz) > 0.27; // centro libre para la tropa
    const punto = () => { let px, pz, i = 0; do { px = (rng() - 0.5) * 0.8; pz = (rng() - 0.5) * 0.8; } while (!libre(px, pz) && i++ < 20); return [px, pz]; };
    switch (clave) {
      case 'llanura': {
        const n = Math.floor(rng() * 4);
        for (let i = 0; i < n; i++) { const [px, pz] = punto(); g.add(cono(0.025, 0.06, '#6f8a3e', px, top + 0.03, pz, 4)); }
        if (rng() < 0.12) { const [px, pz] = punto(); arbol(g, rng, px, pz, top); }
        if (era === 1 && rng() < 0.25) { const [px, pz] = punto(); g.add(cil(0.1, 0.07, 0.012, '#4f4330', px, top + 0.006, pz, 9)); }
        break;
      }
      case 'bosque': {
        const n = 4 + Math.floor(rng() * 2);
        for (let i = 0; i < n; i++) { const [px, pz] = punto(); arbol(g, rng, px, pz, top); }
        g.add(cono(0.03, 0.06, '#36522a', 0.1, top + 0.03, 0.12, 4));
        break;
      }
      case 'colina': {
        const lomo = esf(0.5, tono('#8e9154', (rng() - 0.5) * 0.04), 0, top, 0, 12);
        lomo.scale.set(0.95, 0.46, 0.95);
        g.add(lomo);
        for (let i = 0; i < 3; i++) { const [px, pz] = punto(); g.add(cono(0.025, 0.06, '#7c8a45', px, top + 0.12, pz, 4)); }
        break;
      }
      case 'montana': {
        g.add(cil(0.22, 0.47, 0.55, '#6c675d', 0, top + 0.275, 0, 6));
        g.add(cil(0.2, 0.22, 0.02, '#e6e2d6', 0, top + 0.555, 0, 6));
        g.add(cono(0.13, 0.4, '#5d594f', -0.33, top + 0.2, 0.3, 5));
        g.add(cono(0.1, 0.3, '#625e54', 0.34, top + 0.15, -0.28, 5));
        break;
      }
      case 'ciudad': {
        const lotes = [[-0.3, -0.3], [0.3, 0.32], [-0.32, 0.3], [0.05, -0.36]];
        for (const [px, pz] of lotes) {
          const h = 0.14 + rng() * 0.22;
          const cuerpo = caja(0.2, h, 0.2, tono('#b7a98f', (rng() - 0.5) * 0.12), px, top + h / 2, pz);
          g.add(cuerpo);
          const techo = cono(0.16, 0.1, rng() < 0.5 ? '#8c4a36' : '#5e5a55', px, top + h + 0.05, pz, 4);
          techo.rotation.y = Math.PI / 4;
          g.add(techo);
          for (let i = 0; i < 2; i++) g.add(caja(0.04, 0.035, 0.005, '#3b3a35', px - 0.05 + i * 0.1, top + h * 0.6, pz + 0.101));
        }
        break;
      }
      case 'barro': {
        for (let i = 0; i < 3; i++) {
          const [px, pz] = punto();
          g.add(malla(new THREE.CylinderGeometry(0.08 + rng() * 0.07, 0.08, 0.01, 10), M('#3a2f22', { roughness: 0.2 }), px, top + 0.006, pz));
        }
        if (rng() < 0.5) { const [px, pz] = punto(); g.add(cil(0.012, 0.016, 0.16, '#3f3020', px, top + 0.06, pz, 5)); }
        break;
      }
    }
  }

  // ---------------- modelos de tropas ----------------
  function colores(bando) {
    return bando === 'j'
      ? { uni: '#4d6380', oscuro: '#334459', veh: '#5a6b7f', vehOsc: '#3e4b5a', disco: '#5b97da' }
      : { uni: '#80503f', oscuro: '#5a372b', veh: '#806150', vehOsc: '#5c4336', disco: '#d9605a' };
  }

  function soldado(c, era, pose = 'pie') {
    const s = new THREE.Group();
    const piernas = caja(0.06, 0.1, 0.05, c.oscuro, 0, 0.05, 0);
    const torso = caja(0.075, 0.1, 0.055, c.uni, 0, 0.15, 0);
    const cabeza = esf(0.028, '#d6ad87', 0, 0.225, 0, 7);
    s.add(piernas, torso, cabeza);
    if (era === 1) {
      s.add(cil(0.05, 0.05, 0.01, '#4f5a3c', 0, 0.25, 0, 10));
      s.add(esf(0.026, '#4f5a3c', 0, 0.25, 0, 7));
    } else {
      const casco = malla(new THREE.SphereGeometry(0.035, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), '#46523a', 0, 0.235, 0);
      s.add(casco);
    }
    const fusil = caja(0.15, 0.014, 0.014, '#4b3422', 0.04, 0.16, 0.035);
    fusil.rotation.z = 0.35;
    s.add(fusil);
    if (pose === 'prono') { s.rotation.z = -Math.PI / 2; s.position.y = 0.03; s.rotation.y = 0; }
    if (pose === 'rodilla') { piernas.scale.y = 0.5; piernas.position.y = 0.025; torso.position.y = 0.1; cabeza.position.y = 0.175; s.children.slice(3).forEach((m) => { m.position.y -= 0.05; }); }
    return s;
  }

  function ruedas(g, n, largo, z, y, r, color) {
    for (let i = 0; i < n; i++) {
      const rueda = cil(r, r, 0.04, color, -largo / 2 + (i + 0.5) * largo / n, y, z, 10);
      rueda.rotation.x = Math.PI / 2;
      g.add(rueda);
    }
  }

  function tanque(c, era, escala = 1) {
    const g = new THREE.Group();
    const partes = {};
    if (era === 1) {
      // tanque romboidal de la Gran Guerra
      g.add(caja(0.62, 0.22, 0.44, c.veh, 0, 0.17, 0));
      for (const z of [-0.2, 0.2]) {
        const oruga = caja(0.68, 0.16, 0.08, c.vehOsc, 0, 0.12, z);
        g.add(oruga);
        const top = caja(0.5, 0.06, 0.08, c.vehOsc, 0, 0.23, z);
        g.add(top);
        const sponson = caja(0.18, 0.12, 0.08, c.veh, 0.02, 0.18, z * 1.45);
        g.add(sponson);
        const canon = cil(0.018, 0.018, 0.16, '#2e2e2e', 0.14, 0.18, z * 1.45, 6);
        canon.rotation.z = Math.PI / 2; g.add(canon);
      }
      g.add(caja(0.14, 0.08, 0.16, c.veh, 0.12, 0.31, 0));
      partes.torreta = new THREE.Group();
    } else {
      g.add(caja(0.62, 0.14, 0.4, c.veh, 0, 0.14, 0));
      g.add(caja(0.16, 0.06, 0.36, c.vehOsc, -0.25, 0.2, 0));
      for (const z of [-0.21, 0.21]) {
        g.add(caja(0.66, 0.1, 0.09, '#2b2b28', 0, 0.07, z));
        ruedas(g, 5, 0.6, z * 1.12, 0.06, 0.045, '#3c3c38');
      }
      const torreta = new THREE.Group();
      torreta.position.set(0.04, 0.25, 0);
      torreta.add(cil(0.13, 0.15, 0.1, c.veh, 0, 0, 0, 10));
      torreta.add(cil(0.05, 0.05, 0.03, c.vehOsc, -0.03, 0.06, 0.04, 8));
      const canon = cil(0.022, 0.026, 0.38, '#2f2f2c', 0.27, 0.01, 0, 8);
      canon.rotation.z = Math.PI / 2;
      torreta.add(canon);
      g.add(torreta);
      partes.torreta = torreta;
    }
    g.scale.setScalar(escala);
    return { g, partes };
  }

  function avion(c, era, escala = 1, colorAs) {
    const g = new THREE.Group();
    const cuerpo = colorAs || c.veh;
    const fus = cil(0.05, 0.03, 0.5, cuerpo, 0, 0, 0, 8);
    fus.rotation.z = Math.PI / 2;
    g.add(fus);
    const morro = cil(0.055, 0.055, 0.05, '#2a2a2a', 0.26, 0, 0, 8); morro.rotation.z = Math.PI / 2; g.add(morro);
    if (era === 1) {
      g.add(caja(0.16, 0.012, 0.66, cuerpo, 0.06, 0.07, 0));
      g.add(caja(0.15, 0.012, 0.6, cuerpo, 0.08, -0.04, 0));
      for (const z of [-0.22, 0.22]) g.add(cil(0.005, 0.005, 0.11, '#3a3a3a', 0.07, 0.015, z, 4));
    } else {
      g.add(caja(0.17, 0.016, 0.72, cuerpo, 0.04, -0.01, 0));
      g.add(esf(0.04, '#9cc4d6', 0.04, 0.05, 0, 7));
    }
    g.add(caja(0.08, 0.01, 0.24, cuerpo, -0.23, 0.01, 0));
    g.add(caja(0.08, 0.1, 0.01, cuerpo, -0.23, 0.05, 0));
    g.add(caja(0.02, 0.01, 0.62, c.disco, 0.04, era === 1 ? 0.08 : 0.0, 0));
    const helice = new THREE.Group();
    helice.position.set(0.29, 0, 0);
    helice.add(caja(0.01, 0.2, 0.025, '#2b2b2b', 0, 0, 0));
    g.add(helice);
    g.scale.setScalar(escala);
    return { g, partes: { helice } };
  }

  function sacos(g, n, radio, y, color = '#b8a67b') {
    for (let i = 0; i < n; i++) {
      const a = -0.9 + (i / (n - 1)) * 1.8;
      const s = caja(0.1, 0.05, 0.06, color, Math.cos(a) * radio, y, Math.sin(a) * radio);
      s.rotation.y = -a;
      g.add(s);
    }
  }

  function modelo(u, era) {
    const c = colores(u.bando);
    let g = new THREE.Group();
    let partes = {};
    let altoBarra = 0.42;
    switch (u.tipo) {
      case 'infanteria': {
        for (const [px, pz] of [[0.1, 0], [-0.08, -0.13], [-0.08, 0.13]]) { const s = soldado(c, era); s.position.set(px, 0, pz); g.add(s); }
        break;
      }
      case 'ametralladora': {
        sacos(g, 5, 0.26, 0.03);
        const mg = new THREE.Group(); mg.position.set(0.12, 0, 0);
        for (const a of [0, 2.1, 4.2]) { const p = cil(0.006, 0.006, 0.1, '#333', Math.cos(a) * 0.03, 0.04, Math.sin(a) * 0.03, 4); p.rotation.z = Math.cos(a) * 0.4; p.rotation.x = Math.sin(a) * 0.4; mg.add(p); }
        const canon = cil(0.016, 0.02, 0.22, '#2a2a2a', 0.06, 0.09, 0, 6); canon.rotation.z = Math.PI / 2; mg.add(canon);
        mg.add(caja(0.08, 0.05, 0.05, '#3a3a36', -0.04, 0.09, 0));
        g.add(mg);
        const tirador = soldado(c, era, 'prono'); tirador.position.set(-0.22, 0.03, 0); g.add(tirador);
        const cargador = soldado(c, era, 'rodilla'); cargador.position.set(-0.05, 0, 0.16); g.add(cargador);
        altoBarra = 0.34;
        break;
      }
      case 'francotirador': {
        const s = soldado(c, era, 'rodilla'); s.position.set(-0.02, 0, 0); g.add(s);
        g.add(caja(0.09, 0.05, 0.08, '#56683a', -0.04, 0.12, 0));
        const mira = cil(0.008, 0.008, 0.26, '#2e241a', 0.12, 0.11, 0.03, 5); mira.rotation.z = Math.PI / 2 - 0.08; g.add(mira);
        const lente = cil(0.012, 0.012, 0.05, '#222', 0.08, 0.13, 0.03, 6); lente.rotation.z = Math.PI / 2; g.add(lente);
        for (const [px, pz] of [[0.05, -0.15], [-0.12, 0.13]]) g.add(esf(0.06, '#4d6e35', px, 0.04, pz, 6));
        break;
      }
      case 'pesados': {
        g.add(cil(0.06, 0.06, 0.015, '#3a3a36', 0.06, 0.008, 0, 8));
        const tubo = cil(0.025, 0.025, 0.26, '#2f3329', 0.1, 0.11, 0, 8); tubo.rotation.z = -0.6; g.add(tubo);
        g.add(caja(0.1, 0.06, 0.08, '#6b5a3a', -0.05, 0.03, -0.16));
        const s1 = soldado(c, era, 'rodilla'); s1.position.set(-0.08, 0, 0.1); g.add(s1);
        const s2 = soldado(c, era); s2.position.set(-0.12, 0, -0.05); g.add(s2);
        altoBarra = 0.4;
        break;
      }
      case 'artilleria': {
        const pieza = new THREE.Group();
        ruedas(pieza, 1, 0.01, -0.14, 0.09, 0.09, '#3a2c1d');
        ruedas(pieza, 1, 0.01, 0.14, 0.09, 0.09, '#3a2c1d');
        pieza.add(caja(0.02, 0.16, 0.28, c.vehOsc, 0.06, 0.18, 0));
        const canon = cil(0.025, 0.035, 0.46, '#34352f', 0.2, 0.15, 0, 8); canon.rotation.z = Math.PI / 2 + 0.25; pieza.add(canon);
        const cola = caja(0.36, 0.03, 0.04, c.veh, -0.17, 0.05, 0); cola.rotation.z = 0.2; pieza.add(cola);
        g.add(pieza);
        partes.torreta = pieza;
        const s1 = soldado(c, era); s1.position.set(-0.14, 0, 0.17); g.add(s1);
        const s2 = soldado(c, era, 'rodilla'); s2.position.set(-0.05, 0, -0.2); g.add(s2);
        altoBarra = 0.38;
        break;
      }
      case 'tanque': { const t = tanque(c, era); g = t.g; partes = t.partes; altoBarra = 0.44; break; }
      case 'avion': { const a = avion(c, era); g.add(a.g); partes = a.partes; partes.vuela = true; altoBarra = 0.24; break; }
      case 'submarino': {
        const casco = esf(0.15, c.vehOsc, 0, 0, 0, 10); casco.scale.set(2.6, 0.55, 0.75); g.add(casco);
        g.add(caja(0.14, 0.11, 0.08, c.veh, 0.02, 0.09, 0));
        g.add(cil(0.008, 0.008, 0.14, '#222', 0.05, 0.19, 0, 4));
        const tubo = cil(0.015, 0.015, 0.1, '#333', 0.12, 0.06, 0, 5); tubo.rotation.z = Math.PI / 2; g.add(tubo);
        partes.flota = true;
        altoBarra = 0.32;
        break;
      }
      case 'bunker': {
        g.add(caja(0.66, 0.24, 0.6, '#8a877d', 0, 0.12, 0));
        g.add(caja(0.56, 0.06, 0.5, '#7a776e', 0, 0.27, 0));
        g.add(caja(0.02, 0.04, 0.34, '#151513', 0.335, 0.16, 0));
        const mg = cil(0.014, 0.014, 0.14, '#222', 0.38, 0.16, 0, 5); mg.rotation.z = Math.PI / 2; g.add(mg);
        sacos(g, 6, 0.42, 0.03);
        altoBarra = 0.44;
        break;
      }
      case 'canon': {
        g.add(caja(0.8, 0.12, 0.5, '#5d5b52', 0, 0.08, 0));
        ruedas(g, 4, 0.7, -0.27, 0.06, 0.06, '#2f2f2c');
        ruedas(g, 4, 0.7, 0.27, 0.06, 0.06, '#2f2f2c');
        const torreta = new THREE.Group(); torreta.position.set(0, 0.2, 0);
        torreta.add(caja(0.34, 0.16, 0.34, c.veh, 0, 0, 0));
        const canon = cil(0.045, 0.06, 0.9, '#2b2b28', 0.42, 0.14, 0, 10); canon.rotation.z = Math.PI / 2 + 0.38; torreta.add(canon);
        g.add(torreta);
        partes.torreta = torreta;
        altoBarra = 0.78;
        break;
      }
      case 'coloso': {
        const t = tanque(c, 2, 1.45);
        g = t.g; partes = t.partes;
        const t2 = new THREE.Group(); t2.position.set(-0.17, 0.3, 0);
        t2.add(cil(0.08, 0.09, 0.07, c.veh, 0, 0, 0, 8));
        const cn = cil(0.015, 0.015, 0.2, '#2f2f2c', 0.14, 0, 0, 6); cn.rotation.z = Math.PI / 2; t2.add(cn);
        g.add(t2);
        altoBarra = 0.6;
        break;
      }
      case 'acorazado': {
        const casco = caja(1.25, 0.14, 0.34, c.vehOsc, 0, 0.02, 0); g.add(casco);
        const proa = cono(0.17, 0.3, c.vehOsc, 0.76, 0.02, 0, 4); proa.rotation.z = -Math.PI / 2; proa.rotation.x = Math.PI / 4; proa.scale.set(1, 1, 0.55); g.add(proa);
        g.add(caja(0.3, 0.16, 0.2, c.veh, -0.08, 0.17, 0));
        g.add(caja(0.14, 0.12, 0.14, c.veh, -0.05, 0.31, 0));
        g.add(cil(0.045, 0.05, 0.18, '#2e2e2c', -0.25, 0.25, 0, 8));
        for (const px of [0.34, -0.44]) {
          const tor = new THREE.Group(); tor.position.set(px, 0.13, 0);
          tor.add(cil(0.08, 0.09, 0.07, c.veh, 0, 0, 0, 8));
          for (const pz of [-0.025, 0.025]) { const cn = cil(0.012, 0.012, 0.22, '#262624', 0.12 * Math.sign(px), 0.01, pz, 5); cn.rotation.z = Math.PI / 2; tor.add(cn); }
          g.add(tor);
        }
        partes.flota = true; partes.humo = new THREE.Vector3(-0.25, 0.4, 0);
        altoBarra = 0.62;
        break;
      }
      case 'as': { const a = avion(c, 1, 1.5, '#9e2f2b'); g.add(a.g); partes = a.partes; partes.vuela = true; altoBarra = 0.3; break; }
    }
    const raiz = new THREE.Group();
    const cuerpo = new THREE.Group();
    const pequenas = { infanteria: 1, ametralladora: 1, francotirador: 1, pesados: 1, artilleria: 1 };
    const esc = pequenas[u.tipo] ? 1.55 : u.tipo === 'avion' || u.tipo === 'as' ? 1.25 : 1.2;
    g.scale.multiplyScalar(esc);
    altoBarra = altoBarra * esc + 0.05;
    cuerpo.add(g);
    raiz.add(cuerpo);

    // disco del bando en el piso
    const disco = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.016, 28), new THREE.MeshStandardMaterial({ color: c.disco, transparent: true, opacity: 0.55, roughness: 0.6 }));
    disco.position.y = 0.01;
    disco.receiveShadow = true;
    raiz.add(disco);
    if (u.jefe) {
      const aro = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.025, 6, 32), M('#f2c14e', { metalness: 0.4, roughness: 0.4 }));
      aro.rotation.x = Math.PI / 2; aro.position.y = 0.03; raiz.add(aro);
    }
    const barra = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(document.createElement('canvas')), depthTest: false }));
    barra.scale.set(0.8, 0.2, 1);
    barra.position.y = altoBarra;
    barra.renderOrder = 10;
    raiz.add(barra);
    return { raiz, cuerpo, disco, barra, partes };
  }

  function pintarBarra(v, u) {
    const cv = v.barra.material.map.image;
    cv.width = 128; cv.height = 32;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, 128, 32);
    const f = Math.max(0, u.hp / u.s.hp);
    g.fillStyle = 'rgba(10,12,8,.78)'; g.fillRect(14, 16, 100, 12);
    g.fillStyle = f > 0.6 ? '#7bd389' : f > 0.3 ? '#f2c14e' : '#ff6b5e';
    g.fillRect(16, 18, 96 * f, 8);
    if (u.vet > 0) {
      g.font = '700 15px "IBM Plex Mono", monospace';
      g.fillStyle = '#f2c14e'; g.textAlign = 'center';
      g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 3;
      g.strokeText('★' + u.vet, 64, 12); g.fillText('★' + u.vet, 64, 12);
    }
    v.barra.material.map.needsUpdate = true;
    v.hp = u.hp;
  }

  // ---------------- batalla ----------------
  function alturaPie(x, y) { return PIE[B.mapa.t[y][x]]; }
  function puntoMundo(x, y, u) {
    const v = new THREE.Vector3(wx(x), alturaPie(x, y), wz(y));
    if (u && u.s.clase === 'aire') v.y = Math.max(v.y, 0.2) + 0.55;
    if (u && u.s.clase === 'mar') v.y = 0.2;
    return v;
  }
  const rumbo = (dx, dz) => Math.atan2(-dz, dx);

  function construirBatalla(b) {
    batallaActual = b;
    for (const v of vis.values()) gUnidades.remove(v.raiz);
    vis.clear(); limpiar(gEfectos); efectos.length = 0; muriendo.length = 0;
    eventosLeidos = 0;
    mapaActual = b.mapa;
    marcas = [];
    cam.tx = 0; cam.tz = 0;
    construirMapa(b.mapa, b.info.era);
    for (const u of b.unidades) crearVisual(u);
    ajustar();
  }

  function crearVisual(u) {
    const v = modelo(u, B.info.era);
    const p = puntoMundo(u.x, u.y, u);
    v.raiz.position.copy(p);
    v.yaw = u.bando === 'j' ? 0 : Math.PI;
    v.raiz.rotation.y = v.yaw;
    v.lx = u.x; v.ly = u.y;
    v.camino = null; v.fase = Math.random() * 6;
    v.sacudida = 0; v.retroceso = 0;
    gUnidades.add(v.raiz);
    pintarBarra(v, u);
    vis.set(u.id, v);
    return v;
  }

  // ---------------- efectos ----------------
  const geoBola = new THREE.SphereGeometry(1, 10, 8);
  function bola(color, r, pos, opacidad = 1) {
    const m = new THREE.Mesh(geoBola, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opacidad, depthWrite: false }));
    m.scale.setScalar(r); m.position.copy(pos);
    gEfectos.add(m);
    return m;
  }
  function texto(txt, color, pos) {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
    const g = cv.getContext('2d');
    g.font = '700 40px "IBM Plex Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(txt, 64, 32);
    g.fillStyle = color; g.fillText(txt, 64, 32);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true }));
    s.scale.set(0.7, 0.35, 1); s.position.copy(pos); s.renderOrder = 12;
    gEfectos.add(s);
    return s;
  }
  function efecto(ini, dur, paso, fin) { efectos.push({ ini, dur, paso, fin }); }

  function explosion(pos, grande, ahora) {
    const fuego = bola('#ffb347', 0.05, pos, 0.95);
    efecto(ahora, 0.45, (k) => { fuego.scale.setScalar((grande ? 0.42 : 0.24) * Math.sqrt(k) + 0.04); fuego.material.opacity = 0.95 * (1 - k); }, () => gEfectos.remove(fuego));
    const humos = grande ? 5 : 3;
    for (let i = 0; i < humos; i++) {
      const p = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.05, (Math.random() - 0.5) * 0.25));
      const h = bola('#5a5650', 0.06, p, 0.7);
      efecto(ahora + i * 0.05, 1.2, (k) => { h.position.y = p.y + k * 0.5; h.scale.setScalar(0.06 + k * (grande ? 0.22 : 0.14)); h.material.opacity = 0.7 * (1 - k); }, () => gEfectos.remove(h));
    }
  }

  function procesarEventos(ahora) {
    const lista = B.eventos || [];
    while (eventosLeidos < lista.length) {
      const e = lista[eventosLeidos++];
      const retraso = (e.retraso || 0) / 1000;
      const t0 = ahora + retraso;
      const va = vis.get(e.de.id), vd = vis.get(e.a.id);
      const origen = puntoMundo(e.ax, e.ay, e.de).add(new THREE.Vector3(0, e.de.s.clase === 'aire' ? 0 : 0.16, 0));
      const destino = puntoMundo(e.bx, e.by, e.a).add(new THREE.Vector3(0, 0.12, 0));
      const vuelo = e.indirecto ? 0.75 : 0.16;
      if (va) {
        va.objetivoYaw = rumbo(e.bx - e.ax, e.by - e.ay);
        efecto(t0, 0.25, (k) => { va.retroceso = Math.sin(k * Math.PI) * 0.06; }, () => { va.retroceso = 0; });
      }
      // fogonazo
      const dir = destino.clone().sub(origen).normalize();
      const boca = origen.clone().add(dir.clone().multiplyScalar(0.32));
      efecto(t0, 0.12, (k, prim, primera) => {
        if (primera) prim.fl = bola('#fff0a8', 0.07, boca, 1);
        prim.fl.material.opacity = 1 - k; prim.fl.scale.setScalar(0.07 + k * 0.06);
      }, (prim) => prim.fl && gEfectos.remove(prim.fl));
      if (e.indirecto) {
        efecto(t0, vuelo, (k, prim, primera) => {
          if (primera) prim.ob = bola('#2a2a26', 0.045, origen, 1);
          const p = origen.clone().lerp(destino, k);
          p.y += Math.sin(k * Math.PI) * (1.2 + origen.distanceTo(destino) * 0.15);
          prim.ob.position.copy(p);
        }, (prim) => prim.ob && gEfectos.remove(prim.ob));
      } else {
        efecto(t0, vuelo + 0.08, (k, prim, primera) => {
          if (primera) {
            const largo = origen.distanceTo(destino);
            prim.tr = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 4), new THREE.MeshBasicMaterial({ color: '#ffe28a', transparent: true, depthWrite: false }));
            prim.tr.scale.y = Math.min(0.5, largo * 0.4);
            prim.tr.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
            gEfectos.add(prim.tr);
          }
          prim.tr.position.copy(boca.clone().lerp(destino, Math.min(1, k * 1.2)));
          prim.tr.material.opacity = 1 - k * 0.6;
        }, (prim) => prim.tr && gEfectos.remove(prim.tr));
      }
      const golpe = t0 + vuelo;
      const muere = !!e.muere;
      efecto(golpe, 0.01, () => {}, () => {
        explosion(destino, e.indirecto || muere, golpe);
        const s = texto('-' + e.d, e.de.bando === 'j' ? '#ffd166' : '#ff7a6e', destino.clone().add(new THREE.Vector3(0, 0.35, 0)));
        const y0 = s.position.y;
        efecto(golpe, 1.1, (k) => { s.position.y = y0 + k * 0.45; s.material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4; }, () => gEfectos.remove(s));
        const vdd = vis.get(e.a.id);
        if (vdd) efecto(golpe, 0.3, (k) => { vdd.sacudida = Math.sin(k * 40) * 0.03 * (1 - k); }, () => { vdd.sacudida = 0; });
      });
      if (vd) vd.impacto = Math.max(vd.impacto || 0, golpe);
    }
  }

  function animarMuerte(v, ahora) {
    gUnidades.remove(v.raiz);
    gEfectos.add(v.raiz);
    const ini = Math.max(ahora, v.impacto || 0);
    const y0 = v.raiz.position.y;
    const cae = !v.partes.vuela && !v.partes.flota;
    v.barra.visible = false;
    efecto(ini, 1.1, (k) => {
      if (cae) v.cuerpo.rotation.z = -Math.min(1, k * 2) * 0.5;
      v.raiz.position.y = y0 - k * (v.partes.vuela ? 0.6 : 0.35);
      v.disco.material.opacity = 0.55 * (1 - k);
    }, () => gEfectos.remove(v.raiz));
  }

  // ---------------- cuadro a cuadro ----------------
  let ultimo = performance.now();
  function cuadro() {
    requestAnimationFrame(cuadro);
    const ahoraMs = performance.now();
    const dt = Math.min(0.05, (ahoraMs - ultimo) / 1000);
    ultimo = ahoraMs;
    const pantalla = document.getElementById('pantalla-batalla');
    if (!renderer || !B || !pantalla || pantalla.hidden || B.mapa !== mapaActual) return;
    const t = (ahoraMs - reloj0) / 1000;

    procesarEventos(t);

    // unidades: altas, bajas, movimiento, animación en reposo
    const vivos = new Set();
    for (const u of B.unidades) {
      vivos.add(u.id);
      let v = vis.get(u.id) || crearVisual(u);
      if (v.hp !== u.hp) pintarBarra(v, u);
      if (v.lx !== u.x || v.ly !== u.y) {
        const ruta = u.ruta && u.ruta.length > 1 && u.ruta[u.ruta.length - 1].x === u.x && u.ruta[u.ruta.length - 1].y === u.y
          ? u.ruta : [{ x: v.lx, y: v.ly }, { x: u.x, y: u.y }];
        v.camino = ruta.map((c) => puntoMundo(c.x, c.y, u));
        v.caminoT = t;
        v.lx = u.x; v.ly = u.y;
      }
      const vuela = v.partes.vuela;
      if (v.camino) {
        const pasos = v.camino.length - 1;
        const dur = 0.17 * pasos;
        let k = Math.min(1, (t - v.caminoT) / dur);
        const f = k * pasos, i = Math.min(pasos - 1, Math.floor(f)), r = f - i;
        const a = v.camino[i], b2 = v.camino[i + 1];
        v.raiz.position.lerpVectors(a, b2, r);
        if (!vuela && !v.partes.flota && u.s.clase === 'pie') v.raiz.position.y += Math.abs(Math.sin(r * Math.PI)) * 0.06;
        if (b2.x !== a.x || b2.z !== a.z) v.objetivoYaw = rumbo(b2.x - a.x, b2.z - a.z);
        if (k >= 1) { v.camino = null; v.raiz.position.copy(puntoMundo(u.x, u.y, u)); }
      } else {
        const base = puntoMundo(u.x, u.y, u);
        v.raiz.position.x = base.x + v.sacudida; v.raiz.position.z = base.z;
        v.raiz.position.y = base.y + (vuela ? Math.sin(t * 1.6 + v.fase) * 0.05 * AMPL : 0) + (v.partes.flota ? Math.sin(t * 1.3 + v.fase) * 0.015 * AMPL : 0);
      }
      if (v.objetivoYaw !== undefined) {
        let d = v.objetivoYaw - v.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.yaw += d * Math.min(1, dt * 8);
        v.raiz.rotation.y = v.yaw;
      }
      // reposo: respiración, hélices, alabeo
      v.cuerpo.position.x = -v.retroceso;
      if (!vuela && u.s.clase === 'pie') v.cuerpo.scale.y = 1 + Math.sin(t * 2 + v.fase) * 0.015 * AMPL;
      if (v.partes.helice) v.partes.helice.rotation.x += dt * 30;
      if (vuela) v.cuerpo.rotation.x = Math.sin(t * 0.9 + v.fase) * 0.08 * AMPL;
      // estado: ya actuó / seleccionada
      const hecha = u.bando === 'j' && B.fase === 'jugador' && u.atacado;
      v.disco.material.opacity = hecha ? 0.18 : 0.55;
      v.disco.material.color.set(B.sel === u ? '#f2c14e' : colores(u.bando).disco);
      if (B.sel === u) v.disco.scale.setScalar(1 + Math.sin(t * 5) * 0.05);
      else v.disco.scale.setScalar(1);
    }
    for (const [id, v] of vis) if (!vivos.has(id)) { vis.delete(id); animarMuerte(v, t); }

    // casillas marcadas
    for (const m of marcas) if (m) m.visible = false;
    if (B.fase === 'jugador' && !B.terminado) {
      for (const c of casillasDeMovimiento()) {
        const m = marcas[c.y * W + c.x];
        m.visible = true; m.material.color.set('#78b4ff'); m.material.opacity = 0.38;
      }
      for (const o of casillasDeAtaque()) {
        const m = marcas[o.y * W + o.x];
        m.visible = true; m.material.color.set('#ff5a4e'); m.material.opacity = 0.35 + Math.sin(t * 6) * 0.12;
      }
    }
    if (B.hover) {
      const m = marcas[B.hover.y * W + B.hover.x];
      if (!m.visible) { m.visible = true; m.material.color.set('#ffffff'); m.material.opacity = 0.16; }
    }

    // naturaleza
    for (const a of agua) a.m.position.y = a.base + Math.sin(t * 1.2 + a.x * 0.7 + a.y * 0.5) * 0.012 * AMPL;
    for (const a of arboles) a.t.rotation.z = Math.sin(t * 1.1 + a.fase) * 0.035 * AMPL;
    for (const f of banderas) {
      if (f.dueno !== f.c.dueno) {
        f.dueno = f.c.dueno;
        f.tela.material = M(f.c.dueno === 'j' ? '#5b97da' : f.c.dueno === 'e' ? '#d9605a' : '#dcd6c4');
      }
      f.pivote.rotation.y = Math.sin(t * 2 + f.fase) * 0.25 * AMPL;
    }

    // efectos programados
    for (let i = efectos.length - 1; i >= 0; i--) {
      const e = efectos[i];
      if (t < e.ini) continue;
      const k = Math.min(1, (t - e.ini) / e.dur);
      if (!e.prim) { e.prim = {}; e.paso(k, e.prim, true); } else e.paso(k, e.prim, false);
      if (k >= 1) { if (e.fin) e.fin(e.prim); efectos.splice(i, 1); }
    }

    ubicarCamara(dt);
    renderer.render(scene, camera);
  }

  // ---------------- tocar casillas ----------------
  const ray = new THREE.Raycaster();
  function casillaEn(ev) {
    const r = lienzo.getBoundingClientRect();
    const p = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(p, camera);
    const tropas = ray.intersectObjects([...vis.values()].map((v) => v.cuerpo), true);
    if (tropas.length) {
      for (const [id, v] of vis) {
        let o = tropas[0].object;
        while (o && o !== v.cuerpo) o = o.parent;
        if (o) { const u = B.unidades.find((q) => q.id === id); if (u) return { x: u.x, y: u.y }; }
      }
    }
    const hit = ray.intersectObjects(pickeables, false)[0];
    return hit ? hit.object.userData.casilla : null;
  }

  return { iniciar, construirBatalla, ajustar, girar, alternarCenital, zoom };
})();

// =====================================================================
//  FRENTE DE ACERO — MOTOR DEL JUEGO
// =====================================================================
'use strict';

const W = CONFIG.ancho, H = CONFIG.alto, T = CONFIG.tamCelda;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const $ = (id) => document.getElementById(id);
const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
const manh = (a, b, c, d) => Math.abs(a - c) + Math.abs(b - d);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const TIPOS_JUGADOR = Object.keys(UNIDADES).filter((k) => !UNIDADES[k].soloEnemigo);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------
//  Progreso guardado
// ------------------------------------------------------------------
const CLAVE = 'frente-de-acero-v1';
function progresoNuevo() {
  const doctrina = {};
  for (const k of TIPOS_JUGADOR) doctrina[k] = { nivel: 0, xp: 0, usos: 0 };
  return { nivel: 1, maxNivel: 1, doctrina, ejercito: { infanteria: 3, ametralladora: 1 }, victorias: 0, derrotas: 0 };
}
function cargar() {
  try {
    const s = JSON.parse(localStorage.getItem(CLAVE));
    if (s && s.doctrina) {
      const base = progresoNuevo();
      for (const k in base.doctrina) if (!s.doctrina[k]) s.doctrina[k] = base.doctrina[k];
      return s;
    }
  } catch (e) { /* sin almacenamiento */ }
  return progresoNuevo();
}
function guardar() { try { localStorage.setItem(CLAVE, JSON.stringify(P)); } catch (e) { /* nada */ } }
let P = cargar();

const desbloqueado = (tipo) => UNIDADES[tipo].desbloqueo <= P.maxNivel;

// ------------------------------------------------------------------
//  Niveles y mapas
// ------------------------------------------------------------------
function infoNivel(n) {
  const jefe = n % 10 === 0;
  const elite = !jefe && n % 5 === 0;
  const era = n <= CONFIG.finPrimeraGuerra ? 1 : 2;
  const jefeTipo = jefe ? JEFES[(n / 10 - 1) % JEFES.length] : null;
  const rng = mulberry32(n * 7919 + 13);
  const costero = !!(jefeTipo && jefeTipo.costero) || (n >= CONFIG.nivelCostaMin && rng() < 0.45);
  const ciclo = Math.floor((n - 1) / 40);
  return { n, jefe, elite, era, jefeTipo, costero, ciclo };
}

function generarMapa(info) {
  const rng = mulberry32(info.n * 104729 + 7);
  const t = Array.from({ length: H }, () => Array(W).fill('llanura'));
  const mancha = (tipo, cant, tam) => {
    for (let i = 0; i < cant; i++) {
      let x = Math.floor(rng() * W), y = Math.floor(rng() * H);
      for (let j = 0; j < tam; j++) {
        if (inb(x, y)) t[y][x] = tipo;
        const d = DIRS[Math.floor(rng() * 4)];
        x += d[0]; y += d[1];
      }
    }
  };
  mancha('bosque', 4 + Math.floor(rng() * 3), 6);
  mancha('colina', 3, 4);
  mancha('montana', 2, 3);
  if (info.era === 1) {
    mancha('barro', 3, 5);
    for (const cx of [3, W - 4]) {
      const y0 = Math.floor(rng() * 3);
      for (let y = y0; y < H; y++) if (rng() < 0.75) t[y][cx + (rng() < 0.2 ? 1 : 0)] = 'trinchera';
    }
  } else {
    mancha('barro', 1, 4);
  }
  if (info.costero) {
    const filas = info.jefeTipo && info.jefeTipo.costero ? 3 : 2;
    for (let x = 0; x < W; x++) {
      const prof = filas + (rng() < 0.4 ? 1 : 0) - (rng() < 0.3 ? 1 : 0);
      for (let k = 0; k < prof; k++) t[H - 1 - k][x] = 'agua';
    }
  }
  // Zonas de despliegue sin montañas (para que entren los tanques)
  for (let y = 0; y < H; y++) for (const x of [0, 1, 2, W - 3, W - 2, W - 1]) if (t[y][x] === 'montana') t[y][x] = 'colina';

  const ymid = info.costero ? 2 : 4;
  const ciudades = [];
  const ponerCiudad = (x, y, dueno, hq) => { t[y][x] = 'ciudad'; ciudades.push({ x, y, dueno, hq }); };
  ponerCiudad(1, ymid, 'j', 'j');
  ponerCiudad(W - 2, ymid, 'e', 'e');
  const neutrales = 2 + (info.n >= 6 ? 1 : 0);
  let intentos = 0;
  while (ciudades.length < 2 + neutrales && intentos++ < 200) {
    const x = 4 + Math.floor(rng() * (W - 8)), y = Math.floor(rng() * H);
    if (t[y][x] === 'agua' || ciudades.some((c) => manh(c.x, c.y, x, y) < 3)) continue;
    ponerCiudad(x, y, null, false);
  }
  return { t, ciudades };
}

// ------------------------------------------------------------------
//  Unidades
// ------------------------------------------------------------------
function stats(tipo, vet) {
  const b = UNIDADES[tipo];
  const s = { ...b, rango: [...b.rango], vs: { ...b.vs } };
  s.hp = Math.round(b.hp * (1 + CONFIG.vet.hpPct * vet));
  s.atk = b.atk * (1 + CONFIG.vet.atkPct * vet);
  s.def = b.def + CONFIG.vet.def * vet;
  s.disparaTrasMover = b.disparaTrasMover !== false;
  for (const p of b.mejoras || []) {
    if (vet < p.nivel) continue;
    const m = p.mod;
    if (m.mov) s.mov += m.mov;
    if (m.alcance) s.rango[1] += m.alcance;
    if (m.atkPct) s.atk *= 1 + m.atkPct;
    if (m.def) s.def += m.def;
    if (m.moverYDisparar) s.disparaTrasMover = true;
  }
  return s;
}
let idSeq = 1;
function crearUnidad(tipo, bando, x, y, vet, escala = 1, jefe = false) {
  const s = stats(tipo, vet);
  if (escala !== 1) { s.hp = Math.round(s.hp * escala); s.atk *= 1 + (escala - 1) * 0.5; }
  return { id: idSeq++, tipo, bando, x, y, vet, s, hp: s.hp, movido: false, atacado: false, jefe };
}

// ------------------------------------------------------------------
//  Estado de batalla
// ------------------------------------------------------------------
let B = null;
const unidadEn = (x, y) => B.unidades.find((u) => u.hp > 0 && u.x === x && u.y === y);
const ciudadEn = (x, y) => B.mapa.ciudades.find((c) => c.x === x && c.y === y);
const terreno = (x, y) => TERRENOS[B.mapa.t[y][x]];
const costo = (u, x, y) => (B.mapa.t[y][x] ? terreno(x, y).costo[u.s.clase] : 99);

function casillasLibres(bando, clase, preferirX) {
  const xs = bando === 'j' ? [0, 1, 2, 3] : [W - 1, W - 2, W - 3, W - 4];
  const ymid = B.mapa.ciudades.find((c) => c.hq === bando).y;
  const lista = [];
  for (let y = 0; y < H; y++) for (const x of xs) {
    if (unidadEn(x, y)) continue;
    const c = TERRENOS[B.mapa.t[y][x]].costo[clase];
    if (c >= 99) continue;
    if (clase !== 'mar' && x === xs[3]) continue; // la 4ª columna solo para barcos
    lista.push({ x, y, p: Math.abs(x - preferirX) * 3 + Math.abs(y - ymid) });
  }
  lista.sort((a, b) => a.p - b.p);
  return lista;
}

function desplegar(tipo, bando, vet, escala = 1, jefe = false, lugar = null) {
  const b = UNIDADES[tipo];
  const frente = bando === 'j' ? 2 : W - 3, atras = bando === 'j' ? 0 : W - 1;
  let pos = null;
  if (lugar === 'hq') {
    const hq = B.mapa.ciudades.find((c) => c.hq === bando);
    if (!unidadEn(hq.x, hq.y)) pos = { x: hq.x, y: hq.y };
  }
  if (!pos && (lugar === 'agua' || b.clase === 'mar')) {
    // agua cerca del propio lado
    const opciones = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (B.mapa.t[y][x] !== 'agua' || unidadEn(x, y)) continue;
      const lado = bando === 'j' ? x : W - 1 - x;
      if (lado > 4) continue;
      opciones.push({ x, y, p: lado + (H - y) * 0.1 });
    }
    opciones.sort((a, c) => a.p - c.p);
    pos = opciones[0];
  }
  if (!pos) pos = casillasLibres(bando, b.clase, b.posicion === 'atras' ? atras : frente)[0];
  if (!pos) return null;
  const u = crearUnidad(tipo, bando, pos.x, pos.y, vet, escala, jefe);
  B.unidades.push(u);
  return u;
}

function composicionEnemiga(info, rng) {
  const disp = TIPOS_JUGADOR.filter((k) => UNIDADES[k].desbloqueo <= info.n && (k !== 'submarino' || info.costero));
  disp.push('infanteria'); // un poco más de infantería
  let presupuesto = CONFIG.enemigo.base + info.n * CONFIG.enemigo.porNivel;
  if (info.elite) presupuesto *= CONFIG.enemigo.bonusElite;
  if (info.jefe) presupuesto *= 0.8;
  const lista = [];
  let guardia = 0;
  while (presupuesto > 0.9 && lista.length < CONFIG.enemigo.max && guardia++ < 500) {
    const k = disp[Math.floor(rng() * disp.length)];
    const c = UNIDADES[k].peso;
    if (c > presupuesto + 0.5) continue;
    lista.push(k); presupuesto -= c;
  }
  return lista;
}

function iniciarBatalla() {
  const info = infoNivel(P.nivel);
  B = {
    info, mapa: generarMapa(info), unidades: [], turno: 1, fase: 'jugador',
    sel: null, estado: 'libre', previo: null, xp: {}, bajas: { j: 0, e: 0 },
    textos: [], eventos: [], terminado: false, hover: null, log: [],
  };
  // Ejército del jugador
  const cupos = CONFIG.espacios(P.nivel);
  let usados = 0;
  const orden = ['tanque', 'infanteria', 'ametralladora', 'francotirador', 'pesados', 'artilleria', 'avion', 'submarino'];
  for (const tipo of orden) {
    const cant = P.ejercito[tipo] || 0;
    for (let i = 0; i < cant && usados < cupos; i++) {
      if (!desbloqueado(tipo)) continue;
      if (tipo === 'submarino' && !info.costero) continue;
      if (desplegar(tipo, 'j', P.doctrina[tipo].nivel)) usados++;
    }
  }
  // Ejército enemigo
  const rng = mulberry32(info.n * 31337 + 1);
  const vetE = Math.min(CONFIG.vet.nivelMax, Math.floor(info.n * CONFIG.enemigo.vetPorNivel) + (info.elite ? 1 : 0));
  if (info.jefe) {
    const escala = 1 + 0.3 * info.ciclo;
    for (const j of info.jefeTipo.unidades) desplegar(j.tipo, 'e', vetE, j.jefe ? escala : 1, !!j.jefe, j.lugar || null);
  }
  for (const tipo of composicionEnemiga(info, rng)) desplegar(tipo, 'e', vetE);

  registrar(`Turno 1. ${textoObjetivo()}`);
  mostrar('pantalla-batalla');
  if (Vista3D) Vista3D.construirBatalla(B); else ajustarCanvas();
  actualizarUI();
}

function textoObjetivo() {
  if (B.info.jefe) return `Objetivo: ${B.info.jefeTipo.desc}`;
  return 'Objetivo: tomá el cuartel enemigo (★ rojo) o eliminá todas sus tropas.';
}

// ------------------------------------------------------------------
//  Movimiento y alcance
// ------------------------------------------------------------------
function alcanzables(u) {
  const k = (x, y) => y * W + x;
  const dist = new Map([[k(u.x, u.y), 0]]);
  if (u.s.mov > 0) {
    const cola = [[0, u.x, u.y]];
    while (cola.length) {
      cola.sort((a, b) => a[0] - b[0]);
      const [d, x, y] = cola.shift();
      if (d > dist.get(k(x, y))) continue;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!inb(nx, ny)) continue;
        const c = costo(u, nx, ny);
        if (c >= 99) continue;
        const nd = d + c;
        if (nd > u.s.mov) continue;
        const o = unidadEn(nx, ny);
        if (o && o.bando !== u.bando) continue;
        if (nd < (dist.has(k(nx, ny)) ? dist.get(k(nx, ny)) : Infinity)) {
          dist.set(k(nx, ny), nd);
          cola.push([nd, nx, ny]);
        }
      }
    }
  }
  const res = [];
  for (const [key, d] of dist) {
    const x = key % W, y = Math.floor(key / W);
    const o = unidadEn(x, y);
    if (!o || o === u) res.push({ x, y, d });
  }
  return res;
}

// Distancia (en costo de movimiento) desde cualquier meta, para la IA
function campoDistancias(clase, metas) {
  const d = new Array(W * H).fill(Infinity);
  const cola = [];
  for (const [x, y] of metas) { d[y * W + x] = 0; cola.push([0, x, y]); }
  while (cola.length) {
    cola.sort((a, b) => a[0] - b[0]);
    const [c, x, y] = cola.shift();
    if (c > d[y * W + x]) continue;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!inb(nx, ny)) continue;
      const paso = TERRENOS[B.mapa.t[y][x]].costo[clase];
      if (paso >= 99 || TERRENOS[B.mapa.t[ny][nx]].costo[clase] >= 99) continue;
      const nc = c + paso;
      if (nc < d[ny * W + nx]) { d[ny * W + nx] = nc; cola.push([nc, nx, ny]); }
    }
  }
  return d;
}

function rangoDesde(u, x, y) {
  let [mn, mx] = u.s.rango;
  const ter = terreno(x, y);
  if (ter.alcanceExtra && ter.alcanceExtra.includes(u.tipo)) mx += 1;
  return [mn, mx];
}
const multiplicador = (att, def) => att.s.vs[def.s.blanco] || 0;

function objetivos(u, x, y) {
  const [mn, mx] = rangoDesde(u, x, y);
  return B.unidades.filter((o) => {
    if (o.hp <= 0 || o.bando === u.bando) return false;
    const d = manh(x, y, o.x, o.y);
    return d >= mn && d <= mx && multiplicador(u, o) > 0;
  });
}

function puedeContraatacar(def, att, ax, ay) {
  if (def.s.indirecto || att.s.indirecto) return false;
  const [mn, mx] = rangoDesde(def, def.x, def.y);
  const d = manh(def.x, def.y, ax, ay);
  return d >= mn && d <= mx && multiplicador(def, att) > 0;
}

// ------------------------------------------------------------------
//  Combate
// ------------------------------------------------------------------
function danioBase(att, def, ax, ay, contra = false, hpAtt = att.hp) {
  const mult = multiplicador(att, def);
  if (mult <= 0) return 0;
  let atk = att.s.atk * mult * (0.5 + 0.5 * hpAtt / att.s.hp);
  const terA = terreno(ax, ay);
  if (terA.bonusAtk && terA.bonusAtk[att.tipo]) atk *= 1 + terA.bonusAtk[att.tipo];
  const terD = terreno(def.x, def.y);
  let defTer = 0;
  if (def.s.clase === 'pie') defTer = terD.def;
  else if (def.s.clase === 'oruga') defTer = terD.defOruga !== undefined ? terD.defOruga : terD.def;
  let d = atk * (1 - defTer) - def.s.def * 0.5;
  if (contra) d *= CONFIG.factorContra;
  return Math.max(1, d);
}
const tirada = (base) => Math.max(1, Math.round(base * (0.9 + Math.random() * 0.2)));

function aplicarDanio(att, def, d) {
  def.hp = Math.max(0, def.hp - d);
  B.textos.push({ x: def.x, y: def.y, txt: `-${d}`, t: performance.now(), color: att.bando === 'j' ? '#ffd166' : '#ff6b5e' });
  if (att.bando === 'j') B.xp[att.tipo] = (B.xp[att.tipo] || 0) + d * CONFIG.xp.porDanio;
  if (def.hp <= 0) {
    B.bajas[def.bando]++;
    if (att.bando === 'j') B.xp[att.tipo] += CONFIG.xp.porBaja;
    registrar(`${def.bando === 'j' ? 'Perdiste' : 'Eliminaste'} ${UNIDADES[def.tipo].nombre}${def.jefe ? ' (JEFE)' : ''}.`);
  }
}

function eventoDisparo(de, a, d, retraso) {
  B.eventos.push({ de, a, d, retraso, ax: de.x, ay: de.y, bx: a.x, by: a.y, indirecto: !!de.s.indirecto, muere: a.hp <= 0 });
}
function atacar(att, def) {
  const d = tirada(danioBase(att, def, att.x, att.y));
  aplicarDanio(att, def, d);
  eventoDisparo(att, def, d, 0);
  if (att.bando === 'j') P.doctrina[att.tipo].usos++;
  if (def.hp > 0 && puedeContraatacar(def, att, att.x, att.y)) {
    const c = tirada(danioBase(def, att, def.x, def.y, true));
    aplicarDanio(def, att, c);
    eventoDisparo(def, att, c, 450);
  }
  att.atacado = true; att.movido = true;
  B.unidades = B.unidades.filter((u) => u.hp > 0);
  comprobarFin();
}

// Camino casilla por casilla (para animar el movimiento)
function rutaHasta(u, tx, ty) {
  const k = (x, y) => y * W + x;
  const dist = new Map([[k(u.x, u.y), 0]]), prev = new Map();
  const cola = [[0, u.x, u.y]];
  while (cola.length) {
    cola.sort((a, b) => a[0] - b[0]);
    const [d, x, y] = cola.shift();
    if (x === tx && y === ty) break;
    if (d > dist.get(k(x, y))) continue;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!inb(nx, ny)) continue;
      const c = costo(u, nx, ny);
      if (c >= 99) continue;
      const o = unidadEn(nx, ny);
      if (o && o.bando !== u.bando) continue;
      const nd = d + c;
      if (nd < (dist.has(k(nx, ny)) ? dist.get(k(nx, ny)) : Infinity)) { dist.set(k(nx, ny), nd); prev.set(k(nx, ny), k(x, y)); cola.push([nd, nx, ny]); }
    }
  }
  const ruta = [];
  let cur = k(tx, ty);
  if (!prev.has(cur)) return [{ x: u.x, y: u.y }, { x: tx, y: ty }];
  while (cur !== undefined) { ruta.unshift({ x: cur % W, y: Math.floor(cur / W) }); cur = prev.get(cur); }
  return ruta;
}

function moverA(u, x, y) {
  u.ruta = rutaHasta(u, x, y);
  u.x = x; u.y = y; u.movido = true;
  const c = ciudadEn(x, y);
  if (c && u.s.captura && c.dueno !== u.bando) {
    c.dueno = u.bando;
    registrar(`${u.bando === 'j' ? 'Conquistaste' : 'El enemigo tomó'} ${c.hq ? 'el CUARTEL' : 'un sector'}.`);
    comprobarFin();
    return true;
  }
  return false;
}

function inicioTurno(bando) {
  for (const u of B.unidades) {
    if (u.bando !== bando) continue;
    u.movido = false; u.atacado = false;
    const c = ciudadEn(u.x, u.y);
    if (c && c.dueno === bando && u.hp < u.s.hp) u.hp = Math.min(u.s.hp, u.hp + CONFIG.curacionCiudad);
  }
}

function comprobarFin() {
  if (B.terminado) return;
  const vivosJ = B.unidades.some((u) => u.bando === 'j');
  const vivosE = B.unidades.some((u) => u.bando === 'e');
  const hqJ = B.mapa.ciudades.find((c) => c.hq === 'j');
  const hqE = B.mapa.ciudades.find((c) => c.hq === 'e');
  if (!vivosJ) return terminar(false, 'Tus tropas fueron aniquiladas.');
  if (hqJ.dueno === 'e') return terminar(false, 'El enemigo tomó tu cuartel.');
  if (B.info.jefe) {
    if (!B.unidades.some((u) => u.jefe)) terminar(true, `¡Derrotaste a ${B.info.jefeTipo.nombre}!`);
  } else if (!vivosE) terminar(true, 'Eliminaste a todas las fuerzas enemigas.');
  else if (hqE.dueno === 'j') terminar(true, 'Tomaste el cuartel enemigo.');
}

// ------------------------------------------------------------------
//  IA enemiga
// ------------------------------------------------------------------
async function turnoEnemigo() {
  B.fase = 'enemigo'; B.sel = null; B.estado = 'libre';
  inicioTurno('e');
  actualizarUI();
  const orden = B.unidades.filter((u) => u.bando === 'e').sort((a, b) => (b.s.indirecto ? 1 : 0) - (a.s.indirecto ? 1 : 0));
  for (const u of orden) {
    if (B.terminado) return;
    if (u.hp <= 0) continue;
    await accionIA(u);
    actualizarUI();
  }
  if (B.terminado) return;
  B.turno++;
  if (B.turno > CONFIG.limiteTurnos) { terminar(false, 'Se agotó el tiempo de la ofensiva.'); return; }
  B.fase = 'jugador';
  inicioTurno('j');
  registrar(`Turno ${B.turno}.`);
  actualizarUI();
}

async function accionIA(u) {
  const rivales = B.unidades.filter((o) => o.bando === 'j' && multiplicador(u, o) > 0);
  const metas = rivales.map((o) => [o.x, o.y]);
  if (u.s.captura) for (const c of B.mapa.ciudades) if (c.dueno !== 'e') metas.push([c.x, c.y]);
  const dmap = campoDistancias(u.s.clase, metas);
  let mejor = { sc: -Infinity, t: { x: u.x, y: u.y }, obj: null };
  const opciones = alcanzables(u);
  for (const t of opciones) {
    const movido = t.x !== u.x || t.y !== u.y;
    const ter = terreno(t.x, t.y);
    let base = (u.s.clase === 'pie' || u.s.clase === 'oruga') ? ter.def * 6 : 0;
    if (u.s.indirecto) {
      let cerca = Infinity;
      for (const o of rivales) cerca = Math.min(cerca, manh(t.x, t.y, o.x, o.y));
      if (cerca !== Infinity) base -= Math.abs(cerca - u.s.rango[1]) * 2 + (cerca < u.s.rango[0] ? 8 : 0);
    } else {
      const dd = dmap[t.y * W + t.x];
      base -= (dd === Infinity ? 40 : dd) * 1.5;
    }
    const c = ciudadEn(t.x, t.y);
    if (c && u.s.captura && c.dueno !== 'e') base += c.hq ? 300 : 30;
    if (base > mejor.sc) mejor = { sc: base, t, obj: null };
    if (movido && !u.s.disparaTrasMover) continue;
    for (const o of objetivos(u, t.x, t.y)) {
      const dmg = danioBase(u, o, t.x, t.y);
      let sc = base + dmg * 4 + (dmg >= o.hp ? 30 : 0);
      if (dmg < o.hp && puedeContraatacar(o, u, t.x, t.y)) sc -= danioBase(o, u, o.x, o.y, true, o.hp - dmg) * 2.5;
      if (sc > mejor.sc) mejor = { sc, t, obj: o };
    }
  }
  if (mejor.t.x !== u.x || mejor.t.y !== u.y) {
    moverA(u, mejor.t.x, mejor.t.y);
    await espera(CONFIG.velocidadIA + (Vista3D ? (u.ruta.length - 1) * 170 : 0));
    if (B.terminado) return;
  }
  if (mejor.obj && mejor.obj.hp > 0) {
    atacar(u, mejor.obj);
    await espera(CONFIG.velocidadIA + (Vista3D ? (u.s.indirecto ? 900 : 450) : 0));
  }
}

// ------------------------------------------------------------------
//  Fin de batalla y progresión
// ------------------------------------------------------------------
function sumarXP(tipo, cant) {
  const d = P.doctrina[tipo];
  let subidas = 0;
  d.xp += cant;
  while (d.nivel < CONFIG.vet.nivelMax && d.xp >= CONFIG.xpParaSubir(d.nivel)) {
    d.xp -= CONFIG.xpParaSubir(d.nivel);
    d.nivel++; subidas++;
  }
  if (d.nivel >= CONFIG.vet.nivelMax) d.xp = 0;
  return subidas;
}

function terminar(victoria, motivo) {
  if (B.terminado) return;
  B.terminado = true;
  if (victoria) for (const u of B.unidades) if (u.bando === 'j') B.xp[u.tipo] = (B.xp[u.tipo] || 0) + CONFIG.xp.porSobrevivir;
  const filas = [];
  for (const tipo of Object.keys(B.xp)) {
    const cant = Math.round(B.xp[tipo]);
    const antes = P.doctrina[tipo].nivel;
    const sub = sumarXP(tipo, cant);
    filas.push({ tipo, cant, antes, sub });
  }
  const jugado = B.info.n;
  if (victoria) {
    P.victorias++;
    if (jugado === P.maxNivel) P.maxNivel++;
    P.nivel = Math.min(jugado + 1, P.maxNivel);
  } else P.derrotas++;
  guardar();
  setTimeout(() => mostrarResultado(victoria, motivo, filas, jugado), Vista3D ? 1500 : 600);
}

// ------------------------------------------------------------------
//  Interacción del jugador
// ------------------------------------------------------------------
function puedeActuar(u) { return u && u.bando === 'j' && !u.atacado && B.fase === 'jugador' && !B.terminado; }

function casillasDeMovimiento() {
  if (!B.sel || B.estado !== 'seleccionada') return [];
  return alcanzables(B.sel);
}
function casillasDeAtaque() {
  const u = B.sel;
  if (!u || u.atacado) return [];
  if (B.estado === 'movida' && !u.s.disparaTrasMover) return [];
  return objetivos(u, u.x, u.y);
}

function clicCasilla(x, y) {
  if (!B || B.fase !== 'jugador' || B.terminado) return;
  const o = unidadEn(x, y);
  const u = B.sel;
  // 1) Atacar a un enemigo marcado en rojo
  if (u && o && o.bando === 'e' && casillasDeAtaque().includes(o)) {
    atacar(u, o);
    B.sel = null; B.estado = 'libre'; B.previo = null; B.info_sel = o.hp > 0 ? o : null;
    actualizarUI();
    return;
  }
  // 2) Mover a una casilla celeste
  if (u && B.estado === 'seleccionada' && !o) {
    const dest = casillasDeMovimiento().find((c) => c.x === x && c.y === y);
    if (dest) {
      const desde = { x: u.x, y: u.y };
      const conquisto = moverA(u, x, y);
      B.estado = 'movida';
      B.previo = conquisto ? null : desde; // conquistar no se deshace
      actualizarUI();
      return;
    }
  }
  // 3) Elegir otra unidad propia
  if (o && o.bando === 'j') {
    if (u && u !== o && B.estado === 'movida') u.atacado = true; // la anterior queda en posición
    if (u === o) { /* sigue seleccionada */ }
    else if (puedeActuar(o) && !o.movido) { B.sel = o; B.estado = 'seleccionada'; B.previo = null; }
    else { B.sel = null; B.estado = 'libre'; }
    B.info_sel = o;
    actualizarUI();
    return;
  }
  // 4) Casilla vacía o enemigo fuera de alcance: solo información
  B.info_sel = o || null;
  if (!(u && B.estado === 'movida')) { B.sel = null; B.estado = 'libre'; }
  actualizarUI();
}

function esperarUnidad() {
  if (B.sel) { B.sel.movido = true; B.sel.atacado = true; }
  B.sel = null; B.estado = 'libre'; B.previo = null;
  actualizarUI();
}
function deshacerMovimiento() {
  if (!B.sel || B.estado !== 'movida' || !B.previo) return;
  B.sel.x = B.previo.x; B.sel.y = B.previo.y; B.sel.movido = false;
  B.estado = 'seleccionada'; B.previo = null;
  actualizarUI();
}
function finDeTurno() {
  if (B.fase !== 'jugador' || B.terminado) return;
  if (B.sel && B.estado === 'movida') B.sel.atacado = true;
  turnoEnemigo();
}

// ------------------------------------------------------------------
//  Dibujo
// ------------------------------------------------------------------
const cv = $('mapa');
const ctx = cv.getContext('2d');
function ajustarCanvas() {
  const dpr = window.devicePixelRatio || 1;
  cv.width = W * T * dpr; cv.height = H * T * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function dibujarTerreno(c, mapa, x, y, t) {
  const clave = mapa.t[y][x], ter = TERRENOS[clave];
  const px = x * t, py = y * t;
  c.fillStyle = ter.color;
  c.fillRect(px, py, t, t);
  const s = t / 56;
  c.save(); c.translate(px, py); c.scale(s, s);
  switch (clave) {
    case 'bosque':
      c.fillStyle = '#2b4220';
      for (const [a, b] of [[14, 22], [36, 18], [26, 40], [44, 42]]) {
        c.beginPath(); c.moveTo(a, b - 11); c.lineTo(a - 8, b + 6); c.lineTo(a + 8, b + 6); c.fill();
      }
      break;
    case 'colina':
      c.fillStyle = '#857447';
      c.beginPath(); c.ellipse(28, 40, 22, 14, 0, Math.PI, 0); c.fill();
      break;
    case 'montana':
      c.fillStyle = '#55514a';
      c.beginPath(); c.moveTo(6, 48); c.lineTo(26, 10); c.lineTo(46, 48); c.fill();
      c.fillStyle = '#d9d4c7';
      c.beginPath(); c.moveTo(26, 10); c.lineTo(20, 22); c.lineTo(32, 22); c.fill();
      break;
    case 'agua':
      c.strokeStyle = 'rgba(200,230,240,.35)'; c.lineWidth = 2;
      for (const yy of [18, 36]) {
        c.beginPath();
        for (let xx = 6; xx <= 50; xx += 2) c.lineTo(xx, yy + Math.sin(xx / 5) * 3);
        c.stroke();
      }
      break;
    case 'ciudad':
      c.fillStyle = '#5a5249';
      c.fillRect(8, 26, 12, 22); c.fillRect(22, 16, 12, 32); c.fillRect(36, 30, 12, 18);
      c.fillStyle = '#c9b98f';
      for (const [a, b] of [[11, 30], [25, 21], [25, 31], [39, 34]]) c.fillRect(a, b, 4, 4);
      break;
    case 'trinchera':
      c.strokeStyle = '#3b301e'; c.lineWidth = 5;
      c.beginPath(); c.moveTo(4, 30);
      for (let i = 1; i <= 6; i++) c.lineTo(4 + i * 8, i % 2 ? 22 : 34);
      c.stroke();
      break;
    case 'barro':
      c.fillStyle = '#463826';
      for (const [a, b, r] of [[14, 16, 5], [38, 24, 6], [22, 40, 7], [44, 44, 4]]) { c.beginPath(); c.arc(a, b, r, 0, 7); c.fill(); }
      break;
  }
  c.restore();
}

function dibujarCiudades(c, mapa, t) {
  const s = t / 56;
  for (const ci of mapa.ciudades) {
    const px = ci.x * t, py = ci.y * t;
    const col = ci.dueno === 'j' ? '#4f8fd6' : ci.dueno === 'e' ? '#d6544f' : '#d8d2c2';
    c.save(); c.translate(px, py); c.scale(s, s);
    c.fillStyle = '#222'; c.fillRect(42, 4, 2, 18);
    c.fillStyle = col; c.fillRect(44, 4, 10, 7);
    if (ci.hq) {
      c.fillStyle = col;
      estrella(c, 10, 10, 7);
    }
    c.restore();
  }
}
function estrella(c, cx, cy, r) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
    c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  c.closePath(); c.fill();
}

function dibujarUnidad(u, ahora) {
  const px = u.x * T, py = u.y * T, cx = px + T / 2, cy = py + T / 2 - 3;
  const base = u.bando === 'j' ? '#3d6fa8' : '#a8423d';
  const borde = u.bando === 'j' ? '#cfe2ff' : '#ffd6d2';
  const hecha = u.bando === 'j' && B.fase === 'jugador' && u.atacado;
  ctx.globalAlpha = hecha ? 0.55 : 1;
  ctx.fillStyle = base; ctx.strokeStyle = borde; ctx.lineWidth = 2;
  const r = u.jefe ? 22 : 18;
  ctx.beginPath();
  if (u.s.clase === 'oruga') { redondeado(ctx, cx - r, cy - r * 0.8, r * 2, r * 1.6, 6); }
  else if (u.s.clase === 'aire') { ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy + r * 0.8); ctx.lineTo(cx - r, cy + r * 0.8); ctx.closePath(); }
  else if (u.s.clase === 'mar') { ctx.ellipse(cx, cy, r, r * 0.65, 0, 0, 7); }
  else { ctx.arc(cx, cy, r, 0, 7); }
  ctx.fill(); ctx.stroke();
  if (u.jefe) {
    ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, 7); ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${u.jefe ? 12 : 11}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(UNIDADES[u.tipo].abrev, cx, cy + (u.s.clase === 'aire' ? 5 : 1));
  // veteranía
  if (u.vet > 0) {
    ctx.fillStyle = '#f2c14e';
    ctx.font = '700 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('★' + u.vet, px + 3, py + 8);
  }
  // barra de vida
  const f = u.hp / u.s.hp;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(px + 8, py + T - 9, T - 16, 5);
  ctx.fillStyle = f > 0.6 ? '#7bd389' : f > 0.3 ? '#f2c14e' : '#ff6b5e';
  ctx.fillRect(px + 8, py + T - 9, (T - 16) * f, 5);
  ctx.globalAlpha = 1;
}
function redondeado(c, x, y, w, h, r) {
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function dibujar() {
  if (Vista3D) return; // la vista 3D dibuja por su cuenta
  requestAnimationFrame(dibujar);
  if (!B || $('pantalla-batalla').hidden) return;
  const ahora = performance.now();
  ctx.clearRect(0, 0, W * T, H * T);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) dibujarTerreno(ctx, B.mapa, x, y, T);
  ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1;
  for (let x = 0; x <= W; x++) { ctx.beginPath(); ctx.moveTo(x * T + 0.5, 0); ctx.lineTo(x * T + 0.5, H * T); ctx.stroke(); }
  for (let y = 0; y <= H; y++) { ctx.beginPath(); ctx.moveTo(0, y * T + 0.5); ctx.lineTo(W * T, y * T + 0.5); ctx.stroke(); }
  dibujarCiudades(ctx, B.mapa, T);

  for (const c of casillasDeMovimiento()) {
    ctx.fillStyle = 'rgba(120,180,255,.32)';
    ctx.fillRect(c.x * T + 2, c.y * T + 2, T - 4, T - 4);
  }
  const atq = casillasDeAtaque();
  for (const o of atq) {
    ctx.strokeStyle = '#ff6b5e'; ctx.lineWidth = 3;
    ctx.strokeRect(o.x * T + 3, o.y * T + 3, T - 6, T - 6);
  }
  if (B.sel) {
    ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 3;
    ctx.strokeRect(B.sel.x * T + 1.5, B.sel.y * T + 1.5, T - 3, T - 3);
  }
  if (B.hover) {
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(B.hover.x * T + 1, B.hover.y * T + 1, T - 2, T - 2);
  }
  for (const u of B.unidades) dibujarUnidad(u, ahora);

  B.textos = B.textos.filter((tx) => ahora - tx.t < 900);
  for (const tx of B.textos) {
    const k = (ahora - tx.t) / 900;
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = tx.color; ctx.font = '700 18px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 3;
    ctx.strokeText(tx.txt, tx.x * T + T / 2, tx.y * T + 12 - k * 18);
    ctx.fillText(tx.txt, tx.x * T + T / 2, tx.y * T + 12 - k * 18);
    ctx.globalAlpha = 1;
  }
}

function casillaDesdeEvento(ev) {
  const r = cv.getBoundingClientRect();
  const x = Math.floor((ev.clientX - r.left) / r.width * W);
  const y = Math.floor((ev.clientY - r.top) / r.height * H);
  return inb(x, y) ? { x, y } : null;
}
cv.addEventListener('click', (ev) => { const c = casillaDesdeEvento(ev); if (c) clicCasilla(c.x, c.y); });
cv.addEventListener('mousemove', (ev) => {
  const c = casillaDesdeEvento(ev);
  if (!B) return;
  if (!c) { B.hover = null; return; }
  if (!B.hover || B.hover.x !== c.x || B.hover.y !== c.y) { B.hover = c; panelInfo(); }
});
cv.addEventListener('mouseleave', () => { if (B) { B.hover = null; panelInfo(); } });

// ------------------------------------------------------------------
//  Interfaz
// ------------------------------------------------------------------
function mostrar(id) {
  for (const p of document.querySelectorAll('.pantalla')) p.hidden = p.id !== id;
  window.scrollTo(0, 0);
}
function registrar(txt) {
  if (!B) return;
  B.log.unshift(txt);
  B.log = B.log.slice(0, 40);
}
const fmt = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');

function fichaUnidad(u) {
  const b = UNIDADES[u.tipo];
  const bando = u.bando === 'j' ? 'Tuya' : 'Enemiga';
  return `<div class="ficha ${u.bando === 'j' ? 'aliada' : 'enemiga'}">
    <div class="ficha-tit"><strong>${b.nombre}</strong><span>${bando}${u.jefe ? ' · JEFE' : ''}${u.vet ? ' · ★' + u.vet : ''}</span></div>
    <dl class="stats">
      <div><dt>Vida</dt><dd>${u.hp}/${u.s.hp}</dd></div>
      <div><dt>Ataque</dt><dd>${fmt(u.s.atk)}</dd></div>
      <div><dt>Defensa</dt><dd>${fmt(u.s.def)}</dd></div>
      <div><dt>Mov.</dt><dd>${u.s.mov}</dd></div>
      <div><dt>Alcance</dt><dd>${u.s.rango[0]}–${u.s.rango[1]}</dd></div>
    </dl>
    <p class="nota">${b.desc}</p>
  </div>`;
}

function panelInfo() {
  if (!B) return;
  const foco = B.hover || (B.info_sel ? { x: B.info_sel.x, y: B.info_sel.y } : null) || (B.sel ? { x: B.sel.x, y: B.sel.y } : null);
  let html = '';
  if (B.sel && B.hover) {
    const o = unidadEn(B.hover.x, B.hover.y);
    if (o && o.bando === 'e' && casillasDeAtaque().includes(o)) {
      const d = danioBase(B.sel, o, B.sel.x, B.sel.y);
      const vivo = d < o.hp;
      const contra = vivo && puedeContraatacar(o, B.sel, B.sel.x, B.sel.y) ? danioBase(o, B.sel, o.x, o.y, true, o.hp - d) : 0;
      html += `<div class="pronostico"><strong>Pronóstico</strong> Daño ≈ ${Math.round(d)}${vivo ? '' : ' (lo elimina)'} · Contraataque ≈ ${Math.round(contra)}</div>`;
    }
  }
  if (foco) {
    const u = unidadEn(foco.x, foco.y);
    if (u) html += fichaUnidad(u);
    const ter = terreno(foco.x, foco.y);
    const c = ciudadEn(foco.x, foco.y);
    html += `<div class="terreno-info"><strong>${ter.nombre}</strong>${c ? ` · ${c.hq ? 'Cuartel' : 'Sector'} ${c.dueno === 'j' ? 'tuyo' : c.dueno === 'e' ? 'enemigo' : 'neutral'}` : ''}<p class="nota">${ter.desc}</p></div>`;
  }
  if (!html) html = '<p class="nota">Tocá una de tus unidades (azules) para moverla. Las casillas celestes muestran hasta dónde llega; los marcos rojos, a quién puede atacar.</p>';
  $('info').innerHTML = html;
}

function actualizarUI() {
  if (!B) return;
  const i = B.info;
  $('b-nivel').textContent = `Nivel ${i.n}`;
  $('b-tipo').textContent = i.jefe ? `Jefe: ${i.jefeTipo.nombre}` : i.elite ? 'Élite' : (i.era === 1 ? 'Gran Guerra' : 'Segunda Guerra');
  $('b-tipo').className = 'chip' + (i.jefe ? ' jefe' : i.elite ? ' elite' : '');
  $('b-turno').textContent = `Turno ${B.turno}/${CONFIG.limiteTurnos}`;
  $('b-fase').textContent = B.terminado ? 'Batalla terminada' : B.fase === 'jugador' ? 'Tu turno' : 'Turno enemigo…';
  $('b-objetivo').textContent = textoObjetivo();
  const propias = B.unidades.filter((u) => u.bando === 'j').length;
  const rivales = B.unidades.filter((u) => u.bando === 'e').length;
  const sectores = B.mapa.ciudades.filter((c) => c.dueno === 'j').length;
  $('b-fuerzas').textContent = `Tropas ${propias} vs ${rivales} · Sectores ${sectores}/${B.mapa.ciudades.length}`;
  const enTurno = B.fase === 'jugador' && !B.terminado;
  $('btn-fin').disabled = !enTurno;
  $('btn-esperar').disabled = !enTurno || !B.sel;
  $('btn-deshacer').disabled = !enTurno || B.estado !== 'movida' || !B.previo;
  $('log').innerHTML = B.log.map((l) => `<li>${l}</li>`).join('');
  panelInfo();
}

// ---------------- Pantalla de campaña ----------------
function dibujarPrevia(info) {
  const c = $('previa'), t = 22;
  const dpr = window.devicePixelRatio || 1;
  c.width = W * t * dpr; c.height = H * t * dpr;
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const mapa = generarMapa(info);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) dibujarTerreno(g, mapa, x, y, t);
  dibujarCiudades(g, mapa, t);
  return mapa;
}

function totalEjercito() { return TIPOS_JUGADOR.reduce((s, k) => s + (desbloqueado(k) ? P.ejercito[k] || 0 : 0), 0); }

function renderCampania() {
  const info = infoNivel(P.nivel);
  $('c-nivel').textContent = P.nivel;
  $('c-max').textContent = `Récord: nivel ${P.maxNivel} · ${P.victorias} victorias · ${P.derrotas} derrotas`;
  $('c-prev').disabled = P.nivel <= 1;
  $('c-next').disabled = P.nivel >= P.maxNivel;
  const etiqueta = info.jefe ? `JEFE · ${info.jefeTipo.nombre}` : info.elite ? 'Nivel élite' : 'Nivel normal';
  $('c-tipo').textContent = etiqueta;
  $('c-tipo').className = 'chip' + (info.jefe ? ' jefe' : info.elite ? ' elite' : '');
  $('c-era').textContent = info.era === 1 ? 'Gran Guerra · 1914–1918' : 'Segunda Guerra · 1939–1945';
  const mapa = dibujarPrevia(info);
  const cuenta = {};
  for (const fila of mapa.t) for (const k of fila) cuenta[k] = (cuenta[k] || 0) + 1;
  const terr = Object.entries(cuenta).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${TERRENOS[k].nombre} ${Math.round(v / (W * H) * 100)}%`).join(' · ');
  $('c-terreno').textContent = terr;
  $('c-desc').textContent = info.jefe ? info.jefeTipo.desc
    : info.elite ? 'El enemigo trae más tropas y más veteranía que de costumbre.'
    : 'Tomá el cuartel enemigo o eliminá todas sus tropas.';

  // Ejército
  const cupos = CONFIG.espacios(P.nivel);
  const total = totalEjercito();
  $('c-cupos').textContent = `${Math.min(total, cupos)}/${cupos} cupos`;
  $('c-cupos').className = 'cupos' + (total > cupos ? ' exceso' : '');
  const lista = $('c-ejercito');
  lista.innerHTML = '';
  for (const k of TIPOS_JUGADOR) {
    const b = UNIDADES[k], d = P.doctrina[k];
    const abierto = desbloqueado(k);
    const sinAgua = k === 'submarino' && !info.costero;
    const li = document.createElement('li');
    li.className = 'tropa' + (abierto ? '' : ' bloqueada');
    const necesita = CONFIG.xpParaSubir(d.nivel);
    const pct = d.nivel >= CONFIG.vet.nivelMax ? 100 : Math.round(d.xp / necesita * 100);
    const prox = (b.mejoras || []).find((m) => m.nivel > d.nivel);
    li.innerHTML = abierto ? `
      <div class="tropa-cab">
        <span class="sigla">${b.abrev}</span>
        <div class="tropa-nombre"><strong>${b.nombre}</strong><span>Doctrina ${d.nivel}${d.nivel >= CONFIG.vet.nivelMax ? ' (máx.)' : ''}</span></div>
        <div class="contador">
          <button type="button" class="mini" data-k="${k}" data-d="-1" aria-label="Quitar ${b.nombre}">−</button>
          <output>${P.ejercito[k] || 0}</output>
          <button type="button" class="mini" data-k="${k}" data-d="1" aria-label="Agregar ${b.nombre}" ${total >= cupos || sinAgua ? 'disabled' : ''}>+</button>
        </div>
      </div>
      <div class="progreso-xp" title="${d.xp}/${necesita} XP"><i style="width:${pct}%"></i></div>
      <p class="nota">${sinAgua ? 'Este mapa no tiene mar: los submarinos no se despliegan.' : prox ? `Nivel ${prox.nivel}: ${prox.desc}` : 'Todas las mejoras conseguidas.'}</p>`
      : `<div class="tropa-cab"><span class="sigla">${b.abrev}</span><div class="tropa-nombre"><strong>${b.nombre}</strong><span>Se desbloquea en el nivel ${b.desbloqueo}</span></div></div>`;
    lista.appendChild(li);
  }
  $('btn-batalla').disabled = total === 0 || (total === (P.ejercito.submarino || 0) && !info.costero);
}

$('c-ejercito').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-k]');
  if (!b) return;
  const k = b.dataset.k, d = +b.dataset.d;
  const n = Math.max(0, (P.ejercito[k] || 0) + d);
  if (d > 0 && totalEjercito() >= CONFIG.espacios(P.nivel)) return;
  P.ejercito[k] = n;
  guardar();
  renderCampania();
});
$('c-prev').addEventListener('click', () => { P.nivel = Math.max(1, P.nivel - 1); guardar(); renderCampania(); });
$('c-next').addEventListener('click', () => { P.nivel = Math.min(P.maxNivel, P.nivel + 1); guardar(); renderCampania(); });
$('btn-batalla').addEventListener('click', () => {
  // recortar si hay más tropas que cupos
  const cupos = CONFIG.espacios(P.nivel);
  let sobra = totalEjercito() - cupos;
  for (const k of [...TIPOS_JUGADOR].reverse()) {
    while (sobra > 0 && (P.ejercito[k] || 0) > 0) { P.ejercito[k]--; sobra--; }
  }
  guardar();
  iniciarBatalla();
});
$('btn-reiniciar').addEventListener('click', () => { $('confirmar').hidden = false; });
$('btn-no').addEventListener('click', () => { $('confirmar').hidden = true; });
$('btn-si').addEventListener('click', () => { P = progresoNuevo(); guardar(); $('confirmar').hidden = true; renderCampania(); });

$('btn-fin').addEventListener('click', finDeTurno);
$('btn-esperar').addEventListener('click', esperarUnidad);
$('btn-deshacer').addEventListener('click', deshacerMovimiento);
$('btn-retirada').addEventListener('click', () => { if (B && !B.terminado) terminar(false, 'Ordenaste la retirada.'); });

// ---------------- Pantalla de resultado ----------------
function mostrarResultado(victoria, motivo, filas, jugado) {
  mostrar('pantalla-resultado');
  $('r-titulo').textContent = victoria ? 'Victoria' : 'Derrota';
  $('r-titulo').className = victoria ? 'gano' : 'perdio';
  $('r-motivo').textContent = `Nivel ${jugado}. ${motivo}`;
  $('r-xp').innerHTML = filas.length ? filas.map((f) => `<li><span>${UNIDADES[f.tipo].nombre}</span><span>+${f.cant} XP${f.sub ? ` · <b>¡Doctrina ${f.antes} → ${f.antes + f.sub}!</b>` : ''}</span></li>`).join('')
    : '<li><span>Ninguna tropa ganó experiencia.</span></li>';
  $('r-nota').textContent = victoria ? '' : 'La experiencia ganada se conserva. Reforzá la doctrina y volvé a intentarlo.';
  const ent = $('r-entrenamiento');
  ent.innerHTML = '';
  $('r-ent-bloque').hidden = !victoria;
  $('r-continuar').hidden = victoria;
  if (victoria) {
    const cant = CONFIG.xp.entrenamientoBase + CONFIG.xp.entrenamientoPorNivel * jugado;
    $('r-ent-txt').textContent = `Elegí qué tropa mandar a entrenamiento: +${cant} XP de doctrina.`;
    for (const k of TIPOS_JUGADOR.filter(desbloqueado)) {
      if (P.doctrina[k].nivel >= CONFIG.vet.nivelMax) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'opcion';
      b.innerHTML = `<strong>${UNIDADES[k].nombre}</strong><span>Doctrina ${P.doctrina[k].nivel}</span>`;
      b.addEventListener('click', () => {
        const sub = sumarXP(k, cant);
        guardar();
        ent.innerHTML = `<p class="nota">${UNIDADES[k].nombre} completó el entrenamiento${sub ? ` y subió a doctrina ${P.doctrina[k].nivel}` : ''}.</p>`;
        $('r-continuar').hidden = false;
      });
      ent.appendChild(b);
    }
    if (!ent.children.length) $('r-continuar').hidden = false;
  }
}
$('r-continuar').addEventListener('click', () => { B = null; mostrar('pantalla-campania'); renderCampania(); });

// ------------------------------------------------------------------
if (Vista3D) {
  cv.hidden = true;
  Vista3D.iniciar($('marco'));
  $('btn-girar').addEventListener('click', () => Vista3D.girar(1));
  $('btn-cenital').addEventListener('click', (ev) => { ev.currentTarget.textContent = Vista3D.alternarCenital() ? 'Vista inclinada' : 'Vista cenital'; });
  $('btn-acercar').addEventListener('click', () => Vista3D.zoom(-1));
  $('btn-alejar').addEventListener('click', () => Vista3D.zoom(1));
} else {
  $('vista-ctrl').hidden = true;
}
renderCampania();
mostrar('pantalla-campania');
requestAnimationFrame(dibujar);

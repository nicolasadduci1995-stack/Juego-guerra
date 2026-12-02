// =====================================================================
//  FRENTE DE ACERO — DATOS DEL JUEGO
//  Este archivo es para tocar: cambiá números, agregá unidades o
//  terrenos y recargá la página. No hace falta tocar juego.js.
// =====================================================================

const CONFIG = {
  ancho: 12,            // columnas del mapa
  alto: 9,              // filas del mapa
  tamCelda: 56,         // píxeles por casilla
  finPrimeraGuerra: 10, // niveles 1..10 = Gran Guerra; 11+ = Segunda Guerra
  nivelCostaMin: 11,    // desde acá pueden aparecer mapas con mar
  limiteTurnos: 30,     // si se pasa, la batalla se pierde
  factorContra: 0.75,   // el contraataque pega al 75 %
  velocidadIA: 280,     // ms entre acciones del enemigo
  curacionCiudad: 2,    // vida que recupera una unidad en ciudad propia

  // Cupos de tropas que podés llevar según el nivel
  espacios: (n) => Math.min(12, 4 + Math.floor(n / 2)),

  // Veteranía: cuánto mejora un tipo de tropa por cada nivel de doctrina
  vet: { hpPct: 0.06, atkPct: 0.08, def: 0.25, nivelMax: 10 },

  // Experiencia: se gana USANDO las tropas (no hay recursos)
  xp: {
    porDanio: 2,              // XP por cada punto de daño causado
    porBaja: 12,              // XP extra por eliminar una unidad
    porSobrevivir: 4,         // XP por cada unidad que vuelve viva tras ganar
    entrenamientoBase: 50,    // XP del entrenamiento después de ganar
    entrenamientoPorNivel: 5, // + este valor × nivel de campaña
  },
  xpParaSubir: (nivel) => 60 + 50 * nivel,

  // Enemigo: "peso" total del ejército rival según el nivel
  enemigo: { base: 2.5, porNivel: 0.75, max: 13, vetPorNivel: 0.25, bonusElite: 1.35 },
};

// clase de movimiento: pie | oruga | aire | mar
// costo 99 = intransitable
const TERRENOS = {
  llanura:   { nombre: 'Llanura',   color: '#7d8f4e', def: 0,    costo: { pie: 1, oruga: 1,  aire: 1, mar: 99 },
               desc: 'Terreno abierto. Ideal para tanques.' },
  bosque:    { nombre: 'Bosque',    color: '#3f5a2c', def: 0.25, costo: { pie: 2, oruga: 3,  aire: 1, mar: 99 },
               bonusAtk: { francotirador: 0.25 },
               desc: 'Cobertura +25 %. Francotiradores +25 % de ataque. Frena a los tanques.' },
  colina:    { nombre: 'Colina',    color: '#8e9154', def: 0.2,  costo: { pie: 2, oruga: 2,  aire: 1, mar: 99 },
               alcanceExtra: ['artilleria', 'francotirador', 'pesados', 'canon'],
               desc: 'Cobertura +20 %. Artillería, morteros y francotiradores +1 de alcance.' },
  montana:   { nombre: 'Montaña',   color: '#6f6a60', def: 0.4,  costo: { pie: 3, oruga: 99, aire: 1, mar: 99 },
               desc: 'Cobertura +40 %. Los tanques no pueden entrar.' },
  ciudad:    { nombre: 'Ciudad',    color: '#8a7f70', def: 0.3,  costo: { pie: 1, oruga: 1,  aire: 1, mar: 99 },
               desc: 'Sector a conquistar. Cobertura +30 % y cura a tus tropas.' },
  trinchera: { nombre: 'Trinchera', color: '#6b5a3a', def: 0.45, defOruga: 0.1, costo: { pie: 1, oruga: 2, aire: 1, mar: 99 },
               desc: 'Cobertura +45 % para la infantería (solo +10 % para tanques).' },
  barro:     { nombre: 'Barro',     color: '#5b4a33', def: -0.1, costo: { pie: 2, oruga: 3,  aire: 1, mar: 99 },
               desc: 'Te deja expuesto (-10 %) y frena a todos.' },
  agua:      { nombre: 'Mar',       color: '#2f5a73', def: 0,    costo: { pie: 99, oruga: 99, aire: 1, mar: 1 },
               desc: 'Solo submarinos y aviones.' },
};

// blanco: blando | blindado | aire | naval   (qué tipo de objetivo ES)
// vs:     multiplicador de daño contra cada tipo de objetivo (0 = no puede atacarlo)
// indirecto: dispara de lejos y no recibe contraataque (ni lo hace)
// disparaTrasMover: false = si se mueve, no puede atacar ese turno
// mejoras: lo que gana el tipo al llegar a cierto nivel de doctrina
const UNIDADES = {
  infanteria: {
    nombre: 'Infantería', abrev: 'INF', clase: 'pie', blanco: 'blando',
    hp: 10, atk: 4, def: 1.5, mov: 3, rango: [1, 1], captura: true,
    vs: { blando: 1.0, blindado: 0.3, aire: 0.15, naval: 0.3 },
    desbloqueo: 1, peso: 1, posicion: 'frente',
    desc: 'Pelotón versátil. Conquista sectores y aguanta en trincheras.',
    mejoras: [
      { nivel: 3, desc: '+1 movimiento', mod: { mov: 1 } },
      { nivel: 6, desc: '+25 % ataque', mod: { atkPct: 0.25 } },
      { nivel: 9, desc: '+2 defensa', mod: { def: 2 } },
    ],
  },
  ametralladora: {
    nombre: 'Ametralladora', abrev: 'AMT', clase: 'pie', blanco: 'blando',
    hp: 10, atk: 5, def: 2, mov: 2, rango: [1, 2], captura: true,
    vs: { blando: 1.4, blindado: 0.35, aire: 1.4, naval: 0.2 },
    desbloqueo: 1, peso: 1.3, posicion: 'frente',
    desc: 'Barre infantería y derriba aviones. Lenta.',
    mejoras: [
      { nivel: 3, desc: '+1 defensa', mod: { def: 1 } },
      { nivel: 6, desc: '+1 alcance', mod: { alcance: 1 } },
      { nivel: 9, desc: '+25 % ataque', mod: { atkPct: 0.25 } },
    ],
  },
  francotirador: {
    nombre: 'Francotirador', abrev: 'FRC', clase: 'pie', blanco: 'blando',
    hp: 7, atk: 5.5, def: 1, mov: 3, rango: [2, 3], captura: true,
    vs: { blando: 1.6, blindado: 0.15, aire: 0, naval: 0 },
    desbloqueo: 2, peso: 1.3, posicion: 'atras',
    desc: 'Letal contra infantería a distancia. Frágil. Brilla en bosques y colinas.',
    mejoras: [
      { nivel: 3, desc: '+1 alcance', mod: { alcance: 1 } },
      { nivel: 6, desc: '+25 % ataque', mod: { atkPct: 0.25 } },
      { nivel: 9, desc: '+1 movimiento', mod: { mov: 1 } },
    ],
  },
  pesados: {
    nombre: 'Morteros', abrev: 'MRT', clase: 'pie', blanco: 'blando',
    hp: 9, atk: 6, def: 1.5, mov: 2, rango: [2, 3], captura: true, indirecto: true,
    vs: { blando: 1.3, blindado: 0.7, aire: 0, naval: 0.5 },
    desbloqueo: 3, peso: 1.6, posicion: 'atras',
    desc: 'Arma pesada de apoyo. Dispara por encima de la cobertura.',
    mejoras: [
      { nivel: 3, desc: '+1 alcance', mod: { alcance: 1 } },
      { nivel: 6, desc: '+1 movimiento', mod: { mov: 1 } },
      { nivel: 9, desc: '+25 % ataque', mod: { atkPct: 0.25 } },
    ],
  },
  artilleria: {
    nombre: 'Artillería', abrev: 'ART', clase: 'pie', blanco: 'blando',
    hp: 9, atk: 8, def: 1, mov: 2, rango: [2, 4], indirecto: true, disparaTrasMover: false,
    vs: { blando: 1.2, blindado: 1.1, aire: 0, naval: 0.9 },
    desbloqueo: 4, peso: 2, posicion: 'atras',
    desc: 'Golpe devastador a distancia. Si se mueve, no dispara ese turno.',
    mejoras: [
      { nivel: 3, desc: '+1 alcance', mod: { alcance: 1 } },
      { nivel: 6, desc: 'Puede moverse y disparar', mod: { moverYDisparar: true } },
      { nivel: 9, desc: '+25 % ataque', mod: { atkPct: 0.25 } },
    ],
  },
  avion: {
    nombre: 'Avión', abrev: 'AVN', clase: 'aire', blanco: 'aire',
    hp: 9, atk: 6, def: 2, mov: 6, rango: [1, 1],
    vs: { blando: 1.1, blindado: 1.3, aire: 1.0, naval: 1.2 },
    desbloqueo: 6, peso: 2.6, posicion: 'atras',
    desc: 'Vuela sobre cualquier terreno. Temé a las ametralladoras.',
    mejoras: [
      { nivel: 3, desc: '+1 movimiento', mod: { mov: 1 } },
      { nivel: 6, desc: '+25 % ataque', mod: { atkPct: 0.25 } },
      { nivel: 9, desc: '+2 defensa', mod: { def: 2 } },
    ],
  },
  tanque: {
    nombre: 'Tanque', abrev: 'TNQ', clase: 'oruga', blanco: 'blindado',
    hp: 14, atk: 7, def: 4, mov: 4, rango: [1, 1],
    vs: { blando: 1.2, blindado: 1.0, aire: 0.1, naval: 0.4 },
    desbloqueo: 8, peso: 2.6, posicion: 'frente',
    desc: 'Blindado y rápido en llano. Sufre en bosque, barro y montaña.',
    mejoras: [
      { nivel: 3, desc: '+1 movimiento', mod: { mov: 1 } },
      { nivel: 6, desc: '+2 defensa', mod: { def: 2 } },
      { nivel: 9, desc: '+25 % ataque', mod: { atkPct: 0.25 } },
    ],
  },
  submarino: {
    nombre: 'Submarino', abrev: 'SUB', clase: 'mar', blanco: 'naval',
    hp: 11, atk: 7, def: 2.5, mov: 4, rango: [1, 1],
    vs: { blando: 0.5, blindado: 0.5, aire: 0, naval: 1.5 },
    desbloqueo: 11, peso: 2.2, posicion: 'agua',
    desc: 'Solo en mapas con mar. Caza barcos y hostiga la costa.',
    mejoras: [
      { nivel: 3, desc: '+1 movimiento', mod: { mov: 1 } },
      { nivel: 6, desc: '+25 % ataque', mod: { atkPct: 0.25 } },
      { nivel: 9, desc: '+1 alcance', mod: { alcance: 1 } },
    ],
  },

  // ----- Unidades solo enemigas (jefes) -----
  bunker: {
    nombre: 'Búnker', abrev: 'BNK', clase: 'pie', blanco: 'blindado', soloEnemigo: true,
    hp: 20, atk: 5, def: 4, mov: 0, rango: [1, 2],
    vs: { blando: 1.3, blindado: 0.5, aire: 0.8, naval: 0.3 },
    desc: 'Nido fortificado. No se mueve.',
  },
  canon: {
    nombre: 'Gran Cañón', abrev: 'GC', clase: 'pie', blanco: 'blindado', soloEnemigo: true,
    hp: 30, atk: 7, def: 3, mov: 0, rango: [2, 5], indirecto: true,
    vs: { blando: 1.0, blindado: 1.0, aire: 0, naval: 1.0 },
    desc: 'Cañón de asedio. Enorme alcance; indefenso si lo rodeás.',
  },
  coloso: {
    nombre: 'Coloso', abrev: 'CLS', clase: 'oruga', blanco: 'blindado', soloEnemigo: true,
    hp: 45, atk: 9, def: 6, mov: 3, rango: [1, 1],
    vs: { blando: 1.2, blindado: 1.1, aire: 0.3, naval: 0.5 },
    desc: 'Supertanque. Solo artillería y blindados le hacen mella.',
  },
  acorazado: {
    nombre: 'Acorazado', abrev: 'ACZ', clase: 'mar', blanco: 'naval', soloEnemigo: true,
    hp: 50, atk: 8, def: 5, mov: 2, rango: [2, 4], indirecto: true,
    vs: { blando: 1.1, blindado: 1.0, aire: 0.4, naval: 1.2 },
    desc: 'Bombardea la costa. Necesitás submarinos o aviones.',
  },
  as: {
    nombre: 'As del Cielo', abrev: 'AS', clase: 'aire', blanco: 'aire', soloEnemigo: true,
    hp: 30, atk: 8, def: 3, mov: 7, rango: [1, 1],
    vs: { blando: 1.0, blindado: 1.2, aire: 1.3, naval: 1.0 },
    desc: 'Piloto legendario. Las ametralladoras son tu mejor defensa.',
  },
};

// Cada 10 niveles hay un jefe. Rotan en este orden (10, 20, 30, 40, 50...).
const JEFES = [
  { id: 'fortaleza', nombre: 'La Fortaleza',
    desc: 'Una línea fortificada protege al Gran Cañón. Destruí el cañón para ganar.',
    unidades: [{ tipo: 'canon', jefe: true, lugar: 'hq' }, { tipo: 'bunker' }, { tipo: 'bunker' }] },
  { id: 'coloso', nombre: 'El Coloso de Acero',
    desc: 'Un supertanque avanza hacia tu cuartel. Destruilo.',
    unidades: [{ tipo: 'coloso', jefe: true }] },
  { id: 'acorazado', nombre: 'El Acorazado', costero: true,
    desc: 'Un acorazado bombardea la costa. Hundilo.',
    unidades: [{ tipo: 'acorazado', jefe: true, lugar: 'agua' }] },
  { id: 'as', nombre: 'El As del Cielo',
    desc: 'Un piloto legendario y su escuadrilla dominan el aire. Derribalo.',
    unidades: [{ tipo: 'as', jefe: true }, { tipo: 'avion' }, { tipo: 'avion' }] },
];

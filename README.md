# Frente de Acero

Juego de estrategia por turnos ambientado en la Primera y la Segunda Guerra Mundial.
Funciona como un ajedrez con terreno: cada tropa tiene su forma de moverse y de atacar,
y el mapa cambia quién tiene ventaja.

**No hay recursos.** Tus tropas mejoran **porque las usás**: si combatís con artillería,
tu artillería sube de nivel. Después de cada victoria podés además mandar un tipo de tropa a
**entrenamiento**.

## Cómo jugar

Abrí `index.html` en el navegador (doble clic). No hace falta instalar nada ni tener internet.
El progreso se guarda solo en el navegador.

El campo de batalla es un **tablero 3D de maquetas**: soldados, tanques, aviones, barcos,
bosques, colinas, montañas, trincheras con alambre de púas, barro, ciudades y mar.
- **Girar tablero** rota la vista 90°; **Vista cenital** la pone desde arriba.
- Rueda del mouse o botones **+ / −** para el zoom; arrastrá para recorrer el mapa.
- Animaciones suaves: las tropas caminan casilla por casilla, los tanques giran, los aviones
  planean, los árboles y las banderas se mueven, el mar ondula. Al atacar hay fogonazo,
  trazadoras u obuses en arco, explosión y el número de daño.

1. **Campaña**: elegí el nivel, mirá el mapa y armá tu ejército con los cupos disponibles.
2. **Batalla**: tocá una unidad azul. Las casillas celestes muestran a dónde puede ir y los
   marcos rojos, a quién puede atacar. Cada unidad mueve y después ataca una vez por turno.
3. **Victoria**: tomá el cuartel enemigo (★ rojo) con infantería o eliminá todas sus tropas.
   En los niveles de jefe tenés que destruir al jefe.
4. **Resultado**: tus tropas suman experiencia según lo que hicieron, y elegís a quién entrenar.
   Si perdés, la experiencia se conserva, así que podés volver a intentarlo más fuerte.

## Diseño

### Bucle principal
Elegir nivel → ver el terreno → armar el ejército → batalla por turnos → experiencia por uso →
entrenamiento → siguiente nivel.

### Tropas

| Tropa | Fuerte contra | Débil contra | Detalle |
|---|---|---|---|
| Infantería | infantería | tanques | Conquista sectores. Aguanta en trincheras. |
| Ametralladora | infantería, aviones | tanques | Alcance 1–2. Lenta. |
| Francotirador | infantería | blindados | Alcance 2–3. +25 % en bosque, +1 alcance en colina. |
| Morteros (pesados) | infantería | — | Fuego indirecto: no recibe contraataque. |
| Artillería | todo lo terrestre | aviones, tanques que se le acercan | Alcance 2–4. Si se mueve, no dispara. |
| Avión | blindados, barcos | ametralladoras | Vuela sobre cualquier terreno. |
| Tanque | infantería, blindados | artillería | Rápido en llano; no entra a montañas. |
| Submarino | barcos | — | Solo en mapas con mar. |

### Terreno
Llanura, bosque, colina, montaña, ciudad, trinchera, barro y mar. Cada uno cambia el costo de
movimiento y la cobertura (por ejemplo, la trinchera da +45 % de defensa a la infantería y
casi nada a los tanques). Los niveles 1–10 son de la Gran Guerra (trincheras y barro); desde el
11 es la Segunda Guerra y aparecen mapas costeros.

### Progresión (sin recursos)
- **Doctrina por tipo de tropa** (niveles 0–10): se gana experiencia por daño causado, bajas
  y supervivencia. Cada nivel sube vida, ataque y defensa.
- **Mejoras especiales** en los niveles 3, 6 y 9 (por ejemplo, la artillería en nivel 6
  puede moverse y disparar en el mismo turno).
- **Entrenamiento**: después de cada victoria elegís un tipo de tropa para darle experiencia
  extra. Sirve para levantar tropas que usás poco.
- **Desbloqueos** por avance de campaña: francotirador (2), morteros (3), artillería (4),
  avión (6), tanque (8), submarino (11).
- **Cupos**: arrancás con 4 tropas y llegás a 12.

### Niveles especiales
- Cada 5 niveles: **élite** (más tropas enemigas y más veteranas).
- Cada 10 niveles: **jefe**, rotando entre La Fortaleza (gran cañón y búnkeres),
  El Coloso de Acero (supertanque), El Acorazado (hay que hundirlo desde el mar o el aire) y
  El As del Cielo (necesitás antiaéreos y aviones). Después del 40 vuelven más fuertes.
- Podés rejugar niveles anteriores para entrenar (si querés "viciar").

## Cómo modificarlo

Casi todo lo jugable está en **`js/datos.js`**, con comentarios:
- `CONFIG`: tamaño del mapa, límite de turnos, cupos, ritmo de experiencia, dificultad enemiga.
- `TERRENOS`: costos de movimiento, cobertura, bonus.
- `UNIDADES`: estadísticas, contra qué es fuerte cada una, mejoras por nivel, en qué nivel se
  desbloquea. Para agregar una tropa nueva, copiá una existente y cambiale la clave.
- `JEFES`: los jefes y su escolta.

`js/juego.js` tiene el motor: mapas, movimiento, combate, IA enemiga e interfaz.

`js/vista3d.js` dibuja el tablero en 3D con Three.js (`js/vendor/three.min.js`). Cada tropa se
arma con piezas simples en la función `modelo()`, y cada terreno se decora en `decorar()`:
ahí se cambian formas, colores y tamaños. Si Three.js no carga, el juego vuelve solo a la
vista 2D.

### Fórmula de daño
```
daño = ataque × multiplicador(contra ese tipo) × (0,5 + 0,5 × vida restante)
       × (1 − cobertura del terreno) − defensa × 0,5        (mínimo 1, ±10 % de azar)
```
El contraataque pega al 75 %.

## ¿Y Unreal / Unity / Godot?

Sí, se puede hacer con un motor. Para este tipo de juego (2D, por turnos, sobre una grilla)
la mejor opción es **Godot**: gratis, liviano y muy bueno para 2D. Unreal está pensado para 3D
de alto presupuesto y sería excesivo para esto; Unity funciona, pero es más pesado.

Este prototipo está hecho en HTML + JavaScript a propósito: se abre con doble clic, se modifica
con cualquier editor y sirve para probar y ajustar las reglas rápido. Cuando el diseño
esté afinado, la lógica (datos de tropas, fórmula de daño, IA, progresión) se puede pasar
casi igual a Godot para sumarle arte, sonido y animaciones.

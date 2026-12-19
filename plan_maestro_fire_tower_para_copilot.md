# Plan Maestro de Desarrollo: Fire Tower (Edición Digital)

Este documento funciona como **contexto base** y **guía de prompts** para construir *Fire Tower* en Visual Studio Code usando GitHub Copilot en lenguaje natural.

> **Tip clave para Copilot:** Guardá este archivo en la raíz de tu proyecto (por ejemplo como `GAME_DESIGN.md`) y mencionalo en el chat de Copilot usando `#file:GAME_DESIGN.md` cada vez que le pidas generar una parte nueva. Así nunca pierde el contexto de las reglas.

---

## 1. Arquitectura y Stack Tecnológico

Para que el juego funcione local hoy y sea muy fácil pasarlo a **multijugador online** mañana (usando Supabase, Socket.io o PartyKit), todo el estado y las reglas deben vivir en funciones puras sin depender de React ni del DOM.

* **Stack recomendado:** React + TypeScript + Vite + Tailwind CSS + Lucide Icons.
* **Estructura de carpetas:**
  ```text
  src/
  ├── types/
  │   └── game.ts          # Tipos estrictos (Tablero, Cartas, Jugadores, Estado)
  ├── data/
  │   └── cards.ts         # Catálogo exacto de las 54 cartas y sus patrones
  ├── engine/              # LÓGICA PURA (100% portable a un servidor online)
  │   ├── board.ts         # Inicialización del mapa 16x16, zonas y adyacencias
  │   ├── patterns.ts      # Rotación (0°, 90°, 180°, 270°), espejado y validación
  │   ├── rules.ts         # Flujo de turno, propagación, Firestorm, eliminación
  │   └── ai.ts            # Bot heurístico para jugar contra la PC
  ├── components/          # INTERFAZ VISUAL
  │   ├── Board.tsx        # Grilla 16x16 con hover preview de patrones
  │   ├── CardHand.tsx     # Mano del jugador, rotación y descarte
  │   ├── WindCompass.tsx  # Veleta animada y dado de 8 caras
  │   ├── PlayerHUD.tsx    # Estado de Bucket / Reckless Abandon y cartas
  │   └── GameLog.tsx      # Historial de acciones
  └── App.tsx              # Conexión entre el motor y la UI
  ```

---

## 2. Especificaciones Exactas del Juego (Reglas y Datos)

### A. El Tablero (Grilla de 16 × 16)
Coordenadas de `(0, 0)` arriba a la izquierda a `(15, 15)` abajo a la derecha:
* **Eternal Flame (Centro):** Bloque de `2 × 2` en `(7,7), (7,8), (8,7), (8,8)`. Contiene fuego permanente que **no puede apagarse ni cubrirse con cortafuegos**.
* **Áreas de Torre (4 esquinas, `3 × 3` cada una):**
  * **Noroeste (Jugador 1 - Azul/Norte):** Filas `0..2`, Columnas `0..2`. Casilla objetivo (Torre): `(0, 0)`.
  * **Noreste (Jugador 2 - Verde/Este):** Filas `0..2`, Columnas `13..15`. Casilla objetivo (Torre): `(0, 15)`.
  * **Suroeste (Jugador 3 - Rojo/Oeste):** Filas `13..15`, Columnas `0..2`. Casilla objetivo (Torre): `(15, 0)`.
  * **Sureste (Jugador 4 - Amarillo/Sur):** Filas `13..15`, Columnas `13..15`. Casilla objetivo (Torre): `(15, 15)`.
  *(Nota: En partidas de 2 jugadores, usar esquinas opuestas, ej. Noroeste y Sureste).*
* **Estados posibles de una celda:** `empty`, `fire` (gema naranja), `firebreak` (ficha violeta), `eternal_flame`.

### B. Reglas Fundamentales de Colocación
1. **Fuego (`fire`):**
   * Toda gema colocada debe quedar **conectada ortogonalmente** (arriba, abajo, izquierda, derecha — nunca en diagonal) a una gema de fuego existente o a la *Eternal Flame*.
   * Si se juega un patrón múltiple (ej. línea de 3 o cruz), al menos una gema del patrón debe tocar ortogonalmente fuego previo, o todas deben quedar conectadas entre sí formando una cadena continua desde el fuego existente.
   * No puede colocarse sobre celdas que ya tienen fuego, cortafuegos o la *Eternal Flame*.
2. **Agua (Extinguir fuego):**
   * Quita gemas de fuego del tablero.
   * **Restricción:** Las cartas de Agua **NO pueden** usarse dentro de ningún área de torre `3 × 3` (ni propia ni rival). Para apagar fuego en tu torre solo sirve la carta personal *Bucket*.
3. **Cortafuegos (`firebreak`):**
   * Pueden colocarse en cualquier celda vacía (incluso dentro de áreas de torre, excepto sobre la casilla objetivo exacta de la torre o la *Eternal Flame*).
   * **Restricción clave:** Dos cortafuegos **NO pueden tocarse ortogonalmente** entre sí (sí pueden tocarse en diagonal).
   * El fuego no puede atravesar ni colocarse encima de un cortafuego.

### C. Mazo Completo (52 Cartas de Acción + 2 Eventos)
* **Viento (16 cartas):**
  * `Wind Shift` (Norte, Sur, Este, Oeste — varias copias): Cambia la veleta a la dirección indicada (incluso si ya apuntaba ahí) **Y** coloca 1 gema de fuego adyacente ortogonalmente en esa dirección.
  * `Gust / Wind Die` (Dado de viento): Lanza el dado de 8 caras (`N, S, E, O` o sus versiones con `+1 gema`) y actualiza el viento.
* **Fuego (14 cartas):**
  * `Ember` / `Spark`: Coloca 1 o 2 gemas adyacentes ortogonalmente.
  * `Flare Up`: Línea recta de 3 gemas (rotación libre 0°/90°).
  * `Burning Snag`: Patrón en forma de "L" o esquina (3 gemas). *Excepción: puede saltar 1 casilla en diagonal o sobre un cortafuego según el diagrama de la carta.*
  * `Explosion`: Patrón en cruz `+` o `3×3` con centro vacío. *Excepción: puede colocarse centrada sobre un cortafuego o saltando 1 espacio.*
* **Agua (12 cartas):**
  * `Smokejumper`: Apaga 1 o 2 gemas en cualquier lugar fuera de torres.
  * `Fire Engine`: Apaga una línea de 3 gemas fuera de torres.
  * `Air Drop`: Apaga un área de `2 × 2` fuera de torres.
* **Cortafuegos (10 cartas):**
  * `Scratch Line`: Coloca 2 cortafuegos en diagonal.
  * `Dozer Line`: Coloca 2 o 3 cortafuegos separados (respetando la regla de no adyacencia ortogonal).
  * `Reforest / Deforest`: Quita hasta 2 cortafuegos existentes del tablero o coloca 1 nuevo.
* **Eventos (2 cartas):**
  * `Firestorm`: Se baraja en la mitad inferior del mazo al iniciar. Apenas alguien la roba, se detiene el turno: se tira el dado de viento y **cada gema de fuego en el tablero** intenta propagarse 1 casilla ortogonal en esa dirección (si está libre y no hay cortafuego). Luego se descarta y el jugador roba otra carta.
  * `Mutual Aid` (Opcional): Intercambio o robo compartido entre jugadores.

### D. Flujo de Turno y Cartas Personales
1. **Fase 1 — Avance del Viento (Obligatorio):** El jugador activo debe colocar **1 gema de fuego** en cualquier celda vacía que sea adyacente ortogonalmente a un fuego existente en la **dirección actual del viento**. (Si no hay movimientos legales posibles, se omite).
2. **Fase 2 — Acción Principal (Obligatorio):** El jugador elige **1 de estas 2 opciones**:
   * Jugar **1 carta** de su mano y resolver su efecto.
   * Descartar hasta todas las cartas de su mano y robar cartas nuevas hasta volver a su límite de mano (5 cartas inicialmente).
3. **Acción Gratuita — Carta Personal (`Bucket` / `Reckless Abandon`):**
   * Al inicio está del lado **Bucket** (1 solo uso por partida): En cualquier momento de tu turno, podés girarla para apagar hasta 3 gemas en línea recta dentro de tu área de torre `3 × 3`.
   * Una vez usada, queda del lado **Reckless Abandon** por el resto de la partida: En tu turno, podés descartar 3 cartas de Agua y/o Cortafuegos de tu mano para colocar 2 gemas de fuego en el tablero.
4. **Eliminación y Shadow of the Wood:**
   * Si una gema de fuego entra en la casilla objetivo de una torre (`(0,0)`, `(0,15)`, `(15,0)` o `(15,15)`), esa torre es destruida.
   * En partidas de 3-4 jugadores: El jugador que dio el golpe final roba la mano del eliminado y su límite de mano sube en `+1` permanentemente. El jugador eliminado pasa a modo **Shadow of the Wood** (en su turno solo tira el dado de viento y coloca 1 gema donde indique el dado para vengarse).

---

## 3. Cómo trabajar con Copilot paso a paso (Prompts listos)

Abrí una carpeta vacía en Visual Studio Code, abrí la terminal y ejecutá:
```bash
npm create vite@latest fire-tower -- --template react-ts
cd fire-tower
npm install
npm install lucide-react
```
Luego abrí el **Copilot Chat** (`Ctrl + Alt + I`) e í pegando estos prompts uno por uno, probando que compile bien antes de pasar al siguiente:

### Paso 1: Crear los tipos y el tablero base
> **Prompt para Copilot:**
> "Lee `#file:GAME_DESIGN.md`. Crea el archivo `src/types/game.ts` con todas las interfaces necesarias para representar el tablero de 16x16, las celdas, la dirección del viento (N, S, E, W), los jugadores (incluyendo su torre, límite de mano, estado de Bucket/RecklessAbandon y si están en modo Shadow of the Wood), y las cartas con sus patrones relativos `[{dx, dy}]`. Asegurate de que toda la estructura sea serializable en JSON para soportar multijugador online en el futuro."

### Paso 2: Programar la lógica del tablero y patrones
> **Prompt para Copilot:**
> "Basándote en `#file:GAME_DESIGN.md` y `#file:src/types/game.ts`, crea `src/engine/board.ts` y `src/engine/patterns.ts`. Necesito funciones puras para:
> 1. Inicializar el tablero 16x16 con la Eternal Flame central 2x2 y las 4 zonas de torre 3x3.
> 2. Rotar un patrón de coordenadas `[{dx, dy}]` en 0, 90, 180 y 270 grados, y espejarlo.
> 3. Validar si un patrón puede colocarse en una coordenada `(row, col)` según el tipo de carta (fuego conectado ortogonalmente, agua prohibida dentro de torres, cortafuegos sin adyacencia ortogonal entre sí)."

### Paso 3: Cargar el mazo y el motor de turnos
> **Prompt para Copilot:**
> "Crea `src/data/cards.ts` con las 54 cartas descritas en `#file:GAME_DESIGN.md` y `src/engine/rules.ts` con la máquina de estados del turno:
> - Fase 1: obligatoriedad de colocar 1 gema en dirección del viento.
> - Fase 2: jugar carta o descartar/robar.
> - Soporte para la acción gratuita Bucket y Reckless Abandon.
> - Resolución automática de Firestorm al robarse y detección de destrucción de torres."

### Paso 4: Construir la interfaz visual
> **Prompt para Copilot:**
> "Crea una interfaz limpia y temática usando Tailwind CSS en `src/components/Board.tsx`, `src/components/CardHand.tsx` y `src/components/WindCompass.tsx`, conectando todo en `src/App.tsx`.
> - El tablero 16x16 debe mostrar claramente las áreas de torre 3x3, la Eternal Flame, las gemas de fuego y los cortafuegos.
> - Al seleccionar una carta de la mano, permitir rotarla con la tecla `R` o un botón, y mostrar una vista previa (preview verde si es válido, rojo si es inválido) al pasar el mouse por el tablero.
> - Incluir selector de modo de juego: 2 jugadores (Pass & Play o vs Bot) y 4 jugadores."

### Paso 5: Agregar la Inteligencia Artificial (Bot)
> **Prompt para Copilot:**
> "Crea `src/engine/ai.ts` con un jugador controlado por computadora que evalúe el tablero en su turno: primero elige la colocación de viento que más acerque el fuego a torres rivales o lo aleje de la suya; luego evalúa todas las cartas y rotaciones posibles para apagar fuego cerca de su torre, bloquear caminos con cortafuegos o empujar fuego hacia el enemigo."

---

## 4. Cómo hacer ajustes precisos de las cartas
Si al probar el juego querés ajustar el dibujo exacto de alguna carta específica de las fotos de tu Drive (por ejemplo, la forma exacta en L de *Burning Snag* o los 8 lados exactos del dado de viento), solo tenés que decirle a Copilot:
> *"En `src/data/cards.ts`, modificá el array `pattern` de la carta Burning Snag para que tenga forma de L de 3 casillas: `[{dx:0, dy:0}, {dx:1, dy:0}, {dx:1, dy:1}]`."*
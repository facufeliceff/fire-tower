# Fire Tower

Proyecto Vite, React, TypeScript y Tailwind CSS v4.

```bash
npm install
npm run dev
npm run build
npm run lint
npm test
```

Las pruebas utilizan el soporte nativo de TypeScript de Node.js 22.18 o superior.
La interfaz carga Cinzel e Inter desde Google Fonts; si no hay conexión usa
tipografías de respaldo del sistema.

## Jugar localmente

Ejecutá `npm run dev`, abrí la dirección que muestra Vite y elegí entre 2 y 4
jugadores. Pasá el dispositivo al siguiente jugador cuando aparezca el aviso.
Para jugar contra la computadora, elegí «Bot» para cada jugador que querés
automatizar. Los bots juegan sus acciones con una breve pausa; la configuración
se guarda junto con la partida y los guardados anteriores siguen funcionando.
Las casillas marcadas indican destinos posibles; seleccioná una carta y pasá el
cursor sobre el tablero para previsualizarla. El botón Rotar o la tecla `R`
recorren las rotaciones permitidas. Las acciones que requieren varias cartas o
casillas se completan con el botón Confirmar.
Los marcadores azules sobre el tablero representan una selección o vista previa
de agua, no fichas permanentes.

Para agregar ilustraciones propias, importá los PNG o SVG en
`src/ui/artwork.ts` y asignalos en `CARD_ARTWORK` por ID de carta o en
`TOWER_ARTWORK` por ID de torre. Sin imagen se conservan los gráficos actuales;
los diagramas de patrones siguen visibles y se actualizan al rotar.

La partida y su registro se guardan automáticamente en el almacenamiento local
del navegador y se recuperan al abrir la aplicación en el mismo dispositivo y
origen. «Nueva partida» elimina el guardado tras pedir confirmación; al terminar
la partida también podés empezar de nuevo. Si el almacenamiento no está
disponible o el guardado es incompatible, se muestra un aviso. Las selecciones
de cartas y casillas aún no confirmadas no se guardan.

La interfaz genera las tiradas y mezclas fuera del motor, y muestra los errores
de jugadas inválidas. Las cartas y diagramas marcados como provisionales siguen
sujetos a las limitaciones indicadas al final de este documento.

## Jugar online

Ambos jugadores deben abrir la aplicación en sus dispositivos y tener acceso a
internet. El anfitrión elige **Crear sala online**, espera la conexión y comparte
el código; el invitado lo ingresa en **Unirse a sala**. El modo online es para
dos jugadores: el anfitrión es Jugador 1 y el invitado Jugador 2. Para abrir la
app desde otra computadora hay que publicar los archivos de Vite en una URL
accesible o servirlos en la red local; `localhost` apunta a cada dispositivo
por separado. Es recomendable usar HTTPS fuera de localhost.

El anfitrión conserva el estado autoritativo y valida las acciones. Al invitado
se envía solo su propia mano, el tablero y la información pública: no se le
transmiten la mano rival ni las cartas del mazo. La interfaz del anfitrión
tampoco muestra la mano del invitado; sin embargo, como el motor se ejecuta en
su navegador, un anfitrión con acceso a herramientas de desarrollo puede
inspeccionar el estado completo. Este modo presupone un anfitrión de confianza.

PeerJS usa su PeerServer público para señalización y sus servidores STUN/TURN
predeterminados cuando son necesarios; se intercambian datos de conexión con
esos servicios. Algunas redes o bloqueadores pueden impedir la conexión.
Compartí el código únicamente con quien vaya a jugar: el primer invitado que
se conecta ocupa la sala. No hay reconexión ni guardado online: si alguno
cierra o recarga la página, la sala termina. La partida local guardada permanece
intacta al entrar o salir de una sala.

## Motor de juego

`src/engine/types.ts` define el estado serializable, `deck.ts` el catálogo,
`validators.ts` las validaciones y `gameEngine.ts` las transiciones puras.
`createDeck()` conserva las 54 cartas del catálogo; el mazo jugable contiene 53
porque Mutual Aid está desactivada. El estado registra la torre quemada por
separado de la ficha de su casilla para que siga siendo fuente de fuego.

Para crear una partida, proporcioná la tirada inicial y dos permutaciones de
índices: la primera mezcla las 52 cartas de acción y la segunda mezcla las 26
cartas de la mitad inferior (incluyendo Firestorm). El índice 0 del mazo es la
próxima carta en robarse. Por ejemplo, con permutaciones de identidad:

```ts
import { applyAction, createInitialGameState } from './src/engine/gameEngine.ts'

const indices = (length: number) => Array.from({ length }, (_, i) => i)
const game = createInitialGameState(2, {
  random: { dice: ['N'], shuffles: [indices(52), indices(26)] },
  // startingPlayerId: 'player-1',
})
const next = applyAction(game, {
  type: 'wind_advance',
  position: { row: 6, col: 7 },
})
```

En una partida real, el llamador debe suministrar tiradas y permutaciones
aleatorias. Cada `applyAction` recibe opcionalmente un `RandomInputs` como tercer
argumento: las tiradas y mezclas se consumen en el orden en que se necesitan
durante esa acción, incluidos eventos y eliminaciones encadenados. Para cada
mezcla, la permutación contiene todos los índices del descarte actual exactamente
una vez. Una entrada insuficiente o inválida produce un error y no modifica el
estado original; el llamador puede reintentar con entradas suficientes.

Las acciones y opciones de carta están tipadas por `GameAction` y `CardMove`.
El turno de Shadow se resuelve en pasos: `shadow_roll` y luego la acción de la
dirección obtenida; en el caso Este se pasan tres posiciones (o `null` cuando
no hay movimiento legal), o se utiliza `shadow_east_step` para resolverlas
una por una. En Sur, `shadow_south_skip` solo se admite si ninguna
de las cartas robadas tiene una jugada legal. Si no quedan cartas jugables para
robar, se continúa con las disponibles; un Firestorm que sea la única carta
restante se resuelve una vez por intento de robo, evitando un ciclo infinito.

El plan especifica los totales por categoría, pero no la cantidad de copias de
cada carta ni todos sus diagramas. Hasta contar con esos datos, las copias y
los patrones elegidos son provisionales; no representan una transcripción exacta
del mazo físico. Burning Snag, Explosion, el dado y las reglas de Shadow usan
las aclaraciones proporcionadas para esta implementación.

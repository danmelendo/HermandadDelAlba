# CLAUDE.md — La Hermandad del Alba

App de rol por escrito (asíncrono) de la campaña de la Hermandad del Alba (Pathfinder 1e). Nació como copia de **Roleros** (el repo hermano de Dan), sin la mesa de combate. UI en **español de España**, mobile-first, 480 px de ancho máximo (el biombo llega a 720).

> ⚠️ **El repo es público** (GitHub Pages gratis lo exige).
> - `HANDOFF.md` y `master/` están en `.gitignore`.
> - En el código, los commits y las migraciones **no puede aparecer nada de la trama**: misiones, PNJ y textos viven **solo en la base de datos**.

## Distribución y datos

- **Web:** <https://danmelendo.github.io/HermandadDelAlba/>. [web.yml](.github/workflows/web.yml) la publica en cada push a `main`. Las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` del repo son las mismas que en Roleros.
- **Base de datos COMPARTIDA con Roleros** (mismo proyecto de Supabase). Lee [supabase/README.md](supabase/README.md) antes de tocar SQL.
  - La Hermandad es la campaña `hermandad-del-alba`, fija en [src/lib/campana.ts](src/lib/campana.ts).
  - Está con `activa = false` para no salir en la portada de Roleros.
  - El esquema base está en las migraciones de Roleros. Aquí solo están las propias ([crónica, tablón y Foundry](supabase/migrations/20261202000000_cronica_tablon_foundry.sql) y [tiradas](supabase/migrations/20261203000000_tiradas.sql)). La primera redefine `get_ficha_revelada`.
  - Si reaplicas una, **reaplica las dos y en orden**: la de tiradas cambia `publicar`, `get_cronica` y `resolver_publicacion`.
  - SQL: `npm run sql -- fichero.sql`.
- **`localStorage` con prefijo `hermandad:`.** Las dos apps comparten el origen `danmelendo.github.io`: con el mismo prefijo se pisarían el jugador elegido.

## Estructura

```
src/
  router.tsx            /  ·  /instalar  ·  /j/$id (ficha, petate, crónica, tablón, diario, cuestionario)  ·  /master  ·  /master/cronica  ·  /master/tablon  ·  /master/conexiones  ·  /master/$id
  lib/api.ts            TODAS las llamadas a Supabase, tipadas
  lib/campana.ts        CAMPANA: la de esta app
  lib/cronica.ts        tipos de publicación (quién pide máster y si llevan tirada), resultados, estados de misión
  lib/tiradas.ts        qué puede tirar un personaje (con su bonificador), desglose y sugerencia por CD
  lib/foundry/pf1.ts    actor de Foundry (pf1) → ficha + oro + objetos del petate
  lib/ficha.ts          ESQUEMA de la ficha, HABILIDADES, conTotales()
  lib/reglas/           datos del Manual básico de PF1e para el asistente del biombo
  components/           Publicacion (tarjeta de la crónica), ElegirTirada, ImportarFoundry, Asistente, Retrato, Ojo…
  views/                Inicio, Jugador (pestañas), Ficha, Petate, Cronica, Tablon, Diario, Cuestionario · Master, MasterJugador, MasterCronica, MasterTablon, MasterConexiones
supabase/migrations/    lo propio de la Hermandad (el esquema base está en Roleros)
supabase/functions/discord/  Edge Function: el puente con Discord
scripts/                sql.mjs, discord-activar.mjs (npm run discord)
```

## Reglas que no se rompen

- **Máster por campaña.** El máster de la Hermandad va en `masters_campana`, nunca en `masters`, porque `masters` da todas las campañas de Roleros y su secreto.
  - `es_master_de(campana)` es la puerta: la usan las políticas «master de campana» y la app (`useSesion`).
  - Esas políticas solo SUMAN a las de Roleros. No toques ni quites las «master todo» de las tablas de Roleros.
- **El jugador no tiene cuenta.** Elige su nombre y todo lo hace por RPC `security definer`, que valida lo que recibe:
  - lectura: `get_cronica`, `get_tablero`, `ultima_resolucion` y las de Roleros (`get_ficha_revelada`, `get_mi_petate`…);
  - escritura: `publicar`, `retirar_publicacion`, `apuntarse_mision` e `importar_foundry`.
  - Ninguna política de `insert` ni de `select` para `anon` en las tablas nuevas, salvo leer los `canales` activos.
- **La ficha es del jugador:** en campañas `asincrona`, `get_ficha_revelada` la da entera (sin revelado). Los ojos de revelado del editor están apagados.
- **Crónica = publicaciones por canal.**
  - Tipos en `lib/cronica.ts`. El servidor (`publicar`) decide si pide máster: comercio, trueque, pruebas, entrenamiento, artesanía, profesión e investigar, siempre; charla y pensamiento, nunca; acción y «con otro personaje», si lo marca la casilla.
  - Lo privado («solo para el máster») no lo ven los demás jugadores ni sale a Discord.
  - El máster resuelve con `resolver_publicacion`, que es **atómica**: resultado (desplegable), respuesta, oro y objetos para el autor y el destinatario, y traspasos de objetos entre los dos petates. No lo repartas en llamadas sueltas.
- **Las tiradas las hace el servidor, nunca el móvil** ([20261203000000_tiradas.sql](supabase/migrations/20261203000000_tiradas.sql)). A diferencia de Roleros, aquí sí se tira.
  - El jugador (o Discord) solo dice QUÉ tira (`que`: `hab:sigilo`, `salv:fort`, `car:fue`, `ini`, `bmc` o `d20`), si toma 10 o 20 (`modo`, solo en habilidades y características) y los modificadores de la situación (`extra`).
  - El trigger `publicacion_tirada` tira el d20 y saca el bonificador de la ficha guardada (`preparar_tirada`): el total de la habilidad ya lleva atributo, rangos, clase y penalizador de armadura. Lo que llegue en `dado`, `bono` o `tirada` se ignora.
  - Sin rangos no se puede usar una habilidad que pide entrenamiento.
  - El máster puede tirar por el jugador una vez (`tirar_en_publicacion`) y pone la CD al resolver. La app sugiere éxito o fallo; en salvaciones, el 20 natural siempre pasa y el 1 siempre falla.
  - Lo que se ofrece en el desplegable sale de `lib/tiradas.ts`: solo es para enseñarlo, la cuenta buena es la del servidor.
- **Discord sin servidor:**
  - `avisar_discord()` llama a la Edge Function con la URL y la clave de Vault; la llaman pg_cron cada minuto y los triggers.
  - La función toma `discord_cerrojo` (una pasada a la vez), manda por webhook lo marcado `a_discord` / `resolucion_a_discord`, anuncia las misiones en el canal con `tablon` y lee los canales.
  - Lo leído entra con `origen = 'discord'` y `discord_id` único (sin duplicados).
  - La URL del webhook es secreta: vive en `canales_discord`, solo para el máster.
- **Foundry:**
  - El JSON exportado se convierte en el navegador (`convertirPf1`), sin suponer versión: lee `hp.value` u `offset` y `changes` en formato viejo o nuevo, y si llegan totales (`total`, `mod`), mandan ellos.
  - Lo que cambia en la web (oro total, PG actuales y objetos visibles) entra en `foundry_cola` por triggers. Lo que viene de Foundry entra con `roleros.desde_foundry = 'si'`, para no volver a la cola.
  - **El módulo de Foundry aún no existe:** falta saber la versión de Foundry y de pf1 del máster.
- **Los objetos no van en la ficha: van en el petate** (`inventario` + `jugadores.oro`). Un objeto con `visible = false` no lo ve el jugador ni va a Foundry.
- **Ficha = JSON libre:** listas como objetos con clave estable y en minúsculas ascii (`dotes.dote-xxx`), pintadas con `ordenados()`, y comparadas con `canon()`. El editor no se pinta hasta tener la ficha.
- **Unidades de Pathfinder:** pies, libras, galones y °F.
- **Service worker:** nunca cachea Supabase; la navegación va con `cache: "no-cache"`; si cambias su estrategia, sube `VERSION`.

## Aspecto

El de Roleros, de libro antiguo: cuero (`--cuero`) y tarjetas de pergamino (`.pagina`). Pero con letra para leer en el móvil (Dan dijo que la de Roleros era poco legible):

- **Alegreya** para el texto, a 17 px: letra de libro con el ojo grande. Sustituye a EB Garamond.
- **Cinzel** para títulos, etiquetas y botones, **nunca por debajo de 0,7 rem**.
- **Nada de góticas:** la fraktur del título y de la capitular era ilegible.

Las fuentes se sirven desde la app (`@fontsource`, subconjunto latin). Los iconos de `public/pwa` todavía son los de Roleros.

Para mirar el móvil con Chrome sin ventana: no baja de 500 px de ancho y recorta la captura. Mete la app en un `<iframe>` de 390 px.

## Estado (2026-12-02)

**Hecho**
- Portada (solo jugadores de la Hermandad), ficha con importación del JSON de Foundry, petate, crónica por canales, tablón con apuntarse, diario y retrato.
- Biombo:
  - jugadores y editor de ficha (con el asistente PF1e);
  - crónica con cola de lo pendiente y resolución con oro, objetos y traspasos;
  - tablón de misiones;
  - canales, Discord (quién es quién) y Foundry (clave, actores y cola).
- Edge Function de Discord escrita y comprobada con `deno check`, pero sin desplegar: espera al token del bot (`npm run discord`).

**Pendiente**
1. Bot de Discord: crearlo, `DISCORD_TOKEN` en `.env`, `npm run discord` y atar los canales.
2. Módulo de Foundry (`roleros-sync`), cuando se sepa la versión del máster.
   - Al abrir el mundo, aplicar primero `foundry_pendientes` y luego subir los actores (`foundry_subir`).
   - Después, subir cada cambio de actor y objeto.
3. Iconos y colores propios de la Hermandad.

## Comandos

```bash
npm run dev       # navegador (host: true → se abre desde el móvil por la IP local)
npm run build     # tsc + vite. Ejecútalo tras cada bloque de cambios
npm run sql -- supabase/migrations/20261202000000_cronica_tablon_foundry.sql
npm run discord   # despliega la función de Discord y le pone los secretos
```

# CLAUDE.md — La Hermandad del Alba

App de rol por escrito (asíncrono) de la campaña de la Hermandad del Alba (Pathfinder 1e). Nació como copia de **Roleros** (el repo hermano de Dan), sin la mesa de combate. UI en **español de España**, mobile-first, 480 px de ancho máximo (el despacho llega a 720).

> ⚠️ **El repo es público** (GitHub Pages gratis lo exige).
> - `HANDOFF.md` y `master/` están en `.gitignore`.
> - En el código, los commits y las migraciones **no puede aparecer nada de la trama**: misiones, PNJ y textos viven **solo en la base de datos**.

## Distribución y datos

- **Web:** <https://danmelendo.github.io/HermandadDelAlba/>. [web.yml](.github/workflows/web.yml) la publica en cada push a `main`. Las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` del repo son las mismas que en Roleros.
- **Base de datos COMPARTIDA con Roleros** (mismo proyecto de Supabase). Lee [supabase/README.md](supabase/README.md) antes de tocar SQL.
  - La Hermandad es la campaña `hermandad-del-alba`, fija en [src/lib/campana.ts](src/lib/campana.ts).
  - Está con `activa = false` para no salir en la portada de Roleros.
  - El esquema base está en las migraciones de Roleros. Aquí solo están las propias ([crónica, tablón y Foundry](supabase/migrations/20261202000000_cronica_tablon_foundry.sql) y [tiradas](supabase/migrations/20261203000000_tiradas.sql)). La primera redefine `get_ficha_revelada` (y [pg_ocultos](supabase/migrations/20270113000000_pg_ocultos.sql), otra vez).
  - Si reaplicas una, **reaplícalas todas y en orden** (crónica, tiradas, escenas, dados, contenedores, peticiones, hilos, música, push, foundry_objetos, con_quien, novedades, cofres, tablon_foundry, decide_el_master, tirada_resultado, sumar_al_hilo, fichas_pnj, imagenes, foundry_conservar, musica_url, objetos_a_foundry, editar_publicaciones, hilos_discord, habilidades_propias, codex, codex_objetos, codex_lectura, codex_sin_permisos_foundry, codex_permiso_foundry, pnj_hablan, imagenes_despues, reglas, reglas_compendio, ritmo, tiempo_libre, memoria, votaciones, trasfondo_imagenes, informes_mision, objetos_propios, pg_ocultos, varias_fichas, importar_foundry_master): la de tiradas cambia `publicar`, `get_cronica` y `resolver_publicacion`.
  - SQL: `npm run sql -- fichero.sql`.
- **`localStorage` con prefijo `hermandad:`.** Las dos apps comparten el origen `danmelendo.github.io`: con el mismo prefijo se pisarían el jugador elegido.

## Estructura

```
src/
  router.tsx            /  ·  /instalar  ·  /j/$id (ficha, equipo, crónica, tablón, gente, diario, registro, tiempo)  ·  /master (despacho)  ·  /master/cronica  ·  /master/tablon  ·  /master/conexiones  ·  /master/ritmo  ·  /master/tiempo  ·  /master/gente  ·  /master/ajustes  ·  /master/$id
  lib/api.ts            TODAS las llamadas a Supabase, tipadas
  lib/campana.ts        CAMPANA: la de esta app
  lib/cronica.ts        tipos de publicación (quién pide máster y si llevan tirada), resultados, estados de misión
  lib/tiradas.ts        qué puede tirar un personaje (con su bonificador), desglose y sugerencia por CD
  lib/foundry/pf1.ts    actor de Foundry (pf1) → ficha + oro + objetos del petate
  lib/foundry/exportar.ts  y al revés: ficha + petate → actor de pf1 11 para «Importar datos» (lazy: lleva los datos de reglas)
  lib/foundry/html.ts   texto con formato de la app → HTML de Foundry (lo usan exportar.ts y el módulo)
  lib/bonos.ts          bonos de los objetos de la casa: a qué se suman, tipos de PF1, textoBono() y limpiarBonos()
  lib/ficha.ts          ESQUEMA de la ficha, HABILIDADES, conTotales()
  lib/reglas/           datos del Manual básico de PF1e para el asistente del despacho y «Clases y razas» de Reglas (clases del Manual básico, el pistolero, las de la Guía del jugador avanzada y las híbridas de la Guía de clases avanzada, del nivel 1 al 20)
  components/           Publicacion (tarjeta de la crónica), ElegirTirada, ImportarFoundry, ExportarFoundry, ObjetoPropio, Asistente, Retrato, Ojo, EscenaHilo, Votacion…
  views/                Inicio, Jugador (pestañas), Ficha, Petate, Cronica, Tablon, Diario, Cuestionario, TiempoLibre, Gente · Master, MasterJugador, MasterCronica, MasterTablon, MasterConexiones, MasterRitmo, MasterTiempo, MasterGente, MasterAjustes
  views/MasterCodex, views/CodexJugador, components/codex/  Codex HDA: catálogo del máster, lector (lazy: solo se descargan al abrirlos) y su CSS
  lib/codex.ts          Codex HDA: tipos, llamadas, geometría de las láminas y saneado del HTML de Foundry
supabase/migrations/    lo propio de la Hermandad, en orden: crónica/tablón/Foundry, tiradas, escenas, dados, contenedores, peticiones, hilos, música, push (el esquema base está en Roleros)
supabase/functions/discord/  Edge Function: el puente con Discord
supabase/functions/codex/    Edge Function: recibe las imágenes del Codex que sube el módulo (npm run codex:desplegar)
scripts/                sql.mjs, discord-activar.mjs (npm run discord)
foundry/src/            módulo de Foundry hermandad-sync (npm run build:foundry)
foundry/voces/          módulo de Foundry hermandad-voces (aros de quien habla)
foundry/pf1-hide-player-hp/  módulo de Foundry «PF1 PG ocultos», en JS tal cual (sin compilar)
bot-voces/              bot de Discord que dice quién habla; corre en el PC del máster (LEEME.md para él)
```

## Reglas que no se rompen

- **Máster por campaña.** El máster de la Hermandad va en `masters_campana`, nunca en `masters`, porque `masters` da todas las campañas de Roleros y su secreto.
  - `es_master_de(campana)` es la puerta: la usan las políticas «master de campana» y la app (`useSesion`).
  - Esas políticas solo SUMAN a las de Roleros. No toques ni quites las «master todo» de las tablas de Roleros.
- **El jugador no tiene cuenta.** Elige su nombre y todo lo hace por RPC `security definer`, que valida lo que recibe:
  - lectura: `get_cronica`, `get_tablero`, `ultima_resolucion` y las de Roleros (`get_ficha_revelada`, `get_mi_petate`…);
  - escritura: `publicar`, `retirar_publicacion`, `apuntarse_mision` e `importar_foundry`.
  - Ninguna política de `insert` ni de `select` para `anon` en las tablas nuevas, salvo leer los `canales` activos.
- **Varias fichas por persona** ([20270114000000_varias_fichas.sql](supabase/migrations/20270114000000_varias_fichas.sql); también en Roleros): cada ficha sigue siendo una fila de `jugadores` (de ella cuelgan ficha, equipo, oro, retrato, actor de Foundry, crónica…). `jugadores.persona` agrupa las de una misma persona en una campaña.
  - **Solo una activa: la principal** (índice único `jugadores_una_principal`), la que ve y juega. Las demás, **guardadas** (`activo = false` con otra de su persona activa): fuera de la app del jugador, de «con quién», votos, ritmo…, pero se siguen sincronizando con su Foundry. **De baja** = ninguna activa.
  - En la página del jugador del despacho, «Fichas de …» (`FichasPersona`): la lista, «+ Otra ficha» (`crear_ficha`: guardada, id = nombre de la persona con número, con sus respuestas del registro) y «Hacer principal». En una guardada, el **«Ficha asignada»** también la hace principal (lo pidió Dan así). `hacer_principal` la marca asignada y pasa a ella los avisos push de sus móviles y su autor de Discord.
  - El móvil con una ficha que ya no es la principal salta a la nueva (`ficha_principal`, en `JugadorLayout`); si está de baja, a la portada.
  - Nombre y color son de la persona: un trigger los copia a todas sus fichas. El despacho enseña la principal con «N fichas guardadas»; «De baja» lista personas, no fichas.
  - `MasterJugador` monta el `Editor` con `key={jugadorId}`: al saltar de una ficha a otra el formulario empieza de cero (si no, guardaría los datos de la anterior en la nueva).
- **La ficha es del jugador:** en la Hermandad, `get_ficha_revelada` la da entera (sin revelado). Los ojos de revelado del editor están apagados.
  - Lo decide `campanas.ficha_secreta` (falsa aquí). **Roleros** usa estas mismas piezas (crónica, tiradas, tiempo libre…) en campañas con la ficha secreta, donde el jugador solo conoce lo revelado.
  - Por eso, en la primera migración van las ayudas `ficha_secreta(j)`, `revelado(j, ruta)`, `ruta_tirada(que)` y `ve_tirada(mira, tirador, que)`, y las respetan `nombre_pj` (el autor en la crónica), `publicacion_json` y `tirar_peticion` (con la ficha secreta, sin bonificador ni total: `tirada_oculta` / `oculta`), el tiempo libre (`tirada_info`, `semana_json`, el aviso de `resolver_semanas`), `get_imagen_ficha` e `importar_foundry` (rechaza fichas secretas).
  - **PG ocultos:** si la ficha trae `pg.oculto` (lo pone el módulo, ver Foundry), `get_ficha_revelada` le quita al jugador `pg.actual`; ve `pg.estimacion` y el máximo.
  - **Cualquier función nueva que devuelva datos de la ficha al jugador** (un bonificador, un total, un nombre) tiene que pasar por esas ayudas. Aquí no cambia nada, pero en Roleros se filtraría el secreto.
- **Crónica = publicaciones por canal. Decide el máster; el jugador solo dice lo que quiere hacer** ([20261207000000_peticiones.sql](supabase/migrations/20261207000000_peticiones.sql)). Dan lo pidió así: los jugadores no deciden lo que le toca decidir al máster.
  - **El jugador** elige el tipo (charla, pensamiento, acción, comercio…) y escribe. No elige tiradas ni marca si interviene el máster: `publicar` deja libre la charla y el pensamiento, y todo lo demás `pendiente` del máster. Los parámetros viejos de tirada se ignoran.
  - **El máster**, en cualquier publicación abierta (también en una charla, que puede volverse una prueba):
    - **Pedir tirada** (`pedir_tirada`): crea una publicación `peticion` que cuelga de la original (`responde_a`) y va dirigida a quien tira (`para`). Lleva qué tirar, el modo, sus modificadores y la CD, oculta (`cd_visible = false`; `get_cronica` no la da hasta cerrar) o visible. La original pasa a `espera`.
    - **Contestar** (`contestar_publicacion`): una narración que cuelga de ella, sin cerrar.
    - **Resolver** (`resolver_publicacion`): resuelta o rechazada, atómica con oro, objetos y traspasos. La CD de la última tirada sugiere el resultado.
    - **Sin más**: estado `vista`, sin sello ni mensaje.
  - **El jugador tira** (`tirar_peticion`, botón «Tirar» o «tiro» en Discord). Tira el servidor con su ficha, y la original vuelve a `pendiente`, a la cola del máster.
  - El punto de la pestaña Crónica sale mientras tenga tiradas por hacer o respuestas nuevas (`mis_avisos`).
  - Lo privado («solo para el máster») lo ven su autor, el máster y aquel a quien va (`para`). No sale a Discord.
- **Las tiradas las hace el servidor, nunca el móvil** ([20261203000000_tiradas.sql](supabase/migrations/20261203000000_tiradas.sql)). A diferencia de Roleros, aquí sí se tira.
  - Qué tirar, el modo (tomar 10 o 20, solo en habilidades y características) y los modificadores (`extra`) los pone el máster al pedirla. Qué tira (`que`):
    - `hab:sigilo`, `salv:fort`, `car:fue`, `ini` o `bmc`;
    - `ataque:cac` o `ataque:dist` (ataque base + FUE / DES);
    - `d20`;
    - `dados:NdM`: cualquier fórmula, de 1 a 20 dados de 2, 3, 4, 6, 8, 10, 12, 20 o 100 caras, para el daño o lo que sea. Cada dado se guarda en `dados`; `dado` es solo el d20 natural.
  - `d20` y `dados:` no necesitan ficha: el máster los tira en sus publicaciones (un PNJ).
  - El trigger `publicacion_tirada` tira el d20 y saca el bonificador de la ficha guardada (`preparar_tirada`): el total de la habilidad ya lleva atributo, rangos, clase y penalizador de armadura. Lo que llegue en `dado`, `bono` o `tirada` se ignora.
  - Sin rangos no se puede usar una habilidad que pide entrenamiento.
  - La CD sugiere éxito o fallo al resolver. En salvaciones, el 20 natural siempre pasa y el 1 siempre falla.
  - Lo que se ofrece en el desplegable sale de `lib/tiradas.ts`: solo es para enseñarlo, la cuenta buena es la del servidor.
- **Discord sin servidor:**
  - `avisar_discord()` llama a la Edge Function con la URL y la clave de Vault; la llaman pg_cron cada minuto y los triggers.
  - La función toma `discord_cerrojo` (una pasada a la vez), manda por webhook lo marcado `a_discord` / `resolucion_a_discord`, anuncia las misiones en el canal con `tablon` y lee los canales.
  - Lo leído entra con `origen = 'discord'` y `discord_id` único (sin duplicados).
  - La URL del webhook es secreta: vive en `canales_discord`, solo para el máster.
- **Foundry:**
  - El JSON exportado se convierte en el navegador (`convertirPf1`), sin suponer versión: lee `hp.value` u `offset` y `changes` en formato viejo o nuevo, y si llegan totales (`total`, `mod`), mandan ellos.
  - **Rasgos raciales:** en pf1 no vienen como objetos (feats `racial`), sino escritos en la descripción de la raza. `racialesDeRaza()` los saca de sus secciones «Rasgos raciales…» (un `<li><strong>Nombre</strong>: texto</li>` por rasgo).
  - **Descripciones enteras:** nunca se cortan al importar. En la ficha, cada rasgo, dote o conjuro enseña solo el nombre y se despliega al tocarlo; los metros entre paréntesis de la traducción se quitan.
    - Salvo si la ficha no cabe: el servidor (`importar_foundry*` y `foundry_subir`) rechaza más de 300 000 bytes. Si pasa de 250 000, `caber()` acorta las descripciones (primero las de los conjuros, luego rasgos y dotes) y lo avisa.
  - **Conjuros: solo los aprendidos** (2026-12-08, módulo 1.6.1). Los lanzadores divinos que preparan (clérigo, druida, sacerdote de guerra…) conocen toda la lista de su clase, y hay quien la arrastra entera al actor: un sacerdote de guerra de nivel 8 traía 409 conjuros con su descripción, la ficha pesaba 389 KB y el servidor la rechazaba («Ficha no válida»). De los libros que preparan y no son arcanos ni de alquimia solo vienen los preparados (`preparation.max` o `value` > 0), con `preparado` = las veces; si no hay ninguno preparado, todos. Los arcanos (libro de conjuros) y los espontáneos traen todo lo que conocen.
  - **Traer la ficha de Foundry desde el despacho** ([20270115000000_importar_foundry_master.sql](supabase/migrations/20270115000000_importar_foundry_master.sql)): el mismo `ImportarFoundry` con `master`, en la página de cada ficha (abierto si es nueva; no en las vinculadas al módulo). Vale para fichas nuevas, guardadas y de PNJ, y con ficha secreta. `importar_foundry_master` (máster de la campaña) no marca la ficha como asignada; la del jugador sí. Las dos guardan con `importar_foundry_guardar` (interna). Al terminar, el editor se rehace con lo guardado (si había cambios sin guardar, pregunta antes). En Configuración, al añadir un jugador sale el enlace a su ficha.
  - **Módulo viejo:** hasta 1.2.0 subía los raciales vacíos y los textos cortados. `foundry_subir` usa `fusionar_ficha_foundry()` ([20261222000000_foundry_conservar.sql](supabase/migrations/20261222000000_foundry_conservar.sql)): no vacía los raciales ni cambia un texto entero por uno cortado con «…». Tampoco quita las habilidades propias (`habilidades.propia-*`) mientras la ficha no traiga `conversor` ≥ 2 ([20261227000000_habilidades_propias.sql](supabase/migrations/20261227000000_habilidades_propias.sql)).
  - **Resincronizar sin esperar al módulo** (`scripts/foundry-resincronizar.mjs`): entra en Foundry con Chrome sin ventana (`FOUNDRY_URL`, `FOUNDRY_USUARIO`, `FOUNDRY_CLAVE` en `.env`), espera a que Babele traduzca los compendios (si no, los enlaces salen en inglés), convierte cada actor vinculado del Foundry principal (también los de fichas guardadas) con `fuente()` del módulo y `convertirPf1` de la app (y `conPgOcultos`, como el módulo), y guarda con `fusionar_ficha_foundry`. Úsalo tras cambiar el conversor. No toca oro ni equipo. En v13 el formulario de entrada se pinta tras cargar: espera a `select[name=userid]` y entra con el botón de enviar de ese formulario.
  - Lo que cambia en la web (oro total, PG actuales y objetos visibles) entra en `foundry_cola` por triggers. Lo que viene de Foundry entra con `roleros.desde_foundry = 'si'`, para no volver a la cola.
  - **Foundry 13** (desde el 2026-12-08 el máster tiene la 13.351, con pf1 11.11, verificado en v13): los tres módulos van marcados `verified 13.351`. hermandad-sync y voces siguen valiendo en la 12 (`minimum 12`); el de PG ocultos solo en la 13.
    - Comprobado contra el código cliente de la 13.351 (`/scripts/foundry.mjs` del servidor del máster): siguen `fromUuidSync` global, `game.items.fromCompendium`, `FilePicker.browse` (en `foundry.applications.apps`), los ganchos `collapseSidebar` y `createSetting`/`updateSetting`, `#sidebar` y `#camera-views`, y `getMediaStreamForUser` del A/V. El borrado con `-=` vale hasta la 14.
    - Lo obsoleto en v13 (avisa en la consola, se quita en la 16): `FormApplication`, `Dialog` y todo AppV1. Voces usa `ApplicationV2` y `DialogV2` (ver Voces).
    - «Llevar la ficha a Foundry» no cambia: `importFromJSON` de la 13 valida en estricto y, sin `_stats.coreVersion`, migra en el servidor, como en la 12.
  - **Módulo de Foundry `hermandad-sync`** ([foundry/src/main.ts](foundry/src/main.ts), Foundry 13.351 (y 12) y pf1 11.11, con Babele y pf1e-es, los compendios en castellano):
    - **Build:** `npm run build:foundry` (lleva dentro el conversor de la app). El workflow lo publica con la web en `…/foundry/module.json` y `…/foundry/hermandad-sync.zip`.
    - **Quién sincroniza:** solo el GM activo, con la clave del despacho (ajuste de cliente).
    - **Un Foundry por máster** (varias_fichas): la Hermandad es la sede de un mundo de campaña que llevan dos másteres, cada uno con su Foundry. `foundry_claves` tiene una fila por Foundry (`nombre`, su clave y `principal`: el del máster de la Hermandad) y cada actor es de uno (`foundry_actores.conexion_id`; clave primaria Foundry + actor, por si dos mundos comparten ids).
      - Cada ficha va con un solo actor y se sincroniza con su Foundry: `foundry_pendientes` y `foundry_hecho` solo dan y cierran lo de las fichas vinculadas a ese Foundry; `foundry_propios`, igual.
      - Tablón, cofres y Codex, solo del principal: lo que manden los otros no hace nada (`foundry_misiones`, `foundry_cofres`, `foundry_codex` y `foundry_codex_conservar` devuelven sin tocar), y `foundry_codex_recursos` y la función `codex` (`foundry_principal`) dan error para que no suban imágenes.
      - El módulo no cambia: lo distingue la clave. En Conexiones, «Foundry conectados» (generar otra clave, renombrar, desconectar los otros) y «+ Otro Foundry»; los personajes, agrupados por Foundry, se vinculan también a fichas guardadas.
      - Probado en una transacción deshecha (cola, propios, tablón, cofres y Codex con dos claves, y un actor con el mismo id en los dos) y en el navegador con un segundo Foundry simulado. **Sin probar con un segundo Foundry de verdad.**
    - **Al arrancar:** aplica la cola (oro → `system.currency`, sin tocar las monedas sin peso; PG → `system.attributes.hp.offset`; objetos) y sube los personajes de jugador con los totales de Foundry. Luego, cada cambio a los 3 s y la cola cada 30 s.
    - **Objetos de la app** ([foundry/src/objetos.ts](foundry/src/objetos.ts), módulo 1.2.2): se copian del compendio con `game.items.fromCompendium`, así que llegan con sus estadísticas y sus cambios (la capa de resistencia +1 suma a las salvaciones).
      - Búsqueda, por orden: el nombre español entero (Babele), el inglés de `inventario.ingles` con variantes («Leather» → «Leather Armor», «Arrows» → «Arrow», «Lantern, hooded» → «Hooded lantern», «Backpack» → «Backpack, common»), y el español sin «+1» ni paréntesis. Las pociones y aceites, desde su conjuro de `pf1.spells` con `ItemSpellPF.toConsumable` (al NL de las notas).
      - «Flechas (20)» llega como 20 flechas. «+N» pone el bonificador de mejora solo a armas y armaduras/escudos base; si el del compendio ya es mágico («Capa de resistencia +1»), se deja como viene. Lo que no aparece, como `loot`.
      - Comprobado contra el Foundry de la campaña: 310 de 318 objetos del catálogo (todas las pociones y armaduras).
      - En las recompensas de un hilo (`MasterHilo`, «📖 Del Manual básico») el máster elige del mismo catálogo que en el petate: el objeto lleva `ingles` y `aplicar_efectos` lo guarda ([20261224000000_objetos_a_foundry.sql](supabase/migrations/20261224000000_objetos_a_foundry.sql)).
      - **Objetos que nunca llegaron** (dados antes de vincular el personaje, o con la cola perdida): `foundry_pendientes` los vuelve a encolar antes de dar la lista al módulo. Lo que falló con error no se reintenta.
    - **Habilidades propias** (las que se crean a mano en pf1, «Ligar»): el conversor las trae como `habilidades.propia-<nombre>` con `nombre`, `at`, rangos y el total de Foundry. La ficha las pinta al final de la tabla; el biombo las lista aparte (se cambian en Foundry).
    - **Cofres** ([20261214000000_cofres.sql](supabase/migrations/20261214000000_cofres.sql), `foundry/src/cofres.ts`, módulo 1.1.0): en Foundry, cada habitación del módulo «HDA · Espacios» (`espacios-hda`, entradas de diario con `flags.espacios-hda.kind = space` y `data.storageActor`) tiene un almacén de Item Piles (vault). Ahí guardan el dinero. El módulo sube cada almacén (`foundry_cofres`, en la subida completa y al cambiar un almacén o una habitación) con su oro, sus objetos y los actores con acceso: el de la habitación, el personaje de su dueño y la `vaultAccess` del almacén. El jugador los ve en Equipo (`get_mis_cofres`), debajo de lo que lleva encima, con el total. Son de solo lectura: se mueven en Foundry.
    - **Tablón** ([20261215000000_tablon_foundry.sql](supabase/migrations/20261215000000_tablon_foundry.sql), `foundry/src/tablon.ts`, módulo 1.2.0; los rasgos raciales, 1.2.1): el módulo «HDA - Tablón de misiones» guarda los encargos en el ajuste del mundo `hda-tablon-misiones.missions`. hermandad-sync los sube (`foundry_misiones`) en la subida completa y al cambiar ese ajuste.
      - Cada encargo se reconoce por su código o, si no tiene, por su título (`misiones.foundry_ref`). Se clavan los Disponibles y los En curso; lo demás, y lo que desaparece de Foundry, se descuelga.
      - Solo se actualiza si algo cambia, porque cada cambio republica el anuncio de Discord.
    - **PG ocultos** ([foundry/src/pg.ts](foundry/src/pg.ts), módulo 1.6.0; [20270113000000_pg_ocultos.sql](supabase/migrations/20270113000000_pg_ocultos.sql)): si el módulo «PF1 PG ocultos» está activo con *Ocultar los PG actuales* y el actor entra en su alcance (personajes de jugador, o todo lo de un jugador), la ficha sube con `pg.oculto = true` y `pg.estimacion` = {`texto`, `color`} de Health Estimate (`game.healthEstimate.getEstimation`, con un token de mentira si no hay en la escena). `get_ficha_revelada` le quita al jugador `pg.actual`; la ficha enseña la estimación (el color, en un punto) y el máximo, sin barra. El despacho avisa («Ocultos al jugador») y deja cambiarlos.
      - Al cambiar un ajuste de ese módulo o de Health Estimate, se resuben todos. Si se desactiva, la siguiente subida va sin la marca y el jugador vuelve a ver la cifra.
      - Solo lo escribe el módulo: `importar_foundry` rechaza a los vinculados y el editor del despacho conserva las claves de `pg`. Con Foundry apagado, la estimación es la última que subió.
      - Probado: la lógica con un Foundry simulado, la función en una transacción deshecha (sin la marca, nadie ve nada distinto) y la ficha y el despacho en el navegador. **Sin probar dentro de Foundry.**
- **PF1 PG ocultos** ([foundry/pf1-hide-player-hp/](foundry/pf1-hide-player-hp/), módulo `pf1-hide-player-hp` 0.3.1, de Foundry 13 y pf1 11.11, con Health Estimate): oculta a los jugadores sus PG actuales en Foundry (ficha, barras, HUD y registro de combate) y no les deja cambiarlos; ven la estimación de Health Estimate. Su README lo cuenta entero.
  - Es JS tal cual, sin compilar: `npm run build:pg-ocultos` lo copia y el workflow publica `…/foundry/pf1-hide-player-hp.json` (el manifiesto) y `pf1-hide-player-hp.zip`.
  - Se escribió fuera del repositorio (en la carpeta de módulos de Foundry del máster); desde la 0.3.1 se mantiene aquí.
- **Codex HDA** ([20261228000000_codex.sql](supabase/migrations/20261228000000_codex.sql), módulo 1.3.0; 1.3.1: rutas con coma y SVG; 1.4.0: documentos dados desde la app, secretos y enlaces): la biblioteca de documentos del módulo de Foundry «HDA · Codex» (`sistema-informacion-biblioteca`, del máster), leída en la app. **Foundry manda:** la app copia y lee; no edita (lo editado aquí se perdería en la siguiente copia).
  - **Copia** ([foundry/src/codex.ts](foundry/src/codex.ts)): hermandad-sync, si el Codex está activo, sube los diarios con `inLibrary` al abrir el mundo (y quita de la app los que ya no están) y cada diario o página que cambie, a los 5 s. Va aparte del ciclo de 30 s. `docDesdeDatos()` traduce las marcas del Codex (`documentType`, `libraryImages`, `categoryBaseTemplates`, `categoryPageAreas`, `spreadPageAreas`…) y las páginas (HTML con las rutas normalizadas; las de imagen, con `sib-page-source-image`).
  - **Rutas:** Foundry guarda las comas como `%2C`; `normalizarRuta` decodifica tramo a tramo con `decodeURIComponent` (`decodeURI` no traduce `%2C`).
  - **Imágenes:** se convierten a WebP (también los SVG, dibujados a 2000 px) en el navegador del máster (≤ 2400 px, con transparencia; de ~2 MB a ~200 KB) y las recibe la función `codex` con la clave del módulo. Van al bucket público `codex` con el hash como nombre, y `codex_recursos` traduce cada ruta de Foundry (`CodexHDA/…`) a su URL. Solo se resube lo que cambia (etag de Foundry).
  - **Quién lee:** el máster todo; el jugador lo que lleve en el petate (`inventario.codex_id`, del `journalId` de los objetos de Foundry, por `foundry_subir`), lo que le marque el máster en el catálogo (`codex_lectores`) aquello a lo que esté invitado en una lectura compartida y los diarios en los que tenga permiso en Foundry (`lectores_foundry`, [20270101000000_codex_permiso_foundry.sql](supabase/migrations/20270101000000_codex_permiso_foundry.sql)). **Solo cuenta el permiso dado a cada jugador** (`ownership[usuario] ≥ Observador`, desde el módulo 1.4.1): el permiso por defecto no, porque un diario duplicado lo deja en Observador y salía a todos. Lo comprueba `codex_puede_leer` en `get_mis_codex` / `get_codex`, que solo dan las imágenes de ese documento.
  - **Lector** (`components/codex/Lector.tsx`): como el de Foundry. Tamaño lógico fijo (1200 px el libro abierto, 900 la página única, 760 la portada) y proporción de la plantilla; se escala todo junto, así que se ve igual en cualquier pantalla. Libros: portada → pliego con la izquierda vacía y la página 1 → 2–3… → contraportada; «una página» enseña media plantilla. Zoom 60–200 % (botones y rueda), arrastrar con el ratón al sobresalir, índice con búsqueda y marcadores (localStorage).
  - **HTML de Foundry:** `limpiarHtml()` lo sanea (lista blanca de etiquetas, atributos, clases `sib-*`/`fa-*` y estilos; sin `url(`), cambia las rutas por URL y coloca las capas `data-sib-*` como `applyEditorLayerLayout`. Las reglas `.sib-*` de `codex.css` son las del módulo. Formas e iconos con Font Awesome libre (solo en el trozo del Codex).
  - **Dar un documento desde la app** ([20261229000000_codex_objetos.sql](supabase/migrations/20261229000000_codex_objetos.sql)): «📜 Un documento del Codex» (`ElegirCodex`) en las recompensas de un hilo y en el petate del despacho. El objeto lleva `codex_id` (un traspaso lo conserva) y la cola lo manda con `codex`: el módulo crea en Foundry el objeto como lo crea el Codex (loot con `journalId`, `itemAccessOnly`), así que también se lee desde el inventario allí. No cambia los permisos del diario.
  - **Secretos:** los `<section class="secret">` de Foundry solo los ve el máster. El módulo manda `html` sin ellos y `html_master` con ellos (solo si los hay); `get_codex` quita `html_master` y sus imágenes al jugador. Los enlaces (`@UUID[…]{Nombre}`) y tiradas (`[[/r 1d6]]`) se quedan en texto (`limpiarEnlaces`, la de las fichas).
  - **Lectura compartida, sin cercanía** ([20261230000000_codex_lectura.sql](supabase/migrations/20261230000000_codex_lectura.sql)): desde el lector, 👥 invita a jugadores de la campaña (lo puede abrir quien pueda leer el documento, o el máster). Les llega un aviso push y un aviso arriba en su app (`InvitacionesLectura`, cada 20 s); al unirse (`/j/$id/lectura/$lecturaId`) siguen la página y el modo (pliego o una página) del anfitrión, consultando cada 1,5 s, con su propio zoom. Mientras la lectura viva, el invitado puede leer el documento (`codex_puede_leer`). Viva = `activa` y señal del anfitrión hace menos de 2 min (cada 30 s y al pasar página); al cerrar el lector termina. Las RPC sirven al jugador y al máster (`p_jugador` null, con sesión de máster: `codex_quien`).
  - **Petate:** «📖 Leer» junto al objeto que es un documento (`get_mis_codex` da los ids del inventario de cada documento) y la sección «Documentos».
  - **Fuentes** (`components/codex/fuentes.ts`): las de Windows del editor del Codex se declaran con su mismo nombre: con `local()` usa la instalada y, si no la hay (móviles), una libre parecida servida por la app: Georgia, Palatino y otras serif → Gelasio (mismas medidas que Georgia), Garamond → EB Garamond, Segoe Script → Dancing Script, Segoe Print → Kalam, Brush Script → Yellowtail, Times → Tinos, Arial → Arimo, Comic Sans → Comic Neue. Solo se descargan las que use una página.
  - Sin plantilla (o aún sin subir), la lámina lleva un pergamino de reserva para que el texto se lea.
  - **Catálogo del máster** (`/master/codex`): la escena del documento de fondo, buscador, ★ favoritos, 🕘 recientes, todos y árbol de carpetas (con sus antecesores, «solo con documentos» o todas, «Sin carpeta») a la izquierda; ficha y «Quién puede leerlo» a la derecha; tira de miniaturas abajo. El jugador: «Documentos» en su equipo y `/j/$id/codex/$docId`.
  - Prueba sin la clave del máster: `docDesdeDatos` con un `.foundry.json` de ejemplo del Codex (en `CodexHDA/Cartas/`, servido por Foundry) y una campaña de prueba con su propia clave, que se quita después.
      - El resto del encargo va en `misiones.detalles`.
      - En el despacho, los que vienen de Foundry no se editan: se cambian allí.
    - Los `@UUID` sin etiqueta se cambian por el nombre real (`fromUuidSync`) antes de convertir.
    - **Sin probar dentro de Foundry:** la lógica de la base de datos y el conversor sí están probados.
- **Voces** ([foundry/voces/src/main.ts](foundry/voces/src/main.ts), módulo `hermandad-voces` 1.0.2, aparte de `hermandad-sync` y sin Supabase): en Foundry sale a la derecha, en un aro, quien habla en el canal de voz de Discord.
  - **Qué sale:**
    - un jugador: su cámara si marcó «Enseñar mi cámara cuando hable» (marca de usuario `camara`) y le llega; si no, el retrato de su personaje;
    - el máster: el PNJ que tenga seleccionado (un solo token, no oculto); si no, nada.
    - Se va a los `espera` s de callarse, sale tras `retraso` ms (una tos no saca a nadie) y hay como mucho `maximo` a la vez.
  - **Quién habla:** [bot-voces/bot.mjs](bot-voces/bot.mjs) (discord.js + @discordjs/voice 0.19, con DAVE) en el PC del máster. Entra silenciado pero **sin ensordecer** (ensordecido no recibe paquetes) en el canal donde esté `seguir`.
    - **No graba ni oye:** `speaking` salta al llegar un paquete, antes de descifrar, y solo se descifra si alguien se suscribe. **Nunca** llames a `receiver.subscribe`.
    - Lo cuenta por WebSocket en `127.0.0.1:30333` (`hola` / `miembros` / `habla`). Un silencio de menos de `pausa_ms` es la misma frase.
  - **El puente:** el navegador del GM activo se conecta al bot, traduce el id de Discord a usuario de Foundry (ajuste de mundo `mapa`; se asigna solo por nombre de usuario o de personaje) y lo reparte por `module.hermandad-voces`. El PNJ va en el aviso, porque solo el máster sabe qué tiene seleccionado.
  - **Cámaras:** las del audio/vídeo de Foundry, en modo «Solo vídeo» (el sonido va por Discord; el módulo avisa si tiene audio). Su tira (`#camera-views`) se oculta, y en v13 también las sacadas a su ventana (`camera-views-<usuario>`). Necesitan **HTTPS**: el Foundry del máster va por http, y el LEEME del bot explica cómo ponerlo (DuckDNS + Caddy en el 30000, Foundry al 30001 con `proxySSL`).
  - **Publicación:** `npm run build:voces`. El workflow publica `…/foundry/hermandad-voces.json` (el manifiesto), `hermandad-voces.zip` y `hermandad-voces-bot.zip` (el bot sin `config.json` ni `node_modules`, para el máster).
  - **Navegador del máster:** Chrome/Brave bloquean que una página de internet hable con `localhost` (Local Network Access: `ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`, o pregunta). El máster entra en Foundry por `http://localhost:…` desde su PC, o da el permiso; el módulo avisa si no llega al bot.
  - **Foundry 12 y 13:** `registerMenu` exige una subclase de `FormApplication` en la 12 (si no, `init` se corta ahí); en la 13 también vale `ApplicationV2`, y es la que se usa (`game.release.generation`), porque AppV1 avisa de obsoleta. El diálogo de «quién es quién» es `DialogV2` (está en las dos). La marca `camara` se lee de `user.flags` (`getFlag` lanza si el módulo no está activo).
  - **Pruebas:** el menú y el diálogo, con un Foundry simulado de la 13 y de la 12 (1.0.2). Antes, probado en el Foundry real (12.343, pf1 11.11) entrando como Codex con Chrome sin ventana y el código inyectado, sin instalarlo ni guardar ajustes, con un bot falso: asignación por nombre, retratos de los PJ, PNJ seleccionado del máster y salida a los 3 s. Falta probar las cámaras de verdad (el A/V del mundo está apagado) y el bot con Discord.
- **Hilos** ([20261208000000_hilos.sql](supabase/migrations/20261208000000_hilos.sql)): cada publicación sin `responde_a` abre un hilo, y todo lo que cuelga de ella va con `responde_a` = la raíz, sin anidar más.
  - El canal (`get_cronica`) solo da raíces, con su resumen: las abiertas o, con `p_archivados`, las cerradas (resuelta, rechazada, vista), que van aparte en «Hilos archivados», plegado y cargado al abrirlo. El hilo se abre en su pantalla (`get_hilo`, `/j/$id/cronica/$hiloId`, `/master/cronica/$hiloId`), en orden cronológico.
  - **Participantes** (`participantes()`): el autor, los de `con` (y el `destinatario` de lo viejo), quien escribe en el hilo y los `implicados` (los mete el máster). **Pedir tirada no hace participar**.
  - **Con quién** ([20261212000000_con_quien.sql](supabase/migrations/20261212000000_con_quien.sql)): al abrir un hilo, el jugador marca uno o varios personajes (`con`) y PNJ visibles del canal (`con_pnj`, sus nombres). Ya no hay tipo «Con otro personaje» (`entre_pj` queda solo para lo viejo). `destinatario` = el primero de `con`, por Discord. Las RPC dan `con_quien` resuelto.
  - **Sumar al hilo** ([20261219000000_sumar_al_hilo.sql](supabase/migrations/20261219000000_sumar_al_hilo.sql)): al responder, «➕ Sumar a la conversación» deja elegir varios personajes y PNJ a la vez (`responder_hilo(…, p_con, p_pnjs)`). Se añaden a `con`/`con_pnj` de la raíz y la respuesta guarda a quién sumó. Con quién va (o a quién suma) no es una etiqueta: va en negrita al principio del texto, «**Con Zaraki:**» / «**Suma a Zaraki:**», en la app (`conQuienEnTexto`) y en Discord. La charla no lleva etiqueta de tipo. Si el hilo es privado, quien se suma lo lee entero. Su aviso push dice «te suma a la conversación».
  - **Hilos de verdad en Discord** ([20261226000000_hilos_discord.sql](supabase/migrations/20261226000000_hilos_discord.sql)): lo que cuelga de una raíz (respuestas, peticiones y sus resultados, imágenes) sale en un hilo de Discord abierto sobre el mensaje de la raíz (`hiloDe`: id en `discord_hilo`; es el mismo que el del mensaje). La resolución va al hilo si ya lo hay. Si no se puede abrir (raíz privada o sin mensaje en Discord), sale suelto, como antes, con «↪ en el hilo de…».
    - El paso «hilos» lee los hilos activos del servidor que cuelgan de una raíz (también los que abra alguien en Discord sobre su mensaje) y mete lo escrito como respuesta, como `responder_hilo`: «tiro» tira la petición de ese hilo, y si el máster ya lleva el hilo vuelve a `pendiente`. Lo escrito en el hilo de algo cerrado entra como publicación nueva. `discord_hilo_leido` apunta hasta dónde se leyó.
    - `discord_en_hilo` guarda qué mensajes de la web salieron en un hilo: para editarlos o borrarlos hay que pasarle a Discord el `thread_id`.
    - El bot necesita crear hilos públicos y escribir en ellos (ya los tiene en General).
  - **Editar lo publicado** ([20261225000000_editar_publicaciones.sql](supabase/migrations/20261225000000_editar_publicaciones.sql)): el ✎ de la tarjeta. El jugador corrige el texto de lo suyo escrito en la app (`editar_publicacion`; lo escrito en Discord se corrige allí) y el máster el de cualquier publicación (`editar_publicacion_master`). Queda `editada_at` («editado») y, si ya estaba en Discord, `editar_discord`: el paso «ediciones» cambia el mensaje (el primero, si no cabía en uno).
  - **PNJ con ficha** ([20270102000000_pnj_hablan.sql](supabase/migrations/20270102000000_pnj_hablan.sql)): los PNJ de cada canal (los que los jugadores eligen en «Con quién») se escogen en Conexiones entre los PNJ con ficha (`jugadores.pnj`; `pnjs.jugador_id`). El máster abre un hilo o contesta como «Narrador» o como un PNJ con ficha (`QuienHabla`): la publicación lleva el `jugador_id` del PNJ (su nombre, color y retrato, también en Discord) y `origen = 'master'`. `participantes` y `publicacion_avisos` no cuentan lo que firma el máster: el PNJ no participa en el hilo ni recibe avisos. `contestar_publicacion(…, p_pnj)`.
  - **Al abrir un hilo** (jugador y máster) se baja hasta la última respuesta (`useVerUltima`, `lib/verUltima.ts`): una vez por hilo, no en cada refresco, y otra al poco si las imágenes han empujado y no te has movido. Si el jugador tiene que tirar, manda «Te toca tirar».
  - **Pensamientos:** la tarjeta es un bocadillo de nube (bordes redondos y dos burbujas debajo).
  - **Formato de Discord** (`lib/discordmd.ts`, `components/TextoDiscord.tsx`): los textos de la crónica se escriben y se pintan con el markdown de Discord (negrita, cursiva, subrayado, tachado, spoiler, código, citas, listas, títulos, `-#`, enlaces), así que se ven igual en los dos sitios. `CampoTexto` es el textarea con barra de formato y vista previa; `TextoDiscord` pinta sin `innerHTML`; `sinFormato()` para resúmenes. El push quita las marcas.
    - **El trasfondo** (`components/Trasfondo.tsx`, [20270110000000_trasfondo_imagenes.sql](supabase/migrations/20270110000000_trasfondo_imagenes.sql)) también va con este formato y, además, con imágenes: una línea sola `![pie](imagen:12)` (la imagen, en `fichas_imagenes`, como data URL; la sube el máster con el 🖼 del editor, `subir_imagen_ficha`, y el jugador la lee con `get_imagen_ficha`, solo las suyas) o `![pie](https://…)`. Igual en los informes de misión (ver abajo); en la crónica no: allí las imágenes de los jugadores pasan por el máster. Al importar de Foundry, `textoConFormato` (`lib/foundry/pf1.ts`) pasa la biografía a este formato (negrita, cursiva, títulos, listas, citas e imágenes con dirección `https://`; las del servidor de Foundry se quitan). Los rasgos y dotes siguen con `textoPlano`.
  - **Fichas de PNJ** ([20261220000000_fichas_pnj.sql](supabase/migrations/20261220000000_fichas_pnj.sql)): `jugadores.pnj` (casilla «Es un PNJ» en la página del jugador). No salen en la portada, ni en «con quién», ni en «Quién tira»; en el despacho van tras el botón «PNJs». La columna está en la tabla compartida; Roleros no la usa.
  - **Resultado en la tirada:** en el hilo del despacho, cada tirada hecha después del último resultado lleva su botón «Resultado», que abre el formulario debajo de ella con esa tirada de referencia (CD y resultado sugerido). Mientras está abierto, la barra de abajo se esconde.
  - **Reglas** ([20270104000000_reglas.sql](supabase/migrations/20270104000000_reglas.sql), [views/Reglas.tsx](src/views/Reglas.tsx), en diferido): apartados (título y texto con el formato de Discord) que escribe el máster en `/master/reglas`, con ojo (visible / borrador) y orden. El jugador los lee con `get_reglas`: en `/j/<id>/reglas`, un índice de tarjetas por categoría (con buscador y, debajo, una pestaña por categoría en la tabla de madera de las pestañas del jugador, en varias filas y con las de clases y razas en la suya: se ve una categoría cada vez; buscando, lo que case de todas; al volver de una página queda elegida la suya), y cada apartado en su página, `/j/<id>/reglas/<id de la regla>` (con anterior y siguiente de su categoría; el atrás del móvil vuelve al índice). La vista previa del despacho usa los mismos componentes. De momento se entra por el botón «📜 Reglas» de la cabecera del jugador (sin pestaña): falta decidir dónde queda.
    - Van por `categoria` (índice y despacho agrupados). El **compendio de PF1e** vive en [reglas/](reglas/) (un `.md` por apartado, con cabecera `clave`, `titulo`, `categoria`, `orden`, `visible`) y se sube con `node --env-file=.env scripts/reglas-subir.mjs`: crea o actualiza por `clave` y no toca el ojo ni lo escrito a mano (sin `clave`). Lo cambiado en el despacho en un apartado del compendio se pisa al volver a subirlo. Avance y normas de redacción en [reglas/PROGRESO.md](reglas/PROGRESO.md). Las reglas de la casa van ocultas: las activa el máster.
    - **Clases y razas** ([components/ClasesRazas.tsx](src/components/ClasesRazas.tsx)): cuatro categorías más del índice, con sus pestañas (Clases, Avanzadas, Híbridas y Razas): «Clases» (las 11 del Manual básico), «Clases avanzadas» (las 6 de la Guía del jugador avanzada y el pistolero), «Clases híbridas» (las 10 de la Guía de clases avanzada, con `padres`: arcanista, cazador, chamán, escaldo, espadachín, investigador, iracundo de sangre, luchador, matador y sacerdote guerrero) y «Razas» (las 7), con una tarjeta cada una. Los nombres en castellano de las híbridas son traducción propia (no hay edición española): al lado va el inglés, y el buscador también lo encuentra. Tablas propias: el eidolon del invocador, la ráfaga del monje y la del luchador, y el arma sagrada y el fervor del sacerdote guerrero. El alquimista y el investigador, extractos en vez de conjuros; el arcanista, «Conjuros preparados» (`preparados`) en vez de conocidos. Las listas de conjuros del alquimista (e investigador), la bruja, el inquisidor, el invocador, el iracundo de sangre y el chamán no están en `conjuros.ts` (el asistente empieza por la de mago); el oráculo y el sacerdote guerrero usan la del clérigo, el cazador la del druida, el escaldo la del bardo y el arcanista la del mago. Cada una en su página, `/j/<id>/reglas/clase-barbaro` o `raza-enano`: datos de la clase, tabla de nivel 1 a 20 (ataque base, salvaciones y, debajo de cada nivel, sus rasgos, la dote de nivel impar y el +1 a una característica), conjuros al día y conocidos, y los rasgos de cada nivel. Salen de `lib/reglas/` (no de la base de datos), así que se ven siempre y el buscador también busca en ellas. Las notas del asistente («ya sumado») se quitan al enseñarlas.
  - **Imágenes en la crónica** ([20261221000000_imagenes.sql](supabase/migrations/20261221000000_imagenes.sql), `components/Imagenes.tsx`): tabla `imagenes_pub` (data URL reducida en el navegador a 1600 px, ≤ 900 KB; hasta 4 por publicación).
    - Las de un jugador (`adjuntar_imagen`, a una publicación suya escrita en la app, al publicar o después con el 📷 de la tarjeta; [20270103000000_imagenes_despues.sql](supabase/migrations/20270103000000_imagenes_despues.sql)) quedan «pendiente»: solo las ven él y el máster, y no van a Discord. El máster las aprueba o rechaza en la crónica («📷 Imágenes por aprobar») o en el hilo; las suyas salen ya aprobadas.
    - El jugador las lee con `get_imagen` (aprobada y en un hilo que ve, o suya); `publicacion_json` da solo los metadatos y `imagenes_en_espera`.
    - Aprobada → a Discord (paso «imagenes» de la función: embed a nombre del personaje, con su retrato) y aviso push al autor. Retirada o borrada → se borra de Discord.
    - Una publicación solo con imágenes lleva el texto «…» (`SOLO_IMAGEN`): ni la app ni Discord lo enseñan, y el aviso push dice «📷 Imagen».
  - **PNJ por canal** (tabla `pnjs`, solo máster; el jugador lee `get_pnjs`, solo los visibles): se editan en Conexiones, bajo cada canal.
  - **Nombres:** en la crónica salen los del personaje (`nombre_pj`, `get_personajes` → `Jugador.personaje`, `nombrePj()`), nunca los del jugador. El máster ve «Personaje · jugador» en sus listas.
  - **Novedades** ([20261213000000_novedades.sql](supabase/migrations/20261213000000_novedades.sql)): `mis_hilos` da los hilos abiertos del jugador y sus charlas con otros de las dos últimas semanas, con `novedad_at` (lo último de otro). El móvil apunta hasta dónde ha leído cada hilo (`lib/vistos.ts`, al abrirlo). Si hay algo más nuevo, sale el punto en la pestaña Crónica y «● Nuevo» en «Tus hilos».
  - **La tirada, a lo grande** (`components/TiradaAnimada.tsx`):
    - «Tirar» abre una capa a pantalla completa con un d20 propio, en SVG; el jugador lo toca y el dado rueda.
    - Se para en lo que devuelve `tirar_peticion` ([20261218000000_tirada_resultado.sql](supabase/migrations/20261218000000_tirada_resultado.sql)): la tirada la sigue haciendo el servidor.
    - Luego enseña la suma y, si la CD se ve, éxito o fallo. El 20 y el 1 naturales tienen su efecto. Las fórmulas salen como varios dados; «tomar 10/20» no gira.
    - La capa la pinta `<CapaTirada />`, montada una vez en `JugadorLayout`, porque el botón desaparece al refrescarse el hilo.
    - Respeta «reducir movimiento».
  - **Se tira dentro del hilo.** La petición sale en el hilo y su botón va en la caja «🎲 Te toca tirar», abajo junto a responder, y el hilo baja hasta ella al llegar. El hilo se refresca cada 8 s. El aviso push lleva al hilo. En la crónica solo hay un aviso que lleva al hilo; no hay historial de tiradas sueltas. La excepción es quien escucha a escondidas (no ve el hilo): tira en la crónica y ahí ve su resultado unas horas.
  - **Máster:**
    - **Continuar** (`continuar_hilo`): resultado y efectos sin cerrar.
    - **Resolver**: cierra, y pide confirmación.
    - **Sin más**: cierra sin sello.
    - Los efectos son para cualquier participante (`aplicar_efectos`).
  - Si el máster ya lleva un hilo, cualquier respuesta del jugador se lo devuelve (`pendiente`).
  - **Decide el máster** ([20261217000000_decide_el_master.sql](supabase/migrations/20261217000000_decide_el_master.sql)): todo lo que no es hablar o pensar le llega, también lo de entre jugadores. Los jugadores no le «llaman»: decide él si interviene.
    - Al jugador no se le pone «Espera al máster» en una conversación (con otros) mientras el máster no haya intervenido. Lo marca `master_dentro`, en la raíz y en `mis_hilos`.
    - **Plazo para contestar** (el «tiempo de espera por PJ»): mira «Ritmo».
  - El despacho no pone puntos por jugador. La cola de la crónica va agrupada: 🌐 En público, y un bloque 🔒 por PJ o pareja.
- **Ritmo** ([20270106000000_ritmo.sql](supabase/migrations/20270106000000_ritmo.sql), `components/Espera.tsx`, `views/MasterRitmo.tsx`): que ningún hilo se quede parado esperando a alguien. **Nada avanza solo: decide el máster.**
  - `espera_hilo(raiz)`: a quién espera un hilo abierto y desde cuándo. Al máster si está `pendiente`; al PJ con una tirada sin tirar; en un hilo `libre`, a cada participante que no ha escrito desde que otro (o el máster) le escribió tras su último mensaje (a quien sumaron, desde que lo sumaron). Los pensamientos no cuentan. La dan `get_hilo` (`raiz.espera`) y `mis_hilos` (`te_esperan_desde`).
  - **Plazo** (`campanas.plazo_horas`, 48 h; lo cambia el máster en `/master/ritmo`). `recordar_plazos()` (pg_cron `hermandad-plazos`, cada hora; tabla `recordatorios`, una vez por espera; ignora esperas de más de 14 días): a mitad de plazo, push al PJ («⏳ Te esperan…»); vencido, push al máster, solo si lleva el hilo o es una tirada.
  - Vencido el plazo, el máster sigue sin él (con sus **órdenes permanentes**: tabla `ordenes`, las escribe el jugador al final de su Ficha) o tira por él (`tirar_por_jugador`: con su ficha, `tirada_por = master`, «Tirada por el máster: se pasó el plazo»).
  - El jugador ve en el hilo «⏳ Te esperan desde… Te quedan unas 20 horas» y a quién más se espera; en «Tus hilos», «⏳ Te esperan».
  - `/master/ritmo` (baldosa «Ritmo» del despacho; tarjeta arriba si hay plazos vencidos): hilos que esperan a jugadores (aparte, las conversaciones entre PJ en las que no ha entrado), los que le esperan a él y cada jugador con cuándo entró (`jugadores_visto`, `marcar_visto` al abrir la app), cuándo escribió, si tiene avisos push y sus órdenes.
- **Tiempo libre** ([20270107000000_tiempo_libre.sql](supabase/migrations/20270107000000_tiempo_libre.sql), `views/TiempoLibre.tsx` y `views/MasterTiempo.tsx`, en diferido; `lib/tiempo.ts`): entre misiones. **Lo abre el máster y él aprueba cada semana.**
  - **Periodo** (`tiempo_libre`, uno abierto por campaña): título, semanas (1-26) y nota. Se abre en `/master/tiempo` (baldosa «Tiempo libre» del despacho; con un periodo abierto, tarjeta arriba) y avisa por push a cada PJ. Al cerrarlo, lo que quede sin resolver se anula.
  - **Semanas** (`tiempo_libre_semanas`): el jugador elige en `/j/<id>/tiempo` qué hace cada una (fabricar, objeto mágico, trabajar, investigar, descansar u otra), tomar 10 o tirar, y una nota. Se puede cambiar hasta que el máster la apruebe. Al repartirlas todas, push al máster (una vez: `tiempo_libre_listos`). Mientras hay uno abierto, el aviso `AvisoTiempoLibre` sale encima de las pestañas.
  - **Aprobar** (`resolver_semanas`, en orden de semana por PJ): el servidor tira con la ficha y apunta avance, oro (`jugadores.oro`) y, al terminar, el objeto en `inventario` (y de ahí a Foundry). El máster puede añadir una nota y oro (±). O la devuelve con una nota (`devolver_semana`) y el jugador la cambia.
  - **Proyectos** (`proyectos`, siguen de un periodo a otro; también en el Equipo, «Fabricando»). Reglas del compendio (categoría Artesanía):
    - **Artesanía:** paga 1/3 del precio en materiales la primera semana; supera la CD: avanza resultado × CD en pp; falla por 5 o más: repone la mitad del material. «Deprisa»: +10 a la CD.
    - **Objeto mágico:** paga la mitad del precio base; 7.000 po de precio base por semana (deprisa, el doble y +5 a la CD); al acabar, una prueba: si falla, se pierde; por 5 o más, «maldito» (no va al equipo: decide el máster).
    - **Trabajar:** la mitad del resultado en po (Profesión, Artesanía); Interpretar, por tramos, cada día de la semana.
    - Sin oro para los materiales, esa semana no avanza. Empezado, el precio, la CD y la habilidad solo los cambia el máster (`ajustar_proyecto`, que no toca el equipo).
- **Memoria de la campaña** ([20270108000000_memoria.sql](supabase/migrations/20270108000000_memoria.sql)): que quien vuelve tras días sin entrar sepa dónde está y con quién habla.
  - **Escena del hilo** (`hilos_estado`, una fila por raíz; `components/EscenaHilo.tsx`): 📍 dónde, 🕰️ cuándo (día y hora de juego), 👥 quién está y 🌦️ tiempo y luz, arriba del hilo. El máster la pone en su hilo («✎ Escena»; «👥 Los del hilo» y «Como el último hilo del canal» la rellenan) con `poner_estado_hilo`; el jugador la lee con `get_estado_hilo` (solo si ve el hilo).
  - **«Hasta ahora…»** (`hilos_estado.resumen`): el resumen que fija el máster. Al cambiarlo se apunta `resumen_at` y `resumen_hasta` (la última respuesta). El máster ve «Van N respuestas desde el resumen» (≥ 10) o «… y no tiene resumen» (≥ 15).
  - **Lo que te perdiste:** el hilo del jugador pone «Nuevo desde tu última visita · N» antes de lo primero que no ha visto (lo de otros posterior a su última visita, `vistoHasta` de `lib/vistos.ts`, o a lo último que escribió él) y baja hasta ahí. Con 8 o más sin ver y resumen, se queda arriba con el resumen abierto («Lo que te perdiste») y «↓ Seguir donde lo dejaste». Si nunca lo había abierto, empieza arriba.
  - **Quién es quién** (`conocidos`, `conocidos_retratos`, `conocidos_notas`; `views/Gente.tsx` y `views/MasterGente.tsx`, en diferido; `lib/gente.ts`): los PNJ que conoce el grupo, por grupos, con retrato (el suyo o el de su ficha de PNJ), quién es, dónde lo conocieron y descripción. Pestaña «Gente» del jugador (con punto si hay algo nuevo) y `/master/gente` (baldosa «Quién es quién» del despacho).
    - El máster los crea, oculta (`visible`) o los limita a algunos PJ (`para`; vacío: todos). «Traer» los rellena desde los PNJ de los canales y las fichas de PNJ.
    - Cada jugador deja **una nota** por personaje (`poner_nota_conocido`; vacía la borra), que ve todo el grupo. Lo privado, al Diario.
- **Votaciones con plazo** ([20270109000000_votaciones.sql](supabase/migrations/20270109000000_votaciones.sql), `components/Votacion.tsx`): lo que decide el grupo entero. **Pasado el plazo no se vota, pero cierra el máster.**
  - El máster la abre como hilo nuevo («Qué es: 🗳️ Votación» al abrir un hilo en la crónica) o dentro de un hilo («🗳️ Votación»): `crear_votacion` crea una narración del Narrador cuyo texto compone el servidor (`texto_votacion`: introducción, pregunta, opciones 1️⃣… y plazo en hora de España con `fecha_es`). Así sale a Discord sin tocar la función; en Discord no se vota, solo se anuncia.
  - `votaciones` (pregunta, 2-8 opciones, `votantes`, `secreta`, `cierra_at`, `cerrada_at`, `ganadora`) y `votos` (uno por PJ, con un porqué opcional). Votan los PJ activos (no los PNJ) que ven el hilo: los elegidos o, si no se elige, todos. En un hilo privado, solo los del hilo.
  - El jugador vota en la tarjeta (`votar`; cambia o quita el voto hasta el plazo). La tarjeta enseña la introducción y la votación (`VotacionesCtx`: el hilo carga `get_votaciones` y la tarjeta las busca por id); el texto con las opciones es solo para Discord, y esas publicaciones no llevan ✎. Con `secreta`, nadie ve qué votó cada uno hasta el cierre (sí quién falta). Aviso «🗳️ Falta tu voto» encima de las pestañas (`mis_votaciones`).
  - El máster ve quién votó qué, amplía el plazo (`cambiar_plazo_votacion`) y cierra (`cerrar_votacion`): la ganadora (sugiere la más votada si no hay empate) o «sin decidir» y, si quiere, el resultado como narración en el hilo. Al cerrar o ampliar se rehace el texto y se cambia el mensaje de Discord (`editar_discord`). En el despacho, una tarjeta por votación sin cerrar.
  - Push: al abrirla, a los votantes (en un hilo, solo a los que no participan: los demás reciben el de la respuesta); `recordar_votaciones()` (pg_cron `hermandad-votaciones`, cada hora): a quien falta, 12 h antes del plazo (o a la mitad si es corto), y al máster cuando vence; y al máster cuando han votado todos.
- **Informes de misión** ([20270111000000_informes_mision.sql](supabase/migrations/20270111000000_informes_mision.sql), `components/Informe.tsx`): el grupo entrega un encargo del tablón con un informe y **el máster lo aprueba o lo devuelve**.
  - `informes_mision`: uno por encargo, del grupo. Lo escribe o lo corrige cualquiera de los apuntados (`entregar_informe`), con el formato de Discord; el borrador se guarda en el móvil (localStorage) hasta entregarlo.
  - **Imágenes**, como en el trasfondo: el 🖼 de la barra (`BotonImagen`, el mismo del trasfondo) la reduce, la sube (`subir_imagen_informe`, a `informes_imagenes`; máximo 30 por encargo) y mete `![pie](imagen:12)`; se pintan con `TextoConImagenes` (`espacio="imagen-informe"`, para no mezclar ids con los de las fichas en la caché). El jugador las lee con `get_imagen_informe` (solo de encargos a los que fue) y el máster por RLS. No esperan aprobación aparte (el informe solo lo ven el máster y los que fueron, y ya lo revisa); al aprobarlo se borran las que no quedaron en el texto.
  - Con el informe entregado ya no se apunta ni se borra nadie (`apuntarse_mision` lo rechaza).
  - En el tablón del jugador, «Entregar» en el pie de la nota (si va) y, debajo del corcho, «Informes de misión» (`get_mis_informes`, también los de encargos ya descolgados): se retoca mientras espera y se corrige si vuelve.
  - El máster, en la pestaña «Informes» del tablón (`/master/tablon?ver=informes`, `informes_mision_master`): aprueba (con oro opcional para cada uno de los que fueron, que pasa a Foundry como cualquier cambio de oro) o devuelve con una nota obligatoria (`revisar_informe`). En el despacho, una tarjeta mientras haya informes por revisar.
  - **Foundry manda en el estado:** al aprobar, un encargo hecho en la app pasa a Cumplida; uno del tablón de Foundry se marca allí como Completada (la app lo recuerda mientras siga clavado).
  - Push: al máster, cada vez que se entrega o se corrige; a los compañeros, la primera entrega; a todos los que fueron, la revisión.
- **El despacho**: arriba solo lo que pide algo (la Crónica; Ritmo con plazos vencidos, Tiempo libre con un periodo abierto, los informes de misión por revisar y las votaciones sin cerrar); luego las **fichas** y los PNJ; luego «La campaña», baldosas de dos en dos (Ritmo, Tiempo libre, Quién es quién, Tablón, Codex, Reglas), y al final «⚙ Configuración» (`/master/ajustes`: canales, Discord y Foundry, añadir jugador y los de baja), para que nada de eso tape las fichas.
- **Listas de hilos** (`components/FilaHilo.tsx`): «Tus hilos», los del canal y los archivados son filas compactas (quién, de qué va, cuándo se movió, quién está y qué te toca), por actividad: lo último que se movió, arriba. Retirar lo propio sin respuestas se hace dentro del hilo. En el hilo (jugador y máster), «↓ Saltar al más reciente» flota abajo a la derecha mientras lo último queda por debajo.
- **Notificaciones push** ([20261210000000_push.sql](supabase/migrations/20261210000000_push.sql), [functions/push](supabase/functions/push/index.ts)):
  - Los triggers llenan `avisos_push` y la Edge Function `push` los manda, con web-push y VAPID.
  - **Las claves VAPID están en el `.env`:** la pública también en [lib/push.ts](src/lib/push.ts); la privada, solo en los secretos de la función.
  - Su clave es `PUSH_CLAVE`, porque los secretos de las funciones son de todo el proyecto (la de Discord es `ROLEROS_CLAVE`).
  - Se activan en cada móvil (componente `Avisos`, en la Crónica y en el despacho). En iPhone, solo con la app instalada.
  - Activar o cambiar las claves: `npm run push`.
- **Música de ambiente por canal** (`canales.musica`: mp3/ogg o YouTube): botón flotante (`Musica.tsx`, en el Layout). Nunca suena sola.
- **Los objetos no van en la ficha: van en el equipo** (`inventario` + `jugadores.oro`). Un objeto con `visible = false` no lo ve el jugador ni va a Foundry.
  - **Monedas:** el oro se guarda en po con decimales (87,63), pero se enseña siempre en monedas: «87 po · 6 pp · 3 pc» (`oro()` y `monedas()` de `lib/formato.ts`). En el despacho se edita con tres casillas: oro, plata y cobre. Aquí `pp` son piezas de plata; el platino de Foundry se convierte a oro al importar.
  - **Contenedores:** `inventario.dentro_de` es el objeto que lo lleva (la mochila). Lo de Foundry lo trae (`dentro`) y lo enlazan `importar_foundry` y `foundry_subir`. En el despacho se elige con «Dentro de», sin dejar ciclos. El jugador lo lee con `get_mi_equipo`, que es `get_mi_petate` (de Roleros, no se toca) más `dentro_de`. En el Equipo, el contenedor se despliega con lo que lleva.
  - **Objetos de la casa** ([20270112000000_objetos_propios.sql](supabase/migrations/20270112000000_objetos_propios.sql), [lib/bonos.ts](src/lib/bonos.ts), [components/ObjetoPropio.tsx](src/components/ObjetoPropio.tsx)): el ✎ de cada objeto en el equipo del despacho abre su **descripción** (formato de Discord) y sus **bonos** (`inventario.bonos`: `[{ a, tipo, valor }]`, «+1 de mejora a Carisma»; a características, CA, salvaciones, ataque, daño, BMC/DMC, iniciativa, PG, velocidad, nivel de lanzador o cualquier habilidad, con los tipos de PF1). El jugador los ve en su Equipo (el objeto se despliega, con ✦).
    - **La app no los suma a la ficha.** Con Foundry, el módulo (1.5.0, [foundry/src/propios.ts](foundry/src/propios.ts)) los pone en el objeto como «cambios» de pf1 y la descripción como la suya; con el objeto equipado, Foundry los suma y la ficha vuelve con los totales. Sin Foundry, el máster los suma a mano.
    - **Sin cola:** en cada vuelta el módulo pide `foundry_propios` y compara con la firma que guarda en las marcas del objeto (`flags.hermandad-sync`). Así llega aunque el cambio se hiciera con el módulo viejo o apagado, y lo que la app quita se quita. Solo toca los cambios que puso él (sus ids, en las marcas): los del compendio o los puestos a mano en Foundry se quedan; la descripción de Foundry se guarda y vuelve si la app quita la suya.
    - `foundry_subir` no toca `descripcion` ni `bonos` (solo nombre, cantidad, notas y codex); `importar_foundry` las conserva por id de Foundry. Al llevar la ficha a Foundry (exportar), van escritas en el objeto, no como cambios, para no sumarlas dos veces.
    - Probado: la lógica del módulo (poner, cambiar y quitar, con cambios del compendio y dentro de contenedores) y la base de datos (en una transacción deshecha). **Sin probar dentro de Foundry.**
- **Ficha = JSON libre:** listas como objetos con clave estable y en minúsculas ascii (`dotes.dote-xxx`), pintadas con `ordenados()`, y comparadas con `canon()`. El editor no se pinta hasta tener la ficha.
- **Llevar la ficha a Foundry** ([lib/foundry/exportar.ts](src/lib/foundry/exportar.ts), en la ficha del jugador, debajo de «Traer la ficha de Foundry»): descarga un actor de pf1 11.11 (Foundry 12 o 13) para cargarlo con *Importar datos* sobre un personaje nuevo. En el iPhone se comparte en vez de descargarse.
  - Los nombres de datos salen de `public/template.json` de pf1 11.11: PG como `attributes.hp.offset`, clases con `hd`, `hp` (sin Con), `bab` high/med/low, salvaciones, `classSkills` y `casting`, y un libro de conjuros por clase que lanza.
  - Los atributos van con lo racial ya sumado (la raza, sin `changes`). Lo que en pf1 serían cambios (raza, rasgos, «otros» de habilidades, objetos mágicos y los bonos de los objetos de la casa) va como texto en `details.notes`, con los totales de la app para comprobarlos.
  - El petate, por el catálogo de `lib/reglas/equipo.ts`: armaduras y escudos con su CA, armas sin ataques (las acciones de pf1 no se generan), maravillosos, pociones y el resto como `loot`. Los contenedores llevan lo suyo en `system.items`, por id.
  - Se prueba a la vuelta: `convertirPf1(exportarPf1(ficha))` da la misma clase, nivel, PG, atributos, ataque base, salvaciones, rangos, listas, oro y objetos.
- **Asistente PF1e y multiclase** ([lib/reglas/aplicar.ts](src/lib/reglas/aplicar.ts)): una fila por clase con su nivel y «+ Otra clase». La primera es la del nivel 1 del PJ (su dado de golpe, al máximo; el resto, la media).
  - Se suman el ataque base, las salvaciones base y los PG de cada clase. Rasgos, habilidades de bardo y druida, CA del monje, Ágil y magia van por el nivel en esa clase.
  - Escribe `clase` como Foundry: «Pícaro 3 / Espadachín 1», con `nivel` = total; con una sola clase, solo el nombre.
  - Rasgos con la clase delante («Espadachín 1. …»). Un «Conjuros al día» por cada clase que lanza: el primero sigue en `clase-por-dia`, para no perder lo revelado.
  - Lee la ficha con `clasesDe()` (también la multiclase importada de Foundry y los nombres en inglés). Si no se entiende, tira del registro `asistente.clase.clases`; los registros de antes solo tienen `clave`.
  - Lo que no está en `lib/reglas` (el magus, las clases de prestigio) lo avisa: al aplicar, la clase se reescribe solo con las conocidas.
- **Unidades de Pathfinder:** pies, libras, galones y °F.
- **Service worker:** nunca cachea Supabase; la navegación va con `cache: "no-cache"`; si cambias su estrategia, sube `VERSION`.

## Aspecto: la sede de un gremio al amanecer

- **Fondo:** arriba, el cielo del alba (de `--noche` al ámbar, con el sol asomando); abajo, madera oscura (`--cuero`) con tablas.
- **Tarjetas:** avisos de pergamino (`.pagina`).
- **Misiones:** carteles clavados en el tablón (`.mision`), con clavo de latón, un poco torcidos y con el estado en un sello de lacre. La tarjeta de la portada también va clavada (`.tarjeta.clavada`).
- **Colores:** latón (`--oro`) y alba (`--alba`, `--alba-claro`) para títulos y pestañas; lacre (`--lacre`) para los botones principales.
- **Pestañas:** una tabla de madera; los canales de la crónica, placas de latón.
  - Todas a la vista, sin scroll horizontal: se reparten el ancho y la letra va con `clamp()` según la pantalla (hasta 320 px).
- **Emblema:** el sol dorado de rayos ondulados sobre azul noche, como el de los estandartes de las ilustraciones.
  - Lo dibuja [scripts/emblema.mjs](scripts/emblema.mjs) en [public/emblema.svg](public/emblema.svg), que es la única fuente: [Emblema.tsx](src/components/Emblema.tsx) lo enseña como imagen, es el favicon y de él salen los iconos de `public/pwa`.
  - Los iconos se generan con Chrome sin ventana a partir del SVG; no hay Pillow.
  - Nada de símbolos religiosos.
- **Fondo = las ilustraciones de la sede, a pantalla completa** ([Fondo.tsx](src/components/Fondo.tsx), [lib/escenas.ts](src/lib/escenas.ts), [src/assets/escenas](src/assets/escenas)). Dan las quiere como fondo de toda la app, no como cabeceras.
  - Va en un `div` fijo y no con `background-attachment: fixed`, que iOS no respeta.
  - Está oscurecido, más abajo que arriba, para que se lea encima. Cambia con un fundido.
  - **Sala común**: el fondo general (portada, tablón, despacho).
  - **Mercado**: detrás del Equipo.
  - **Sala de armas**: detrás de la Ficha.
  - **En la crónica, el de cada canal** (`canales.escena`, que se elige en Conexiones): la pantalla lo pide con `usePedirFondo()`.
  - Los originales (PNG de 2,5 MB, 1672 × 941) van en WebP al mismo tamaño (unos 170 KB), con `sharp` instalado en un directorio aparte, no en el proyecto. `foco` dice qué franja se ve en un móvil en vertical.
  - Para añadir otra: el WebP, la entrada en `ESCENAS` y el valor en el CHECK de `canales.escena`.
- **Letra para leer en el móvil** (Dan dijo que la de Roleros era poco legible):
  - **Alegreya** para el texto, a 17 px.
  - **Cinzel** para títulos, etiquetas y botones, **nunca por debajo de 0,7 rem**.
  - **Nada de góticas.**
  - Fuentes servidas desde la app (`@fontsource`, subconjunto latin).
- **Nombres del gremio, no de Roleros:**
  - Despacho (no despacho).
  - Registro o registro de ingreso (no cuestionario).
  - Equipo (no petate).
  - Tablón de encargos.
  - «¿Quién llama a la puerta?».
  - Las tablas y las RPC conservan sus nombres de Roleros (`get_mi_petate`, `cuestionario_preg`…), que son compartidas.
- **Capturas del móvil con Chrome sin ventana:** no baja de 500 px de ancho y recorta, así que mete la app en un `<iframe>` de 390 px. Usa `--headless=new`, porque el antiguo no pinta las WebP, y un `--virtual-time-budget` largo (unos 20 s), porque las rutas del jugador tardan en cargar las imágenes.
- **Probar la app manejándola (puppeteer-core + el Chrome instalado):**
  - Al máster no lo metas tecleando la contraseña: tras el login, el aviso de «¿guardar contraseña?» se queda el foco de la ventana y ya no llega ninguna tecla. Pide la sesión a Supabase (`/auth/v1/token?grant_type=password`) y ponla en `localStorage["hermandad:auth"]`.
  - En una captura de página completa asoma la barra de «Cambios sin guardar» aunque esté escondida: mira si tiene la clase `visible`.
  - Usa un jugador de prueba propio, con publicaciones privadas («Solo para el máster») para que los demás no las vean, y bórralo al acabar. «Prueba» (`prueba`) es de Dan: no lo toques.
- **Datos de prueba visuales:** la campaña ya tiene jugadores reales (Riddick y Zaraki). Lo que metas en la campaña lo ven ellos: mejor un build sin `.env`, o borrarlo enseguida.

## Estado (2026-12-02)

**Hecho**
- Portada (solo jugadores de la Hermandad), ficha con importación del JSON de Foundry, petate, crónica por canales, tablón con apuntarse, diario y retrato (arriba de la ficha, como en la hoja de Foundry: a la izquierda con los PG debajo y las características a la derecha y junto a cada intervención del personaje en la crónica; sin aro dorado, porque suelen ser fichas de Foundry con su propio marco).
- Despacho:
  - jugadores y editor de ficha (con el asistente PF1e, también multiclase);
  - crónica con cola de lo pendiente y resolución con oro, objetos y traspasos;
  - tablón de misiones: «Tablón» enseña el corcho como lo ven los jugadores (solo las clavadas), «Informes» revisa los encargos entregados y «Gestionar» las edita;
  - canales, Discord (quién es quién) y Foundry (clave, actores y cola).
- Edge Function de Discord escrita y comprobada con `deno check`, pero sin desplegar: espera al token del bot (`npm run discord`).

**Pendiente**
- **Codex HDA:** editar en la web solo si se decide sincronizar en los dos sentidos (hoy Foundry manda).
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
npm run push      # despliega la función de avisos push (claves VAPID del .env)
npm run foundry:resincronizar             # vuelve a traer de Foundry las fichas vinculadas con el conversor actual
npm run foundry:resincronizar -- --prueba # lo mismo, sin guardar: solo el resumen
npm run codex:desplegar   # despliega la función que recibe las imágenes del Codex
npm run build:voces       # módulo de voces de Foundry (dist/foundry/hermandad-voces*)
```

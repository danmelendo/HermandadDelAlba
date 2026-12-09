# Supabase de la Hermandad

**La base de datos es la de Roleros** (mismo proyecto de Supabase). La Hermandad es la campaña `hermandad-del-alba`:

- Está marcada como `activa = false` para que la portada de Roleros no la enseñe. Esta app no mira `activa`: su campaña es fija ([src/lib/campana.ts](../src/lib/campana.ts)).
- El esquema base (jugadores, fichas, inventario, cuestionario, retratos, diario…) vive en las migraciones del repo **Roleros**. Aquí solo está lo propio, en este orden:
  1. [20261202000000_cronica_tablon_foundry.sql](migrations/20261202000000_cronica_tablon_foundry.sql): crónica, tablón, Discord, Foundry y másteres por campaña.
  2. [20261203000000_tiradas.sql](migrations/20261203000000_tiradas.sql): tiradas hechas en el servidor (cambia `publicar`, `get_cronica` y `resolver_publicacion`).
  3. [20261204000000_escenas.sql](migrations/20261204000000_escenas.sql): la ilustración de cada canal y el canal Entrenamiento.
  4. [20261205000000_dados.sql](migrations/20261205000000_dados.sql): ataques, fórmulas de dados (2d6+3…) y tiradas sin ficha (el máster por un PNJ).
  5. [20261206000000_contenedores.sql](migrations/20261206000000_contenedores.sql): objetos dentro de otros (la mochila) y `get_mi_equipo`.
  6. [20261207000000_peticiones.sql](migrations/20261207000000_peticiones.sql): decide el máster. El jugador dice lo que quiere hacer; el máster pide tiradas, contesta o resuelve.
  7. [20261208000000_hilos.sql](migrations/20261208000000_hilos.sql): hilos, participantes, Continuar e implicar.
  8. [20261209000000_musica.sql](migrations/20261209000000_musica.sql): música de ambiente por canal.
  9. [20261210000000_push.sql](migrations/20261210000000_push.sql): notificaciones push.
  10. [20261211000000_foundry_objetos.sql](migrations/20261211000000_foundry_objetos.sql): `inventario.ingles`, para crear en Foundry los objetos desde sus compendios.
  11. [20261212000000_con_quien.sql](migrations/20261212000000_con_quien.sql): «con quién» (varios personajes y PNJ), PNJ por canal, hilos archivados y nombres de personaje.
  12. [20261213000000_novedades.sql](migrations/20261213000000_novedades.sql): `mis_hilos` con novedades por hilo y las charlas.
  13. [20261214000000_cofres.sql](migrations/20261214000000_cofres.sql): cofres de Foundry (almacenes de Item Piles de «HDA · Espacios»), de solo lectura en la app.
  14. [20261215000000_tablon_foundry.sql](migrations/20261215000000_tablon_foundry.sql): el tablón de Foundry (HDA - Tablón de misiones) en el tablón de la app.
  15. [20261217000000_decide_el_master.sql](migrations/20261217000000_decide_el_master.sql): todo lo que no es hablar o pensar llega al máster (decide él); `master_dentro` para no decir «Espera al máster» en conversaciones en las que aún no ha entrado.
  16. [20261218000000_tirada_resultado.sql](migrations/20261218000000_tirada_resultado.sql): `tirar_peticion` devuelve lo que ha salido (para la animación del d20).
  17. [20261219000000_sumar_al_hilo.sql](migrations/20261219000000_sumar_al_hilo.sql): al responder en un hilo se puede sumar a varios personajes y PNJ a la vez.
  18. [20261220000000_fichas_pnj.sql](migrations/20261220000000_fichas_pnj.sql): `jugadores.pnj`, fichas de PNJ que no salen en la portada.
  19. [20261221000000_imagenes.sql](migrations/20261221000000_imagenes.sql): imágenes en la crónica (`imagenes_pub`), con aprobación del máster para las de los jugadores. Redefine `publicacion_json` y `publicacion_avisos`.
  20. [20261222000000_foundry_conservar.sql](migrations/20261222000000_foundry_conservar.sql): lo que sube Foundry no vacía los rasgos raciales ni corta descripciones enteras (redefine `foundry_subir`).
  21. [20261223000000_musica_url.sql](migrations/20261223000000_musica_url.sql): arregla el check de la música del canal (Postgres no admite `{5,500}`: fallaba con cualquier enlace).
  22. [20261224000000_objetos_a_foundry.sql](migrations/20261224000000_objetos_a_foundry.sql): las recompensas guardan el nombre inglés del catálogo (`aplicar_efectos`) y `foundry_pendientes` vuelve a encolar los objetos que nunca llegaron a Foundry.
  23. [20261225000000_editar_publicaciones.sql](migrations/20261225000000_editar_publicaciones.sql): editar el texto de lo publicado (el jugador lo suyo, el máster todo), también en Discord. Redefine `publicacion_json`.
  24. [20261226000000_hilos_discord.sql](migrations/20261226000000_hilos_discord.sql): hilos de verdad en Discord (`discord_hilo`, `discord_hilo_leido`, `discord_en_hilo`).
  25. [20261227000000_habilidades_propias.sql](migrations/20261227000000_habilidades_propias.sql): `fusionar_ficha_foundry` conserva las habilidades propias de Foundry mientras llegue una ficha del conversor viejo.
  26. [20261228000000_codex.sql](migrations/20261228000000_codex.sql): Codex HDA (`codex_documentos`, `codex_recursos`, `codex_lectores`, `inventario.codex_id`) y sus RPC; redefine `foundry_subir` para guardar `codex_id`. Las imágenes las recibe la función `codex` (`npm run codex:desplegar`).
  27. [20261229000000_codex_objetos.sql](migrations/20261229000000_codex_objetos.sql): dar documentos del Codex como objetos (cola con `codex`, traspasos con `codex_id`) y los secretos del máster fuera de `get_codex`. Redefine `inventario_a_foundry`, `foundry_pendientes`, `aplicar_efectos`, `get_codex`, `get_codex_master` y `codex_recursos_de`.
  28. [20261230000000_codex_lectura.sql](migrations/20261230000000_codex_lectura.sql): lectura compartida del Codex (`codex_lecturas` y sus RPC; el invitado lee mientras la lectura vive). Redefine `codex_puede_leer` y `get_mis_codex` (con los ids del inventario).
  29. [20261231000000_codex_sin_permisos_foundry.sql](migrations/20261231000000_codex_sin_permisos_foundry.sql): los permisos del diario en Foundry ya no dan lectura en la app (un duplicado salía a todos).
  30. [20270101000000_codex_permiso_foundry.sql](migrations/20270101000000_codex_permiso_foundry.sql): vuelven a dar lectura, ahora que `lectores_foundry` solo trae los permisos dados a cada jugador (módulo 1.4.1).
  31. [20270102000000_pnj_hablan.sql](migrations/20270102000000_pnj_hablan.sql): PNJ con ficha en los canales (`pnjs.jugador_id`) y el máster hablando como ellos. Redefine `participantes`, `publicacion_avisos` y `contestar_publicacion` (con `p_pnj`).
  32. [20270103000000_imagenes_despues.sql](migrations/20270103000000_imagenes_despues.sql): el jugador puede añadir imágenes a lo que ya publicó (sin el límite de media hora; las rechazadas no cuentan para las 4). Redefine `adjuntar_imagen`.
  33. [20270104000000_reglas.sql](migrations/20270104000000_reglas.sql): apartados de reglas de la campaña (`reglas`) y `get_reglas`.
  34. [20270105000000_reglas_compendio.sql](migrations/20270105000000_reglas_compendio.sql): `reglas.categoria` y `reglas.clave` (el compendio de PF1e de `reglas/`, que sube `scripts/reglas-subir.mjs`). Redefine `get_reglas`.
  35. [20270106000000_ritmo.sql](migrations/20270106000000_ritmo.sql): el ritmo. `campanas.plazo_horas`, `espera_hilo` (a quién espera un hilo), `jugadores_visto`, `ordenes` (órdenes permanentes), `tirar_por_jugador`, `ritmo()` y `recordar_plazos()` con su tarea de pg_cron `hermandad-plazos` (cada hora). Redefine `get_hilo`, `mis_hilos` y `publicacion_json`.
  36. [20270107000000_tiempo_libre.sql](migrations/20270107000000_tiempo_libre.sql): tiempo libre entre misiones. `tiempo_libre` (el periodo), `tiempo_libre_semanas`, `proyectos` y `tiempo_libre_listos`; el jugador reparte (`get_tiempo_libre`, `poner_semana`, `crear_proyecto`…) y el máster abre, aprueba y tira (`abrir_tiempo_libre`, `resolver_semanas`, `devolver_semana`, `ajustar_proyecto`…).
  37. [20270108000000_memoria.sql](migrations/20270108000000_memoria.sql): memoria de la campaña. `hilos_estado` (escena y resumen de cada hilo: `get_estado_hilo`, `estado_hilo_master`, `poner_estado_hilo`) y Quién es quién: `conocidos`, `conocidos_retratos` y `conocidos_notas` (el jugador: `get_conocidos`, `get_retrato_conocido`, `poner_nota_conocido`; el máster: `conocidos_master`, `guardar_conocido`, `borrar_conocido`, `poner_retrato_conocido`).
  38. [20270109000000_votaciones.sql](migrations/20270109000000_votaciones.sql): votaciones con plazo. `votaciones` y `votos`; el jugador vota (`get_votaciones`, `mis_votaciones`, `votar`) y el máster abre, amplía y cierra (`crear_votacion`, `votaciones_hilo_master`, `votaciones_abiertas`, `cambiar_plazo_votacion`, `cerrar_votacion`); `recordar_votaciones()` con su tarea de pg_cron `hermandad-votaciones` (cada hora).
  39. [20270110000000_trasfondo_imagenes.sql](migrations/20270110000000_trasfondo_imagenes.sql): imágenes en el trasfondo de la ficha. `fichas_imagenes` (data URL), `subir_imagen_ficha` (el máster) y `get_imagen_ficha` (el jugador, solo las suyas).
  40. [20270111000000_informes_mision.sql](migrations/20270111000000_informes_mision.sql): informes de misión. `informes_mision` (uno por encargo); el jugador entrega (`entregar_informe`, `get_mis_informes`) con imágenes (`informes_imagenes`: `subir_imagen_informe`, `get_imagen_informe`) y el máster aprueba o devuelve (`informes_mision_master`, `revisar_informe`). Redefine `apuntarse_mision` (con el informe entregado no se apunta ni se borra nadie).
  41. [20270112000000_objetos_propios.sql](migrations/20270112000000_objetos_propios.sql): objetos de la casa. `inventario.descripcion` y `inventario.bonos` (lo que pone el máster: «+1 de mejora a Carisma»), `foundry_propios` (lo que el módulo deja en los objetos de Foundry como descripción y cambios de pf1). Redefine `get_mi_equipo` (las da al jugador) e `importar_foundry` (las conserva por id de Foundry).
  42. [20270113000000_pg_ocultos.sql](migrations/20270113000000_pg_ocultos.sql): PG ocultos. Redefine `get_ficha_revelada` (compartida con Roleros): si la ficha trae `pg.oculto` (lo pone hermandad-sync 1.6.0 cuando el módulo «PF1 PG ocultos» de Foundry tapa los PG de ese personaje), le quita al jugador `pg.actual`; ve `pg.estimacion` (la de Health Estimate) y el máximo. Sin la marca, igual que antes.
  43. [20270114000000_varias_fichas.sql](migrations/20270114000000_varias_fichas.sql): varias fichas por persona y un Foundry por máster (vale también para Roleros). `jugadores.persona` agrupa las fichas de una persona; solo una activa (la principal; índice único). `crear_ficha`, `hacer_principal` (pasa también sus avisos push y su autor de Discord) y `ficha_principal` (el móvil salta a la principal). Nombre y color se copian a todas sus fichas (trigger). `foundry_claves` pasa a una fila por Foundry (`id`, `nombre`, `principal`) y `foundry_actores` a clave Foundry + actor (`conexion_id`); redefine `foundry_campana`, `foundry_subir`, `foundry_pendientes`, `foundry_hecho`, `foundry_propios`, `foundry_misiones`, `foundry_cofres`, `foundry_codex*` y `get_mis_cofres`, y añade `foundry_conexion` y `foundry_principal` (la usa la función `codex`).
  44. [20270115000000_importar_foundry_master.sql](migrations/20270115000000_importar_foundry_master.sql): traer la ficha de Foundry desde el despacho. `importar_foundry_master` (máster de la campaña; cualquier ficha, también guardadas, de PNJ o con ficha secreta, y sin marcarla como asignada). Redefine `importar_foundry` (igual, pero si la ficha no cabe lo dice) y las dos guardan con `importar_foundry_guardar` (interna, sin permisos).
  45. [20270116000000_conjuros.sql](migrations/20270116000000_conjuros.sql): conjuros del día. `conjuros_catalogo` (sin políticas; lo carga `npm run foundry:conjuros`) y `catalogo_conjuros` / `catalogo_conjuro`; `preparar_conjuros`, `lanzar_conjuro` y `descansar_conjuros` (jugador), sobre `magia.libros` y los conjuros de la ficha. Añade `conjuros` a las operaciones de `foundry_cola` (el estado entero, para el módulo 1.7.0).
  46. [20270117000000_espacios.sql](migrations/20270117000000_espacios.sql): las habitaciones de «HDA · Espacios». `espacios` (solo máster; la llena `foundry_espacios` desde el módulo 1.8.0, solo el Foundry principal), `get_mis_espacios`, `espacio_decorar` y `espacio_renombrar` (jugador, con el permiso de su personaje). Añade `espacio` a las operaciones de `foundry_cola`.
  47. [20270118000000_foundry_traer.sql](migrations/20270118000000_foundry_traer.sql): traer un actor de Foundry desde el despacho sin el JSON. `foundry_lista` (la sube el módulo 1.9.0 con `foundry_lista_actores`) y `foundry_traer` (las peticiones: `pedir_actor_foundry` del máster; `foundry_por_traer` y `foundry_traido` del módulo).
- La primera **redefine `get_ficha_revelada`** (devuelve la ficha entera salvo en campañas con `ficha_secreta`, que son de Roleros) y crea las ayudas de la ficha secreta (`ficha_secreta`, `revelado`, `ruta_tirada`, `ve_tirada`), que usan las siguientes. Roleros tiene una migración propia que va **después** de todas estas (`20270112000000_por_escrito.sql`). Si Roleros vuelve a definir esa función, reaplícalas **todas, en orden** (son idempotentes):

```bash
npm run sql -- supabase/migrations/20261202000000_cronica_tablon_foundry.sql
npm run sql -- supabase/migrations/20261203000000_tiradas.sql
npm run sql -- supabase/migrations/20261204000000_escenas.sql
npm run sql -- supabase/migrations/20261205000000_dados.sql
npm run sql -- supabase/migrations/20261206000000_contenedores.sql
npm run sql -- supabase/migrations/20261207000000_peticiones.sql
npm run sql -- supabase/migrations/20261208000000_hilos.sql
npm run sql -- supabase/migrations/20261209000000_musica.sql
npm run sql -- supabase/migrations/20261210000000_push.sql
npm run sql -- supabase/migrations/20261211000000_foundry_objetos.sql
npm run sql -- supabase/migrations/20261212000000_con_quien.sql
npm run sql -- supabase/migrations/20261213000000_novedades.sql
npm run sql -- supabase/migrations/20261214000000_cofres.sql
npm run sql -- supabase/migrations/20261215000000_tablon_foundry.sql
npm run sql -- supabase/migrations/20261217000000_decide_el_master.sql
npm run sql -- supabase/migrations/20261218000000_tirada_resultado.sql
npm run sql -- supabase/migrations/20261219000000_sumar_al_hilo.sql
npm run sql -- supabase/migrations/20261220000000_fichas_pnj.sql
npm run sql -- supabase/migrations/20261221000000_imagenes.sql
npm run sql -- supabase/migrations/20261222000000_foundry_conservar.sql
npm run sql -- supabase/migrations/20261223000000_musica_url.sql
npm run sql -- supabase/migrations/20261224000000_objetos_a_foundry.sql
npm run sql -- supabase/migrations/20261225000000_editar_publicaciones.sql
npm run sql -- supabase/migrations/20261226000000_hilos_discord.sql
npm run sql -- supabase/migrations/20261227000000_habilidades_propias.sql
npm run sql -- supabase/migrations/20261228000000_codex.sql
npm run sql -- supabase/migrations/20261229000000_codex_objetos.sql
npm run sql -- supabase/migrations/20261230000000_codex_lectura.sql
npm run sql -- supabase/migrations/20261231000000_codex_sin_permisos_foundry.sql
npm run sql -- supabase/migrations/20270101000000_codex_permiso_foundry.sql
npm run sql -- supabase/migrations/20270102000000_pnj_hablan.sql
npm run sql -- supabase/migrations/20270103000000_imagenes_despues.sql
npm run sql -- supabase/migrations/20270104000000_reglas.sql
npm run sql -- supabase/migrations/20270105000000_reglas_compendio.sql
npm run sql -- supabase/migrations/20270106000000_ritmo.sql
npm run sql -- supabase/migrations/20270107000000_tiempo_libre.sql
npm run sql -- supabase/migrations/20270108000000_memoria.sql
npm run sql -- supabase/migrations/20270109000000_votaciones.sql
npm run sql -- supabase/migrations/20270110000000_trasfondo_imagenes.sql
npm run sql -- supabase/migrations/20270111000000_informes_mision.sql
npm run sql -- supabase/migrations/20270112000000_objetos_propios.sql
npm run sql -- supabase/migrations/20270113000000_pg_ocultos.sql
npm run sql -- supabase/migrations/20270114000000_varias_fichas.sql
npm run sql -- supabase/migrations/20270115000000_importar_foundry_master.sql
npm run sql -- supabase/migrations/20270116000000_conjuros.sql
npm run sql -- supabase/migrations/20270117000000_espacios.sql
npm run sql -- supabase/migrations/20270118000000_foundry_traer.sql
```

## Máster de la campaña

El máster de la Hermandad **no** va en `masters` (eso le daría todas las campañas de Roleros, con sus secretos). Va en `masters_campana`:

1. Supabase → Authentication → Users → **Add user** (correo y contraseña, *Auto Confirm*). El login de la app acepta el correo entero, o un nombre corto que se traduce a `<nombre>@roleros.local`.
2. En SQL:

```sql
insert into public.masters_campana (user_id, campana_id)
select id, 'hermandad-del-alba' from auth.users where email = 'CORREO';
```

Las políticas «master de campana» le dejan ver y cambiar solo lo de su campaña, también en las tablas de Roleros (jugadores, fichas, inventario…). Comprobado: no ve fichas, objetos, bestiario ni acciones de Roleros, ni puede escribir en ellos.

## Discord

Lo que se publica en la web sale en Discord por webhook, con el nombre del personaje y su retrato de la app como avatar (la función sube el retrato al bucket público `retratos-discord`, con el hash de la imagen como nombre). El texto va tal cual: la app usa el mismo formato que Discord. Lo que se escribe en Discord llega a la web en menos de un minuto. No hace falta ningún servidor encendido: una Edge Function ([functions/discord](functions/discord/index.ts)) a la que llaman pg_cron (cada minuto) y los triggers.

1. <https://discord.com/developers/applications> → **New Application** → *Bot*:
   - **Reset Token** y copia el token a `.env` como `DISCORD_TOKEN`.
   - Activa **Message Content Intent**.
2. *OAuth2 → URL Generator*: scope `bot`, permisos *View Channels*, *Read Message History*, *Send Messages* y *Manage Webhooks*. Abre la URL e invita al bot al servidor.
3. `npm run discord`: despliega la función, le pone sus secretos y guarda en Vault la URL y la clave que usa `avisar_discord()`.
4. En el biombo → **Canales, Discord y Foundry**: pega el ID de cada canal de Discord (Discord → Ajustes → Avanzado → Modo desarrollador; clic derecho en el canal → Copiar ID).
5. Cuando la gente escriba, aparecerá en «Quién es quién en Discord»: asigna cada persona a su jugador.

En Discord se puede empezar un mensaje con `accion:`, `comercio:`, `trueque:`, `entrenamiento:`, `artesania:`, `profesion:`, `investigar:` o `pensamiento:` para darle tipo. Sin prefijo, es charla.

- **Tiradas:** los jugadores no tiran por su cuenta.
  - Cuando el máster pide una tirada, el bot la anuncia mencionando al jugador: «🎲 @Fulano, tira Diplomacia».
  - El jugador escribe **`tiro`** en ese canal, o pulsa Tirar en la web. La base de datos tira con su ficha y el bot contesta con el desglose.
- **Con quién:** en `trueque:` y `con:`, se menciona (@) al otro jugador.
- **Sin asignar:** las personas sin jugador asignado pueden escribir, pero no les llegan tiradas.

Apagarlo: `npm run sql -- -e "delete from vault.secrets where name like 'roleros_discord_%'"`.

## Foundry

- **Ya funciona:** el jugador sube el JSON que exporta Foundry (pf1) desde su pestaña Ficha. Se convierte en el navegador ([src/lib/foundry/pf1.ts](../src/lib/foundry/pf1.ts)).
- **Preparado en la base de datos, falta el módulo:** la sincronización en los dos sentidos. Funciones `foundry_pendientes`, `foundry_hecho` y `foundry_subir` (con la clave que genera el biombo), más la tabla `foundry_cola`, donde esperan el oro, los PG y los objetos que cambian en la web mientras Foundry está apagado.
  - El módulo está pendiente de saber qué versión de Foundry y de pf1 usa el máster.

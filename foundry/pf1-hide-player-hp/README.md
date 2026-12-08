# PF1 PG ocultos (Health Estimate)

Módulo para Foundry VTT v13 y Pathfinder 1e (11.x) que oculta a los jugadores los puntos de golpe actuales de sus personajes. En su lugar ven la estimación de salud de **Health Estimate** ("Herido", "Malherido"…) y sus PG máximos. Por defecto tampoco pueden cambiarlos: solo el DJ los ve y los modifica.

Necesita el módulo [Health Estimate](https://foundryvtt.com/packages/healthEstimate) activo. Las descripciones y los colores salen de la configuración de Health Estimate, así que si cambias allí los umbrales, también cambian en la ficha.

## Instalación

1. En la pantalla de inicio de Foundry: *Complementos → Instalar módulo* y, abajo, en *URL del manifiesto*:
   `https://danmelendo.github.io/HermandadDelAlba/foundry/pf1-hide-player-hp.json`
   Si ya estaba instalado a mano (con el zip), lo sustituye. Desde entonces se actualiza con *Comprobar actualizaciones*, como los de la Hermandad.
2. Entra en el mundo y activa **PF1 PG ocultos (Health Estimate)** en *Gestionar módulos*, junto con Health Estimate.
3. Para comprobarlo, entra con la cuenta de un **jugador**: con la cuenta de DJ se sigue viendo todo, a propósito.

A mano también vale: descomprime `pf1-hide-player-hp.zip` en `Data/modules` (tiene que quedar `Data/modules/pf1-hide-player-hp/module.json`; con otro nombre de carpeta Foundry dice *Invalid module*).

## La app de la Hermandad del Alba

Con **hermandad-sync 1.6.0** o más, la app respeta este módulo: a los personajes a los que aquí se les ocultan los PG, el jugador tampoco los ve en su ficha de la app. Ve la misma estimación de Health Estimate y los PG máximos. El máster los sigue viendo y cambiando en el despacho. Si desactivas *Ocultar los PG actuales a los jugadores* (o el módulo), en la app vuelven a verse.

## Qué oculta (solo a jugadores, no al DJ)

- **Ficha del personaje**: los PG actuales se sustituyen por la estimación, con su color. Los PG máximos siguen visibles. Con Heridas y Vigor, la estimación aparece en Vigor y las Heridas actuales salen como "?".
- **PG temporales y daño no letal**: se muestran como "?" (cada uno se puede desactivar).
- **Tooltip de PG** de la ficha: se quitan las líneas de valor actual, diferencia, temporales y no letal.
- **Barras del token** ligadas a PG, Vigor o Heridas.
- **HUD del token** (clic derecho): el campo de la barra de vida desaparece.
- **Registro de combate**: si el recurso que muestra son los PG, se quita para esos personajes.

## Los jugadores no pueden cambiar sus PG

Por defecto, la estimación y los "?" de la ficha son de solo lectura y el HUD no tiene campo de vida. Además, si un jugador intenta cambiar sus PG actuales, temporales, no letal, Vigor o Heridas por otra vía, ese cambio se descarta y le aparece el aviso "Solo el DJ puede cambiar los PG de este personaje". Eso incluye los botones de aplicar daño del chat o una macro. Los cambios que hace el DJ no se ven afectados, y los PG máximos se siguen actualizando al subir de nivel.

### El descanso sí cura

Cuando un jugador usa el botón de **Descansar** de PF1 (o el DJ hace descansar al grupo), recupera automáticamente los PG, el daño no letal, el Vigor y las Heridas que correspondan. Sigue sin ver la cifra: solo cambia la estimación. Se puede desactivar con el ajuste *"El descanso cura automáticamente"*.

### Opcional: ajustar los PG a ciegas

Si activas *"Los jugadores pueden cambiar sus PG (a ciegas)"*, el jugador puede hacer clic en la estimación (o en el "?") y escribir:

- `-5`: resta 5
- `+3`: suma 3
- `=10` o `10`: fija el valor

Intro aplica el cambio y Esc lo cancela. El campo siempre aparece vacío, así que el valor real nunca se ve. En el HUD del token aparece un campo vacío que funciona igual.

## Ajustes

| Ajuste | Por defecto |
|---|---|
| Ocultar los PG actuales a los jugadores | Sí |
| A qué actores se aplica (personajes jugadores / todo lo que pertenezca a un jugador) | Personajes jugadores |
| Ocultar también los PG temporales | Sí |
| Ocultar también el daño no letal | Sí |
| Los jugadores pueden cambiar sus PG (a ciegas) | No |
| El descanso cura automáticamente | Sí |
| Ocultar las barras de PG del token | Sí |
| Ocultar los PG en el registro de combate | Sí |

## Limitaciones

- Solo oculta lo que se ve en pantalla. Foundry sigue enviando los datos del actor a su propietario, así que un jugador que abra la consola del navegador (F12) puede leerlos, y con conocimientos técnicos también saltarse el bloqueo de edición. Esto no se puede evitar desde un módulo.
- La pestaña *Recursos* de la configuración del token no se toca. Si los jugadores tienen permiso para configurar tokens, allí pueden ver los valores de las barras.
- Las tiradas o macros que usen `@attributes.hp.value` muestran el número en el chat.
- El texto flotante de PF1 al recibir daño (por ejemplo "-5") sigue apareciendo. Muestra cuánto cambia, no cuánto queda.

## Compatibilidad

Escrito contra el código de PF1 11.11 y Health Estimate 34.3.9, para Foundry v13 (build 351). Se publica con la web de la Hermandad del Alba (su código vive en `foundry/pf1-hide-player-hp/` de ese repositorio).

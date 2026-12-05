# Compendio de reglas de PF1e · avance

Cada fichero `*.md` en minúsculas es un apartado del Reglas de la app (tabla `reglas`).
Se suben con `node --env-file=.env scripts/reglas-subir.mjs` (crea o actualiza por `clave`; el ojo
—visible u oculto— lo deja como esté). Los ficheros en mayúsculas, como este, no se suben.

**Normas de redacción**
- Con palabras propias, resumido y en castellano de España, con los términos del Manual básico
  (los nombres de dotes y conjuros, los de `src/lib/reglas/`). Nada de copiar traducciones.
- Pies, libras, galones y °F.
- Formato de Discord: `## Subtítulo`, listas, **negrita**, `-# Fuentes: [..](..)` al final.
- Las dudas de interpretación, en «## Dudas frecuentes», con cómo se resuelven en los foros o el FAQ.
- Fuentes: la wiki en español de Fandom (pathfinder-es.fandom.com) bloquea la lectura automática;
  se usan Archives of Nethys (aonprd.com) y d20PFSRD, y los foros de Paizo para las dudas.
- Las reglas de la casa, en «Reglas de la casa» y con `visible: false`: las activa el máster.

**Categorías y orden**: Lo básico 100 · Combate 200 · Magia 300 · Estados 400 · Habilidades 500 ·
Aventura 600 · Reglas de la casa 900.

## Hecho
- [x] tiradas (110), bonificadores (120), criticos (240), casa-doble-veinte (910)

## Pendiente (en este orden)
- [ ] Combate · asalto-e-iniciativa (210): asalto, iniciativa, sorpresa, desprevenido
- [ ] Combate · acciones (220): estándar, movimiento, asalto completo, rápida, inmediata, libre, paso de 5 pies
- [ ] Combate · ataque-y-ca (230): tirada de ataque, CA, CA de toque, desprevenido, ataques a distancia (incrementos), disparar a un cuerpo a cuerpo
- [ ] Combate · ataques-de-oportunidad (250): qué provoca, alcance, una por asalto, Reflejos de combate
- [ ] Combate · ataque-completo (260): ataques iterativos, dos armas, ataques naturales
- [ ] Combate · posicion (270): flanquear, cobertura, ocultación, terreno difícil, altura, apretujarse
- [ ] Combate · maniobras (280): BMC y DMC, derribo, presa, desarme, embestida, etc.
- [ ] Combate · acciones-especiales (290): preparar, retrasar, cargar, retirada, combate defensivo, defensa total
- [ ] Combate · heridas-y-muerte (295): PG, incapacitado, moribundo, estabilizarse, muerte, daño no letal, curación
- [ ] Magia · lanzar-conjuros (310): componentes, tiempo de lanzamiento, concentración, lanzar a la defensiva
- [ ] Magia · salvaciones-y-rc (320): CD de conjuros, resistencia a conjuros
- [ ] Magia · areas-y-objetivos (330): áreas, líneas de efecto, rayos
- [ ] Magia · duracion-y-apilado (340): duraciones, disipar, contrarrestar
- [ ] Estados · estados (410-430): todos los estados (aturdido, cegado, derribado, enredado, fatigado, miedo…)
- [ ] Habilidades · usar-habilidades (510): ayudar a otro, sin entrenar, penalizador de armadura
- [ ] Habilidades · sigilo-y-percepcion (520)
- [ ] Aventura · carga (610), descanso-y-curacion (620), vision-y-luz (630), caidas-y-peligros (640), venenos-y-enfermedades (650), clima (660)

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
- [x] Combate · asalto-e-iniciativa (210)
- [x] Combate · acciones (220)
- [x] Combate · ataque-y-ca (230)
- [x] Combate · ataques-de-oportunidad (250)
- [x] Combate · ataque-completo (260)
- [x] Combate · posicion (270)
- [x] Combate · maniobras (280)
- [x] Combate · acciones-especiales (290)
- [x] Combate · heridas-y-muerte (295)
- [x] Magia · lanzar-conjuros (310): componentes, alcances, toques, concentración
- [x] Magia · salvaciones-y-rc (320): CD, salvación, RC, contraconjuros, disipar
- [x] Magia · conjuros-del-dia (330): preparar, espontáneos, duraciones, St/Sb/Ex
- [x] Magia · areas-de-conjuros (340)
- [ ] Magia · escuelas-y-descriptores (350): escuelas, subescuelas, descriptores, ilusiones (incredulidad), encantamientos (enajenador)
- [x] Estados · estados-combate (410), estados-otros (420)
- [x] Habilidades · usar-habilidades (510)
- [x] Habilidades · sigilo-y-percepcion (520)
- [x] Aventura · carga (610), viajar (615), vision-y-luz (630), puertas-y-objetos (640)
- [ ] Aventura · caidas-y-peligros (650): caídas, ahogarse, hambre y sed, humo, lava, ácido
- [ ] Aventura · venenos-y-enfermedades (660)
- [ ] Aventura · clima (670): frío, calor, viento, tormentas
- [ ] Lo básico · caracteristicas (130): puntuaciones, modificadores, pruebas de característica, daño y consunción
- [ ] Lo básico · niveles-y-experiencia (140): subir de nivel, PG, rangos, dotes, características cada 4 niveles

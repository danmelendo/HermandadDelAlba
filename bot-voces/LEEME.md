# Voces: quien habla, en pantalla

En Foundry, a la derecha, sale **quien está hablando en Discord**. Va en un aro dorado, como el de los tokens, y se va unos segundos después de que se calle.

- **Un jugador:** sale su cámara, si ha querido ponerla. Si no, sale el retrato de su personaje.
- **El máster:** sale el PNJ que tenga seleccionado, que tiene que ser un solo token y no estar oculto. Si no tiene ninguno seleccionado, no sale nada.

Hacen falta tres piezas, todas en el PC donde corre Foundry:

1. **El bot de voces** (esta carpeta). Entra en el canal de voz y dice quién habla.
2. **El módulo de Foundry `hermandad-voces`.** Pinta los aros.
3. **HTTPS en Foundry.** Solo hace falta para las cámaras, porque sin HTTPS el navegador no deja usarlas. Sin HTTPS funciona todo lo demás, con retratos.

> 🔒 **El bot no graba ni escucha.** Discord le manda paquetes cifrados y él solo apunta de quién son y cuándo llegan. No los descifra, no los guarda y no los manda a ningún sitio. Lo único que sale del bot es «fulano empieza o deja de hablar», y solo hacia este PC (`localhost`).

---

## 1. Crear el bot de Discord (una vez)

1. Entra en <https://discord.com/developers/applications>, pulsa **New Application** y llámalo, por ejemplo, «Voces».
2. Ve a **Bot** y pulsa **Reset Token**. Copia el token: es la contraseña del bot y no se le pasa a nadie.
   - No hace falta activar ningún *Privileged Gateway Intent*.
3. Ve a **OAuth2 → URL Generator**:
   - en **Scopes**, marca `bot`;
   - en **Bot Permissions**, marca `View Channels` y `Connect`.
4. Abre la URL que sale abajo e invita al bot a vuestro servidor.

## 2. Configurar (una vez)

Primero activa el modo desarrollador de Discord: *Ajustes de usuario → Avanzado → Modo desarrollador*. Así puedes copiar IDs con el botón derecho.

Después copia `config.ejemplo.json` como `config.json` y rellénalo:

| Campo | Qué poner |
|---|---|
| `token` | El token del paso 1. |
| `servidor` | Botón derecho en el icono del servidor → *Copiar ID del servidor*. |
| `seguir` | Tu ID: botón derecho en tu nombre → *Copiar ID de usuario*. El bot entra en el canal de voz en el que estés tú, se cambia contigo y se va cuando te vas. |
| `canal` | Déjalo vacío. Rellénalo solo si prefieres que el bot esté siempre en el mismo canal (botón derecho en el canal → *Copiar ID del canal*). Si lo rellenas, `seguir` no se usa. |
| `puerto` | `30333`. Cámbialo solo si ese puerto ya lo usa otro programa. |
| `pausa_ms` | `700`. Un silencio más corto que esto cuenta como la misma frase. |
| `duckdns` | Opcional (paso 4). |

## 3. Antes de cada partida

1. Haz doble clic en **`iniciar.bat`**.
   - Hace falta [Node.js](https://nodejs.org) (versión LTS).
   - La primera vez instala lo que necesita, lo que tarda un minuto.
2. Deja la ventana abierta mientras jugáis.
3. Entra en el canal de voz: el bot entra contigo.
   - Sale **silenciado pero no ensordecido**. Tiene que estar así: si se ensordece, Discord no le manda nada y no sabría quién habla.

## 4. HTTPS para las cámaras (una vez)

Los navegadores solo dejan usar la cámara en páginas con HTTPS, y Foundry va ahora por `http://`. La forma más sencilla con Foundry en casa tiene tres partes:

- un nombre gratuito de **DuckDNS**;
- **Caddy** delante de Foundry, que pone el certificado de Let's Encrypt;
- seguir usando el **puerto 30000**, el que ya está abierto en el router. No hay que abrir nada más.

1. **DuckDNS:** entra en <https://www.duckdns.org> con tu cuenta de Google o de Discord y crea un nombre, por ejemplo `mi-mesa`. Apunta el *token* que sale arriba.
   - En `config.json` pon en `duckdns` la URL `https://www.duckdns.org/update?domains=mi-mesa&token=TU_TOKEN`. Así, si cambia la IP de casa, el bot la avisa.
2. **Caddy:**
   - En <https://caddyserver.com/download>, elige *Windows amd64*, busca y marca el paquete **`github.com/caddy-dns/duckdns`** y descárgalo.
   - Déjalo en esta carpeta con el nombre **`caddy.exe`**.
   - Copia `Caddyfile.ejemplo` como `Caddyfile` y cambia en él `MI-MESA` y `EL_TOKEN_DE_DUCKDNS`.
   - Desde ahora, `iniciar.bat` abre Caddy en otra ventana. Si Windows pregunta por el cortafuegos, dale permiso.
3. **Foundry:** cierra Foundry y abre `%localappdata%\FoundryVTT\Config\options.json`. Cambia estas líneas:
   ```json
   "port": 30001,
   "proxyPort": 30000,
   "proxySSL": true,
   "hostname": "mi-mesa.duckdns.org",
   ```
   Después vuelve a abrir Foundry.
4. Desde ahora, todos entráis por **`https://mi-mesa.duckdns.org:30000`**.
   - Tú también puedes entrar desde tu PC por `http://localhost:30001`.

## 5. Foundry (una vez)

1. **Instalar el módulo:** *Add-on Modules → Install Module → Manifest URL*:
   `https://danmelendo.github.io/HermandadDelAlba/foundry/hermandad-voces.json`
2. **Activarlo** en el mundo, en *Manage Modules*.
3. **Configurar el audio y vídeo:** ve a *Configure Settings → Core → Configure Audio/Video*.
   - En *Audio/Video Conference Mode*, elige **Video Only**. El sonido va por Discord: si Foundry también lo cogiera, os oiríais dos veces, y el módulo avisa si está así.
   - Si a alguien no le llega una cámara, abre en el router el puerto **33478** (TCP y UDP), que es el que usa Foundry para retransmitir vídeo.
4. **Decir quién es quién:** en los ajustes del módulo, pulsa *Quién es quién en Discord → Asignar*.
   - Los que se llaman igual en Discord y en Foundry, o como su personaje, se asignan solos.
   - Al resto se le elige en la lista. Para que salgan en la lista, tienen que estar en el canal con el bot encendido.
5. **Ajustes del módulo:** puedes cambiar cuántos aros salen a la vez, cuántos segundos se quedan, el retraso antes de salir (para que una tos no saque a nadie) y el marco.
   - El marco es opcional: puedes poner encima del aro un PNG con el centro transparente, por ejemplo el del anillo de los tokens.

> **Tú, el máster, entra en Foundry desde este PC por `http://localhost:30000`** (o `http://localhost:30001` si has hecho el paso 4), no por la dirección de internet.
>
> El módulo habla con el bot en `localhost`, y Chrome y Brave no dejan que una página de internet hable con `localhost` sin permiso. Si entras por la dirección de internet, el navegador pregunta por el *acceso a la red local* (o lo bloquea sin preguntar), y no sale nadie en los aros. Si te pasa, dale a **Permitir** en el icono a la izquierda de la dirección. El módulo te avisa si no llega al bot.

## 6. Los jugadores

- Entran en Foundry por la dirección con `https://`.
- **Quien quiera salir con cámara:**
  1. En *Configure Audio/Video*, elige su cámara.
  2. En los ajustes del módulo, marca **Enseñar mi cámara cuando hable**.
- **Quien no quiera:** no tiene que hacer nada. Cuando hable, saldrá el retrato de su personaje.
- Cada uno puede cambiar el tamaño de los aros en su pantalla.

## Si algo falla

| Síntoma | Qué mirar |
|---|---|
| «Discord no acepta el token» | Vuelve a copiarlo (*Reset Token*) en `config.json`. |
| El bot no entra en el canal | ¿Tiene el permiso `Connect` en ese canal? ¿Está bien `seguir` (tu ID, no tu nombre)? |
| En Foundry no sale nadie | Mira que la ventana del bot diga «Módulo de Foundry conectado» y que en *Quién es quién* estén todos asignados. |
| Sale el retrato y no la cámara | ¿Entró por `https://`? ¿Tiene la cámara elegida en Foundry y marcado *Enseñar mi cámara*? Si sigue igual, mira lo del puerto 33478. |
| «No puedo abrir el puerto 30333» | Ya hay un bot abierto en otra ventana. |

# One Piece · Mi colección

Página web personal para llevar el registro de los mangas de **One Piece** en español (Ivrea / Planeta Cómic) y japonés (Shueisha), hecha con **HTML + CSS + JavaScript puro** (sin dependencias ni servidor).

## Cómo usarla

1. Abrí `index.html` en el navegador (doble clic), o serví la carpeta con `python3 -m http.server 8000` y entrá a `http://localhost:8000`.
2. En cada tomo aparece la **portada real** y los botones **ES** / **JP** para marcar si lo tenés en español o en japonés (podés tener los dos).
3. Usá los filtros **Tengo / Me faltan** y **Español / Japonés**:
   - *Me faltan + Español* → los tomos que te faltan en español, aunque tengas la edición japonesa. ideal para regalos.
   - *Tengo + Español* → solo los que tenés en español.
4. Tocá **¿Dónde comprar?** en cualquier tomo para ver enlaces de búsqueda directa (Crisol, La Comiquería / Ivrea, Mercado Libre, Amazon, CDJapan…).
5. En el buscador podés escribir directamente el **número de tomo** (por ejemplo `50`, `0` o `00` para Wanted!, `tomo 50` o `#50`) para ir al tomo exacto, o buscar por título / arco / `wanted`.
6. El catálogo arranca en el **tomo 00 · Wanted! · Eiichiro Oda's Short Stories Collection** (1998), con su portada, botones **ES / JP** y enlaces de compra propios, y sigue del 01 al 116.

## Compartir con amigos y publicar tu colección

- La colección publicada vive en **`collection.json`** dentro del repo y GitHub Pages la sirve junto con la página: **cualquier persona que abra la URL ve tus tomos**, incluso desde otro navegador o dispositivo.
- Los cambios se guardan al instante en el `localStorage` de tu navegador y, si configuraste un token, **se publican solos en `collection.json`** para que todos los vean sin mandar un enlace nuevo.
- Para habilitar esa publicación: en **Compartir / Ajustes → Publicar tus cambios en la web**, creá un [token de GitHub](https://github.com/settings/personal-access-tokens/new) solo para `Ozymandias447/one-piece-coleccion` con permiso **Contents: Read and write** y pegalo ahí. Queda guardado solo en tu navegador; nunca viaja en el enlace ni en la copia `.json`. Si no lo configurás, el botón «Publicar ahora» te avisa y los cambios siguen siendo locales hasta publicarlos.
- El **enlace principal** (`Compartir / Ajustes → Copiar`) apunta siempre a la colección actualizada. Como opción, hay un **enlace con copia fija** (`#c=...`) para mandar una foto exacta de un momento determinado.
- También podés **descargar una copia `.json`** e **importarla** en otro navegador o dispositivo.

## Solo vos podés actualizar tu colección
- Los enlaces compartidos son **siempre de solo lectura**: el PIN nunca viaja en el enlace ni en el JSON.
- En **Compartir / Ajustes → PIN de dueño (opcional)** podés poner un PIN de 4 a 12 caracteres. Queda guardado como hash en tu navegador; al abrir la página o al volver de otro enlace, hay que ingresarlo para marcar tomos, cambiar el nombre o la edición, importar copias, publicar cambios o borrar la colección. Se desbloquea solo en esa sesión y podés bloquearlo de nuevo con *Bloquear edición ahora*.
- El token de GitHub tampoco viaja nunca en los enlaces compartidos ni en el JSON exportado.

## Datos y actualizaciones

- Catálogo: **117 entradas**, del **tomo 00 (Wanted!, 1998)** al **116** publicado en Japón a diciembre de 2026 (tomo 116: 4 de diciembre de 2026). Wanted! se define en `window.ONE_PIECE_EXTRA` y su portada en `covers/wanted.webp`.
- Edición española: **Ivrea** (Perú / Argentina / Chile) hasta el tomo **111**; **Planeta Cómic** (España) hasta el **113**. Podés cambiar entre ambas en *Compartir / Ajustes*.
- Títulos, arcos y fechas viven en `volumes-data.js` (`window.ONE_PIECE_VOLUMES`). Para actualizar cuando salga un tomo nuevo: agregá la entrada en ese archivo y subí `TOTAL` en `app.js`.
- Los enlaces de tiendas son búsquedas del tomo exacto; precios y stock cambian en cada tienda.

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `index.html` | Estructura, filtros, diálogos y sección de tiendas |
| `styles.css` | Diseño minimalista responsive + tema claro/oscuro |
| `volumes-data.js` | Datos de los tomos (número, título, arco, fecha JP y portada) |
| `covers/` | Portadas de los 116 tomos (`vol-001.webp` … `vol-116.webp`) y `wanted.webp` (tomo 00) |
| `collection.json` | Colección publicada que carga la página por defecto para todos |
| `app.js` | Estado, filtros, persistencia, PIN de dueño, enlace compartido y tiendas |

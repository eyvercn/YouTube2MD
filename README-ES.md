<p align="center">
  <img src="./marca/logo.svg" alt="YouTube2MD" width="320">
</p>

<p align="center">
  <b>Tus vídeos y reels, listos para tu RAG.</b><br>
  <i>De YouTube, Instagram, TikTok y Facebook a Markdown, CSV o Excel, procesado por completo en tu equipo.</i><br>
  <sub>Versión 1.0.0 · <a href="https://github.com/eyvercn/YouTube2MD/releases/latest">Descargar</a></sub>
</p>

<p align="center">
  <a href="#qué-hace">Qué hace</a> ·
  <a href="#marca">Marca</a> ·
  <a href="#tecnología">Tecnología</a> ·
  <a href="#instalar">Instalar</a>
</p>

<p align="center"><sub><a href="README.md">English</a> · Español · <a href="README-ZH.md">中文</a></sub></p>

<p align="center">
  <img src="./docs/imagenes/portada-es.png" alt="YouTube2MD: popup claro y oscuro en iPhone" width="900">
</p>

## Qué hace

YouTube2MD es una extensión de Chrome que ordena, filtra y exporta publicaciones de **YouTube, Instagram, TikTok y Facebook**. Genera archivos `.md` limpios con front matter YAML para un RAG local (Gemma con Ollama, LM Studio, AnythingLLM u Obsidian), y también exporta a **CSV** y **Excel**. Funciona por completo en tu navegador, sin servidor, cuenta ni suscripción. La interfaz está en inglés.

<p align="center">
  <img src="./docs/imagenes/pantallas-es.png" alt="Popup claro, popup oscuro y ajustes" width="900">
</p>

### Usar

- **YouTube**: en un vídeo (`/watch?v=…`) sale **Export .MD** junto a «Me gusta»; si está dentro de una playlist (`&list=…`) sale también **Export batch .MD**. En un canal o playlist (`/@canal`, `/@canal/videos`, `/@canal/streams`, `/playlist?list=…`) el botón **Export batch .MD** abre el panel.
- **Instagram, TikTok y Facebook**: inicia sesión y entra en un perfil, los reels, el explorador, un buscador o tus guardados. Abajo a la izquierda aparece **Sort · N** en cuanto la página ha cargado publicaciones; ábrelo y usa **Load** para que la extensión baje la página sola.
- **Atajo `Alt+Shift+M`** (cámbialo en `chrome://extensions/shortcuts`): exporta el vídeo abierto o abre el panel de la página. **Clic derecho** en un enlace de vídeo de YouTube → «Transcribe to .md»; en la página → «Export this page to .md».
- **Popup**: «This tab» con la acción que toca, historial con buscador y **Show** (abre la carpeta del archivo), meta semanal editable y ajustes plegados.
- **Índices**: «Create indexes» guarda un `_index.md` por carpeta de autor con enlaces a sus notas. Cada párrafo de la transcripción lleva un id de bloque (`^id-N`) para citar el fragmento exacto.
- **Exportar / Importar** el historial en JSON (al importar se valida y se fusiona; gana la fecha más reciente).
- Si el panel de transcripción de YouTube no carga, se usan los subtítulos del reproductor.

#### El panel

- **Ordenar por**: más recientes, más antiguos, vistas, me gusta, comentarios, compartidos, guardados, **outlier** (cuántas veces supera a la mediana de su autor) y duración. Lo que el sitio no da (p. ej. los me gusta en YouTube) sale deshabilitado.
- **Tipo** (Instagram, TikTok, Facebook): vídeo, foto o carrusel. **Buscar** filtra por texto, sin acentos ni mayúsculas.
- **Cargar**: últimas 25 / 50 / 100 / 200 / 1000 / un número propio, o un periodo (1 semana, 1 mes, 3 meses, 6 meses, 1 año, todo). Con **Parar** se corta. En YouTube las fechas son aproximadas («hace 2 años»).
- **Exportar .md**: un archivo por publicación o uno solo del lote, con las publicaciones marcadas y en el orden elegido; solo nuevos, pausa y reintento de las fallidas. En Instagram, TikTok y Facebook el `.md` lleva el texto de la publicación y sus métricas; en TikTok, además, los subtítulos si los hay. En YouTube, la transcripción.
- **CSV** y **Excel**: la tabla de lo marcado (plataforma, autor, fecha, tipo, texto, métricas, outlier, duración, enlace).
- **Descargar medios** (Instagram, TikTok, Facebook): vídeos y fotos de lo marcado en `YouTube2MD/<autor>/media/`. Siempre van a Descargas, aunque el destino sea otra carpeta.
- **Ver en la página**: cuadrícula de miniaturas en el orden y filtro actuales, con la métrica elegida y el outlier; un clic abre la publicación. **Copiar enlaces** copia las URL marcadas.

Cada `.md` se llama `AAAA-MM-DD - Título [ID].md`. El historial (`chrome.storage.local → exportedVideos`) evita duplicados y se ve y se borra en el popup («Ver historial»).

### Cómo funciona

- **YouTube**: la transcripción sale del panel **Mostrar transcripción**, que se abre en un iframe oculto del mismo origen (la API interna ya pide un token de la página). El texto se limpia (`[Música]`, `>>`) y se agrupa en bloques de 150-300 palabras cortados en fin de frase. Entre vídeo y vídeo espera de 0,6 a 1,5 s.
- **Instagram, TikTok y Facebook**: `hook.js` (mundo de la página) copia las respuestas JSON que la propia página pide a su API y `social.js` las convierte con `platforms.js` al mismo modelo de publicación. No se hacen peticiones propias salvo los subtítulos de TikTok. Cargar = desplazar la página, igual que haría una persona.
- Las descargas de TikTok llevan `Referer: https://www.tiktok.com/` (regla en `rules.json`), que su CDN exige.
- Si otra extensión (p. ej. Imageye) cambia los nombres de las descargas, `background.js` vuelve a proponer el nombre con `onDeterminingFilename`; todas las descargas, incluidos los medios, pasan por ese arreglo.
- La carpeta local usa File System Access. Si Chrome retira el permiso, el archivo se guarda en Descargas y el popup ofrece **Authorize**.

### Límites

- Instagram, TikTok y Facebook cambian su API sin avisar; Facebook y TikTok están escritos según la forma conocida y conviene comprobarlos con un perfil real. Si una red no devuelve un dato (me gusta ocultos, guardados, vistas en el grid de Instagram), la columna queda vacía.
- Hace falta tener la sesión iniciada en esas redes.

### Archivos

| Archivo | Qué hace |
| --- | --- |
| `manifest.json` | permisos, scripts por sitio y regla de cabeceras |
| `parser.js` | funciones puras de YouTube: JSON, vistas y fechas relativas, WebVTT, limpieza, bloques, YAML, nombre de archivo |
| `sort.js` | funciones puras: modelo de publicación, filtrar, ordenar, outlier, CSV y `.md` de redes |
| `platforms.js` | funciones puras: respuestas de Instagram, TikTok y Facebook al modelo común |
| `panel.js` | panel compartido (lista, cargar, acciones, vista en página) |
| `content.js` | YouTube: botones según la ruta (SPA), lectura de vídeos y fuente del panel |
| `hook.js` | copia las respuestas de red de Instagram, TikTok y Facebook (mundo de la página) |
| `social.js` | Instagram, TikTok y Facebook: acumula publicaciones, botón «Sort», cargador por scroll |
| `background.js` | guarda (carpeta o Descargas), descarga medios y apunta el historial |
| `offscreen.html/js` | escribe en la carpeta elegida, crea los Blob y el libro de Excel |
| `lib/xlsx.full.min.js` | SheetJS Community Edition (Apache-2.0), ver `lib/SHEETJS-LICENSE.txt` |
| `rules.json` | `Referer` de TikTok para sus descargas |
| `popup.html/css/js` | widgets (meta semanal, racha, biblioteca, outliers, plataformas), ajustes e historial; también es la página de opciones |
| `stats.js` | funciones puras: cifras del popup a partir del historial |

Pruebas de las funciones puras: `node test.mjs` (fixtures en `test/fixtures/`).

## Marca

**YouTube2MD** dice lo que hace: de vídeo a Markdown. El símbolo es una baldosa cuadrada en degradado marino con tres líneas de texto que se acortan, como una nota que se resume. Esquinas rectas en toda la interfaz y paneles de vidrio translúcido.

<p align="center">
  <img src="./docs/imagenes/paleta-es.png" alt="Paleta cielo tonal: siete tonos de azul de #00131F a #F1F8FC" width="760">
</p>

- **Paleta cielo tonal**, monocromática en azul. Logo y símbolo en [`marca/`](marca/).
- **Claro:** fondo `#F1F8FC`, texto `#00131F`, acento `#003D63`, cifras `#1D6390` (6,0:1). Botón principal `#A6D7F0` con texto negro.
- **Oscuro:** fondo `#00131F`, texto `#F1F8FC`, acento `#A6D7F0`. Todo el texto cumple al menos 4,5:1.
- **Tipografía:** títulos en serif (Tiempos Headline, con Georgia de respaldo); texto en Helvetica Neue, Inter o Arial.

## Tecnología

| Capa | Elección |
| --- | --- |
| Extensión | Chrome Manifest V3, JavaScript sin framework ni build |
| Guardado | Descargas de Chrome o File System Access (carpeta elegida) |
| Datos | `chrome.storage.local` (historial) e IndexedDB (carpeta) |
| Excel | SheetJS Community Edition (Apache-2.0), incluido en `lib/` |
| Pruebas | `node test.mjs`, sin dependencias |

## Instalar

1. Descarga `YouTube2MD-1.0.0.zip` de [Releases](https://github.com/eyvercn/YouTube2MD/releases/latest) y descomprímelo (o clona este repositorio).
2. Abre `chrome://extensions` y activa **Modo de desarrollador**.
3. **Cargar descomprimida** → elige la carpeta descomprimida.
4. En el popup, **Save to Downloads** (por defecto) guarda en `Downloads/YouTube2MD/<autor>/` sin pedir permisos. **Another folder** guarda en `<elegida>/YouTube2MD/<autor>/` y la crea si falta. Chrome no deja elegir Descargas, Escritorio ni Documentos tal cual, pero sí cualquier carpeta dentro de ellas.

Pruebas de las funciones puras: `node test.mjs` (fixtures en `test/fixtures/`).

No hay claves ni cuentas en este repositorio: la extensión no usa servidor propio.

## Créditos y licencia

Hecho por **Eyver Gomez** ([@eyvercn](https://github.com/eyvercn)). SheetJS se distribuye con su licencia Apache-2.0 (`lib/SHEETJS-LICENSE.txt`). Las capturas usan datos de ejemplo; marcos de iPhone de los mockups de Apple.

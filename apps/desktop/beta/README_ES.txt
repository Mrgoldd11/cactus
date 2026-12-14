Cactus {VERSION} — guía rápida
================================

Cactus es un editor de mods para Kenshi (una alternativa a FCS) con grafo de diálogos,
vista del mundo e integración con asistentes de IA (MCP). Haz una copia de tus archivos
.mod antes de editarlos.

EJECUTAR
1. Descomprime en una carpeta sencilla, por ejemplo C:\Cactus (no lo ejecutes dentro del ZIP).
2. Ejecuta Cactus.exe. No hay que instalar nada.
   Si Windows dice «protegió tu PC»: Más información → Ejecutar de todas formas (la app aún
   no está firmada).
3. El juego (Steam/GOG) se encuentra solo. Si no, pulsa «Elegir carpeta…» y elige la carpeta
   de Kenshi (donde están kenshi_x64.exe y data).

QUÉ PROBAR
- «Explorar vanilla» → Ctrl+F «katana» → pestaña «Dónde está»: quién la vende.
- «Ventana» → «Disposiciones» → «Diálogos», busca «Beep»: grafo de la conversación y
  reproductor. Clic derecho en una línea abre el menú, doble clic edita el texto,
  Delete la elimina.
- Deshacer/rehacer (Ctrl+Z / Ctrl+Y); la flecha de al lado muestra los pasos.
- Tu propio mod: escribe un nombre en la pantalla inicial → «Nuevo mod» → edita → Ctrl+S.
  Se guarda en <carpeta del juego>\mods\<Nombre>\; actívalo en el lanzador de Kenshi.

NUEVO EN 1.2
- Mundo -> Árbol de escena. Busca una ciudad, edificio, facción o PNJ. Elige un edificio
  para ver escuadrones, diálogos, mercancías y objetos de la distribución asignada.
- El autoguardado y las copias de seguridad incluyen el .mod, los cambios del mundo y
  las decisiones de fusión. Cactus te avisa si otro programa ha modificado el .mod.

NUEVO EN 1.1
- Interfaz completa en español; los nombres de las fichas se leen de la traducción
  oficial es_ES del juego.
- Comprobación de dependencias y orden de carga: avisa de mods que faltan, están
  desactivados o cargan en el orden equivocado, y puede ordenarlos sin romper el borrador.
- Caras de los personajes: cada raza usa su textura de cabeza; la piel y el pelo ya no
  brillan como plástico.

NUEVO EN 1.0
- Editor de diálogos: árbol como en FCS («Ventana» → «Árbol»), paquete y eventos a la
  izquierda, panel de la línea con condiciones en palabras normales; «Reproducir» bajo el
  grafo muestra cómo elegiría la línea el juego.
- «Crear ▾ → Criatura propia…»: una raza y un animal nuevos a partir de archivos del juego
  (mesh, esqueleto, textura), comprobación de clips y venta, todo en un solo deshacer.
- Dentro de edificios: «Ventana» → «Dentro del edificio» — paredes, plantas, corte y clic
  en un objeto en 3D.
- Panel «Modelo»: esqueletos Ogre, pesos y clips; «Añadir animaciones…» copia tus clips de
  Blender a una raza.
- Lista de fichas: selección múltiple (Ctrl/Shift) y edición masiva.
- El juego a través de Kenshi Bridge: crear un personaje y hacer una captura de la ventana
  desde el panel «Juego» y desde MCP.

IA (cualquier cliente MCP: Claude Desktop, Claude Code y otros)
1. En Cactus: «Ayuda» → «Conectar IA (MCP)…» → «Copiar».
2. Claude Desktop: Ajustes → Developer → Edit Config, pega en claude_desktop_config.json,
   guarda y reinicia Claude por completo (bandeja → Quit). Claude Code: pega el comando
   copiado en PowerShell.
3. Pregunta: «Encuentra la katana y muestra dónde se vende en el juego».
Cactus usa MCP estándar (stdio), así que sirve cualquier cliente compatible; para otros,
usa el mismo comando que copia el botón «Copiar». De momento solo está probado con Claude.

SI ALGO FALLA
Abre un issue: https://github.com/Mrgoldd11/Cactus/issues — adjunta la versión
(Ayuda → Acerca de), el archivo de registro (Ayuda → Abrir carpeta de registros), los pasos
y una captura.

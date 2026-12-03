# New Mailings

Maquetación de mailings HTML bilingües (inglés y español) de Incontrol a partir de diseños de
Figma. El flujo usa 3 skills de Claude Code: maquetar desde Figma, entregar (al desarrollador y
al repo **Intelica.Bucket**, en cada ambiente) y crear los PR por ambiente. El trabajo se ordena **por proyecto**: un módulo como alertas es un proyecto.
Las imágenes son **`.png` o `.jpg` optimizados** (el que pese menos) desde el inicio; no se usa
`.webp` porque Outlook de escritorio para Windows no lo muestra.

## Requisitos

- **Node.js** (probado con v22) y las dependencias instaladas con `npm install`.
- **Claude Code** abierto en esta carpeta (los skills viven en `.claude/skills/`).
- **MCP de Figma conectado** en Claude (solo para `/maquetar-figma`).
- **Microsoft Edge** instalado: se usa sin ventana para comparar el render con Figma.
- **GitHub CLI (`gh`)** autenticado, para `/crear-pr`.
- **Repo Intelica.Bucket** clonado (por defecto en `../repos/Intelica.Bucket`; se cambia en
  `ambientes.json` → `bucket.repo` o con la variable `MAILINGS_BUCKET_REPO`) y **git ≥ 2.38**.

## Proyectos

Cada maquetador recibe un Figma con los mailings de un módulo (alerts u otro). Cada módulo es un
**proyecto**: una carpeta `mailings-<nombre>/` en la raíz. Por ejemplo, `mailings-alerts/`.
`/maquetar-figma` pregunta el proyecto y, si la carpeta ya existe, trabaja ahí mismo; si no
existe, la crea.

```
mailings-alerts/
  proyecto.json        { "nombre": "alerts", "carpetaImagenes": "alerts/", "carpetaBucket": "Fee", "prefijoRama": "alerts" }
  1_maqueta/en|es/     maquetas + .txt de observaciones
  2_entrega/en|es/     HTML entregado (URLs de PRD)
  2_entrega/.base/     lo último copiado a cada ambiente del bucket (base del merge)
  img/                 solo .png/.jpg optimizados del proyecto
  trash/               papelera
  audit/               auditorías de Figma y del HTML (páginas con fecha, Word)
ref/                   referencias compartidas por todos los proyectos
scripts/  ambientes.json  package.json
```

### Carpeta destino de imágenes — `proyecto.json`

En el repo del bucket, las imágenes de cada proyecto no van sueltas en `img/`, sino en una
subcarpeta (`img/alerts/`). Esa subcarpeta se guarda en `proyecto.json` como `carpetaImagenes`.
`/maquetar-figma` la pregunta la primera vez y en los siguientes mailings solo pide
confirmarla.

La URL que genera `/entregar-dev` para cada ambiente es:

```
URL del ambiente (ambientes.json)                                          + carpetaImagenes + archivo
https://itl-0003-portal-dev-s3-pub-templates-03.s3.eu-south-2.amazonaws.com/img/ + alerts/ + e-logo-incontrol.png
```

Por eso, en el repo del bucket las imágenes van en `Public/img/alerts/` (`/entregar-dev` las
copia ahí). En local, las maquetas siguen usando `../../img/` dentro de su proyecto.

### Repo Intelica.Bucket — `proyecto.json` y ramas

En Intelica.Bucket **cada ambiente es una rama**: `development` → DEV, `qa` → QA, `main` → PRD.
Un push a esas ramas sube los archivos a S3 (`.github/workflows/actions.yml`). Por proyecto:

- `carpetaBucket`: carpeta raíz del módulo (`Fee`, `Security`…). Los mailings van en
  `<carpetaBucket>/template/email/en|es/<nombre>.html`.
- `prefijoRama`: `/entregar-dev` trabaja en `<prefijoRama>_development`, `_qa` y `_main`, creadas
  desde `origin/development|qa|main`. Hace commit local y **no hace push**: los PR los abres tú.
- `nombresBucket` (opcional): `{ "security-reset-password": "reset-password" }` si en el bucket
  el mailing se llama distinto.

## Flujo

Todo ocurre dentro de la carpeta del proyecto:

```
 Figma EN + Figma ES ──/maquetar-figma──▶ 1_maqueta/en|es/  (+ img/*.png|jpg)
                                             │
                                             └──/entregar-dev──▶ 2_entrega/en|es/   (URLs de PRD)
                                                               └─▶ Intelica.Bucket, por ambiente:
                                                                    <prefijo>_development  URLs dev
                                                                    <prefijo>_qa           URLs qa
                                                                    <prefijo>_main         URLs prd
```

| Paso | Quién | Qué pasa | Resultado |
|---|---|---|---|
| 1 | `/maquetar-figma` | Pregunta el proyecto y la carpeta de imágenes. Lee los dos diseños de Figma (EN y ES) y las referencias de `ref/`, exporta las imágenes optimizadas (`.png`/`.jpg`) y arma un HTML por idioma | `1_maqueta/en\|es/<nombre>-local.html`, `img/*.png\|jpg` |
| 2 | `/entregar-dev` | Copia las maquetas con URLs de PRD y las lleva al bucket: HTML con la URL de cada ambiente e imágenes en `Public/img/<carpetaImagenes>` | `2_entrega/en\|es/<nombre>.html` + un commit en cada rama `<prefijo>_<rama>` |
| 3 | Desarrollador | Agrega variables, links, etc. **directamente en el bucket**. Desde aquí, el HTML del bucket es la verdad | — |
| 4 | `/crear-pr` | Sube las ramas y abre un PR por ambiente con el mismo título y comentario (`<prefijo>_development` → `development`, …). El merge lo haces tú | despliegue a S3 al integrar |

**Cuando Figma cambia (2º ciclo):** se vuelve a correr `/maquetar-figma` (sobrescribe `1_maqueta/`)
y luego `/entregar-dev`. En cada ambiente se hace un **merge de 3 vías**:
- **base**: `2_entrega/.base/<env>/`, lo último que se copió a ese ambiente;
- **dev**: el archivo actual de la rama;
- **figma**: la entrega nueva.

Se conserva lo del dev (variables, `href`, ajustes) y entra solo lo que cambió en Figma (textos,
imágenes, estilos). Las URLs de imágenes y la indentación no cuentan como cambios. Si dev y Figma
tocaron las mismas líneas, el script no toca el bucket y deja el conflicto en
`2_entrega/.conflictos/`. Claude lo resuelve con esa regla y te muestra las decisiones dudosas.

Las imágenes siguen la misma lógica, con los hashes de `2_entrega/.base/<env>/imagenes.json`:
- si solo cambió la local, se reemplaza;
- si solo cambió la del bucket, se conserva;
- si cambiaron las dos, se conserva la del bucket y se avisa (`--reemplazar-imagenes` para forzar).

Hay tres skills auxiliares:
- `/optimizar-imagenes` optimiza (a `.png` o `.jpg`) imágenes sueltas que se agregan o
  reemplazan después de maquetar.
- `/auditar-figma` solo corre cuando lo pides. Audita el **diseño de Figma** (textos,
  espaciados, fuentes) a partir de los `.txt` y arma una página scrollytelling para producto
  en `audit/`. Se corrige en Figma.
- `/auditar-html` solo corre cuando lo pides. Audita el **HTML generado** (`1_maqueta` o
  `2_entrega`: fidelidad con Figma, compatibilidad con clientes de correo, peso, imágenes, links,
  variables) y arma la misma página en `audit/`. Se corrige en el HTML.

## Carpetas de un proyecto

Cada carpeta de HTML tiene una **subcarpeta por idioma** (`en/`, `es/`), igual que en el bucket. El archivo se llama igual en ambos idiomas.

| Carpeta | Contenido | Rutas de imágenes |
|---|---|---|
| `1_maqueta/en/`, `1_maqueta/es/` | `<nombre>-local.html`: la maqueta generada desde Figma. `<nombre>-local.txt`: observaciones para diseño (erratas, fuentes, pendientes) | relativas `../../img/` |
| `2_entrega/en/`, `2_entrega/es/` | `<nombre>.html` entregado (es lo que se lleva al bucket) | absolutas de PRD + `carpetaImagenes` |
| `2_entrega/.base/<env>/en\|es/` | Lo último que se copió a cada ambiente del bucket + `imagenes.json`. Lo mantiene `/entregar-dev`; se versiona y no se edita a mano | absolutas de PRD |
| `2_entrega/.conflictos/` | Conflictos pendientes de resolver (ignorado por git) | marcador `__MAILINGS_IMG__/` |
| `img/` | **Solo `.png`/`.jpg` optimizados**, compartidas por ambos idiomas. Las que cambian por idioma llevan sufijo `-en` / `-es`. | — |
| `trash/` | Descartes. Ningún skill la usa. | — |
| `audit/` | `auditoria-figma-AAAA-MM-DD.html` y `auditoria-html-AAAA-MM-DD.html` de `/auditar-figma` y `/auditar-html` (solo HTML, con los datos embebidos), las antiguas `observaciones-*.html` y documentos para producto. Nunca se sobrescriben. | — |

En la raíz quedan:
- `ref/`: maquetas HTML de referencia, en solo lectura. De ahí se toma la forma de construir
  (tablas, comentarios, estilos).
- `scripts/`:
  - `optimizar.mjs` optimiza PNG/JPG y guarda cada imagen como `.png` o `.jpg`, el que pese menos.
  - `rutas.mjs` genera `2_entrega/`.
  - `bucket.mjs` lleva la entrega a Intelica.Bucket (ramas, merge de 3 vías, imágenes, commit).
  - `imagenes.mjs` tiene las utilidades de rutas de imágenes que usan los dos.
  - `proyecto.mjs` resuelve la carpeta del proyecto.
  - `auditoria/` es el motor de `/auditar-figma` y `/auditar-html`: plantilla, generador de la
    página, verificación, revisión estática del HTML y comparación del render con Figma.

### Configuración — `ambientes.json`

```json
{
  "entrega": "prd",
  "idiomas": ["en", "es"],
  "ambientes": {
    "dev": "https://itl-0003-portal-dev-s3-pub-templates-03.s3.eu-south-2.amazonaws.com/img/",
    "qa":  "https://itl-0003-portal-qa-s3-pub-templates-02.s3.eu-south-2.amazonaws.com/img/",
    "prd": "https://itl-0003-portal-prd-s3-pub-templates-02.s3.eu-south-2.amazonaws.com/img/"
  },
  "bucket": {
    "repo": "../repos/Intelica.Bucket",
    "remoto": "origin",
    "carpetaImagenes": "Public/img/",
    "ramas": { "dev": "development", "qa": "qa", "prd": "main" }
  }
}
```

- `entrega`: el ambiente cuyas URLs lleva el HTML que recibe el desarrollador.
- `idiomas`: las subcarpetas de idioma que usan los scripts.
- `bucket`: dónde está el repo Intelica.Bucket (ruta relativa a esta carpeta, o la variable
  `MAILINGS_BUCKET_REPO`), dónde van las imágenes y qué rama corresponde a cada ambiente.
- Es común a todos los proyectos. Si cambia un bucket, se edita solo este archivo. La
  subcarpeta de cada proyecto se define en su `proyecto.json`.

## Skills

### `/maquetar-figma`

Genera las maquetas, una por idioma, desde Figma.

**Pide:**
- **Proyecto**, por ejemplo `alerts` para `mailings-alerts/`. Muestra los que ya existen.
- **Carpeta destino de imágenes en el bucket**, por ejemplo `alerts/`. Si el proyecto ya la
  tiene, solo pide confirmarla.
- **Dos links de Figma** con *Copy link to selection*: uno del frame en **inglés** y otro del
  frame en **español**. Hay que seleccionar **solo el frame del mailing**, no la página.
- **Nombre del mailing**, con guiones entre partes y camelCase dentro de cada parte. Por
  ejemplo, `alert-newFees` o `alerts-optOut-freeTrial`.

**Qué hace:**
1. Revisa todas las maquetas de `ref/` y toma de ahí la estructura de tablas, la convención de
   comentarios (`<!-- BEGIN: ... -->`, `<!-- fila hero -->`…) y los estilos.
2. Lee el diseño en inglés por secciones, toma colores y medidas, y revisa que las fuentes sean
   Arial. Del diseño en español toma los textos y detecta si alguna sección cambia de medida.
3. Te muestra cómo relaciona cada sección de Figma con un bloque de la maqueta.
4. Propone sugerencias de maquetador y **espera tu aprobación**. Si no las apruebas, se respeta
   Figma.
5. Exporta las imágenes a 2x (PNG temporal en el scratchpad) y las guarda **optimizadas como
   `.png` o `.jpg`** (el que pese menos) en `<proyecto>/img/`, con prefijo `e-`:
   - las imágenes iguales en ambos idiomas se exportan una sola vez;
   - las que llevan texto, una por idioma (`-en`, `-es`).
6. Escribe `<proyecto>/1_maqueta/en|es/<nombre>-local.html` y su `.txt`, los abre con Edge y
   compara cada uno con su diseño de Figma.

**Reglas del proyecto (manda Figma):**
- Tamaños, colores, textos, espaciados, pie de página y esquinas redondeadas se respetan tal
  cual. Producto sabe que en Outlook de escritorio las esquinas salen rectas.
- Los textos de cada idioma salen de su propio diseño; el skill no traduce.
- Todo va en **Arial**. Si Figma trae otra fuente, el skill lo reporta para que lo corrija el
  diseñador; no la cambia por su cuenta.
- Botones y textos de acción van con `href="#"`: las URLs y las variables las pone el
  desarrollador.
- Los dominios y correos que aparecen como texto van como enlace real, sin cambiar su
  apariencia: `incontrol.intelica.com` → `https://`, `clientsuccess@intelica.com` → `mailto:`.
- Ilustraciones compuestas → una sola imagen. Íconos repetidos → un solo `.png` transparente.

**Calidad de las imágenes:**
- Por cada imagen se prueban calidades de **75 a 100** y, por formato, se elige la más baja sin
  pérdida visible (PSNR ≥ 40 dB frente al original).
- Candidatos: PNG sin pérdida, PNG con paleta (hasta 256 colores) y JPG, este solo si la imagen
  no usa transparencia. Se queda el más liviano; logos, íconos y capturas planas suelen salir
  como PNG con paleta.
- Nunca `.webp`: Outlook de escritorio para Windows no lo muestra.

### `/entregar-dev`

Genera `2_entrega/` y lleva el mailing al bucket en los tres ambientes.

**Pide:** el proyecto y qué mailing de `1_maqueta/` entregar. Primero muestra el plan (dry-run)
y espera tu confirmación.

```
npm run mail:entregar -- --proyecto alerts --nombre <nombre> [--idioma es]          # 2_entrega/
npm run mail:bucket   -- --proyecto alerts --nombre <nombre> --dry-run              # plan, no escribe
npm run mail:bucket   -- --proyecto alerts --nombre <nombre> [--env dev,qa] [--idioma es]
npm run mail:bucket   -- --proyecto alerts --nombre <nombre> --resueltos --sin-fetch  # tras resolver conflictos
```

**Destino:** el skill pregunta si van todos los ambientes (por defecto), uno o varios (`--env dev`,
`--env qa,prd`) o **la rama del dev**.

Opciones de `mail:bucket`:
- `--env dev,qa`: solo esos ambientes.
- `--rama <rama-del-dev> --env <ambiente>`: escribe **solo** en la rama donde ya trabaja el dev
  (ej. `SCDK-2047`), con las URLs de ese ambiente.
  - La avanza si el dev subió commits nuevos.
  - Nunca le mezcla `development`/`qa`/`main`.
- `--reemplazar-imagenes a.png,b.png` (o `"*"`): usa la imagen local aunque la del bucket sea distinta.
- `--prefijo <otro>`: trabaja en otra rama (`<otro>_development`…). Sirve cuando la rama vieja
  del módulo choca con upstream.

Qué hace:
- Hace `git fetch`.
- Por ambiente, prepara la rama `<prefijo>_<rama>`:
  - la crea si no existe;
  - si está atrasada, la avanza o hace merge de upstream.
- Escribe en un **worktree temporal**: no cambia la rama en la que estás en el bucket.
- Pone la URL de imágenes de ese ambiente y valida que no quede ninguna de otro.
- Hace un commit solo de esos archivos. **No hace push.**
- Muestra el estado de cada HTML (nuevo, fusionado, conflicto…), las imágenes y las variables por
  idioma, y avisa si no coinciden entre `en` y `es`.
- Si el mailing no existe en el bucket pero hay uno con nombre parecido (ej. `reset-password.html`),
  lo avisa para mapearlo en `nombresBucket`.

### `/crear-pr`

Abre en GitHub los PR de las ramas de `/entregar-dev`, uno por ambiente y con el **mismo título y
comentario**:
- `<prefijo>_development → development`
- `<prefijo>_qa → qa`
- `<prefijo>_main → main`

Con `--rama`, abre el PR de la rama del dev hacia un ambiente.

**Pide:** el proyecto y los ambientes (todos o algunos). Propone el título y el comentario a partir
de los commits y espera tu aprobación.

```
npm run mail:pr -- --proyecto security --dry-run [--titulo "[Improvement] - ..."]       # plan + valida el título
npm run mail:pr -- --proyecto security [--env dev,qa] --titulo "[Improvement] - mailings security" --cuerpo-archivo pr.md --push
```

- **Título** según `validate-pr-title`: `[Feature|Improvement|Fix] - <texto>`, solo letras sin tilde,
  números, espacios, `-`, `.` y `_`.
- `--push` sube las ramas que falten (`git push -u`, nunca `--force`).
- Si ya hay un PR abierto, le actualiza título y comentario.
- **Nunca hace merge**: al integrar cada PR se despliega ese ambiente a S3.

### `/optimizar-imagenes` (auxiliar)

Optimiza PNG/JPG sueltos (una imagen corregida por diseño, un logo nuevo) y los guarda en
`<proyecto>/img/` como `.png` o `.jpg`, el que pese menos. Los originales no se guardan en `img/`.

```
npm run img:optimizar -- --proyecto alerts --dir <carpeta-con-png>
npm run img:optimizar -- --proyecto alerts --files <ruta>/e-banner-es.png --force   # reemplaza la existente (borra la anterior)
npm run img:optimizar -- --proyecto alerts --dir <carpeta> --umbral 38              # más compresión
```

- Por imagen elige el formato más liviano: PNG con paleta, PNG sin pérdida o JPG (solo si no usa
  transparencia).
- `--force` reemplaza la imagen con ese nombre en cualquier extensión (`.png`, `.jpg` o un
  `.webp` antiguo) y borra la anterior. Si la extensión cambió, actualizar el `src` en las
  maquetas.

### Auditorías: `/auditar-figma` y `/auditar-html` (auxiliares, solo a pedido)

Las dos arman la misma página scrollytelling, con el motor compartido en `scripts/auditoria/`:

- **Izquierda:** el mailing queda fijo.
- **Derecha:** pasan las observaciones. Una línea animada apunta al lugar exacto del correo.

| | `/auditar-figma` | `/auditar-html` |
|---|---|---|
| Qué audita | El **diseño de Figma** | El **HTML generado** |
| Dónde se corrige | En Figma (diseño / contenido) | En el HTML (maquetación / dev) |
| Fuente | Los `.txt` de `/maquetar-figma` + auditoría de espaciados | El HTML de la etapa elegida: `1_maqueta` o `2_entrega` |
| Revisa | Erratas (en cian), frases mal construidas, textos sin traducir o copiados, tú/usted, terminología, fuentes que no son Arial y **espaciados** (siempre a corregir) | Fidelidad con Figma (render medido al pixel), compatibilidad con Outlook/Gmail/iOS, peso < 102 KB, imágenes, links, variables y estructura EN vs ES |
| Prioridades | corregir · revisar · fuente · ya corregido | error · compatibilidad · accesibilidad · mejora · ya corregido |
| Salida | `audit/auditoria-figma-AAAA-MM-DD.html` | `audit/auditoria-html-AAAA-MM-DD.html` |

**Piden:** el proyecto, los mailings con **casillas** (cada uno indica si es nuevo o en qué
fecha ya se auditó) y, en `/auditar-html`, la etapa. `/auditar-html` ofrece además corregir los
errores que encuentra, con tu aprobación.

Guardan **solo el HTML** en `audit/`, sin `.json`: los datos van embebidos en la página y de
ahí se sabe qué mailings ya se auditaron. **Nunca sobrescriben**: si ya hay uno de ese día,
agregan `-2`, `-3`… Es un solo archivo, con los HTML y las imágenes embebidas. Claude no los
ejecuta por su cuenta. Las páginas antiguas `audit/observaciones-*.html` cuentan como auditorías
de Figma.

Los scripts de `/auditar-html` también se pueden correr solos:

```
node scripts/auditoria/revisar-html.cjs --proyecto alerts --mailing alert-newFees --etapa 1_maqueta [--red]
node scripts/auditoria/comparar-render.cjs --html <archivo.html> --figma <screenshot.png> --out <carpeta>
```

## Ejemplo completo

```
/maquetar-figma  → proyecto "alerts" + carpeta "alerts/" + link EN + link ES + "alert-newFees"
                   → mailings-alerts/1_maqueta/en|es/alert-newFees-local.html
/entregar-dev    → mailings-alerts/2_entrega/en|es/alert-newFees.html
                   → bucket: alerts_development / alerts_qa / alerts_main con
                     Fee/template/email/en|es/alert-newFees.html y Public/img/alerts/*
   (el dev agrega variables en el bucket; tú abres los PR)
   … Figma cambia …
/maquetar-figma  → sobrescribe 1_maqueta
/entregar-dev    → merge: se conservan las variables del dev y entran los cambios de Figma
```

## Agregar referencias

Para que `/maquetar-figma` aprenda nuevos patrones (tablas de datos, columnas, otros pies),
copia el HTML de un mailing aprobado a `ref/`. Esa carpeta es común a todos los proyectos. El
skill revisa todos sus archivos en cada maquetación y usa como base el más parecido al diseño.

## Problemas comunes

| Mensaje | Qué hacer |
|---|---|
| `No existe el proyecto mailings-x/` | Revisar el nombre (`--proyecto alerts`) o crear el proyecto con `/maquetar-figma`. |
| `"carpetaImagenes" debe ser una ruta relativa terminada en "/"` | Corregir `proyecto.json`: por ejemplo `"alerts/"`, sin `/` al inicio. |
| `Todas las imágenes deben ser .png o .jpg` | La maqueta apunta a otro formato (ej. un `.webp`): optimizar la imagen con `/optimizar-imagenes` y cambiar el `src` a la extensión que eligió. |
| `Faltan en mailings-x/img/` | La maqueta usa una imagen que no está en el `img/` del proyecto: exportarlo de nuevo o corregir el `src`. |
| `Ya existen en img/ (usa --force…)` | Hay una imagen con ese nombre (en cualquier extensión). Si es otra imagen, renombra el original; si es la misma actualizada, usa `--force` (reemplaza y borra la anterior). |
| `Los originales no van en img/` | Mover el PNG/JPG fuera de `img/` (al scratchpad) y optimizar desde ahí. |
| `No se encontró el repo del bucket` | Clonar Intelica.Bucket o ajustar `bucket.repo` en `ambientes.json` / `MAILINGS_BUCKET_REPO`. |
| `proyecto.json: faltan "carpetaBucket", "prefijoRama"` | Agregarlos (ej. `"carpetaBucket": "Fee", "prefijoRama": "alerts"`). |
| `La rama x tiene conflictos con origin/y` | La rama del módulo es vieja: resolver ese merge a mano o usar `--prefijo <otro>`. |
| `SIN BASE` | El mailing ya estaba en el bucket antes de este flujo: la 1ª fusión es manual (Claude compara la versión del dev con la entrega y aplica solo lo de Figma). Desde ahí queda la base. |
| `CONFLICTO` / sale con código 2 | Resolver `2_entrega/.conflictos/…` y correr con `--resueltos --sin-fetch`. |
| `imágenes DISTINTAS` | La del bucket fue actualizada aparte. Se conserva; usar `--reemplazar-imagenes` si la local es la correcta. |
| `Aviso: … tiene lang="en" pero está en la carpeta es/` | El HTML quedó en la carpeta del otro idioma o tiene un `lang` incorrecto. |
| `Ambiente "x" no está en ambientes.json` | Usar `dev`, `qa` o `prd`, o agregar el ambiente al JSON. |
| El MCP de Figma tarda o devuelve solo la estructura | Copiar el link seleccionando solo el frame del mailing; el skill pide el detalle por secciones. |
| No se ve el render en `2_entrega/` o en dev/qa | Las imágenes llegan a S3 cuando se integra (push/PR) la rama del ambiente correspondiente. |

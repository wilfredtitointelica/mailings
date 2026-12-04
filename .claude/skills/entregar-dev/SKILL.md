---
name: entregar-dev
description: |
  Entrega un mailing al desarrollador y lo lleva al repo Intelica.Bucket en todos los ambientes,
  dentro de un proyecto (`mailings-<nombre>/`). (1) Copia `<proyecto>/1_maqueta/en|es/<nombre>-local.html`
  a `<proyecto>/2_entrega/en|es/<nombre>.html` con imágenes en URL de PRD. (2) Sincroniza el bucket:
  ramas `<prefijoRama>_development|_qa|_main` (desde origin/development|qa|main), mailing en
  `<carpetaBucket>/template/email/en|es/` con la URL de imágenes de cada ambiente, e imágenes en
  `Public/img/<carpetaImagenes>`. La 1ª vez copia; desde la 2ª respeta lo que hizo el dev (variables,
  links) y aplica solo los cambios de Figma (merge de 3 vías). Commit local, sin push.
  Úsalo cuando el usuario diga "entrega el mailing", "pásalo al bucket", "actualiza el bucket",
  "genera la versión para el dev", "sube los cambios de figma a los ambientes", o después de `/maquetar-figma`.
---

# Entregar mailing al desarrollador y al bucket

## Flujo

```
Figma ──/maquetar-figma──▶ 1_maqueta/en|es + img/
                                 │
                                 └──/entregar-dev (este)──▶ 2_entrega/en|es        (URLs de PRD, referencia)
                                                         └─▶ Intelica.Bucket, por ambiente (rama):
                                                              <prefijo>_development ← origin/development  URLs dev
                                                              <prefijo>_qa          ← origin/qa           URLs qa
                                                              <prefijo>_main        ← origin/main         URLs prd
```

Después de la 1ª entrega, **el HTML del bucket es la verdad**. El dev cambia ahí variables, links y
textos. Cuando Figma cambia y se vuelve a maquetar, este skill aplica solo lo que cambió en Figma
y conserva lo del dev.

| Dónde | Qué |
|---|---|
| `ambientes.json` | URL de imágenes por ambiente, `entrega` (= `prd`), y `bucket`: `repo` (ruta al repo, o la variable `MAILINGS_BUCKET_REPO`), `carpetaImagenes` (`Public/img/`) y `ramas` (`dev→development`, `qa→qa`, `prd→main`) |
| `<proyecto>/proyecto.json` | `carpetaImagenes` (`alerts/`), `carpetaBucket` (`Fee`, `Security`), `prefijoRama` (`alerts`, `security`), `nombresBucket` opcional (`{ "security-reset-password": "reset-password" }` si en el bucket se llama distinto) |
| `<proyecto>/2_entrega/en|es/` | `<nombre>.html` con URLs de PRD |
| `<proyecto>/2_entrega/.base/<env>/` | Lo último que se copió a cada ambiente (base del merge) + `imagenes.json` (hash de cada imagen al sincronizar). **Se versiona; no editar a mano** |
| `<proyecto>/2_entrega/.conflictos/<env>/<idioma>/` | Conflictos por resolver (ignorado por git) |

## Preguntas iniciales

1. **Proyecto** (`mailings-*/`). Si hay uno solo o quedó claro en la conversación, usarlo y decirlo.
2. **Mailing** (`<nombre>` en `1_maqueta/en/` y `/es/`). Si falta un idioma, avisar y preguntar
   si se entrega solo el otro (`--idioma`).
3. Si `proyecto.json` no tiene `carpetaBucket` o `prefijoRama`, preguntarlos y guardarlos.
   Referencia: alerts → `Fee`/`alerts`, security → `Security`/`security`.
4. **Destino en el bucket**: preguntarlo siempre con `AskUserQuestion`, salvo que el usuario ya
   lo haya dicho.
   - **Todos los ambientes** (por defecto): ramas `<prefijo>_development`, `_qa` y `_main`.
   - **Un ambiente o varios**: `--env dev`, `--env qa`, `--env prd` o `--env dev,qa`.
   - **La rama del dev**: cuando el dev ya trabaja en su propia rama (ej. `SCDK-2047`), se escribe
     **solo ahí**. Se usa `--rama <rama> --env <ambiente>`, un solo ambiente, que define las URLs de
     imágenes y la base del merge; normalmente es el ambiente desde el que el dev creó la rama, casi
     siempre `dev`. Pedir el nombre exacto de la rama y el ambiente. Para ayudar, listar las ramas
     recientes con `git -C <repo> branch -a --sort=-committerdate`.

## 1. Generar 2_entrega

```
npm run mail:entregar -- --proyecto <proyecto> --nombre <nombre> [--idioma es]
```

Falla si alguna imagen no es `.png`/`.jpg` o no está en `<proyecto>/img/`. En ese caso, corregir
la maqueta o usar `/optimizar-imagenes`. Si `2_entrega/<idioma>/<nombre>.html` ya existía, mostrar
con `git diff` qué cambió: es lo que llegará al bucket.

## 2. Plan del bucket (dry-run)

```
npm run mail:bucket -- --proyecto <proyecto> --nombre <nombre> --dry-run
```

Hace `git fetch` y no escribe nada. Mostrar al usuario el plan por ambiente.

**Rama**:
- `rama del dev` (con `--rama`):
  - se lee y se escribe en esa rama;
  - si el dev subió commits nuevos, la copia local se avanza;
  - **nunca se le mezcla** `development`/`qa`/`main`: si está atrasada, solo se avisa, porque lo
    decide el dev;
  - no se acepta una rama de ambiente (`development`, `qa`, `main`) como `--rama`.
- `se crea desde …`: la rama no existía.
- `existente`.
- `fast-forward` / `merge de origin/<rama>`: la rama estaba atrasada o divergida (normal tras un
  PR) y se integra upstream antes de escribir.
- Si la rama vieja choca con upstream, el script se detiene. Ofrecer `--prefijo <otro>` para
  trabajar en una rama nueva (ej. `--prefijo alerts-mailing` → `alerts-mailing_development`), o
  resolver ese merge a mano.

**Estado de cada HTML**:

| Estado | Qué significa |
|---|---|
| `nuevo` | No existe en el bucket: se copia la entrega. Si el script avisa de un **parecido** (ej. `reset-password.html`), preguntar si es el mismo mailing; si lo es, agregarlo a `nombresBucket` y repetir el dry-run |
| `igual` | Igual a la entrega salvo espacios: solo se ajustan las URLs del ambiente |
| `solo-dev` | Figma no cambió desde la última entrega: se conserva lo del dev (solo URLs) |
| `figma` | El dev no lo tocó: entra la entrega nueva |
| `fusionado` | Cambiaron los dos y no se pisan: merge automático |
| `CONFLICTO` | Dev y Figma cambiaron las mismas líneas (paso 4) |
| `SIN BASE` | Existe en el bucket pero nunca se sincronizó con este flujo: no hay base para el merge (paso 4) |

**Imágenes**:

| Estado | Qué pasa |
|---|---|
| nuevas | Se copian |
| se reemplazan | Solo cambió la local desde la última sincronización |
| iguales | Nada |
| se conserva la del bucket | Solo cambió allá; alguien la actualizó directo en el bucket |
| **DISTINTAS** | Difieren y no hay registro, o cambiaron en ambos lados. Por defecto se conserva la del bucket; preguntar al usuario. Si quiere la local: `--reemplazar-imagenes a.png,b.png` (o `"*"`) |

Señalar también:
- Las **variables** de cada idioma y las diferencias entre `en` y `es`.
- Los avisos de `lang`.

Pedir confirmación antes de seguir.

## 3. Ejecutar

```
npm run mail:bucket -- --proyecto <proyecto> --nombre <nombre> [--env …] [--idioma …] [--reemplazar-imagenes …] [--prefijo …]
npm run mail:bucket -- --proyecto <proyecto> --nombre <nombre> --rama <rama-del-dev> --env dev   # solo la rama del dev
```

- Escribe en un **git worktree temporal** por rama, así que no cambia la rama en la que está el
  usuario en el bucket. Si la rama ya está abierta en un worktree, escribe ahí, siempre que los
  archivos a tocar no tengan cambios sin commit.
- Por cada rama: hace el merge de upstream si hace falta, escribe el HTML con la URL de su ambiente
  y copia las imágenes que corresponden. Luego hace commit solo de esos archivos:
  `[Improvement] - IA update mailing <prefijo> <nombre>` (la firma `IA` va al inicio del texto; la
  pone el script). Cualquier otro commit a mano en el bucket sigue el mismo formato: `[Improvement] - IA <texto>`.
- **No hace push.**
- Al terminar actualiza `2_entrega/.base/<env>/`.
- Valida:
  - solo imágenes `.png`/`.jpg`;
  - sin rutas relativas;
  - ninguna URL de otro ambiente.

## 4. Conflictos y SIN BASE

Si hay conflictos o mailings sin base, el script **no toca el bucket**, sale con código 2 y escribe:
- `2_entrega/.conflictos/<env>/<idioma>/<nombre>.html`:
  - conflicto: el merge con marcas `<<<<<<< dev (bucket)` / `=======` / `>>>>>>> figma (entrega nueva)`;
  - SIN BASE: la versión del dev.
- SIN BASE además: `<nombre>.figma.html`, con la entrega nueva como referencia.

Las imágenes aparecen como `__MAILINGS_IMG__/<archivo>`. No cambiarlas; el script pone la URL del
ambiente.

Resolver editando ese archivo con esta regla:
- **Manda el dev en**: variables (`{..}`, `{{..}}`), `href`, condicionales y bucles de plantilla,
  atributos o bloques que agregó, y textos que reemplazó por variables.
- **Manda Figma en**: textos visibles, imágenes (`src`, `width`, `height`, `alt`), estilos (colores,
  tamaños, espaciados) y estructura nueva o eliminada del diseño.
- En **SIN BASE**, comparar el archivo del dev con `<nombre>.figma.html` y aplicar al del dev solo
  las diferencias de diseño. Si no se puede saber si una diferencia es del dev o de Figma
  (ej. un texto distinto sin variables), **preguntar al usuario**.
- Si un mismo mailing tiene conflicto en varios ambientes y el dev hizo lo mismo en todos,
  resolverlo igual en cada uno.

Mostrar al usuario las decisiones dudosas. Luego:

```
npm run mail:bucket -- --proyecto <proyecto> --nombre <nombre> [mismos --env/--idioma] --resueltos --sin-fetch
```

Falla si queda alguna marca de conflicto.

## 5. Resumen

- `2_entrega/en|es/<nombre>.html` generados.
- Por ambiente:
  - rama y commit;
  - estado de cada HTML;
  - imágenes nuevas, reemplazadas o conservadas;
  - variables.
- Siguiente paso, en una línea:
  - ramas `<prefijo>_<rama>`: **`/crear-pr`** sube las ramas y abre los PR con el mismo título y
    comentario en cada ambiente;
  - rama del dev: avisarle al dev, o subirla solo si el usuario lo pide.
  Nada se sube sin confirmación explícita, y el merge a `development`, `qa` o `main` despliega a S3.
- Recordar que las imágenes de `dev`/`qa` solo cargan cuando su rama se despliega.

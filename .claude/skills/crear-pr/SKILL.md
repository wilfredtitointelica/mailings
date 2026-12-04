---
name: crear-pr
description: |
  Crea o actualiza en GitHub (repo Intelica.Bucket) los pull requests de las ramas que generó
  `/entregar-dev`, uno por ambiente y con el MISMO título y comentario en todos:
  `<prefijoRama>_development → development`, `_qa → qa` y `_main → main`. También sirve para la rama
  de un dev hacia un ambiente (`--rama`). Valida el título contra validate-pr-title
  (`[Feature|Improvement|Fix] - texto`), sube las ramas que falten (con confirmación) y nunca hace
  merge. Úsalo cuando el usuario diga "crea los PR", "haz la PR", "sube las ramas y abre los PR",
  "pull request a dev/qa/main", o después de `/entregar-dev`.
---

# Crear PR por ambiente (Intelica.Bucket)

Script: [scripts/pr.mjs](../../../scripts/pr.mjs) (`npm run mail:pr`). Usa `git` y `gh` (GitHub CLI
autenticado). Repo, remoto y ramas por ambiente salen de `ambientes.json` → `bucket`. El prefijo de
las ramas sale de `<proyecto>/proyecto.json` → `prefijoRama`.

| Ambiente | Rama de trabajo (head) | Destino (base) |
|---|---|---|
| dev | `<prefijo>_development` | `development` |
| qa | `<prefijo>_qa` | `qa` |
| prd | `<prefijo>_main` | `main` |

Un PR integrado en `development`, `qa` o `main` **despliega a S3** (workflow Publish). Por eso este
skill crea los PR pero nunca hace merge.

## Preguntas iniciales

Hacerlas juntas, con `AskUserQuestion`:

1. **Proyecto** (`mailings-*/`). Si quedó claro en la conversación (ej. se acaba de correr
   `/entregar-dev`), usarlo y decirlo.
2. **Ambientes**: **Todos** (dev, qa y prd), o uno o varios en particular (`--env dev`,
   `--env qa,prd`).
3. **¿Rama del dev?** Solo si el usuario lo menciona o `/entregar-dev` se corrió con `--rama`: el PR
   va de esa rama a **un** ambiente (`--rama SCDK-2047 --env dev`). Si la rama es del dev,
   confirmar que el usuario quiere abrir el PR él y no el dev.

## 1. Plan (dry-run)

```
npm run mail:pr -- --proyecto <proyecto> [--env …] [--rama …] --dry-run
```

Hace fetch y consulta en GitHub los PR abiertos. No sube ni crea nada. Por ambiente muestra:
- si la rama está subida;
- si ya hay un PR abierto (en ese caso se le actualizan título y comentario);
- los commits y los archivos que entrarían.

Las ramas sin diferencias con el destino se omiten. Si una rama no existe, falta correr
`/entregar-dev`.

## 2. Título y comentario (iguales para todos los ambientes)

Proponerlos a partir de los commits y archivos del dry-run, y mostrarlos al usuario para que los
apruebe o los edite.

- **Título**: `[Improvement] - <texto>`. Usar `[Fix]` si corrige algo publicado y `[Feature]` si es
  un módulo nuevo. El texto lleva **solo letras sin tilde ni ñ, números, espacios, `-`, `.` y `_`**;
  sin `:`, `/`, `(`, `,`. Ejemplo: `[Improvement] - IA mailings security access request approved`.
  Comprobarlo con `--dry-run --titulo "…"`: el script dice si es válido.
  **Firma IA:** el texto del título siempre empieza con `IA` → `[Improvement] - IA mailings security …`.
  `scripts/pr.mjs` lo agrega solo si falta.
- **Comentario** (Markdown, en español). Escribirlo en un archivo del scratchpad con:
  - **Resumen**: qué mailings y por qué (maqueta nueva desde Figma, actualización de Figma
    respetando los cambios del dev, imágenes).
  - **Mailings**: lista de `<carpetaBucket>/template/email/en|es/<nombre>.html` con su estado
    (nuevo / actualizado).
  - **Imágenes**: nuevas o reemplazadas en `Public/img/<carpetaImagenes>`.
  - **Nota**: las URLs de imágenes de cada PR apuntan al S3 de su ambiente.
  - Sin línea de atribución al final (la firma va en el título).

  No mencionar ambientes concretos dentro del texto: el mismo comentario va en los tres PR.

## 3. Crear

Pedir confirmación explícita. Es una acción visible para el equipo: sube ramas y abre PR en
GitHub. Luego:

```
npm run mail:pr -- --proyecto <proyecto> [--env …] [--rama …] --titulo "<título>" --cuerpo-archivo <archivo.md> --push
```

- `--push` sube las ramas que falten: `git push -u`, nunca `--force`. Sin `--push`, si falta subir
  alguna rama, el script falla y la lista.
- Si la copia remota de una rama tiene commits que la local no tiene, el script se detiene: hacer
  pull antes.
- Crea los PR con `gh pr create`, o actualiza los abiertos con `gh pr edit`, con el mismo título y
  comentario.

## 4. Resumen

Por ambiente:
- `head → base`;
- creado o actualizado;
- link del PR.

Recordar que el workflow `Validate PR` revisa el título, y que al hacer merge se despliega ese
ambiente a S3. El merge lo hace el usuario o quien revise.

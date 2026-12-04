// Crea (o actualiza) los PR del repo Intelica.Bucket de cada ambiente con el MISMO título y comentario:
//   <prefijoRama>_development → development, <prefijoRama>_qa → qa, <prefijoRama>_main → main
// o, con --rama, la rama del dev → la rama del ambiente indicado.
// El título debe cumplir el patrón de validate-pr-title (Intelica.Actions):
//   [Feature|Improvement|Fix] - <solo letras sin tilde, números, espacios, - . _>
// Uso:
//   node scripts/pr.mjs --proyecto <p> [--env dev,qa,prd] [--rama <rama-del-dev>] --dry-run
//   node scripts/pr.mjs --proyecto <p> [--env …] [--rama …] --titulo "[Improvement] - ..." --cuerpo-archivo <md> [--push]
// Sin --push falla si alguna rama no está subida. Nunca hace push --force ni merge del PR.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { resolverProyecto, root, validarBucket } from './proyecto.mjs';
import { cargarAmbientes } from './imagenes.mjs';

const fail = (msg) => {
	console.error(msg);
	process.exit(1);
};

const { values } = parseArgs({
	options: {
		proyecto: { type: 'string' },
		env: { type: 'string' },
		rama: { type: 'string' },
		prefijo: { type: 'string' },
		titulo: { type: 'string' },
		'cuerpo-archivo': { type: 'string' },
		push: { type: 'boolean', default: false },
		'dry-run': { type: 'boolean', default: false },
		'sin-fetch': { type: 'boolean', default: false },
	},
});
const dryRun = values['dry-run'];

const { carpeta, config: proyectoRaw } = resolverProyecto(values.proyecto, fail);
const proyecto = validarBucket(carpeta, { ...proyectoRaw, ...(values.prefijo ? { prefijoRama: values.prefijo } : {}) }, fail);
const config = cargarAmbientes(fail);
const bucket = config.bucket;
if (!bucket?.ramas) fail('ambientes.json: falta "bucket.ramas".');
const remoto = bucket.remoto ?? 'origin';
const repo = resolve(root, process.env.MAILINGS_BUCKET_REPO ?? bucket.repo);
if (!existsSync(join(repo, '.git'))) fail(`No se encontró el repo del bucket en ${repo}.`);

const envs = values.env ? values.env.split(',').map((e) => e.trim()) : Object.keys(bucket.ramas);
for (const env of envs) if (!bucket.ramas[env]) fail(`Ambiente "${env}" no tiene rama en ambientes.json → bucket.ramas.`);
const ramaDev = values.rama?.trim() || null;
if (ramaDev && envs.length !== 1) fail(`Con --rama ${ramaDev} indica un solo ambiente con --env: es el destino del PR.`);

// ---------- título y comentario ----------
const PATRON = /^\[([Ff]eature|[Ii]mprovement|[Ff]ix)\][ \t]*-[ \t]*[-A-Za-z0-9._ ]+$/;
// Firma: el texto del título siempre empieza con "IA" → "[Improvement] - IA <texto>".
const conFirma = (t) => t.replace(/^(\[[A-Za-z]+\])[ \t]*-[ \t]*(?:IA\b[ \t]*)?/, '$1 - IA ');
const normalizarTitulo = (t) => conFirma(t.replace(/\r/g, '').trim().replace(/\s+/g, ' ').replace(/[—–−‒―]/g, '-'));
let titulo = null;
if (!dryRun) {
	if (!values.titulo) fail('Falta --titulo "[Improvement] - ...".');
	titulo = normalizarTitulo(values.titulo);
	if (!PATRON.test(titulo)) fail(`Título inválido para validate-pr-title: "${titulo}"\nDebe ser [Feature|Improvement|Fix] - <texto> con solo letras sin tilde, números, espacios, "-", "." y "_".`);
	if (!values['cuerpo-archivo'] || !existsSync(values['cuerpo-archivo'])) fail('Falta --cuerpo-archivo <archivo .md> con el comentario del PR.');
	if (!readFileSync(values['cuerpo-archivo'], 'utf8').trim()) fail('El comentario del PR está vacío.');
} else if (values.titulo) {
	const t = normalizarTitulo(values.titulo);
	console.log(`Título: "${t}" → ${PATRON.test(t) ? 'válido' : 'INVÁLIDO para validate-pr-title'}`);
}

// ---------- git / gh ----------
const git = (args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
const existeRef = (ref) => spawnSync('git', ['-C', repo, 'rev-parse', '--verify', '--quiet', ref], { stdio: 'ignore' }).status === 0;
const gh = (args) => {
	const r = spawnSync('gh', args, { cwd: repo, encoding: 'utf8' });
	if (r.error) fail('No se encontró gh (GitHub CLI). Instálalo y haz gh auth login.');
	if (r.status !== 0) fail(`gh ${args.slice(0, 2).join(' ')} falló:\n${r.stderr || r.stdout}`);
	return r.stdout.trim();
};
const url = git(['remote', 'get-url', remoto]);
const slug = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1];
if (!slug) fail(`El remoto ${remoto} no parece de GitHub: ${url}`);

if (!values['sin-fetch']) {
	try { git(['fetch', remoto, '--prune']); } catch (e) { fail(`No se pudo hacer fetch: ${e.stderr || e.message}`); }
}

// ---------- plan ----------
const plan = envs.map((env) => {
	const base = bucket.ramas[env];
	const head = ramaDev ?? `${proyecto.prefijoRama}_${base}`;
	const baseRef = `${remoto}/${base}`;
	const remota = `${remoto}/${head}`;
	if (!existeRef(`refs/remotes/${baseRef}`)) fail(`No existe ${baseRef}.`);
	const local = existeRef(`refs/heads/${head}`);
	const hayRemota = existeRef(`refs/remotes/${remota}`);
	if (!local && !hayRemota) return { env, base, head, estado: 'no-existe' };
	const ref = local ? head : remota;
	const commits = git(['log', '--oneline', '--no-merges', `${baseRef}..${ref}`]).split('\n').filter(Boolean);
	const archivos = git(['diff', '--name-status', `${baseRef}...${ref}`]).split('\n').filter(Boolean);
	const porSubir = local ? (hayRemota ? Number(git(['rev-list', '--count', `${remota}..${head}`])) : -1) : 0;
	const atrasada = local && hayRemota ? Number(git(['rev-list', '--count', `${head}..${remota}`])) : 0;
	const prs = JSON.parse(gh(['pr', 'list', '--repo', slug, '--head', head, '--base', base, '--state', 'open', '--json', 'number,url,title']) || '[]');
	return { env, base, head, local, hayRemota, commits, archivos, porSubir, atrasada, pr: prs[0] ?? null, estado: archivos.length ? 'listo' : 'sin-cambios' };
});

for (const p of plan) {
	console.log(`\n[${p.env}] ${p.head} → ${p.base}`);
	if (p.estado === 'no-existe') { console.log('  No existe la rama (ni local ni remota): primero /entregar-dev.'); continue; }
	if (p.estado === 'sin-cambios') { console.log(`  Sin diferencias con ${remoto}/${p.base}: no hace falta PR.`); continue; }
	console.log(`  Subida: ${p.porSubir === -1 ? 'NO (rama solo local)' : p.porSubir ? `faltan ${p.porSubir} commit(s) por subir` : 'al día'}`);
	if (p.atrasada) console.log(`  Aviso: ${remoto}/${p.head} tiene ${p.atrasada} commit(s) que tu copia local no tiene (haz pull antes).`);
	console.log(`  PR abierto: ${p.pr ? `#${p.pr.number} ${p.pr.title} ${p.pr.url} (se actualizan título y comentario)` : 'no (se crea)'}`);
	console.log(`  Commits (${p.commits.length}):`);
	for (const c of p.commits.slice(0, 15)) console.log(`    ${c}`);
	if (p.commits.length > 15) console.log(`    … ${p.commits.length - 15} más`);
	console.log(`  Archivos (${p.archivos.length}):`);
	for (const a of p.archivos.slice(0, 40)) console.log(`    ${a}`);
	if (p.archivos.length > 40) console.log(`    … ${p.archivos.length - 40} más`);
}

const listos = plan.filter((p) => p.estado === 'listo');
if (dryRun) {
	console.log(`\nDRY-RUN: ${listos.length} PR por crear/actualizar en ${slug}. No se subió ni creó nada.`);
	process.exit(0);
}
if (!listos.length) fail('\nNo hay ramas con cambios para PR.');
const atrasadas = listos.filter((p) => p.atrasada);
if (atrasadas.length) fail(`\nRamas con commits remotos que no tienes en local: ${atrasadas.map((p) => p.head).join(', ')}. Haz pull antes.`);
const sinSubir = listos.filter((p) => p.porSubir !== 0);
if (sinSubir.length && !values.push) fail(`\nFalta subir: ${sinSubir.map((p) => p.head).join(', ')}. Vuelve a correr con --push.`);

// ---------- push + PR ----------
console.log('');
const resultado = [];
for (const p of listos) {
	if (p.porSubir !== 0) {
		git(['push', '--quiet', '-u', remoto, `${p.head}:${p.head}`]);
		console.log(`push ${p.head}`);
	}
	if (p.pr) {
		gh(['pr', 'edit', String(p.pr.number), '--repo', slug, '--title', titulo, '--body-file', values['cuerpo-archivo']]);
		resultado.push({ ...p, url: p.pr.url, accion: 'actualizado' });
	} else {
		const out = gh(['pr', 'create', '--repo', slug, '--base', p.base, '--head', p.head, '--title', titulo, '--body-file', values['cuerpo-archivo']]);
		resultado.push({ ...p, url: out.split('\n').pop(), accion: 'creado' });
	}
}
console.log('\nPR:');
for (const r of resultado) console.log(`  [${r.env}] ${r.head} → ${r.base}  ${r.accion}  ${r.url}`);
console.log('\nNo se hizo merge. Al integrar cada PR, el workflow Publish despliega ese ambiente a S3.');

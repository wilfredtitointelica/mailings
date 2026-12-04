// Sincroniza un mailing entregado (2_entrega/) con el repo Intelica.Bucket, en cada ambiente.
// Cada ambiente es una rama del bucket (ambientes.json → bucket.ramas: dev→development, qa→qa, prd→main).
// Se trabaja en la rama del módulo <prefijoRama>_<rama> (ej. security_development), que se crea desde
// origin/<rama> si no existe. Se hace commit local, sin push: los PR los abre el usuario.
//
// Por ambiente e idioma:
//   - mailing → <carpetaBucket>/template/email/<idioma>/<nombre>.html con la URL de imágenes del ambiente
//       · no existe en la rama (1ª entrega)  → copia de 2_entrega
//       · existe (2ª entrega en adelante)    → merge de 3 vías (git merge-file):
//            base   = 2_entrega/.base/<env>/<idioma>/<nombre>.html (lo último que se copió a ese ambiente)
//            dev    = archivo actual de la rama (verdad absoluta: variables, links, ajustes del dev)
//            figma  = 2_entrega/<idioma>/<nombre>.html (entrega nueva)
//         Las URLs de imágenes y los saltos de línea se normalizan antes de fusionar.
//         Si hay conflictos, se escriben en 2_entrega/.conflictos/<env>/<idioma>/<nombre>.html, no se toca el
//         bucket y sale con código 2. Al resolverlos, volver a correr con --resueltos.
//   - imágenes referenciadas → Public/img/<carpetaImagenes> (nunca se borra nada)
// Al terminar bien, 2_entrega/.base/<env>/ queda igual a la entrega copiada.
//
// Uso: node scripts/bucket.mjs --proyecto <p> --nombre <mailing> [--idioma en,es] [--env dev,qa,prd]
//                              [--dry-run] [--resueltos] [--sin-fetch] [--prefijo <rama>]
//                              [--rama <rama-del-dev> --env <un ambiente>]   ← escribe solo en la rama del dev
//                              [--reemplazar-imagenes a.png,b.png|*]
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { resolverProyecto, root, validarBucket } from './proyecto.mjs';
import { basesDe, cargarAmbientes, imagenesDe, langDe, noValidas, reemplazarImagenes, regexImagenes, tieneRelativas, variablesDe } from './imagenes.mjs';

const fail = (msg, code = 1) => {
	console.error(msg);
	process.exit(code);
};

const { values } = parseArgs({
	options: {
		proyecto: { type: 'string' },
		nombre: { type: 'string' },
		idioma: { type: 'string' },
		env: { type: 'string' },
		'dry-run': { type: 'boolean', default: false },
		resueltos: { type: 'boolean', default: false },
		'sin-fetch': { type: 'boolean', default: false },
		prefijo: { type: 'string' },
		rama: { type: 'string' },
		'reemplazar-imagenes': { type: 'string' },
	},
});
if (!values.nombre) fail('Uso: node scripts/bucket.mjs --proyecto <p> --nombre <mailing> [--idioma en,es] [--env dev,qa,prd] [--dry-run] [--resueltos] [--sin-fetch]');
const dryRun = values['dry-run'];

// ---------- configuración ----------
const { dir, carpeta, config: proyectoRaw } = resolverProyecto(values.proyecto, fail);
const proyecto = validarBucket(carpeta, { ...proyectoRaw, ...(values.prefijo ? { prefijoRama: values.prefijo } : {}) }, fail);
const config = cargarAmbientes(fail);
const { ambientes, idiomas } = config;
const bucket = config.bucket;
if (!bucket?.ramas) fail('ambientes.json: falta "bucket" con "repo" y "ramas" (dev/qa/prd → development/qa/main).');
const remoto = bucket.remoto ?? 'origin';
const carpetaImgBucket = `${(bucket.carpetaImagenes ?? 'Public/img/').replace(/\/?$/, '/')}${proyecto.carpetaImagenes}`;
const repo = resolve(root, process.env.MAILINGS_BUCKET_REPO ?? bucket.repo);
if (!existsSync(join(repo, '.git'))) fail(`No se encontró el repo del bucket en ${repo}. Ajusta "bucket.repo" en ambientes.json o la variable MAILINGS_BUCKET_REPO.`);

const bases = basesDe(ambientes, proyecto.carpetaImagenes);
const imgPath = regexImagenes(ambientes, bases);
const MARCA = '__MAILINGS_IMG__/';

const envs = values.env ? values.env.split(',').map((e) => e.trim()) : Object.keys(bucket.ramas);
for (const env of envs) {
	if (!ambientes[env]) fail(`Ambiente "${env}" no está en ambientes.json (${Object.keys(ambientes).join(', ')}).`);
	if (!bucket.ramas[env]) fail(`Ambiente "${env}" no tiene rama en ambientes.json → bucket.ramas.`);
}
// --rama: rama del dev (ej. SCDK-2047). Va a un solo ambiente, que define las URLs de imágenes y la base del merge.
const ramaDev = values.rama?.trim() || null;
if (ramaDev) {
	if (!values.env || envs.length !== 1) fail(`Con --rama ${ramaDev} indica un solo ambiente con --env (dev, qa o prd): define las URLs de imágenes de esa rama.`);
	if (values.prefijo) fail('--rama y --prefijo no se combinan: --rama ya es la rama donde se escribe.');
	if (Object.values(bucket.ramas).includes(ramaDev)) fail(`--rama ${ramaDev} es una rama de ambiente: no se escribe directo en ella. Omite --rama para usar ${proyecto.prefijoRama}_${ramaDev}.`);
}
const pedidos = values.idioma ? values.idioma.split(',').map((i) => i.trim()) : idiomas;
for (const i of pedidos) if (!idiomas.includes(i)) fail(`"${i}" no es un idioma de ambientes.json (${idiomas.join(', ')}).`);

const nombreBucket = proyecto.nombresBucket[values.nombre] ?? values.nombre;
const rutaBucket = (idioma) => `${proyecto.carpetaBucket}/template/email/${idioma}/${nombreBucket}.html`;
const rutaBase = (env, idioma) => join(dir, '2_entrega', '.base', env, idioma, `${values.nombre}.html`);
const rutaConflicto = (env, idioma) => join(dir, '2_entrega', '.conflictos', env, idioma, `${values.nombre}.html`);
const rutaFigmaConflicto = (env, idioma) => join(dir, '2_entrega', '.conflictos', env, idioma, `${values.nombre}.figma.html`);

// ---------- git ----------
const git = (args, opts = {}) => execFileSync('git', ['-C', opts.cwd ?? repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
const gitOk = (args) => spawnSync('git', ['-C', repo, ...args], { stdio: 'ignore' }).status === 0;
const mostrar = (ref, path) => {
	const r = spawnSync('git', ['-C', repo, 'show', `${ref}:${path}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
	return r.status === 0 ? r.stdout : null;
};
const existeRef = (ref) => gitOk(['rev-parse', '--verify', '--quiet', ref]);
const hashRef = (ref, path) => {
	const r = spawnSync('git', ['-C', repo, 'rev-parse', '--verify', '--quiet', `${ref}:${path}`], { encoding: 'utf8' });
	return r.status === 0 ? r.stdout.trim() : null;
};
const hashLocal = (file) => git(['hash-object', '--no-filters', file]);

// Registro de imágenes por ambiente: { archivo: hash de img/<archivo> en la última sincronización }
const rutaRegistro = (env) => join(dir, '2_entrega', '.base', env, 'imagenes.json');
const leerRegistro = (env) => (existsSync(rutaRegistro(env)) ? JSON.parse(readFileSync(rutaRegistro(env), 'utf8')) : {});
const forzadas = new Set((values['reemplazar-imagenes'] ?? '').split(',').map((s) => s.trim()).filter(Boolean));

if (!values['sin-fetch']) {
	console.log(`git fetch ${remoto} (${relative(root, repo) || repo})…`);
	try { git(['fetch', remoto, '--prune']); } catch (e) { fail(`No se pudo hacer fetch del bucket: ${e.stderr || e.message}`); }
}

// ---------- normalización ----------
const lf = (s) => s.replace(/\r\n/g, '\n');
const normalizar = (html) => reemplazarImagenes(lf(html), imgPath, MARCA);
const conEol = (s, crlf) => (crlf ? s.replace(/\r?\n/g, '\r\n') : s);
const tieneMarcas = (s) => /^(<{7}|>{7})( |$)/m.test(s);
// El dev suele reformatear (indentación, espacios al final): se compara y fusiona sin espacios de borde por línea
const plano = (s) => s.split('\n').map((l) => l.trim()).join('\n');
// Devuelve la indentación a un texto plano: la de la línea igual en el dev (en orden) o, si no, en Figma
function reindentar(texto, ...fuentes) {
	const mapas = fuentes.map((src) => {
		const m = new Map();
		for (const l of src.split('\n')) {
			const t = l.trim();
			if (!m.has(t)) m.set(t, []);
			m.get(t).push(l.slice(0, l.length - l.trimStart().length));
		}
		return m;
	});
	let previa = '';
	return texto.split('\n').map((t) => {
		if (!t || /^(<{7}|={7}|>{7}|\|{7})/.test(t)) return t;
		for (const m of mapas) {
			const q = m.get(t);
			if (q?.length) { previa = q.shift(); return previa + t; }
		}
		return previa + t;
	}).join('\n');
}

function mergeFile(dev, base, figma) {
	const tmp = mkdtempSync(join(tmpdir(), 'mailings-merge-'));
	try {
		const [fd, fb, ff] = ['dev.html', 'base.html', 'figma.html'].map((n) => join(tmp, n));
		writeFileSync(fd, dev);
		writeFileSync(fb, base);
		writeFileSync(ff, figma);
		const r = spawnSync('git', ['merge-file', '-p', '-L', 'dev (bucket)', '-L', 'base (entrega anterior)', '-L', 'figma (entrega nueva)', fd, fb, ff], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
		if (r.status < 0 || r.status > 127 || r.error) throw new Error(r.stderr || r.error?.message || `git merge-file salió con ${r.status}`);
		return { texto: r.stdout, conflictos: r.status };
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// ---------- entrega nueva ----------
const entregas = Object.fromEntries(pedidos.map((idioma) => {
	const f = join(dir, '2_entrega', idioma, `${values.nombre}.html`);
	if (!existsSync(f)) fail(`No existe ${relative(root, f)}. Corre primero: npm run mail:entregar -- --proyecto ${proyecto.nombre} --nombre ${values.nombre}`);
	const html = readFileSync(f, 'utf8');
	const files = imagenesDe(html, imgPath);
	const malas = noValidas(files);
	if (malas.length) fail(`[${relative(root, f)}] Imágenes que no son .png/.jpg:\n  ${malas.join('\n  ')}`);
	const sinArchivo = files.filter((x) => !existsSync(join(dir, 'img', x)));
	if (sinArchivo.length) fail(`[${relative(root, f)}] Faltan en ${carpeta}/img/:\n  ${sinArchivo.join('\n  ')}`);
	return [idioma, { html, norm: normalizar(html), crlf: html.includes('\r\n') }];
}));

// ---------- plan por ambiente ----------
const plan = envs.map((env) => {
	const rama = bucket.ramas[env];
	const avisos = [];
	// Con --rama se trabaja en la rama del dev: su "upstream" es su propia rama remota (lo que el dev ya subió),
	// nunca se le mezcla development/qa/main. Sin --rama: rama del módulo <prefijo>_<rama> contra <remoto>/<rama>.
	const local = ramaDev ?? `${proyecto.prefijoRama}_${rama}`;
	let upstream = `${remoto}/${ramaDev ?? rama}`;
	if (!existeRef(`refs/remotes/${upstream}`)) {
		if (!ramaDev) fail(`No existe ${upstream} en el bucket.`);
		if (!existeRef(`refs/heads/${ramaDev}`)) fail(`No existe la rama ${ramaDev} en el bucket (ni local ni en ${remoto}). Revisa el nombre o haz fetch.`);
		upstream = null; // rama del dev solo local
	}
	if (ramaDev && existeRef(`refs/remotes/${remoto}/${rama}`)) {
		const r = spawnSync('git', ['-C', repo, 'rev-list', '--count', `${upstream ?? ramaDev}..${remoto}/${rama}`], { encoding: 'utf8' });
		const detras = Number(r.stdout?.trim() || 0);
		if (detras) avisos.push(`La rama del dev ${ramaDev} está ${detras} commit(s) detrás de ${remoto}/${rama}; no se le mezcla nada (lo decide el dev).`);
	}
	const existente = existeRef(`refs/heads/${local}`) ? local : existeRef(`refs/remotes/${remoto}/${local}`) ? `${remoto}/${local}` : null;
	const esAncestro = (a, b) => gitOk(['merge-base', '--is-ancestor', a, b]);
	// origen: de dónde se crea la rama local si no existe · integrar: null | 'ff' | 'merge' (de upstream en la rama)
	let lectura = upstream ?? local;
	let origen = existente ?? upstream;
	let integrar = null;
	if (existente && upstream && existente !== upstream) {
		const adelante = Number(git(['rev-list', '--count', `${upstream}..${existente}`]));
		const detras = Number(git(['rev-list', '--count', `${existente}..${upstream}`]));
		if (detras === 0) {
			lectura = existente;
			if (adelante) avisos.push(`${existente} tiene ${adelante} commit(s) que aún no están en ${upstream} (PR pendiente); se trabaja sobre ella.`);
		} else if (esAncestro(existente, upstream)) {
			integrar = 'ff';
			avisos.push(`${existente} estaba ${detras} commit(s) detrás de ${upstream}: se avanza (fast-forward).`);
		} else {
			// Divergió (lo normal tras un PR con merge/squash): se simula el merge de upstream sin tocar nada
			const r = spawnSync('git', ['-C', repo, 'merge-tree', '--write-tree', upstream, existente], { encoding: 'utf8' });
			if (r.status !== 0) {
				const archivos = [...new Set([...r.stdout.matchAll(/^CONFLICT \([^)]*\): .*? in (.+)$/gm)].map((x) => x[1]))];
				fail(`La rama ${existente} (${adelante} commits propios, ${detras} detrás) tiene conflictos con ${upstream} en:\n  ${archivos.join('\n  ')}\n` +
					(ramaDev
						? `Tu copia local de ${ramaDev} divergió de la del dev en ${upstream}: actualízala a mano (git pull) antes.`
						: `Opciones: resolver a mano el merge de ${upstream} en ${local}, o usar otra rama de trabajo con --prefijo <nombre> ` +
							`(ej. --prefijo ${proyecto.prefijoRama}-mailing → ${proyecto.prefijoRama}-mailing_${rama}).`));
			}
			lectura = r.stdout.split('\n')[0].trim();
			integrar = 'merge';
			avisos.push(`${existente} divergió de ${upstream} (${adelante} propios, ${detras} faltantes): se hará merge de ${upstream} en la rama antes de escribir.`);
		}
	}
	const accion = !existeRef(`refs/heads/${local}`) ? 'crear' : integrar ?? 'usar';

	const mailings = pedidos.map((idioma) => {
		const entrega = entregas[idioma];
		const path = rutaBucket(idioma);
		const devRaw = mostrar(lectura, path);
		const basePath = rutaBase(env, idioma);
		const baseRaw = existsSync(basePath) ? readFileSync(basePath, 'utf8') : null;
		const confPath = rutaConflicto(env, idioma);
		const m = { idioma, path, crlf: devRaw ? devRaw.includes('\r\n') : entrega.crlf };

		if (values.resueltos && existsSync(confPath)) {
			const r = readFileSync(confPath, 'utf8');
			if (tieneMarcas(r)) fail(`${relative(root, confPath)} todavía tiene marcas de conflicto (<<<<<<< / >>>>>>>).`);
			return { ...m, estado: 'resuelto', norm: normalizar(r) };
		}
		if (devRaw === null) {
			// Posibles equivalentes con otro nombre (ej. reset-password vs security-reset-password)
			const listado = spawnSync('git', ['-C', repo, 'ls-tree', '--name-only', `${lectura}:${dirname(path)}`], { encoding: 'utf8' }).stdout ?? '';
			const sinPrefijo = nombreBucket.replace(/^[^-]+-/, '').toLowerCase();
			const parecidos = listado.split('\n').filter(Boolean).map((n) => n.replace(/\.html$/, ''))
				.filter((n) => n.toLowerCase() !== nombreBucket.toLowerCase() && (n.toLowerCase() === sinPrefijo || n.toLowerCase().replace(/^[^-]+-/, '') === sinPrefijo));
			if (parecidos.length) avisos.push(`[${idioma}] ${path} no existe, pero hay parecidos: ${parecidos.map((p) => `${p}.html`).join(', ')}. Si es el mismo mailing, agrega en proyecto.json → "nombresBucket": { "${values.nombre}": "${parecidos[0]}" }.`);
			return { ...m, estado: 'nuevo', norm: entrega.norm };
		}
		const dev = normalizar(devRaw);
		const [pDev, pFigma] = [plano(dev), plano(entrega.norm)];
		if (pDev === pFigma) return { ...m, estado: 'igual', norm: dev, devRaw };
		if (baseRaw === null) return { ...m, estado: 'sin-base', norm: dev, devRaw, conflicto: dev };
		const pBase = plano(normalizar(baseRaw));
		if (pBase === pFigma) return { ...m, estado: 'solo-dev', norm: dev, devRaw };
		if (pBase === pDev) return { ...m, estado: 'figma', norm: entrega.norm, devRaw };
		const { texto, conflictos } = mergeFile(pDev, pBase, pFigma);
		const fusion = reindentar(texto, dev, entrega.norm);
		if (conflictos > 0) return { ...m, estado: 'conflicto', conflictos, norm: null, devRaw, conflicto: fusion };
		return { ...m, estado: 'fusionado', norm: fusion, devRaw };
	});

	// HTML final con la URL del ambiente + validaciones
	for (const m of mailings) {
		if (m.norm === null || m.estado === 'sin-base') continue;
		m.final = conEol(m.norm.split(MARCA).join(bases[env]), m.crlf);
		m.cambia = m.devRaw === undefined || m.final !== m.devRaw;
		const files = imagenesDe(m.final, imgPath);
		m.imagenes = files;
		const malas = noValidas(files);
		if (malas.length) fail(`[${env}/${m.idioma}] Imágenes que no son .png/.jpg:\n  ${malas.join('\n  ')}`);
		if (tieneRelativas(m.final)) fail(`[${env}/${m.idioma}] Quedaron rutas relativas img/.`);
		for (const [otro, url] of Object.entries(ambientes)) {
			if (otro !== env && m.final.includes(url)) fail(`[${env}/${m.idioma}] Quedó una URL de ${otro}: ${url}`);
		}
		const lang = langDe(m.final);
		if (lang && lang.toLowerCase() !== m.idioma) avisos.push(`[${m.idioma}] lang="${lang}" no coincide con la carpeta ${m.idioma}/.`);
		const sinArchivo = files.filter((x) => !existsSync(join(dir, 'img', x)));
		if (sinArchivo.length) avisos.push(`[${m.idioma}] Imágenes que usa el HTML y no están en ${carpeta}/img/ (se asume que ya están en el bucket): ${sinArchivo.join(', ')}`);
		m.variables = variablesDe(m.final);
	}

	// Imágenes: 3 vías con hashes de blob (local actual, bucket actual, local en la última sincronización)
	const registro = leerRegistro(env);
	const imagenes = [...new Set(mailings.flatMap((m) => m.imagenes ?? []))].filter((f) => existsSync(join(dir, 'img', f))).map((file) => {
		const local = hashLocal(join(dir, 'img', file));
		const enBucket = hashRef(lectura, `${carpetaImgBucket}${file}`);
		const anterior = registro[file];
		let estado;
		if (!enBucket) estado = 'nueva';
		else if (enBucket === local) estado = 'igual';
		else if (forzadas.has(file) || forzadas.has('*')) estado = 'reemplazar';
		else if (anterior === enBucket) estado = 'reemplazar'; // solo cambió la nuestra
		else if (anterior === local) estado = 'conservar'; // solo cambió la del bucket
		else estado = 'distinta'; // cambió en ambos lados o no hay registro: se conserva la del bucket
		return { file, local, estado };
	});
	return { env, rama, local, lectura, origen, integrar, accion, upstream, mailings, imagenes, avisos };
});

// ---------- reporte ----------
const ETIQUETA = {
	nuevo: 'nuevo (1ª entrega: copia de 2_entrega)',
	igual: 'igual a la entrega (solo URLs del ambiente)',
	'solo-dev': 'sin cambios de Figma (se conserva el del dev, solo URLs)',
	figma: 'el dev no lo tocó (se aplica la entrega nueva)',
	fusionado: 'fusionado (dev + Figma, sin conflictos)',
	conflicto: 'CONFLICTO',
	'sin-base': 'SIN BASE (existe en el bucket pero no hay .base: fusión manual)',
	resuelto: 'conflicto resuelto (de .conflictos/)',
};
console.log(`\nProyecto ${carpeta} · mailing ${values.nombre}${nombreBucket !== values.nombre ? ` (en el bucket: ${nombreBucket})` : ''}${dryRun ? ' · DRY-RUN' : ''}`);
for (const p of plan) {
	const accion = [
		ramaDev ? 'rama del dev' : null,
		p.accion === 'crear' ? `se crea desde ${p.origen}` : 'existente',
		p.integrar === 'ff' ? `fast-forward a ${p.upstream}` : p.integrar === 'merge' ? `merge de ${p.upstream}` : null,
	].filter(Boolean).join(' + ');
	console.log(`\n[${p.env}] rama ${p.local} (${accion}) → URL ${bases[p.env]}`);
	for (const m of p.mailings) {
		const extra = m.estado === 'conflicto' ? ` (${m.conflictos} bloque(s))` : m.final && !m.cambia ? ' · sin cambios en el archivo' : '';
		console.log(`  ${m.idioma}  ${m.path}  →  ${ETIQUETA[m.estado]}${extra}`);
	}
	const IMG = { nueva: 'nuevas', reemplazar: 'se reemplazan', igual: 'iguales', conservar: 'se conserva la del bucket (cambió solo allá)', distinta: 'DISTINTAS: se conserva la del bucket' };
	for (const [estado, txt] of Object.entries(IMG)) {
		const lista = p.imagenes.filter((i) => i.estado === estado).map((i) => i.file);
		if (lista.length) console.log(`  imágenes ${txt}: ${estado === 'igual' ? lista.length : lista.join(', ')}`);
	}
	if (p.imagenes.some((i) => i.estado === 'distinta')) console.log(`  Aviso: hay imágenes distintas entre ${carpeta}/img/ y el bucket. Para usar la local: --reemplazar-imagenes <a.png,b.png> (o "*").`);
	for (const a of p.avisos) console.log(`  Aviso: ${a}`);
	// Variables EN vs ES
	const conVars = p.mailings.filter((m) => m.variables);
	for (const m of conVars) console.log(`  variables ${m.idioma}: ${m.variables.length ? m.variables.join(' ') : '(ninguna)'}`);
	if (conVars.length === 2) {
		const [a, b] = conVars;
		const soloA = a.variables.filter((v) => !b.variables.includes(v));
		const soloB = b.variables.filter((v) => !a.variables.includes(v));
		if (soloA.length || soloB.length) console.log(`  Aviso: variables distintas entre idiomas. Solo ${a.idioma}: ${soloA.join(' ') || '—'} · Solo ${b.idioma}: ${soloB.join(' ') || '—'}`);
	}
}

const pendientes = plan.flatMap((p) => p.mailings.filter((m) => m.estado === 'conflicto' || m.estado === 'sin-base').map((m) => ({ ...m, env: p.env })));
if (pendientes.length) {
	if (dryRun) {
		console.log(`\n${pendientes.length} mailing(s) necesitan resolución manual; al correr sin --dry-run se escriben en ${carpeta}/2_entrega/.conflictos/.`);
		process.exit(0);
	}
	console.log('\nConflictos: no se tocó el bucket. Archivos a resolver (las imágenes van como ' + MARCA + '<archivo>, no cambiarlas):');
	for (const m of pendientes) {
		const f = rutaConflicto(m.env, m.idioma);
		mkdirSync(dirname(f), { recursive: true });
		writeFileSync(f, m.conflicto);
		console.log(`  ${relative(root, f)}${m.estado === 'sin-base' ? '  (versión del dev; aplicar a mano los cambios de Figma)' : ''}`);
		if (m.estado === 'sin-base') {
			writeFileSync(rutaFigmaConflicto(m.env, m.idioma), entregas[m.idioma].norm);
			console.log(`  ${relative(root, rutaFigmaConflicto(m.env, m.idioma))}  (entrega nueva, referencia)`);
		}
	}
	console.log(`\nRegla: se conserva lo del dev (variables, href, condicionales, atributos agregados) y se aplica lo de Figma (textos, imágenes, estilos).`);
	console.log(`Luego: npm run mail:bucket -- --proyecto ${proyecto.nombre} --nombre ${values.nombre}${values.env ? ` --env ${values.env}` : ''}${values.idioma ? ` --idioma ${values.idioma}` : ''} --resueltos --sin-fetch`);
	process.exit(2);
}

if (dryRun) {
	console.log('\nDRY-RUN: no se escribió nada.');
	process.exit(0);
}

// ---------- escritura por ambiente ----------
function worktreeDe(rama) {
	const lista = git(['worktree', 'list', '--porcelain']).split(/\n\n+/);
	for (const bloque of lista) {
		const path = bloque.match(/^worktree (.+)$/m)?.[1];
		if (bloque.includes(`branch refs/heads/${rama}`)) return path;
	}
	return null;
}

const resumen = [];
for (const p of plan) {
	const copiar = p.imagenes.filter((i) => i.estado === 'nueva' || i.estado === 'reemplazar');
	const paths = [...p.mailings.map((m) => m.path), ...copiar.map((i) => `${carpetaImgBucket}${i.file}`)];

	if (!existeRef(`refs/heads/${p.local}`)) {
		git(['branch', '--no-track', p.local, p.origen]);
		console.log(`\nRama creada: ${p.local} desde ${p.origen}`);
	}
	let wt = worktreeDe(p.local);

	let temporal = false;
	if (wt) {
		const sucio = git(['status', '--porcelain', '--', ...paths], { cwd: wt });
		if (sucio) fail(`La rama ${p.local} está abierta en ${wt} con cambios sin commit en archivos que se van a escribir:\n${sucio}`);
	} else {
		wt = mkdtempSync(join(tmpdir(), `mailings-bucket-${p.local}-`));
		rmSync(wt, { recursive: true, force: true });
		git(['worktree', 'add', '--quiet', wt, p.local]);
		temporal = true;
	}

	try {
		if (p.integrar) {
			git(['merge', p.integrar === 'ff' ? '--ff-only' : '--no-edit', '--quiet', p.upstream], { cwd: wt });
			console.log(`Rama ${p.local}: ${p.integrar === 'ff' ? 'fast-forward' : 'merge'} de ${p.upstream}`);
		}
		for (const m of p.mailings) {
			const f = join(wt, m.path);
			mkdirSync(dirname(f), { recursive: true });
			writeFileSync(f, m.final);
		}
		for (const { file } of copiar) {
			const dst = join(wt, carpetaImgBucket, file);
			mkdirSync(dirname(dst), { recursive: true });
			copyFileSync(join(dir, 'img', file), dst);
		}
		git(['add', '--', ...paths], { cwd: wt });
		const hayCambios = spawnSync('git', ['-C', wt, 'diff', '--cached', '--quiet', '--', ...paths]).status !== 0;
		let commit = null;
		if (hayCambios) {
			git(['commit', '--quiet', '-m', `[Improvement] - IA update mailing ${proyecto.prefijoRama} ${nombreBucket}`, '--', ...paths], { cwd: wt });
			commit = git(['rev-parse', '--short', 'HEAD'], { cwd: wt });
		}
		resumen.push({ ...p, commit });
	} finally {
		if (temporal) git(['worktree', 'remove', '--force', wt]);
	}

	// La base de este ambiente pasa a ser la entrega copiada
	for (const m of p.mailings) {
		const b = rutaBase(p.env, m.idioma);
		mkdirSync(dirname(b), { recursive: true });
		writeFileSync(b, entregas[m.idioma].html);
		rmSync(rutaConflicto(p.env, m.idioma), { force: true });
		rmSync(rutaFigmaConflicto(p.env, m.idioma), { force: true });
	}
	const registro = leerRegistro(p.env);
	for (const i of p.imagenes) registro[i.file] = i.local;
	mkdirSync(dirname(rutaRegistro(p.env)), { recursive: true });
	writeFileSync(rutaRegistro(p.env), `${JSON.stringify(Object.fromEntries(Object.entries(registro).sort()), null, '\t')}\n`);
}

console.log('\nResultado:');
for (const r of resumen) {
	const cuenta = (e) => r.imagenes.filter((i) => i.estado === e).length;
	console.log(`  [${r.env}] ${r.local}: ${r.commit ? `commit ${r.commit}` : 'sin cambios (nada que commitear)'}`);
	console.log(`         imágenes en ${carpetaImgBucket}: ${cuenta('nueva')} nuevas, ${cuenta('reemplazar')} reemplazadas, ${cuenta('igual')} iguales, ${cuenta('conservar') + cuenta('distinta')} conservadas del bucket`);
}
const conCommit = resumen.filter((r) => r.commit).map((r) => r.local);
console.log(ramaDev
	? `\nNo se hizo push. La rama ${ramaDev} es del dev: avísale o súbela con git -C "${repo}" push ${remoto} ${ramaDev}.`
	: `\nNo se hizo push. Siguiente paso: /crear-pr (push de ${conCommit.join(', ') || 'las ramas'} y PR hacia ${resumen.map((r) => r.rama).join(', ')}).`);

// Entrega: copia la maqueta de un mailing a 2_entrega/ cambiando las rutas de imágenes por la URL absoluta del
// ambiente "entrega" de ambientes.json (hoy PRD) más la subcarpeta del proyecto (proyecto.json → carpetaImagenes).
//   1_maqueta/<idioma>/<nombre>-local.html  →  2_entrega/<idioma>/<nombre>.html
// Todas las imágenes deben ser .png o .jpg de <proyecto>/img/ (Outlook de escritorio no muestra .webp).
// La copia al repo Intelica.Bucket por ambiente la hace scripts/bucket.mjs.
// Uso: node scripts/rutas.mjs --proyecto <nombre> --nombre <mailing> [--idioma en,es]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { resolverProyecto, root } from './proyecto.mjs';
import { basesDe, cargarAmbientes, imagenesDe, langDe, noValidas, reemplazarImagenes, regexImagenes, tieneRelativas } from './imagenes.mjs';

const fail = (msg) => {
	console.error(msg);
	process.exit(1);
};

const { values } = parseArgs({
	options: {
		proyecto: { type: 'string' },
		nombre: { type: 'string' },
		idioma: { type: 'string' },
		modo: { type: 'string' }, // compatibilidad: solo "entrega"
	},
});

if (values.modo && values.modo !== 'entrega') fail('El modo "publicar" ya no existe: la copia al bucket por ambiente la hace "npm run mail:bucket".');
if (!values.nombre) fail('Uso: node scripts/rutas.mjs --proyecto <nombre> --nombre <mailing> [--idioma en,es]');
const { dir, carpeta, config: proyecto } = resolverProyecto(values.proyecto, fail);

const config = cargarAmbientes(fail);
const { ambientes, idiomas } = config;
const env = config.entrega;
if (!ambientes[env]) fail(`El ambiente de entrega "${env}" no está en ambientes.json.`);
const bases = basesDe(ambientes, proyecto.carpetaImagenes);
const imgPath = regexImagenes(ambientes, bases);

const pedidos = values.idioma ? values.idioma.split(',').map((i) => i.trim()) : idiomas;
for (const idioma of pedidos) if (!idiomas.includes(idioma)) fail(`"${idioma}" no es un idioma de ambientes.json (${idiomas.join(', ')}).`);
const inputs = pedidos.map((idioma) => join(dir, '1_maqueta', idioma, `${values.nombre}-local.html`));
const faltan = inputs.filter((f) => !existsSync(f));
if (faltan.length) fail(`No existen:\n  ${faltan.map((f) => relative(root, f)).join('\n  ')}`);

const images = new Set();
const otros = new Set();

// Valida todo antes de escribir
const trabajos = inputs.map((input) => {
	const rel = relative(root, input);
	const idioma = basename(dirname(input));
	const html = readFileSync(input, 'utf8');
	const files = imagenesDe(html, imgPath);
	const malas = noValidas(files);
	if (malas.length) fail(`[${rel}] Todas las imágenes deben ser .png o .jpg (Outlook de escritorio no muestra .webp):\n  ${malas.join('\n  ')}`);
	const sinArchivo = files.filter((f) => !existsSync(join(dir, 'img', f)));
	if (sinArchivo.length) fail(`[${rel}] Faltan en ${carpeta}/img/:\n  ${sinArchivo.join('\n  ')}`);
	files.forEach((f) => images.add(f));

	const lang = langDe(html);
	if (lang && lang.toLowerCase() !== idioma) console.warn(`Aviso: ${rel} tiene lang="${lang}" pero está en la carpeta ${idioma}/`);

	for (const url of html.matchAll(/\bsrc\s*=\s*["'](https?:\/\/[^"']+)/g)) {
		if (!Object.values(bases).some((base) => url[1].startsWith(base))) otros.add(url[1]);
	}
	return { idioma, html, name: basename(input).replace(/-local\.html$/, '.html') };
});

console.log('Generados:');
for (const { idioma, html, name } of trabajos) {
	const result = reemplazarImagenes(html, imgPath, bases[env]);
	if (tieneRelativas(result)) fail(`[${idioma}] Quedaron rutas relativas img/ sin convertir.`);
	const output = join(dir, '2_entrega', idioma, name);
	mkdirSync(dirname(output), { recursive: true });
	writeFileSync(output, result);
	console.log(`  ${env.padEnd(4)} ${relative(root, output)}  →  ${bases[env]}`);
}

if (otros.size) {
	console.log(`\nImágenes con URL de otro dominio (no se cambiaron):`);
	for (const url of otros) console.log(`  ${url}`);
}

console.log(`\nImágenes referenciadas (${images.size}), en el bucket van en Public/img/${proyecto.carpetaImagenes}:`);
for (const file of images) console.log(`  ${file}`);
console.log(`\nSiguiente paso: npm run mail:bucket -- --proyecto ${proyecto.nombre ?? values.proyecto} --nombre ${values.nombre} --dry-run`);

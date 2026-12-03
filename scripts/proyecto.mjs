// Resuelve la carpeta de un proyecto de mailings (mailings-<nombre>/) y lee su proyecto.json.
// Acepta "alerts" o "mailings-alerts". carpetaImagenes es la subcarpeta de img/ en el bucket
// (ej. "alerts/"): se agrega a la URL de cada ambiente.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PREFIJO = 'mailings-';

export function resolverProyecto(nombre, fail) {
	if (!nombre) fail(`Falta --proyecto <nombre> (ej. --proyecto alerts → ${PREFIJO}alerts/).`);
	const carpeta = nombre.startsWith(PREFIJO) ? nombre : `${PREFIJO}${nombre}`;
	const dir = join(root, carpeta);
	if (!existsSync(dir)) fail(`No existe el proyecto ${carpeta}/. Créalo con /maquetar-figma.`);

	const file = join(dir, 'proyecto.json');
	const config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
	const carpetaImagenes = config.carpetaImagenes ?? '';
	if (carpetaImagenes && (carpetaImagenes.startsWith('/') || !carpetaImagenes.endsWith('/'))) {
		fail(`${carpeta}/proyecto.json: "carpetaImagenes" debe ser una ruta relativa terminada en "/" (ej. "alerts/"). Recibido: "${carpetaImagenes}"`);
	}
	return { dir, carpeta, config: { ...config, carpetaImagenes } };
}

// Campos que necesita la sincronización con Intelica.Bucket (scripts/bucket.mjs):
//   carpetaBucket: carpeta raíz del módulo en el bucket ("Fee", "Security") → <carpetaBucket>/template/email/<idioma>/
//   prefijoRama:   prefijo de las ramas de trabajo ("security" → security_development, security_qa, security_main)
//   nombresBucket: opcional, { "<nombre en el repo>": "<archivo en el bucket sin .html>" } si el nombre difiere
export function validarBucket(carpeta, config, fail) {
	const faltan = ['carpetaImagenes', 'carpetaBucket', 'prefijoRama'].filter((k) => !config[k]);
	if (faltan.length) {
		fail(`${carpeta}/proyecto.json: faltan ${faltan.map((k) => `"${k}"`).join(', ')}. Ejemplo:\n` +
			'  { "nombre": "security", "carpetaImagenes": "security/", "carpetaBucket": "Security", "prefijoRama": "security" }');
	}
	if (/[\\/]/.test(config.carpetaBucket)) fail(`${carpeta}/proyecto.json: "carpetaBucket" es una carpeta raíz del bucket (ej. "Fee"), sin "/".`);
	if (!/^[\w-]+$/.test(config.prefijoRama)) fail(`${carpeta}/proyecto.json: "prefijoRama" inválido: "${config.prefijoRama}".`);
	return { ...config, nombresBucket: config.nombresBucket ?? {} };
}

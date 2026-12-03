// Utilidades compartidas por rutas.mjs (entrega) y bucket.mjs (sincronización con Intelica.Bucket):
// configuración de ambientes, regex de rutas de imágenes, reemplazo por la URL de un ambiente y validaciones.
// Todas las imágenes deben ser .png o .jpg (Outlook de escritorio no muestra .webp).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './proyecto.mjs';

/** Lee ambientes.json y valida las URLs (https y terminadas en "/"). */
export function cargarAmbientes(fail) {
	const config = JSON.parse(readFileSync(join(root, 'ambientes.json'), 'utf8'));
	for (const [env, url] of Object.entries(config.ambientes)) {
		if (!/^https:\/\//.test(url)) fail(`La URL de "${env}" debe empezar con https://: ${url}`);
		if (!url.endsWith('/')) config.ambientes[env] = `${url}/`;
	}
	return config;
}

/** URL final de imágenes por ambiente: base de img/ + subcarpeta del proyecto en el bucket. */
export const basesDe = (ambientes, carpetaImagenes) =>
	Object.fromEntries(Object.entries(ambientes).map(([env, url]) => [env, `${url}${carpetaImagenes}`]));

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Regex que captura (prefijo-atributo, archivo) de src/background/url(...) que apunten a img/ relativo
 * o a la URL de cualquier ambiente (con o sin la subcarpeta del proyecto).
 * Primero las URLs con subcarpeta, para que un HTML ya convertido no termine con "alerts/alerts/".
 */
export function regexImagenes(ambientes, bases) {
	const prefixes = ['(?:\\.{1,2}\\/)*img\\/', ...Object.values(bases).map(escape), ...Object.values(ambientes).map(escape)].join('|');
	return new RegExp(`(\\b(?:src|background)\\s*=\\s*["']|url\\(\\s*["']?)(?:${prefixes})([^"')\\s]+)`, 'g');
}

/** Archivos de imagen referenciados (sin la base). */
export const imagenesDe = (html, regex) => [...new Set([...html.matchAll(regex)].map((m) => m[2]))];

/** Reemplaza cada ruta de imagen por base + archivo. */
export const reemplazarImagenes = (html, regex, base) => html.replace(regex, (_, prefix, file) => `${prefix}${base}${file}`);

/** Imágenes que no son .png/.jpg. */
export const noValidas = (files) => files.filter((f) => !/\.(png|jpe?g)$/i.test(f));

/** true si quedó alguna ruta relativa img/. */
export const tieneRelativas = (html) => /(?:src|background)\s*=\s*["'](?:\.{1,2}\/)*img\//.test(html);

/** lang declarado en <html>, o undefined. */
export const langDe = (html) => html.match(/<html\b[^>]*\blang\s*=\s*["']([^"']+)/i)?.[1];

/** Variables del dev: {{...}} y {Nombre}. */
export const variablesDe = (html) => [...new Set([...html.matchAll(/\{\{[^{}]+\}\}|\{[A-Za-z_][\w.]*\}/g)].map((m) => m[0]))].sort();

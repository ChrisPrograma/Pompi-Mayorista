import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * El service worker (sw.js) y el manifest están escritos a mano.
 *
 * OJO con el manifest: NO se copia con la lista de abajo. `index.html` lo enlaza
 * (`<link rel="manifest">`) y Vite lo procesa solo: lo publica en `/assets/` con
 * un código en el nombre (`manifest-XXXX.webmanifest`) y reescribe el enlace. Por
 * eso las rutas que declara adentro (`start_url`, `scope`, iconos) van SIEMPRE
 * absolutas, con `/` adelante: una ruta relativa se resolvería desde `/assets/`
 * y apuntaría a archivos que no existen (el chequeo del 01/12 lo encontró).
 *
 * El sw.js, en cambio, sí se copia a mano, tal cual. No se usa vite-plugin-pwa: el service worker de esta app son cuarenta
 * líneas legibles, y en un proyecto cuyo requisito número uno es funcionar sin
 * señal conviene poder leer entero el mecanismo que lo garantiza.
 *
 * Con `publicDir: '.'` quedarían archivos de más; por eso se copian explícitamente.
 */
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'copiar-archivos-pwa',
      apply: 'build',
      generateBundle(_opciones, bundle) {
        // El import va ARRIBA, no acá adentro: Vite compila este archivo a ESM,
        // donde `require` no existe. Un require() dentro del hook rompe el build
        // recién en el último paso, con 48 módulos ya transformados.
        // OJO: la misma lista está en `scripts/build.mjs`.
        //
        // `_headers` salió el 26/09: era de Netlify, y Vercel no lo lee. Las
        // cabeceras de caché de este proyecto viven en `vercel.json` y en
        // ningún otro lado.
        for (const archivo of ['icono-192.png', 'icono-512.png', 'icono-maskable-512.png', 'apple-touch-icon.png', 'favicon.ico']) {
          if (!existsSync(archivo)) continue;   // falta uno: se avisa, no se rompe
          this.emitFile({
            type: 'asset',
            fileName: archivo,
            source: readFileSync(archivo),
          });
        }

        // El service worker lleva el hash del bundle como versión de su caché:
        // si no cambiara, `activate` nunca borraría la copia del build anterior.
        // Ver el comentario largo en sw.js.
        if (existsSync('sw.js')) {
          const entrada = Object.keys(bundle).find((f) => /\.js$/.test(f)) ?? '';
          const version = entrada.replace(/^.*?-|\.js$/g, '') || String(Date.now());
          this.emitFile({
            type: 'asset',
            fileName: 'sw.js',
            source: readFileSync('sw.js', 'utf8').replace('__VERSION__', version),
          });
        }
      },
    },
  ],
  server: { port: 5173, host: true },
  build: { target: 'es2022', sourcemap: true },
});

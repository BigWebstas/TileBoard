import fs from 'fs';
import packageJson from './package.json';
import hlsPackageJson from 'hls.js/package.json';
import progress from 'rollup-plugin-progress';
import mergeCopy from 'rollup-plugin-copy-merge';
import babel from '@rollup/plugin-babel';
import commonjs from '@rollup/plugin-commonjs';
import copy from 'rollup-plugin-copy-glob';
import del from 'rollup-plugin-delete';
import emitEJS from 'rollup-plugin-emit-ejs';
import html from 'rollup-plugin-html';
import resolve from '@rollup/plugin-node-resolve';
import serve from 'rollup-plugin-serve';
import styles from 'rollup-plugin-styles';
import { terser } from 'rollup-plugin-terser';

const BUNDLED_LOCALES = ['da', 'de', 'en-gb', 'en-us', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'ru'];

const isProduction = process.env.PRODUCTION === 'true';
const outDir = 'build';
let outputJsName = '';
let outputCssName = '';
const appPlugins = [];

if (isProduction) {
   outputJsName = 'app-[hash].js';
   outputCssName = 'styles-[hash][extname]';
   appPlugins.push(terser());
} else {
   outputJsName = 'app.js';
   outputCssName = 'styles[extname]';
   appPlugins.push(
      serve({
         contentBase: outDir,
         port: 8080,
      }),
   );
}

// Ships hls.js as a separate script; importing 'virtual:hls-url' gives its URL.
const hlsUrlPlugin = {
   name: 'hls-url',
   resolveId: id => id === 'virtual:hls-url' ? id : null,
   load (id) {
      if (id !== 'virtual:hls-url') {
         return null;
      }

      const ref = this.emitFile({
         type: 'asset',
         fileName: `scripts/hls-${hlsPackageJson.version}.js`,
         // The source map is not shipped.
         source: fs.readFileSync('./node_modules/hls.js/dist/hls.min.js', 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'),
      });

      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
   },
};

/**  @type {import('rollup').RollupOptions} */
const config = {
   input: './scripts/index.js',
   output: {
      // Defines the output path of the extracted CSS.
      assetFileNames: `styles/${outputCssName}`,
      dir: outDir,
      entryFileNames: `scripts/${outputJsName}`,
      format: 'iife',
      globals: {
         '@babel/runtime/regenerator': 'regeneratorRuntime',
      },
      name: 'TileBoard',
      sourcemap: true,
   },
   plugins: [
      // Clean up output directory before building.
      del({
         targets: [
            `${outDir}/assets/`,
            `${outDir}/scripts/app*`,
            `${outDir}/scripts/hls*`,
            `${outDir}/styles/styles*`,
            `${outDir}/locales/`,
         ],
      }),
      progress(),
      hlsUrlPlugin,
      commonjs({ ignoreTryCatch: false }),
      resolve(),
      babel({
         babelHelpers: 'bundled',
         exclude: [
            // Dependencies are shipped as is, except for packages that only provide modern (ES2022) sources.
            // Those must be transpiled or old browsers (e.g. old Android WebViews) can't parse the bundle.
            /node_modules\/(?!(chart\.js|@kurkle\/color|chartjs-adapter-moment)\/)/,
            'scripts/directives/*.html',
         ],
      }),
      html({
         include: 'scripts/directives/*.html',
      }),
      styles({
         // Extract CSS into separate file (path specified through output.assetFileNames).
         mode: 'extract',
         // Don't try to resolve CSS @imports.
         import: false,
         sourceMap: true,
         minimize: isProduction,
         url: {
            hash: 'assets/[name]-[hash][extname]',
            // The public path where assets referenced from css files are available.
            publicPath: '../assets/',
         },
      }),
      emitEJS({
         src: '.',
         data: {
            VERSION: packageJson.version,
         },
      }),
      copy([
         { files: './favicon.png', dest: `./${outDir}/` },
         { files: './favicon.svg', dest: `./${outDir}/` },
         { files: './scripts/ServiceWorker.js', dest: `./${outDir}/` },
         { files: './manifest.webmanifest', dest: `./${outDir}/` },
         { files: './images/*.*', dest: `./${outDir}/images/` },
      ]),
      mergeCopy({
         targets: BUNDLED_LOCALES.map(locale => {
            return {
               src: [
                  `./node_modules/angular-i18n/angular-locale_${locale}.js`,
                  `./node_modules/moment/locale/${locale}.js`,
               ],
               file: `./${outDir}/locales/${locale}.js`,
            };
         }),
      }),
      ...appPlugins,
   ],
};

export default config;

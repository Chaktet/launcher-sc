import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import stylistic from '@stylistic/eslint-plugin';
import globals from 'globals';
import * as espree from 'espree';
import { readdirSync, readFileSync } from 'node:fs';

// Los ficheros de scripts/ se cargan con <script> y comparten ámbito global: lo que uno declara
// arriba del todo lo usan los demás. Se recogen esos nombres para que no-undef funcione de verdad
// y un nombre mal escrito salte aquí y no en el PC de un jugador. Hasta la 1.17 estaba apagado.
const SCRIPTS = new URL('./app/assets/js/scripts/', import.meta.url);
const compartidos = {};
const anotar = patron => {
  if(patron.type === 'Identifier') compartidos[patron.name] = 'writable';
  else if(patron.type === 'ObjectPattern') patron.properties.forEach(p => anotar(p.value ?? p.argument));
  else if(patron.type === 'ArrayPattern') patron.elements.filter(Boolean).forEach(anotar);
  else if(patron.type === 'AssignmentPattern') anotar(patron.left);
};
for(const f of readdirSync(SCRIPTS).filter(n => n.endsWith('.js'))){
  const { body } = espree.parse(readFileSync(new URL(f, SCRIPTS), 'utf8'), { ecmaVersion: 2024 });
  for(const n of body){
    if(n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') anotar(n.id);
    else if(n.type === 'VariableDeclaration') n.declarations.forEach(d => anotar(d.id));
  }
}

export default defineConfig(
  {
    // diseno* son maquetas sueltas y .claude, copias de trabajo: no son código del launcher.
    ignores: ['**/dist/**', 'node_modules', 'eslint.config.mjs', 'diseno*/**', '.claude/**', 'tools/emotes/**'],
  },
  js.configs.recommended,
  {
    languageOptions: {
      globals: globals.node,
      ecmaVersion: 2024
    }
  },
  {
    files: ['**/*.js'],
    plugins: {
      '@stylistic': stylistic,
    },
    rules: {
      '@stylistic/semi': ['error', 'never'],
      '@stylistic/quotes': ['error', 'single'],
      '@stylistic/indent': ['error', 4],
      '@stylistic/member-delimiter-style': ['error', {
        multiline: {
          delimiter: 'none',
          requireLast: false
        },
        singleline: {
          delimiter: 'comma',
          requireLast: false
        }
      }],
      'no-var': ['error'],
      'no-control-regex': 'off',
      'no-unused-vars': ['error', {
        vars: 'all',
        args: 'after-used',
        caughtErrorsIgnorePattern: '^_',
        ignoreRestSiblings: false,
        argsIgnorePattern: '^_|^reject$'
      }],
    }
  },
  {
    files: ['app/assets/js/scripts/*.js'],
    rules: {
      'no-unused-vars': 'off',
      'no-redeclare': ['error', { builtinGlobals: false }]
    },
    languageOptions: {
      globals: { ...globals.node, ...globals.browser, ...globals.jquery, ...compartidos,
        // Elementos con id: el navegador los expone como variables y Helios los usa así.
        settingsJavaExecVal: 'readonly', newsErrorRetry: 'readonly', newsButtonAlert: 'readonly' }
    }
  },
  {
    // Utilidades sueltas: se revisa que funcionen, no su sangrado.
    files: ['tools/**/*.js'],
    rules: { '@stylistic/indent': 'off', '@stylistic/quotes': 'off', 'no-sparse-arrays': 'off' }
  },
  {
    // Estos módulos los carga el preloader, así que corren en el renderer y
    // tienen disponibles tanto los globales de Node como los del navegador.
    // Sin esto, `window` (aunque se use tras comprobar `typeof`) da no-undef.
    files: ['app/assets/js/*.js'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser }
    }
  }
);
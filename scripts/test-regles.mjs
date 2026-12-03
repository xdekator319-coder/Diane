/**
 * Lance les tests des règles Firestore sous émulateur :
 *   firebase emulators:exec --only firestore,auth "npm run test -w @diane/regles-tests"
 *
 * L'émulateur exige Java 21+. Si `java` est absent du PATH, un JDK/JRE portable placé dans
 * `.tools/jdk-*` (ignoré par git) est utilisé automatiquement.
 * Projet « demo-* » : aucune ressource réelle n'est jamais contactée.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';

const racine = process.cwd();
const env = { ...process.env };

const javaDisponible = spawnSync('java', ['-version'], { stdio: 'ignore', shell: true }).status === 0;
if (!javaDisponible) {
  const tools = join(racine, '.tools');
  const jdk = existsSync(tools) ? readdirSync(tools).find((d) => /^jdk/i.test(d)) : undefined;
  if (jdk) {
    const home = join(tools, jdk);
    env.JAVA_HOME = home;
    env.PATH = `${join(home, 'bin')}${delimiter}${env.PATH ?? ''}`;
    console.log(`ℹ Java introuvable dans le PATH : utilisation de .tools/${jdk}`);
  } else {
    console.error(
      '✖ Java 21+ est requis par l’émulateur Firestore (ou placez un JDK portable dans .tools/).',
    );
    process.exit(1);
  }
}

const resultat = spawnSync(
  'npx',
  [
    'firebase',
    'emulators:exec',
    '--project',
    'demo-diane',
    '--only',
    'firestore,auth',
    '"npm run test -w @diane/regles-tests"',
  ],
  { stdio: 'inherit', shell: true, env },
);
process.exit(resultat.status ?? 1);

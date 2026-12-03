/**
 * Audit des dépendances de production (CI) : `npm audit --omit=dev`, échec sur tout avis de gravité
 * élevée ou critique, SAUF les avis explicitement acceptés ci-dessous (avec justification et renvoi).
 *
 * Avis acceptés : @grpc/grpc-js tiré par le SDK `firebase` (@firebase/firestore). Le code vulnérable
 * (transport gRPC côté Node) ne s'exécute pas dans le navigateur, où le SDK utilise WebChannel/fetch ;
 * aucun correctif compatible n'est publié par `firebase` à ce jour (npm propose firebase@9.14, régression
 * majeure). Voir docs/audits/AUDIT-SECURITE.md, S-23. À retirer dès qu'une mise à jour le corrige :
 * le script le signale quand un avis accepté n'apparaît plus.
 */
import { spawnSync } from 'node:child_process';

const ACCEPTES = new Map([
  ['GHSA-m9gg-hp2v-232j', '@grpc/grpc-js via firebase (S-23)'],
  ['GHSA-f596-whhp-79r4', '@grpc/grpc-js via firebase (S-23)'],
]);
const GRAVES = new Set(['high', 'critical']);

const r = spawnSync('npm', ['audit', '--omit=dev', '--json'], {
  encoding: 'utf8',
  shell: process.platform === 'win32',
  maxBuffer: 64 * 1024 * 1024,
});
let rapport;
try {
  rapport = JSON.parse(r.stdout);
} catch {
  console.error('npm audit n’a pas produit de JSON lisible :', r.stderr);
  process.exit(1);
}
if (rapport.error) {
  console.error('npm audit a échoué :', rapport.error.summary ?? rapport.error);
  process.exit(1);
}

const avis = new Map();
const presents = new Set();
for (const v of Object.values(rapport.vulnerabilities ?? {})) {
  for (const via of v.via ?? []) {
    if (typeof via !== 'object') continue;
    const id =
      String(via.url ?? '')
        .split('/')
        .pop() || String(via.source);
    presents.add(id);
    if (GRAVES.has(via.severity)) avis.set(id, `${via.name} — ${via.title} (${via.severity})`);
  }
}

const bloquants = [...avis].filter(([id]) => !ACCEPTES.has(id));
for (const [id, texte] of avis) {
  console.log(`${ACCEPTES.has(id) ? 'accepté ' : 'BLOQUANT'}  ${id}  ${texte}`);
}
for (const [id, motif] of ACCEPTES) {
  if (!presents.has(id)) console.log(`::notice::Avis accepté ${id} (${motif}) absent : retirer l’exception.`);
}
if (bloquants.length) {
  console.error(`::error::${bloquants.length} avis de gravité élevée ou critique non accepté(s).`);
  process.exit(1);
}
console.log(
  `Audit des dépendances de production : aucun avis élevé ou critique bloquant (${avis.size} accepté(s)).`,
);

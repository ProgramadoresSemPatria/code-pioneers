import { generateKeyPairSync } from 'node:crypto';

// Só imprime. Quem cola no .env é o humano. PEM em uma linha, "\n" escapado, entre aspas.
const pem = generateKeyPairSync('ed25519')
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString()
  .trim()
  .replace(/\n/g, '\\n');
const d = new Date();
const keyId = `key-${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

console.log(`CERT_SIGNING_PRIVATE_KEY="${pem}"`);
console.log(`CERT_SIGNING_KEY_ID=${keyId}`);

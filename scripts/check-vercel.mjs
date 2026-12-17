// Impede publicar na Vercel com o endereço do backend ainda em branco:
// sem ele, login e extração não funcionariam.
import fs from 'node:fs';
const cfg = fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8');
if (cfg.includes('SEU-BACKEND.example.com')) {
  console.error(
    '\n✖ vercel.json ainda aponta para SEU-BACKEND.example.com.\n' +
      '  Troque pelo endereço público do backend (ex.: https://mapaleads.up.railway.app) e faça o deploy de novo.\n'
  );
  process.exit(1);
}
console.log('✔ vercel.json: backend configurado.');

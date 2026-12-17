# Deploy do MapaLeads (Vercel + backend)

O MapaLeads tem duas partes e cada uma vai para um lugar:

| Parte | Onde | Por quê |
|---|---|---|
| Site (landing + painel React) | **Vercel** | Arquivos estáticos |
| API (Express + Playwright/Chromium + SQLite + SSE) | **Railway / Fly.io / Render / VPS** (via `Dockerfile`) | A Vercel é serverless: não guarda o arquivo SQLite, não roda Chromium por minutos e derruba conexões longas. |

## 1) Backend
1. Suba este repositório num host com Docker e **volume persistente em `/app/data`**.
2. Variáveis: `NODE_ENV=production`, `SETUP_KEY` (obrigatória), `ADMIN_PASSCODE` (opcional), `TRUST_PROXY_HOPS=2`.
3. Reserve ≥ 1 GB de RAM. Anote a URL pública (ex.: `https://mapaleads.up.railway.app`).

## 2) Vercel
1. Em `vercel.json`, troque `https://SEU-BACKEND.example.com` pela URL do backend (o build falha se esquecer).
2. Importe o repositório na Vercel (preset Vite) ou rode `npx vercel --prod`.
3. Abra o site → **Entrar** → crie o administrador informando a `SETUP_KEY`.

Como `/api/*` é reescrito pela Vercel, navegador e API ficam na mesma origem: o cookie de sessão HttpOnly/SameSite=Strict funciona sem CORS.

## Segurança incluída
Cookie de sessão HttpOnly+Secure+SameSite=Strict, proteção CSRF, CSP/HSTS/X-Frame-Options, rate limit global e de login, IP confiável via `TRUST_PROXY_HOPS`, criação do primeiro admin protegida por `SETUP_KEY`, scrypt, auditoria.

## Cadastro de contas
Qualquer pessoa pode usar **Criar conta** e entra na hora como operador, sem aprovação. O administrador pode desativar contas (aba Segurança & LGPD). Para fechar o cadastro público, defina `ALLOW_REGISTRATION=false`.

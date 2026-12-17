# MapaLeads — Extrator de Leads do Google Maps

Aplicação web (React + Express + SQLite) que **extrai estabelecimentos do Google Maps** com Playwright (Chromium headless) e organiza tudo numa base local de leads: nome, categoria, telefone, endereço, site, nota e quantidade de avaliações.

A aplicação **não envia mensagens**. Os leads saem por exportação CSV/XLSX. O único serviço externo, e só se você usar a opção opcional "Empresas perto de mim", é o ViaCEP (gratuito, sem chave), que recebe apenas o CEP informado.

> ⚠️ **Aviso legal.** Raspar o Google Maps pode violar os Termos de Serviço do Google, e usar os dados para contato comercial exige base legal (LGPD, Lei 13.709/2018). O uso e a responsabilidade jurídica são seus. Os controles de autorização e opt-out do sistema ajudam a organizar isso, mas não substituem uma base legal real.

---

## Índice

1. [O que o sistema faz](#1-o-que-o-sistema-faz)
2. [Requisitos](#2-requisitos)
3. [Instalação passo a passo](#3-instalação-passo-a-passo)
4. [Variáveis de ambiente](#4-variáveis-de-ambiente)
5. [Primeiro acesso e login](#5-primeiro-acesso-e-login)
6. [Como usar](#6-como-usar)
7. [Autorização, opt-out e LGPD](#7-autorização-opt-out-e-lgpd)
8. [Limites e proteções](#8-limites-e-proteções)
9. [Banco de dados e arquivos gerados](#9-banco-de-dados-e-arquivos-gerados)
10. [Referência da API](#10-referência-da-api)
11. [Deploy em produção](#11-deploy-em-produção)
12. [Solução de problemas](#12-solução-de-problemas)
13. [Pontos de atenção e lacunas conhecidas](#13-pontos-de-atenção-e-lacunas-conhecidas)
14. [Estrutura do projeto](#14-estrutura-do-projeto)
15. [Atualizando uma instalação antiga](#15-atualizando-uma-instalação-antiga)

---

## 1. O que o sistema faz

| Aba (menu lateral) | Função |
|---|---|
| **Nova Extração** | Informe o termo (ex.: `dentista`), a localização (ex.: `Campinas, SP`) e a quantidade (1 a 60). Opcionalmente, marque **Empresas perto de mim** e informe um **CEP** para buscar ao redor daquele endereço. O progresso aparece em tempo real e dá para cancelar. |
| **Base de Leads** | Lista, busca, filtra por "só com telefone" e por **site** (qualquer / com site / sem site), mostra o selo **Tem site** ou **Sem site** em cada lead, copia telefone, exclui (individual ou em massa), exporta em **CSV** ou **XLSX**, e marca leads como **autorizados** ou **opt-out**. |
| **Histórico** | Buscas já feitas. Permite ver os leads de uma busca, **refazer** a busca ou excluí-la. |
| **Segurança & LGPD** | Admin: cadastro e ativação de usuários, logs de auditoria, expurgo LGPD e exportação do código-fonte em ZIP. Operador vê apenas um aviso de acesso restrito. |

Leads repetidos (mesmo nome + mesmo endereço) são **atualizados**, não duplicados.

---

## 2. Requisitos

| Item | Observação |
|---|---|
| **Node.js** | **22.18+ ou 23.6+**. O script `start` roda `node server.ts` direto e depende de suporte nativo a TypeScript. |
| **npm** | `npm install` gera o `package-lock.json`. |
| **Chromium do Playwright** | Baixado com `npx playwright install chromium` (**obrigatório**). |
| **Dependências de sistema do Chromium** | Só em Linux/servidor: `sudo npx playwright install-deps chromium`. |
| **Compilador C/C++ e Python** | Só se o `better-sqlite3` não achar binário pré-compilado (Linux: `build-essential python3`). |
| **Internet** | Para o Chromium acessar o Google Maps. |

---

## 3. Instalação passo a passo

```bash
# 1) Entre na pasta do projeto
cd mapaleads

# 2) Instale as dependências
npm install

# 3) Baixe o navegador usado na extração (OBRIGATÓRIO)
npx playwright install chromium
#    Em servidor Linux sem interface gráfica, também:
#    sudo npx playwright install-deps chromium

# 4) Inicie em desenvolvimento
npm run dev
```

Abra **http://localhost:3000**.

Não é preciso criar `.env` para o uso básico. Só crie se quiser o `ADMIN_PASSCODE` ou outra porta (seção 4).

---

## 4. Variáveis de ambiente

Todas são **opcionais**.

| Variável | Descrição |
|---|---|
| `ADMIN_PASSCODE` | Código administrativo alternativo de login. Se definido, a tela de login oferece a opção por código e entra como o primeiro administrador ativo (cria `admin@local.mapaleads` se não houver nenhum). Use um valor longo e aleatório (`openssl rand -hex 24`). |
| `PORT` | Porta do servidor (padrão `3000`). |
| `NODE_ENV` | Use `production` para servir o front compilado (`dist/`). |

Para usar um `.env`:

```bash
cp .env.example .env
```

### ⚠️ O `.env` NÃO é carregado automaticamente

O projeto não usa `dotenv`. O servidor só enxerga variáveis que já existam no ambiente. Escolha uma opção:

**A — carregador nativo do Node (recomendado):**

```bash
# desenvolvimento
npx tsx --env-file=.env server.ts

# produção
NODE_ENV=production node --env-file=.env server.ts
```

**B — exportar no terminal:**

```bash
export ADMIN_PASSCODE="seu-codigo-forte"
export PORT=3000
npm run dev
```

**C — alterar os scripts do `package.json`:**

```json
"dev": "tsx --env-file-if-exists=.env server.ts",
"start": "NODE_ENV=production node --env-file-if-exists=.env server.ts"
```

---

## 5. Primeiro acesso e login

1. Com o banco vazio, a tela pede a **criação do administrador inicial**: nome (2+ caracteres), e-mail e senha (8 a 128 caracteres, com pelo menos uma letra e um número).
2. Depois disso a rota de setup é bloqueada e todos entram por **e-mail + senha** (ou pelo `ADMIN_PASSCODE`, se configurado).
3. Sessões duram **12 horas**. O token fica só em memória no navegador: **recarregar a página pede novo login**.
4. Na aba **Segurança & LGPD**, o admin cria outros usuários (**Administrador** ou **Operador**) e pode ativar/desativar contas.

**Esqueceu a senha do admin?** Não há recuperação por e-mail. Defina `ADMIN_PASSCODE` e entre por código; ou, como último recurso, apague `data/leads.db` (⚠️ apaga todos os dados).

---

## 6. Como usar

1. **Extrair** — *Nova Extração* → termo + cidade + quantidade → iniciar. Buscas idênticas não rodam em paralelo.
   - **Perto de mim (opcional):** marque *Empresas perto de mim* e digite o CEP. O campo de cidade/região é ignorado e a busca usa o endereço do CEP como referência (ex.: `perto de Rua X, Centro, Campinas - SP, CEP 13015-000`). O CEP é consultado no ViaCEP; se ele estiver fora do ar, a busca usa apenas o número do CEP. Sem marcar a opção, tudo funciona como antes.
2. **Revisar** — em *Base de Leads*, busque por texto, filtre "só com telefone" ou por **com site / sem site** e confira os dados. O selo *Tem site* leva ao endereço do site; *Sem site* indica que o Google Maps não listou nenhum para aquele estabelecimento.
3. **Classificar** — marque como **Autorizado** os contatos para os quais você tem base legal, e como **Opt-out** quem não deve ser contatado (seção 7).
4. **Exportar** — botões **CSV** ou **Excel (.xlsx)**. O arquivo respeita a busca de texto, o filtro "só com telefone", o filtro de site e o filtro de busca ativo, e traz a coluna **Possui site** (Sim/Não) além do endereço do **Website**. O CSV usa `;` como separador e UTF-8 com BOM (abre direto no Excel). Células que começam com `= + - @` ganham prefixo `'` para evitar injeção de fórmulas.
5. **Manter a base** — exclua leads antigos ou use o expurgo LGPD (aba Segurança).

---

## 7. Autorização, opt-out e LGPD

Cada lead tem dois marcadores independentes:

| Marcador | Significado | Observações |
|---|---|---|
| **Autorizado** | Você registra que tem base legal para tratar/contatar aquele lead. | Leads novos nascem **não autorizados**. Não pode ser marcado em quem está em opt-out. |
| **Opt-out (bloqueado)** | O contato pediu para não ser contatado. | Marcar opt-out **remove a autorização**. Pode ser desfeito manualmente. |

Esses marcadores são **registros de organização**: o sistema não envia nada, então eles não bloqueiam ações por conta própria. Servem para você controlar o que usa externamente e para o expurgo.

**Expurgo LGPD** (admin, aba Segurança): remove leads que estão em **opt-out** ou **não autorizados** e foram criados há pelo menos X dias (0 a 3650). Com `0`, remove todos de imediato. A ação é registrada na auditoria e é irreversível.

**Auditoria**: logins, falhas, acessos negados, expurgos, exportações e erros ficam em `security_audit_logs` e aparecem na aba Segurança (admin).

---

## 8. Limites e proteções

| Regra | Valor |
|---|---|
| Leads por extração | 1 a 60 |
| Buscas idênticas simultâneas | 1 |
| Leads exibidos na tela | até 250 (sem paginação na interface) |
| Leads por exportação | até 1000 |
| Tentativas de login | 10 por 15 min (por IP + e-mail; por IP no login por código) |
| Duração da sessão | 12 horas |
| Tamanho máximo do corpo JSON | 4 MB |
| Senhas | hash `scrypt` com salt individual, comparação em tempo constante |
| Tokens de sessão | só o hash SHA-256 é guardado no banco |
| Papéis | `admin` (tudo) e `operador` (uso operacional) |

---

## 9. Banco de dados e arquivos gerados

Tudo fica na pasta `data/` (criada automaticamente e ignorada pelo Git):

| Caminho | Conteúdo |
|---|---|
| `data/leads.db` | Banco SQLite (modo WAL → também cria `leads.db-wal` e `leads.db-shm`). |

Tabelas: `searches`, `leads`, `users`, `auth_sessions`, `security_audit_logs`.

**Backup**: com o servidor parado, copie a pasta `data/` (ou use `sqlite3 data/leads.db ".backup backup.db"`).

---

## 10. Referência da API

Todas as rotas `/api/*` exigem `Authorization: Bearer <token>`, exceto as públicas.

**Públicas**: `GET /api/health`, `GET /api/auth/status`, `POST /api/auth/setup`, `POST /api/auth/login`.

| Área | Rotas |
|---|---|
| Auth | `GET /api/auth/me`, `POST /api/auth/logout`, `GET/POST /api/auth/users` (admin), `PATCH /api/auth/users/:id` (admin) |
| Segurança (admin) | `GET /api/security/overview`, `POST /api/lgpd/purge-stale`, `GET /api/security/export-zip` |
| Extração | `POST /api/scrape` (corpo: `query`, `location`, `maxResults` e, opcional, `cep`), `POST /api/scrape/:id/cancel`, `GET /api/scrape/:id/stream` (SSE) |
| Estatísticas / histórico | `GET /api/stats`, `GET /api/searches`, `DELETE /api/searches/:id` |
| Leads | `GET /api/leads` e `GET /api/leads/export?format=csv\|xlsx` (ambos aceitam `website=with\|without`), `GET /api/leads/categories`, `DELETE /api/leads/:id`, `DELETE /api/leads`, `PATCH /api/leads/:id/authorization`, `POST /api/leads/authorize-bulk`, `PATCH /api/leads/:id/opt-out`, `POST /api/leads/opt-out-bulk` |

> Como o servidor usa fallback de SPA, um caminho inexistente sob `/api`, mesmo autenticado, pode devolver a página HTML com status 200 em vez de 404. Não é uma rota real.

---

## 11. Deploy em produção

```bash
npm install
npx playwright install chromium
sudo npx playwright install-deps chromium   # Linux

npm run build                                # gera dist/

# NODE_ENV=production é OBRIGATÓRIO para servir o dist/
NODE_ENV=production node --env-file=.env server.ts
```

Recomendações:

- **Proxy reverso com HTTPS** (Nginx/Caddy/Traefik). Sem HTTPS o token de sessão trafega em texto puro.
- **Gerenciador de processos** (PM2, systemd ou Docker) com reinício automático.
- Repasse o cabeçalho `X-Forwarded-For` no proxy (usado no rate limit e na auditoria de IP).
- **Volume persistente** para `data/` e backups periódicos.
- O Chromium consome memória: reserve **≥ 1 GB livre** durante extrações.
- Em Docker, a imagem `mcr.microsoft.com/playwright` já traz as dependências do navegador.

---

## 12. Solução de problemas

| Sintoma | Causa provável / solução |
|---|---|
| `Executable doesn't exist ... chromium` | Faltou `npx playwright install chromium`. |
| Chromium não abre no Linux (libs ausentes) | `sudo npx playwright install-deps chromium`. |
| Extração retorna 0 leads ou trava | O Google pode ter mudado a interface (seletores CSS em `server/scraper.ts`) ou exibido CAPTCHA/bloqueio por excesso de uso. Reduza a quantidade, espere e tente de novo. |
| `better-sqlite3` falha ao instalar | Instale ferramentas de build (`build-essential python3`) ou use uma versão do Node com binário pré-compilado. |
| `ERR_UNKNOWN_FILE_EXTENSION ".ts"` no `npm start` | Node antigo. Atualize para 22.18+/23.6+ ou use `npx tsx server.ts`. |
| Tela em branco em produção | Faltou `npm run build` ou `NODE_ENV=production`. |
| Opção de código de acesso não aparece no login | O `.env` não foi carregado (veja a seção 4). |
| "Muitas tentativas de login" | Aguarde 15 min. O contador fica em memória; reiniciar o servidor o zera. |
| Pede login de novo ao recarregar | Esperado: o token fica só em memória no navegador. |
| "Já existe uma extração em andamento para este mesmo termo e localização" | Aguarde a atual terminar ou cancele-a. |
| `WebSocket server error: Port 24678 is already in use` | Há outra instância em modo dev rodando (o HMR do Vite usa essa porta). Feche a outra. |

---

## 13. Pontos de atenção e lacunas conhecidas

1. **`.env` não é carregado automaticamente** (o projeto não usa `dotenv`). Veja a seção 4.
2. **Seletores do Google Maps são frágeis.** O scraper depende de classes CSS (`DUwDvf`, `Io6YTe`, `hfpxzc` etc.) que o Google altera sem aviso. Quando mudarem, a extração quebra e exige ajuste em `server/scraper.ts`.
3. **Sem proxy/rotação de IP nem resolução de CAPTCHA.** Uso intenso tende a ser bloqueado.
4. **Sem paginação na interface**: a tela mostra até 250 leads e a exportação vai até 1000. Bases maiores exigem filtrar por busca ou consultar o SQLite diretamente.
5. **Sem testes automatizados** (apenas `npm run lint`, que roda `tsc --noEmit`).
6. **Sem Dockerfile / docker-compose** neste repositório.
7. **Sem recuperação de senha por e-mail.**
8. **Rate limit de login só em memória**: reinicia com o servidor e não é compartilhado entre instâncias.
9. **SQLite é de instância única**: não rode várias réplicas no mesmo arquivo.
10. **Telefones não são validados nem normalizados**: ficam exatamente como o Google Maps exibe.

---

## 14. Estrutura do projeto

```
.
├── server.ts                  # Servidor Express: rotas da API + Vite (dev) / dist (prod)
├── server/
│   ├── auth.ts                # Hash de senha, sessões, rate limit, middlewares
│   ├── db.ts                  # SQLite (better-sqlite3): schema e consultas
│   ├── scraper.ts             # Extração do Google Maps com Playwright
│   ├── validation.ts          # Sanitização e validação de entradas
│   └── zipExport.ts           # Geração do ZIP do código-fonte
├── src/
│   ├── App.tsx                # Estado global e navegação entre abas
│   ├── types.ts               # Tipos compartilhados (front e back)
│   ├── utils/api.ts           # fetch autenticado, download e SSE
│   └── components/
│       ├── Sidebar.tsx
│       ├── ScrapeForm.tsx
│       ├── LeadsTable.tsx
│       ├── SearchHistoryView.tsx
│       ├── auth/              # Login / setup do administrador
│       └── security/          # Usuários, auditoria, LGPD
├── data/                      # (gerada) leads.db
├── .env.example
├── package.json
└── vite.config.ts
```

### Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor + Vite em desenvolvimento (`tsx server.ts`). |
| `npm run build` | Compila o front-end para `dist/`. |
| `npm start` | `node server.ts` (precisa de Node com suporte a TypeScript e de `NODE_ENV=production`). |
| `npm run lint` | Checagem de tipos (`tsc --noEmit`). |
| `npm run clean` | Remove `dist` e `server.js`. |

---

## 15. Atualizando uma instalação antiga

Esta versão **removeu** a Central WhatsApp (Evolution API), a validação de números e os Workflows.

- Um `data/leads.db` da versão anterior **continua funcionando**: leads, buscas e usuários são mantidos (testado abrindo um banco criado pela versão antiga).
- As tabelas e colunas antigas (`workflows`, `whatsapp_*` etc.) permanecem no arquivo, sem uso. São inofensivas; só ocupam espaço.
- A pasta `data/uploads/` (imagens das mensagens) não é mais usada e pode ser apagada.
- As variáveis `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_WHATSAPP_CLOUD_TOKEN`, `APP_URL` e `GEMINI_API_KEY` não são mais lidas.

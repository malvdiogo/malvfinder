import { useEffect, useRef, useState, type ReactNode } from 'react';
import './landing.css';

interface LandingProps {
  onEnter: () => void;
  onRegister?: () => void;
}

/* ---------- ícones (SVG inline, estilo Lucide) ---------- */
type IconProps = { size?: number };
const Svg = ({ size = 20, children }: IconProps & { children: ReactNode }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);
const IconPin = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
    <circle cx="12" cy="10" r="3" />
  </Svg>
);
const IconSearch = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </Svg>
);
const IconDatabase = (p: IconProps) => (
  <Svg {...p}>
    <ellipse cx="12" cy="5" rx="9" ry="3" />
    <path d="M3 5v14a9 3 0 0 0 18 0V5" />
    <path d="M3 12a9 3 0 0 0 18 0" />
  </Svg>
);
const IconDownload = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 15V3" />
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <path d="m7 10 5 5 5-5" />
  </Svg>
);
const IconShield = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    <path d="m9 12 2 2 4-4" />
  </Svg>
);
const IconUsers = (p: IconProps) => (
  <Svg {...p}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </Svg>
);
const IconGlobe = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
    <path d="M2 12h20" />
  </Svg>
);
const IconPhone = (p: IconProps) => (
  <Svg {...p}>
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
  </Svg>
);
const IconCrosshair = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="10" />
    <path d="M22 12h-4M6 12H2M12 6V2M12 22v-4" />
  </Svg>
);
const IconLock = (p: IconProps) => (
  <Svg {...p}>
    <rect width="18" height="11" x="3" y="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </Svg>
);
const IconArrow = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12h14" />
    <path d="m12 5 7 7-7 7" />
  </Svg>
);
const IconCheck = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 6 9 17l-5-5" />
  </Svg>
);

/* ---------- mock do produto ---------- */
const PINS: Array<{ x: number; y: number; d: number }> = [
  { x: 22, y: 30, d: 0.5 },
  { x: 41, y: 52, d: 0.8 },
  { x: 63, y: 26, d: 1.1 },
  { x: 74, y: 61, d: 1.4 },
  { x: 33, y: 74, d: 1.7 },
  { x: 55, y: 44, d: 2.0 },
];

const MOCK_ROWS = [
  { name: 'Clínica Sorriso Pleno', cat: 'Dentista', tel: '(19) 3254-0192', site: true },
  { name: 'Odonto Vida Centro', cat: 'Dentista', tel: '(19) 3231-7745', site: true },
  { name: 'Dr. Paulo Menezes', cat: 'Dentista', tel: '(19) 3305-8810', site: false },
  { name: 'Instituto Dental Cambuí', cat: 'Clínica odontológica', tel: '(19) 3289-4466', site: true },
];

function ProductMock() {
  return (
    <div className="lp-mock" aria-hidden="true">
      <div className="lp-mock-glow" />
      <div className="lp-window">
        <div className="lp-window-bar">
          <span /> <span /> <span />
          <div className="lp-url">mapaleads.app · Nova extração</div>
        </div>
        <div className="lp-window-body">
          <div className="lp-map">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="lp-map-roads">
              <path d="M0 22 L100 34" />
              <path d="M0 58 L100 48" />
              <path d="M0 84 L100 78" />
              <path d="M18 0 L30 100" />
              <path d="M52 0 L46 100" />
              <path d="M82 0 L70 100" />
              <path className="lp-road-major" d="M0 70 C30 60 60 30 100 18" />
            </svg>
            {PINS.map((p, i) => (
              <span
                key={i}
                className="lp-pin"
                style={{ left: `${p.x}%`, top: `${p.y}%`, animationDelay: `${p.d}s` }}
              >
                <IconPin size={26} />
              </span>
            ))}
            <div className="lp-search-chip">
              <IconSearch size={14} /> dentista · Campinas, SP
            </div>
            <div className="lp-progress">
              <div className="lp-progress-bar" />
              <span>Extraindo… 24/30</span>
            </div>
          </div>

          <div className="lp-table">
            <div className="lp-table-head">
              <span>Estabelecimento</span>
              <span>Telefone</span>
              <span>Site</span>
            </div>
            {MOCK_ROWS.map((r, i) => (
              <div key={r.name} className="lp-row" style={{ animationDelay: `${1.2 + i * 0.35}s` }}>
                <span className="lp-row-name">
                  <b>{r.name}</b>
                  <small>{r.cat}</small>
                </span>
                <span className="lp-mono">{r.tel}</span>
                <span className={r.site ? 'lp-badge lp-badge-ok' : 'lp-badge'}>
                  {r.site ? 'Tem site' : 'Sem site'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="lp-float lp-float-a">
        <IconShield size={16} /> Opt-out respeitado
      </div>
      <div className="lp-float lp-float-b">
        <IconDownload size={16} /> mapaleads.xlsx
      </div>
    </div>
  );
}

/* ---------- dados das seções ---------- */
const STEPS = [
  {
    icon: <IconSearch size={22} />,
    title: 'Defina a busca',
    text: 'Informe o segmento (ex.: dentista), a cidade e quantos leads quer. Ou use seu CEP para achar empresas perto de você.',
  },
  {
    icon: <IconDatabase size={22} />,
    title: 'Acompanhe ao vivo',
    text: 'O navegador automatizado percorre o Google Maps e cada lead aparece na tela em tempo real. Dá para cancelar a qualquer momento.',
  },
  {
    icon: <IconDownload size={22} />,
    title: 'Filtre e exporte',
    text: 'Organize a base, marque quem está autorizado, filtre por telefone ou site e baixe em CSV ou Excel.',
  },
];

const FEATURES = [
  {
    icon: <IconCrosshair size={22} />,
    title: 'Busca por região ou CEP',
    text: 'Pesquise por cidade ou ao redor de um endereço. O CEP vira referência automaticamente.',
    wide: true,
  },
  {
    icon: <IconPhone size={22} />,
    title: 'Nome, telefone e endereço',
    text: 'Categoria, nota e número de avaliações no mesmo lugar.',
  },
  {
    icon: <IconGlobe size={22} />,
    title: 'Quem tem (e quem não tem) site',
    text: 'Selo em cada lead e filtro dedicado — ótimo para vender sites e marketing digital.',
  },
  {
    icon: <IconDatabase size={22} />,
    title: 'Sem duplicados',
    text: 'Mesmo nome e endereço? O lead é atualizado, não repetido.',
    wide: true,
  },
  {
    icon: <IconUsers size={22} />,
    title: 'Equipe com papéis',
    text: 'Administradores gerenciam usuários; operadores cuidam da operação.',
  },
  {
    icon: <IconDownload size={22} />,
    title: 'Exportação segura',
    text: 'CSV com acentos corretos e proteção contra injeção de fórmulas no Excel.',
    wide: true,
  },
];

const SECURITY = [
  'Senhas protegidas com scrypt e salt individual',
  'Sessão em cookie HttpOnly + SameSite estrito, com expiração em 12 h',
  'Limite de tentativas de login por IP e e-mail',
  'Proteção CSRF e cabeçalhos de segurança (CSP, HSTS)',
  'Cada usuário vê apenas as próprias buscas e leads',
  'Auditoria de logins, acessos negados, exportações e expurgos',
  'Marcação de leads autorizados e opt-out, com expurgo LGPD',
];

const FAQ = [
  {
    q: 'O MapaLeads envia mensagens para os leads?',
    a: 'Não. A plataforma apenas extrai e organiza os dados. A comunicação com os contatos é feita por você, fora do sistema.',
  },
  {
    q: 'Quantos leads posso extrair por busca?',
    a: 'De 1 a 60 por extração. Buscas idênticas não rodam em paralelo, e leads repetidos são atualizados em vez de duplicados.',
  },
  {
    q: 'É permitido usar esses dados para prospecção?',
    a: 'Depende do seu caso. Raspar o Google Maps pode contrariar os termos do Google, e o contato comercial exige base legal na LGPD. Por isso o sistema traz marcadores de autorização, opt-out e expurgo — eles ajudam a organizar, mas não substituem orientação jurídica.',
  },
  {
    q: 'Como o acesso é protegido?',
    a: 'Cada conta vê apenas os próprios dados. O login tem limite de tentativas, a sessão usa cookie HttpOnly e todas as ações sensíveis ficam no log de auditoria.',
  },
  {
    q: 'Em quais formatos posso exportar?',
    a: 'CSV (separado por ponto e vírgula, abre direto no Excel) e XLSX, respeitando os filtros que você aplicou.',
  },
];

/* ---------- componente ---------- */
export function Landing({ onEnter, onRegister }: LandingProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.classList.add('lp-js');

    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    let io: IntersectionObserver | null = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) {
              e.target.classList.add('lp-in');
              io?.unobserve(e.target);
            }
          }
        },
        { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
      );
      root.querySelectorAll('.lp-reveal').forEach((el) => io!.observe(el));
    } else {
      root.querySelectorAll('.lp-reveal').forEach((el) => el.classList.add('lp-in'));
    }

    return () => {
      window.removeEventListener('scroll', onScroll);
      io?.disconnect();
    };
  }, []);

  const go = () => {
    setMenuOpen(false);
    onEnter();
  };
  const signUp = () => {
    setMenuOpen(false);
    (onRegister ?? onEnter)();
  };

  return (
    <div className="lp" ref={rootRef}>
      <a className="lp-skip" href="#conteudo">
        Ir para o conteúdo
      </a>

      <header className={`lp-nav ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="lp-wrap lp-nav-inner">
          <a className="lp-logo" href="#topo" aria-label="MapaLeads — início">
            <span className="lp-logo-mark">
              <IconPin size={18} />
            </span>
            MapaLeads
          </a>

          <nav className={`lp-links ${menuOpen ? 'is-open' : ''}`} aria-label="Seções">
            <a href="#como-funciona" onClick={() => setMenuOpen(false)}>Como funciona</a>
            <a href="#recursos" onClick={() => setMenuOpen(false)}>Recursos</a>
            <a href="#seguranca" onClick={() => setMenuOpen(false)}>Segurança</a>
            <a href="#faq" onClick={() => setMenuOpen(false)}>Perguntas</a>
            <button type="button" className="lp-btn lp-btn-light lp-links-cta" onClick={go}>
              Entrar
            </button>
            <button type="button" className="lp-btn lp-btn-lime lp-links-cta" onClick={signUp}>
              Criar conta
            </button>
          </nav>

          <button type="button" className="lp-btn lp-btn-ghost lp-nav-cta" onClick={go}>
            Entrar
          </button>
          <button type="button" className="lp-btn lp-btn-lime lp-nav-cta" onClick={signUp}>
            Criar conta <IconArrow size={16} />
          </button>
          <button
            type="button"
            className="lp-burger"
            aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span /> <span />
          </button>
        </div>
      </header>

      <main id="conteudo">
        {/* HERO */}
        <section className="lp-hero" id="topo">
          <div className="lp-hero-bg" aria-hidden="true" />
          <div className="lp-wrap lp-hero-grid">
            <div className="lp-hero-copy">
              <span className="lp-eyebrow">
                <i /> Extrator de leads do Google Maps
              </span>
              <h1>
                Todo cliente em potencial da sua cidade,{' '}
                <em>numa só lista.</em>
              </h1>
              <p className="lp-lead">
                Busque qualquer segmento no Google Maps e receba nome, telefone, endereço, site e
                avaliações organizados, prontos para exportar — com controle de acesso e LGPD no
                centro do produto.
              </p>
              <div className="lp-cta-row">
                <button type="button" className="lp-btn lp-btn-lime lp-btn-lg" onClick={signUp}>
                  Criar minha conta <IconArrow size={18} />
                </button>
                <button type="button" className="lp-btn lp-btn-ghost lp-btn-lg" onClick={go}>
                  Já tenho acesso
                </button>
              </div>
              <ul className="lp-hero-facts">
                <li><IconCheck size={16} /> CSV e Excel</li>
                <li><IconCheck size={16} /> Tempo real</li>
                <li><IconCheck size={16} /> Auditoria completa</li>
              </ul>
            </div>
            <ProductMock />
          </div>

          <div className="lp-wrap">
            <dl className="lp-stats">
              <div><dt>1–60</dt><dd>leads por extração</dd></div>
              <div><dt>CSV · XLSX</dt><dd>exportação com filtros</dd></div>
              <div><dt>12 h</dt><dd>de sessão, com cookie seguro</dd></div>
              <div><dt>100%</dt><dd>das ações sensíveis auditadas</dd></div>
            </dl>
          </div>
        </section>

        {/* COMO FUNCIONA */}
        <section className="lp-section" id="como-funciona">
          <div className="lp-wrap">
            <div className="lp-head lp-reveal">
              <span className="lp-kicker">Como funciona</span>
              <h2>Da busca à planilha em três passos</h2>
              <p>Sem planilhas copiadas na mão, sem abrir cinquenta abas do mapa.</p>
            </div>
            <ol className="lp-steps">
              {STEPS.map((s, i) => (
                <li key={s.title} className="lp-step lp-reveal" style={{ transitionDelay: `${i * 80}ms` }}>
                  <span className="lp-step-num">0{i + 1}</span>
                  <span className="lp-icon">{s.icon}</span>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* RECURSOS */}
        <section className="lp-section lp-section-tint" id="recursos">
          <div className="lp-wrap">
            <div className="lp-head lp-reveal">
              <span className="lp-kicker">Recursos</span>
              <h2>Feito para quem prospecta todo dia</h2>
              <p>Tudo o que a rotina comercial pede, sem excesso.</p>
            </div>
            <div className="lp-bento">
              {FEATURES.map((f, i) => (
                <article
                  key={f.title}
                  className={`lp-card lp-reveal ${f.wide ? 'lp-wide' : ''}`}
                  style={{ transitionDelay: `${(i % 3) * 70}ms` }}
                >
                  <span className="lp-icon">{f.icon}</span>
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* SEGURANÇA */}
        <section className="lp-security" id="seguranca">
          <div className="lp-wrap lp-security-grid">
            <div className="lp-reveal">
              <span className="lp-kicker lp-kicker-lime">Segurança &amp; LGPD</span>
              <h2>Seus leads ficam atrás de uma porta trancada</h2>
              <p className="lp-security-lead">
                Cada conta acessa apenas os próprios dados — e tudo o que acontece fica registrado.
              </p>
              <ul className="lp-checks">
                {SECURITY.map((t) => (
                  <li key={t}>
                    <IconCheck size={16} /> {t}
                  </li>
                ))}
              </ul>
            </div>

            <div className="lp-audit lp-reveal" aria-hidden="true">
              <div className="lp-audit-head">
                <IconLock size={15} /> security_audit_logs
              </div>
              <ul>
                <li><b className="ok">success</b> auth.login <i>ana@empresa.com.br</i></li>
                <li><b className="ok">success</b> leads.export <i>xlsx · 42 leads</i></li>
                <li><b className="warn">denied</b> auth.login <i>tentativa inválida</i></li>
                <li><b className="warn">denied</b> access.denied <i>/api/security</i></li>
                <li><b className="ok">success</b> lgpd.purge <i>7 leads removidos</i></li>
                <li><b className="ok">success</b> auth.logout <i>sessão encerrada</i></li>
              </ul>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="lp-section" id="faq">
          <div className="lp-wrap lp-faq-wrap">
            <div className="lp-head lp-reveal">
              <span className="lp-kicker">Perguntas frequentes</span>
              <h2>O que você precisa saber</h2>
            </div>
            <div className="lp-faq lp-reveal">
              {FAQ.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA FINAL */}
        <section className="lp-final">
          <div className="lp-wrap">
            <div className="lp-final-card lp-reveal">
              <h2>Pronto para encher o funil?</h2>
              <p>Crie sua conta e faça sua primeira extração.</p>
              <div className="lp-cta-row lp-cta-center">
                <button type="button" className="lp-btn lp-btn-lime lp-btn-lg" onClick={signUp}>
                  Criar minha conta <IconArrow size={18} />
                </button>
                <button type="button" className="lp-btn lp-btn-ghost lp-btn-lg" onClick={go}>
                  Entrar
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap">
          <div className="lp-footer-top">
            <a className="lp-logo" href="#topo">
              <span className="lp-logo-mark"><IconPin size={18} /></span>
              MapaLeads
            </a>
            <nav aria-label="Rodapé">
              <a href="#como-funciona">Como funciona</a>
              <a href="#recursos">Recursos</a>
              <a href="#seguranca">Segurança</a>
              <a href="#faq">Perguntas</a>
            </nav>
          </div>
          <p className="lp-legal">
            Aviso legal: raspar o Google Maps pode violar os Termos de Serviço do Google, e usar os
            dados para contato comercial exige base legal (LGPD, Lei 13.709/2018). O uso e a
            responsabilidade jurídica são do usuário. Google e Google Maps são marcas de seus
            respectivos titulares; o MapaLeads não é afiliado ao Google.
          </p>
          <p className="lp-copy">© {new Date().getFullYear()} MapaLeads. Todos os direitos reservados.</p>
        </div>
      </footer>
    </div>
  );
}

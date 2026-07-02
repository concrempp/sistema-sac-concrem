// Monta o menu lateral, compartilhado por todas as páginas do sistema.
// Mudar a navegação (adicionar uma página nova, por exemplo) só precisa
// mexer aqui — não em cada arquivo .html.

const LINKS_MENU = [
  { href: '/', rotulo: 'Início' },
  { href: '/listagem', rotulo: 'Listagem de SACs' },
  { href: '/novo-sac', rotulo: '+ Novo SAC' },
];

function montarSidebar() {
  const container = document.getElementById('sidebar');
  if (!container) return;

  // Remove a barra final ("/novo-sac/" -> "/novo-sac") para comparar com
  // os links do menu independente de como a URL foi acessada.
  const caminhoAtual = window.location.pathname.replace(/\/$/, '') || '/';

  const linksHtml = LINKS_MENU.map((link) => {
    const linkNormalizado = link.href === '/' ? '/' : link.href.replace(/\/$/, '');
    const classeAtivo = caminhoAtual === linkNormalizado ? 'ativo' : '';
    return `<a href="${link.href}" class="${classeAtivo}">${link.rotulo}</a>`;
  }).join('');

  container.innerHTML = `
    <img src="/assets/logo-concrem.png" alt="Concrem" class="logo" />
    <nav>${linksHtml}</nav>
    <button type="button" id="botao-sair" class="botao-sair">Sair</button>
  `;

  // supabaseClient ainda não existe no momento em que este arquivo é
  // carregado (ele vem depois, no HTML) — mas como isso só roda quando a
  // pessoa clicar, e todos os scripts já terminaram de carregar bem antes
  // de qualquer clique ser possível, não tem problema.
  document.getElementById('botao-sair').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    window.location.href = '/login';
  });
}

montarSidebar();

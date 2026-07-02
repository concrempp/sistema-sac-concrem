// "Guarda" de autenticação — incluir esse script (depois de
// supabaseClient.js) em toda página que exige login.
//
// Importante: isso é só uma conveniência de navegação (evita mostrar a
// tela por um instante para quem não está logado, e manda pro /login). A
// segurança de verdade é imposta pelas regras de acesso (RLS) do banco,
// não por este script — alguém poderia desativar o JavaScript e contornar
// isso, mas não conseguiria ler/gravar dados sem estar autenticado de
// verdade, uma vez que as regras do banco exijam login.

supabaseClient.auth.getSession().then(({ data }) => {
  if (!data.session) {
    window.location.href = '/login';
  }
});

// Se a sessão terminar (logout, expiração) enquanto a página está aberta,
// redireciona também — por exemplo, se a pessoa deslogar em outra aba.
supabaseClient.auth.onAuthStateChange((evento, sessao) => {
  if (evento === 'SIGNED_OUT' || !sessao) {
    window.location.href = '/login';
  }
});

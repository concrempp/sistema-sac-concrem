// Lógica da tela de login (login.html).

const formLogin = document.getElementById('form-login');
const mensagemLoginEl = document.getElementById('mensagem');

function mostrarMensagemLogin(texto, tipo) {
  mensagemLoginEl.textContent = texto;
  mensagemLoginEl.className = tipo;
}

formLogin.addEventListener('submit', async (evento) => {
  evento.preventDefault();

  const email = document.getElementById('email').value.trim();
  const senha = document.getElementById('senha').value;
  const botao = formLogin.querySelector('button[type="submit"]');

  botao.disabled = true;
  mostrarMensagemLogin('Entrando...', '');

  const { error } = await supabaseClient.auth.signInWithPassword({ email, password: senha });

  if (error) {
    mostrarMensagemLogin('E-mail ou senha incorretos.', 'erro');
    botao.disabled = false;
    return;
  }

  window.location.href = '/';
});

// Se já tiver uma sessão ativa (por exemplo, abriu /login por engano estando
// logado), pula direto para o Início em vez de mostrar o formulário de novo.
supabaseClient.auth.getSession().then(({ data }) => {
  if (data.session) {
    window.location.href = '/';
  }
});

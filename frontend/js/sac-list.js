// Lógica da tela de listagem/busca de SACs (index.html).

const formFiltros = document.getElementById('form-filtros');
const corpoTabela = document.getElementById('corpo-tabela-sacs');
const mensagemListaEl = document.getElementById('mensagem');

function mostrarMensagemLista(texto, tipo) {
  mensagemListaEl.textContent = texto;
  mensagemListaEl.className = tipo;
}

// Formata "2026-07-01" -> "01/07/2026", sem passar por new Date() (evita
// problemas de fuso horário deslocando a data em um dia).
function formatarData(dataIso) {
  if (!dataIso) return '-';
  const [ano, mes, dia] = dataIso.split('-');
  return `${dia}/${mes}/${ano}`;
}

function formatarValor(valor) {
  if (valor === null || valor === undefined) return '-';
  return Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Escapa texto livre antes de inserir no HTML da tabela — sem isso, um
// cliente_empresa ou numero_reclamacao contendo algo como "<script>" seria
// executado na tela de quem visualizar a listagem.
function escaparHtml(texto) {
  const div = document.createElement('div');
  div.textContent = texto ?? '';
  return div.innerHTML;
}

// Preenche o dropdown de Ano com os anos que já aparecem na tabela `sac`,
// mais o ano atual (garantindo que ele sempre esteja disponível, mesmo
// antes de existir algum SAC cadastrado nele).
async function carregarAnosDisponiveis() {
  const selectAno = document.getElementById('filtro_ano');
  const anos = new Set([new Date().getFullYear()]);

  const { data, error } = await supabaseClient.from('sac').select('data_abertura');
  if (!error && data) {
    data.forEach((linha) => {
      if (linha.data_abertura) anos.add(Number(linha.data_abertura.slice(0, 4)));
    });
  }

  const anosOrdenados = Array.from(anos).sort((a, b) => b - a);
  selectAno.innerHTML =
    '<option value="">Todos</option>' +
    anosOrdenados.map((ano) => `<option value="${ano}">${ano}</option>`).join('');
}

async function buscarSacs() {
  mostrarMensagemLista('Buscando...', '');

  const ano = document.getElementById('filtro_ano').value.trim();
  const mes = document.getElementById('filtro_mes').value;
  const cliente = document.getElementById('filtro_cliente').value.trim();
  const status = document.getElementById('filtro_status').value;

  let consulta = supabaseClient.from('sac').select('*').order('data_abertura', { ascending: false });

  // O filtro de mês só faz sentido combinado com um ano (sem isso, seria
  // preciso comparar o mesmo mês em anos diferentes, o que a API do
  // Supabase não faz de forma simples com um filtro de intervalo de datas).
  if (ano) {
    if (mes) {
      const inicio = `${ano}-${mes}-01`;
      const proximoMes = Number(mes) === 12 ? 1 : Number(mes) + 1;
      const anoDoFim = Number(mes) === 12 ? Number(ano) + 1 : Number(ano);
      const fim = `${anoDoFim}-${String(proximoMes).padStart(2, '0')}-01`;
      consulta = consulta.gte('data_abertura', inicio).lt('data_abertura', fim);
    } else {
      consulta = consulta.gte('data_abertura', `${ano}-01-01`).lt('data_abertura', `${Number(ano) + 1}-01-01`);
    }
  }

  if (cliente) {
    consulta = consulta.ilike('cliente_empresa', `%${cliente}%`);
  }

  if (status) {
    consulta = consulta.eq('status', status);
  }

  const { data, error } = await consulta;

  if (error) {
    mostrarMensagemLista('Erro ao buscar SACs: ' + error.message, 'erro');
    corpoTabela.innerHTML = '';
    return;
  }

  mostrarMensagemLista('', '');
  renderizarTabela(data);
}

function renderizarTabela(sacs) {
  if (sacs.length === 0) {
    corpoTabela.innerHTML = '<tr><td colspan="9" style="padding: 12px;">Nenhum SAC encontrado com esses filtros.</td></tr>';
    return;
  }

  corpoTabela.innerHTML = sacs
    .map(
      (sac) => `
        <tr style="border-bottom: 1px solid #dfe3e8;">
          <td style="padding: 8px;">${sac.id}</td>
          <td style="padding: 8px;">${escaparHtml(sac.numero_reclamacao) || '-'}</td>
          <td style="padding: 8px;">${formatarData(sac.data_abertura)}</td>
          <td style="padding: 8px;">${escaparHtml(sac.cliente_empresa)}</td>
          <td style="padding: 8px;">${escaparHtml(sac.status)}</td>
          <td style="padding: 8px;">${escaparHtml(sac.analise)}</td>
          <td style="padding: 8px;">${formatarValor(sac.valor_pedido_reposicao)}</td>
          <td style="padding: 8px;">${sac.foi_resolvido ? 'Sim' : 'Não'}</td>
          <td style="padding: 8px;"><a href="/sac?id=${sac.id}">Ver / Anexar arquivo</a></td>
        </tr>
      `
    )
    .join('');
}

formFiltros.addEventListener('submit', (evento) => {
  evento.preventDefault();
  buscarSacs();
});

// Carrega as opções de ano e faz a busca inicial (sem filtros) assim que a página carrega.
carregarAnosDisponiveis().then(buscarSacs);

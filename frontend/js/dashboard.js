// Lógica da página "Início" (index.html): cards de resumo, gráficos de
// custo (por mês / cliente / tipo de reclamação) e uma tabela com os SACs
// mais recentes. Os gráficos usam a biblioteca Chart.js, carregada via CDN
// no próprio index.html — sem build, sem npm, mesma filosofia do resto do
// site.

const mensagemDashboardEl = document.getElementById('mensagem');
const NOMES_MESES = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
];

function mostrarMensagemDashboard(texto, tipo) {
  mensagemDashboardEl.textContent = texto;
  mensagemDashboardEl.className = tipo;
}

function formatarValor(valor) {
  return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatarData(dataIso) {
  if (!dataIso) return '-';
  const [ano, mes, dia] = dataIso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

function escaparHtml(texto) {
  const div = document.createElement('div');
  div.textContent = texto ?? '';
  return div.innerHTML;
}

// Preenche o dropdown de Ano com os anos que existem na tabela `sac`, mais
// o ano atual. Diferente da listagem, aqui o padrão já vem com o ano atual
// selecionado (faz mais sentido para um resumo/dashboard).
async function carregarAnosDisponiveis() {
  const selectAno = document.getElementById('filtro_ano_dashboard');
  const anoAtual = new Date().getFullYear();
  const anos = new Set([anoAtual]);

  const { data, error } = await supabaseClient.from('sac').select('data_abertura');
  if (!error && data) {
    data.forEach((linha) => {
      if (linha.data_abertura) anos.add(Number(linha.data_abertura.slice(0, 4)));
    });
  }

  const anosOrdenados = Array.from(anos).sort((a, b) => b - a);
  selectAno.innerHTML = anosOrdenados.map((ano) => `<option value="${ano}">${ano}</option>`).join('');
  selectAno.value = String(anoAtual);
}

// Soma valor_pedido_reposicao agrupado pela chave que a função `chaveFn`
// devolver para cada SAC (mês, cliente, tipo de reclamação, etc.).
function agruparPorSoma(sacs, chaveFn) {
  const mapa = new Map();
  sacs.forEach((sac) => {
    const chave = chaveFn(sac) || 'Não informado';
    const valorAtual = mapa.get(chave) || 0;
    mapa.set(chave, valorAtual + Number(sac.valor_pedido_reposicao || 0));
  });
  return mapa;
}

// Pega as N chaves com maior valor de um mapa chave->valor (usado para não
// poluir o gráfico de cliente/tipo com dezenas de barras).
function topN(mapa, n) {
  return Array.from(mapa.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
}

let graficoCustoMes = null;
let graficoCliente = null;
let graficoTipo = null;

function renderizarGraficoCustoMes(sacs) {
  const mapaPorMes = agruparPorSoma(sacs, (sac) => sac.data_abertura?.slice(5, 7));
  const valoresPorMes = NOMES_MESES.map((_, indice) => {
    const numeroMes = String(indice + 1).padStart(2, '0');
    return mapaPorMes.get(numeroMes) || 0;
  });

  if (graficoCustoMes) graficoCustoMes.destroy();
  graficoCustoMes = new Chart(document.getElementById('grafico-custo-mes'), {
    type: 'line',
    data: {
      labels: NOMES_MESES,
      datasets: [
        {
          label: 'Custo (R$)',
          data: valoresPorMes,
          borderColor: '#055226',
          backgroundColor: 'rgba(5, 82, 38, 0.15)',
          fill: true,
          tension: 0.3,
        },
      ],
    },
    options: {
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true } },
    },
  });
}

function renderizarGraficoBarras(canvasId, mapa, chartRefSetter) {
  const dados = topN(mapa, 10);
  const grafico = new Chart(document.getElementById(canvasId), {
    type: 'bar',
    data: {
      labels: dados.map(([chave]) => chave),
      datasets: [
        {
          label: 'Custo (R$)',
          data: dados.map(([, valor]) => valor),
          backgroundColor: '#055226',
        },
      ],
    },
    options: {
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true } },
    },
  });
  chartRefSetter(grafico);
}

function renderizarGraficoCliente(sacs) {
  if (graficoCliente) graficoCliente.destroy();
  const mapaPorCliente = agruparPorSoma(sacs, (sac) => sac.cliente_empresa);
  renderizarGraficoBarras('grafico-cliente', mapaPorCliente, (g) => (graficoCliente = g));
}

function renderizarGraficoTipo(sacs) {
  if (graficoTipo) graficoTipo.destroy();
  const mapaPorTipo = agruparPorSoma(sacs, (sac) => sac.tipo_reclamacao);
  renderizarGraficoBarras('grafico-tipo', mapaPorTipo, (g) => (graficoTipo = g));
}

// Alterna qual dos dois gráficos (cliente / tipo) fica visível — os dois já
// são renderizados de uma vez, só trocamos o `display` do canvas.
document.getElementById('aba-cliente').addEventListener('click', () => {
  document.getElementById('aba-cliente').classList.add('ativa');
  document.getElementById('aba-tipo').classList.remove('ativa');
  document.getElementById('grafico-cliente').style.display = 'block';
  document.getElementById('grafico-tipo').style.display = 'none';
  // Um gráfico do Chart.js renderizado enquanto o canvas estava escondido
  // (display: none) fica com tamanho 0 — precisa de um resize() manual ao
  // reaparecer, senão o gráfico não desenha nada mesmo depois de visível.
  if (graficoCliente) graficoCliente.resize();
});

document.getElementById('aba-tipo').addEventListener('click', () => {
  document.getElementById('aba-tipo').classList.add('ativa');
  document.getElementById('aba-cliente').classList.remove('ativa');
  document.getElementById('grafico-tipo').style.display = 'block';
  document.getElementById('grafico-cliente').style.display = 'none';
  if (graficoTipo) graficoTipo.resize();
});

function renderizarCartoes(sacs) {
  const custoTotal = sacs.reduce((soma, sac) => soma + Number(sac.valor_pedido_reposicao || 0), 0);
  const resolvidos = sacs.filter((sac) => sac.foi_resolvido).length;

  document.getElementById('cartao-total-sacs').textContent = sacs.length;
  document.getElementById('cartao-custo-total').textContent = formatarValor(custoTotal);
  document.getElementById('cartao-custo-medio').textContent = formatarValor(sacs.length ? custoTotal / sacs.length : 0);
  document.getElementById('cartao-resolvidos').textContent = `${resolvidos} / ${sacs.length}`;
}

async function renderizarTabelaRecentes() {
  const corpoTabela = document.getElementById('corpo-tabela-recentes');
  const { data, error } = await supabaseClient
    .from('sac')
    .select('*')
    .order('data_abertura', { ascending: false })
    .limit(10);

  if (error) {
    corpoTabela.innerHTML = '<tr><td colspan="6" style="padding: 12px;">Erro ao carregar SACs recentes.</td></tr>';
    return;
  }

  if (!data.length) {
    corpoTabela.innerHTML = '<tr><td colspan="6" style="padding: 12px;">Nenhum SAC cadastrado ainda.</td></tr>';
    return;
  }

  corpoTabela.innerHTML = data
    .map(
      (sac) => `
        <tr style="border-bottom: 1px solid var(--cor-borda);">
          <td style="padding: 8px;">${sac.id}</td>
          <td style="padding: 8px;">${escaparHtml(sac.cliente_empresa)}</td>
          <td style="padding: 8px;">${formatarData(sac.data_abertura)}</td>
          <td style="padding: 8px;">${escaparHtml(sac.status)}</td>
          <td style="padding: 8px;">${formatarValor(sac.valor_pedido_reposicao)}</td>
          <td style="padding: 8px;"><a href="/sac?id=${sac.id}">Ver</a></td>
        </tr>
      `
    )
    .join('');
}

async function carregarDashboard() {
  mostrarMensagemDashboard('Carregando...', '');

  const ano = document.getElementById('filtro_ano_dashboard').value;
  const { data: sacs, error } = await supabaseClient
    .from('sac')
    .select('*')
    .gte('data_abertura', `${ano}-01-01`)
    .lt('data_abertura', `${Number(ano) + 1}-01-01`);

  if (error) {
    mostrarMensagemDashboard('Erro ao carregar dados: ' + error.message, 'erro');
    return;
  }

  mostrarMensagemDashboard('', '');
  renderizarCartoes(sacs);
  renderizarGraficoCustoMes(sacs);
  renderizarGraficoCliente(sacs);
  renderizarGraficoTipo(sacs);
}

document.getElementById('filtro_ano_dashboard').addEventListener('change', carregarDashboard);
document.getElementById('aba-cliente').classList.add('ativa');

carregarAnosDisponiveis().then(carregarDashboard);
renderizarTabelaRecentes();

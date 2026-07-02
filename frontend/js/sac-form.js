// Lógica da tela de cadastro de novo SAC (novo-sac.html).

const form = document.getElementById('form-novo-sac');
const listaCausasEl = document.getElementById('lista-causas');
const mensagemEl = document.getElementById('mensagem');
const botaoSalvar = form.querySelector('button[type="submit"]');

// Data de abertura já vem preenchida com o dia de hoje, para agilizar o
// preenchimento (o usuário só muda se estiver lançando um SAC atrasado).
document.getElementById('data_abertura').valueAsDate = new Date();

// Carrega as causas cadastradas na tabela `causa` e monta um checkbox para
// cada uma. Se o Supabase adicionar/remover causas no futuro, esta tela
// acompanha automaticamente, sem precisar mexer no HTML.
async function carregarCausas() {
  const { data, error } = await supabaseClient
    .from('causa')
    .select('id, nome')
    .order('id');

  if (error) {
    mostrarMensagem('Erro ao carregar lista de causas: ' + error.message, 'erro');
    return;
  }

  listaCausasEl.innerHTML = data
    .map(
      (causa) => `
        <label>
          <input type="checkbox" name="causa" value="${causa.id}" />
          ${causa.nome}
        </label>
      `
    )
    .join('');
}

function mostrarMensagem(texto, tipo) {
  mensagemEl.textContent = texto;
  mensagemEl.className = tipo; // 'sucesso' ou 'erro' (classes definidas em style.css)
}

// Converte string vazia em null, para não gravar "" em colunas numéricas/opcionais.
function vazioParaNull(valor) {
  return valor === '' ? null : valor;
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();

  // Mesma proteção contra duplo clique usada em upload-teste.js: sem isso,
  // clicar duas vezes em "Salvar SAC" cria dois registros iguais.
  if (botaoSalvar.disabled) return;
  botaoSalvar.disabled = true;
  mostrarMensagem('', '');

  const dados = new FormData(form);
  const causasSelecionadas = dados.getAll('causa').map(Number);

  const novoSac = {
    numero_reclamacao: vazioParaNull(dados.get('numero_reclamacao')),
    data_abertura: dados.get('data_abertura'),
    cliente_empresa: dados.get('cliente_empresa'),
    obra_local: vazioParaNull(dados.get('obra_local')),
    representante: vazioParaNull(dados.get('representante')),
    segmento: vazioParaNull(dados.get('segmento')),
    numero_pedido_venda: vazioParaNull(dados.get('numero_pedido_venda')),
    numero_pedido_reposicao: vazioParaNull(dados.get('numero_pedido_reposicao')),
    tipo_reclamacao: vazioParaNull(dados.get('tipo_reclamacao')),
    quantidade_produtos: dados.get('quantidade_produtos') === '' ? null : Number(dados.get('quantidade_produtos')),
    analise: dados.get('analise'),
    responsavel_custo: vazioParaNull(dados.get('responsavel_custo')),
    valor_pedido_reposicao:
      dados.get('valor_pedido_reposicao') === '' ? null : Number(dados.get('valor_pedido_reposicao')),
    status: dados.get('status'),
    cidade: vazioParaNull(dados.get('cidade')),
    estado: dados.get('estado') ? dados.get('estado').toUpperCase() : null,
    foi_resolvido: dados.get('foi_resolvido') === 'on',
    observacoes: vazioParaNull(dados.get('observacoes')),
  };

  // 1) Grava o SAC e pega o id gerado (precisamos dele para linkar as causas
  // e para o upload de arquivos logo abaixo).
  const { data: sacCriado, error: erroSac } = await supabaseClient
    .from('sac')
    .insert(novoSac)
    .select('id')
    .single();

  if (erroSac) {
    mostrarMensagem('Erro ao salvar o SAC: ' + erroSac.message, 'erro');
    botaoSalvar.disabled = false;
    return;
  }

  // Dali para frente o SAC já existe no banco — não reabilitamos mais o
  // botão "Salvar SAC", para não gerar um segundo SAC duplicado clicando de
  // novo. Quem quiser cadastrar outro usa o link "Cadastrar outro SAC".
  sacIdAtual = sacCriado.id;

  // 2) Grava as causas selecionadas na tabela associativa sac_causa.
  if (causasSelecionadas.length > 0) {
    const vinculos = causasSelecionadas.map((causaId) => ({
      sac_id: sacCriado.id,
      causa_id: causaId,
    }));

    const { error: erroCausas } = await supabaseClient.from('sac_causa').insert(vinculos);

    if (erroCausas) {
      mostrarMensagem(
        `SAC #${sacCriado.id} foi salvo, mas houve erro ao vincular as causas: ` + erroCausas.message,
        'erro'
      );
      revelarSecaoUpload();
      return;
    }
  }

  mostrarMensagem(`SAC #${sacCriado.id} salvo com sucesso! Anexe arquivos abaixo, se quiser.`, 'sucesso');
  revelarSecaoUpload();
});

// ----------------------------------------------------------------------------
// Upload de arquivos, liberado depois que o SAC é salvo.
// ----------------------------------------------------------------------------

let sacIdAtual = null;

function revelarSecaoUpload() {
  document.getElementById('secao-upload').style.display = 'block';
}

document.getElementById('botao-enviar-arquivo').addEventListener('click', async () => {
  const arquivoInput = document.getElementById('upload_arquivo');
  const tipo = document.getElementById('upload_tipo').value;
  const botaoEnviarArquivo = document.getElementById('botao-enviar-arquivo');
  const mensagemUploadEl = document.getElementById('mensagem-upload');

  if (!arquivoInput.files[0]) {
    mensagemUploadEl.textContent = 'Escolha um arquivo antes de enviar.';
    mensagemUploadEl.className = 'erro';
    return;
  }

  if (botaoEnviarArquivo.disabled) return;
  botaoEnviarArquivo.disabled = true;
  mensagemUploadEl.textContent = 'Enviando...';
  mensagemUploadEl.className = '';

  try {
    const resultado = await enviarDocumento(sacIdAtual, tipo, arquivoInput.files[0]);
    mensagemUploadEl.textContent = '';
    mensagemUploadEl.className = '';

    const item = document.createElement('li');
    item.textContent = `${resultado.nome_no_drive} enviado com sucesso.`;
    document.getElementById('lista-arquivos-enviados').appendChild(item);
    arquivoInput.value = '';
  } catch (erro) {
    mensagemUploadEl.textContent = 'Erro ao enviar: ' + erro.message;
    mensagemUploadEl.className = 'erro';
  } finally {
    botaoEnviarArquivo.disabled = false;
  }
});

carregarCausas();

// Lógica da tela de detalhe do SAC (sac.html): mostra os dados básicos,
// lista os documentos já anexados (com link para o Drive), e permite
// anexar novos arquivos. Não é a tela de edição do SAC — os campos aqui
// são só leitura por enquanto.

const parametrosUrl = new URLSearchParams(window.location.search);
const sacId = parametrosUrl.get('id');

const tituloEl = document.getElementById('titulo-sac');
const dadosEl = document.getElementById('dados-sac');
const listaDocumentosEl = document.getElementById('lista-documentos');
const mensagemEl = document.getElementById('mensagem');

function mostrarMensagem(texto, tipo) {
  mensagemEl.textContent = texto;
  mensagemEl.className = tipo;
}

// Mesma proteção contra HTML malicioso usada em sac-list.js: campos de
// texto livre (cliente_empresa, numero_reclamacao, nome_arquivo) precisam
// ser escapados antes de entrar no innerHTML da página.
function escaparHtml(texto) {
  const div = document.createElement('div');
  div.textContent = texto ?? '';
  return div.innerHTML;
}

function formatarData(dataIso) {
  if (!dataIso) return '-';
  const [ano, mes, dia] = dataIso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

function formatarValor(valor) {
  if (valor === null || valor === undefined) return '-';
  return Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

async function carregarSac() {
  if (!sacId) {
    tituloEl.textContent = 'SAC não informado';
    mostrarMensagem('Nenhum ID de SAC foi informado na URL.', 'erro');
    return;
  }

  const { data: sac, error } = await supabaseClient.from('sac').select('*').eq('id', sacId).single();

  if (error || !sac) {
    tituloEl.textContent = 'SAC não encontrado';
    mostrarMensagem('Não foi possível carregar esse SAC.', 'erro');
    return;
  }

  tituloEl.textContent = `SAC #${sac.id} — ${escaparHtml(sac.cliente_empresa)}`;
  dadosEl.innerHTML = `
    <p><strong>Nº reclamação:</strong> ${escaparHtml(sac.numero_reclamacao) || '-'}</p>
    <p><strong>Data de abertura:</strong> ${formatarData(sac.data_abertura)}</p>
    <p><strong>Status:</strong> ${escaparHtml(sac.status)}</p>
    <p><strong>Análise:</strong> ${escaparHtml(sac.analise)}</p>
    <p><strong>Tipo de reclamação:</strong> ${escaparHtml(sac.tipo_reclamacao) || '-'}</p>
    <p><strong>Valor do pedido de reposição:</strong> ${formatarValor(sac.valor_pedido_reposicao)}</p>
  `;
}

async function carregarDocumentos() {
  const { data, error } = await supabaseClient
    .from('documento')
    .select('*')
    .eq('sac_id', sacId)
    .order('data_upload', { ascending: false });

  if (error) {
    listaDocumentosEl.innerHTML = '<li>Erro ao carregar documentos.</li>';
    return;
  }

  if (!data.length) {
    listaDocumentosEl.innerHTML = '<li>Nenhum documento anexado ainda.</li>';
  } else {
    listaDocumentosEl.innerHTML = data
      .map(
        (doc) => `
          <li>
            <a href="https://drive.google.com/file/d/${encodeURIComponent(doc.drive_file_id)}/view" target="_blank" rel="noopener">
              ${escaparHtml(doc.nome_arquivo)}
            </a>
            (${escaparHtml(doc.tipo)}) — ${formatarData(doc.data_upload)}
            <button
              type="button"
              class="link-perigo botao-excluir-documento"
              data-documento-id="${doc.id}"
              data-drive-file-id="${escaparHtml(doc.drive_file_id)}"
              data-nome-arquivo="${escaparHtml(doc.nome_arquivo)}"
            >Excluir</button>
          </li>
        `
      )
      .join('');
  }

  carregarCarrosselFotos(data);
}

// ----------------------------------------------------------------------------
// Carrossel de fotos — busca os bytes de cada documento do tipo "Foto" pela
// Edge Function `ver-documento` (os arquivos ficam num Drive privado, então
// um <img src="link do drive"> direto não funcionaria).
// ----------------------------------------------------------------------------

let fotosCarrossel = [];
let indiceFotoAtual = 0;
let intervaloAutoplay = null;

// Avança a foto sozinho a cada 3 segundos, como no exemplo de carrossel que
// você mandou — só roda com 2 ou mais fotos, e para quando o mouse está em
// cima do carrossel (ouvintes de mouseenter/mouseleave logo abaixo).
function iniciarAutoplay() {
  pararAutoplay();
  if (fotosCarrossel.length < 2) return;
  intervaloAutoplay = setInterval(() => {
    indiceFotoAtual = (indiceFotoAtual + 1) % fotosCarrossel.length;
    mostrarFotoAtual();
  }, 3000);
}

function pararAutoplay() {
  if (intervaloAutoplay) {
    clearInterval(intervaloAutoplay);
    intervaloAutoplay = null;
  }
}

const containerCarrosselFotos = document.getElementById('carrossel-fotos');
containerCarrosselFotos.addEventListener('mouseenter', pararAutoplay);
containerCarrosselFotos.addEventListener('mouseleave', iniciarAutoplay);

async function buscarImagemComoBlobUrl(driveFileId) {
  const resposta = await fetch(
    `${SUPABASE_URL}/functions/v1/ver-documento?drive_file_id=${encodeURIComponent(driveFileId)}`,
    {
      headers: {
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        apikey: SUPABASE_ANON_KEY,
      },
    }
  );
  if (!resposta.ok) {
    throw new Error('Falha ao carregar a imagem.');
  }
  const blob = await resposta.blob();
  return URL.createObjectURL(blob);
}

async function carregarCarrosselFotos(documentos) {
  pararAutoplay();

  // Libera da memória as imagens carregadas antes de montar a lista nova
  // (evita acumular URLs de blob "esquecidas" a cada upload).
  fotosCarrossel.forEach((foto) => URL.revokeObjectURL(foto.url));
  fotosCarrossel = [];
  indiceFotoAtual = 0;

  const containerCarrossel = document.getElementById('carrossel-fotos');
  const mensagemVazio = document.getElementById('carrossel-vazio');
  const fotos = (documentos || []).filter((doc) => doc.tipo === 'Foto');

  if (fotos.length === 0) {
    containerCarrossel.style.display = 'none';
    mensagemVazio.textContent = 'Nenhuma foto anexada ainda.';
    mensagemVazio.style.display = 'block';
    return;
  }

  mensagemVazio.textContent = 'Carregando fotos...';
  mensagemVazio.style.display = 'block';
  containerCarrossel.style.display = 'none';

  for (const foto of fotos) {
    try {
      const url = await buscarImagemComoBlobUrl(foto.drive_file_id);
      fotosCarrossel.push({ url, nome: foto.nome_arquivo });
    } catch (erro) {
      console.error('Erro ao carregar foto:', foto.nome_arquivo, erro);
    }
  }

  if (fotosCarrossel.length === 0) {
    mensagemVazio.textContent = 'Não foi possível carregar as fotos.';
    return;
  }

  mensagemVazio.style.display = 'none';
  containerCarrossel.style.display = 'block';
  mostrarFotoAtual();
  iniciarAutoplay();
}

function mostrarFotoAtual() {
  const foto = fotosCarrossel[indiceFotoAtual];
  const imagemEl = document.getElementById('carrossel-imagem');
  imagemEl.src = foto.url;
  imagemEl.alt = foto.nome;
  document.getElementById('carrossel-contador').textContent = `${indiceFotoAtual + 1} / ${fotosCarrossel.length}`;
}

document.getElementById('carrossel-anterior').addEventListener('click', () => {
  if (fotosCarrossel.length === 0) return;
  indiceFotoAtual = (indiceFotoAtual - 1 + fotosCarrossel.length) % fotosCarrossel.length;
  mostrarFotoAtual();
  iniciarAutoplay(); // reinicia a contagem de 3s a partir de uma navegação manual
});

document.getElementById('carrossel-proxima').addEventListener('click', () => {
  if (fotosCarrossel.length === 0) return;
  indiceFotoAtual = (indiceFotoAtual + 1) % fotosCarrossel.length;
  mostrarFotoAtual();
  iniciarAutoplay();
});

document.getElementById('botao-enviar-arquivo').addEventListener('click', async () => {
  const arquivoInput = document.getElementById('upload_arquivo');
  const tipo = document.getElementById('upload_tipo').value;
  const botao = document.getElementById('botao-enviar-arquivo');

  if (!sacId) return;

  if (!arquivoInput.files[0]) {
    mostrarMensagem('Escolha um arquivo antes de enviar.', 'erro');
    return;
  }

  if (botao.disabled) return;
  botao.disabled = true;
  mostrarMensagem('Enviando...', '');

  try {
    const resultado = await enviarDocumento(sacId, tipo, arquivoInput.files[0]);
    mostrarMensagem(`Arquivo "${resultado.nome_no_drive}" enviado com sucesso!`, 'sucesso');
    arquivoInput.value = '';
    carregarDocumentos();
  } catch (erro) {
    mostrarMensagem('Erro ao enviar: ' + erro.message, 'erro');
  } finally {
    botao.disabled = false;
  }
});

// ----------------------------------------------------------------------------
// Excluir um documento (Drive + banco).
// ----------------------------------------------------------------------------

// Um único ouvinte na lista inteira, em vez de um por botão — assim
// continua funcionando mesmo depois que a lista é reconstruída a cada
// upload/exclusão (os botões antigos, com seus ouvintes, deixam de
// existir; um novo innerHTML não teria ouvinte nenhum se não fosse assim).
listaDocumentosEl.addEventListener('click', async (evento) => {
  const botao = evento.target.closest('.botao-excluir-documento');
  if (!botao) return;

  const documentoId = botao.dataset.documentoId;
  const driveFileId = botao.dataset.driveFileId;
  const nomeArquivo = botao.dataset.nomeArquivo;

  const confirmado = confirm(`Excluir o arquivo "${nomeArquivo}"? Essa ação não pode ser desfeita.`);
  if (!confirmado) return;

  botao.disabled = true;
  botao.textContent = 'Excluindo...';

  try {
    await excluirArquivoNoDrive(driveFileId);

    const { error } = await supabaseClient.from('documento').delete().eq('id', documentoId);
    if (error) throw new Error(error.message);

    mostrarMensagem(`Arquivo "${nomeArquivo}" excluído.`, 'sucesso');
    carregarDocumentos();
  } catch (erro) {
    mostrarMensagem('Erro ao excluir o arquivo: ' + erro.message, 'erro');
    botao.disabled = false;
    botao.textContent = 'Excluir';
  }
});

// ----------------------------------------------------------------------------
// Excluir o SAC inteiro (todos os documentos no Drive + o registro do SAC).
// ----------------------------------------------------------------------------

document.getElementById('botao-excluir-sac').addEventListener('click', async () => {
  if (!sacId) return;

  const { data: documentos, error: erroDocumentos } = await supabaseClient
    .from('documento')
    .select('id, drive_file_id, nome_arquivo')
    .eq('sac_id', sacId);

  if (erroDocumentos) {
    mostrarMensagem('Erro ao verificar documentos antes de excluir: ' + erroDocumentos.message, 'erro');
    return;
  }

  const confirmado = confirm(
    `Excluir o SAC #${sacId}? Isso vai apagar também os ${documentos.length} arquivo(s) anexados no Drive. Essa ação não pode ser desfeita.`
  );
  if (!confirmado) return;

  const botao = document.getElementById('botao-excluir-sac');
  botao.disabled = true;
  botao.textContent = 'Excluindo...';

  try {
    // Apaga cada arquivo do Drive primeiro. Se um falhar, avisa mas segue
    // tentando os outros — melhor excluir o SAC com algum arquivo órfão no
    // Drive do que travar a exclusão inteira por causa de um arquivo só.
    // As falhas são acumuladas para avisar na tela no final, em vez de só
    // ficarem no console (onde ninguém vê durante o uso normal).
    const falhas = [];
    for (const doc of documentos) {
      try {
        await excluirArquivoNoDrive(doc.drive_file_id);
      } catch (erro) {
        console.error(`Falha ao excluir "${doc.nome_arquivo}" do Drive:`, erro);
        falhas.push(doc.nome_arquivo);
      }
    }

    // Apaga o SAC — as linhas em sac_causa e documento são removidas
    // automaticamente pelo "on delete cascade" definido no schema.
    const { error: erroSac } = await supabaseClient.from('sac').delete().eq('id', sacId);
    if (erroSac) throw new Error(erroSac.message);

    if (falhas.length > 0) {
      alert(
        `SAC excluído, mas ${falhas.length} arquivo(s) não puderam ser removidos do Drive (ficaram órfãos lá): ${falhas.join(', ')}`
      );
    } else {
      alert('SAC excluído com sucesso, incluindo os arquivos no Drive.');
    }
    window.location.href = '/listagem';
  } catch (erro) {
    mostrarMensagem('Erro ao excluir o SAC: ' + erro.message, 'erro');
    botao.disabled = false;
    botao.textContent = 'Excluir este SAC';
  }
});

carregarSac();
carregarDocumentos();

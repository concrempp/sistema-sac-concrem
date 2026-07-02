// Edge Function: upload-documento
//
// Recebe um arquivo do frontend (multipart/form-data com campos `file`,
// `sac_id` e `tipo`), sobe esse arquivo para o Google Drive dentro da
// hierarquia Ano/Mês/Cliente (criando as pastas que faltarem), renomeia o
// arquivo para o padrão "Cliente_NumeroPedido_sequencial" e grava a
// referência na tabela `documento` do Supabase.
//
// Não usa nenhuma biblioteca externa (nem googleapis, nem supabase-js) —
// só fetch e Web Crypto, que já vêm prontos no Deno. Menos peças, menos
// coisa para quebrar.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// ----------------------------------------------------------------------------
// Autenticação com a service account do Google (sem delegação de domínio:
// a pasta raiz do Drive foi compartilhada diretamente com o e-mail da
// service account, então ela age como ela mesma, não como outro usuário).
// ----------------------------------------------------------------------------

function base64Url(bytes: Uint8Array): string {
  let binario = '';
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function importarChavePrivada(pem: string): Promise<CryptoKey> {
  const conteudo = pem
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replace(/\s/g, '');
  const bytes = Uint8Array.from(atob(conteudo), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey(
    'pkcs8',
    bytes.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
}

async function obterAccessToken(clientEmail: string, chavePrivadaBruta: string): Promise<string> {
  // Alguns lugares onde se cola a chave guardam "\n" como texto literal em
  // vez de quebra de linha real — o replace abaixo cobre os dois casos.
  const chavePrivada = chavePrivadaBruta.replace(/\\n/g, '\n');

  const cabecalho = { alg: 'RS256', typ: 'JWT' };
  const agora = Math.floor(Date.now() / 1000);
  const alegacoes = {
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/drive',
    aud: 'https://oauth2.googleapis.com/token',
    iat: agora,
    exp: agora + 3600,
  };

  const encoder = new TextEncoder();
  const cabecalhoCodificado = base64Url(encoder.encode(JSON.stringify(cabecalho)));
  const alegacoesCodificadas = base64Url(encoder.encode(JSON.stringify(alegacoes)));
  const tokenSemAssinatura = `${cabecalhoCodificado}.${alegacoesCodificadas}`;

  const chave = await importarChavePrivada(chavePrivada);
  const assinaturaBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    chave,
    encoder.encode(tokenSemAssinatura)
  );
  const assinatura = base64Url(new Uint8Array(assinaturaBuffer));
  const jwt = `${tokenSemAssinatura}.${assinatura}`;

  const resposta = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  const dados = await resposta.json();
  if (!resposta.ok) {
    throw new Error(`Falha ao autenticar no Google: ${JSON.stringify(dados)}`);
  }
  return dados.access_token as string;
}

// ----------------------------------------------------------------------------
// Google Drive: criar/localizar pastas e subir arquivos.
// ----------------------------------------------------------------------------

async function encontrarOuCriarPasta(
  nome: string,
  pastaPaiId: string,
  accessToken: string
): Promise<string> {
  const nomeEscapado = nome.replace(/'/g, "\\'");
  const consulta = encodeURIComponent(
    `name = '${nomeEscapado}' and '${pastaPaiId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );

  // supportsAllDrives + includeItemsFromAllDrives são obrigatórios na API do
  // Drive quando se trabalha com Drives Compartilhados (não pastas comuns).
  const buscaResp = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${consulta}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const busca = await buscaResp.json();
  if (!buscaResp.ok) {
    throw new Error(`Erro ao procurar a pasta "${nome}" no Drive: ${JSON.stringify(busca)}`);
  }
  if (busca.files && busca.files.length > 0) {
    return busca.files[0].id;
  }

  const criarResp = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: nome,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [pastaPaiId],
      }),
    }
  );
  const criada = await criarResp.json();
  if (!criarResp.ok) {
    throw new Error(`Erro ao criar a pasta "${nome}" no Drive: ${JSON.stringify(criada)}`);
  }
  return criada.id;
}

async function enviarArquivoParaDrive(
  nomeNoDrive: string,
  pastaId: string,
  arquivo: File,
  accessToken: string
): Promise<string> {
  const boundary = 'sac-concrem-boundary';
  const metadados = { name: nomeNoDrive, parents: [pastaId] };

  const parteInicial =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadados) +
    `\r\n--${boundary}\r\n` +
    `Content-Type: ${arquivo.type || 'application/octet-stream'}\r\n\r\n`;
  const parteFinal = `\r\n--${boundary}--`;

  const bytesArquivo = new Uint8Array(await arquivo.arrayBuffer());
  const corpo = new Blob([parteInicial, bytesArquivo, parteFinal]);

  const resposta = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: corpo,
    }
  );
  const resultado = await resposta.json();
  if (!resposta.ok) {
    throw new Error(`Erro ao enviar o arquivo para o Drive: ${JSON.stringify(resultado)}`);
  }
  return resultado.id as string;
}

// ----------------------------------------------------------------------------
// Utilitários de nomenclatura.
// ----------------------------------------------------------------------------

// Remove acentos e qualquer caractere que não seja letra/número, para o
// nome do arquivo ficar limpo (ex: "Leroy Merlin" -> "LeroyMerlin").
function sanitizarParaNomeArquivo(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-zA-Z0-9]/g, '');
}

function extrairExtensao(nomeOriginal: string): string {
  const posicao = nomeOriginal.lastIndexOf('.');
  return posicao >= 0 ? nomeOriginal.slice(posicao) : '';
}

function paddearSequencial(numero: number): string {
  return String(numero).padStart(2, '0');
}

// ----------------------------------------------------------------------------
// Handler principal.
// ----------------------------------------------------------------------------

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const formData = await req.formData();
    const arquivo = formData.get('file');
    const sacId = formData.get('sac_id');
    const tipo = formData.get('tipo');

    if (!(arquivo instanceof File) || !sacId || !tipo) {
      return jsonResponse({ error: 'Campos obrigatórios: file, sac_id, tipo.' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const rootFolderId = Deno.env.get('GOOGLE_DRIVE_ROOT_FOLDER_ID');
    const clientEmail = Deno.env.get('GOOGLE_CLIENT_EMAIL');
    const chavePrivadaBruta = Deno.env.get('GOOGLE_PRIVATE_KEY');

    // Checagem explícita: se algum secret não estiver configurado no painel
    // do Supabase, o erro deixa claro qual nome está faltando, em vez de um
    // erro genérico do tipo "Cannot read properties of undefined".
    const secretsFaltando = [
      !supabaseUrl && 'SUPABASE_URL',
      !serviceRoleKey && 'SUPABASE_SERVICE_ROLE_KEY',
      !rootFolderId && 'GOOGLE_DRIVE_ROOT_FOLDER_ID',
      !clientEmail && 'GOOGLE_CLIENT_EMAIL',
      !chavePrivadaBruta && 'GOOGLE_PRIVATE_KEY',
    ].filter(Boolean);

    if (secretsFaltando.length > 0) {
      return jsonResponse(
        { error: `Secrets não configurados na Edge Function: ${secretsFaltando.join(', ')}` },
        500
      );
    }

    const cabecalhosSupabase = {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    };

    // 1) Busca os dados do SAC (cliente, pedido, data de abertura) no banco.
    const sacResp = await fetch(
      `${supabaseUrl}/rest/v1/sac?id=eq.${sacId}&select=cliente_empresa,numero_pedido_venda,data_abertura`,
      { headers: cabecalhosSupabase }
    );
    const sacLinhas = await sacResp.json();
    if (!sacResp.ok || !sacLinhas.length) {
      return jsonResponse({ error: `SAC #${sacId} não encontrado.` }, 404);
    }
    const sac = sacLinhas[0];
    const [ano, mes] = String(sac.data_abertura).split('-'); // "2026-07-01" -> ["2026", "07"]

    // 2) Autentica no Google e garante a hierarquia de pastas Ano > Mês > Cliente.
    const accessToken = await obterAccessToken(clientEmail!, chavePrivadaBruta!);
    const pastaAno = await encontrarOuCriarPasta(ano, rootFolderId!, accessToken);
    const pastaMes = await encontrarOuCriarPasta(mes, pastaAno, accessToken);
    const pastaCliente = await encontrarOuCriarPasta(sac.cliente_empresa, pastaMes, accessToken);

    // 3) Descobre o próximo número sequencial contando os documentos já
    // existentes deste SAC (independente do tipo de documento).
    const contagemResp = await fetch(
      `${supabaseUrl}/rest/v1/documento?sac_id=eq.${sacId}&select=id`,
      { headers: cabecalhosSupabase }
    );
    const documentosExistentes = await contagemResp.json();
    if (!contagemResp.ok) {
      return jsonResponse({ error: `Erro ao consultar documentos existentes: ${JSON.stringify(documentosExistentes)}` }, 500);
    }
    const sequencial = paddearSequencial(documentosExistentes.length + 1);

    // 4) Monta o nome final: Cliente_NumeroPedido_sequencial.extensao
    const clienteSanitizado = sanitizarParaNomeArquivo(sac.cliente_empresa);
    const pedido = sac.numero_pedido_venda
      ? sanitizarParaNomeArquivo(String(sac.numero_pedido_venda))
      : 'SemPedido';
    const extensao = extrairExtensao(arquivo.name);
    const nomeNoDrive = `${clienteSanitizado}_Pedido${pedido}_${sequencial}${extensao}`;

    // 5) Envia o arquivo para o Drive.
    const driveFileId = await enviarArquivoParaDrive(nomeNoDrive, pastaCliente, arquivo, accessToken);

    // 6) Grava o registro do documento no Supabase.
    const caminhoPasta = `${ano}/${mes}/${sac.cliente_empresa}`;
    const documentoResp = await fetch(`${supabaseUrl}/rest/v1/documento`, {
      method: 'POST',
      headers: {
        ...cabecalhosSupabase,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        sac_id: Number(sacId),
        nome_arquivo: arquivo.name,
        tipo,
        drive_file_id: driveFileId,
        drive_folder_path: caminhoPasta,
      }),
    });
    const documentoCriado = await documentoResp.json();
    if (!documentoResp.ok) {
      return jsonResponse(
        { error: `Arquivo enviado ao Drive, mas falhou ao salvar no banco: ${JSON.stringify(documentoCriado)}` },
        500
      );
    }

    return jsonResponse({ success: true, documento: documentoCriado[0], nome_no_drive: nomeNoDrive });
  } catch (erro) {
    return jsonResponse({ error: (erro as Error).message }, 500);
  }
});

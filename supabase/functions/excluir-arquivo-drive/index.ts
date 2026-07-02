// Edge Function: excluir-arquivo-drive
//
// Recebe um `drive_file_id` (via query string) e move esse arquivo para a
// lixeira do Google Drive, autenticando como a service account. Só cuida
// do lado do Drive — apagar a linha correspondente na tabela `documento` é
// feito separadamente pelo frontend, direto via cliente Supabase.
//
// As funções de autenticação abaixo são as mesmas de upload-documento e
// ver-documento — duplicadas aqui pelo mesmo motivo (cada Edge Function é
// um arquivo único, colado no editor do painel do Supabase).

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'DELETE, OPTIONS',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const driveFileId = url.searchParams.get('drive_file_id');

    if (!driveFileId) {
      return jsonResponse({ error: 'Parâmetro obrigatório: drive_file_id' }, 400);
    }

    const clientEmail = Deno.env.get('GOOGLE_CLIENT_EMAIL');
    const chavePrivadaBruta = Deno.env.get('GOOGLE_PRIVATE_KEY');

    if (!clientEmail || !chavePrivadaBruta) {
      return jsonResponse(
        { error: 'Secrets não configurados na Edge Function: GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY' },
        500
      );
    }

    const accessToken = await obterAccessToken(clientEmail, chavePrivadaBruta);
    // "fields=id,name,trashed" força o Google a devolver o campo "trashed"
    // na resposta — sem isso, a API só devolve um conjunto padrão de campos
    // que não inclui "trashed", dificultando confirmar se a mudança pegou.
    const urlDrive = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?supportsAllDrives=true&fields=id,name,trashed`;

    // Move para a lixeira (trashed: true) em vez de excluir permanentemente.
    // Exclusão permanente num Drive Compartilhado exige uma permissão mais
    // alta do que "Gerente de conteúdo" (o papel da service account) — o
    // Google respondia 404 (em vez de "sem permissão") mesmo com o arquivo
    // existindo de verdade. Mover para a lixeira exige só a permissão de
    // edição, que a service account já tem, e ainda é reversível.
    const respostaDrive = await fetch(urlDrive, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ trashed: true }),
    });

    // Lê o corpo da resposta uma única vez (não dá pra ler duas vezes) e
    // registra tudo — status E corpo — para conferir se o Google realmente
    // aplicou "trashed: true" ou só respondeu 200 sem mudar nada.
    const corpoResposta = await respostaDrive.text();
    console.log(`PATCH (trash) ${urlDrive} -> status ${respostaDrive.status} | corpo: ${corpoResposta}`);

    // Um 404 (arquivo já não existe mais) também é tratado como sucesso —
    // o objetivo final ("o arquivo não está mais visível no Drive") já foi
    // alcançado de qualquer forma.
    if (!respostaDrive.ok && respostaDrive.status !== 404) {
      return jsonResponse({ error: `Erro ao excluir o arquivo no Drive: ${corpoResposta}` }, respostaDrive.status);
    }

    return jsonResponse({
      success: true,
      status_google: respostaDrive.status,
      ja_nao_existia: respostaDrive.status === 404,
      resposta_google: corpoResposta,
    });
  } catch (erro) {
    return jsonResponse({ error: (erro as Error).message }, 500);
  }
});

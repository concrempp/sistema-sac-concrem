// Edge Function: ver-documento
//
// Recebe o `drive_file_id` de um documento (via query string) e devolve os
// bytes do arquivo em si, autenticando como a service account do Google.
//
// Necessária porque os arquivos ficam num Drive Compartilhado privado — o
// navegador não consegue carregar a imagem direto de uma URL do Drive sem
// passar por aqui. Usada pelo carrossel de fotos na tela de detalhe do SAC.
//
// As funções de autenticação abaixo são as mesmas de
// supabase/functions/upload-documento/index.ts — duplicadas aqui porque
// cada Edge Function foi implantada como um arquivo único, colado direto
// no editor do painel do Supabase (sem um jeito simples de compartilhar
// código entre funções nesse fluxo).

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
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

    const respostaDrive = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (!respostaDrive.ok) {
      const corpoErro = await respostaDrive.text();
      return jsonResponse({ error: `Erro ao buscar o arquivo no Drive: ${corpoErro}` }, respostaDrive.status);
    }

    const bytes = await respostaDrive.arrayBuffer();
    const tipoConteudo = respostaDrive.headers.get('content-type') || 'application/octet-stream';

    return new Response(bytes, {
      headers: { ...corsHeaders, 'Content-Type': tipoConteudo, 'Cache-Control': 'private, max-age=3600' },
    });
  } catch (erro) {
    return jsonResponse({ error: (erro as Error).message }, 500);
  }
});

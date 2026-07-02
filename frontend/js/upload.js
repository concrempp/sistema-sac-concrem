// Função compartilhada para chamar a Edge Function `upload-documento`.
// Usada tanto na tela de cadastro (upload logo após criar o SAC) quanto na
// tela de detalhe do SAC (anexar mais arquivos depois).
async function enviarDocumento(sacId, tipo, arquivo) {
  const dados = new FormData();
  dados.append('sac_id', sacId);
  dados.append('tipo', tipo);
  dados.append('file', arquivo);

  const resposta = await fetch(`${SUPABASE_URL}/functions/v1/upload-documento`, {
    method: 'POST',
    headers: {
      // A Edge Function exige uma chave válida do projeto no cabeçalho,
      // mesmo sem login de usuário — a anon key serve para isso.
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      apikey: SUPABASE_ANON_KEY,
    },
    body: dados, // não definir Content-Type manualmente: o navegador monta o boundary do multipart sozinho
  });

  const resultado = await resposta.json();
  if (!resposta.ok) {
    throw new Error(resultado.error || 'Falha desconhecida ao enviar o arquivo.');
  }
  return resultado;
}

// Função compartilhada para chamar a Edge Function `excluir-arquivo-drive`.
// Só cuida do lado do Drive — apagar a linha na tabela `documento` é feito
// separadamente, direto via cliente Supabase, por quem chamar esta função.
async function excluirArquivoNoDrive(driveFileId) {
  const resposta = await fetch(
    `${SUPABASE_URL}/functions/v1/excluir-arquivo-drive?drive_file_id=${encodeURIComponent(driveFileId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        apikey: SUPABASE_ANON_KEY,
      },
    }
  );

  const resultado = await resposta.json();
  if (!resposta.ok) {
    throw new Error(resultado.error || 'Falha desconhecida ao excluir o arquivo.');
  }
  return resultado;
}

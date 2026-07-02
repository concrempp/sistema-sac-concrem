# Sistema de Gestão de SAC

Sistema interno para substituir o processo manual de SAC (planilha + pastas de rede) por um sistema web com Supabase (banco de dados) + Google Drive (arquivos).

Contexto completo do projeto: [`escopo-projeto-sac.md`](./escopo-projeto-sac.md).

## Status atual

- [x] Etapa 1 — Schema SQL (`supabase/migrations/0001_initial_schema.sql`)
- [x] Etapa 2 — Tela de cadastro de novo SAC (`frontend/novo-sac.html`)
- [x] Etapa 3 — Edge Function de upload (`supabase/functions/upload-documento`)
- [x] Etapa 4 — Tela de listagem/busca de SACs (`frontend/index.html`)

MVP inicial completo, mais:
- [x] Upload integrado nas telas definitivas (`novo-sac.html` e a nova `sac.html`, tela de detalhe do SAC com carrossel de fotos)
- [x] Menu lateral de navegação (`js/layout.js`) e URLs limpas (`serve.json`)
- [x] Visual com a marca Concrem (cores, logo) e página "Início" (`/`) com cards de resumo + gráficos (Chart.js) + SACs recentes; listagem completa com filtros mudou para `/listagem`
- [x] Exclusão de documento (Drive + banco) e de SAC inteiro (`supabase/functions/excluir-arquivo-drive`), com confirmação antes — não tem desfazer

Próximos candidatos (ainda não implementados): autenticação de usuários, edição de um SAC existente (mudar status/valores depois de criado), migração dos dados históricos.

## Navegação e URLs

- As páginas usam URLs limpas (sem `.html`), configurado em `frontend/serve.json` (`cleanUrls: true`, suportado pelo pacote `serve`). Ex: `/novo-sac` em vez de `/novo-sac.html`.
- O menu lateral (sidebar) é montado dinamicamente por `frontend/js/layout.js` a partir da lista `LINKS_MENU` — para adicionar uma página nova ao menu, basta acrescentar uma linha lá. Só entram no menu páginas "definitivas"; páginas de teste (como `upload-teste.html`) ficam de fora, acessíveis só via URL direta.

## Como aplicar o schema no Supabase

1. Abra o painel do seu projeto em [supabase.com](https://supabase.com) → **SQL Editor**.
2. Cole o conteúdo de `supabase/migrations/0001_initial_schema.sql` e execute.
3. Confira em **Table Editor** se as tabelas `sac`, `causa`, `sac_causa` e `documento` foram criadas, e se a tabela `causa` já tem as 8 causas pré-cadastradas.

## Armazenamento de arquivos no Google Drive

Os arquivos ficam num **Drive Compartilhado** (não numa pasta comum de "Meu Drive") chamado "Sistema SAC", dentro da conta `controlequalidade@concrem.com.br`. Isso é necessário porque service accounts do Google não têm cota de armazenamento própria — só funcionam para criar/editar arquivos dentro de um Drive Compartilhado, cujo armazenamento pertence à organização.

A service account (`sac-drive-integracao@sac-concrem.iam.gserviceaccount.com`) precisa estar cadastrada nesse Drive Compartilhado como **"Gerente de conteúdo"**.

### Configurando os secrets da Edge Function

O painel do Supabase (nesta versão) não tem uma tela para configurar secrets de Edge Functions — isso só é feito pela **Supabase CLI**. Resumo do que foi usado:

```
npx supabase secrets set --project-ref <ref> --env-file caminho/para/arquivo.env
```

O arquivo `.env` precisa ter a chave privada com as quebras de linha escapadas como `\n` literal, dentro de aspas (ex: `GOOGLE_PRIVATE_KEY="-----BEGIN...\n...\n-----END..."`). Passar a chave direto como argumento de linha de comando não funciona de forma confiável (quebra a chave).

Secrets necessários: `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_DRIVE_ROOT_FOLDER_ID` (o ID do Drive Compartilhado). `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` já vêm automaticamente.

## ⚠️ Segurança — leia antes de colocar em uso real

- A chave da Service Account do Google Drive (`sac-concrem-*.json`) **nunca** deve ser commitada no git nem colocada no código do frontend. O `.gitignore` já bloqueia isso, mas fique atento se copiar arquivos manualmente. Ela deve viver apenas como *secret* nas Edge Functions do Supabase.
- Como a autenticação de usuários ainda não foi implementada (ver seção "Status atual"), as tabelas estão liberadas para a chave `anon` do Supabase — ou seja, **qualquer pessoa com a URL do projeto + a chave anon consegue ler/gravar os dados**, não só quem está na rede da empresa. Isso é uma decisão temporária para o MVP funcionar; quando o login for implementado, as policies de RLS em `0001_initial_schema.sql` devem ser trocadas de `to anon` para `to authenticated`.

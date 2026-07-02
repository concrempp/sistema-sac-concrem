-- ============================================================================
-- Schema inicial do sistema de SAC — tabelas: Causa, SAC, sac_causa, Documento
-- Baseado no escopo-projeto-sac.md, seção 3.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ENUMS
-- Usar tipos ENUM do Postgres em vez de texto livre garante que só valores
-- válidos entrem nessas colunas (equivalente a uma lista fixa/dropdown).
-- ----------------------------------------------------------------------------

create type analise_enum as enum (
  'Procede',
  'Não procede',
  'Aguardando'
);

create type status_enum as enum (
  'Entregue',
  'Aguardando liberação',
  'Liberado'
);

create type responsavel_custo_enum as enum (
  'Parceria comercial',
  'Parceria - Marketing',
  'Descontado do motorista',
  'Fora da garantia'
);

create type documento_tipo_enum as enum (
  'Foto',
  'Vídeo',
  'NF',
  'Pedido',
  'Comprovante',
  'Laudo Técnico',
  'Outro'
);

-- ----------------------------------------------------------------------------
-- Tabela: Causa
-- Lista fixa de causas técnicas da reclamação (escopo seção 3.1a).
-- Um SAC pode ter várias causas (relação N:N via sac_causa, abaixo).
-- ----------------------------------------------------------------------------

create table causa (
  id   bigint generated always as identity primary key,
  nome text not null unique
);

insert into causa (nome) values
  ('Produção'),
  ('Transporte'),
  ('Fornecedor'),
  ('Pedido incorreto'),
  ('Erro de medição do representante'),
  ('Umidade'),
  ('Instalação errada'),
  ('Manuseio / Armazenamento');

-- ----------------------------------------------------------------------------
-- Tabela: SAC
-- Reclamação principal. Campos conforme escopo seção 3.1.
-- ----------------------------------------------------------------------------

create table sac (
  id bigint generated always as identity primary key,

  numero_reclamacao text,
  data_abertura      date not null,
  data_liberacao     date,
  data_encerramento  date,

  analise analise_enum not null default 'Aguardando',
  status  status_enum  not null default 'Aguardando liberação',

  cliente_empresa text not null,
  obra_local      text,
  representante   text,
  segmento        text,

  numero_pedido_venda      text,
  numero_pedido_reposicao  text,

  tipo_reclamacao      text,
  quantidade_produtos  integer,

  responsavel_custo       responsavel_custo_enum, -- nullable: casos "a definir na migração" (escopo 3.1a)
  valor_pedido_reposicao  numeric(12, 2),

  cidade text,
  estado char(2),

  foi_resolvido boolean not null default false,
  observacoes   text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Trigger simples para manter updated_at em dia a cada UPDATE.
create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger sac_set_updated_at
  before update on sac
  for each row
  execute function set_updated_at();

-- Índices para os filtros mais usados na listagem (ano/mês, cliente, status).
create index idx_sac_data_abertura on sac (data_abertura);
create index idx_sac_cliente_empresa on sac (cliente_empresa);
create index idx_sac_status on sac (status);

-- ----------------------------------------------------------------------------
-- Tabela: sac_causa (associativa N:N entre SAC e Causa)
-- ----------------------------------------------------------------------------

create table sac_causa (
  sac_id   bigint not null references sac (id) on delete cascade,
  causa_id bigint not null references causa (id) on delete restrict,
  primary key (sac_id, causa_id)
);

-- ----------------------------------------------------------------------------
-- Tabela: Documento
-- Um registro por arquivo anexado a um SAC. O arquivo em si vive no Google
-- Drive; aqui guardamos só a referência (drive_file_id) e os metadados.
-- ----------------------------------------------------------------------------

create table documento (
  id bigint generated always as identity primary key,

  sac_id bigint not null references sac (id) on delete cascade,

  nome_arquivo text not null, -- nome original enviado pelo usuário (preservado para referência)
  tipo         documento_tipo_enum not null,

  drive_file_id     text not null, -- id retornado pela Google Drive API
  drive_folder_path text,          -- ex: "2026/07/LeroyMerlin"

  data_upload timestamptz not null default now(),
  enviado_por text -- sem FK para usuário por enquanto: autenticação ainda não implementada (ver README)
);

create index idx_documento_sac_id on documento (sac_id);

-- ============================================================================
-- SEGURANÇA (RLS) — ATENÇÃO
--
-- Autenticação de usuários ainda não foi implementada (decisão: ficar para
-- uma rodada seguinte). Sem ela, o frontend acessa o Supabase usando a chave
-- "anon", que fica visível no código-fonte do navegador.
--
-- As policies abaixo liberam leitura/escrita para essa chave "anon" só para
-- o sistema funcionar HOJE. Isso significa que, até implementarmos login,
-- qualquer pessoa com a URL do projeto + a chave anon pode ler/gravar nos
-- dados do SAC — diferente da planilha antiga, que ficava restrita à rede
-- local.
--
-- QUANDO A AUTENTICAÇÃO FOR IMPLEMENTADA: trocar "to anon" por "to
-- authenticated" nas policies abaixo, para exigir login antes de qualquer
-- acesso.
-- ============================================================================

alter table sac enable row level security;
alter table causa enable row level security;
alter table sac_causa enable row level security;
alter table documento enable row level security;

create policy "anon_full_access_sac" on sac
  for all to anon using (true) with check (true);

create policy "anon_full_access_causa" on causa
  for all to anon using (true) with check (true);

create policy "anon_full_access_sac_causa" on sac_causa
  for all to anon using (true) with check (true);

create policy "anon_full_access_documento" on documento
  for all to anon using (true) with check (true);

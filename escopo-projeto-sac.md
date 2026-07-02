# Escopo do Projeto — Sistema de Gestão de SAC

## 1. Visão Geral

Sistema web interno para substituir o processo manual atual de gestão de reclamações do SAC, que hoje depende de:
- Pastas em rede/local organizadas por Ano > Mês > Cliente
- Planilha Excel de custos preenchida manualmente
- Documentos soltos sem padronização (PDFs, imagens, WhatsApp, laudos)

**Objetivo:** Centralizar registro, arquivos e custos de cada SAC em um único sistema, com busca, dashboard e relatórios automáticos, acessível pelo time (3-10 pessoas) via navegador na rede local.

**Modelo de desenvolvimento:** Solo, com apoio do Claude Code.
**Hospedagem:** Sem servidor físico/VM dedicado para o banco de dados — Supabase (Postgres gerenciado na nuvem) assume essa parte. Resta definir apenas onde roda a lógica de integração com o Google Drive (ver seção 3.4a).
**Migração de dados históricos:** Apenas o último ano (2025/2026); anos anteriores permanecem arquivados como estão.

> **Decisão de arquitetura (confirmada):** Supabase (Postgres gerenciado) para os dados estruturados; Google Drive apenas para os arquivos (fotos, vídeos, PDFs, laudos), aproveitando os 40TB já disponíveis na conta Workspace da empresa. Essa combinação elimina a necessidade de provisionar e manter um servidor/VM próprio para o banco de dados, com backup e disponibilidade geridos pela Supabase.
>
> **Ponto de atenção sobre o plano gratuito da Supabase:** para o volume de dados de texto deste projeto (registros de SAC), o limite de 500 MB do plano gratuito deve durar muitos anos sem custo. A única limitação real é a pausa automática do projeto após ~1 semana de inatividade — resolvível com um "ping" periódico ou migração ao plano pago (~US$25/mês) se necessário.

---

## 2. Stack Técnica Recomendada

| Camada | Tecnologia | Motivo |
|---|---|---|
| Backend | Python + FastAPI (ou Supabase Edge Functions — ver 3.4a) | Lógica de negócio e integração com o Drive |
| Banco de dados | Supabase (Postgres gerenciado na nuvem) | Sem necessidade de servidor próprio; backup, disponibilidade e painel visual geridos pela plataforma |
| Armazenamento de arquivos | Google Drive, via Google Drive API | Sem custo adicional (40TB já disponíveis), backup e redundância gerenciados pelo Google |
| Frontend | Web app (HTML/CSS/JS ou React simples) | Acesso via navegador em qualquer PC da rede |
| Autenticação com Google | Conta de serviço (Service Account) com permissão delegada no Workspace | Permite que o backend crie pastas e suba arquivos no Drive automaticamente, sem login manual a cada operação |

---

## 3. Modelo de Dados

### 3.1 Entidade: `SAC` (Reclamação) — tabela no Supabase (Postgres)

Baseado na planilha atual + informações do processo:

| Campo | Tipo | Observação |
|---|---|---|
| id | Sequencial (auto) | Substitui "Código" |
| numero_reclamacao | Texto/Número | "Nº da reclamação" |
| data_abertura | Data | |
| data_liberacao | Data | Nullable até liberar |
| data_encerramento | Data | Nullable até encerrar |
| analise | Enum: Procede / Não procede / Aguardando | |
| status | Enum: Entregue / Aguardando liberação / Em análise / ... | Validar lista completa com o usuário |
| cliente_empresa | Texto | Ex: "Leroy Merlin", "Gmv" |
| obra_local | Texto | Ex: "Athenas e Porto Barra" |
| representante | Texto | Ex: "Maria Cristina", "Bruno Fortino Petroveski" |
| segmento | Texto livre | Preenchimento livre pelo usuário (sem lista fechada) |
| numero_pedido_venda | Texto | |
| numero_pedido_reposicao | Texto | |
| tipo_reclamacao | Texto | Descrição do problema (ex: "Porta com furo") |
| quantidade_produtos | Número | |
| responsavel_custo | Enum: Parceria comercial / Parceria - Marketing / Descontado do motorista / Fora da garantia | Quem absorve o custo do SAC (ver seção 3.1a) |
| valor_pedido_reposicao | Decimal (R$) | Este é o "custo" — substitui a planilha manual |
| cidade | Texto | |
| estado | Texto (UF) | |
| foi_resolvido | Boolean | |
| observacoes | Texto livre | Campo aberto para detalhes adicionais |

> ⚠️ **Pendente de confirmação:** a lista completa de valores possíveis para `status` e `segmento` — recomendo extrair todos os valores únicos já usados na planilha histórica para não perder nenhuma categoria. (`situação` já foi resolvida — ver 3.1a abaixo.)

### 3.1a Causa da Reclamação (multi-seleção) e Responsável pelo Custo

A antiga coluna "Situação" da planilha misturava duas informações diferentes. Foram separadas em:

**Tabela `Causa`** (lista fixa, um SAC pode ter várias):
| id | nome |
|---|---|
| 1 | Produção |
| 2 | Transporte |
| 3 | Fornecedor |
| 4 | Pedido incorreto |
| 5 | Erro de medição do representante |
| 6 | Umidade |
| 7 | Instalação errada |
| 8 | Manuseio / Armazenamento |

**Tabela associativa `sac_causa`** (relação N:N — cada SAC pode ter 1 ou mais causas):
| Campo | Tipo |
|---|---|
| sac_id | FK → SAC |
| causa_id | FK → Causa |

**Campo `responsavel_custo`** (na própria tabela SAC, seleção única): `Parceria comercial`, `Parceria - Marketing`, `Descontado do motorista`, `Fora da garantia`.

**Mapeamento de exemplos da planilha antiga → novo modelo:**
| Valor antigo (Situação) | Causa(s) | Responsável pelo custo |
|---|---|---|
| Produção | Produção | (a definir na migração) |
| Transporte - Descontado do motorista | Transporte | Descontado do motorista |
| Instalação errada - Parceria Marketing | Instalação errada | Parceria - Marketing |
| Parceria - Erro de pedido | Pedido incorreto | Parceria comercial |
| Parceria comercial (sozinho) | *(nenhuma causa técnica registrada)* | Parceria comercial |
| Produção/Erro de pedido | Produção + Pedido incorreto | (a definir na migração) |
| Transporte/Produção | Transporte + Produção | (a definir na migração) |

> ⚠️ Para os casos "(a definir na migração)", será preciso revisar caso a caso na hora de importar os dados históricos (Fase 4), já que a planilha antiga não deixa claro quem absorveu o custo quando não menciona "Parceria" no texto.

### 3.2 Entidade: `Documento` (Anexo) — tabela no Supabase, arquivo físico no Google Drive

| Campo | Tipo | Observação |
|---|---|---|
| id | Sequencial | |
| sac_id | FK → SAC | |
| nome_arquivo | Texto | Nome original do upload |
| tipo | Enum: Foto / Vídeo / NF / Pedido / Comprovante / Laudo Técnico / Outro | Classificação manual no upload |
| drive_file_id | Texto | ID do arquivo no Google Drive (retornado pela API) |
| drive_folder_path | Texto | Caminho da pasta criada automaticamente (Ano/Mês/Cliente) |
| data_upload | Timestamp | |
| enviado_por | Texto/FK usuário | |

> **Regra de nomenclatura:** o nome original do arquivo (livre, como enviado pelo usuário) é preservado no campo `nome_arquivo` para referência. Ao salvar no Google Drive, o sistema gera um novo nome de arquivo seguindo o padrão `Cliente_NumeroPedido_sequencial` (ex: `LeroyMerlin_Pedido29554_01.jpg`) — esse é o nome que efetivamente aparece na pasta do Drive.

### 3.3 Relatórios consolidados (substituem as pastas "LAUDOS TÉCNICOS" e "RELATÓRIO DE RECLAMAÇÕES")

Gerados sob demanda a partir dos dados de `SAC`, com filtros por:
- Período (ano/mês)
- Cliente/Empresa
- Status / Situação
- Tipo de reclamação

Exportáveis em PDF ou Excel.

---

## 3.4 Configuração de Acesso ao Google Drive (pré-requisito técnico)

Para o backend conseguir criar pastas e subir arquivos automaticamente no Drive (sem pedir login a cada operação), será necessário:

1. Acesso de **administrador do Google Workspace da empresa** para:
   - Ativar a Google Drive API no Google Cloud Console
   - Criar uma **Service Account** (conta de serviço)
   - Configurar **delegação de domínio** para essa conta de serviço atuar em nome do usuário/pasta correta
2. Definir **qual conta/pasta raiz** do Drive vai hospedar a estrutura Ano/Mês/Cliente (pode ser uma conta compartilhada do setor, para não depender do Gmail pessoal de um funcionário específico)
3. Definir permissões de compartilhamento dessa pasta raiz para o time de SAC (3-10 pessoas)

> ⚠️ Isso é combinado com quem administra o Google Workspace da empresa — normalmente TI ou o responsável pela conta corporativa.

---

## 3.4a Onde roda a lógica de backend (importante, com Supabase no lugar do servidor local)

Com o banco de dados migrando para o Supabase, deixa de existir a necessidade de uma máquina para hospedar o Postgres. **Mas ainda existe código de backend que precisa rodar em algum lugar** — principalmente a integração com o Google Drive, que usa uma credencial sensível (a chave da Service Account) que **nunca pode ficar exposta no navegador/frontend**.

Duas opções, sem precisar de servidor físico:

| Opção | Como funciona | Quando escolher |
|---|---|---|
| **Supabase Edge Functions** | Funções serverless que já rodam dentro da própria plataforma Supabase, próximas do banco de dados | Mais simples: um único lugar para tudo (banco + lógica), sem mais uma peça de infraestrutura para gerenciar |
| **Backend próprio (FastAPI) hospedado em serviço simples** (ex: Railway, Render, Fly.io) | Um serviço de hospedagem de aplicações, com planos gratuitos/baratos para uso leve | Mais familiar se você já tiver mais experiência com Python/FastAPI do que com as funções do Supabase (TypeScript/Deno) |

**Recomendação:** começar com **Supabase Edge Functions** — elimina completamente a necessidade de qualquer servidor (próprio ou de terceiros) além do próprio Supabase, o que combina bem com o objetivo de simplificar a manutenção para uma pessoa só.

> ✅ Com essa decisão, **o ponto pendente sobre "servidor de aplicação" (que dependia da TI) deixa de existir.** Resta apenas o acesso ao Google Workspace para configurar a Service Account (ver 3.4 acima).

---

## 4. Funcionalidades (MVP e Fases Seguintes)

### Fase 1 — MVP (essencial para substituir o processo atual)
- [ ] Cadastro de novo SAC (formulário com os campos da seção 3.1)
- [ ] Upload de múltiplos arquivos por SAC (fotos, vídeos, PDFs, planilhas)
- [ ] Listagem de SACs com filtros (ano, mês, cliente, status)
- [ ] Edição de um SAC existente (atualizar status, análise, valores, anexar mais arquivos)
- [ ] Busca por cliente/nº de pedido/nº de reclamação
- [ ] Autenticação simples (login por usuário do time)

### Fase 2 — Automação da planilha de custos
- [ ] Dashboard com totais por mês/ano/cliente (substitui a planilha manual)
- [ ] Exportação para Excel (.xlsx) — formato confirmado com o financeiro
- [ ] Gráficos: custo por mês, por tipo de reclamação, por cliente

### Fase 3 — Relatórios e refinamentos
- [ ] Geração de "Laudos Técnicos" e "Relatório de Reclamações" consolidados, direto do sistema
- [ ] Histórico/auditoria (quem alterou o quê e quando)
- [ ] Notificações (ex: SAC parado há X dias sem atualização)

### Fase 4 — Migração
- [ ] Importar dados do último ano (planilha Excel → banco de dados)
- [ ] Migrar arquivos das pastas do último ano para o novo armazenamento

---

## 5. Pontos em Aberto (a validar antes de codar)

1. ~~Lista de valores para `status`, `situação` e `segmento`~~ — **Totalmente resolvido:** `status` = Entregue / Aguardando liberação / Liberado. `Situação` foi dividida em `Causa` (multi-seleção) e `Responsável pelo custo` (seção 3.1a). `Segmento` será texto livre, sem lista fechada.
2. ~~Regras de permissão~~ — **Resolvido:** todos os usuários do time terão acesso a tudo no sistema (sem perfis diferenciados por enquanto).
3. ~~Servidor de aplicação~~ — **Resolvido:** eliminado com a adoção do Supabase (banco gerenciado) + Supabase Edge Functions (lógica de backend), conforme seção 3.4a. Não é mais necessário envolver a TI para provisionar máquina/VM.
4. Acesso de administrador do Google Workspace para configurar a Service Account do Drive (ver seção 3.4) — quem vai liberar isso?
5. ~~Qual conta/pasta do Drive será a "raiz" oficial~~ — **Resolvido:** conta `controlequalidade@concrem.com.br` será a raiz da estrutura de pastas no Drive.
6. ~~Nomenclatura obrigatória para arquivos enviados~~ — **Resolvido:** no upload, o nome do arquivo permanece livre (como o usuário enviar). O sistema deve **renomear automaticamente** o arquivo ao salvá-lo no Drive, seguindo um padrão com **cliente + número do pedido** (ex: `LeroyMerlin_Pedido29554_01.jpg`) — padrão exato de nomenclatura a definir na implementação.
7. ~~Formato de exportação esperado pelo financeiro~~ — **Resolvido:** Excel (.xlsx).

---

## 6. Próximos Passos

1. Validar este documento e ajustar os pontos em aberto (seção 5).
2. **Conversar com quem administra o Google Workspace da empresa** sobre o acesso para configurar a Service Account do Drive (seção 3.4) — esse é o único pré-requisito externo restante.
3. Criar a conta no Supabase e o projeto (isso você mesmo consegue fazer, sem depender de TI).
4. Levar este escopo para o Claude Code, começando pela Fase 1 (MVP):
   - Estrutura do projeto (Supabase + Edge Functions ou FastAPI)
   - Integração com Google Drive API
   - Modelo de dados (seção 3)
   - Telas de cadastro/listagem de SAC
5. Testar o MVP com dados reais de 1-2 meses antes de migrar tudo.

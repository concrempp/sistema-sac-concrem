# Checklist — Conversa com a TI (Projeto Sistema de SAC)

## Contexto rápido (para explicar em 1 minuto)

Estamos desenvolvendo um sistema interno para substituir as pastas manuais e a planilha do SAC. Ele vai:
- Guardar os dados das reclamações no Supabase (banco de dados gerenciado na nuvem — sem necessidade de servidor próprio)
- Guardar os arquivos (fotos, PDFs, vídeos) no Google Drive da empresa
- Ser acessado pelo time (3-10 pessoas) via navegador, de qualquer lugar com internet

Preciso de um apoio específico da TI para colocar isso no ar: acesso ao Google Workspace.

---

## Acesso ao Google Workspace (para o Google Drive)

**O que é necessário:** meios de o sistema conseguir criar pastas e subir arquivos automaticamente no Drive da conta `controlequalidade@concrem.com.br`, sem precisar de login manual toda vez.

**Passos técnicos que a TI (ou quem administra o Workspace) precisa fazer:**
- [ ] Acessar o **Google Cloud Console** (console.cloud.google.com) vinculado ao domínio da empresa
- [ ] Criar um novo projeto (ou usar um existente)
- [ ] Ativar a **Google Drive API**
- [ ] Criar uma **Service Account** (conta de serviço) dentro desse projeto
- [ ] Gerar e me enviar (com segurança) a **chave JSON** dessa conta de serviço
- [ ] Configurar **delegação de domínio** (Domain-Wide Delegation) para essa conta de serviço no Admin Console do Google Workspace
- [ ] Compartilhar a pasta raiz do Drive (dentro de `controlequalidade@concrem.com.br`) com a Service Account, com permissão de Editor

**Pergunta para a TI:**
- [ ] Quem tem esse nível de acesso administrativo no Google Workspace da empresa?

### Passo a passo detalhado (para quem for executar)

**No Google Cloud Console (console.cloud.google.com):**
1. Criar um projeto novo (ex: `sac-concrem`)
2. Ativar a **Google Drive API** (APIs e Serviços → Biblioteca → buscar e ativar)
3. Criar uma **Service Account** (APIs e Serviços → Credenciais → Criar Credenciais → Conta de serviço)
4. Gerar uma **chave JSON** para essa conta de serviço (aba Chaves → Adicionar Chave → JSON) — enviar esse arquivo com segurança
5. Copiar o **Client ID** da conta de serviço
6. Ativar **"delegação em todo o domínio do Google Workspace"** nas configurações da conta de serviço

**No Google Admin Console (admin.google.com), como super-admin:**
7. Ir em Segurança → Controle de acesso e dados → Controles de API → Delegação em todo o domínio
8. Adicionar novo, informando:
   - **ID do cliente:** o Client ID copiado no passo 5
   - **Escopos OAuth:** `https://www.googleapis.com/auth/drive`
9. Salvar

> Com isso, o sistema poderá agir em nome da conta `controlequalidade@concrem.com.br` no Drive, sem necessidade de compartilhamento manual de pastas.

---

## Timeline sugerida

| Etapa | Quem faz |
|---|---|
| Configurar Service Account + Drive API | TI / admin do Workspace |
| Criar conta e projeto no Supabase | Você (não depende da TI) |
| Desenvolvimento do MVP (backend, banco, telas) | Você + Claude Code (em paralelo, não precisa esperar a TI) |
| Testes com dados reais (1-2 meses) | Time de SAC |

> 💡 Com o Supabase, o desenvolvimento do MVP pode começar imediatamente — não há mais dependência de servidor físico ou VM para isso.

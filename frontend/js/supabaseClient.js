// Inicializa o cliente do Supabase, usado por todas as telas do sistema.
//
// A "anon key" abaixo é pública por natureza — é a chave que o Supabase
// espera que rode no navegador. A segurança de verdade fica nas regras de
// RLS configuradas no banco (ver aviso em supabase/migrations/0001_initial_schema.sql).
const SUPABASE_URL = 'https://afcfgcmromnplxhfkyrj.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmY2ZnY21yb21ucGx4aGZreXJqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI5MjQzMzAsImV4cCI6MjA5ODUwMDMzMH0.icNyfJTo6Dily4CcjDIWPlh6Y3XmmbYc9yG1-txQxLY';

// `supabase` aqui vem da biblioteca carregada via <script> no HTML
// (https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2). Guardamos o
// cliente numa variável global simples (`supabaseClient`) para as outras
// telas usarem, já que este projeto não usa nenhum bundler/módulo.
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

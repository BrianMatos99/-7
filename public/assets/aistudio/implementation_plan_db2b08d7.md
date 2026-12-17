# Evolução da Confiabilidade, Área do Gerente e Camada de Dados Desacoplada

Este plano organiza três entregas integradas para eliminar perda de dados no balcão, dar ao dono da loja controle financeiro e operacional completo na **Área do Gerente** e desacoplar a interface do Firestore por meio de uma camada de repositório pronta para futura migração transacional (Supabase / PostgreSQL).

---

### Revisão do Usuário & Decisões Críticas

> [!IMPORTANT]
> Confirme se concorda com as decisões padrão abaixo antes de iniciarmos as alterações nos arquivos:

- **Persistência Padrão + Fallback Seguro**: O sistema continuará usando o **Firebase Firestore** como banco principal em produção, porém toda operação de O.S. e Caixa passará pelo repositório com **auto-save de rascunho em `localStorage`** e **fila local de sincronização** caso ocorra erro de permissão ou queda de rede (sem apagar os dados digitados).
- **Alternativa Relacional (PostgreSQL / Supabase)**: Criaremos o adaptador `PostgresApiRepository` preparado na interface unificada e o script SQL de referência com todas as tabelas e chaves estrangeiras para migração futura — sem exigir provisionamento imediato de um banco externo neste momento.
- **Acesso à Área do Gerente**: Ficará visível na seção **Gestão** do menu lateral como **"Área do Gerente"**, exibindo aviso contextual caso o operador ativo selecionado no topo não seja do perfil Gerente, sem bloquear o dono autenticado.

---

### 1. Visão Geral & Conceito

- **O que entrega**:
  1. **Lançamento e Caixa à prova de falhas**: preenchimento protegido contra perda por rascunho automático local, fila de sincronização persistente e diagnóstico exato de qual etapa falhou.
  2. **Área do Gerente / Dono da Loja**: visão unificada de capital (entradas, recebíveis, custos/comissões e margem), monitor técnico de sincronização e erros do banco com reenvio manual, gestão de equipe/comissões/descontos, auditoria e exportação completa em CSV/JSON.
  3. **Camada de Repositório Desacoplada**: interface única (`OpticalRepository`) separando telas React dos detalhes do Firestore, viabilizando testes locais offline e migração gradual ou direta para SQL transacional.
- **Público-alvo**: Dono da ótica, gerentes e operadores de balcão/caixa durante atendimento presencial contínuo.

---

### 2. Experiência do Usuário & Design Visual

#### Fluxo 1 — Auto-save e Salvamento Resiliente (O.S. & Caixa PDV)
1. Ao digitar cliente, receita, armação, lentes, valores, forma de pagamento ou NFC-e, um hook de rascunho salva o estado localmente a cada ~400 ms com selo discreto de status (`Rascunho salvo · HH:MM`).
2. Se a tela for recarregada ou fechada antes de concluir, o sistema restaura o rascunho automaticamente com opção *"Descartar rascunho"*.
3. Ao clicar em **Fechar Venda** ou **Salvar Orçamento**:
   - **Sucesso**: limpa o rascunho, exibe confirmação imediata e atualiza o indicador global para **Sincronizado**.
   - **Falha (permissão / rede)**: mantém **todos os campos preenchidos** na tela, registra a operação na **Fila Local de Sincronização** com status **Erro** (exibindo exatamente qual etapa falhou, ex.: `Etapa 5/6 · serviceOrders`), e oferece botões diretos de **"Tentar novamente"** e **"Manter na fila para depois"**.

#### Fluxo 2 — Área do Gerente / Dono da Loja
1. Acessada pelo menu lateral (**Gestão → Área do Gerente**) com barra de status de sincronização no cabeçalho (`Sincronizado` / `N Pendente(s)` / `Erro de Sincronização`).
2. Quatro abas internas estruturadas no sistema visual **Obsidian + Optical Gold** (`#030304`, superfícies `tech-surface`, bordas `1px`, alinhamento numérico tabular `tabular-nums`, zero rótulos em pílulas decorativas):
   - **Painel de Capital**: KPIs de Entradas Realizadas, A Receber (crediário + saldo de O.S. em aberto), Custos & Comissões (CMV estimado, contas a pagar e comissões) e Margem Líquida Estimada; detalhamento por meio de pagamento e projeção de recebíveis.
   - **Sincronização & Logs do Banco**: Destaque do último erro de permissão/gravação (coleção, operação, código Firebase, mensagem e resumo do payload), lista da fila pendente com ações *"Sincronizar tudo"* / *"Tentar novamente"* / *"Descartar"*, e histórico de erros.
   - **Equipe, Comissões e Descontos**: CRUD rápido de colaboradores, ajuste de comissão `%`, tabela transparente de limites de desconto por cargo e ranking de comissões apuradas.
   - **Auditoria & Exportação**: Log filtrável de ações sensíveis + download imediato de **Backup Completo JSON** (compatível com migração SQL) e **CSVs individuais** (Vendas, O.S., Crediário, Clientes, Estoque, Auditoria).

---

### 3. Decisões de Produto & Trade-offs

- **Fila de Sincronização Persistente em `localStorage` vs. IndexedDB direto**:
  - *Escolha*: `localStorage` tipado com versionamento e limite seguro de histórico (até 50 logs de erro e fila enxuta de operações).
  - *Por quê*: Leitura síncrona imediata na montagem dos componentes de O.S./PDV, zero dependências extras e compatibilidade garantida no modo Web e Electron portátil.
- **Desacoplamento Incremental via `OpticalRepository`**:
  - *Escolha*: Manter `onSnapshot` para leitura reativa em tempo real no `App.tsx` encapsulado pelo provedor de repositório e concentrar todas as mutações críticas (O.S., Venda, Caixa, Estoque, Equipe, Auditoria) na camada de serviço.
  - *Por quê*: Entrega proteção real e portabilidade imediata sem risco de regressão nas 15+ telas auxiliares já estáveis.

---

### 4. Arquitetura Técnica & Arquivos Planejados

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                        CAMADA DE INTERFACE (React)                      │
│  NewOrderWorkbench · PosFinanceView · ManagerPortalView · SettingsView  │
└───────────────┬─────────────────────────────────────────┬───────────────┘
                │ rascunhos (auto-save)                   │ mutações / queries
                ▼                                         ▼
┌───────────────────────────────┐         ┌───────────────────────────────┐
│   Draft & Sync Queue Engine   │         │   OpticalRepository (Facade)  │
│  - Auto-save local por escopo │◄───────►│  - saveOrderTransaction()     │
│  - Fila pendente + retry      │         │  - closeSaleTransaction()     │
│  - Histórico último erro DB   │         │  - checkoutOpenOrder()        │
└───────────────────────────────┘         │  - staff & audit mutations    │
                                          └───────┬───────────────┬───────┘
                                                  │               │
                        ┌─────────────────────────┘               └─────────────────────────┐
                        ▼                                                                   ▼
      ┌──────────────────────────────────┐                                ┌──────────────────────────────────┐
      │   FirestoreOpticalRepository     │                                │  PostgresApiRepository (Pronto)  │
      │  - writeBatch + stage tracking   │                                │  - REST/SQL ACID (/api/*)        │
      │  - error telemetry + fallback    │                                │  + LocalResilientRepository      │
      └──────────────────────────────────┘                                └──────────────────────────────────┘
```

#### Arquivos que serão criados
1. **`src/lib/syncQueue.ts`** — Motor de fila local de sincronização (`Sincronizado` / `Pendente` / `Erro`), histórico persistente de erros do banco (`lastError` + últimos 50 eventos), listeners reativos para UI e utilitários de rascunho (`draftStorage`).
2. **`src/repositories/opticalRepository.ts`** — Contrato TypeScript desacoplado (`OpticalRepository`, `RepositoryResult`, DTOs de transação de O.S., Venda/Caixa, Estoque, Equipe e Auditoria).
3. **`src/repositories/firestoreOpticalRepository.ts`** — Implementação concreta para Firebase Firestore com rastreamento etapa por etapa no `writeBatch`, integração automática com `syncQueue` e executor de reenvio (`retryQueuedOperation`).
4. **`src/repositories/localAndPostgresRepositories.ts`** — Implementação `LocalResilientRepository` (persistência local para testes sem Firestore) e esqueleto tipado `PostgresApiRepository` (pronto para API transacional Supabase/PostgreSQL) + `repositoryProvider.ts` (ou seletor no mesmo módulo).
5. **`src/components/ManagerPortalView.tsx`** — Nova tela profissional da **Área do Gerente / Dono da Loja** (Painel de Capital, Monitor de Sincronização e Logs com botão de reenvio, Gestão de Equipe/Comissões/Descontos, Auditoria e Exportação CSV/JSON).
6. **`docs/postgres-migration-blueprint.sql`** — Esquema SQL relacional de referência (PostgreSQL / Supabase) espelhando todas as entidades da ótica com chaves estrangeiras, índices e suporte a transações ACID.

#### Arquivos que serão modificados
1. **`src/lib/firebase.ts`** — Conectar `logFirestoreError` ao registro persistente em `syncQueue` (salvando último erro de permissão/gravação e histórico acessível na Área do Gerente).
2. **`src/components/NewOrderWorkbench.tsx`** — Adicionar auto-save local de rascunho com barra de recuperação/descarte, execução das transações via `OpticalRepository`, exibição clara de status (`Sincronizado` / `Pendente` / `Erro`) com indicação da etapa que falhou, preservação integral dos dados digitados em caso de erro e opção de enviar/reenviar pela fila local.
3. **`src/components/PosFinanceView.tsx`** — Integrar fechamento de venda do Caixa PDV (`handleCheckout`), emissão fiscal e gestão de staff com `OpticalRepository`, além de badge de status de sincronização e preservação de estado em erro.
4. **`src/components/SettingsView.tsx`** — Encaminhar mutações de loja/equipe pelo repositório desacoplado e adicionar atalho direto para a Área do Gerente / exportação.
5. **`src/App.tsx`** — Registrar a nova aba **`gerente`** (`Área do Gerente`) na seção **Gestão** do menu lateral, exibir indicador vivo de sincronização (Sincronizado / Pendente / Erro) no cabeçalho com clique direto para o monitor de logs e inicializar o reenvio/assinatura da fila de sincronização.

---

### Verificação Planejada Após Aprovação
- Validação de tipos e build (`compile_applet` + `lint_applet`).
- Teste funcional do auto-save (preenchimento → recarregamento → restauração), simulação de falha com envio para fila pendente + reenvio na Área do Gerente, e conferência dos cálculos do Painel de Capital e exportação CSV/JSON.

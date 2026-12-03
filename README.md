# Full Time — Transporte

Aplicação de gestão e escala de operações de transporte, construída com Google Apps Script, Google Sheets e interface web.

## Arquitetura vigente (revisada em 2026-11-24)

- **Planilha principal:** fonte única dos dados operacionais e cadastros de frota.
- **Base de autenticação:** arquivo separado, identificado pela propriedade de script `FT_DATABASE_ID`. Guarda usuários, auditoria e recuperação de senha. Não deve ser limpa pela reconstrução operacional.
- **Planilha antiga do Bruno:** integração desativada e fora do fluxo operacional. A guia protegida `CAVALOS-BRUNO` deve ser preservada conforme a regra do projeto. Solicitações recebidas pelo WhatsApp da agência são registradas manualmente; não existe integração de API/webhook com WhatsApp.
- Não criar guias genéricas `CAMINHOES` ou `CARGAS`; os cadastros são `MOTORISTAS`, `CAVALOS`, `CARRETAS` e `CONJUNTOS`.

## Arquivos ativos

- `Code.gs`: backend, autenticação principal, sessões, autorização, acesso às planilhas, cadastros e operações.
- `Index.html`: interface web.
- `CadastroMotoristasFullTime.gs`: fluxo de cadastro e manutenção de motoristas/conjuntos.
- `AutenticacaoEmailFullTime.gs`: autenticação por e-mail e recuperação de senha.
- `CentroOperacoesFullTime.gs`: dados do centro de operações.
- `PortalMotoristaFullTime.gs`: funções do portal do motorista.
- `ConvocacaoMotoristasFullTime.gs`: convocação e resposta dos motoristas.
- `SolicitacoesFullTime.gs` e `InterpretacaoSolicitacoesFullTime.gs`: entrada e interpretação de solicitações.
- `FULLTIME_CENTRALIZACAO_RECONSTRUCAO_20261111.gs`: preparação da arquitetura central e geração de dados fictícios para homologação.
- `FULLTIME_OPERACOES_TESTE.gs`: geração adicional de operações de teste, quando necessária.
- `AuditoriaEstruturalFullTime2.gs`: auditoria estrutural.
- `docs/CONTRATO_CANONICO_CABECALHOS.md`: contrato de cabeçalhos das guias operacionais.\n- `docs/CONSOLIDACAO_FUNCIONAL_20261124.md`: escopo funcional consolidado, regras obrigatórias, estado confirmado dos testes e sequência de homologação.
- `FT_AUDITAR_CONTRATO_CABECALHOS_20261111()` em `Code.gs`: auditoria somente leitura dos cabeçalhos reais da planilha principal.

Arquivos de sincronização Bruno e a rotina antiga de reconstrução foram retirados da branch ativa para evitar que sejam executados por engano.


### Contrato do módulo de solicitações e IA

A guia `ENTRADA_OPERACOES_IA` possui contrato canônico de 18 colunas, documentado em `docs/CONTRATO_CANONICO_CABECALHOS.md`. A mensagem recebida é preservada em `MENSAGEM_BRUTA`; dados interpretados, perguntas, pendências e histórico ficam dentro do JSON da coluna `INTERPRETACAO_JSON`; o estado fica em `STATUS_INTERPRETACAO`. Não criar colunas paralelas para o motor de IA.

O motor `InterpretacaoSolicitacoesFullTime.gs` usa `FT_GEMINI_API_KEY` em Script Properties. O modelo principal é `gemini-3.8-flash`, com fallback automático para `gemini-3.7-flash` e `gemini-3.5-flash-lite` quando há indisponibilidade transitória/capacidade. Há retentativas com backoff exponencial e jitter para HTTP 408/429/5xx. A análise não aprova nem cria operação. Para validar os modelos, executar `testarConexaoGeminiFullTime()`; para validar o fluxo completo, seguir a seção “Solicitações — entrada e interpretação Gemini” em `docs/TESTES.md`.

**Importante:** atualizar o Git não publica automaticamente o Apps Script. O arquivo corrigido precisa ser sincronizado para o projeto Apps Script antes de testar a aplicação implantada.

## Guias operacionais esperadas

`MOTORISTAS`, `CAVALOS`, `CARRETAS`, `CONJUNTOS`, `DOCUMENTOS`, `OPERACOES`, `PARTICIPACAO_OPERACOES`, `MOVIMENTACOES_OPERACAO`, `LOCAIS`, `REGRAS_OPERACIONAIS`, `DISPONIBILIDADE_DIARIA`, `FILA_MOTORISTAS`, `EVENTOS_ESCALA`, `ENTRADA_OPERACOES_IA` e `TICKETS` (comprovantes enviados pelo portal).

## Sincronização com Apps Script

O GitHub **não atualiza automaticamente** o editor Apps Script, a menos que exista uma integração de deploy configurada. Ao sincronizar manualmente:

1. Atualize o conteúdo dos arquivos ativos listados acima. O arquivo `WhatsAppTickets.gs` foi descontinuado e não deve existir no projeto Apps Script.
2. Remova do projeto Apps Script os arquivos legados que foram excluídos desta branch: `FULLTIME_RECONSTRUCAO_BASE.gs`, `FULLTIME_AUDITORIA_INTEGRAL_20261111.gs`, `IntegracaoCadastroBruno.gs` e os quatro arquivos `PLANILHABRUNO-*.gs`.
3. Confirme que existe somente uma cópia de cada arquivo ativo. O escopo global do Apps Script é compartilhado por todos os arquivos `.gs`.
4. Salve e confirme que o projeto compila antes de executar qualquer função que grave dados.
5. Mantenha os arquivos `Code.gs`, `Index.html` e `CadastroMotoristasFullTime.gs` sincronizados juntos: o backend fornece `camposPorNome`, consumido pela interface.
6. Execute `FT_AUDITAR_CONTRATO_CABECALHOS_20261111()` para validar os 14 contratos de guias sem alterar dados.

## Reconstrução fictícia

A função de reconstrução é `FT_CENTRAL_PREPARAR_E_RECONSTRUIR_TESTES_20261111()`, no arquivo `FULLTIME_CENTRALIZACAO_RECONSTRUCAO_20261111.gs`.

Ela cria backup da planilha principal, aponta `FT_REGISTRY_DATABASE_ID` para a planilha principal, desconecta a integração antiga, prepara as guias operacionais e gera dados fictícios. A base de autenticação é validada como separada e não é apagada. A guia `CAVALOS-BRUNO` é protegida e não deve ser alterada.

**Não execute a reconstrução enquanto houver erro de compilação.** Depois de compilar, execute a função uma vez e confira o objeto de resumo no log.

## Segurança e homologação

- Os dados de homologação são fictícios e usam endereços `.test`.
- Não use credenciais de teste em produção.
- Restrinja o acesso às planilhas e ao aplicativo.
- Faça homologação ponta a ponta antes de liberar operações reais.
- Mantenha backups e valide restauração antes de qualquer limpeza de dados reais.

## MVP de operações com múltiplos destinos

A revisão funcional consolidada de 2026-11-24 está em `docs/CONSOLIDACAO_FUNCIONAL_20261124.md`. Ela deve ser consultada antes de novas alterações ou homologações.\n\nA operação representa a carga/serviço total (por exemplo, um navio com 800 t) e pode possuir um ou vários destinos. Os volumes são registrados em `DESTINOS_OPERACAO`; a soma distribuída não pode ultrapassar o total, e o saldo não destinado permanece visível na operação. Entregas de operações multidestino exigem `ID_DESTINO` e atualizam o saldo do destino e o saldo geral.

O formulário **Cadastro manual completo — sem IA** cria a mesma estrutura operacional sem depender de Gemini. A IA interpreta a mensagem, pode extrair uma lista de destinos e preenche a revisão; nunca aprova nem cria operação automaticamente. Cancelamento e reabertura exigem justificativa e preservam auditoria.

### Preparação e homologação

1. Sincronizar todos os arquivos deste branch no Apps Script.
2. Executar `prepararBaseOperacionalFullTime()`.
3. Executar `prepararEstruturaMvpDestinosFullTime()`.
4. Executar `auditarMvpDestinosFullTime()` e exigir `ok: true`.
5. Executar `testarRegrasMvpDestinosFullTime()`.
6. Executar `testarConexaoGeminiFullTime()` e concluir os testes funcionais descritos em `docs/TESTES.md`.

Não executar rotinas de reconstrução/limpeza na planilha de produção para homologar estas mudanças. Commit no GitHub não publica automaticamente no Apps Script.

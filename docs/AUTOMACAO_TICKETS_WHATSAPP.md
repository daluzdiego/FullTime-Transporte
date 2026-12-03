# Full Time — descontinuação do webhook WhatsApp

## Decisão operacional

A integração WhatsApp Cloud API para recebimento automático de tickets foi descontinuada. O sistema não deve receber webhooks, baixar mídias da Meta, enviar mensagens pelo WhatsApp nem depender de tokens/credenciais WhatsApp.

- Solicitações enviadas pela agência via WhatsApp são copiadas e registradas manualmente na tela **Solicitações**, usando o canal **WhatsApp da agência (registro manual)**.
- Avisos a motoristas pelo WhatsApp são enviados manualmente pela equipe. Eles não registram aceite, recusa ou confirmação no sistema.
- O aceite/recusa de convocação ocorre exclusivamente no portal do motorista.
- Ofertas continuam sendo disponibilizadas no portal e notificadas por e-mail, conforme o fluxo existente.
- Fotos de tickets continuam sendo capturadas pelo portal do motorista ou pelo painel administrativo, no módulo `RecibosViagemFullTime.gs`.

## Preservação de dados e estrutura

- A guia `TICKETS` permanece ativa.
- Os comprovantes, metadados, vínculos com operação/participação/destino e arquivos privados no Drive não devem ser apagados.
- A coluna histórica `WHATSAPP_MESSAGE_ID` permanece no contrato de cabeçalhos para compatibilidade com registros antigos; não será mais preenchida por uma integração.
- Não apagar nem renomear a guia `TICKETS` durante arquivamento de estruturas legadas.
- O arquivo `WhatsAppTickets.gs` e o roteamento webhook no `doGet(e)` foram removidos do código ativo. Não configurar gatilhos ou endpoints Meta para este projeto.

## Migração segura do Apps Script

1. Sincronizar os arquivos atualizados do GitHub para o projeto Apps Script.
2. Remover o arquivo `WhatsAppTickets.gs` do editor Apps Script.
3. Atualizar `Code.gs` para remover a verificação GET do webhook.
4. Depois de sincronizar os arquivos e confirmar que o portal de comprovantes está carregado, executar `FT_REMOVER_CREDENCIAIS_WHATSAPP_DESCONTINUADAS_20261203()` em `Code.gs`. A função se recusa a executar se ainda existir `doPost` e preserva `FT_TICKET_DRIVE_FOLDER_ID`, usado pelos comprovantes do portal. Ela remove somente as cinco propriedades `FT_WA_*` exclusivas da integração descontinuada.
5. Não alterar nem apagar linhas antigas da guia `TICKETS`; os registros históricos devem permanecer consultáveis.
6. Desativar a assinatura do webhook no painel Meta, caso ainda exista, somente depois de confirmar a sincronização do código e a inexistência de outro consumidor.

## Fora do escopo

- WhatsApp Cloud API, webhook, download automático de mídia e mensagens automáticas.
- Reconhecimento de tickets recebidos por WhatsApp.
- Aceite de convocação por WhatsApp.

# Roadmap

## Etapa 1 — MVP administrativo atual
- Login administrativo e troca da senha inicial.
- Painel com métricas básicas.
- Cadastro, busca, edição, ativação e inativação de motoristas.
- Cadastro, busca, edição, ativação e inativação de caminhões.
- Módulos futuros claramente marcados como **EM DESENVOLVIMENTO**.

## Etapa 2 — Revisão e operação cadastral
- Melhorar fluxo de conferência documental.
- Separar permissões e perfis caso gestores diferentes tenham escopos distintos.
- Associar motorista a um ou mais veículos, com histórico de vínculos.
- Melhorar auditoria, recuperação de conta e robustez da autenticação.
- Avaliar armazenamento e banco de dados adequados à operação real.

## Etapa 3 — Cargas
- Cadastro e publicação de cargas.
- Origem, destino, datas/horas, tipo de carga, exigências de veículo, valor de frete e cliente.
- Lista de motoristas elegíveis.
- Controle de disponibilidade e regras de cancelamento.

## Etapa 4 — Candidaturas e escalas
- Motoristas manifestam interesse.
- Gestor seleciona segundo critérios aprovados pelo cliente.
- Evitar dupla confirmação da mesma carga.
- Evitar conflito de horário de um motorista ou veículo.
- Prazo de candidaturas e alerta de cargas sem interessados.

## Etapa 5 — Viagens e comunicação
- Estados operacionais da viagem.
- Horários reais de início e conclusão.
- Envio de localização conforme decisão do cliente.
- Comprovante de entrega pelo portal do motorista.
- Notificações de ofertas pelo portal e e-mail; avisos por WhatsApp são manuais e não representam aceite.
- Não implementar API/webhook WhatsApp no escopo atual.

## Etapa 6 — Relatórios
- Filtros por período, motorista, origem/destino e estado.
- Exportação Excel/PDF.
- Indicadores operacionais e financeiros para perfis autorizados.

## Decisões pendentes do cliente
- Regras transparentes de prioridade/imparcialidade.
- Política de localização do motorista.
- Candidatura com prazo ou seleção dinâmica.
- Relação motorista-veículo.
- Regras para atrasos, cancelamentos, substituições e reenvio de notificações.

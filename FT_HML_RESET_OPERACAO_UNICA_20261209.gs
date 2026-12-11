/**
 * FULL TIME — RESET CONTROLADO DA HOMOLOGAÇÃO
 *
 * Objetivo:
 * - Fazer backup integral da planilha operacional.
 * - Limpar registros de todas as operações fictícias e seus dados dependentes.
 * - Preservar cadastros mestres (motoristas, cavalos, carretas, conjuntos,
 *   documentos, clientes e locais) e a base de autenticação.
 * - Criar uma única operação de homologação equivalente à antiga Operação 07:
 *   Rio Grande/RS -> Pelotas/RS, 525 t, 15 viagens previstas.
 *
 * EXECUTAR UMA ÚNICA VEZ:
 *   FT_HML_LIMPAR_E_CRIAR_OPERACAO_UNICA_20261209()
 *
 * A função não apaga arquivos do Drive; apenas limpa os vínculos nas guias.
 * O backup integral permanece no Drive.
 */
var FT_HML_RESET_CFG_20261209 = Object.freeze({
  operationId: 'FT-HML-20261209-OPE-001',
  destinationId: 'FT-HML-20261209-DEST-001',
  backupProperty: 'FT_HML_RESET_BACKUP_ID_20261209',
  executedProperty: 'FT_HML_RESET_EXECUTED_20261209',
  operationSheets: [
    'OPERACOES',
    'PARTICIPACAO_OPERACOES',
    'OFERTAS_OPERACOES',
    'EVENTOS_OPERACAO',
    'EVENTOS_ESCALA',
    'DESTINOS_OPERACAO',
    'ALOCACAO_DESTINOS',
    'MOVIMENTACOES_OPERACAO',
    'TICKETS',
    'VIAGENS',
    'DESCARGAS_VIAGEM',
    'OCORRENCIAS_VIAGEM',
    'TROCAS_VEICULO',
    'DOCUMENTOS_VIAGEM',
    'EVENTOS_VIAGEM',
    'ENTRADA_OPERACOES_IA',
    'SOLICITACOES_TESTE',
    'HISTORICO_ASSIDUIDADE',
    'DISPONIBILIDADE_DIARIA',
    'FILA_MOTORISTAS',
    // Estruturas legadas de homologação, também fictícias.
    'CARGAS',
    'ESCALAS',
    'OFERTAS_CARGAS',
    'HISTORICO_OPERACOES'
  ]
});

function FT_HML_headerMap20261209_(sheet) {
  var headers = sheet.getLastColumn()
    ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0]
    : [];
  var map = {};
  headers.forEach(function(value, index) {
    var key = String(value || '').trim().toUpperCase();
    if (key && map[key] === undefined) map[key] = index;
  });
  return map;
}

function FT_HML_appendObject20261209_(sheet, values) {
  var map = FT_HML_headerMap20261209_(sheet);
  var row = new Array(sheet.getLastColumn()).fill('');
  Object.keys(values).forEach(function(key) {
    var index = map[String(key).toUpperCase()];
    if (index !== undefined) row[index] = values[key];
  });
  sheet.appendRow(row);
}

function FT_HML_ensureHeader20261209_(sheet, header) {
  var map = FT_HML_headerMap20261209_(sheet);
  if (map[header] !== undefined) return;
  var next = sheet.getLastColumn() + 1;
  sheet.getRange(1, next).setValue(header);
}

function FT_HML_LIMPAR_E_CRIAR_OPERACAO_UNICA_20261209() {
  var props = PropertiesService.getScriptProperties();
  var registryId = props.getProperty('FT_REGISTRY_DATABASE_ID');
  var authId = props.getProperty('FT_DATABASE_ID');

  if (!registryId) throw new Error('FT_REGISTRY_DATABASE_ID não está configurado. Nenhum dado foi alterado.');
  if (!authId || authId === registryId) {
    throw new Error('A base de autenticação não está comprovadamente separada da base operacional. Nenhum dado foi alterado.');
  }
  if (props.getProperty(FT_HML_RESET_CFG_20261209.executedProperty)) {
    throw new Error('Esta rotina já foi executada. Para evitar apagar a nova homologação, a execução foi bloqueada.');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // Revalidar o bloqueio dentro do lock.
    if (props.getProperty(FT_HML_RESET_CFG_20261209.executedProperty)) {
      throw new Error('Esta rotina já foi executada. Nenhum dado foi alterado.');
    }

    var ss = SpreadsheetApp.openById(registryId);
    var requiredSheets = ['OPERACOES', 'DESTINOS_OPERACAO'];
    requiredSheets.forEach(function(name) {
      if (!ss.getSheetByName(name)) throw new Error('Guia obrigatória ausente: ' + name + '. Nenhum dado foi alterado.');
    });

    var ops = ss.getSheetByName('OPERACOES');
    var opMap = FT_HML_headerMap20261209_(ops);
    var requiredOpHeaders = [
      'ID','CRIADO_EM','STATUS','DATA_OPERACAO','CLIENTE','NOME_OPERACAO',
      'ORIGEM','DESTINO','CATEGORIA','VOLUME_TOTAL_TONELADAS',
      'TOTAL_VIAGENS_PREVISTAS','SALDO_TONELADAS','OBSERVACOES','CRIADO_POR',
      'VIAGENS_REALIZADAS','TIPO_OPERACAO','PRODUTO_SERVICO'
    ];
    var missingOp = requiredOpHeaders.filter(function(h) { return opMap[h] === undefined; });
    if (missingOp.length) throw new Error('Cabeçalhos ausentes em OPERACOES: ' + missingOp.join(', ') + '. Nenhum dado foi alterado.');

    var destinations = ss.getSheetByName('DESTINOS_OPERACAO');
    var destMap = FT_HML_headerMap20261209_(destinations);
    var requiredDestHeaders = [
      'ID','CRIADO_EM','OPERACAO_ID','ORDEM_ENTREGA','CLIENTE_DESTINO',
      'LOCAL_ENTREGA','CIDADE_UF','VOLUME_PREVISTO_TONELADAS',
      'VOLUME_ENTREGUE_TONELADAS','SALDO_TONELADAS','STATUS','DATA_PREVISTA',
      'OBSERVACOES'
    ];
    var missingDest = requiredDestHeaders.filter(function(h) { return destMap[h] === undefined; });
    if (missingDest.length) throw new Error('Cabeçalhos ausentes em DESTINOS_OPERACAO: ' + missingDest.join(', ') + '. Nenhum dado foi alterado.');

    // Snapshot integral antes de qualquer limpeza.
    var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
    var backup = DriveApp.getFileById(registryId).makeCopy('BACKUP_FULLTIME_ANTES_HOMOLOGACAO_UNICA_' + stamp);
    props.setProperty(FT_HML_RESET_CFG_20261209.backupProperty, backup.getId());

    var cleared = [];
    var missingSheets = [];
    FT_HML_RESET_CFG_20261209.operationSheets.forEach(function(name) {
      var sheet = ss.getSheetByName(name);
      if (!sheet) {
        missingSheets.push(name);
        return;
      }
      var lastRow = sheet.getLastRow();
      if (lastRow > 1) {
        sheet.getRange(2, 1, lastRow - 1, sheet.getMaxColumns()).clearContent();
      }
      cleared.push({guia: name, linhasLimpas: Math.max(0, lastRow - 1)});
    });

    // Algumas versões antigas não tinham estes campos. Acrescentar somente ao final.
    FT_HML_ensureHeader20261209_(ops, 'MOTORISTAS_NECESSARIOS');
    FT_HML_ensureHeader20261209_(destinations, 'MOTORISTAS_NECESSARIOS');

    var now = new Date();
    var dateText = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    FT_HML_appendObject20261209_(ops, {
      ID: FT_HML_RESET_CFG_20261209.operationId,
      CRIADO_EM: now,
      STATUS: 'ABERTA',
      DATA_OPERACAO: dateText,
      CLIENTE: 'CLIENTE FICTÍCIO — HOMOLOGAÇÃO',
      NOME_OPERACAO: 'HOMOLOGAÇÃO — RIO GRANDE A PELOTAS',
      ORIGEM: 'Rio Grande/RS',
      DESTINO: 'Pelotas/RS',
      CATEGORIA: 'PADRAO',
      VOLUME_TOTAL_TONELADAS: 525,
      TOTAL_VIAGENS_PREVISTAS: 15,
      SALDO_TONELADAS: 525,
      OBSERVACOES: 'OPERAÇÃO FICTÍCIA ÚNICA. Usar os 15 tickets de carregamento e 15 tickets de descarga já impressos. Peso previsto por carregamento: 35.000 kg. Não convocar automaticamente.',
      CRIADO_POR: 'HOMOLOGACAO_CONTROLADA',
      VIAGENS_REALIZADAS: 0,
      TIPO_OPERACAO: 'TRANSFERENCIA_FABRICAS',
      PRODUTO_SERVICO: 'GRANEL',
      MOTORISTAS_NECESSARIOS: 2
    });

    FT_HML_appendObject20261209_(destinations, {
      ID: FT_HML_RESET_CFG_20261209.destinationId,
      CRIADO_EM: now,
      OPERACAO_ID: FT_HML_RESET_CFG_20261209.operationId,
      ORDEM_ENTREGA: 1,
      CLIENTE_DESTINO: 'CLIENTE FICTÍCIO — HOMOLOGAÇÃO',
      LOCAL_ENTREGA: 'Pelotas/RS',
      CIDADE_UF: 'Pelotas/RS',
      VOLUME_PREVISTO_TONELADAS: 525,
      VOLUME_ENTREGUE_TONELADAS: 0,
      SALDO_TONELADAS: 525,
      STATUS: 'PENDENTE',
      DATA_PREVISTA: dateText,
      OBSERVACOES: 'Destino único da homologação; 15 descargas conforme tickets impressos.',
      MOTORISTAS_NECESSARIOS: 2
    });

    SpreadsheetApp.flush();

    // Verificação pós-gravação antes de marcar como concluído.
    var finalOps = ops.getDataRange().getValues();
    var finalOpMap = FT_HML_headerMap20261209_(ops);
    var opRows = finalOps.slice(1).filter(function(row) {
      return String(row[finalOpMap.ID] || '').trim() !== '';
    });
    if (opRows.length !== 1 || String(opRows[0][finalOpMap.ID]) !== FT_HML_RESET_CFG_20261209.operationId) {
      throw new Error('Verificação final de OPERACOES falhou. O backup foi criado em ' + backup.getId() + '. Não execute novamente.');
    }

    var finalDestMap = FT_HML_headerMap20261209_(destinations);
    var destRows = destinations.getDataRange().getValues().slice(1).filter(function(row) {
      return String(row[finalDestMap.OPERACAO_ID] || '') === FT_HML_RESET_CFG_20261209.operationId;
    });
    if (destRows.length !== 1) {
      throw new Error('Verificação final de DESTINOS_OPERACAO falhou. O backup foi criado em ' + backup.getId() + '. Não execute novamente.');
    }

    var summary = {
      ok: true,
      somenteUmaOperacao: true,
      operacaoId: FT_HML_RESET_CFG_20261209.operationId,
      destinoId: FT_HML_RESET_CFG_20261209.destinationId,
      origem: 'Rio Grande/RS',
      destino: 'Pelotas/RS',
      volumeTotalToneladas: 525,
      viagensPrevistas: 15,
      pesoPorCarregamentoKg: 35000,
      saldoInicialToneladas: 525,
      motoristasNecessarios: 2,
      backupId: backup.getId(),
      backupUrl: backup.getUrl(),
      guiasLimpa: cleared,
      guiasAusentes: missingSheets,
      cadastrosMestresPreservados: true,
      baseAutenticacaoPreservada: true,
      arquivosDriveNaoExcluidos: true
    };
    props.setProperty(FT_HML_RESET_CFG_20261209.executedProperty, JSON.stringify({
      executedAt: now.toISOString(),
      backupId: backup.getId(),
      operationId: FT_HML_RESET_CFG_20261209.operationId
    }));
    Logger.log('FT_HML_RESET_HOMOLOGACAO '+JSON.stringify(summary));
    return summary;
  } finally {
    lock.releaseLock();
  }
}

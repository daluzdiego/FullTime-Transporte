/**
 * FULL TIME — Modelo de pesagens independentes, descargas parciais e ocorrências.
 *
 * Esta primeira etapa é aditiva: cria estruturas próprias e funções puras de cálculo.
 * Não altera a contabilização legada de tickets nem conclui viagens automaticamente.
 * A integração transacional com TICKETS/MOVIMENTACOES será feita após homologar o modelo.
 */
const FT_PESAGENS_SCHEMA_20261209 = Object.freeze({
  DESCARGAS: {
    sheet: 'DESCARGAS_VIAGEM',
    headers: ['ID','TICKET_ID','NUMERO_TICKET','OPERACAO_ID','PARTICIPACAO_ID','DESTINO_ID','CARREGAMENTO_TICKET_ID','PESO_RECEBIDO_KG','PESO_RECEBIDO_TONELADAS','PLACA_RECEBIMENTO','DATA_PESAGEM','REGISTRADO_EM','REGISTRADO_POR','STATUS','METADADOS']
  },
  OCORRENCIAS: {
    sheet: 'OCORRENCIAS_VIAGEM',
    headers: ['ID','OPERACAO_ID','PARTICIPACAO_ID','CARREGAMENTO_TICKET_ID','TIPO','DESCRICAO','LOCAL','DATA_HORA_OCORRENCIA','REGISTRADO_EM','REGISTRADO_POR','EVIDENCIA_URL','JUSTIFICATIVA_SEM_EVIDENCIA','STATUS','METADADOS']
  },
  TROCAS: {
    sheet: 'TROCAS_VEICULO',
    headers: ['ID','OPERACAO_ID','PARTICIPACAO_ID','CARREGAMENTO_TICKET_ID','OCORRENCIA_ID','PLACA_ORIGINAL','PLACA_SUBSTITUTA','MOTORISTA_ORIGINAL_ID','MOTORISTA_SUBSTITUTO_ID','AUTORIZADO_POR','AUTORIZADO_EM','MOTIVO','EVIDENCIA_URL','JUSTIFICATIVA_SEM_EVIDENCIA','STATUS','METADADOS']
  }
});

/** Normaliza uma leitura positiva em kg; não interpreta ponto/vírgula ambiguamente. */
function ftPesagensNumeroKg_(value) {
  var n = typeof value === 'number' ? value : ftTicketParseBrazilianWeightNumber_(value);
  if (!(isFinite(n) && n > 0)) throw new Error('Peso da balança deve ser um número positivo em kg.');
  return n;
}

/**
 * Compara balanças independentes e acumula recebimentos parciais.
 * A diferença é informativa; não aprova/reprova nem altera o peso de origem.
 */
function ftPesagensCalcularResumo_(pesoOrigemKg, recebimentosKg) {
  var origem = ftPesagensNumeroKg_(pesoOrigemKg);
  if (!Array.isArray(recebimentosKg)) throw new Error('Informe a lista de pesagens de recebimento.');
  var eventos = recebimentosKg.map(function(v) { return ftPesagensNumeroKg_(v); });
  var recebido = eventos.reduce(function(total, v) { return total + v; }, 0);
  var diferenca = recebido - origem;
  var saldoAritmetico = origem - recebido;
  return {
    pesoOrigemKg: origem,
    pesoOrigemToneladas: origem / 1000,
    pesagensRecebimento: eventos.length,
    pesosRecebimentoKg: eventos.slice(),
    pesoRecebidoAcumuladoKg: recebido,
    pesoRecebidoAcumuladoToneladas: recebido / 1000,
    diferencaKg: diferenca,
    diferencaPercentual: diferenca / origem * 100,
    saldoAritmeticoKg: saldoAritmetico,
    saldoAritmeticoToneladas: saldoAritmetico / 1000,
    situacao: Math.abs(diferenca) < 0.000001 ? 'IGUAL' : (diferenca > 0 ? 'RECEBIMENTO_MAIOR' : 'RECEBIMENTO_MENOR'),
    requerConferencia: Math.abs(diferenca) >= 0.000001,
    conclusaoAutomaticaPermitida: false
  };
}

/** Cria apenas guias ausentes e acrescenta cabeçalhos ausentes ao final; nunca limpa/reordena. */
function prepararEstruturaPesagensViagemFullTime() {
  var dbId = PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
  if (!dbId) throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
  var ss = SpreadsheetApp.openById(dbId);
  var result = [];
  Object.keys(FT_PESAGENS_SCHEMA_20261209).forEach(function(key) {
    var spec = FT_PESAGENS_SCHEMA_20261209[key];
    var sh = ss.getSheetByName(spec.sheet);
    var created = false;
    if (!sh) {
      sh = ss.insertSheet(spec.sheet);
      sh.getRange(1, 1, 1, spec.headers.length).setValues([spec.headers]);
      sh.setFrozenRows(1);
      created = true;
    } else {
      var width = Math.max(1, sh.getLastColumn());
      var existing = sh.getLastColumn() ? sh.getRange(1, 1, 1, width).getDisplayValues()[0].map(function(v) { return String(v || '').trim().toUpperCase(); }) : [];
      var missing = spec.headers.filter(function(h) { return existing.indexOf(h) < 0; });
      if (missing.length) sh.getRange(1, width + 1, 1, missing.length).setValues([missing]);
    }
    var actual = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(function(v) { return String(v || '').trim().toUpperCase(); }) : [];
    var duplicates = actual.filter(function(v, i) { return v && actual.indexOf(v) !== i; });
    var missingAfter = spec.headers.filter(function(h) { return actual.indexOf(h) < 0; });
    result.push({guia:spec.sheet,criada:created,colunas:actual.length,cabecalhosAusentes:missingAfter,duplicados:Array.from(new Set(duplicates))});
  });
  var ok = result.every(function(x) { return x.cabecalhosAusentes.length === 0 && x.duplicados.length === 0; });
  var summary = {ok:ok,modo:'PREPARACAO_ADITIVA_SEM_LIMPEZA',guias:result};
  Logger.log('FT_PESAGENS_PREPARACAO ' + JSON.stringify(summary));
  if (!ok) throw new Error('Estrutura de pesagens possui cabeçalhos ausentes ou duplicados: ' + JSON.stringify(result));
  return summary;
}

/** Teste puro: não acessa planilha, Drive, sessão ou serviços externos. */
function testarModeloPesagensIndependentesFullTime() {
  var cases = [
    {name:'balancas iguais',origin:32320,receipts:[32320],expected:0,status:'IGUAL'},
    {name:'diferenca positiva de 80 kg',origin:32320,receipts:[32400],expected:80,status:'RECEBIMENTO_MAIOR'},
    {name:'diferenca negativa',origin:32400,receipts:[32320],expected:-80,status:'RECEBIMENTO_MENOR'},
    {name:'duas descargas parciais',origin:29960,receipts:[12000,10000],expected:-7960,status:'RECEBIMENTO_MENOR'},
    {name:'tres recebimentos parciais',origin:29960,receipts:[10000,10000,9960],expected:0,status:'IGUAL'}
  ];
  var results = cases.map(function(c) {
    var r = ftPesagensCalcularResumo_(c.origin,c.receipts);
    return {caso:c.name,ok:Math.abs(r.diferencaKg-c.expected)<0.000001 && r.situacao===c.status && r.conclusaoAutomaticaPermitida===false,resultado:r};
  });
  var failed = results.filter(function(x) { return !x.ok; });
  var summary = {ok:failed.length===0,testes:results.length,aprovados:results.length-failed.length,reprovados:failed,resultados:results};
  Logger.log('FT_TESTE_MODELO_PESAGENS_INDEPENDENTES ' + JSON.stringify(summary));
  if (failed.length) throw new Error('Falha nos testes do modelo de pesagens: ' + JSON.stringify(failed));
  return summary;
}

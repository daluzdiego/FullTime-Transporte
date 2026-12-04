const FT_CONFIG = {
  APP_NAME: 'FULL TIME',
  DB_PROPERTY: 'FT_DATABASE_ID',
  SESSION_PREFIX: 'FT_SESSION_',
  SESSION_TTL_SECONDS: 21600
};


/**
 * Conecta a base operacional e valida os espelhos sincronizados da planilha do Bruno.
 * Não cria outra planilha, não apaga guias existentes e não altera FT_DATABASE_ID.
 * Execute manualmente no Apps Script após conferir que a URL é a planilha correta.
 */
function conectarPlanilhaOperacionalFullTime() {
  const spreadsheetId = '11f2Z2ojMpGI4BSMtRA3CtvwFqy0dnVtA3-CArYr2HdE';
  const ss = SpreadsheetApp.openById(spreadsheetId);
  PropertiesService.getScriptProperties().setProperty('FT_REGISTRY_DATABASE_ID', spreadsheetId);
  console.log('Fonte única conectada: ' + ss.getUrl());
  console.log('Cadastros, operações e escala serão lidos e gravados diretamente nesta planilha.');
  return ss.getUrl();
}

/**
 * Remove somente credenciais exclusivas da antiga integração WhatsApp.
 * Pré-condições: sincronizar a versão sem WhatsAppTickets.gs e confirmar que
 * os comprovantes do portal continuam disponíveis. Nunca remove a pasta Drive.
 */
function FT_REMOVER_CREDENCIAIS_WHATSAPP_DESCONTINUADAS_20261203() {
  if (typeof doPost === 'function') {
    throw new Error('Ainda existe um endpoint doPost no projeto. Remova/revise o arquivo antigo antes de limpar as credenciais.');
  }
  if (typeof registrarReciboViagemFullTime !== 'function' || typeof ftTicketFolder_ !== 'function') {
    throw new Error('O módulo de comprovantes do portal não está carregado. A limpeza foi cancelada.');
  }
  const keys = [
    'FT_WA_VERIFY_TOKEN',
    'FT_WA_WEBHOOK_SECRET',
    'FT_WA_ACCESS_TOKEN',
    'FT_WA_PHONE_NUMBER_ID',
    'FT_WA_GRAPH_VERSION'
  ];
  const props = PropertiesService.getScriptProperties();
  const removed = [];
  keys.forEach(function(key) {
    if (props.getProperty(key) !== null) {
      props.deleteProperty(key);
      removed.push(key);
    }
  });
  return {
    ok: true,
    propriedadesRemovidas: removed,
    preservada: ['FT_TICKET_DRIVE_FOLDER_ID'],
    mensagem: 'Credenciais exclusivas do webhook removidas. Pasta e comprovantes do portal preservados.'
  };
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const template = HtmlService.createTemplateFromFile('Index');
  template.LOGIN_BG = getLoginBackground_();
  template.RESET_TOKEN = String(p.reset || '');
  return template.evaluate()
    .setTitle('Full Time | Gestão de Transporte')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Execute uma única vez no editor do Apps Script. */
function configurarSistemaFullTime() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(FT_CONFIG.DB_PROPERTY)) {
    throw new Error('A base já foi criada. Use abrirBaseFullTime() para acessá-la.');
  }

  const ss = SpreadsheetApp.create('FULL TIME — Base Operacional');
  const schemas = {
    USUARIOS: ['ID', 'LOGIN', 'NOME', 'PERFIL', 'SALT', 'HASH_SENHA', 'ATIVO', 'TROCAR_SENHA', 'CRIADO_EM'],
    AUDITORIA: ['DATA_HORA', 'LOGIN', 'ACAO', 'ENTIDADE', 'REGISTRO_ID', 'DETALHES']
  };

  Object.keys(schemas).forEach((name, index) => {
    const sheet = index === 0 ? ss.getSheets()[0] : ss.insertSheet(name);
    sheet.setName(name);
    sheet.getRange(1, 1, 1, schemas[name].length).setValues([schemas[name]]);
    sheet.getRange(1, 1, 1, schemas[name].length)
      .setFontWeight('bold').setBackground('#eaf2ff').setFontColor('#16345c');
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, schemas[name].length);
  });

  criarAdminInicial_(ss.getSheetByName('USUARIOS'), 'Diego', 'Diego');
  criarAdminInicial_(ss.getSheetByName('USUARIOS'), 'Bruno', 'Bruno');
  props.setProperty(FT_CONFIG.DB_PROPERTY, ss.getId());
  console.log('Base criada: ' + ss.getUrl());
  console.log('Usuários iniciais: Diego e Bruno. Senha temporária: Admin. Troca obrigatória no primeiro acesso.');
  return ss.getUrl();
}

function criarAdminInicial_(sheet, login, nome) {
  const salt = Utilities.getUuid();
  sheet.appendRow([
    Utilities.getUuid(), login, nome, 'ADMIN', salt,
    hashSenha_(salt, 'Admin'), true, true, new Date()
  ]);
}

function abrirBaseFullTime() {
  return SpreadsheetApp.openById(getDbId_()).getUrl();
}

function loginFullTime(email, senha) {
  email = String(email || '').trim().toLowerCase();
  senha = String(senha || '');
  if (!email || !senha) throw new Error('Informe seu e-mail e sua senha.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Informe um endereço de e-mail válido.');
  const sh = getSheet_('USUARIOS');
  FT_AUTH_ensureUserHeaders_(sh);
  const values = sh.getDataRange().getValues();
  const map = FT_AUTH_headerMap_(sh);
  const user = values.slice(1).find(r => String(r[map.EMAIL] || '').trim().toLowerCase() === email && r[map.ATIVO] === true);
  if (!user || hashSenha_(String(user[map.SALT]), senha) !== String(user[map.HASH_SENHA])) {
    throw new Error('E-mail ou senha inválidos.');
  }
  const token = Utilities.getUuid() + Utilities.getUuid();
  const session = {
    id: String(user[map.ID]), login: email, email: email,
    nome: String(user[map.NOME]), perfil: String(user[map.PERFIL]),
    motoristaId: map.MOTORISTA_ID !== undefined ? String(user[map.MOTORISTA_ID] || '') : '',
    trocarSenha: user[map.TROCAR_SENHA] === true
  };
  CacheService.getScriptCache().put(FT_CONFIG.SESSION_PREFIX + token, JSON.stringify(session), FT_CONFIG.SESSION_TTL_SECONDS);
  auditar_(session, 'LOGIN', 'SESSAO', '', 'Login por e-mail efetuado');
  return { token: token, user: session };
}

/**
 * Restaura a sessão já autenticada usada pelo Index.html.
 * Não cria sessão nova nem altera dados; apenas valida o token no cache.
 */
function restaurarSessaoFullTime(token) {
  const session = obterSessao_(token);
  return { user: session };
}

/**
 * Homologação estática dos endpoints críticos do portal e convocações.
 * Somente leitura: não abre planilhas, não cria ofertas e não envia mensagens.
 */
function FT_TESTAR_CONTRATO_PORTAL_CONVOCACOES_20261125() {
  const checks = [
    ['restaurarSessaoFullTime', typeof restaurarSessaoFullTime === 'function'],
    ['obterPortalMotoristaFullTime', typeof obterPortalMotoristaFullTime === 'function'],
    ['obterPortalMotoristaFullTimeV2', typeof obterPortalMotoristaFullTimeV2 === 'function'],
    ['responderOfertaMotoristaFullTime', typeof responderOfertaMotoristaFullTime === 'function'],
    ['listarDestinosPortalMotoristaFullTime', typeof listarDestinosPortalMotoristaFullTime === 'function'],
    ['registrarReciboViagemFullTime', typeof registrarReciboViagemFullTime === 'function'],
    ['FT_analisarReciboComIA_', typeof FT_analisarReciboComIA_ === 'function'],
    ['obterPainelFullTime', typeof obterPainelFullTime === 'function'],
    ['obterCentroOperacoesFullTime', typeof obterCentroOperacoesFullTime === 'function'],
    ['FT_adicionarConvocadoManualFullTime', typeof FT_adicionarConvocadoManualFullTime === 'function'],
    ['FT_substituirConvocadoPendenteFullTime', typeof FT_substituirConvocadoPendenteFullTime === 'function'],
    ['FT_cancelarConvocacaoPendenteFullTime', typeof FT_cancelarConvocacaoPendenteFullTime === 'function'],
    ['FT_iniciarConvocacaoAutomaticaFullTime', typeof FT_iniciarConvocacaoAutomaticaFullTime === 'function'],
    ['gerarPreviaEscalaDestinosFullTime', typeof gerarPreviaEscalaDestinosFullTime === 'function'],
    ['salvarEdicaoPreviaEscalaFullTime', typeof salvarEdicaoPreviaEscalaFullTime === 'function'],
    ['aprovarPreviaEscalaDestinosFullTime', typeof aprovarPreviaEscalaDestinosFullTime === 'function'],
    ['testarRegrasPreEscalaEditavelFullTime', typeof testarRegrasPreEscalaEditavelFullTime === 'function'],
    ['FT_processarLembretesEmailConvocacao_', typeof FT_processarLembretesEmailConvocacao_ === 'function']
  ];
  const ttlMs = typeof FT_AUTO_TTL_ === 'number' ? FT_AUTO_TTL_ : null;
  const prazoDuasHoras = ttlMs === 2 * 60 * 60 * 1000;
  const faltantes = checks.filter(item => !item[1]).map(item => item[0]);
  const preEscalaRules = typeof testarRegrasPreEscalaEditavelFullTime === 'function' ? testarRegrasPreEscalaEditavelFullTime() : {ok:false};
  const editRules = typeof testarRegraEdicaoConvocacaoFullTime === 'function' ? testarRegraEdicaoConvocacaoFullTime() : {ok:false};
  const result = {
    ok: faltantes.length === 0 && prazoDuasHoras && preEscalaRules.ok === true && editRules.ok === true,
    testesRegrasPreEscala: preEscalaRules,
    testesBloqueioConvocacaoConfirmada: editRules,
    modo: 'SOMENTE_LEITURA_SEM_PLANILHA_SEM_EMAIL_SEM_OFERTA',
    endpointsVerificados: checks.length,
    endpointsAusentes: faltantes,
    prazoOfertaMs: ttlMs,
    prazoOfertaHoras: ttlMs === null ? null : ttlMs / 3600000,
    prazoDuasHoras: prazoDuasHoras
  };
  Logger.log('FULL TIME — CONTRATO PORTAL/CONVOCACOES: ' + JSON.stringify(result));
  return result;
}

function encerrarSessaoFullTime(token) {
  const session = obterSessao_(token);
  auditar_(session, 'LOGOUT', 'SESSAO', '', 'Sessão encerrada');
  CacheService.getScriptCache().remove(FT_CONFIG.SESSION_PREFIX + token);
  return true;
}

function trocarSenhaInicial(token, novaSenha) {
  const session = obterSessao_(token);
  if (String(novaSenha || '').length < 10) throw new Error('Use uma senha com pelo menos 10 caracteres.');
  const sh = getSheet_('USUARIOS');
  const rows = sh.getDataRange().getValues();
  const idx = rows.findIndex((r, i) => i > 0 && String(r[0]) === session.id);
  if (idx < 1) throw new Error('Usuário não encontrado.');
  const salt = Utilities.getUuid();
  sh.getRange(idx + 1, 5, 1, 2).setValues([[salt, hashSenha_(salt, novaSenha)]]);
  sh.getRange(idx + 1, 8).setValue(false);
  session.trocarSenha = false;
  CacheService.getScriptCache().put(FT_CONFIG.SESSION_PREFIX + token, JSON.stringify(session), FT_CONFIG.SESSION_TTL_SECONDS);
  auditar_(session, 'TROCA_SENHA', 'USUARIO', session.id, 'Senha temporária substituída');
  return { user: session };
}

function obterPainelFullTime(token) {
  const session = obterSessao_(token);
  exigirAdmin_(session);

  // Diagnóstico temporário de ponta a ponta: identifica a origem e o volume
  // efetivamente entregue à interface, sem expor CPF, telefone ou e-mail.
  const ssId = PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID') || '';
  const motoristas = listarRegistros_('MOTORISTAS');
  const cavalos = listarRegistros_('CAVALOS');
  const carretas = listarRegistros_('CARRETAS');
  const conjuntos = listarRegistros_('CONJUNTOS');
  const payload = {
    user: session,
    motoristas: motoristas,
    documentos: (function(){const sh=getSheet_('DOCUMENTOS'),v=sh.getDataRange().getValues();return v.length<2?[]:v.slice(1).map(r=>({id:String(r[0]||''),criado:String(r[1]||''),status:String(r[2]||''),campos:r.slice(3).map(v=>String(v==null?'':v))}));})(),
    cavalos: cavalos,
    carretas: carretas,
    conjuntos: conjuntos,
    operacoes: listarOperacoesFullTime(token),
    participacoesOperacoes: listarRegistros_('PARTICIPACAO_OPERACOES'),
    locais: listarRegistros_('LOCAIS'),
    // Contadores derivados dos arrays já carregados, sem novas leituras da planilha.
    counts: {
      motoristas: motoristas.filter(r=>String(r.status||'').toUpperCase()==='ATIVO').length,
      cavalos: cavalos.filter(r=>String(r.status||'').toUpperCase()==='ATIVO').length,
      carretas: carretas.filter(r=>String(r.status||'').toUpperCase()==='ATIVO').length,
      conjuntos: conjuntos.filter(r=>String(r.status||'').toUpperCase()==='ATIVO').length,
      pendentes: [motoristas,cavalos,carretas].reduce((total,rows)=>total+rows.filter(r=>String(r.status||'').toUpperCase()==='PENDENTE_REVISAO').length,0)
    },
    diagnosticoBase: {
      planilhaId: ssId,
      motoristasEntregues: motoristas.length,
      cavalosEntregues: cavalos.length,
      carretasEntregues: carretas.length,
      conjuntosEntregues: conjuntos.length,
      usuarioPerfil: String(session.perfil || '')
    }
  };
  Logger.log('FT_UI_PAYLOAD_DIAGNOSTICO: ' + JSON.stringify(payload.diagnosticoBase));
  // google.script.run serializa objetos aninhados com limites próprios.
  // Entregar JSON como string garante transporte consistente de todos os campos.
  return JSON.stringify(payload);
}

/**
 * Prepara as guias operacionais na planilha oficial já conectada.
 * Não apaga nem renomeia guias existentes e não altera os cadastros atuais.
 * Execute manualmente uma vez no Apps Script após revisar a planilha oficial.
 */
/**
 * Cria somente as quatro guias auxiliares da escala, sem alterar guias existentes.
 * Executar uma vez após conectar FT_REGISTRY_DATABASE_ID à planilha operacional.
 */
function prepararGuiasEscalaFullTime() {
  const id = PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
  if (!id) throw new Error('FT_REGISTRY_DATABASE_ID não configurado. Execute conectarPlanilhaOperacionalFullTime() primeiro.');
  const ss = SpreadsheetApp.openById(id);
  const schemas = {
    DISPONIBILIDADE_DIARIA: ['ID','CRIADO_EM','DATA_OPERACAO','MOTORISTA_ID','STATUS_DISPONIBILIDADE','CONFIRMADO_EM','INDISPONIVEL_EM','MOTIVO','ATUALIZADO_POR'],
    FILA_MOTORISTAS: ['ID','DATA_ENTRADA','MOTORISTA_ID','CONJUNTO_ID','STATUS_FILA','ULTIMA_OFERTA_EM','ULTIMA_OPERACAO_CONCLUIDA_EM','VIAGENS_PERIODO','OBSERVACOES'],
    EVENTOS_ESCALA: ['ID','DATA_HORA','TIPO_EVENTO','OPERACAO_ID','MOTORISTA_ID','CONJUNTO_ID','POSICAO_ANTERIOR','POSICAO_NOVA','MOTIVO','REGISTRADO_POR']
  };
  const resultado = [];
  Object.keys(schemas).forEach(function(name) {
    let sh = ss.getSheetByName(name);
    let criada = false;
    if (!sh) {
      sh = ss.insertSheet(name);
      criada = true;
    }
    const headers = schemas[name];
    const width = sh.getLastColumn();
    const row = width ? sh.getRange(1, 1, 1, width).getDisplayValues()[0].map(function(v) { return String(v || '').trim(); }) : [];
    if (name === 'FILA_MOTORISTAS' && row[6] === 'ULTIMA_CARGA_CONCLUIDA_EM') { sh.getRange(1,7).setValue('ULTIMA_OPERACAO_CONCLUIDA_EM'); row[6] = 'ULTIMA_OPERACAO_CONCLUIDA_EM'; }
    if (name === 'EVENTOS_ESCALA' && row[3] === 'CARGA_ID') { sh.getRange(1,4).setValue('OPERACAO_ID'); row[3] = 'OPERACAO_ID'; }
    if (row.every(function(v) { return !v; })) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    } else if (row.length !== headers.length || headers.some(function(h, i) { return row[i] !== h; })) {
      throw new Error('A guia ' + name + ' já existe com cabeçalhos diferentes. Não alterei os dados dessa guia.');
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#eaf2ff').setFontColor('#16345c').setWrap(true);
    sh.autoResizeColumns(1, headers.length);
    resultado.push({guia: name, criada: criada, colunas: headers.length});
  });
  const resposta = {sucesso: true, planilhaId: id, guias: resultado};
  Logger.log('FULL TIME — GUIAS DE ESCALA: ' + JSON.stringify(resposta));
  return resposta;
}

function prepararBaseOperacionalFullTime() {
  const id = PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
  if (!id) throw new Error('A planilha operacional ainda não está conectada. Execute conectarPlanilhaOperacionalFullTime() primeiro.');
  const ss = SpreadsheetApp.openById(id);
  const schemas = {
    OPERACOES: ['ID','CRIADO_EM','STATUS','DATA_OPERACAO','CLIENTE','NOME_OPERACAO','ORIGEM','DESTINO','CATEGORIA','VOLUME_TOTAL_TONELADAS','TOTAL_VIAGENS_PREVISTAS','SALDO_TONELADAS','OBSERVACOES','CRIADO_POR','VIAGENS_REALIZADAS','TIPO_OPERACAO','PRODUTO_SERVICO','DISTANCIA_KM','DATA_ENTREGA','JANELA_INICIO','JANELA_FIM','TEMPO_ESTIMADO_HORAS'],
    DESTINOS_OPERACAO: ['ID','CRIADO_EM','OPERACAO_ID','ORDEM_ENTREGA','CLIENTE_DESTINO','LOCAL_ENTREGA','CIDADE_UF','VOLUME_PREVISTO_TONELADAS','VOLUME_ENTREGUE_TONELADAS','SALDO_TONELADAS','STATUS','DATA_PREVISTA','OBSERVACOES'],
    DOCUMENTOS: ['ID_DOCUMENTO','CRIADO_EM','STATUS','TIPO_DOCUMENTO','ENTIDADE','ID_EXTERNO','NUMERO_DOCUMENTO','DATA_EMISSAO','DATA_VALIDADE','OBSERVACOES'],
    ENTRADA_OPERACOES_IA: ['ID','RECEBIDO_EM','ORIGEM_MENSAGEM','MENSAGEM_BRUTA','CLIENTE','NOME_OPERACAO','ORIGEM','DESTINO','DATA_OPERACAO','VOLUME_TONELADAS','VIAGENS_PREVISTAS','PRODUTO','TIPO_OPERACAO','STATUS_INTERPRETACAO','OPERACAO_ID','OBSERVACOES','INTERPRETACAO_JSON','PROCESSADO_EM'],
    PARTICIPACAO_OPERACOES: ['ID','CRIADO_EM','OPERACAO_ID','CONJUNTO_ID','MOTORISTA_ID','STATUS_PARTICIPACAO','INICIO_EM','SAIDA_EM','RETORNO_EM','TONELADAS_MOVIMENTADAS','VIAGENS_CONCLUIDAS','MOTIVO','REGISTRADO_POR','OFERTADA_EM','RESPONDIDA_EM','EXPIRA_EM','ORIGEM_OFERTA','OBSERVACOES_OFERTA','DATA_OPERACAO_OFERTA','HORARIO_OPERACAO_OFERTA','JANELA_FIM_OFERTA'],
    MOVIMENTACOES_OPERACAO: ['ID','DATA_HORA','OPERACAO_ID','PARTICIPACAO_ID','CONJUNTO_ID','TONELADAS','VIAGEM_CONCLUIDA','OBSERVACOES','REGISTRADO_POR','QUANTIDADE_VIAGENS','ID_DESTINO'],
    LOCAIS: ['ID','CRIADO_EM','STATUS','NOME_LOCAL','CLIENTE','TIPO_LOCAL','ENDERECO','CIDADE_UF','REGRAS_OBSERVACOES'],
    REGRAS_OPERACIONAIS: ['ID','CRIADO_EM','STATUS','LOCAL_ID','PESO_MIN_TONELADAS','PESO_MAX_TONELADAS','TIPO_CAVALO','TIPO_CARRETA','EXIGENCIAS','OBSERVACOES'],
    DISPONIBILIDADE_DIARIA: ['ID','CRIADO_EM','DATA_OPERACAO','MOTORISTA_ID','STATUS_DISPONIBILIDADE','CONFIRMADO_EM','INDISPONIVEL_EM','MOTIVO','ATUALIZADO_POR'],
    FILA_MOTORISTAS: ['ID','DATA_ENTRADA','MOTORISTA_ID','CONJUNTO_ID','STATUS_FILA','ULTIMA_OFERTA_EM','ULTIMA_OPERACAO_CONCLUIDA_EM','VIAGENS_PERIODO','OBSERVACOES'],
    EVENTOS_ESCALA: ['ID','DATA_HORA','TIPO_EVENTO','OPERACAO_ID','MOTORISTA_ID','CONJUNTO_ID','POSICAO_ANTERIOR','POSICAO_NOVA','MOTIVO','REGISTRADO_POR']
  };
  Object.keys(schemas).forEach(function(name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = schemas[name];
    const oldWidth = sh.getLastColumn();
    const row = oldWidth ? sh.getRange(1,1,1,oldWidth).getDisplayValues()[0].map(v => String(v || '').trim()) : [];
    if (name === 'OPERACOES' && row[10] === 'TOTAL_CARGAS_PREVISTAS') {
      sh.getRange(1,11).setValue('TOTAL_VIAGENS_PREVISTAS');
      row[10] = 'TOTAL_VIAGENS_PREVISTAS';
    }
    if (name === 'FILA_MOTORISTAS' && row[6] === 'ULTIMA_CARGA_CONCLUIDA_EM') { sh.getRange(1,7).setValue('ULTIMA_OPERACAO_CONCLUIDA_EM'); row[6] = 'ULTIMA_OPERACAO_CONCLUIDA_EM'; }
    if (name === 'EVENTOS_ESCALA' && row[3] === 'CARGA_ID') { sh.getRange(1,4).setValue('OPERACAO_ID'); row[3] = 'OPERACAO_ID'; }
    if (name === 'OPERACOES') {
      // OPERACOES pode ter colunas adicionais e ordem ampliada. Preservar tudo;
      // TOTAL_VIAGENS_CONCLUIDAS é alias compatível de VIAGENS_REALIZADAS.
      const norm = v => String(v || '').trim().toUpperCase();
      const existing = row.map(norm);
      const aliases = { VIAGENS_REALIZADAS: ['VIAGENS_REALIZADAS','TOTAL_VIAGENS_CONCLUIDAS'] };
      const missing = headers.filter(h => {
        const alternatives = aliases[h] || [h];
        return !alternatives.some(a => existing.indexOf(norm(a)) !== -1);
      });
      if (row.every(v => !v)) {
        sh.getRange(1,1,1,headers.length).setValues([headers]);
      } else if (missing.length) {
        sh.getRange(1,sh.getLastColumn()+1,1,missing.length).setValues([missing]);
      }
    } else if (row.every(v => !v)) {
      sh.getRange(1,1,1,headers.length).setValues([headers]);
    } else {
      const prefix = headers.every((h,i) => row[i] === h);
      if (prefix && row.length < headers.length) {
        sh.getRange(1,row.length+1,1,headers.length-row.length).setValues([headers.slice(row.length)]);
      } else if (!prefix) {
        throw new Error('A guia ' + name + ' já existe com cabeçalhos incompatíveis. Nenhum dado foi sobrescrito; revise essa guia antes de continuar.');
      }
    }
    sh.setFrozenRows(1);
    const formatWidth = Math.max(sh.getLastColumn(), headers.length);
    sh.getRange(1,1,1,formatWidth).setFontWeight('bold').setBackground('#eaf2ff').setFontColor('#16345c').setWrap(true);
    sh.autoResizeColumns(1,formatWidth);
  });
  console.log('Guias operacionais verificadas/criadas na planilha: ' + ss.getUrl());
  return ss.getUrl();
}

function atualizarStatusFullTime(token, entidade, id, status) {
  const session=obterSessao_(token); exigirAdmin_(session);
  const entidades=['MOTORISTAS','CAVALOS','CARRETAS','CONJUNTOS'];
  if(entidades.indexOf(entidade)===-1)throw new Error('Tipo de cadastro inválido.');
  if(!id)throw new Error('Identificador do cadastro não informado.');
  if(['PENDENTE_REVISAO','ATIVO','INATIVO'].indexOf(status)===-1)throw new Error('Status inválido.');
  const registro=listarRegistros_(entidade).find(function(r){return String(r.id)===String(id);});
  if(!registro)throw new Error('Registro não encontrado na base principal.');
  if(entidade==='CONJUNTOS' && status==='ATIVO'){
    const fields=registro.campos||[];
    const required=[['MOTORISTAS',fields[0],'motorista'],['CAVALOS',fields[1],'cavalo']];
    if(fields[2])required.push(['CARRETAS',fields[2],'carreta do meio']);
    if(fields[3])required.push(['CARRETAS',fields[3],'carreta final']);
    required.forEach(function(item){
      const asset=listarRegistros_(item[0]).find(function(r){return String(r.id)===String(item[1]);});
      if(!asset||String(asset.status)!=='ATIVO')throw new Error('Não é possível ativar o conjunto: '+item[2]+' precisa estar ATIVO e aprovado.');
    });
    if(!(Number(fields[7])>0))throw new Error('Não é possível ativar o conjunto: informe a capacidade útil total no cadastro do Bruno.');
  }
  ftSaveStatusOverride_(entidade,id,status,session);
  auditar_(session,'ALTERAR_STATUS',entidade,id,status);
  const labels={MOTORISTAS:'Motorista',CAVALOS:'Cavalo mecânico',CARRETAS:'Carreta',CONJUNTOS:'Conjunto veicular'};
  return {ok:true,message:labels[entidade]+(status==='ATIVO'?' aprovado(a) com sucesso.':status==='INATIVO'?' inativado(a).':' voltou para revisão.')};
}

function obterSessao_(token) {
  if (!token) throw new Error('Sua sessão expirou. Entre novamente.');
  const raw = CacheService.getScriptCache().get(FT_CONFIG.SESSION_PREFIX + token);
  if (!raw) throw new Error('Sua sessão expirou. Entre novamente.');
  return JSON.parse(raw);
}
function exigirAdmin_(session) {
  if (!session || session.perfil !== 'ADMIN') throw new Error('Acesso restrito a administradores.');
}
function getDbId_() {
  const id = PropertiesService.getScriptProperties().getProperty(FT_CONFIG.DB_PROPERTY);
  if (!id) throw new Error('A base ainda não foi configurada. Execute configurarSistemaFullTime().');
  return id;
}

/**
 * Armazena decisões de aprovação separadas dos cadastros sincronizados do Bruno.
 * A guia é criada automaticamente na base interna de autenticação, sem alterar
 * as planilhas de frota ou os dados originais.
 */
function ftStatusOverridesSheet_() {
  const ss = SpreadsheetApp.openById(getDbId_());
  let sh = ss.getSheetByName('FT_STATUS_CADASTROS');
  if (!sh) {
    sh = ss.insertSheet('FT_STATUS_CADASTROS');
    sh.getRange(1, 1, 1, 5).setValues([['ENTIDADE','ID_CADASTRO','STATUS','ATUALIZADO_EM','ATUALIZADO_POR']]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, 5).setFontWeight('bold').setBackground('#eaf2ff').setFontColor('#16345c');
  }
  return sh;
}

function ftReadStatusOverrides_(entidade) {
  const sh = ftStatusOverridesSheet_();
  const last = sh.getLastRow();
  const result = {};
  if (last < 2) return result;
  const values = sh.getRange(2, 1, last - 1, 5).getValues();
  values.forEach(function(row) {
    if (String(row[0] || '').trim().toUpperCase() !== String(entidade || '').trim().toUpperCase()) return;
    const id = String(row[1] || '').trim();
    const status = String(row[2] || '').trim().toUpperCase();
    if (id && ['PENDENTE_REVISAO','ATIVO','INATIVO'].indexOf(status) !== -1) result[id] = status;
  });
  return result;
}

function ftSaveStatusOverride_(entidade, id, status, session) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = ftStatusOverridesSheet_();
    const entityKey = String(entidade || '').trim().toUpperCase();
    const idKey = String(id || '').trim();
    const statusKey = String(status || '').trim().toUpperCase();
    if (!entityKey || !idKey) throw new Error('Entidade e identificador são obrigatórios para salvar a aprovação.');
    const last = sh.getLastRow();
    if (last >= 2) {
      const rows = sh.getRange(2, 1, last - 1, 2).getDisplayValues();
      for (let i = rows.length - 1; i >= 0; i--) {
        if (String(rows[i][0]).trim().toUpperCase() === entityKey && String(rows[i][1]).trim() === idKey) {
          sh.getRange(i + 2, 3, 1, 3).setValues([[statusKey, new Date(), session ? session.login : '']]);
          return {ok:true, updated:true};
        }
      }
    }
    sh.appendRow([entityKey, idKey, statusKey, new Date(), session ? session.login : '']);
    return {ok:true, updated:false};
  } finally {
    lock.releaseLock();
  }
}

/**
 * Arquiva, sem excluir dados, as antigas guias que deixaram de fazer parte do fluxo.
 * Execute somente depois de confirmar que os espelhos FT_CADASTRO_BRUNO_* estão atualizados.
 */
function arquivarGuiasLegadasFullTime() {
  const registryId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
  if(!registryId)throw new Error('FT_REGISTRY_DATABASE_ID não está configurado. Execute conectarPlanilhaOperacionalFullTime().');
  const ss=SpreadsheetApp.openById(registryId);
  const names=['CAMINHOES','CARGAS','ESCALAS','HISTORICO_OPERACOES','OFERTAS_CARGAS','MOTORISTAS','CAVALOS','CARRETAS','CONJUNTOS'];
  const archived=[];
  names.forEach(function(name){
    const sh=ss.getSheetByName(name);
    if(!sh)return;
    let target='LEGADO_'+name, suffix=1;
    while(ss.getSheetByName(target)){target='LEGADO_'+name+'_'+suffix;suffix++;}
    sh.setName(target);
    sh.hideSheet();
    archived.push(target);
  });
  return {ok:true,arquivadas:archived,message:archived.length+' guia(s) legada(s) arquivada(s), sem exclusão de dados.'};
}

function getSheet_(name) {
  // Fonte única: planilha principal. Somente autenticação e auditoria ficam na base interna.
  const props = PropertiesService.getScriptProperties();
  const registryId = props.getProperty('FT_REGISTRY_DATABASE_ID');
  const operationalTabs = ['MOTORISTAS','CAVALOS','CARRETAS','CONJUNTOS','DOCUMENTOS','LOCAIS','REGRAS_OPERACIONAIS','DISPONIBILIDADE_DIARIA','FILA_MOTORISTAS','EVENTOS_ESCALA','OPERACOES','DESTINOS_OPERACAO','PARTICIPACAO_OPERACOES','MOVIMENTACOES_OPERACAO','ENTRADA_OPERACOES_IA','TICKETS'];
  const authTabs = ['USUARIOS','AUDITORIA','TOKENS_RECUPERACAO'];
  if (registryId && operationalTabs.indexOf(name) !== -1) {
    const sh = SpreadsheetApp.openById(registryId).getSheetByName(name);
    if (!sh) throw new Error('A guia ' + name + ' não existe na planilha principal. Execute FT_CENTRAL_PREPARAR_E_RECONSTRUIR_TESTES_20261111().');
    return sh;
  }
  if (authTabs.indexOf(name) !== -1 || name === 'FT_STATUS_CADASTROS') {
    const sh = SpreadsheetApp.openById(getDbId_()).getSheetByName(name);
    if (!sh) throw new Error('Guia de autenticação não encontrada: ' + name);
    return sh;
  }
  throw new Error('Guia fora da arquitetura centralizada: ' + name);
}
function ftOperationHeaderMap_(sh) {
  const headers = sh.getLastColumn() ? sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0] : [];
  const map = {};
  headers.forEach((h,i) => {
    const key = String(h || '').trim().toUpperCase();
    if (key && map[key] === undefined) map[key] = i;
  });
  if (map.VIAGENS_REALIZADAS === undefined && map.TOTAL_VIAGENS_CONCLUIDAS !== undefined) {
    map.VIAGENS_REALIZADAS = map.TOTAL_VIAGENS_CONCLUIDAS;
  }
  return map;
}
function ftOperationAppendFullTime_(sh, data) {
  const map = ftOperationHeaderMap_(sh);
  const width = sh.getLastColumn();
  const row = new Array(width).fill('');
  Object.keys(data || {}).forEach(key => {
    const col = map[String(key).toUpperCase()];
    if (col !== undefined) row[col] = data[key];
  });
  ['ID','CRIADO_EM','STATUS','DATA_OPERACAO','CLIENTE','NOME_OPERACAO','ORIGEM','DESTINO','CATEGORIA','VOLUME_TOTAL_TONELADAS','TOTAL_VIAGENS_PREVISTAS','SALDO_TONELADAS','OBSERVACOES','CRIADO_POR','VIAGENS_REALIZADAS','TIPO_OPERACAO'].forEach(key => {
    if (map[key] === undefined) throw new Error('A guia OPERACOES não possui a coluna necessária: '+key);
  });
  sh.appendRow(row);
}
function listarRegistros_(name) {
  if (name === 'OPERACOES') {
    const sh = getSheet_('OPERACOES');
    const lastRow = sh.getLastRow();
    if (lastRow < 2) return [];
    const headers = sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0];
    const norm = value => String(value == null ? '' : value).trim().toUpperCase().replace(/[^A-Z0-9_]/g,'');
    const ix = {};
    headers.forEach((h,i)=>{const k=norm(h);if(k && ix[k]===undefined)ix[k]=i;});
    const rows = sh.getRange(2,1,lastRow-1,sh.getLastColumn()).getDisplayValues();
    const get = (row,key)=>ix[norm(key)]===undefined?'':String(row[ix[norm(key)]]||'');
    const fields = ['DATA_OPERACAO','CLIENTE','NOME_OPERACAO','ORIGEM','DESTINO','CATEGORIA','VOLUME_TOTAL_TONELADAS','TOTAL_VIAGENS_PREVISTAS','SALDO_TONELADAS','OBSERVACOES','CRIADO_POR','VIAGENS_REALIZADAS','TIPO_OPERACAO'];
    return rows.filter(row=>row.some(v=>v!=='')).map(row=>({
      id:get(row,'ID'),
      criado:get(row,'CRIADO_EM'),
      status:get(row,'STATUS'),
      campos:fields.map(key=>get(row,key))
    })).reverse();
  }
  const sh = getSheet_(name);
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];

  // Cabeçalhos e conteúdo são lidos no mesmo formato visual da planilha.
  // Isso evita deslocamentos/conversões de datas e mantém o índice de cada coluna.
  const headers = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  const rows = sh.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();
  const norm = value => String(value == null ? '' : value)
    .trim().toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9_]/g, '');
  const ix = {};
  headers.forEach((header, index) => {
    const key = norm(header);
    if (key && ix[key] === undefined) ix[key] = index;
  });

  const fieldOrder = {
    MOTORISTAS: ['NOME_COMPLETO','CPF','TELEFONE','EMAIL','CNH_NUMERO','CNH_CATEGORIA','CNH_VALIDADE','CIDADE_UF','OBSERVACOES'],
    CAVALOS: ['PLACA','MARCA','MODELO','ANO','TARA_TONELADAS','PBTC_MAX_TONELADAS','OBSERVACOES','CAPACIDADE_CARGA_TONELADAS'],
    CARRETAS: ['PLACA','TIPO_CARRETA','TARA_TONELADAS','CAPACIDADE_CARGA_TONELADAS','PBTC_MAX_TONELADAS','OBSERVACOES'],
    CONJUNTOS: ['MOTORISTA_ID','CAVALO_ID','CARRETA_MEIO_ID','CARRETA_FINAL_ID','OBSERVACOES','ESTADO_CONSERVACAO','RESTRICOES','CAPACIDADE_UTIL_TONELADAS','ATUALIZADO_POR']
  }[name];

  const overrides = ['MOTORISTAS','CAVALOS','CARRETAS','CONJUNTOS'].includes(name)
    ? ftReadStatusOverrides_(name) : {};

  return rows.filter(row => row.some(value => value !== '')).map(row => {
    const get = key => ix[norm(key)] === undefined ? '' : String(row[ix[norm(key)]] || '');
    const id = get('ID').trim();
    const created = get('CRIADO_EM');
    const fieldsByName = {};
    const keys = fieldOrder || headers.filter(header => !['ID','CRIADO_EM','STATUS'].includes(norm(header)));
    keys.forEach(key => { fieldsByName[key] = get(key); });
    const campos = keys.map(key => fieldsByName[key] || '');
    const item = {
      id: id,
      criado: created,
      status: String(overrides[id] || get('STATUS') || ''),
      campos: campos,
      camposPorNome: fieldsByName
    };
    if (name === 'CAVALOS' || name === 'CARRETAS') {
      item.capacidadeUtil = Number(String(get('CAPACIDADE_CARGA_TONELADAS')).replace(',', '.')) || 0;
    }
    return item;
  }).reverse();
}
function contarAtivos_(name) {
  const entity=({MOTORISTAS:'MOTORISTAS',CAVALOS:'CAVALOS',CARRETAS:'CARRETAS',CONJUNTOS:'CONJUNTOS'})[name];
  const rows=entity?listarRegistros_(entity).map(r=>[r.id,r.criado,r.status].concat(r.campos||[])):(function(){const sh=getSheet_(name),v=sh.getDataRange().getValues();return v.slice(1);})();
  return rows.filter(r => String(r[2]||'').toUpperCase() === 'ATIVO').length;
}
function contarStatus_(name, status) {
  const entity=({MOTORISTAS:'MOTORISTAS',CAVALOS:'CAVALOS',CARRETAS:'CARRETAS',CONJUNTOS:'CONJUNTOS'})[name];
  const rows=entity?listarRegistros_(entity).map(r=>[r.id,r.criado,r.status].concat(r.campos||[])):(function(){const sh=getSheet_(name),v=sh.getDataRange().getValues();return v.slice(1);})();
  return rows.filter(r => String(r[2]||'').toUpperCase() === String(status||'').toUpperCase()).length;
}
function duplicado_(name, col, value) {
  const sh = getSheet_(name), last = sh.getLastRow();
  if (last < 2) return false;
  return sh.getRange(2, col, last - 1, 1).getDisplayValues().flat().some(v => String(v).toUpperCase().replace(/[^A-Z0-9]/g, '') === String(value).toUpperCase().replace(/[^A-Z0-9]/g, ''));
}
function hashSenha_(salt, senha) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + senha, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}
function texto_(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }
function digitos_(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }
function cpfValido_(cpf) {
  if (!cpf || /^([0-9])\1+$/.test(cpf)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(cpf[i]) * (10 - i);
  let d1 = (sum * 10) % 11; if (d1 === 10) d1 = 0;
  if (d1 !== Number(cpf[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(cpf[i]) * (11 - i);
  let d2 = (sum * 10) % 11; if (d2 === 10) d2 = 0;
  return d2 === Number(cpf[10]);
}
function auditar_(session, acao, entidade, id, detalhes) {
  getSheet_('AUDITORIA').appendRow([new Date(), session ? session.login : '', acao, entidade, id, String(detalhes || '').slice(0, 500)]);
}
function getLoginBackground_() { return 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wgARCAMgBkADASIAAhEBAxEB/8QAGwAAAwEBAQEBAAAAAAAAAAAAAAECAwQFBgf/xAAaAQEBAQEBAQEAAAAAAAAAAAAAAQIDBAUG/9oADAMBAAIQAxAAAAHyBn3PzaGCKSopIikiG1kYIoiSgkpAMEMhDBMAByoYqYKDIkbWRkqGQhk0hk0hkslIkoIKCC0SUhDFBhJQklJEMRMFYnNDGo05WDmmDlGNQZANqmMTbE2TQx50DFQwQ0gNWAwTBAGiGySgkpUhkqVE1JRNSUZ1JZLBYsFhJTm5Kedy6eNy6rPSHbmpdPOk25RjlKTlbll1m5dHm5bJChIolJSSpoVjkVCbSShJbVN5ybxhnrPRllO+V5i6cxBcpNUk5EmhJypNJZVBKtywahm9GZmjTiY/rfnQp56wtJSRmuaGIhghghghghuJKCSgkoWShJKUIYoAACgOVDBDJUMlQyVDFQyakpTSVE1BSmpGCGIhu5koEAAAmNEMAbmkxzQx50qHNjCaYOUY5RjAblTblTZNIoWShJVFkjEQxACgZAMAYIbqSiWSiWSnLJTmpLJYLSyUSy6edy6edy6edyUTSG1THAxyjHKMFbVQMqWSgkYIbWSggoJVJEnNgibGktQkWsqWtZmaWucjWspUkSYSqFhWiFolzNBczQM3bILZBbTN6MzegeWw+z+ZGCtyTVJOEMuUMpDIQwQwQyEMAYIYIYIZCVBJSJbFQ1ADVDJUMlTGqGCGSpUZ1JSm5VrO5VKbkpCady2quEMskoWSnLJRLLompbc0mPOhjmxjzoG5pNuVUVKm6lltyy25UMVDBKggosgoSSlYmMTbExiGCG4Q2stuEMUTcslCy25pDedqh52inNSWSyWzN25c3ZLLoiS2sOmQ7csVbzYduWHSEnNKanWVLWsyqLIWhZktJuYnRazmtVrOS2ExW6MTVLkaIzWkrCtWSqCSyyHo4zNWuT1DM1Zk9HLm7F8QZ9z8qAAMEMEMExiGQhgmOaQyWSi4QwQwQwQwQyVDBDCSlLLYIoztDayUSyUElBJShFE3KtZ6QtFneatTUqwmh3LarXNFO4gsILJZtPPSmtOfozW5npg9UQWSy6cqbedKm5pOnnUFiyURLbmpKJZVhBRUFiQUazI3cy20ltktgm0oDExwmNUNyyNyoblTdZ6TVPO5dPOpdEsuhZGQhghtUMAHA0FEllkgxA0lY1M1azVzooes2KmQoJVpIWirNapc1pKwnASLUlW7MjZpi9gyqwl0TUumsOiWSkSUTUl1nXgDP0P45DBDABqhghiJshDFQyQAUBiGCGIhghioZCGCGCGSoZKDc3Lbm5dGdSUiSi5gsSHRNSrM9IWhjrktZm8y1LJQk0GsNp6w2neY2CbJoGZ22nnpTl46sbzuabztOqzuXbx0h25rM0IzLCCyobETYSUXMK5uZKWsobSSgQwRRNSUEjaIBRpysHNA3nSdVnpNOsbTbzuXRLJblgslh2EFBIxJKCSglWzM0VQWrJVK5lUtSVTuczUuc6sskpIhoZMraiVuZVlJOxDdksSMlLSkGJqMc0Mc0mErQ5UMmypJdHk5rwgP0n4kBiGQAAMEMENiGCGQA5tDEQy5QwQwTHCBiGElESULLbztDJsAlYiUBiGCGxDc0ijPSSzHaJ1Wd5TqjI0RmaJIdFibLkY0YOUY5oZUqbrO5p1npNVWOs1T59VTrPSXTmoLSQtFcQrNZgsSSiWZ0Vma0WsQrLmSkIYqKEkpCGCTQgJoac0Uqzt2r59Sk8dKaedsZmpjE2CKCSwgsSCgkoSRlIasQzWUmXKVOyCyyCkiCaZKKUTWkxJpMKyklrLE0AaoZKhtqSiWSiVNCsQMGqY86Q3NS6csunLLupfmxH6T8U2OaQy5TBBUKhuJGXAMEwmhMQGgBohghghgmCACgyVDcqbrHWChqCggoRDITBWJqwedAPPQZWOyVmOuc6yZrREFk1Kslg0Ezdus6oRMcDdTSorOynWOqqqx1mqrHSKolkolksuYWiuczQ1nI1LnI1SZmk2QUrmVRZIwkpkFIkamhCVJkslCop52rHjdUq59BjmnUvNty1py4YgYMRVGZq5cjYMTUMjVWZrVXORpOsyM1ECsaSuXKiypmNSplWNIoARMYinLJZNS2KgATFktxBo5rI2cuL1c1k9SazdksOnEO3LFaXLlerzr5AH+o/Eopyy25UUyDQTN0rmSleaYIAIDBDay2SoZcoYIYIYIZCGAwmnc1jsDM9UrUZrRWQWiChJGKCM6py50qorn10qb5emVos6xWs6zmrm4QwQ002nLTl51QVNJupVRWdupvHSrm8dXQ8dEUJIy5BlygLGSJRJY0FggsSpXMKlqSrEgpxC0TWZoohaOayNiaxeillsmht50myVUnnTaqabd41D0UsFKxMaDGDSKIWpoZtNCCWjOa1nNWaTJYIVypaqZpVE6BkaqzM0Kh0kQ1QCGBKN1LLupcq1rO8r0rO83oZuZYsLRmRszA6XLzV0EuVUoE2S6D5IH+q/CAPPRMFabmpdOIWiuczRa5QUXElAhkKk2mBnaTLzQyxDBDcSUElBLZKqRNW5eerAzsmhZVISaAQrE5QHnapVnpdxpx9LHXPvnOiMp1WsZTqtYzLlEwVtPO3SrHV0rx1KKxsorO6tac+oUZsjnWWJ75jHcg2S2Eq1cyqNZlVNyEzrNqFcWZlWQkshGizF0M3nWhDm6JedDTldTWduprGxus7mqedJhDQWAOxMKYkhLW8JUWSUyXTzZdE1JZNZrRJmWrIVySqmkKRqZqpSsEykNibedDKlVOs6VVWdy7rOoNqxcH0VnXPXQ83CtjLJ3OkojcchomwScqzHnuvCOjX9P+D4jumXje8a55tlgBK0wRRElBJTINCagoZQ2QWEFhDoJLRK0EzdhBZLBYQWSyNNAEqTSiCVJpQBWDlKmpqtcrx12cVy9LQsdCWhJgimsLZ51znSprnexneejeelaZXy66VF8+tXF43Q3LnG0754zrPXlAy4KVKVVY3NU5qHUoQR15OEunIlmucqyzNaJIVogsM3bmpoc2lUwVIluaz0pq8bTZnVXk872WbzuhXA60x0wXRG+eQ47cKM1c6mQupk5dCKzuhGa0CyrUuc6ZUoI1GkhiBptZKZDprDpyy6qWbrTG4u9MbjSr56mqvCWyG5SUktHKz3dFzzq75xDelcuNvflwlbY6dJ5q9rU+Tu6/TfgZZM04DWBMZTGIbhFE0hubl0Z3NMnRKhmVbvPM0VkFCSMRMABqmOUAz1Qy4QxBNKTQua0lITRKYIBW01GnDqai6hzehDx0aBpApp1DzvS8Xjru8Kx02eVZ6aOax0ablkpwtYvHXURy6zDy6cqUHTlZAWS5WDCglolBlc9OUKp6cQRZRKNHkTWzxcuyyedaSiaSqQUllMpJptS5edXUXjo3V8+kVbztWljWhjO8a5TPTm5U3LQ87Q1Nl5Vm71g8dNYhWaGYWlRC2qa5jqJeVdUVg9JqQKFTSDRmT1oyvTTG8r1MdJobLaclVBGhmFyi1RZWWfUW8Z20vFXY7njvqdzz1uaxk9JuZnSLPl3zr7fweo5Km+mZvfnKavDTTHozucO6s68qfV5+nHjNY1ykbSWxptGetCM6FRcSWrIWhc4rdJgts0liG4S6GbmqJc0yQpy5qhGehFpM1c6wmOUGKhiNpjqXFCbTE5RMlQyaTHnY3Wek2njtpedcu9qZi3m7LIcUQi1CsshlEuVtBVS1plY1Jo5cTZVitw5zoLOddKOdbqznXRJlTBt0S7eemOfY+fTh06Ym1cGdaC0uYutNYi9Kzc3ZLlntjcxIaylo87ye2nPrznRON887ZbzCa1lDrOorW87x01rG87tYoKbKmV0wRRvMjLE0FOGtOSW6zqXQhS2Q9Zus3LTTlbgLE7kHVTV0mb1LnN6KxPKrLKrWcufpF83r2xronnxTwZd/b/OZGxnrjWjmoqmxC20vPG9VGGXRjvjJRcy2CG4Q2stgiiENrJQSWRBYROoc2fZFnGbZNDzM70JYNNGIUkmUklqyGtEqVpJaIF1vGpd6y0zaaagDLaaAC1ed51TRNXWNTWhmS3WQuzyrN0cVNMbzqTR53k9HNZGxGS3JcHsGS1msxxZRkWaqGNhKTUAozs3Ocmugwc1u+ec67Died9Zz3jrtWWvLvWi149a0i8GB05iRYTSxqFoS5mzkweyMTYlyejlyer1MXqbxktlrOK3W8866J1nnW61MFurMFuLznVS8ldTl5q2SwURLu5rFdCly0qlzNrjnrodmFbNnI2RnWfPp3HBdz2RzY13XwRZ3cPm1rW/VGcvTwTVc+kZt6c3qdWb4sZv7X5hgTYxylJ3m3LvNgXmJlwigRQS6ImhjETQqEkoRDay2QigkoJLFhaEuEdKOSO0XhXeprhXcpriO1TfFHcl8+e/Oa5DeWs7E1ttzb8fTpO2nH0cT61c5XbIjZb44LSevmkZcJsWqiobTVjoyneZcDRNLSbx1vWNefQp3m5m7l5jom5wNZszVyRGkLlntBzxvNY1prnobOvP6ZzuDOdyzmjrVct9F46876Vy64O2prNY1rpjeNa3nplVFZkqxM1pObKozqDV5RVu4h1PTFGa7c9TE6Z1WZrNqTWaSdIbINWYnRUvNXQS41qRmaJclsHOup28tdLOZ9AYPdmD2Zk9BJKDKdc5pZqmud9tnnadWTT5tdY8o9l2+bXoDPj5+/pqeJp7CufO6egvPJ2rj4gxf3Pg7GTl1ebl0Jc1TKZRbc4dK5THcpsRFOJKaw6El0LJRCKFlsRFCy2CG4koWVYZlyqBSjlS0KpoVvO8luTXLHam+CO+ZrivoWes75Vw9XRpzPh6dsojeHFPt5czQ3yzWprGS2IxNhcZ6SXlOlLg99Jrm26NufbDbbTl1wros5tOm86wrc5758+qd45J6zXLjXYHFPdM1wT3RNcS6pzrCtDHWJ0WdYmwYm7zrnOlZ3zT1uXhrtJeM61Ly30OXG9awyrS8sntTGT2bOT0WswUtwJXbnUC680qNZkp1DpkluJdOWXTJbYmMBtEroyetLk9HEOgQwRRUuhJdMh00haBmaFZmgkFlkFlQ6LJbLEBYAAmIlRUlEudUHwU9B9X5/KupS81aQtVlSaObZdS3O3nVxdQ2aabI3SyaVNYvclwek3MlCIoRFBJQSUyChZbQAQA1mdSXBdIvIutS8tbk1k9SazNTO8q0c1BZnpjl0xc8sdWes863lqbFnpUxkb1wOvT6fK6ePb09fMvh39COS861grWczW9Zy000mo1rTGpuqzVQ8VKllEbKXCd5XJXOdhJmuW83OdyXnXSS8p1KXnN1LitgxNnblWlM5vV3OT1es5VZZLZrIIqkFiVCxOhqZTsbxgugs5zoZznQ5eZ9DXnfQ453uzB7MxerTI2DF6lmTpKmmjc1Y2VYm3rEtliGxDLEMEwAAAAGQhghqgAQwQwQwQ0IZSGCGHyWPonrx48e1FeO/Ug89d8HJe4sVdXEOnrjLp3nDsvKWy4GmNpg0wTaS2AAjBiGySiWSggsmoKFkoJdOJLFkpxJQS2lBkqVEsFhCorOdpMS5lmdbm+SO8x24K7TO+Q7MzCut3PNp0ZhpimuvXysWvoH85zzp9U/hPNnb9H838/L1+w4PnJ1r28/GV19r9h+OfYebh9ivz/AI+fD9K5PzHh1Pu/S/NPXt/UD5H0/L19tY7ctobzZW1WYPc1MDd6nOulac72W5ktlZkti3E2UZGpLkbEuT0Zk9HJk9AgsIdBJRJCuJpWrRNrUY3YiiyVaJVzLEXnjaQZ2MpFRWoaxW+duF0zoYEbmdWUJ6jE0AAABMAAAAAoExDQAAAAAJgIF+XEfT+U2nLd5PO9nlfPtbh462Q89KSLFnqtc8Vs+nHBdCvPA1WuWbsuYLEh2ELQMZ6BrmrdJneXK16J5NzXqHF0M6tUym3ncGrz1wexLialzmWXMlBKtEFoh0SobWFoS5GhNZLVy89bPO87dSlVku0eB8/e32Hi/NR16e4eP0a324V51nXtjkpz9c8/Rg1hL0nGq6545s655Z1jsXFffw47Ya+74s1m+eq+x+N+w+V9XyOheR7fB9L6PFwcuv33p/knq+P1fpp8F9F5u/tvHeEMpDBJqUTayrVkqwgoSShEMEwAGgIpiEbljEKxBRIWZk1ZBLcpQs6XPrnO5jXNHXHPXNrSxq7jTryuk+3MmkY47+fx79N+Rc6+vp5nd049FTXbzgAA7AAAAAACgAAAAgBDQlYmAg+Weh9X5EFhNArvN51tWBnfSYVjrsReeqWtY680diTjfRHTlA0yA0S0q5wOujiOyLz5joneMTRXMToGOfSTfFPeTfBfTkk1jkejr4+k37Fef04vQZ3DQ1lUriRu5haC5GkiY87BqaAEAmyzk4L19yvlOHXo9/5vDHp7K7PPjXf1M/Mia9zPxlm+pl5+7G/BGmePtdc35utsczGHddnj8f09anxGf3XzPSeVj3Zd/P5mmb9/wBw5NPuvhPuvlfT8Ty/a8X6/yPp+Pr4MbXbw9OuXNjpjrXq+p4leD2/Z+h+Ydfj9n6Vr8F6fj9f2FfOd+XqmWnXgpa7cQEjEDE4AFYnLTgmqSLACBqc7swjn06jn0k0ecrucymus5as6DmmXrXG8utc5G6xWbtOTxqtM9NZqXO8znoct5YdhnflHrO78jb0izLaVvjZC1NTOrKcvUYPUQ2S2UhiIYS2UlQsUwQyxDD5gH9P5QDUBwDaqggaBiZVZvOtTImtniLu8HLs8Xnpq8759rc1jqKiyJ0W+ETU9OMza3ykYyikqVBMbE1zLqJrm02CHQwhgmMQxRMlQMSYJUSyV4rWPz98ff6bgW/cppSwiGGsZnLYxly3XPm59U4ti+/zfZ5dPey6c/H7s56yObTW0nVlzflejw6z4PP6XB6d+Rl08fv8AztOX08+v2/w/3HzPpeZ4/r+R9n4v03B2cPPd6xVzx53nudpD4dcdMNrnph15/XPdyYcu32X0H5V2+b0fqsfAe7x39Ac3U5oBAAAIGhWJg086JqOXWct3w6cr66jjfY7nhn0A8vL2Fjp41esYvmV6Kk8595HC+tZvNXQ7nC9X1zkalmJsGT1e5k9HuZ1T3IdPUzNAyWxLi9QyehZBZUlCIopFFkllkGgZmkrLaASGgX5dh9D5wwGDlAYAwBgDAHAAMAGAA4AB3m5rWsTPTofM876Tnqa1ga5zst8ci5vNDKQ3ElAhghghkqKBDBJghkIAB801fwJ4vo16GfEurpywU5hKYBDIIRuEWZwvS+Vp09fmd/L6G+vBlm/R7Zd/k9h18Lx09fXwnL9C/B6pnl8X2fL9Hp8PzvU8r6XwKcvt4tvtfiftPnfR87yvT8v7Pxfo+Lr5OfTomlJwZ3HTPU5fHpzdPJ16mzRw71z7c6Pbn3VyLPTo9XwdvN6ftPY/L+nz9v1E/P8A3eWvozk65kaJGJjEDaJW0KwBiLG5agEAANCtAMCAAALGAAAAAMpNEjJFoBACgAAABDEDEDJFp5iaPIrUyRsYpd1iRebJrwZR7vEJliY0THCYAwBgDTACGJoNAxMbkWiWUSFCBiYAwAlGmA3KhsKVZ3Jo87xNnWBukxNJuUUImObS0eN5Pac9M/DfxPbivMni9fk7s8Hc6Z00xnpVcs9YnGd+us+bXolxwHfNnPejucfS4u7yfo/ufmvqvj+fn8W0+n1ftOvg6/J8r2MfR4OHpXje15/P0fNKe706+c8f6H5z6HyLafs+fr9f8h9z836Pi+b6Pm/Z+J9Dx9HNjfdnrnnXmxc9efQ5fHpydnD3aaEHHtWOuFy9+bpalEy1rhrz6rXnrnvoMejl0j1PEzz1+99n8x083b9VPzf6Llfpzi7JihNGJg0wAUaBtJKJCiQpJjEDEwAQABpgBQAgBLFGctwnnUPVma1myNBVK0RnGkZ2XyYzp258stdW3ky37UeTFevXh9FeqvLTPsvh6Ly0vKrjwWn7vGNEUJjExicMTGJg0wAGAAMQxEULLYiGCGCGxDBDcqKcsO2sFhJSEBcjkihC0SRQgolqxEV8r9N8X0x83953Wv5D9D89+ievyedw/a+W5fJv6n30/LuT7H43pnOdHotneuMFFznF552ReM6dPZzdXh/VfoPw/wB58BjyebSfb6n13XydPm+N9Lwd/B5vRfLvHl93xnq+H7vtnifKfY/G+75ltP3/ACt/uvhfvPl/U8DzPS837nwve4+rixv1YvLnrz0ztz0Bct8nbw9uo5Uc+m2OmVh1cnTNypM27i+XWHLml18fVjeOWmO2+/Lvx6c/bwdmNR7Hh+x5/V+kCPLmhFlCBiBgDEDEIxAwKGgYmDQjEDaEYFMTQAoAAAEEoCGgACFN5zUYaaZ6ca6dc78+fXnWfHz92mvnz6BL86/oBfntvak8+fTq4+bEe7x0S1blxRLKJZQiG5Y3LGJjEDcsYiKJCnIUSFCCiQollEkUSFEi0IGJoAABKAA0DEQxBRIUS4fjex8xu/A9nP7H0/m/o2jfg6VrGmd/C/HfZ/J/R8EG2XXz20XIqzaxhxnrWOxnv1dXN2/P/V/oP55+lfmvPweeJ+n6X2HRL8vx/p+Hv4/N6Yq15PZ+eev430nvnjfG/ffA+vw00/p/G2+6+F+3+X9PxfM9LzfufB9vi6+LHT2Ii+d81zfbFAue+Tu4O9MpFNaZ1AdHPtNw5culxXHrInNT08vRnWeO+Tb6eTq5b5O3j7c64vc4ury+v9KafjyxFNyxiEbkKJChAxFUS0YmMCwY0Tp6kGjszehZm9HZk9XZibFYrYMVuRgukOY6Wcr6UYPaDN5c+OnacexsZzZssVm7LEXYwF3WJGqzF+dcP2YokiyGWQyySLJFpyFOHFOAskLJCyGUSRThlEhRItkOKJCiQpwLZBFkMpwS2QFkEWQFvMNDMl0Mw0M3FkNb+L+x+B7Z9X7H88+u+j+e9dLk8Xv9DTy4r535f2vJ+n8mM3z7nVXHEvflwxOnYsdE3+n+U7eX0ubt4D5/6b9V/M+zwOHzyun6zXsz6/Y2+dOGOvpEieHT86+v+R+o9rh/PP0X879fkbR9r4HR9t8T9l836fkeb6Pm/b+D6/H18c16G2F8t8GuG/XFTWeNc3fwd8uM6Z50TUbw9s9c9MxqXWpfDrNRU3O2dyvPpw5dsOzj7Y5Ozk6s6x9HO/F7/wBKcPx5shlOBLJCnDsoVIi6szNq1nA6as5H1vWeWul7zz1s9TJ6G85vQsh0UmzUQ0MQMhS2ZrNtRObpMLGqhLGojVc+mMdBnXBXapvkrpSYXoWSwoEA5BkkvzxB9HjZIWQ4twLbhxRLWiXDcsbljAhiagEAAwFAAAhiBgDEpaJCiSWiQokihC0QRRIUSS0SFEktEkWQy/zr9D/P/Q4K1n6vgwXP0c9IvLPbtw4nvz9WeE59WucLO4mxg2yE3Maz3kXo44T7/D2/J+5freNp4/ofW38ptPn+90+BUz78+L0Zx8b9F857fvP87/QPz/1+Rgfd/N7/AGnxf2/y/qeH5vpeZ9z4Hq8vTzW+gC5dODfl6evK8rzxvLu4uzOpz1zzrNBvGmkvPSZZLpUGNNp46zpneb2c/Rz+f0c3dw9tzy9GOuemm8aeH3/ozk8Msza2RSNyxidjrMTe+V3PW+M1OxcjTqXM16DBpsZNNXlWpbh6zdRWpVK+mCm+mEqNyJ0WblGscumc6Tz3CpY0k1moFKxJWSpbUIshS3nlg6dpwprvOLdNjIs+cSPr+JuQ0ebiyBbrNxo8nLqZtdHk40ebXQzcaGbNDNy6EC28yNDMNDJmhm5dDMXQyI1Mw0MyXQzDQzJdDMjQzI0MxdDMLIJbIIskWnDl1/Ov0T8477ynnXr67RjLGsRN528leeyySarIZ0WaZtJtjnbHWPT5uvzfW9Lv8Pr+V7/U5/OxmvX8vnOvT6Dt+T9Xlw97m8bmxjDfmv6Xij5/3/A9XjtNfV/L9H2/w/3PzPqeB5vp+Z9z4Hqc3RzanpNacO/jdXJ09uLjTLGl2cfVNmW2WWTHvOrRz6zNStubgRnjdaZ1nXbiLj25+zi6aoueHfa5vy+v9FTPndUAtEkjEKwcgxDEDEJTkKcuynDS6zdzo4rWaqK1m7i+uNLjTvxpo64YGiAiZefLbmI49NJynlvVZTnWxgproXOpehcyl6Z51NbziTWpkl1WYtqFboZyvzOny2n3fkfSL5uT6mPm4X6avltV+iv5bY+mr57WPfrxHL7T8a19d+Z0x1mGcvY/OhfUPJo9Hgzwsx49+frjk5+nDeM7Ts7O/g7ca9Xv8zs4de05jG+k5Q6YwLNVBc63zGddT5XnfSc5L0HOHQ+YOk5hek5hOo5iXqOaoy/N/wBC/N+2urk6eH0ctVzrp83pOZ2dlec7npzwM71UKWyWtbZ6c/pKpqd9dsNvN9nTTK+Hvqprn1Yc94bu+ZncyJ6Htxb9vkX8/wC54fo8NgfS/NdH2/w/3PzPqeH5fq+T938/6fL1cnR6dI4dfJ7OPu68s8tufOtOjDbOtMNssbxqL689RVy65q4sbmJds9M+fWqkTe8NuXbn1htdnPvz8OnZpGvk936I7fz95GqjJ6KXM0UQWlkagEDcktOBLcMtw2dKyrWdazrWLc3vDtV1xWkX350D64AKQEsxoudyjZcdc89M8enNPTHPWC2nG8lrM1mtFLmrmalOM6aY1KoqFoLmtIa/NZ4D7Pye5cRZ2HGL2vhZ3aedS+iuG8upc9GpkzV4s1mWCZEl0YrZVkalmE9JZynY44ztJON9jjiO0l4zsDlfUowvQJbQySGhUISsUlmYavArprlcvZtw751t8d9X8r36ac+i9N5U5389iStCRiYMlaapdm1j6Y2Z61vPf5/qctdi4+3nuVjppxdMb8fo/S/F9fLzfVL5efP6a9v5Hp9fh9P472vF9fj0TX0vg7/efA/afN+l5Xler5X3PgenxdnD0nrELj24O3i7evKOXq5M66dY159TLTIx1x23yqorn1UVFgnMtpLHW3Bm6b8+2NzLnO+3DbHj27tcK8ns/T6w28sJrnrZc5LuKZqljyr3rLCXrnyPMz0+qfj+pm6LIjV53FORLcVM1Wd3NuLubvOt89tMb7c96xvty0JN5qFHPTzM+PQlZ8etRGfPrtOE530LlU10rmm76jjF645/Pa7PG4VfT6vtfG9OX1a8TtnHuU89z0mMr+cX5z+3+c9OvKM3168Yj268IX36+fM36OvmjN+ov5V5fVv5W8X6c+c1zfeXkac76Rw6ZdTx0zWy82FuRzmysyHnpRzZdc9z8xanqnjxp7a8Oa908FnuLxHL7E+XZ6E8tS7paZuS6azeRd6l4X3uOB99Zee/RuPN19HfGvG+Y/SfI9Hb4dM+vOGd89+KChmCgljgTdTtO+e9VGOfXvMVN1tl9Rx9nhV9p0+X3fCX9/vnP56fongWfO9H28c8/Gn21SfBdX2XB05fKfJfrH5V7PnMy6PofGf1Xy3reb2Ln9E7cuTL0heeet8e/Br380uWXT0HE9uXWaMlvFmJc9FThHUuYjqp5c+mt+t6Xi9fzT+pfDp811e5fLfiX7HTyninuZct+b5v0Xm976daPnI5O41PJ6O5kT0VnXNl6AebyeznXz+3tPV8/XrMb5b3M6jqxI69eGpjtXK8x1Lxo7eO7j0tPM07+f0a8+uvPvXG957jiep1PjS9WeE51rnjjjtrly48fV6Ofn5unfjxZzr60+RPR668ea9zx8ZrIrPVC1YXlKexxcauOvLljUxjuOv5vgn0EebPoxqeeu6NTjnqy3MSo2JWeposp23fOWdZzOOp8rOu+K46jmZtnJY5oqFoW4T0LTmOlnHPYVxrtS8T62cT7BeSupxzvoqMugvC98deV6b5jlvsrjI7q8+j0dPLa+xv4Wk17/yvT5Ho9PR4fsY+jXlT14682M6wzA0IYoy4mtNZ0x9Q25fRyexj1nbwZZ3+gT8THk6/bx8SL9O/Bxz1+jXxGPb5/wB5h4O3P0+rx8eHXn6fxn0Hz3r+Xkrfp+VDpSyXdmXbl7Ker1fJZeT2ep4H1PnHh9/D2ezx9Hn+pxerzYx1ZViej3cO/jZfTX5+3yx9bvjfynZ9XHHp873+Z6VeNl7XD1593m+9hx7+J7GHq75nv/LeJx6fedn519N05/Rp18315rouzkO7Sa8xevc14S+ga/O39A18G/bF8a/VZ5teg44b7KOW+lyYVtSY1qTMVTRUhmya1KaLm3L1lkTGkxjnevFu8dfLx9Xm5erz56sZ2xm87qYI1SSdxrHHTrOJaz2nnrU9GeCLPRz4SzpxhagfLv7n5b6ZfNNfpJ+dD348NnsT5Ls9SfOF9FcDO44Q7XxC9pxkda5UvWcYdi5SXpXOzdYhss1GihJZJKQ0KWhACELRJFCFqs6LeYmrxLOh8wnXXHR2acOqd3T5/bnXb07/AKT5/X+U4frHwd9PyfnfQeT18XmZ9OeuPPO8pk9KWNL2zo7p9Ln6s+jX67j9D5B/qGjn+ScH3fxr1861ynplJc+2/k+j5XTwYx3L1fB4fr/k9efp+0+Q97yuXr8/u6tfR83i6uy15svW5+fXl8n3fP6cfJ6cV24ULmzvp6+Ds5dfF2z29fkeG2Eo5057+1x0+a4d/Xz+fcvuZeZdnsdvnejy6eVBt6vNrhWGd7dUTcy5vc6/qPJ+x8vfxe3taUy8ag1JrI0Wbkaqaluc6ozC5lS28xdnzrOut8l510mOmbVFZDKkKTZoKZTvJnaeSsa0ommJE5E47K8Bvpxs3jDHeZ15cuzF058eqNXkN8d2cWrC52Th5/e9Fn4dfV9dvxC+gz3PCn0+LefmzI+p+d1MxbIIoQMTVDIksXM0UZuwgtEtkJiKJRZmGhkk2WQamRGxiGpkzRQJRJTESsHQy4l3a4vZmL2queuirOa+jSzn222kntjqzrr+k+U4+Xt/QfC8GL1nx+7yuvn5s9Ojr4eGe83z4K7XnXN0Q+Xbv9PyfW5fQ7f0D877MdP0PL4fnmfQ+U6eC+vv4ss8eqIfWx5GdP0/EMvY8a81zb89fSeL6nl8focnreV6fb53sZvn59vRyiMdJ5tMevDhzqevHnltejv4Pe57+en6z5L0cNuL7r43j157nZfuerzflvF6fuOj81+249vpueVx6ZfMb/I+vzerWXX7vJHJ08cvqQQLr8z1q+69Tz9PJ361zM2WMS9L4c19M8jOX2c/GUvq5+fa9dc1zWyWqw99c3n22uaz0DFsis1urzY0JznQz58uzLhfPruPuZzeR05tiVwZrMrPPVTMOvVrx76xpla1jCjndK59dGuHLp5dW6yy1NOLTbU82vWy1OTo5uRPd2+WVn23leJtJ8aQfR+HopCiWUSxsqyTSjE6KOVdbriXeWeevSdnlnqs8k9erPGfss8Z+wrPKr00nBXcVxV2Ccj6yuV9ImFalkUywYIySqJdhN1ZkbUc73qznfQzCtqjLWqlrbLTOo7fN8Th7/v/AJCeGXXz9OZcurznvzeg/Ne+fp35Tk7p5defb0u3zdse/wBH1vnv0OZ8Pm9fxMa8/iObr0MeZOGhHQzj28fp3jrr4PqS+PncWezy7cPL19teN3783sc8ZTXfnx4Hbhy82sdC5ejeJW8Vft+H1ZvtfK+ny7x9F4uC59OPfSjr4dWc+2jiKq1w4PXVnD2nox5nH9DS+b7kbZvP25mdezPks9THi6Cn1dsvn9Ho689+Y/TiXgvqUuOlkqsqaKApvXOszes3nrczqNM88a0OLgxv2Oby9ufXXSfQzrH09eHr5OrknWabRY0kGF8s6aYvGdCJl123499Z6zK9cnlas4sPQ4HTbby4s25vT31PGjTm1oKLL34YuPQxx31ni4foIr5J6n1vz2bssVAMlWWpVlSAOVZqYo6DnDcxZqs2lCBiCkhAEAAiqIdsgpI3IU5EolqDRTzSbPBmxijoOYs6q4g7q89neuKo7HyaSv5/6D5rz/Q2rjrl7ejnlJiukvPnrYMnqJndOXq049J6Oq+UdOmMYW5zd586t78U6y2jv865hep0cceRnrjrPq4c8Y692XPdxFhrL5OrEwGWLp57Ox5dEpr01c850uzmfQGFaiTSCqmwd2k9GGFegedR3LksrPbVcNt+nO8Oy+jnuuvC8b6643i9b53LsYqXZ56yjrSWapzT1jTOnY8aqZ4c3sw8Tzm/b8vLRs1fRjZ29/pTnivPyuNNZvHS6h3LEUJYrljkZ7687wm7WQ1rryaV268Wu+XUZ1cEMs8/g9zja8yoy1foL+b6Lh830mes+Dc4XXRiFi2zm5+fEfa/OUSFkCW8hNTINXiGpmLoQ4oljciW8w0Mw1eQavENjATdYFmyyE0UNLJdjCklaVWK6GnMdKMDVJm6QVmq6HyqXsfJobo2lwXZUcJ3015tem5ry+L6COfXwI9/KdPnuD6zz89PBKx5d9Xg5rdx12YlQUZzNamIb3yFnccBee+UI7Oji6Yvn0RHP1Rcwt7s5n13ZxV3UnBXe7OKusOe9QWkllkNKJKYNE2AOqh60Y1va8+m1GV25S4RvfKTXZXL0Y1vvl043dzrjSfT041523pXnXBt11nXNXVWdcp1Vm8mm8St8fin0PlfOZ6vdzZ7XRppvna16ff5Xy/dXgzHpeJnrOunXj0l1LZoQORC4enyp0LwudTB4taTmq1vCq6tePa57NOXW42UtCQsw8j3Ma8Cerj0vt812fW8fz/qXPn4/YefZ8/Tw08Zo+z+bYkUSFECWQLbzZTgLJaMTQVFkliQaFkFpE0kt5Kt65EnacLjuXNqtrTWXlnvpfMXqOXyD15l83XqyHrx5nqV5FHrPzLT0Thqzsjmm53jCLnoOSF7jzYmvTz82M9PRx4lnfRjCz0nLcx05V1vOuI7XLwvsZxHYLxHYpeQ62cZ2s4T0KPNPVqzyej0KOHfcTOmtZYJGJ2IYIoEN0mNE2yXVEPSqyrVmdW1mhjchZDKJJaJY29JZ2veXLfbuxvl7Ovp5dMesrl0pmnPat3nSbnFs4+Kz1MPnfI6Z+n8XxzpNpyrVu51lrU+i59PK+i9JcLt5vmc8rdt0Wi1NdJtmnLhoQIheXzNuV21M5mjKsaqYldqxdnRtya1168ezPVfPpc2SkqRGXlevlqfPnXwbmtZOuj1vCq5+v8AH8315PgjU+3+bzNAh0oTSKeaXUxRuYM1FoZrq1jgXptfKXrkePXrSedr0ZF6ceR6leOJ7B5Nnprg0N8hphl2VZ556TZ8++0s5b3Rnag2fLmvcvOia9HPgUvZnzE1tENoVOXNbNcDoZzHSS8z3S4vRRDYJUSyU5YNbXA6ql5a63LyV0owe0rA0JMSWKwQhiVjEihCMHSKaTTomqdKhhUsbTlYmAAxBQhWKyXtuc3RvpEa7ded83Xuue9tPNxxv1Tl7+e9N1fPd3z8mb6uPhcep7vD835/THveXxvpNXla21rKtT0c65Pa9r0+HXDpx+d5a9TxZ6bqdE5Syh7RolXLldShiQ+XfymuKM067KAfNpzVazK2MnZvfPZ1a8mp2Xz2nUY6o0khDmzPyvWjU+ePQ8zebqStKzDxV659X8/5NenEvHpeJ0XwZr6p5IeseUz1I89p155NFnu7OZ9Ls5r3bONauzN6ArTiryUvQ+SZrufnJfTflGd+jzRKrPGN89pglcXU1ib1LznTVcr66TjrsdnJXSrMHq0xfRRzPqc1yT3kvnr0Jm+E6pzcH0b46cWno9HLv5e/rbce/k7+ntx6+XXrVjXiY/Rs+Vy+ty3j5SPovP78vLXoZ9McGfflrHFHVn05YLabjI1LMjV2ZGpZm9Ah0CbABibZLoBgDQNyRQmoXVZ60ytMw2vHrlnq22xsuXjWUdXRnXL2rLGu6vE5V9vj8ni1PZ4/Dw1PR48itDOi6nWV6muadXtfT8evj+6Yeft0+R5HPqabxstWrlKCG4s1tVK2nKCSOTnU8Dp829KM3bs5lcsiNSpmbNXkzasaN9ebQ7dOXY125NE6lFQorO5cy7Hx9iPnp9zxt5WnNpp5D6X9T8/zPpRg9kmbsslggJVRCl0Mkupipd1gLssyW3DladS5m9zfK+2874X31NcF9151xa9V53jvXBN55Eejw0S9Ysl2UKkS1owe8y4lSrvJS9L57zvornWenWcvTjoZ+j6GN/L5fdaZ18F0/YcU15Xblxzfs189XPp7fNw1jp0bcenPr36+fp5u3fr5+3LXp9nlej59a8Pby4ng+f8AV+X9Tx+Mrz+h5FFrWMp2jfPOanfOZpaxKpazLoEMACxkkUS1YmA2JgU4C3FlM0IvTUz6jSa135lm9xwVL2nK5enHj5V7sODjPV4fORtGYuizqWqVjs0Hr2fY8+nz31vWeXvRzfKy+z89HR0zWk7S3otcaqk4IMjTsx3mnUrNsUlTHKunCuC6ywUbt3jvWmFYCgz1KUpKrKq1rJxvWLXs249Y6LxZ068tnRDlM08rnasbVkuPG4/pfnunPiMF9T4W5zi7rEl1UOVp1LC2teZ9VTXI+upeN9rOO+ty8tdClyrS5rKtblxfRpnfG/R1zvzL9JS8Na8+sXhmuvHKdp6cDTFnTpy6Y6dV82nPrvpgY6dL5NM71nbpzvzcPpN86+Nv67FrwOrr5s3q6PInHX2sPP0xqePvK8TP6Dn1PHXqZbz5y7MunPFuLmzIs6L5azrs04rzrv28/flv0evyteHT1zzHy16J5xGvi+pz+nj5Oe3P9Dwkk75CFrAmXKAoBIxIoljGA0i1IMGJthctbqA1vnZ03yM63x0denNqvavMwzr0uPg55e7l5yVkBSCUboVu6V19Lm+F9b7+/n7jnm5dOrw/F4emNdp11K1XRjRrOmdVavNcGAa5da6kVjVkBcTzKuWcLVw6cu6lBprvjUTk40UE2NSkqsqNHmzYmV6dObaOm+bVddOa46r5dE0xtJGmL1NFMR08HSz456v6Xxsnta4XtU1jetZ1ndEtVBLojVcl16Z1wP0aPNv0FHLtSlu8VL0Vypes87lufY5vFx6cvU5ORdeG8ZMsW03lXZ08u/naet0cfR4mvu68u3i9ndPPodvnZ46e5HiznXqcvJNl40qNImXdc9LrMhbyVzvXOzdZu5cVO8QONZcqblpTvLnON8965mdVcbjsrhcvccJL2nEHbPGWdHJU9OWKqOvnELWWJiG0RQiaKaCUG7JdBLoiW0rEwEK3nkdE8UnXB1LHTlnHTly5TW2CUrQgTcqbYNsKfecXs/Ue7y6ef6CXDq1yfIant/NR1dMzuaymy2xp2tM6eiqKc5SqFoa65a51azUt1DWfO15rY5njpnz3hs3GldGVZQQRSSmwSSVWdFOHWqgl115tDq15tJdXCNr56OjTk0k1ilYlCsrfms8F6X7vl4vo0muS+u83jrsJefWpXSueZetcc2ds8YnYuNV2HBCegeXNnp48mlyY9etx5Z7Drx9fSWd8vQTz7dWvnnL0eo/MfLt3zxvO+pcyl6nxpfQPMR6WfCanXHO9Z1eKuemuJHfXDrL0o6Jee+vXLj16qlw0tQLPKzTHPLU0ymN4qc43nSM43z0zmNc7ULWNFDsokLJCnAmhmFzJY5HcpjRMAGImNUNgDAEUpBiJWTBrPPkvTjhsZPt0msOnLON88QqZguZFaCGJgOlVPYz6Po/rsa+d+ntcOrlcEd3zvi8XTL1e2j0V51W065tXFy6XDzdHCleZEt6Z7LrMTnWhmjeVkY8O3LqxhXPpESblaY6y6ZPKiVNgiUEgdQynDLJC6zZ0ac9r1zKi3CNbwo6bwpL5+nkudK59bMTiPR5O2eNHWuNJ2LjVnZPIWdM4uzVQ2RtJVYRXZr5UJ7a8S869PDDXPRLZ56Y6NZ6aPImtzAXZYs0MkmxhNnSuaU655SulY6IT09EvnV6ukvl9HeZ1huEut82cdx502enPnFndHKHQcxXQueTeMorWM4s0zmN4qBa5AFyA7kGUgSUQFEIskKE0AIbQrEDBgxFEBSlLZCNDHI6M+aJd8r6F5ejVS2YRG0ZoszS3MkMABMB0KnVK/T+1xflvs+45dWoWa48/5DWfa+cnXpDZXLWkay1rF5ulRU1esLN1vNy3nMS1UtdLzebSnMvTO1vC8Tl49+PbPCsNGkal3jZUEikSEuBpBQgpxQ3IWhVrWdR01hotySXWTTpeOkbZxtZxb8+2s+Msl6fDssQ3MEnQcxXQcwbrEjRSwK0msq3ubxvR51NNtIaAEjcqqM5Z1WZc3Kola6HNXVpLy67uanaCXZ4OXZ4KuiedJtOaudFmq1MQ3WAbGKN1gLusA2WYXMopS9YSpXCamyzNGkwjRZqXRJibBtCNyxiBgwaFomTRQi1KW1Emqwzl3zx0WH06RjvMGk4qNIkGSStIVpgA0TdVLqki+j62X5j7L39eXSXM41UrybPS+X8fm3l070WqqWqm5b0nSWqi82tIJbrNroomWqzct6RWbdTiruINdM3K8deQ5OLo4OicxbjJEupBySEko5aVCCnLCoooSLlyaVnRrrhoWQwqBNdefQe2CsudIufn0j0+JiAGyTSzF9FnPpsTUWyViFokKJEpIGpSNIsE2S7Zm7CW0jqEbPBJ0LB1sZBvXOzoOcXcwSbLEXUxI1M2tCajAGIohGhk0sTVTqS5K4mhTmXMFzQmDp2S7ETbSSmstiJpKyUtJKaZKWlOcus5TF56bHNtsrGRCaxkRSSViBoJRiGKkTd1FbUZPT1zyPo/pvV575OtTz1UqUrn8j5Xc9XxVWoWUrpMdLQehWbVTedU4cU5a05UribWrzuW9MXLUzcqnLoLcNTh286zn5Lx6HIXI0ygBS5FLQJyIEU5YOWUIKlyXWdGtZ0aoRSRZdZ0aQJNjGrPDrV+nw51oJNDUaJaJatolZKlt50Wi5c1vRyvebnNubLMizRQFKRKJKYhGgGIsYgYkUSLSlwwFYwGErcBZm1pVpGD6qmubTWc7p4Z56dUcszXRjBqE6O4yN3rGNaO4h0JJRSAGSQxCiamhBNIJmmpU0IpczarnLVK4pZQaxBDSFYgGmDQMTRU9jLTp1OfSmZ9X0H0+NeP76OeqUgzP5yz2vkfOjcGUFFBSdNrSHpLmruTNskLqXLVRc0ZJlEssi5bSqWsXK3pDi8jlqeHbi1M5FohOx1LGIFLkkEOXICChAxA3LKioLrOjRyG5FA5qwvOhkiMSs4xL0eKnm40Suala3LzvpFwuwVxJuudWbrmSbziWazJZSbJbETFTEIxAxACBkopAoDAEU4IshrQVLJpZnVC1WMS9U8kZ31xyk1vE0Dq7M60qzKrLlFCSNAJWNIATlAoTbmpKJuFoZ3iuiZrEqbECuKUxc6TjMaQhWSDEwAgaBhVTVaGeu2sRsSVPf8AUZeF9VtfPVvKlprKzfzfD+f1O/z1WhRQUUg2AFjc1NVcOLcktWiV1Ok08kJSSWmqV0EtIzlLQWlMZ8182plzaY6JObGANp0gQoqRIAlqE00AVtAoARcVI3LrQQaaY6DqXYNCVLgbhphcnby6mSNVlNm650dCwLNZkGmySyyXQJoKIEolgAo5ClIUgAABIoiZdVky0qiXdEVQFSl0eETXTPLMvTnlStVZlW1WZ3dJNNgxiaFYkMhJcyAKSiWrcsprTOy3WOheOU10ZYTc6RC3ilOUbRkikgBErQAwBoGnoRV2ud7WkbDhl+3Hk/Q+jvivXOououynzfK6nu/J8s6UFKUUhRdFKEppy001bm4doldyS005biUUKlGnK7lq3FyiSG01MtOUz5tOfWcoa0SaRgDE6E0TFSJNQJoQmNCKQhiCpaByzRyx6ZaVoSy05RyFkNSnMI9HkYqRMaJgDQUSVRJFEgwStyFCIBgmACksyRrObWpblktpFUgaCjOV2WCmtpyctIqod0zFXVkVTFQxsFblxRCXQyZcoAmV0UA05VkuGBLVQTerxS7Rmk0mFZSyiNc5AEDEStADAAAKtY0qomrtZssKO6Tj9T1u/LDqDK2qsqp57OvxvE8reejCXa6VqXNQ7HYyAbVKWpixaDqCW2nK7Uy3KBuaG05p1NSuZ0WkSNKhpOWOXblsyw0w3JBCaLGJjACakhORJoE0IAaCAFTEwQACNHNDqKLvOyyaskcpCqLP/8QANRAAAQMDAgUDBAEDBAMBAQAAAAECEQMEEhATBRQgITQwMTMVIjJAUCNBRCRCQ2AGNXBFJf/aAAgBAQABBQL/AOFwQR+5BGsivFeK79SCCCP/AIPBH8DJJkZGRJP6UEEEEdMEf97gj9aCCCP0JJ0kn9GCCCCOmCCNZ/8An0EEEEEEEf8Aw2PVgggj9GCCCCCPSgggggggggggj/pUEfz8elBBHRJJPqQQQQQQQR60EEEEEEEEfrR/IQQR1QYkEfy8fuyT1wQRrBHoQQQQQR/1OCOmCCCOmNYIIII/npJJJJJ/Ugggggj14/joII/g41gjSOiCCP4yCCPXgjqj0ZJJJ1ggjon1o0n/AKvH/R4III/Skn9Gf56CCP4KCOqP5mCPQkkn149OCNY/+EQQR+3JJP7UEdEEEfz8aQQQQR+zBH8jBH70EehBBBBBBBHRBGkEEf8ASY/UgjWCP1YII0j9GCCCCPVnSSSSSf1IIMTEggjrgxMSPQj+Yj+Fggggj0oIIIIII/Vkkkkkn9OCCPVgxMTEgjojWDExMSPWgj1I/wCmSSST/ISSST1QQQQQR6cEEEEEEEdMEGJiYmJH/So/bggggggggj9mCCCOuCPRknSDExMTEggggggj0YII6YI6YIMTExMSCP8AoqelBHowQR+5JJJJJJJJJJJJJJJJJJPTJPpQQQQQQR6EkmRkZGRJPrwQYmJiQQQRrOsp0yK8dW/WgjSOuP3E9GCCDExI6U9OSTIyJJO+kEGJiQR+hHpSTpHRGskkkkk+jJJP6cEEGJBBBBBGsk9CioYnsZogtdBbgWsqn3KbaqSdjFim0gtMxUj1III9aP4WCCDEgggj0YIII17EoZIZISSZGam4ZmRPRBH60k9ECoLrJJJJPX2OxIqk9MEdUEEEEEEEenIrzdNw3DdFqqK9ymLlNlVEtxLcSiiCMTTJTcMzJCSeuNYI6YI9WCCOiEIQxI/ZknrgjoTokkknSDEgjSTJTMV3oSSSdjsQQR60EGJiRpIrifQTpkknWDExMTExMSCCOmCDEgj0ZJJO5CmBtG0bRsmyhtIbaGJiQQKuJgbZgYkf9Fn0kJJFXqkyMjIyJJTqknWSSeidY0nWCCOqNZJ65JJ0lSVJJJ6IMTExI64IIIIIIETqkkn0oI1jolNMJIMlQzJQ7EIYNNoSg4S1kW0cLQehiqfowR6Ekkkk9MGJHTBBH7EkkmRkZEkkk9cEGJiYmJiYGBgYGBgYmPRBBBiYGBAgmsEEEdKqSSSTpBgYGJHXBiYkdcEEEdUayT6seh7Dqp/UcMpnZDM7nfSRCDAhUEqOaJcvQ5tTnBbpqjnsUWP0YMTEhfWknpkkkkkn+FkkkkkkkkkkkknWCPQhDEgknSBOlUFQgggxIJMzMVwq6QQYmJiQRrJPVJkZGRJ36J9SCCCCCCNPuERSNFbJgiCvY0W6YcwxR1yxCOqSSTsIjDbYLT/XgVNZJJ9eSTIyMjIkkn9WCDEwMDAwMDAwMTEggj0Y1knpkyMjMyJ0gRBOuDExI076QYmBgbZtmBiQRr3O53O/VBBBBHTBBHTiYmJiQQRrItRqCPRTsOqNaPvUQ5xyja7lHXWI+7e4xqPNlqDsENtXmJtm2YGCmCmCmCmJihtIbAtJUII/VggVotMxUjSfSknohTFSF6IIII9WSTIyMifSkknSSSSTIyMiU6JMjIyMzcNwyJO/QiCIIgidU+nBHVBBB26IIIMTAwMDHojojSDExMSOl1VrRbpDdkzFycbMn2sHXLUH1MxlJVEpIg9zUOziUaLVcbdSoU7WCMTcJJ6ZUyUlSVJ9KDExMf0MUNtDaNo21MDAwMDExMTEjokSBGoptG0YRomkEenBBBHQgmsEejIqiqK4yMlEco1V0kVdMTExMTAwMSCBGiNET9GOmSSSfQgxMDAgjogxMDAwIII65JU7itVTYk2GoYoghCj2vUW2colqiDabWi1EQcrnnLq4S2U5UbbNQSmiGJgn8RBHTBBBBiYmJiKwwMSNWiaYm2bZj6ckkkkkodtUQRCNIMTAwMSCCDExIMTEwMDbEpiMIFQgggggjSeiehPQgxMSCNZMiSfQgxMTEgjrggxMTEggxMSCDExMTEx0XIwqKJScIyNFFcpNQRHmDjbNo2Gm2himsaST/JQQQQYmBgYGBgIggghAqC9MEdck6QI0SmJTEYYGJiI0RpBBiYmJiYmBgYGJiYmJGsEEEGJiQYmJiQQR0ySSdyCCOmSeuCCCCCCCCCCCOiDExIII9WCCCCDExMSCPUxIJJJJJJJJJOx2II/ejqkn0IQxI0yg3TeQ3TcMtYIIIMTA21NpTaNo2zERqCIgkCaQQYkEawQQQYmJiYioYkEEEEEEGJBBBgYGJiYmBgYGBtm2YGBiQR+1BBHowQQQQR+7iYkaST0yST/AQYkEGJC+jDTBorDEgghDExI0kyJEEQRqGKEIQYmBgYmIjRGiIQQQQQQQQQdzudzudyDExIIIMTAxMSCOiDExMTExMSCCPUggggggggxMTExMSCCCCCCCCCCCCCP4aCDEwNsxI6II9CDEwNs2zD9eCDExMTExMSCCCOiDExMSDEVqio47iOUSoolZTfU3jeN03DMnRCBEIIII6oII07nc7nchSCCCCCCDEwMDEj0p9GCCCCCDExIIII9KTIyMjMzQyJ/h1pC0nCo5CVJ9GDExI656II9WCCCPXgxMSCCCCCDEwNs2zbQwMTExIIIIIEQRNMmob9NDeaPvaNMfxm3aP48O45XUXjF0p9Wujh/GHVKpBGle5pW9Nf8AyCnFvxWhXqQQRrBBBBBBiYkehBBBBBBBBBBBBBHTKGSaR68EaST/AA3YhDbapy6HLHLqbKm0bRtqYGJBHRHqT6UEfsx0QYmBgbYjF3cDAwFfTYcxSFumoLduFuqimVRw+4oUh/FVQqXleqSq9SOxV/H8Uf8A+QVz6zXeLxB737s1d9yU9j76PFXuKfFGqMqsqHfSCCCCCCCCCDExMTExMSCCCCCPSggxNs20MSDEgggggggjoklCeqTMzMjIn97udySTIyMjIlDsQhihgbZtG2YmJBBBBBBHVBip9yGZmhKehBBGkEdcEenBHRBBiRi+rxC3pFXjKnM1qpzVrSF4pSF4k8W+uFEv9tKl3Wq+m+Id+TSp76OXK3r29NLesq29atUqWq2vF3OKfEmOGVadQj0oII6YIIIIIII/TkyMyelOtRZO+qL+zPTJPRBBiYmKkKdyVJUlemCPUgVqDqZ/UaJcVEEuUEqNXrgggjoj0YIIIIIIMSCBEKlenSLji+JWr3NYWm4xZOFEa027qG0biov0+4UfZrSG28otncC2t2gtGsbLzl3HLmwbJtG0Rii+7R/vojF2avht+XiPw8NSS6zoVd2rSo23GHFPirFGVqdXrkn+CxMSCCCCNEE1jRylSsqHMOEuBtwg2oi/sQR+lBiYqdySdIIIIII9CDFDbaLQQ2Dag9jJxuOErIJURRF6IIIII1j1oIOIXb6S4VqglvV39mih/pWjXW9N/PQLfVVFu6im84WsojlqVKbeyJp3FpU3C2VNR1g4faVmjmq3WoL7tH++jvhf4U5Vb5f9Pwpfv4l8z1//AJ9hHMOe6lVqV30FtuLVMafFmuG3bHm+JWapKKQR+3BBBBHqJrCkOIUcyRaCHLIcuNpq0apkSST+jBHX2III6pJMiSTsQhBghtm2YKQ4+4lSTsYoYIbaG2YKYkdHcklDFqi00FYp95LkEqDXiOMiSSSfXVzWj7ugwfxWmg7i9QfxCu4dcOcbpuGZkZGRkZFLaeVXJNuku9kRSdUTSBaaOH0EY5WIKxFH9ntHCaKicuzwU/O88XhfycR7VXeBZeRX+W7+Ky+C0SbircOo1GXzqZTvkclO5a4ZcqMqo4X9TJBaqG8bxuobiG6bxvIbyG6huobxvG6bhmZGZmT0STrBihBBH8NBBGsmRkZEkkk6wQRrJKGRkT1QQQYobaGy02GmygjY/TvOIYK6ooq6z6UCoWifctPsjDBTFTuI9RKglRBHNLtqJXqJ3K/aogomir/Qp+D/AL7tf9Hwn5+KfOvgWfkV/mufgsfwte1zefPc/AxqcrRq1nFLiBbcRaUrijV0X9CRe5hJsm0bZtm2bQtFTbcYKYqYmBtmBiQYmBgYkaQQQQQp36YIIII9KCCCCCCCCDExII/egggg7fwPE73laaut0oL05NNxotYSsbxuqbjhVVSSVJlbH8nOQapOqIhttU2TZcXVFyMqsFQuk+5BRNP8al4P++68LhXkcV+ZfAs/IuPmuPHsfa3+e8+e48en4dh8lr5CpF1XuX29ZvFKlutHjCPSnc0a3rQYmBiQQQdtJ0gxQxQxQxQxMDAwI1ggxMTEgj9eSSVJUlSVJUlTv/BzrCGJH7j6rKaV67a9beZK12i1xazlO5PpoW6fYtdGlO6fKXb2iXzFEuWKMqNUTRFH92OajqVRsLeeyaJp/i0fC/33Pg8J8ri3yr4Fn5Nx81x49j70PnvfIr+LS8Th/wAtDyH+Te/Pde9VERm8+lSpcSq0W0eMNeU7qjV/Sgj+PkyMjIzMzIyFf/AyZGZmhkh2/auauzRvHrE+lKGSG403ENxDcNxRr9wVMi4t7ilUoV9ipT4xIlelXHW9m4Th7XJyd5TN28picQxG8QouKT0dSre958aaJoni0fD/AN1x4PCvK4t8n+BaeRcfNX8aw/Kl8195Ffw6HicO+el89XyL35rlSp8NTxqngVu1rVfUoDOJ1bapR4wjindUav8AFSZfu7ZipH7cevBiYkEejBiYmJiYnE1gvF/rSK5DNDcQ3DcNxTNSV0hTBxtONlxsKJTgRkFNkOod7uDjCpni0RcDhLnXNvw961mU7Zm2mSPVJL+nbMpWttRqMfawXlNzaKewh/alK2tDw/8AdX8Hhfl8W/P/AALTybn5q3jWHyU/lvfIqr/o7fxeHeQ35qvz3vy3H4v+B/iv8Ct4t2v2Vl/1mDV4lRqvVLfilRtOjxhHFK7o1f4fvr3PuEc4zMzIkV8G4bqG+gldpuILWgWuglUSohuILWQ3HKZuNxDdQkg7/wAXBBHRJ2OxKEoT0ySToqohdcVZSS64zWqLXuX3NZfyVvfbcpsvOXcbBsoYNMUEQjqUYW3mwcWX/Vi+3Avh4d2uqX4Ve17KIX7Uq2nCyo1C9amwnsJpCJQoeIv5VvC4b5fFvdPAs/JuvnreLYfK35L356nh2/j8O8n/AJq3zX3y1/wf47vEd4FXxbn4qrv6yf8As6Hs3wKnzU1er7filanTo8ZRSnd0apP8H3PuMXGBiQQYoQQQQYIbbRzWEohum6K8kyUVVJUbWRB1wiCXSy24N03DJP4yf0uI3vf+rxCtS4XbU7ar8lC3W4KnCqlKnVtHUjbUS2quKlN1NV1ToXRBRntZ976DivmjvbgXw2PbiNP8bntdrkV+9Hhq/wBV7Xl613Lp7Cad9ij4q+9XweHeXxX3b/6+y8m7+er4lh8yfJe/M/w7f47Dyl+av815+db43eM7xHeBU8W4+Gr8n/6dv7sX/RVPel5DfEWOapucyjYPqrffx0GItNFFt0U5Y5Y5dTlnC27zZcbJy5smwbDhKNU2XmL2/wATJJJJJJPrPlWfRK9w+2s6Noy6dhbOapwS6pLbXTHVW1KaVBlmybe3Smf+QfMpBiNQjVRdFGFh3vjifnDvx4F8Fr24vTLv58h8KyxWLt+8XaVOXT2E0/xqPir+VXwrDy+LFPwLPybvyKviWPz/AO+9+VfEoe1j5Lvmr/Ld+9X4l8ZfDXwKniV/gqfkv/tLf5G+HV/Gl5bfFX52+Nw7zf49XC1RHZCsyGtgjTuRp2O2kqfcfcQv/QOLvwsaqqxlGoqlPuwQQ/8AIPmEbo3X20/up/dpw1JvoOJecO/HgXj0O3Gqfvep3RXomThlR6XrrouK+VFPZRNEenLUfEX8qnhWXa64osrR8Cz8m88ip4lj86/nefJ/jUCz8l/y3Hy3Y/4f8dfD/wDz3+HX8eqO/wDZUvnZ4dX8Gec3xXeRl/R4f5f78EEEEEEEEEGJBBCkKRp2OxJkZEkoShKEoShJJkZGX/QOPPi2rtlvD+HVarkSEE0498zE0U/to/RD3EpqiocJT/XQcT88d+PAfFp/+9pe/EOzCUHVGtv6l5QRa11QfSQUQ/tTb/pqPiL+VTw7PyeI/lbeDaeRe+S/xLL51/K9/P8AxqBaeRU+Wv8AJc+z/h/x/wDD/wAB3hVfFrD/AP2FPyqXhv8Aib5zfGf87PCsPI/Wkn1IIIIIIIII17CjqioLcQJctErNU3EMzIkkklf+i/8AkLzhGwiNhU0TTjve4xMSDEhCBWoQhBTZuVOJ2dva2yHCfOk4m5OezaZZJwxt3St221y29bc3FN1WpWvNbr7b96NVtWkzAUQ/tS8aj4v96vj2nkcQX+pa+Ha+RfeS/wAOy+dfyvPy/wAW3LX56ny3HyXHs74f8dPDTwV8Gp4df8K3nN82372q/F/nt8d/zI52xYeR+nBBiYmJBBBBBBBBHoSZGZmZivUzeZVCagqVFNhTYNg2TaIU7/vT/AT0T08edNa2+HhNTOi+oxot5boJxG1QdxW2Qvrjmayq1BarEFrsOaaLdC3TjmHDasmQyqtJ9zeVLlEKFRaTqnGbmmObUvKtLhbnFhbUqQ3RPnFTS/7cQV3Z/t/cTSg5HW1Hxv71V/oWvkX/AMtr41D5r3yF8Kz8h35Xnv8A4luW3z1PlufluPxd8P8AwJ4jPE/wn+DcfDceXH/9G1+D/g//AEG+PU/OolPl7LyPTxMVMFNs2zAxQxQj0YI6pJJJUlTIyMjIyJJJ/nJ/QkknTja/6hleojEq1UMqyn9YwqEPafI3apGFMVGEMHYomZkorpEchk0c+EyVVLTyHOdLFktPzTT/ACJ14j53+1T/AHCH9rdsWtDxyp8Nt8/EPmtfgo/Je+R/h2nkVPzvBPDty3+ap8tz8tx+Dvh/4G+LT8b/AAl8Cv49x87v/aWvxp43/wCg34anun4Wnz+lJkbim6bxvG8bpum6puKbimamamamamamSmSkqT+1Jm0yQyJ6JJJ6ZJJ/luIoj60IhU7swqDPsTMc6UkkkknSDBTBTBSO7moIiKMs1etKwq0n7NYwrINfcMVLm7yS5rZMuFdWdxGmxycSoKJeU3HEu92iqrVe1BfyE0o+NR8cqfDbfPxD57Vs0aX53nzf4lr5FX5Lz2b4Vt70PlqfNdfLW/Bfh/4WfAz4k8L/AAK3i3Hyv/8Aa2w3xXecnxVBlPcdbdq5PRCkEEEdUk9cEEEerBBHVJJJJJJJJI6TFymKodxFcZKSSSdzuSpJJJkpkpJJJJJJJJJJJJJJJJJJJJJJJOkk/uXTHZ99Fg+0+0+0+wlpkhmZqbim44yUnWRqwU7jFad80S+pC3lOOd71LhjUbWclWrctdUoWtB9NbW3QfZ2qpcNRKj6rj+/+8Q/tR8ah8A/4Lf5+I+RafCz8rv5U8a28it8t3+DPDtvyo/LV+W6+Wr8K+P8A8FP4afekzw/8Gr4lcqL/AP07f5G+JU8lqfa/2pr91r8msmRkpkpKk+pJJJJPUnqwYmJgYGBgpgpipipipCmKmKmLjFTFTFTFSF/kZJJ9Vpdtc2vrJKEkk+kjkG1IXcyc17ZqrTYJVZC1VXVChdYU33OS7rkKqrkun+4TSh4tH4B3wUPn4j5Nh8LPe6WajfGtvnr/ADXXx0vDtfzpfLV+W6+Sr4/+Mnw0/iofHS8af9K7xa34VPOp+QzxanyN/J3xJ81v+foySSSSSSSSST6aegopJJkZmamamam4puKbim4pmpmpmpmpuKbim4puKbim4pmZmZvNMhXohuIZILWahvsN1pzDBKzVNxoj0X1XDx8jlcOe4Wo83ao2vWGV6wytVKdR41V6ZMjIyMzL9CS9dFrVqOdcGTTNpm03Wm60R6KZDqvfdNwzUyUkb3XVNZnp/vq/30/3f2TS3X/TUPgHfBR+biPk2P4N97z5GePQ+e4+a5+Gj4dp8lL5a3zXX5P8ZPGT4aPx2/tb96LfF/xKvw1vJb5lPx6gnzr8KeTb/kQQQQR09jsfaShKEoST0wR+j2IQxQwQwQwQ20NtDbNtDbQ20NtDaQ2jaNo2jbNs2zbMDE5lUEvnILfOOdU+oOFvZEvBb2TmRt1BzY28g5859TnznhLyRtdFN1BbhEObOeg+oIfUGi3zB12xRazFHOao6BWmA2mNYMQYqDahmZEk+hJkpkpKkqSpKkqd9YIMTEvWxa1liqg/s7VzDuhLiFIJ6GdCddR+I6q3GVJUlRznTkpkonv/AGTS18aj8I74KPzcS8mw/FC8+VnwUfmuPmrrNvb+LafKz5bj5rgd4qeMz4aH40Pe2/Cn4zfEf49VfuTzaf4P+Nvl/wDAnlW/5onaCNIIIIIIIIIIIIIIIII6+xKHb0uxKHY+0hpCEIYoQQQQQQQRpBipCkHc7nfTk1OTU5JTklOSccm85SocrUOWqiUa5tXBtVzarm1XNqubdcwrkXBFwY1jCqYVTCoYVDF5i8xeYvMXGLjFxCnc7ncycZuNxTdU3lN9TmHHNPObec48515zzjnlOdOdU5xTnHHNuObec285uoc1UOaqnN1TnKwl7WEv6xXvKlSjX92qVffWfRT21Trr+9vapWvPoTD6FTF4EwurFKFdOEU9u6sEotT3E0tfFo/Co74KPy8Q73Fj7F58lP4afyXXz1fFtvHtPmT5Ln5q3t/it8en8VuUPytvxpfAzxV727/b/KYL8TfL/wCBPKt/yb7aQR6MkkkkkkkmRkSSSSSSIpJPXJJkZmZmbhuG4bhuGZmZmaC1EKt0ymlS5bUKNx3a+TIyMjIyMiVJMjIyMzMzM1NxxvPOYqHNVTmqpzdY5usc5XObrnOVzm65zlc5yuc5XOcrHOVjnKxzlY5uqc3VOZqnMVTmKhzFQ5mocy85pxzSnNHNnNoc2hzjTnWnPIc8059hz1M52kc5ROcoHN0Dmbc37c3rc3bc3LcztzK3Jtz/AEwnKicoVkttmt+NNe1X29NPfoZgN5Y/0ovLixq5qOGzSXm6pzVQ5ioVHK5yVHQ5yqjdE0sqqOt6Pxf3X4KXyX3y2el3+VL4m/neeQ/w7b47X5v99z8tX8P8Wn8FP8Lf3oflblP4meNP+nqfhUlLin+X/AnlJ8Lfnt1/qNqsjNCRbhiC3dJBt1ScbjTdYOuGIc42UrNh93TaPv0Kl09621aUyRRXGaCORfXkkknVdZJQlDJDJDNDNDcNw3DMuaysRajnKexSuHMH3fajVa9sFSq2mI5FalRrjnXnOuOeOeQ55hztI5ygc1bnM2xv2pnaqf6ZTC3U2KCnLUTlKRylI5OkclSORpHIUz6fTPpzD6cw+nMPp7DkGHIsOTpnJ0zlaZyzDl2Gy020NtDAwMDAwNs2jZNhTllOWccq45V5yrzlHHKOOUccopyinKKcocmcmcmcmolk4q2bm0RYRXd2+mzolBFQRUJQnTB6mxWUdb1mtS0ruZ9Puz6bdn0y7KnCrlETg9xFbhlenTTSNLaKdJr3sarHKf1MEpvR1VatZae7SXZeOSrVEp1WpsvQqJUqr/V22tqMRtOoxVpvlzKj1VlRyIypjsvREoVEG0HtG29Ro21qNEtamCWlVKaWNXFeH1Xt+m1XOZwyq1U4PUwThdRKn0lyN+luHW3KV9iobVVDCsPt6jjlagxlVhm/VUaSiD4UwGoNgg7kKNRUEqPEquNxTcU3lFVyqj3oK9zikvbJOnIRwrzLSdVHKiGbVOw5UQVyQlSVlpmw3KZusN2mXK5rip3FRVEbA5EcMcjRt41ErVkqKtwuDKuDvV7mTjdqG/VEuqyHO1zn6x9QqicReJxETiKH1Bp9QpnPUjnaRzVI5mkLcUxa7BazRarTdabrRayG8bxvG+cwpzKnMnNCXRzRzQlyhzDTeabrTNpkhJJPQiCINRTiW3tOt3MP7KxTFSFIUhSFIUhSFMVMFESBexDnGy42FEt1VLHaqU0osEpoIwRorUamFTiVRtu7BGuVMHG2otBXJRlaT25tqIrKmS6IURH0zcpG7RN+ihzNES6onNUD6jQQ+p0SlcNrpVum0V+otPqKH1I+oqfUVKN26ofUXn1KofUqpTvVWinEahQWtUTZei7bjBTEya05ikhRubYqxn7kD+HNqVUawxYYsMGm002mmwhyyHKocogtm05JpybDlWHLNOXabDTaabbTbaYtMWmLSGkNIaQ07EoZCOJMlJUlT7j7j7yHio8XJBajhyKpCncVV0nSSSSdJ6YIIF05FhyCH085BTkXnJVDk6hylQ5Z5sONpxtuMXEKdzudyVO531gRCEOxKEoSSZGRmZmRmZGRkZGRkSSSZGZmI8R4jxrxHEkkkkqdxJEkbI5+3Teu45acj2bT/UZSWqqUkamBgU0wf9lK6xpNN61ac9aNPqlqhc3aXyrxJlA+svGcWcgvFqii8Trn1GuNuapvPUrfLrkpKnc7lGi6q6jZUGt5O2cX25a1XJ3LRXrUuZ3EQgjX/j1/47Rmb1vLgbb3NVtTea77lLe1arLi3dQqU6OTm2CObwiqjB13bY8/SxpXjMefac+p9QcfUKh9QqH1Cqc/WOdrKcxXU3K6n9dTGubVY2Kxy9U5Z5yrjlTlUOVacs05dhssNlhtMNphgwxaYoRrJPVIsOH0hzRUUlTJTJTJTIzQ3Wm8w3aRu0TK3P8ATGNsbdA2qZsGw4WlUFY8VHGNc/rk1zcqm+9DmVOaOaFuRbg5g3zeN03FM1MlMlMnEuPuPvPvE3DGqbdU2axy9Y5ascrXOUrHKVjk6xyVY5KsclWOSqnJVTkqhyVQ5N5ybjlFOUOVOWQ5dpsMNqmY0hNoR9FDeoHMW5zVuc5bnO25z9ufUKB9Ron1KiJxOiVr9lakkkuKjNwWihtG0bRtm2bZtm2bYlISig37U7nc7ncdOarPQ12FPsiVbwbeVGrSrsqpkhuMQS4ptXm6RU+6piYKYKQQdjGG03Jb0XOq11wqNLGvzxf0WohaPSnXuXJUqtQgchRs6twJwa6U+iXCtTgNYTgDxP8Ax9D6IxW/TEs6dNsvqLUYXbUexjTdYwuUSpSpfm26RHMT/WdzucJpJWTkGnJMOTpnJ0xLSmcsw2Gm0hghiYoQh2Ox2Ox2O2sKYqYmJB2JJJ0gjSSFU7NMp0VSSdFFagrRWitMFF7EkqQ8WUFVp9gqMMUNs23EOQychuPN55vOOZpnN0znKRztI56ic9QOctznLc5u3OatjmrY5q3Oatzm6BzlE52kc7TOeYfUGn1BD6ifUVPqLj6i8+o1D6hVPqFY5+sc/XOeuDnLg5u4OauDmbg5i4N64NyuZ1iap/UPvIcYqYqYGBtm2bRsmybBsGwhsobKGyhtNNthhTEZSGtoiUmPPplZB1o5gtIfTHNF60Qa0psEpiUjZNgdSge3v0TJc1FqO2FFpq0Tstrb2lyx1hQ2+Rq5uoqwp2uTeXxdTsc2/TkKlklIpWlN6XltsOiX3DpdJkI9aFfiyRdFP86yrnKkrpwxcXN4zUcq8drn1u6E4veOVeK3hUvrlS0r1KtvS7D1Vzqa5WtL3dlFFcqVI9qidr/6Nan0e1Lexo2y9iUMiT7juSSQ4wcYKYn2ksMmkkqSpKmRkSSTrBHRBgbjWi1FUayRZ0cpJIi6KYkCtMUIcKRSU2mmFVoqqK1qpWs0plWz20daVEMXIZPQ3HG4pmhk02zbQ20MEMENtDbQwQ20NtDbQ20NtDaQ2zaNs2zbNswMDExQhCEOx2OxKEoZGRkZGRkZGRkZGRkZGSmSmSmSkuJcfcfcQpipiYGBtm2JTG0hlEsmY1SpSZUS8obFWq0qIO1gjREEQahSb2gtOHsREtaKGzTOMsa17/dRdP71HYU26uSFt6i0qmZUr7VxVvqDi3rsqLcfFSfBmpcOmjRfBxBcm0vlcs1M0ppn9zvup3y5sgpfnW+TWw97fVsiUKrhbO6clC1r29nTmK7EYtAp+z/gt1++jG4/5aHD33KYn2nYxMHGDzAxpoTSQ3Wm6plUU+9TBTBp9iGbDcMnGRkSdyBGmJ2JQnWCDsgtYVVURFUhGEquki6KIpOioTIrdIMhcHC0CKjDmHoJcU1Nym9Xq6q11w3C0pI5H2VNW21iyul3w1tBv02sqVLWrTN1hvNN5pvIbyG+b5vqb6m+433m883nm7UNx5m8ycZOJcdzud9YII/Qggj1kEGjCm7bWnxdFE4rRU4nWZWdVKo7qQaNGp2tmI+4Y6nO4xBbmkhxWsys93dVs3qj6Ks0T3un5Ob2FRxI7ukjVlt38pYflW+OmpJWX+lRXtefhR/JvdXrL/7M7t2n3Fi+jUYU/wA67O5Aid+Gs+6nwy1pHJcPYUqdiqpSRDmmzeX6WS3XGlr0aY5+bqXYpr2dK06XyU1iq9sO4a1iWc0kN1qG+bzlMnqQ5TbMGn2IbrEFuEFuRa6m45TuS0zQycd1EaI0RpGk9EEEoSLWMiVGUhanSuiqSIurkJglrhzFQkVDuhuqTTeOtkUdQc0hyCVqrRLtw29QpXSMKlZ1wjbtGpe10eQQQQQQQQQQQQQQQQR1SSSSSSSSSSSST6E6wYqYONp5sVDYqGw82HHLqcubBsoJRaJTYIxgiNGq0rPikytBvjqsj39nPJNtptMNlhssNhg5qNGjFGuQa5EG1jmFHV3FSpIq950U4ZUY24uHNqXCLijbJq06rFpqiilFZpXXyll2dV/CkvaSov2US7/Cl7MF9/7Ujhve3u0/09P86dJlS2r0lo1BpybksdxxHfhValZUvqjT6m04zV5lpQdA9mKzjTomaQztoxVuFZSwZ9pLTcahvtQ5pDmjfcLVUV6mRK6IikKYCMEYIwRoiEdMECq1pnI5UQWuK6dGU1eQygOer+lV0VSSRFEXVzRRKitPsqj6TmE6K0lWja6mWY6kwdQHMVNMlQS5qNEvFJMjIyJJJJJJJJJJJJJJJJ6oUxU23mzUOXqnK1TlKpybzk3HKHKtOWpmxRNmgbVAwoEUT+mZNMzccZvMnkuJXXtpOvc7iIoiKIil18HDtmvTfYUHOu2bFbMe7vmcyc0hzTTmWnMsH1UcqPKTjdgSuMo3KnLXQ6jXQe5UV1SBbkW4cLVeo5yqN96Tc6te5da1K6JdW6Dve3X+lUq7Vz9RcUazqtSqv2UvaSo77Kal077KX4tHJ939qZwtU2L2o3Yp/my7bSoXVfmFxKctct7WUcuQhkpm4zcOerkVIKKnuXEtaxHIrWqpZ0qaC2dHK2RlB/MybyqZuFqm4SojXKJTU2jaNk2hGIYmJGskk6QpAiEC1Wof1HCupUx90qmSqINZJTt4H10Q9+py6KpOkiKTq5sjkjRlw5gtKlcFShUpGRIrUUVqoJVqMEujmKSmFtUFsUUfZ1GjmKnoQpiptuNmocvVOVqnKVDlHnKnKocuw2KRtUTCiRSPsMkM1NxxuPM3mTz7zFxtuNpTaMDBDFpDD7CWGTTJpmZqZOPvIcYONtTbNswQxaQ0+0lpkhkZKS4lwiuLqdhtRBl7csK1SpVeilX31gjop+yqUV/qpfWzFr8ToTX4huDnCqL76Pcq02e9pI/87NXbQ73t/iuflLZYWrUTBHo0Wug6vkb+I+qrxr1aIYq9VSBftZaPxpVH5adyDExMTEwMDA2zZFtpEs0KaYaIglN6m04hiG5SQ5g36jiHuG0VG2423EpIhCJ6UCNMDFCDEWGmcitkdd0qY+6e8SXCJAhRt3OP6dBH1nVBE6lWCSRVJJJEURehySParSTKCnfQPtqVwlWhUomRke4rTuglRgjKLjarNFfVQ26BhQIoH9IyYZobim683ahuVDJ5LiFMFNpxtONpTaMGkMP6ZlTM6Zmw3Gm6bym683KhlUPvIcYKbZtmBihihDT7T7TJpkhmZmTj71Mahg8wUwQxYRSP6ZkwzQ3DdcbjjJSSS4X+idyXCvH9/RYQfYZU0N0WoqmRIvvo/wDGn72K/wBaq3Crbpt2o73t/jfTWrX5REKrG0yHKYSYIL9q6tXs1RUQ2txtOng3EwMDAwMDAwMUITVGucJb1DZah/p2nMU0ObeLWqOO6iNUSmNpjaY1g1BFMjMyJ0npgRvRArmoS9w51OkVOIIg+u+qIiqJCCFKk6oUrZtMq3KNJVyp1KPcSKoqkkkiKIoi9CpJUpCqSNqOprSv0cVLKnVKtCpRJMiSEUVgjnsEvajTAxQ+0lhlTM6ZuUzdabyG8pvON6obtQzqEuO5BiYmJihihCEIdiUMkMkMjMzMlPuMXmDzbcYGLSGH9M/pmTDNDcU3HG48ycd9OxKGSGaGaG4bhmpLj7zF5gpgOpZMcx7CTNRXqpJJJOnY7HY7EiH2ktJaS0VRvddt6mzUNtyFQp+7X7Nbao3Druo1jUF90cuHufaZGRkZD+/Q1YE7jGqoiEEEaySSTpCGVNDfgW5qqK5V0xMTERojRGDaYiIII4yJ1kyJE7mKmOsncRCCRSpd0qRVv3uFVz1xRCBKYymrlo2UDnsotq3Lqo1BOt6wK6VHKKpJJJIiiKT0KVaWQ5qt1pXD6K0r2nVK1gx5Vo1KK5EmR2UVCCCCCOjtpJJJJkZGRkSp3IcYqYmKEMP6Z/TMqZuNN03XG68zeZOO5BBB2JQyQyQzMzJSXH3kOMVMDbNpDbQwQhDsZIZobiG6bpvG8bkmOY+we9U4RcqO4XcoLYXKDkcxcjIyMjIzMjIyMjIyMhtTFUruHXLzfeZKqovdUR5/UYL3PZD+2kGJiYG0bJsmwhstEY1NJJJ9KCDExMTAxMTsSZmYjhBNJJU7iU3KJREYiEGJiQYiMMdHPRpV4ixpUuqlU99ERVGsPYoWT6hTpNpJXvW0x1R1RWidaqVHE6KpJJJJIiiKSIvS5iOSrSVmkklG8qUincUrhK3D2uKtKpRWdEdBJJPryT6PYlDJDJDIyMlPuIeYONpTaNtpg0xaQh2JMjNDNDcQ3TdN1TcUycRUUShWUSxuFE4dWPpxyVFDYtEP9G03qCHNIc3UOYrKLUepkLXY0rV7d5UxVdWKiLu0xXMJYS0lCSSSelqiKipBApiYGBtm2YGJCaST6UEaQQQYmJiRrJJkToiCNGoJojFUbQUSggjEQxMTExMTExOyGZUuWUyrxNVH1X1CdEEadkKNvUrlC1p0SpVbSbWu31iBEGoJ1vWB7pUkcukkkkkkkiKT0vSStSx6JKN89g2pTrtrcPa4q0n0Vn9GSTIyMiVO59xCmJgYIYoYtITWTIzQ3ENxDdN03VNxTNSVURj1EtqyiWNdROHVT6ecnbobVk0ysWnNWzTn0Q+oVDnK6m9WUlykEIdjNDdFri3AtwotdwtRRV0gggggjSCCCCCCCCCCBEUQRqiMNsxQ7fpwYmJBHRJPUiCIIIg1ijKMjaKII3SCDEgjVaiIOqlW9p0yrxCo8V0k6IIIpRpVKy2/D2MPYr3rWDldUdGiIJ6FZxOiqKKpJOkkiKIoi9bkkq0cRehrlatG+JZVbX4ei9Mkkkkk6dyFIUxMTEhCOqUMkMkMzcNwzUzUyO4lOooltWUSxrqJw6ofT0OUt2mFk03LFpzls0+oogvEqot/XUW6rqZ1XGL1NpxsG0hg07EoZm4bpum4bhmZE6wQQQYmJgYGBgYGBgYmBgbZtm0bRtG2hih2/Tgggj9BEEYolMbTGUVG00QRPQVyNHXA+uVeIMaVLupV0nVEEQZTVy2/DRjEYlSqyi2tdvrjWxqgnoKVnyskiroqkkiKSSSIoikk9SlelHRJIyo5i0bvPSCCCCCOuSSTIyMzMyMiSHKJSqKJa1lEsKyn055yDUOVtkMbJpu2TTnKDT6iLxKqLfV1Fuaym5UU+5TBTaU2VNg2UNppg0hNJMjM3BaotQzMzInpggxIIIII64MTExMTExMTEj9OCP00aqiURKbUEG0nOG0WoNadkN9qCVXOGoIJq6uxo+6UfcQVOID6z6hJJOiIIgiFtw+pVKNvToIXF+2mLlUcidECehVdCOd3kkUVYSSdEUkRSRFEURSSepe5WowSSSIuiO65QyQyMjIyO5i5TZqqJa1lEsaolg45JiHL2yEWTTetGnOUUPqAvEaot7WUW4rKZPUhTBTbU2lNhTl1OWNhENtpihHRJKGaG6gtYWsbqmamS9EEGJiYGBiYkEelBiYKbam2pgYkJr39CeruQR0R+kjVUSmI1BBGqo2mg1EEaLUYwdcOPveMojWiNOyC1GtHXY+4c4qXCMKl8qjnueSTqgiCIW9pUrrb2NKhpUqsotrXlS4GMgjWNE9G4eSTq9SdUUQRSRqkiKSNXrUq28kQusGSkqfcYPUS3qqJZ1lEsKhyBylFDatUJs0N+2Q51iHPuFvqot3WUWtUUycpCmJgbZtG0htIbaGDTFpCaQQQdiWktHQK+BapvG8bqm44yXoggxMTAwMDEhCCCFMTEggxUwU21NpTZU2FEtlEs1EshLESyU5RTl3C0HC0Bbc2DZU21MDExI64II1ggg7foSdzERgjUE0lBHDWOUbTRDMc5REVRlEbTEaiG4iD7pB1w5RahUumsH3b3EyT0IIghSovrOtuFsYIkaXPEG0hcqzk0jpT0Kj4So/J09Dl1kkkkkRSRq6Ioi+hWo5iy1ZJEUzs2nNW6HPtQ+oPFvayi3NZRaj1JVdIIMVMTAxMSPRlCUMzcN43jdN1TcUzUyURRzBWkGJiYmBgYGJiYmJiYkadtMVNtTbMEMUITTJDcQ3RHiKI5BHjXCKoj1EqG6bpmh9qi0mKLaoo+2c0ckEGKCsFpqLTUwI1gggj0I9SCCCNZJEaqjKA1jW6QQqjaaCIK9rB1yOuR1VVFrIg+7QdXe/SSSdEEEQaiuW24SqlOmyk0q12UG176pcjGI0QQTWdG9/Qc8r1CSdVXsuk9UiKNXSSRF1UnofSSoVKSsWRFkggxMTAwMTEjr7EkkmRkZGRmZqZKSusEGJgbZtiUhtIcxEa5qGKEIdujsShJkZErp2PtMkM9IIOx2FcKpAlNyjbOu4Zwu4UbwpwljQYTaUx15SQW5k3VEeI4RdEGjWoKhUoMqFag6mSSSdyCEIQggjpj1oO3XiojBtMakaIZIbiGZvDqqi1FFeOqog+5HPc7SSehBBC14ZVrlva0rZNLniTaQudZydhBBOhVE7qnUqwPePePdKzo3Ry+kiiKIukiKIuq9Lmo9K1HAnq7Ekkkkk6SSSST0QQQYmBtm2bRtG2hih21gyRhUqq5VUyJU+4xcbamBtmy42Hmw42VMDFSFMSCTJTJRMlG21w8Zwq4cM4IN4TasMOH0B3ErSmP4wO4nXcOuKzz3Ox2JJEcZCPEeI8a8pv7OUVRe5WtZFYqEdC6SST60EdE6wQIIgiCCGaIbpkqkQNlRcWj64tQdVgdcKKqrpPUmltZVrpbXhtK21rXFO3bcX9S5GsgQRBEEQTVV0YkJ0udiK8c4qPFXVoqir6SKSIpOiKIpOi9KLCvailZmDpJJ0kkyMjIknWCCDExMDbNs2zBCEO2nchSCEMTFTBTAhrR1UXJxtCUDYEoCUmm2wxYdiDExMWn2Cq0VUFRFEtqjhvDbhw3g7xvB6SCWdpSOYtaQ7irUHcVrKOvrh4r3uITWSTIyMzMR5mI4yEcgijXDXmZkZGRWppUKjcFVSSSf0pJ6Y6JJJMzPRIERTOmwfcuUV46qiDqzl64I0gpUald1pwZrBERqaXXE20xVfWciRogiaJqqirIxOmSRzhzh7hyyKuiH9p600TRFJEEXRFJEUkUURehFLinkmRkSvRBBiYmBgbZgYGKEEEKYqYkIdiDFxgptCURKIlE20FwaLWpoOrmaG4hvG+b5vKZPU+4REEViG8iG+brlEZVeJZ13DeGuUbwymcta0zftaQ7iVJB3E3C3tdwtWo7TsdjsYtUWg2FpUzapi0aYtBotA2HG04wcYOI0kRRFEURRHG4bhuG4bg9Ucj2x68erJJJJJJmI5VEN1GjqqqK8dWFeq+lA1FctpwZ7ylRp0G6V7inbtueIVLga0QQRoiaImqqKsjUkTpmR7hXSOcPUVdWjl9BNE1kRRFEUkkRSSRdJ1k90ggggxMSCCDEwUwMUPtJaZISp9xi42lEoKJbqbBtsIpoZsQ3TccK9R1wiDroWuLVUzUldexJKncRrlG0KijbGoo3hw2zosMremLfUmjuJDr+uo6tWeYqpgIwxIQ+0kyMzM3FMlXXsShkZKSSZGR2PtOx2JJMjIyMjIyMhRyfvZoLUMxrVE7GQr4Fqiqq+pacLrXJbWNG1TSS64o2mOc+s5rREEQRNUTX2FWT8hNZPfR6wjlkcoqjlFXRBByi9aaJ0NXRF0kkkRRFF0kUR0KhBiYmJiYodiUMzNSXEOU2lEoKJbmy0wpoSxDcQ3TcUyU76ShuIOuIHXLlHVHKST0YqJReo21eo2yUSzEtWIJTpNNyk05pEOaeLVqOO6kIdtMkMkMzcM1UnSDExI0k+4xcYGPWukmRkZGZmZmZmZmZkSSL60dEehkgrxXkucNoqIiNJFeK9fUgtrOtcracJpW/RcXVO2S5v6tyNYImiIIJoiae5MCrIvcQQ9idJPZHrKuWBVHKOXVD+yi9aaJ0NUkRRSSSSSSdFMhSm7ogxMTExEYIwjTIkkyMkMjIzMzcFqi1xa6i1DI7mDlEt6iiWb1G2CiWVNBKNBplRab7TmTfU3XGS6ShkZm4LVN43FMidZQyQ3DcMzuojHKJRUSigjWpqooqkkkkkkkkkk6yT0SSST+lJPTIrxXivEpveNoNQ7IZCvJ0n0oKVF9Z1pwVrRrEYmiqiJd8VRBVdUc1oiaIIgiaJ0e4qiaJ2FXRVEHqOUcuiqOXVBV0UX1EUkReidEUkkXRFGflBiYKbSm0baEMQlpuIbhmZmZkZGRkZGZuobqmT1EpVHCWlQ5MS2pobdFpnSacww5o5moblRT7lI07EmRkZm4bhmZE6yhmhuG6ZqfcolN6iW6iUEQRrU076djNBaotQV5Oskkkkkkk/tz1SZCvFeSrhtBVGsa0kyFdrPpQNYrltOCueUaFOg3W4vKdslze1blUaIgmiCegq6ewnYnSYEJF7D1FHKOXoQn100ReudX9tGL3yQ3DdNxTNTIyMjIzMjIyMjIlTF6my5TYaJTooZUmnMtQW8QW7U5iopNRxtqptmKHYkkyMjIknWSTIzMzcMyVIcolFyjbVRLZEEpsQSNZaZtN83zcUyUkkkyJJJJJJ9SSeif08hXivFcI1zhtFDshJkZaz6aIWnCatctrOlaoSSOcjEu+Kiqr1RBE1RBBNU6FXT2E7aSTB76SOUcsDlFUcvSv6TV6m6NUehIz3kyMjMzMzJTInWDsS03EQ3jmDfU3nGblO6iU1EpCMah2JMjIkleiSTIyMjIyMjuYuUSi5RLYS3RBKbEPtQnSUM0N43jcUyXWTIyMiSSSSSSevuQdiTLWUMjv+hJOkmQrhXkqolFVEY1pJIridJJ9OC14dWuVteGUbbSdbm+p26XF1VuVgRBNU6E0nVV09hBD30mT20Uco8coq9S/pJqvQoi91H9lpkrrJJJJJkZmZmZKSvRiYkJpJ3O/RPRJJJOkKYKbSqJbiUEEptQ+1DInSTcQ3TNSV1kkyMiSSSTIyMiSeqFIOxkZHfSTI7kEetJOskiuMhXCNc4Sih7aSZE+tBb2lW4dacHp0hEhPYnSpUbSS74orzuqkdSaJp7ntoq6+4h76K6ROwnfV/Yeo5RV6l/YRdWrI9Cn7ySSSSST6GKiMMTEj0JJJJ6IIIQ+0yQzMiSTJDIyU7kHYkkkkkkkkkyJJ6p0hSDsZGR30lDIkgj15J1kkkyFcTIlJyiMa3STIn1Y0gp0XVFtOCjKbabSdbriNOgV7ipXXrRPQknVCT2HOGoOWVTV/ceo5fQX9BNE61EWFcN9/RgwNswQjrknWUMiV9PIyMyV0kyMjIkkkkkkkkn0uxKGRKkKQdiSSf0Z6J1yMiREc4Skh2TSRXE+rBBAjVUtODvqlC2p27SdatdlBt1xJ9X0EET0Z1QkTsK4RBzoG6qpUcPUX9hNE6kXVF7J0wQYmBj6vcg7dEKYmJ20n05JJJJJJ9OTIyO5ipiY6djJBXE9EEEetOuRJOiU1URjU1ky9aBG62vDatwW3D6NtpOqrBd8TbTKlV9Z3WiCeiqx0SIKoncmD8lTSR7h7hy/sp6aKT3gggxI9XsShkSqmLlMFMDFDsZIZEr68k+nJkZHcxUwEpmBCH2mYrxXE6QQYkaR+hJOsKolM9tcjL1kaIwiNKFrUuHWnCqdERNJ1r3VO3S5v6lxrHUiap0ISIKsaJ0++irIiaudA93Z6i9f9v1E9GSCPTlDIyUxeptONpDBh2QyMjIyXokn9eSdYMRGGB9pkZivMzIldIIIII/RnpxIRNZMifWRgjCIJGU3VVteEDKbaaE6ucjUuuKQPe56+gnROkiISIgqxrPU5RNVUcsjnDl9Bf1U6U9OUJQyO6m242jBpDUMjIkkyJJJJJ/Qn0JJ6IMTE7GRkZmZmTrBBBBH6cEEaR0SZerGiMkRmvdxbcLfUKFvToIT0XN9Tt0uLypcL6Hv6CIKoiCrGs6pqqnv0OUco5Rf3U1TVeiSTI7mDlNlTbaYsOxkZayhkhmZEk6wR6kk+hJPR3MSNJJMjMzMidYIIII/TgxMSUJ0nXIy9WCBGKojI1koWVSuW9nToCE9D6jaaXXFFcK5XL6EeghIiEx66qKo5f3k1TX+2u2YtPtMjLolDNDMyUnogj1ZJ9CSSdYII6JMjMzJ1gxIII9KSfRxMU0VUQV4qkk6SZE+pBGiNkRpGtKg+stvYMpiJpPRdcRZRK1zUrr6Ekej7iISTr7HsewhIgvS9RyjlF/eToXRBRRNexkhmZKT1R1yT0yT6Ekkk6wQR0SZGRkZawYkEEelJkd9ZJ6YETSTNBXqpJJOkiu9WCNMZEb0NY560OHjGI1EJ6KtdlFt1xJ9X0pk9umOj3EJ6PbokTrVRVHegv7y6IZfvSSSTrBBHRJJkZGROkEEEEEelJkdyCSSeidI1lDMkknXIy9WCNIEToRJKFi5xTpNpoidMohdcSbTKlV9ZZ6ffWT36J9BV6E9Rw4UX+DQ/uuv95/akkknWCOqSTIy6II1gj0siSFOxkT0ydyOidZJ0kVxK+rBGkEaQRpRtX1SjbMpCIe3RBWuGUUuL59Yk9+mNZ1jSRE65noRD39H21UUX+FXVdP/8QAOxEAAgIBAwEHAQcCBQIHAAAAAAECERIDEBMhBCAwMTJBURQFIkBCYXGBM/AjQ1BSkRXBBiRTcoKhsf/aAAgBAwEBPwEor8Gn3KKMSiiiu5fcooxMTExKKKKKKKMSiiiiihLuUJCQkJFFd6+/RRR0HMc2N92iiiit417lIa/CWWWLeiu7RWyKKKKKKMSijEoxKKKKMTExMSiiiiihIS/A3uxveiiiiu7RW6kZfh0Laih92ihbJb0UUUUUYlFFFFd2u6heNZe9je1FFFeBRRXgplr8CmIW1DQ1tZZGRFpmJXcooooooooorw0JFd2ivBsvu0VtfdoooooUfwq2pHTdCFvQ0OJiUJCExSE9khIorvWX4SQoiRRRRXg2iy+/ZkXvRRRRRRW1+EmPwVvZe6ELuUUYmJiUUKIoiiKIkVsyyy9mV3q2oSFESEivCZRRXesvajEoruUUUUUUWdBrajHfIvwoorvIREorejExMSihIURISK3oxMDEru0UUUUJCQvAoooorwaKKK7lGJiYlFb0VtiYmCMCh93HwIveiiiihESJQ473vRiKIkJFb2WZGSMkWjodCu4iu/RXdsssvajExMTExMSiiijExFEUStqMTEx7ikKZmXZQ4/qOPci6Mh99MUi+7ZZGRFiKGiitkISMRREihj2opDSK2cjMyMjIyMhSLLEyxPeyyzIyLLLZZkZmZmZGRZe9FFFGJiYlbWWUUYlC0k/c4GODW1vaijE42YlFGJRRiYmJRXgJkZkdQ5DIvbExEhCYnvJDRRRivkwQ4RJYjxKRiYGJiYoVHTZCKE2ZFHGS0xl7UYmJgziMEUitqKKKMRQMe9RiJFMwZivcuKFpzPvobfdWJUBRQ0YIxK7iOg0itqMe+mZGQpCmKYpikJmRmRmZolMzMi0dNrZK2OBidS2ZGR0ZgYGJTExSExNHIkPX+BykzEWmjBCotFlnUwMDArupbX3LRkjkOU5h6zHqs5GZCRgTh+hVeaIvS9xw0H7ktKPtIcdkLVkjlvzRaGiiit0mzBmIkdBqBXcoruIQiLFIctqKZizExK36FIpGKMUYoxMTESKQoo4x6RxmBxj0mYiQooxiNIxFAUDHZyMzIsvaxMyMi9r7l73te0XIUpo5JfA5GFnG/glEoooru1tRQrMntRRiYmJiYGBgcZxMwK3sUjIyM2cjFqM5DkMzJFray9qZTOu1GLFFigRgYjihwRRgcSONHGcaMUMcqMzJl+AkYnQsyLLOpRiYi02cRwi0jjMhTMxsdj73Tv0VutltRiIgcUWcHwcZOA4mJRRW9EYnGYHGYGJRiYmBHSZHTocTA4yOkjjRijoX3EjoZDkOY9U5TNmRfg2ZGRkXsikZC6nkciOWI+0R9j6pj12zke6Z0HEwHEoooooravCXcTIyRDVQtWBPUiS6jgYGBxM4ZHCxaRHTQktlEokjAwMDAUBLbEUBQMTAxRSOhkhzRkZGY9Qcy96KK7lll92zIyMzMzZmzJl9/jOM4jhHoscGYmJiYM4mcMjBmJRW1FFFFFFFdxFjaMhSFIbEyE4i1oHNEziXE6eFZkZGRkZGRkZmRkWWWXtRRXgUzFlM6lsv8F90pGJiUSgOI0hxK2svwKKKKK79FbJkZfJSMUYGLFBmLEmLTkxaRxoxRrSjp9WfVQ+R9qjV2aern1Qpp75GZmZF9zptZZZe1iobXttZZZYu4yjBmJXj5GYtWRHUkLUZyfoWiUYsemPTHEoora9lCzhfsPTktkxJM4zBmJRRRRRRiYCiYiTI6bMDFijfuKERYoz/AEM5fBnL4HOXwdvm3pO0S8helHYX91nM4pmn2ud0yHa4SFJPy7nU6mRmjlRynKchmzNmbMzIyL2ooVGQpl2Me0E2PSkT02vHorZTYtUWuhaiYqY9McGcdnAfTn0rH2eSOORWysU5F35mCYtJ+x1XmZoyQ67i2vaOnN+SI9lmyHZK9yPZoo4IHFEnjFHmyiit+06LnBxJwroz2Ow+iRN+xH1C9MjNximjT7VPLFmn2yDVsThLyHD4JJj71l7KLOGRxSFBnHIwkccjjkYMwZixiLYp0fUMeu2PqUV4lb0VvkzkZys5mLXFrC1BuTJKQ7H3cmZvau/GLk6Oz6UaFFIzih9p017j7fpL3H9o6Y/tJeyP+pfoaOvyu+80dqjWo9uxemRq+ZH1i/MP0Ih6xf0/5FL/ABH+xp9oklH9RdojJXIxvyHFrvJCSFKvI5WcrOZi7Qz6g5jmOQzMzIyMjIssssyLL2sstlstnU671367qYtQ52cy9zKDHCPsY7UUUVtRXcohr8b6Eu26r9x6035svfqUyjssKi5sjrPLzFqfEjNmfyZou4nbl/ibdj9MjU8yPrQvzH+WQ/qC/pv9xf1P4L+7D9z8kv3JPrIhryX/AAKcX5o479I4teffor8NRiYowRgikfdKKKKKKK8OijExEl7nHE4kca+TEoSQoRZxRJT0/TEa6nQyickTlQ9ej6hnPIc5GjGuzqzs8bmTisX0NL1Ii2pGovus7NCMtJM+0I1PbsS6SNT1EfWhecj/ACyH9REfQxf1P4PyQ/c/JP8Acl5y/YXv+xlSf8Cl1/kh2iSXUz05OqoWnfpY4tef4TJFo6HQWBxp+QtH9DgsXZkS7P8AB9Ox6ckUyiiiiiiiiijExMTExMTExMTEwMTEooooooo1cpLFENNRNRWyen8ENBvzHHGVFknsiKtko1opHZPWT9DIeaPckuh2L+mfaa+8tvs/0yNT1n50R9Uj/LIf1ER9Ei/vr9h+iP7n5Zj83+wvf9h+Uv2QvP8AlC8v+Rev+/gh5L+DRbar8QrLnE5ZfJ9RI+qkfVs+rl8D7TJnMyiiiiiiiiiiiiiiiiiiiiijExMTExMTExKKJ9VsjVdSZd7IR2dZTSNdfcOyRakanoZFdUPbsPk0fay6oR2DykT9bF60afrkf5ZD1oj6ZH5kf5a/cflMfm/2I/8AY9pfshP/APULy/5F5/8ABH0/38mjp41+q8WyzIyMjIyMzMzMy7Fptj05L2MDAwMDAxW9FFFFFFFFFFFFFFFFFFFFFFFFFFFFE1UWzs/actV6Y2kcsF7mrqZTdEYyZw6hHs8xwkuh9l6Dlq3Xkdo9ItavQiENbUi8lSOCCHprbscfvyPtqNYiOw+TJ+tkPWjT/qM/yyPrRH0yPdH5F+4/KR8/sQ8/4PZ/sP3/AIK61+4vb+Ben+/khpvTdN+21FFFbZIzRyI5DkMzIssvejExMRRF+wpHLIzkW/wVFFFFFFFFFFb0UUUUS03OLSP+i196zS+zU/UjU+ztNR6Gj2DToXZNJew9HTroj6dEYuMvIykovFdSPZdfUPszR4Ytai6ms1KNI4GcEmcEl7HYl/izPtzyiI7AvMl62Q9aNP8Aqs/KL1IXlIXqR+T+R/nPf+CL6r9heX/xJe/8C9f8si/L+D8v9/JoxdX/AH57V3KRgjiRxI40YIxRSKR0GWWWJi7tFFEYI40OBiWWWWWWWWWWWWWWWWXtfixHIyHqI5Yo+oj8n1Ef9x9RD5IzUlaNN2dmi/ZmAtJCgl0J6TxqAuzz87OxL/zM0f8AiDyiI+z/AMxL1sh6kaX9Zn5WL1RE+kj3ifk/kf5z3/gh5x/Z/wDcT6fwSl5/shS+9/JF/dX8H5f7+Ts8rlX9+e9Ipd+it2PuIURRZjIwkYSMJGEjGRjIxkVIxZkzIyMjMzMzNGaM0ZozQ5LZ2dRNkZHIchyMyYtRnKcqOVHKjlOU5TlHP7tnbVaTMP1ONHCcSMUUjRjUDT8zQfQiyztHaI6MM5HZ+1R1Y5xHM7JqL6mbPt6d4iPs/wByX9Rmn6kQ/qsXpYvOIvzC/KL0HvI+P2IP0i8l+zPb+CPr/k/L/fye3/J2T1v+SzIyLLL26HTdjGMfdTFMzMzJ/Jk/kt/J1+S38lv5MmJsyj8GUfguPwXE+6fdPun3T7pUToUikUiiiitunydPk6fJ/J/J/J/PdVn5GT+9p95K2eXQijQ8hTMzt8Hr6WCOzaOppQxyorV/9T/6OzXyypn2y7xEfZ78x/1JGn5kP6pH0MXnErrM/wBp+Vnuz4I+xH2Pb+BL73/BXQS6f8nZumoxllllliGVt0OhQxjQ0UJCQooUELTRxnGcRHSIRjEnBSOOikUckjlkcsjmZzM5/wBDn/Q5l8HNH4OaJywOSBnAyiZIyRmjkRyo5UcqORHJEziXE+6dDodN4/oJ+zHBoplMpmLNDTeVseri6Qp6j/KdnepdGU0ckjkbOT9R6n6kFUrifaaboaaOyOh9mhdkOywF2TTuz6PRj5n0/Z/YcNH5FDQHDQMdE/wBR0CHY4NWkfR6fwfT6S9h6WmvYWlFq6MYxdpGKMImMT7p9wqJjEqJUSojhEwidCaTVD0h6RxnGjBCgvkjp/BHSXyLR/UWkjh/U4kLToretsf0MUYxMUUiiiitq3rxLMzMzORHKjS1OhqPpaHrnOcyOZHMha3wjQ0lHq/MVGSOH5kLs0H5kOzQq5eRqdp7IpVRFaUlcScoRPtCcZJU+4iGuo+xrRclmmJ0Sn5tEZENKcusUfS6r9hdh1vg+k1F1ZCXvIldk0nHp5mnXuPtEoLE09ZuXU5UcsTlj8HLH4OZH1B9Qz6iRzyOWXycj+Tk/UzZb7tCiRuPkQ1TJHTboUPazIyM2cjORmbMi+7RRRRRRRRRRRRRRRRiYmJQomnLBEJqZqqmMvZGgvvD1lDzPr18CnnDIizI+1O1NR4o7dl13pujtkU1kYr5IxWVMlpxoklhYtlL7jRP0kEsUUaGvOGmlEfadV+5y6r9yPJfUky+iIOpEvMfV9Sl3K7tbdDp3Or8jD/cf+0SEijyExSLLOpkzkZLUSdDkrobMUYoxRSKKKK7tll92yyy9rLMkZIzRmhaiNPGSIxinZrvqT1FHzPqIH1ECMk+p2fysnDJi7MvczxjihTNXWxNbUc5uT37TK9JEfMfqG+h+UW0fJmp5ChUUI0dWGnHFxsj2qP+0+qNXtU30GewvMXXu2WWXtZZe1lii2LS+SU1HojG+stkISJIQjL5L26l7e9ipO+9ZZkZGSMkZozRyI5DkOQ5DkOVnKzlZyMzZky9r3RpdYksifWJPTUvM+mgfTQIxxVEXjAWsx6r9iTeJzz+TJyXViFK3W2pL/DQptsb6jmX0rf2GrLe9lj2ZFqLs5F7GZYvBvZRsUESmo+Y5y1PLyFFR8t4oihEt0xx+DOvUX3LORmbM2ZsyMiyyy+5fg9C0WWZGTMjMzOyzVFodM4ThOE4WYryFBIolt7CKrrs9S40Wu82WWZFmRkZGT3SFtZZffQiyWt7RFC+sy90JC2Y1upFjXwZfJfiWWWWWWyyyyzJGSMkZmTLZ1KZizAwKXyJpe5HXr3PqmR7S37C1DkZzNHOc7OZnKy9lsyyzIyLLLL8KxPejEoreyxCHJI+9MjFRG+5Dayy9nvZe9lmRfdstGSMzMzM2XI+8UzBmBgcZgYora0ZnIZs6mLONi0haaFFCZkZmZkZFmRkZGZmWX3LL8VCQu5ZmWXsixRLLL7kSyyyy+9Ze9l7dSjExMTAwMTEreyyzIyMmZM6mDONnEcSMEUtr8CiiivwyQlstrMzIvdCj3L7q3sssvwq7vQtFoyMzNmT3owMGLTHoHGjCJSLLMjIyL26mLMTEjpWR7OLssRdmifTo+mH2UejRgOI1+DS3szMi+7GB5GW1ll91Fllllll929mWZmRkW96KMDAwRijEUTAwFAUCTjFEnZZe1MpmJxsWkLSFpi0WcJxoSQhEWZIyWzSa6mpo/AxjQ/wNll96yMWyMUhyou/BRZZZZZZZfgSMTAwMEYGJiYmBiYlCiYmBjQ9WCJa7fkdWYC018C0haaFpoWl+hxHCLRQtI4mcD+TgHpDizqZM5BagpimchmaiTJOhyG/HvwUmyMEvMsc/jw7LLLLLLLLL2veyx7UUUdNupizApH3S0ZD1Uh6z9htvaMbI6EmR7MxdmFoIWijAxKR0OhZkcg5je1jZkZGZyHIcpyE3Y/HorwFD52czz8S9r3sssssssveyyijFmO1mTL2szORjkzqLSkyPZ/kjpRQqRmZnIcxzM5GchynKZst7WZIyMhyHIcjIsssyMzMvxKK8FRF0LL/AAFll9yyy9r3ZZZZZZkZGZmXIpigxaItJCSRZkZGZyHIZmbOpRSOhmjlOVmZkZGQ5DkORZZZfjUV4SViVFl/gb/AWXtRRRRiKIkizIyMjMzMi9uhaMzMzMjIyMiyzIyMjIy3rwaK2oorw0rFHZv8Ff4iyyyyy97LLLMjIyMiy97LLLLKMGYGJXgUUUYmPiUKO1l/6JfhWWX3L8VRYoCitmxyHIvu0JFGJidEZeIo7WX/AKNRRRW9mRfcvw67lFbZGRkX30hIUSqMkOT8SjyL3r/R7LL8eiu7RW2RkX4NCiKJaQ5/HjUXtf8Aq9FbXvRW1mRfiUUZF+Pe1/6X/8QAOxEAAgECBAQEBQIFAwMFAAAAAAERAhIDEBMhBCAxUTAyQEEUIkJxgTNSBSNDUPBhcpGSwcIVYIKx4f/aAAgBAgEBPwH1c+LJJJJJJJJOUkkkkk5zyySSSSSTzQRzyTkqBUIS8CSf7BPgznJJJJJJJJJJJJJJJJJJJJJJJJJPgznPLHLJJJJJJPLOcEf2GSeaSScpJJJJJynKSfEknlkk3yjnkkknwJJJ9fJPK0OSSeWSScpJJJJ8WSSc5JJ8GOWSeaSSScpLv7DJOU5tDXJJJPoZJGySSSSfA3I8CCOaScpJyj1jynkkkkkkkkbGxsn0TY2ST6OCOSSSeSSSSSSeWSfTMZJOckkkkkkjY2STnJJcSTzySSSNj8CSSSfDkknkkuLi4knOS7KSSS4nmnwHnJPIxjJJ5pJJGxsnkggghm5vzzztk8sFpGclxcSSSSTlJJJcXDqJykuLy/lgjKSSfTNFWUkkk5sbLh1DZPJJJJOUEEEEEEEEZNEckEEFpBBBBBBaWFpaWkEZySSSXF5qGoXM3FTlJJDLi8nlkkuJJJJJJJJJJ8JodJaRnJJIxoazTEySS5l7FUxXCkkkkkkk3zeUjSIJHiFNYiMpJLi81C8nkkkkkdQ6hsnK0hCygg+UuRex1I+Xn3JJJJ8KSfAggggdJaNZQWjpLWU0Fpabm+WwoLic4INy4uLiRjQxyWNiwe4qUiS8uY5IZBBsXo1C8nOSR1E8kEEEMhlpYWFhbmmSO/2FViCqfuic2i3knlknLc38RjGiMpJRKLi4nOSS4uZcy4uLi4bJZcXixC8vNQWIi4kdTLqhVMkuHWOslipYqCM4IGi0tLco8KDY2IWVxcJ8k88k5RlJJJJJJJJJcXE8sEEFpaixFhaWkM3ygjKUTySbDZVUh1F4q2SXQax8Qa5rGoxVMgtElySSXE5Nlw3yQJcmyL0XIuNQgj0kkkkkkk5VGo0apeU1Ek87ZcXF5cSSSXFw8RDxBVF5eVYjNRlzHJAyS4dZdkqGLBYsAWCixFuckk8km+UcklxcSSSyGWssZYW8slxPp2VUMeHUU0MRcSXF6NRGoi8dbJZI6iRMuLy8vLx1Elw8Q1DUNU1R4hcbkMsZpiwhYIqERnJJPJBGc5bm5DLSwsLCxFqI57i8vLi5E5ySXF6JJ8KSeZZtCRBVSx4dRp1FtRuS8mNklxcXEkslks3N8oILSwsLCwtLRLKSSSeeS5Eo2I9HLLy9FyLi4kknxJJ8ZlxcXEm7LGaZoo0KTSo7GnT2MXhm38iPg8TsU8FXMMxOHpp2ZVgVIe2VslgqRUohZSSTySSSSSxNm/K2STki41EXInxpIIHSh0otRabibLi4kknkkkknOS4uJ5ZJLi4uJyWG2LDSNvYpHBcTyYHmKR9TjvMjQVTRicHQ1KK+Cqp6DwnT1IRCNjY2LSw02aZpmmaaNNFiLEWFpGUkjkhjpIKXnUi0pZJPLJJJJJOck5QWDoHSzdCrLkXGoaprIWKi5c0kkEEPwILGaLKaEs4yqY2SXGoymuTDrtclNQ+px3mpMJe59A15SxVVNMxOGptkxOBcxSPBrpPuUNc8ZupDx6TXpNWk1aTUpNWk1qTVpHioeImUjqQ2bltRaxSST4Mc0k5wWotLEPDHQOgUCaFHoFuUrlgggxCWXFxKKWJmE9hnGeZGD0P6Y/pF5yvyH9T8DX8tfcxMClur/Qq4Z/SQ0TyySVVVew031NE+HPhh8Mz4as+GrPh6zRrFhsWGabNJiwhYYqS0tLCwtIIIIIRCI8GSSSea0sLCKkJsnKc58DCp9+eSSvcdCjYdNXvSO0hezLGYZg9BnGdUYPQ/psf0i85X5D+ovsP9P8/9xr5q/sLzU/YpW1JVg0uPuPC7DldSeaSSfFleDJJJcy7LckkknxpJJJGy5l5cSSSOpl7KcKvqxbIk3LWWM0zTLEWoq6lPXLFXmHujDq+ZGJU6a4OFqlDOMcNGD0PoY+lJ/UK/Ix+dD/T/ACfXV9j6qfsU9Kfudv8AcWy6fuy3b8FfD0tsqwWlKGmuqJ558WGQzc3JqL37l5eXl5cXIkkkkkkkkkkkkkkkkkkkkkuLi4kkkkkkkwnSt2YmLc9johYhXjpdCmq5Tks2NlHURifUIpe5xHnOBewzjvNSYPQ+hj8tJ/UKvIx+dDXyP7kfO/se9AulP3H/AOQutP3Z7fhjXzP8DXy/53K+rMZJE5T6OcmbZWlhYWlpbzySSSSSTzSSSSSSSSSSSSSYe9SE43GxmF5Fy1dCp7GFVLEVveop6knEezg/h76jON60mF5T6GVeRH9Qq8jKvNSezPrf2Peg9l9yr/yP2/dkbfhlT3/6R9P+f/sr83+djGrukkkkkkkkknkggtLS0sLDTNM0jTLR1JF6Ly8uLi4u9PJOc5SSScNvWcTgxTeiGzTq7GFRFKTNi5F6JRjVbFW6ZgYdVDmoxeMoo6bj4qpuTXZJxVXyUs/hNUyM4zqjC8o/IyvyIf6g/KyrzUnsz6xdaTt9yv3+52/3C9vyN7f9JV7/AJKvN/nYrrVSbRJJJJOUMtZYzTYsI0ywsLC02JRci8dY8QdR+crURlJJJP8AYOF8w+I9h4rNRl462SyScqsSmjqcVi0117MdBYxyfMvY4n9Kg/hPVjOOfQw/KVeUr/TR9Q/LUPrSPoz6hfQe35K1s/uPr/8AIp9vyfT+EVLd/k+r/Oxitbr/ADoSTySXs1WatRqVF7L2XVFzE2ISIGhoY85JJJJJJJygggggggggggggggggggggggggggggg4fryQWkEPJmMpW5iYFF0QU8PT2KMJJGJhNU/KU4Nf7itfy6ZOB6sZx3sYflKuhifpofmH0qH1pH0qPqF9B7fkr6Vfdf9hr5n90JdPux0/L+CpfM/wAi83+djHW0/wCdPEkkQikWbZVUOsuRdSXUlyLieSSCCC0tLS0tLS0tZYxUiFBsNIaLS0tIRYiwsLCwsNM0zTMKmChwXFxeXslkjGVlSGUUXOEOhrqWldLsRwShjOP9ijyofQr/AEyrzIf1H7R/UfUe1J3+5X0qH1f3Quv5KvL+B+b/ADse/wDwcT5EWkEEEEEcyEIpzYyqkdA1nJJcXMuJLiK/3Hz9z5+58/c+fufzCcUnFJxScUuxS/F7F+J2L8TsalfY1K+xqV9i+rsX1di6rsTV2Jr7E1/tJr7E1diauxv2NzckdRgOReDXk0YXy1ScRTXXVNDNHG7mNh4joUM4GmqnzPLj1MFHkQ+hX+mVedHcnagf1D8yPZHcq+orXX8Hv+R+X/kfX/g//DiF/LEtiwsLDTNM0iwtIIIyQiliZeOobKhm5DLWWFhpDwiwtINKjsaNBoUmhSfDrufDf6nwz/cPhsT9w+Hxv3Gjj9yziRriSeJLuIL8cVWKJVmnWaNRoVdzQr7mjidzTxSMUdWKjUxDWxDXxDXrNesfEVnC8RU3bHNI2QbGI0kPENQVY8dmvUa9TRweJMyXJnE03C4ipKB8VWPiq4g+KxXufEY3uKrFcbF+MX4pdiE4w68YxOPqpcNj/iNfsyrjsbomVcXxPcfFY37jCxa356jVqFj1j4is1qjXYuJPiz4k12a1Rr1D4hmsynGhyLihcSa5rs1TUHioeO+x8R/oa7NdmszUZey5kiyux+5fjmpjl+P2FVi9hPE7CvIZDLWWVFlRZUWMsZYWFhaWlpaWlg8EfDM+DqPgmfAs+AP/AE8wOG0hEEEEEZN5OmS1lrKuwuGrg046lFH+hgUxyMqwXVvJg121WPqNSU0wkmNFeLh0eZj4vBX1D4/A7nxuFVsmV0KflRTDRS3duYk/SLhaMR3MxsBKh2nw1R8NUfDM+GZ8MfDHw6Ph6TQpNGk0qexpU9jSp7FiLURyOoaTNMsLS0VIkQWlhYKg0qTTpNNFiLSOaSSS4uLi5EkkklxcXF5eXmoag8UeI2xVCFyMqLWUdRkGBh73EmLh3IwZRcx1O2SnEcibugeTX8xMw/MjEbuZJxHD0V4jdSFwuF2NLCXsivTjYpI3ZVvSUkx0LmSSSSTyxlHJsupqftR/uzWUECygtNy4TQmjUNQ1DUZey8uLiSfHggtZayxmkx4LFhwWCRTQ2aVRpVFSgZUjcpoLS0pUKBb5UeYfQXlEtxeYeVfVMwXLHXNTyx8HExa7lVBVwlcednwb9zA4PDW/uI9z2Og8oIILS0jkfI6kh1spw29zptSRyLKCBckItNMggggggtLSxljLGWM02abNM0zTNNGmjTRpo00WItRC5mVIoUdT3KanT0NWo1mNyJSzFVvQoTfVEFqIGVUQpyS+YsS6CWwqSN55KXaQpnKCCMmIrTqUGm/c0yBjZJPO2ORlklip6jmrqRyrlgjlsRYixFqLS0j0UEEEFpBBiLfOSSSSS4nkY6pUZWm/gQQQQWlpaiMmMZBBHIxvK1lqGWE9iCCOSCOSCM4I9BHLBBBBBGclyLiT8Dw5NEeEQQWlpBBGb5IIIIIIIIII8BoeUlxcXFxJa2LD7kQMecEZsggggjmggnKCOaCC0tLS1EI2ykkuLi4kk3Ny0tLVlJJcXEvK0tLSCCCCCC0tI5Y8ZsbGxsnKGLCYsNIjKppDckZRywQQQRnGazgiCOSSSS4uLiSSTflgggjKUXIvLy5k+FJPqGxvJjLWxYQsItSzexVidiJ8GMoIIIygjNCzknmggtII5JJJLy4lm5BBBBBGckkjrgqxx8Qx8RUfEM+KFxaKcaS8VRPo284bNM0y0jkqxEug26hUdx+AkQQQQQQQQRyoggggjkkkuJJJJLi4uHUKWJckklxcXlw6x4qNYvZuOktRVSVUMdDK6WU11UvYwOKnaoWSfooII56q0iqtsVDYkkPkfJBBAkQQQQQRlGcZUuSS4uLi4kkkkuJJJLi8uFRUxYS98pHUx1lzLi9dzVRqjxah1svRrLsLHQsVFyNi1FiHhjoKsJM0DQMKadikj1LaXUqxG+hEiw++T5HyQJEEEcsc0EC2znluRcSz5iGWiwxYSEksmx4qQ8dDxx4zHiMuylm5DILTTFQJZQJCpLSw0zTNM0ylQLx5J8CrF7HUVEkJDH4CRAllHNGUZQRlBGUkk5QWkZQWlpCydaHijrqHLLCw0zRNFGmiw0zTLUbE5WstFSKkVJBBBBBBaWkemdcdBtsgVHfxER6BEEEEEEEEFpCJJLy43ILS0tLS0tINi4lm5azTNMsRaWlpAkR611JDqbIFSdPFRHqZJyggggggjPc3LS0tLSCCCCCCCCCPQz4bcDrySFT469ZHPBBBBBBBHgyXFxPiST4kjr7Zqn0CQvVz4EEeJI6iXlBBHgyTlHiOs65JER6CBemknOCCPRznBBHgySSR4c5OqBuc4/tEEEePJPLJOUEeHI2Q2W+HOUjqzS/9gQQR40eO6soILfSL03//xABAEAABAgMEBwYFAwIFBAMAAAAAAQIRITEDEDJxEiAiM0FRcjBAUGGBkQRCYIKhE1JwI2I0c5Kx8BRDY4CQsNH/2gAIAQEABj8C/wDu2KITb9QUKFPqinhNf/WSS61SpQ4kjCU/jeV0+wrfW6iGEmww/X1PGq9rVTGYk/jORQndsk1JqSJXVK6lChhMBx/jGalbpFNWV0ySFE16le2r4NX65rfQpfNbqEv47oSKk3akkKf/AA+V/nmnbTchiKKbT0QlFxsWXuSRqGM3gllb8aO1VtHLJORFLB5+kuw/z/i5U8tSb0OJJCSIYia+5tP0lP6VmieZtWildaKcBEbZRlVVJJZtNu3d0sQj8Q60VvytRRXIkG/tiJZw4xiLaOkkdIg20Y/MhaMVnmbDkX+K3OWSGKORCyYRtbXRQ3iKpsMe7JCVgvqYGJmT2nFYJ2c01UPtLO0ZJ3Es2Meug5EWcxFVEci8WyJPj1G23R8zZci/wBJxJxNCaFfAtpSFmkzaWGak7RpD9Vy5IYFdmbFh+CVkpu3HypmpF9pZ+5J7TZWz97pvVPQ3qm8cY3GJSqlVKqQ1l6Rgk4lnkKn9wv6blbMZartIvKSkEtPR5/Ubo+aGw9F+vqalbqd+/SskVV4qbX5UVyq1EokydoqmFzvUc5tli5myxqehiMalSpFdWbEJK5ps2iLmYY5E0VOxX/LGKIsIFnkLmgowmkYoO0HKkxsUjFIxbIij1gldI22w80Nl6L9YU7WmpiKp3ibkQm9DZaqmyiIY1JuXsV07dLP0Fa12knPsppEcyGFb4aqr/wCO5CzyHCxG3OzLFf7S3TyGt0lRPIVq7SIJFzm9RNPVDZd9ZUKFChTsaFO7fpWOLi7kVn3el1RF/cnYL0XIWWQ4UaIPzLHItchmYpZCuSTkWoskfCZVyZzNpI+bTZen1TUr4RoN3jvwbC2j7VfKCJrVukhQpfXsqXVu09HCsb01Y/2XIWWQ7IUaIPzLHItchmYpZD8x/SMzFSm0Oam01KRERzlbKPNDabHzabL0yX+DovciDrRy1ITKEkur2sXWjmkn2hBuk5eUDaY5PS/Emo5PIavlc3V+y5CzFyuQaPzLEtOkZ1CliWo7pG5i9QozpQslbJYcBjo6UY1GuVXNavqhtNj5tNl6ZfwUruPAgtV7SupQwkIDWIbVksDT2mqbTmLmkCdg1+RNj7M/pW/ubLmuNqxcbbFQxGSrcmer9l9megmQg0fmWI/pGdQ4sS2F6VG5i5noWfSWYzMs+osFSSzLKDtJHtjM/TVyovuhttRek2Xpkv8AA9mz1F8rq6lLq6lCl1SpW5iZXWbIJzKIRbsr5Dv1HqqopaMtIaTHKlBNHSauY6zdib+SaRNJzETzH/1HRReCkrZ3qTci6u1+29h6Dcj0Gj8yyHdI3qHFlmW56CZi5noWfSWY3qGdRYlh0lm7yQcnAtFVY6CRmacXI2MJzNtvq02XpHkvhVdehS6l+FTihUrfKBw+hIqLoe6iKnBaqgto+UeV9Cl1b6dkzO7JL35nxbf77k82FS0SSyLRuiUUdXV+y9omSjMrmj8yyF6RMxSzzLcTI+4XMTpQsshmY3qGdRZFh0llkl3xHSL1lh5tQtU0sEVQ04qjYw5kLRE9CT/fwapXtKrqUON8yRw1K+PKkYMb+RGMSQjLSzR8JqpKkREZZxU03q1PISJQlZqpB7Vavn2rOq52SX2mZ8WmS3WOSoURR8bKOyORqcKKYU9x8W/nV+y9gmSjOm5g/Msj0PU9BnUW2Q09RRvShZ5DcxvUN6iyLDIsskut+lR3UfDr5Fvko7rLGP7R70WaOgWek6UpJ4nW6piuoYVKLdQpfTwvh3JUbWBH4i2ajeTTRsm+vMtXcmiO5n6aLC04jVbPRWMDaiUVTSWozLtbPqutL35nxHSLmfDr5qUUcm1Q2UWPmUb7j4tbCHPV+y9g0s+m5g/Msj0PU9BOotMhouYozpLMTqE6hOos8ywyLHIQtulR3UfDZFqnko/qLLpLTqQssk8RpdW/CU1KFChw+gn+ciyVMz9Ruy5Bqry1G5drZ53Wl7+otegdmWC/3lDCN0mrU3Th6fpupq/be0aMyHjMx5Z5noeomR9w/IYLmKWfSWZ9x9x94zMsfUsekb6Frko/M+GH5KP6yx6R7fMssk8Rp9Htb5liiftE2VRvFSGonT2tn63Wt7uof/ljizX/AMiGEwiQbCDia/geiOnorq/YLc0aNyLUZmPLPM9D1G5C5j+kYLndZ9Iw9ReoXqGdRY+pY5DM0LT7i1zQsBR/UWHSWuZY9HiFDATat1U+jGt8jStEbGCIkSKQh5aqdOvO9rOajNBNtVqtzPW61mhVCCTINRjUjHaF+K2HKqQgO/oIuSjGrYrZtR0VVb16iiDthtNX7BbkGiZFqMzHjMxLm9IvUP6RguYpZ9Iw+4d1D+ob1llmpYdIz0H+pbljndadR8P0lo3gWPR4bQoYSmrUxKYlK/REBuQ5v7FJvanqb1pvUJKqivoVQxXUUwlEuncj21QbprGF2k1YORZHyKOtP0lc53I/qaLE/IrWspxW9ctRc7lyF1I+UBbmjT0QtRuY4b1CC5jOkd1D+kYLmKWXSNPUd1FpmfeWfUfD9JZr5NHep8TkWXUf85Fr1Hw2Rao1NpKlj0fwCiIosFWZUqVKkVcl1Cl2Ek0pdQhdW5mZW5b/ALdRRLl1PQW5o09ELUbmOEzGi5ln0juof0jRc7rLpGnqPzLUXrG9RYZFlkh/zkfEdIzqE/5wLbqPhsj4wsejxqpX6FRVmiqUQVG1JuIRj2NChS6qEdP8FVII80kVFMCe5u/yRbZmATYUm1U2eJBVMRJ6CiZGJB2o3pFuaNPRC0XkIKeozMdmWXSP6kHdI3MdmehZ5Dcxcx5aD+o+4sPUsulBP+cC3T+1ROsYuR8RmfDZHxKRghYdPjU4EiaFPoPRRUkpVpiQxGJTicSimEwIYUKJdUrrzMRJyRILMi2aiPEenFojlaiqpNrSKSyMfDiQjK5dRvSLcg3MXItcrvQXMZmOzLHpLXNB3SNzHZnohZ5CZjsy0LXItc0F6yx9SxX+1Bi5FtkovWWS5HxSHwx8UfD9P8AP0kXF2NCilChTVwoYUIqiGFBINQwJE4JqaKjvwJ5CZXrqM6RbkGZi5Fv03eg7MZmPzLHpLbNBchuY7M9ELM+4cWhbdJbeg5P7hmZY9Ixci0TMf1Fivkh8UnkfDHxOR8Nkv0DXVr3WqmJTEpjd7m8d7m8d7m8cY1MS98fBSblW6hQpqwup3RL11GJ/aLcg3MXItum5Mh4zMfmWGRb+h6Dcx+YnSgzMXqHlrkWvSW2Q/NBPJxY5FmuQ/wBS1zLBfIt8lLLyUtuk+G9fDalSpUqVKlSpUqVKlSuthQwoYUMCGBDAYDdmAwGA3ZuzdmAwGHUoYfyYfyYSl1TEYkKoVQqhwOBVCqFSpUr2lSpUqV17TWmRTUn3BDQ/TSMIx1K67Okd63szFyLbpuTIeNzH5lifEeh6CZjxnSNzHdRaFp0jsi26S19B3UWXqWS+SXWyFkWmQnUWnSfDZr4xUr2GMxoY0MaGNDEhiaYmlWlWnynA4XUKFCilFMKmBTApgUwKYFMCmFTCphKFChQoUOJxOJxOJ8xVxVTicTiVUxKY1Mam8U3im9U3pvTem9N6bwxmNCqDmrARe9IJZK6ram9N6b0c3TjAR361SKWiLqs6R3re3M9C16bk6R43MeWPqfEZCHqOLPpE6h+ZaD+kXItektR+YzNSzyGlqNzPQXqM2Hw/Uoni1SriH6ildficTicTicSqlXGJxicY3G8UxmMxIYkKtKtPlPlPlPlPlKNKNKNKNMLTC0wNMCG7Q3aG6Q3RujdG6N0blDcoblDcm6N0bk3JuTcm5Nybk3JujdKbtTApgUwuPmKuMTh2g9dLum0qn/cP+4SS0JRvmI5sUUxP9zE/3Ku9ycSqldVreSD725noWmVzektBMxxZZqW/SIet1nkfcWpaZD+kXItOktB+YnUWeQ30LTJT7hvm0fziNX+wsOpRJ31KlSpXUqSJLA2nFb69/oUKFCSE0KXSW7FO6ZpcCSmFpu2m6ablDcobo3ZgKfg4exVpVp8pwKIYTCYShxOJxKqVUqpVSqnEqpiUxKYzGYzGYjEVOBwOBwOBwOBwOBwOBwKoVQxIYjEYjEYjEYjF+DEnsPWKLLldLuVSpW+TXexun+xpOs3Igj2skpuzCUT3Fcuj7lWe45y6Mk56rF5oK3QRYmGBo6KCKRciC6MJ3JHhIVE4kTSdUSzlooKiLUi1ZkSKqIirQ0I7IqIslFRFqSJGzIVqcRWcFNDgNSOER6rQcscRo6XGIj9OaeQ5uniGrpYUhQsW6elOJUxGIqVKk7qFL5KUKFSpUrdwOBQpqTXuFb63YkMRiKmIlTWqcSKKpocDS7eqmJTGpjKnAohgQwGAwqUW6piMRUqVKlSpUqpVSqlVKqVUqpVSqlVKqVUqpxOJx7NWI1umvHkRjHs6a8jdM0k8jdM9jA32OHtdpKskIz/QbROZo+xG+AkapIc3mkBzeS6jF0qcCbkiY0MRU4nEo72MLjC4VWscQdZqbtTdm7N2hu0MLUQwNMLTC0c92jpJQwtNpGIQi32MTfY3n4N+f4n/AGP8V/sQd8VH1Is+IXQXzN+4/wAUp+p/1h/iDfm//Bvl9jer7G8d7GN3sYn+xV5VxVSqlSpiMZjMZjMZjMZiMRiMRiMRUqVK+A4lMZjMaFUOBwuoUKXU7KpUqVK92oUKGEwlOxc5eBFVndo8O18iCXopFskdMnatJ2qGJVKOG2Nnssq5TQsmbKG7QdCzSaxJNQqhiH7S1MSj89SupA2kjmSahotRNFaSJ3JZtdDSFaqzTWTUQySJvHJkab/iHI7lEVrrR/uYne5/U0p+ZoaUSamyqopaNtHIiN/cLC1ZE0f6S+ZHRs1TyJWbTA0o32OHscCpiMSmJxVx8xxvqYjEYzGYlKqcb6FChQwlO0lfxKnAwobs3SG7Q3aG7N2phcfMY1N6StSVohiQ4FCh8phabtDdG7MBhMJRTj2XEopRSilFMKmBxgU3am7UwKYFMBgMJhKFEOBwKoVQxIYkMaGNDeIbxDeIb1Deob5DfG9N4pjUqpxOJ8xRxRxR45jWunfMqVMRiMRUqVKlSpUgmqmr5vqRUhZp6k5kpKVMSDtoqOVOfYaXEi96p5EWWin/AE9vjSbXCWiKmlGDkuY5eCiuSii3/wBNpRvuIkWITtGE7VpO2/A1q2rtnyLV6PVdhRvlMS0VVGWycbkaoj0+VbtFtC2s+D2re9quhAxKVU4lDCYUKIUTtaFL69nNSSHPW5X1KHEqpjQoik7NDAp8xiMaHAocTiVK3bw3hjMZivoU/Bh/Bh/Bh/Bg/Bg/Bg/BgMBgMBgMBgMBgMJhKIUQ4X1MRiMZjUxqY1MamJTEpVSqle24e58vuVaYmmJpBioqmBSbV7vC7QbRDgTImk2CLxRVHIjWxhKYrIRchtIqZmkgiOSvEjdpLQWKTQSFFGoI3ley2bzFVKO2tSt7vJg6FmiQSJJjD5TGnsb0s4WzptmfF/qPc6DeJEiq1LRi8JpdpQkqj2eRDmcPQ+Hd+4+Y4iqyM9Wi3Vuot1TEYjiUMJhQ4FSvazJXRUnJOXYSv5FYm0w4obLkJRgLFEVRjUs9peJOYmkipEwOOJVbqIYShXtqFChQoU79UqVKlSpXXZndBzRW9s39SbiVm0wNEgiJLWVdVF53R0lTIw2j181IMZomUxUuUcMW5ynnf8O/nZ3ILqWn+Wpa9C3yQlZuX0GaNi+h8UtrZqyLeJBBqQgvEenlck/QXIbEXgWFsj2tRi8TEhiPmMCmFDEiE7Qm5VKEmkm3VJuK3UJJdXtpmyhNSRzXs5krpEzkSW7anmTZDI3i+oibLoclFq1YcUHacJirooLGKEUdEiiE2mFTCYDAYDAYEMKGFCiHC+pUqVKlfDEdyNphxQa5i9qxF5iTQxIYiLboxb7mJvveiJdTUTUcelzrkzFuW5ULHQSKsVUNpioIRjPUtI00IDpYkgsVJts/VSFm2yVfKZKyT/SaLWvXhJBEtGPiqRQdZJZydxW6KjsrkS5MzSGaRQkmpUrrVuqVJJ285GyTu0nyINknbTJXyJnI2VRSilTEpNqKfO3JTYtfdBEXRWHIgrFNnw+imFTCphKXcCqGJDEhiKnE4lDCLw7DicTicdWl9daL4QROI9zUgiqR48DStHLFeJ/st7dRwmVy3JmOuW9U/uH5CCIrUmgrF4Xxa5yWtaittFd7kCm26pU4DHp8srkUivEet06oRuaxEmNbGiFe9zU2Wm24gxCa3SOak+48lPLVxKUY4wuaSVFKXVMRtNRe90UwqYFMCmEoh8vuYmm8ab1DeGNSrj5jCpuzdIbppu2lE9rqlSpXtFGttEaqmFWZDmIsk1KFFKKcbpalCVipOzh6k0RPUgt2E4FRJQu8kEZZQliEtWth/wDt6GkrEfKikrGyT0NJwomVy3rct6x/cOglzUhFSbUu0jET1YLdAgIz1UopQVbSiygSWRpN1K61O4wTaXyP2oc1JS1IvNFnv3SCzQixYKTSKatTaaim01UKwNh6FIk07GimFTApgUwnD3Kt9zG03iG8MSnzGFxuzdIbppgb7FE9ipiUqpxOJRSl1UMSGIqVU4lFMJgQwp2lLqFCl7iM0XyNi3VczTfNV7VuZH9RtB23GJsoutNblg3SiOHJ8uut1SCasUQgKLn29TndJDCpOCZqTtE9D5lJMT1OXdpqbLfVSL3EGzyKw8k1IrJLuSd2ihC0SPmaVmsFJpLnrbbDZtFabFpE27NHHzGFxu1NyblDdNMDPYo32KmIxKVU4lFMKlDh7lWmJpiQxfg4lFMH5N2YEMLTh7XVKqV7ahhUocPcxIbxDGVcUcYPybtDC04FSpUqOK9tNxUoSamul2jKfMc3ko58JznqaKcjbtmIIlm7SumvYSKwIR7WTVKQzNq1aVc42bFPUlotyQm9e8818j9pFy+5BiRNpdTZT1IrNSDJqRVe7Svi1YGjap6mkxYZG0kuetJyk5mJpjaY0MX4KqfMYVMBgQwtKJ7XYjEpVe5UUopQ4e5jQ3hjX2KuKKYDAhRLqlVK9hQpqVKipEm1bq3VK3cChQoUvqYipVdTCphUmgl0eSi2r2rM/SYkL6wKr3ialFU2WNQxQyJqvc6dlNSU18iWyTukTINSKkbT2JwRCCSb3qd+yvoaL5KRZsqbSeve6oYkMZiU+Yo43f5N2hhacCpiUqvaUvqVK307Khuo+hsMVCiGH8mAg5IL20b63zqSeRWa9vTwKalOxiqkGbRN2pMoRfspyINSBos2nEXTXvc9XmnIhx5KRZsqbSeCUKalSpW6hQpdUr2GFTA4wE1ahtWrUJ25jcpgVSVgSsmkkRCpN6k3GI2maRsJDUmkTdIYShTs4KV8a2nELNDadHW2U0W8ykV5kXLAgmy3v8UpqwftISgvkRs9lTab3yupQpfUr2OFTAphJq1DatmobVuY1UwKps2CGzYtQk1EKmNSblK9hUr9H1ipBuyhNdaDEiRtNp12izacaT1ivgMU1YpIhae5wchGyl5eByapgUwk1ahtWrTatjGqmBVNmwNmxaSaiFTGpid9JTJJ2cyRNTZ2lKwTXgiRXkhG2/0oQakENJ6wIN2GeCRTWi1YEHSXvFFMKmBShN7UJ2yE7UqqmCJs2KGzZNJIiGIxqYlOPYU+kJkm3TJITW6RPV5nIiqwNiZtO7CLthv5IMb63aNntP8A9jStFivg0W90opgUwnAm9DatUJ2pxUlZxNmxQlZoSREMRjUxLfQpfW+ngtChQp4fS+SRJrdyumSvmsDZQmpNTZJrHsNlIJ+5SOJ3NbtJ6wIM2Gf7+ExaT7CimFTCVQnaNJ2pN8TipKyNmyQkxDgYjGpiXsqFCl9SupUr3umtQoUMJhKeISORP8kpk19EJSvmSOZWF1SUifYQY3SU0rbbdy4X6NntvNO1WK+Fx4k9TCqkrE2bJCTUQqYzEpVe411a6te60KXVuoU7CnZSKeGySBOZyvmp+3MlPMmt3MrDsYNSKmlbrBP2oaLGoiXaT3QNFmwz6Gr3GfbYjiUOBW+upW6TVUlZOJoiG082nnM2WFOy5KeWvTwGSa0ouJuh5ISlfImvZRdsMIMbPnfo2W040rRYr4jFKeB01a3U1KlFMBRL6atLqkokrNxOCG3aextqq+p8hsN9kNizJQQm9Sa3UKdpFnhW0sDYb6qbTtJSCSumpIn2Ww2Cc1Irtv5rfF6mi3YZ2UvoOhS+t1Cl1SZspfS6qFbsKHDVoUS6hs2TjDA2rRENpyqTRvqSRPRDZs1JNRDeKTeq928yfg/7T9ynK+Uuz0bNqqaVvtLyIIkEv0bLadzNJ6xXxOHc6FL63UMN1SpQpdUmpJI6tbqXYiblukl8mKcjaebTlUmjfVSSt9DZRVNmzQrAm9bqFCiGFCbUKXVUqVuoU8TkTU2UJrdz7SDUiojrfZTkaNm1ES+L19DRbss5eLRF7GhTWoUv4lDgVQxXYSSXTUrrVvpfRSl01JwKoSips2ZKCE3qTXUqhXuFCnhtdaRPtIrsM5qbDYr+5dTRsdp3M0nrFe0hrQ8EjcvY0163UKatdWuvQprSQkVJrqcL+BX6AkbSku4QY2XM0n7b9SL1nyIYW8u6R+g6FLpuJrdJCSalSupXuVPFpzJdw0bNqqppW6xX9pBqIiXxVYGhYzXmaTlivc4XQ8FgLrV7WupRTkTehNVUocCRJt1Svdp30ur4rI2lKdxg1IqaVuuinI0bNqJqbSxXkcm8u4+fiVeypdNSbjmSahwKlLqk171JOwr4nOfc4v2Gmw2fPUi5YIaFj7kXLFe4x4+Ew169pTVr3amtS+vjMjaWHdJJBvNSMNN3NdXm7kbSy5dxiRXwqPh9PH6E5ku5wY2JpWu27kQSSamk9YGjZSTmRXuMVIrrR+l6le9177InLusGtVVNK3/0mixqImrBu04i9e2gl8yK68PrCt9e+SJzJd0kaVrsNIWbYasXKaNnst75Dx6l1fDKXV77In3eMNFvNSSRdzXVmaNnNSL1j3mN8fHK+HV8Bn3eDG+ppWm27W2l9CCbLe+Quh4tW6mpNxzKJ4TTwGfeINSKmlbexBqQTViqmjZe5Fyx+kK6lCalTCcEKlLq/UMEI2myhBjdbmvImsE5fRldaa3UQqcShUqU+pI0TmSSK89aLlgaNlJOZFfo2apdhOBW+t1PoyXe9lCL9pdeCbTiLl+kK/VsEQjaexBqQ1ouWBos2Wk/49i+SEGpr6NnNSL175HsofwvGiEkiuvtKQSTezn9E//EACoQAAMAAAYCAQQCAwEBAAAAAAABERAhMUFRYSBxgTCRobHB8EDR8eFQ/9oACAEBAAE/If8A48+jPGYTwhCEIT/CnnPGYz6kITxmEITCEITGYQhCEwhCYEEITxovoUpfoQngUa8iMFjG/J/ThPoBCEIQhPCE/wDgQn0J9GE/w5jCEwmM/wAOeMIQhCEIQhCEIQmJCfUpSlKUpS+cIZFWKyy2GGL50vnCeQIQhMSEJ4wn04T/AOLPown1oTynjMYT6cIQmEIQhCEITEhCEIQnmvGEJ4CiEIT6dwMNjDDf1oTyBCEJ4hMQqMiE84T6cIQn/wAKEJ/lzxmM/wAKEIQhCYwhCEIQhCYQn0aUpfCEITCeFKXwmMJ4QhCEIQhCEIQhPrAFMiIn+NCE/wASYz6EITCEIT6cJjMIQmEIQhCEITCE/wACEJ4QhCYQnjCEITBCeMxzITxdrBj8YTxhPMiEITwhP84ACf5cIQn0ZjMVjCEIQhCYkITCEwhCEJhCeM+hCeEJ5QhCE8YTySwhCEJghCEITCExEhEZGRGJcGPGEIQn0UyEIQhMYQhCfSAE/wARLBCfWhCE8IT6UIQhCEwhMFhPAQmCEvGoQhCEJhBIhMITCeEJhCEJjCE+nCecIQmCEIQhMIQn+HGClxhMDwoTEhBjY3hPMyEIQhPCE/8AjwhCEIQhCEIQmMIQhCEITBeEITEghMyIfhIQhMCRPIEJjCEIQhCEIQhCfUnjCEEiEIQn1aUpSl8RZYuMEhYUuEIiIywbGxsfm/MIQhPOEF/8lMIQngITCEIQhCEJhCE8oTCExWFwiJghMSYIQngIQhCEITwnhPOfQhBISEieMITwEITCEIQhGRkZGTEhCEJghMLjS+LXxEwuClL9GEEFEQv8+E+hCfShCEIQhBohCE/xUiCWCEIQhPGEJ4QmMIQhPCfRhBIgkJEIQhCE+nCEJ4wjK8BCEJjRjY353EpfKEJ5XBWZk/xZ/hpEJjPoTCEITwEIQhCfUhCEEhIgkQhCEIQmJCEITBCEIQhCEJ9RCEJCX04QhCEIT6cJiTClxuBhilxpfCEwhMEMil8s8Sf4if4cwn15hCEIQhCEIQhCE8ITGEIQSEhIhCEJhPpwhCE/wkhC8FhCEJ4CEJ5zxhCEITFlKNjDwKXyhMYQmN8IQmEeJCEwILBCPxhP82EJ5z6cIQaJgnkCEITGEIJCQkJCQkJEIQhCEJiQhPKEIQhCE+ohC8ELyvlCYkIQhCEIQhMWMbGxsbL4whCExITwhPog0ITEgggjMKX/AOGkQhCf4EINE+hCEwQmCIJCQkJCQkJEJhCEJiQmJCEITzhCeMJ4CCEELwX0Z5GhMIQhCeFwUYYYeBfKE8KXGEIT6CSEIQhBBBBJhkQjxmCE/wA5YwhCE8rhS4IQsINDE+pCYIQhIQkJEwn0YQnkCEITxn0AEIQhMUXCEIQnjcFePXybGylKNjY2PGeAnnCYwQQQQjBCEwQmBBFCF4QmEITzJ9KYIT6684QhCEJ4JiELBoaGiE+ihYQmCEIQvqUr8QpfGEIQhCYZERMJgsIQhCCQkJEIQhCEITB45mZmNsosvyTzMhCeFwzIyxFKJBBBYEIQn0FkxhCYwhCYwhmZl+kvoTGEJ4ryn0IQhBISEiEIQg0MT6CEIQhCQkJE84T6RwhEZGREQhPKYTCEIQhCeAQS8ITEmDGylKXwIZH0cf0PQnWLaG8Z4CCRCCCEIQmKgvHcHBvCE+rPBpEIQnm/8JfQpSlLhcFgWEIQhCExJ4oQkLAQSEhL68JgxsbKUpX4hX1h4CCeNxKUvlPEIIIJ5VEEjQajLLwr9FISEkJCQgigikF4ZkNoYY2sKrCEGiEoStyEIQnhSlxhMIQhCYkwQhCEJghCEwhCE/wULAvGEJ5kQQhDCEiCFhBjGyiyiiyhMKlFlFDcYaGhrzzMzMjEmR4JgvJMQR1wR4TBGZ+Y1KUpSlKMUNhtjbG2NvxpfGYQSEEEUEUUFiMiofkK4Ug94Li9jQBvlFzhWXqnpD2GMQ1bYIQhCYwhCYLKJ4zCEIQhMEIQhCEIT6yYmJiZSlL4on0G6CExMQhYMYePgoJhGhXATgGyD4hsPDkqwixp40rKysuKExQyIiImFZQmFRISxCDL5CTZmZ4QiwUNcFltmZmR4kIQhH4BFFFBBISEhQqKXwaoSh4MDGwwB8sRH8C8C4WCRuJt0mSy2covkp+MJghMSEITEhCEITCEIQhBGCEIj2nYQHBCEIT6CExMTKXwpRMQQT8IRYkwTwJYNjwa8CiyjMTISBsUG8ITG4slwIIGgylwmFExMQiExUEgkMkNVgMtjZcYI9BesG2UgggqMiPpOaIywzKE4gigkIWCRMMiBlsMNg3ZTx4EC4hI2J48GkJj0Y17PbBMJhCeeRETyhCeNKUqMilL9Boa+mhfTomIJiYvJQZCQeAfhSiseCcCocHBlxKXwFwrKLgw6sCdEvBJCEISFgowy2Uo3hUeh6FFYgRWe2ClwQWKkaQ4NlMyPyeisBETG+CuGRUXwSxITBCFSO41HvmUd0IV1WFimcTPojGuQzUkENSZr7D1DLCYzGlwiIQhCYKHhSlKXyBSlMme42G5CEIQRghCfQnhMUIWN+mRFKXFLxSvo7FjYjELxdhsWvAiIwop0LDIcwHiPQ12LexXBQ2RRGZ+CQiggjMGMZPEIQhBIQkKicKeFLjfCEwTGEwzG9w5ZJTN3Q1YFzoiYWYnGTErFvRoe3NMY4xi3y9JoIbPRwohCEIQhPGEITA7G5Ij4xzIyMmNKVFxG/pAUv0kJEIJCxb8IQhPopiC8SQQQQQNBimo8OQTKjIWGQ2DUpCdCRiVFgJmRFwRCMNsXhXQSLYSIRwPqdIwdKLEV1EUVgowxcciogjErBmKleC45kYlhTMVI8CCC8Lbmg22huRYktcai0I7DlI3090xp8E6IiIWD3xGtUFNPwELRhMZ9GEwhCEIQg8A/F3GeDGy4UpR+CIILGUpcITBMWFE/oREEkkeYF4t+KEwuKFmLcb595MSkMCJhS4MPAojwZlPGkgjwNGZmXAYgjIyMjIysKKKEwhCihBImEEEVjEEYkVEG4G7lCXNmVJS7IKAhBjEZv4WdJshqxtZGKtxBYvk7EenHNOU7Vi+yDbZnBfceBCEIQhMJhCEIQhCEJgYqM2GrYpFmCopUUpRj8C4R4XQdQkxCEEbKJ4oT8MysrGQQSiaxpSlKXBBBUQNBoPAkksZMhmhlh+LM42wKiEMGjRgkLClwXwSIQhCMoohMITBBBA5hPEEFhQiYTAkJEwR8CbgQSiQghCDi1N0NgJeYuKG0FCmoLfGXLMvyMflbmjJUV2g9EhzJROZ01yEqDo3ex8i418ncOwdzO5lcsr+hBUegvlFInhMYQhMIQg3bDJqN8KyyiixuNxt4kKG6Mhh90WEoIJYGZjCCFhCYjDEwTYzGYhLEhPClGxhmCwbeEAmx4BqjDwLEwmKWBY0QKCYiEwhCYUoqLCYITCojHorMzMmMKLEEhOCDQ14ReNIZCEiGQ50RfYz74QaamLaD0As5GSNPNWDUDY5kKGhITVaOIK9TZDSkRwdBSl8MiLkneMIQmEIQnnCEIQhCEIQhMSYQnmay8Iw8GCKwSjvDkKRBoaITwRcVGSBg2MhIaNEwkIJ2WNxusLLLDYZYZeCsHAy4mysdQJpEjeCYmE2KiWBCeMxp+BRhcayvClMyMvwUkEIQhCfTRn0I4xvbA1BbQPiDdBumRIhbCGqW0DuqKa4YYuAS9hI2ITBEQjOaaoy4MjL/CmEIQhCEITCeEIQnhCEITxFlhll4TVioiBAg0zPCYkJhcLgorKY1+FKwV4UssPxcwwzBIlEqMhj8nJGKE3hkhCExYCYQTCMEIQqQyxfGP66AEeMvBoQhCYwhCEZRfh4IIJ4I854NXAoK8wEnAkE+BGI5PYhMIQhCeM85jPGEwTwoghS4ZcGQx+hs2IPczQn2CVbYDUaEsqZPIFcHQWLxEvgIegl0IIoJcEGh+TjDwLwb84p8FBPklFBBFIemNCY3CEIQi+hSlKzMjJiIReUJ5gT/NMOTNYEF4ILAv1IQhCEIQhCEIQhCYQz4LwvAZibKzPGCS4LbFBK0Y2Q+g04wIe4u5k3PkfYrkTstl8MsAajLwEVjRIkEgk8Aw2GxPAIKGxRZZZXi8GWCQvGMkEkEEwmEIzMaZGRkfmBZf0gZRRRRXkCEIQn/wAPjkacofZDdFITYmS4KI8F4QgSciTnA9xshqbFL4QhCEIQhPPIgn6bnQY0MMtyuML7HJFNhtRAXOKIE4gggqM4miBYBBY6YUpBhhsRk5E5E5k5HYX5esvxBISIQmORVgpSlLjPqvmTGEIQmD8DjASEf4MIQn059DgbFNGbMNGqLLhBCFjBGJCeFfJXLK+fEjJ5QhMJ4hCEIQhCEIQmE8JJIyxBI1GWGuCSrR+GRRRRT4LRKam3HycaJ2kOYfsCN/XQn/YP10m3F6R2yUL09g1iNJa5CDL2GrFKBWVsea2iWh+AhPpAmeGZCFFFfUYBCYtW53ijwQhPLIcHBtGRFjqoTC+opfoX/Ay4wVHtENo+DGgfAXwUJBXBXGJCEwT6VIKvOExIyMuM8J9ZoYgmLE9MbMDJLlhRQ06/Itht8GqL9myBxD0axqXLGuXAjJO5Db7FMeoZ4PwcjWaojgySxVja/mjV/BH5Hr/qKlNdujUURXVb5GV09QWqJHRcjGX5UQtvp2TgRiYX+K4wOIQnhCExHY1YlCgsrkT+YDDQ8IwkhcEhIo5HAijBBfrT60MpcFFIJeT3IwI+NSNOB8Bsti+Ci/MCEIQg3fB0F2Clqhc8E7Rryni5iQhCYTEhCEwhCYvAQhIQQQl1UFmzK3fgNP7lj+KewWv6DMYyDXXl/eGhe2o6r/HEjVX4ESuvNkJiyDxyOYIqiHiHqFyG8/YqSatBSjdNQ3OZE2SmYrBOoSaRZRf5FSt0ZoU/nsEITGEITwEIQjK+gAhCYQhCEITGE7wyKhhhsN2NsdGmJPAmISIZDQmAkVeRPvApS/4tILjXyUehVwZCSEglIPc7CJVwu7ArxnY2wQhCeExg0HxG4i7yaDsc1EaaE0/BEXj0ITBPGEJ9IerCocu8ItWeaJZtj+y8Axmv6VLUeWuQLmfZshp/BozV+IPTTM9WJLNEz0zeizM/ZejutGvJJdKiQixveJsv9g/+kj/2w39zFqjfsfOMOKcC2bo7/B+kXnt7GdgUz1VDGZ8euQ5UVVeQZUqur+Sem/IQuvo35XxKUpSlKUpfr5lZfBpsbYcux6HoPqMx4KEQgyII0FGccg7haaf+LSjohYXCEJjkKCa5ExYfOE6I4IYycHoJDIjy5CEIQhCBs2G7YM7DTASegJG9JancJo3ITyJ4TydCYIQiIiEIQhMZgRqCVkLQblV5hkHumxH6UIv7MEhW9Sao/gMcI9GsfdG7f9xBVsVQ3wRQyjNbsrLPP2aj/wAH4sGIfgBw12GE94j5wyRjFhgmcDKtSzZfAzUlSlEqWDehbDGLF9lvjFqkI1RiMQpsthmIVSZguMNp0+SBT5KPtMCZam8QWgawINDX04QyMvLPwjK8FBCEJ4ZEQ0iYmnyPkOwe4J1IYwMumFMQvBKUv04TB0IwhCYZcEEcntgnhRMIoIrEGo2DTDHRkjILhFzCrYrthvYY22aOgbLbBCEeDtgHsDZtoU0LSb5uEvg5qi+44X0EQhCE82kdcNmqrpH5eBwfVUesjUh8jbljYZfhDCoZ0tE2dMrJ4ykkUFcIe4oxLASwK4tOyQn8BxRdHRLcDd0NmMJ6exiLOhqvr+RJ7Ra850roRpaqM/sjxfTPyw1Azu6MZ5c80wnxOZPRizNWaS1MqKrlpoL63EdXRLwZifTv0GjcQ3IEgsCaoancLkOwZNSRK/IlsSEVDLFITgSQQQhmZmZmQhP8yeKoiupJBPPgKiIjChkVEcDJIkNWMhEQhMEEjZsN+wYukScFPqQhCEIWWVPV6GZbZtq3vgtjYxcWZkZCMYxJF1wzZk8KL0E15Exu43FQ1sEDak/lEWwWo2Q2Hg9PZn+H8i/JgB/sH5OH/HeENStklsCr31nA4E1GqKDVyZJz1UgyEF5DdBw8jYT60MkNSNw+YgkWE2G2AatjpFwCfwuTfAqEUEyKIyiyy8CCPghCeQJ9CMossssrgrgrgsr6qhPq0omF6CvKEvXg2o1wKi/SmMIT/ARV4Zs5FDdegNjBpLdDRsGjcUpmFW7lHwL20hs3GadCfk7BNCiqaQamWIN6YPaoLqHQNWioqo1V8Ny2ZBkncobLE4Gk2rOhvw/nA/IYQkwv+/gjAfILfb4HU9GbrH5kylWkbTj7IVMdn3LZJET0DLkvIb5PQyfVdeccFXB6Dj2IwOo6sCSBoQZdj4IyvLtEZGRkIQhCEIQmEJ5VlF8HUdR1HQdGBRX/AJyYn2XsT7xRPgZNRyT60+q7QiubFB62S4RnNBbiOjv2NeijeoWq2G/LL9F6GRt6REfhAaJNXSjNfuB+WhyBYb20aOD9ieBm3RshCFrgBMz2aB4NhP3zfo/RgP8AZPzIuvlJmb1/yfuYJ+EPkh56RkHVD33IbK7Dwbxwz+lCU5BVszDVefRo6ZEWwUKXY/g3vcsn9SlKUrMysE/+BCEIQhCEIQjM+SvkorH9D0H1H0GLb/NuFLg9BdDoKjbjnOE+nCEIQhPKBdPYmOuY2MTnBvF4tncjrHYPvHxMTvR8JVM9jm344uUooqoMWkfQjKAP1jWZgw6qKJ8+RVlPThuD8Uf+mNGX5CBTsH5wNRwNA8Gx/R6Hz+mbcF++fjj9X847H+wzR9h56n7wH7A33kMQ8Kx9T0KJuo1+Qe+2Z/aJ7AlqIGUg6WQmu2oZV3Dfwb6PQ/8A5FRTLsQUpcaUpS+VKX6bbkaikT/GpTIiPYj+sqwWXwUQhCeEw+mCy8K2trQxofQaXVHDDXuPtGuyL2QfSMVt2ZspszsCFTg5BMM06zFOgnsEMzNASVEUJm3Nxk0ETFGOytRTP6DVBmBoOrYI0fsjOhnGikJAjKvLg/UvSjFFq2zwniM6tSf9Gv8AI9A9PInsLndTVP61xifvn5Y/CfvCW9wb8Q2X3MpXJ+makNmdsa+0fmh78hm5yNuKdazV5ZZw07OLd8iOvVBRdlPsP06D/wAKYT/BmHwwaY0Da7o3COw+wneBm4ewhqNe4Y6MirPBDX+gbdM7OFO0S0Ns+8lqvuORpfJmzNirkdGXYS6Kyl/zbjS+MwUUJMTZSC8ke2LNOPCrFQolbEkt2ZKHPUNQVyNgSDfWM2+UZoTaFuInDkaO4jq2xq2I7BHAhCYM1Y8QuZn9UWYtPDhrn9/o9SR/g0vb/Z/Q9GNyZWP43KkKknNcnk8O2SzZa4D0WDY0nf8AifymgNRf+xsarqZl9fyfkmQH7Z+WMp/x0fmxsjpDz3BZFkJqAzl/KH5oz+2fuGsGdg2b2/0Pkcv+xsnp+h02zKnsubkQfRkDFVYpGpPPNH9jTpPjIJHo19Klxv8AiZj4DT7osU61dkEDR7HQQfMgasbx8IhybEMm9Gu5XTMtnhg3EfsSsKaN+6w4l6ivYjdpfImaf56eU8cysrkrKy+d8qUV2YfIzDusl/LHJtWxyTSSUiFyqWcQ1Iy0TNt8GltasKuKj8HR16BBx4KJEJgelEmYwo+wjUNev9AjVw32Vhre2ZnybiUFn1zQ0vXWD4srCU1zYL0WBaD+G/0fzmjhmn9zI/FH6GflCE/IZq+5kQ6/oZuth8ovPQzILfdM7CY/5M/KDfdn7g33o2aGxd/wZkF9hjzqf2Pkcnoun6EaKqR5+JE81CqupRzNf/QNMYhqG2zQ+IUCW416sy2XpHqUwl6MxTRNGRnGL/NWEIQhCEMyspekeiPhgfA+B8MF+qjkSfJeRzcO4ykOW1HbgM71OIRVEPI9WbspcjIVpcjWR/gyUXFLYVV3xywLwJD5m1DyQwmmEJmZvg/QjWP6fRlHKs0KFnWvwZs/tjuiWtoKkgyaNKB1POFg2bBaHL+sjVxE09D/AEavQZm6bPzsI/KZ+6Msyeg9VwH+ctMWfreo19bM/VgVc/uansa7sa3r+xo3v+DIvkci+g+Z/WZk5n6xvtT8ePkcg3/yhpfGOzI7iatNFmoesrNOaJwEn4F9E9DWCvB4UPUJbp/klKUpSlKUpSlKXwyMjL6FKUpSlKUuPwOHCRpNH8kTMWc37GevGjInqkzJopiNqsiNGXPCDyU1ZqNBqgmZ8wmo/JQjWE/s4Mp5XApcQyEuGW1wIJ42XI7T8JkWV85jNpsMTc/9TVwX+6NT7LnqZ+hvDPzj80aPsag/FlzoaDf7mD/oD/hM/wAmM26g/Ln4YfP1fs/M/QyqHN0qNXcL+T+84PwRp+ooiea5jfE//JhCEIQniFFFllllF8F8HUdBXB8HoLwJ4J4J4Jwuo6sQkkjz7/iXC4XClKUpcKXwpf8ABuPcFDVBthHuymxTIShNlBIQWHbo8CyCKNkPJYGggtyClPcEfyBYSZwyp6H5Y/TDkGJtM19dGhMQVXpC+xpNBrWBTr+ssQNkb0/YHqeo1Rhn5B+cNP2NcfhcP+8NPZg+v6Q99M/bw9Sr7B13Y1o0Nyv7MjASKCXqDN8/7Mnpf6PwZqOo2UHzuU/ZSlKUvjfpUuJejPgz4J0QhERGREREEfQYQiwNNBobM2QG9XDRi7EZ/DPgLcRfGlKUpSlKUpfKlKUpSlKUpSlKUpSlKUpfGlKUpSlKUpSlKXCnwQgtLhNCE1m0DUwUgjSXATLI9hlIJRHBmm3wN2wkRMNpD3fkWzPA6TXyhqLh63JAmutnwXEGgzHZeVfJFatmWmMkgHHBsNGUcFKrvg3oVsLVmg1LA2X+tD94ZyrGKnpj5I09A/IM3vn4TNb2fjj9I/YGnuwf8JH4Y/OYy/Amk4Q/MGd3Aa3+szIwpE/3kLHxGZupv2b/AF/B+HPuUEEnqMn9GpfC+F+hmZmZRYgihZXJfPh4IIIieNH1PVnoeo3GzL2QztuyRqsG3ZC5qFLSRNuSZEln4YUpS40pSlKXxpSlKUpSlLgpSlKUpSlKUpSlKUpSlKUpSlKUuClLgpSlJvCCJMfAR/TWfk4Go/fNR+BGqP0hjFRol0aor5NmF2rZ2hwsMaKKapGgSETUeNm1HTmYdS42MpTZ0XyCuMh2m/CtEqHke4JBDZPU1LISyPsMyvoa+8fuHoakbEUUn6j94egsrCLJ/tB8voyt6Yf80PPlwjX9BfiGr2H5WD/iI/Gn5LGOl6CX1h6Ohn9o1Hb9jiHCf6yFyv7zN7hj+A0HUfO6/sTz1Zvkaf2alKUpSlKXBKlY0mEEmMQREIQhCEIIIsaUjDY8KrlFY9Fl4KUpcLhf/mUpSlKUuClKXwpcKUpS+Apd/ZkiEj2iI9R8QRt5XV/uNlNt1mRajbUat0NPI4cfAhqkjJeaRuelEGk9D6zFsiPZi1SMTYUVFQXpvVj5XRkEyxuwhSmVvot9Bpfo/ax6GpYEqm9/g/aHrhvzjV/tkOpvWZD53TAMv5pk943+p+KNXsHnvwfV9Iag/LY9R0nUbI9H6xn6XM3sGsNYy5Gj7fszdbj/ABoJ9t+zK/p+yId/yP8A3clM8LhSlKXAmW4kCfg9D0PQvgvE+07zvO87TsO47DuK5MxIhCDQ0MY/qUuLRbjU5BTYRzhrK/EUpS+ApSlL4X/5NxRPpgJdJQEoI2hf/aVnhsuUWfXXCy+5BSnu+x2vsLliTtPkTqvyGqVOA8y+0Z6bSugoOa2bHut9FFq8pyaiWZzNHeqXv58zGbNI437NbvyMmvT1NolBStIflMehqRsJ/TwfuDwX5Zlf+mRm3mjG+6fhITzo5Qflj8PhT89i0avp+jMX8wfqmb3obK6Rm6FHmvR1nQ1I/dMf1HJ9gMnKX6C/Yfszv+2oh26nchV/R1LMFKZnQVwUUexOyHyVFxKUuMK8BBISEhIXhBoaGGGIQyMioj6HeyuiVG5kQegUmtlFXlKMjNCcrkovNF5o7BNgvg6DoE/+QgAAC4lKUpSlKUpSlKUpSlKUpSlKLMWyi3Oj6R7+0Ju/EfdH3L6/eZP9x/a8I6/ZP+Qdq+2A7xb3eMwRmFOeaqgvE7GVowYErkScpDKyuhYGadwgFAwK2zJtHR7SnlTcUI7iTkPpWUCbgf5R6GpYP6/R+0PGt+M/WHaR+thTg/LYXnK/IY8n9jo1o/Jn6B+mfFqZ0dgnlcINegPX/ap8k/QaJ5N/sB13kfWP9md/X8jlBzKn5T9+GQs7juO4rkrMyMjI/Gl8gXFCwLzaGhjXoa6I7I7J5PYroro9B6DoR0D4PCXoOk6fBaPGlxpfO4UpfC40q5Re8czPxpSlKUpSlL4ClKUpSlKUpTMycjNLvg2Noacj5ieST0ZexWFfIr5GYr4K+PyMTS1VEgQh0m0JYquyRIT+yLEdbWeQk/4Bp0OkNuYNn8C10tpNJOPJujKE3kg8/Nh68+DdH7h6GpGwlZ/WR+8PGB+IGyRoEBh1PfA2T2DMPN1ho++Mdof2yM3yo2dD89D1PSNAM6PYXwhmbrc1P9ZjT+7kZeUjnTwjH/qNT5Rh1RbP+TT8uZP6GeOWHx4ZEfT+y+CwQhCwL6I2G42K8yiO07zvO87ztO07vCiyyxPCV6M1A7xSpqYtuNWrIbmns7DQGJ/U0Dvsb/0CX+w/9uUkkKg3/oh+X74xqweWbpcKUlDNlCCRl+jPH5I5K2Ti09jpI4bNVmNL1YOY6DqEFWBKaB9S3gKblclg8FgTzExvqYsLlML+AtDPB/sDTyvGH7hjVhTcX+hPzj1w344/AGdY0BJ6ol6GjL6Z+UNR3/ZnT3+5q+5kJlBqwzv7YB+ajMNqvk5D1Zn6S1B1Pb9jfHcyJ5Y0nQ09D9mn5Jr60z9rfoT+zkSyRXBXBfBZRCGRli0dJ0nUTwehejMzEmJuRdiLkiIiISQhC82xtcD6DF8o+UfhsJPkkkECOB6D0HqPcvkos9xYYEa1+8f9wSsvyDNS/cg9P3GpP2F/ZnMfczbxu4X/ANH9jE3/AGLu+4rdNTyGvQ2Rfcarb9x8EdELd/Ib/wDWJY2YVBJu/wDeN/8AUct/uIb/AHCX+wQv9hn2HqP7XAvfjDPkvk7DsO/xyWr7iPlkKwoI2XQynKGyErhRNXgQ3UJ6SZ7Rv2Eiz+wzPFoXJsZuI1C1ELBLBjxCYuS8pAysDLciRdZsfMauDUJF9F4Y9TSPxh+APyJrR+JPzkNPSwz0FP8AZouv2JcvkZR5PcZ23Qzdbn4Q/TNCHa7HHy+Tn9wzdCD/AIWFJo3b/jDGvS4aLl/0fhCRXL/oQbIesSYIIJJJwySSTh9z3L5L5K5I8F6FOBNcCa4EwgTCaE151FwPxIHyD5x852DXk9z3PY9htyNuRtyNTVEU9EOw7i+ScicsDTOh9Ci/bjEvQEdA7MG6x0rEae4lgU/Hsri/5h/zMWh877Hd+x2fsf3In/AnMVdxDYdXg9a5RH/YJP8AtFzntMN8I/8ABL/8D/heGFncO0dg753BHXFP/GCm/wDBln2sKokJr58Ey3K+XjMNRPYegsRYoYWCEJrBKcXqS4z2Fz/sdn7EORYnQZwym5ExzM6w9DULQdaW4/NGrDb7Yaj6YUtj8EfloyeoLPYJXjQdP2fhMyJgWuDf3hn60ND0jQvY/OjZBbI6Q2R1Piy1hbjvRtdM1/DmRu/4n4UGzP8ApBvjJPtEJiQhPGsooosssssoosTlliYTjRBBMT8Gxhlh9B9B9SOCeyOyOx+x8z5k9nuEd2XDY10ppkOxK1Ue7Pdnuy+S+SucLfBrj7y/+z+9Pb7yhrChKJLJKD+lHW+x/wAI/wCKf8A/5B2/Yd+Inq+p26LGy84OudM5zfEjjiGQDqHXOr4iCf0o/rRT/wAHYHy/GCObAnwQ5EC7iVaxGSYtV9lEEqPG4N+D2HkxMSpjCCV+AjJzbfY9PxG/2CGvLHZSmgKO29BU8eIbkZ5b32yCvzDxWeRqY9MCEg3DTdsYe/Eb7Q/Kg2aYdTyhmV6MvrYF71g+VyP3Sxhq9pPA9fQ5kemZyPfYH+/M0dj8dDfbCrqFJv8AWYmT6oI4hqgTmcP0TPOEMrzy/wBSQSSo0E3dDVZjCMagpoOHdQ3mmgGqpkDQR0Nlw7oZdndi0SkN1DIzNHQhGQhDISMhISEITExYhhsbwMbQ05HyD5h8oy9p1MeKkcsWWhvqN8IMcz0UXOMUtQgaShADSBna/At5guRLdFboLdK3PxE/WPgrxCYCIJkrRFbL7xP/ANx0sdOydH3H9zO/yJzVEd/BAV3iBhjxkej7Ht9h/WH94X/yX/yXz9o3b/aPl+0fN9p2/ad32nd9vgrh0z+lH9KL/wCD+kK/4P6QXEwJZUVoWYc0f5E7QzA/KEGPUQmdEqxxaDa5HzI4Q44XGEnIs9n9hahBaRgdkfq2h3hvyZt/sJm1fOAMi0lWIO8g9p0xuBczUU50WZlBMj5FaQbWmfJPkV9E9i8pVOicraUyFcJkR0bOCJnLBJ+a8hOLcsxtam3CI1FFSgiUpjFuQZil9GcE/RkAMiyOfjum4uWUyFLCJnkV7aqmg0efNTQoOqUYrky15Ci6leQ7J6roNjkyIzfMkyNo41oObHgNMsiC3sK3BV3b6h2om1oNjv7i/wDVHyfuawXajaxdSBN8IbQYDUlaF7xwwctaPQI2EBPDOoJbo3qC4vuJbPuPglgb7RtmNQuwTRUJlHIncRsZyjDYxDVGkUQewjzZmQRAhqHWOgdM6g3NoJLo3euZqMKrkOODcRBM/eYDaVkFrzObeUREQhCE6IzJuxJ0V8iR/vEv/ab8Oj9hJ1oW8e6Bu/5G4b7i3yQVuUNouHwDgTgx3Cj5h3DkyCZrK8I/+gX/AOom/wDUb/6iKlF0UCucpgTB7ieyeyOyn3F8nsHcM4QrdV7MZXghOizJHWdTOpnUdDOpnWdeCXCSQeMtRO5VlcFkmtCppsyHQtokL6J+BLbAXGJFbYqGGAWaElIi2FLNmLieGwNuoJcar/A/ZXB0dXISBNNbCVbMdtMbsG9HuJ/6CX/g5j7HZ9hT/oSQG7l9gf8A5w3mjnyZxuXUez94f/SVw+4//YwVnnyzGh5BE/8AkifFYkk1H3Ed7V6ZuBlCjJGW1Du6+wl42+46z5Dbg90FioRsh/U0TxfKFps6dVzgkkoP7Edz7j/vj/rzuPmJ+DYv/GGK0LOkZbTrHUIeC9pfmD/STXAVghPyFyM9x0s9GfMnYfcdoXPbEeBhWhp2HPJuKNjDYww8Bvsaclz2KucGiihtgYynt/gdFHtgy3zfeS/9HQvuT2fciJiGxIR2PUvAoQfA+Bn0JPlHoOkQwDE+Qnknk9h9x9h9hlB/R46E8CTgWEnqjOA7gXxE/CL6E3QukT4jcTpOkZlKBzLGEI0Oa3ZYv6CEcVTclAz7C6jkK0E79Jplw9yKq/I9QvQ/4UNqz4L1szXAiV+SnyJH+wgoNQ9DSmM7PwV4+kXJrWNrP75qnnmKUr5O0dheTF2ZNG0t2JUewWgL6G5GHcMTRG8IfrCpZZF5KUZeYaINz2vwrSc0q2I0anP8GTimyyFS8smDVgWQVoTWRzWgfGeM07qiAmHSg9moUL4D6EG0a2GjPZ8aZBR5Zq6P/QjiR8HWYK7/ALDqfY/sQ8BRe9cAnbFN5+4mb/kTtv3FvoLeKfcLeYQCMSf/AELv+4uF/fDIa4ouOLhE8CJcFWBMZl7Ke8jJjVCqzN3MNXIhuxp3H/ah90fJj6/sNWoM5/8ArHN+Zy/cL6q+TPupbRfwU0b7FtH7EPUj2mCW7HDCRlzIu/8AJL/YNOoeqcadXH2j7sQD9h9mN+WN3ux4V7hcLPYdAT/8h/Sj+9Cf+ct/rK/6Cn+sr/p8Fpu8XH97Ot9zq/c/7h/Yzv8AvP8Aon/bxX6xWKLSjShSiiGwBK1MiS94mXf9gkf+cciHQJXQ9zETdi5GTZdBINS+ofQXwK4lcSuJXEXTgWOQsERCxDfMZmvg1FeKa32GtSyzm64G2mxIzdByLmU4KpuRMfA+49Z94raZvIk/9BthOhM8DJswLINRkQp7sU3QgKPRCnM12SuTzFrRGBqXR4KbqpkIMnITDO4P4h5XNm3QuDi7NiD+Akbh+A19ErWWoaxeWagph6IF+dtlojSFSMVdNRJUtrVIzjsj4YqhiQhNNxfVX7US5kLn2U8txf8Aji32iIv+kQ2iOS/9Ql/6BK4J5R2HcQex7FFF4GXAk+MYL6PZED5EbLBXJm+RMIZI6CM1vHovZLky1brBzCzDzFv/AKPdh64Zy1HCnyP/AMAj2IN+Mrp8hf8AhC/qBuFemV+Jy69o4xp6NvTHzB7QcoS3nYHyktn3I7PC6NurvwPiX2H/AMYxniAN0MSF/Wj+9HH4XX+hn9DOD8jpnUxrOkej7Hcvsf1ouO2djCG7/aU/2j/9gv8A7if+wy8Ju4Vyz3Z8z5+BgjA6jo/Iun7i3yXOC/8Afwp/44X2HRJEF/GaFPaMjQlSTFY0+SPkj5IxJiTGDWXePrqPrgnJX0zOYvbkzNM7+4do0p8mUEmIbHGP0/mTqNGVCtIbx7wkJ7PguILQghS75GdmLVB3GIirIKv3lwTwOlMiEHGSI2L0TpPlG5pCz5s7x2MjpbS1Yva3r4GNAN2k/BAJHoPPV9kIEpQ/Y0pVVaDrNVUrQ1chDfZJMouiEhtS9lWGbZUmZHOtMuBmHREn+h0f8hK/9kuzSOsvMkQW9E8F8V8lcCuxM0BN2OdEStUMuoluxwOTsUB6WErkex74UKJN7CfAkkUomYkWbQeSWs3uIZwOORHf2DDI8BaTEmuaHy1cDT0fIPsD2wy5Ifo/MSnSczhQsxPlEWVGVRNg3Ohi/g9jHNiGf5Hoe5TDXbfg5mfBzIP/ALSB2HYdx3HYdnlBXUdBOI1jx6kdE9Codx2E5C7F5HYdhBBJI/c+Z8z5nzwvIWUPGrtO47BeU9p2zsl8j2HuIIJEcCuBOS2CVWg1oOitn2M4iIQaxEvA/VizRasca01R/Fg/5wh+sIQJgpftRyxohoovliWQ91qadoJI8sjK5MwpT3EavMaxdJd03Rs03IOicVp2DqWTdo/wcyJmZXwe7B6BX0XA40RMznWZ63Ps/EJuJptClJXhFCLrm/R+D5h7uSXloIVCpyzHZNR5CYNCew3yOPmFbyWU/wDZBXLGQJVdBJl6tJBvMlWp5kLVZ7PhCT6J/gTvR3ti21+zm9JHfP5QG0sho4J6g1rCwQ1PdSWgzjbobbn3YmYgmGsRSTEUzEEMmtBay+YzcstQ3f8ArG9WyjD1jGwVQ8yeaIyL8j5WqHNx72Gy0UTWzFs1sembXo0aJehqU3Lwzp80UvpbW5hKJ6UD+zW+S9hwzayeqEB9m5GiCq0zVfDO34LSOHhKz/iHR9h6/sduA753TvHaOwXmz2eCMSZRWCE83jCIhFyQRgixWFKUpS4LAuFTtlRMtXpmsIrVsoxqk8DYPBC8HJTSezMyT94esV8i/NfgWW1JQTJoiyp8qXq2cF5D6pcyoslmJFYtrHtmvg+aZIX3KP1iWQ0+Y32z86CNPQZj0h6Zs7o+4Y5z4JfU+KDcaRCSoMIpbpsQXaGX3zEtGpX5MgN8A4NPQaEGkz0NYBPJuigzXBMAiNg+SfQ7PLDMbsWYoGSWnZlQSy9BQ2N5EmZus2im2DqjZI7RvhW4lqz1jAjoM2g2OSxVqiI636IfyltMhLUb8FEiKkWVsSEhdBCWSzfQ4zdKI0T5Y6dZtiZooRVIKZOLRsYby8B0puoT6B5HI+TM8yHyEMjKwlZS/aN0vgzOfwBtgPSMaSCH6qYAE8QuiWSlqmwppYZ5fonHkkkkkkkkkkkgggiMsKU9j3Pf6f4UpSlKXwVwxNJP/wBAn/6jsYX1fc7/ALj/AK4mCSX/ADHJ/YS3CmwX3/cUCGEhBqZhaalHzHtjtl1mn9zr+46fvP72cDL1JN/IxnLMiRnyQcuEOMo5qHbiwbcjY48zszaJcNWkuDQF0J/JuYaM49SNbqefIiiMjPiBr+kKwr5B/tM+wMP2MbJ+kMR8zo1oT7wtWC+EYbRYE71cLM0avoQn3FdBWiPgeaN7OsmNlSsoZ3n8DcFswLbq8wZFxDWZ2w+CwbVF1htUXBVcExW0aZzfkVpGBE1ETpDI0DZ6DduN7nKG/JQz7OAI0z8EEnSIZFwSEUUOUhNrPbyEP4BSWQ7GPbCd0H2TLkSGYs63wJYUbwLhPwCuG4jIdwuBovP5eSw1M48zYVC2TR7zI1evkxjVj7jyNXZDTQtAyNKb5P4J/Qj0V9MXqKy4xnQy/wDqE7T7Ynf6ROBNK4j5O1ByL+TuHOENfxJav+Bcn8CTsxHfJ6P9zLp8zI6D1+ycK/Q/vDtHf+5yGiooq4PQvQm+BVsJcDgnBOIUtsh5KmpmVz1ijajH02ZUVIkxSYlSzfHgXGF3C88FuCiZ0TNkPVq6jUsj2FzKg4MVRfpRq0/Ib0SH/jBVWUtYLQpdNqdZm1rNEadS2QbM1MKRtCbI1qerNuq3ZQ+wjYR9hJp+kUX2fgmVoh7yZzJWJnKZw3kNEyZo9hmCE0ZWxC3LQTxuOdvM3uI0JO7FyHcMNoyyGpv1Qm11CoadCi/EQXX2Ey9RDCjN/QhivkewjbIfpHCnuxO2NqN8z5FhMJd2JbCXgQSiSFCD1KM3gLCrmMM3gHK11amuv87Mkyy+vPtiPdjmiWbEp+AQxGbVusSxbGzYLhMUWCWJBY43gjIvQzOOwWCXrgGiM0R4NGSAj0KsZ017ODuhnmL2QhCEwh1M/wCcJ/8ArE7T7InAm/8Ao6UHIoXur5OU+f7EQ3vgluxPc+RJ0d+2VdCnoHAgdKPSwyh5tzU0wBXC+5/az/onQP6UZf8ARj24vzOgcP2Cu34K3JfdlNxc2GN2d5PciZdsJ1HULZYXOFwvAPcypI0txoKcMNldUyOoweosxrESEIaDREZrSUUZYXk1ozHSvJcC6uu7RW55lnmPmwTgmJjwuZNS6M7kms9xnneehYD5PZ+s3Mx7NQ6oWxvZCYWnMNaSzFMeSNCeuB54OTuYNR1CSoZuIZtWPCWPQoTicpm7EHaXog5csceyKBp32hJ1GfofMbH9IlX+8NhPRC1jbHx/BI1oW2H6GTHMSEsFQ1iXcSMTZSK/0hGqbXGiFM7+w1yQN1IWE+D7qD1Pl/ljmfDgLClGSDtjwTwFiilGJU9AMU9Gnyh2jBGHoH2c+AQRc4CThGck+0a7HDZrozK1nonzI7xLe+TJp9zEnT75xL+DjUONA6S+Cm4uFP8AcUFd4rgX1h2V8ktSn/qMgR3f4Oz+TuDiT7k7Hwq+DqQW3/BbcZv9xfd9ztK5PYnk7jtwobxOg6iOD0LaN9hbX2DsnI0HMv5OUOd/hEN74Ku98n/WFtj1R8HpfBU31f74UBDzNhR6ITYS5HNRjRkNMVQ8xMuCYmJVqlCAi6sxaR37Y0WgwxhZhswhamTCL0aJGs0RYtxCmMNkCNQfL7H6Keas/TZ0cs7WbgmKymoJPYr8Gy9GzWhGU3hTdjcz+IooQLAMi9GsD4Gs2q9obP8ArMu8+lD+SFHtwNZPyTkGsJYrg6hKIEckHqWy4L1gvuJPgTiBIQhDJc+APiJ+TIDeWzLntGMs19I6xC9zLfQ+/KPuzs+7xsjMs2IIvg2GhkeCLwOUZcAxZ/aQ1GLhsaWPwFcTvfQOtXg0wpyXqPBWjQ04vcya/eOUIv8AoI7xPd+Drb5P+icP3M4D4lfBxpHcvsX3Fv8AYV1+8R92Xzjz5xt6cKSMFNmZ9PtFSX/ccrQd0/JzJ9jn+ATmF5fyS0+5nEk4E/B3r7HZG3X7x7CdnsdpHfFo4K2wa+xGEzcW+E+4VSVrIaxT4LQlaMOc2KMF8SOBVwxecwurMmjGuqYEf/IzH3CdhGlLUbDmAW6UREGikmLmeyCxLon+TVB/o1DVheE6XYe5sYkmcuJ7YN3fCYV9G4sxrmZGLBkVYtlCTYk/wiDF/G1MgtPgN8x7ZGJhFKdAzge8BYdIgUVyJiZOD3K0MLfyEi7EjIS7CrrAQyaKjVbfBk7dAyeU61Kpm/YtZmJ3oHbhRd6BcPr4FCyWxqz+Z4KQXi2RYQn4oahY5WQuWFwLSrJjmINlKRs5aCmCfzozOf0aMgnzhoLF0K+QIjIyKKuCPNijoZ6s6jrPk7lzp9jn+0TmxV3vkly9jgG9lfBxx8YGwf8ASM27Kwex7Hbg9RHBXB1FBODx9bC7hcjFwsQo7IqcEN0d2FOGii+QaakC+67YdZpXbH8SNcjmXpljEbPBXImKLFgry4YpNUJNsjyiGwOg2SC9JomjE06S9jNmymrZqMgln9kIUUWJxUJOBLwLdQuNGjoKLTFopS+WZQiggiglEgpEq2EEGMdlCy1Zl0RQSblmyTDNGCfgWJt6nQKCpC6JLsygrnY26XCKwkkbBgMoSzcET96IUIWI8myKWf6hXuL5UhhZmJ5Yb8AWBzBYSjwZIIMeUXEgq940wW4s7ejYiHrvbB6YzV4ClKUpmZmZnyTshkfBSiuSvlnzhCEwy5LyR24tPBY4Rn2Lcl9zkUjcrmE+cFHaZNhPROJfWRwWMr7luRaVvwaP9o3svbGvyDEyGWjvg3ZEtD2xae+SWmGz9MPifR/JAfJ+5qA30cmatXhukwzKKDhlELe1DKwdJHB6llFZcaKbouCcMbcGIrshdRMIoIIpUQMsS/QmJMVFBBIJML4Kytj3hJwI01Ma1yFdczQEIIrrhXTAi9waLQV1HosQ9saV2AhbhrfZ9ySJauS5DdDXH87F9GRsirHAmOFgN4mgWYWcQQysVGMSo1gMpRMnU4yb/MmfnKxTZ0bEY5d7C+npSlKUgkg9D0OouF2lc4HYe86MFlwL0jLuicQeojg9Rl3F9ztM0NvwaGfDvbP5aCVBLQvwbo+0Hul7P4RDb+CQ+H9D1P3B/wApHZsCqR2GiEIbsN7jG4bDWOsosvGohRRWGvIF8CDqQrezTGnoNEhIiGXBSlxmEIQmEIQhBMIIIoTC4lKXBLFELaJsZ6GcjaEIQkIIIJMEMkd0dsR+OiwkGPWN94aMOkP2RSHtsiC7q2QonBdn+FFcP1CgmEovG4QQ6dE88FriGExZsGRjiYnRspRkA5tkyCeCZQDZboaoqrgLeyWM5zwpS+QqK/AVcnsRhQReFXPgFOCsLsKFeiZqL+DRz4R7Z/JQSNFgHfB2gNgfI9APg/hEcN+DUReoZ8m8bE4TbsStWJBF2JcDXkaj7DDLcb8jdjZ4T6JpJJJHgr8EkEgliXsTgekZ+M+nBMLDQnjSl8LghIax7YhqFPdNxkbLgpTcTWwsxIWOvBSG7FdlVfwDWuoi84KLPFU9xwZayv6ZiOojZEwU/ZSp+RiNAkQQWiF4XjB4jKcCGRhRj8QFkWMLIINljKMYtGWjIpROY1UQtvnNiMorHkkiMsKUuCSSMaiyi2LQMNH+2aOGpIvkQAtFTk5vibBx/OQ1WiGP0xwj0auT1L/k7GE/ZibsIlyYlasSBI2EsZLYycDXkajU7DtGWw2KK8YV9C/EReEfhVj/AF8JkZHx9Cop8GZlyVGfBGIopEJ40vjfHZBz1NVIRafeNScRnogFEejNBDNxkKFkX4NxroY3joSsCcsVolcse1j68AsQ5SAj36iBCe+54O3L8Qa6/jWDksEuRV4Fg8/WDZdzKYhsIYYviBleCVSKUoxi6BmW9rx7SOEx+Srk7sCceityLRfaFoPsm7RnWPk2VEZb+ZzA3Rgqc6cY/RHDDVQeuZ8ldWy3IuYJ4TdhcyEHMJCSI4PjC9ojkkNHA0boTyewYNxTcrwmCyi/AwTgiMsKZkIQgn4E4QlyhAslbkDLgr4GIyExpT0Ky9nyVF6wVu8EWCTEJ9OleNWIc4v2dBqDE83gMzYXSNHzY5p/sKmrSFLMcSYafsNMwtZfMz9AibLRkSztjSvbETEIcp8B79ugaaw6Ya/sv2/KE6UJFgkKMEELF4NjZPETLWbYw2XAbAeBQyMTcGxsoxKZnUG0EjISYZsazci032zQz4R7GdU/ImWkNr/Bu0cEOaYJPaIzpBwE1cHqmfJTkvgTic9hcghQriERASFcFnZMJdh1DbIK2BPIadjbgYtm42bszwjKw0WJhYUkiOCuMKuSBqep0HRgusRomhjZjw7CKVsJbPsf8UbvTsY5HwDVhZYYaGiGWGZWGCLjCsM8kHwZnz4Qn0WYTPAQwKCQU0U1gZp9warJX+o7thoiOdzcnyyf+2Zu33JsnyxDJO+tDhjhHIzUqfCMsy/yN2rV4KUWITgtv+BEFn4AQkSSS2WDZ/xCM0PFshVwIW5kolgkJBLxbGxDGOc9sFE8hMuxvIbGFkFoFmHgFgKZhslKMbjG8IJWMlEgTCsQBy72PQMf8JGyEaixq33h6p3yQ9C+MC8EkEkRkZFL0fYvaKh7DqI4RK4IDTlj64HeV3C5GOY95wciyiiysRFdT1FjvYi5wJXRhPPK0hJufe8F0DJbIaOBpI2TGPY5xfYWGPRCYkNEV0E7Y5EjYcKZwqRuENOBuOE4RwBtvSSLgh6F4YMuDPgnZlyZcGZnzghCE8KUpWUJRcEILIuCnpgbXm19zVRN7XZmfNmNAshqtRa0VOW+CCyic6im5uRvOKBTJOujKMjhF8AhBMJLcfokT/uIFpJcYSqTjdjp0/KxB3gQ6CVEMWG4JCwQ2UbmHXJDwE68JBhvM1FLkXQTzKKDIwLUILAvDMLYyiYxHGsx2TWQvAOuCysEkEEIQhOzLkvIjs9D1R7YXu8Ppgdx2GfJCixOJhMI9BDBZx4xBFwRcGXR8MCT0K4KbpHtBLmwo/3YkbKZt3wJ3kT9E7idhtNsBzDrs/Awj9+EfkBYlor0f7HNm7MgJ+lEJzHPAsJ54UIBaQq07ENNLyHGGmNBh8WEacDLMPgzJ3ghCExpSlxSbO7JiomUVEzXIvsJ3EAS5f2IRDsaNxNqkkuWapR1oaf8xOE76s5HWIa3DZW94CXEtEhIQTBD989WRq5Pq8XTlz7Ieu9wi0CXESyzNRsh2xcgSIWfoosxvg6E+xsomjMBimZjeG3mUo3kUugnmXMuFlYqEMBjMrpaJjZdzTeY7+ohQyLg+MPky5LyII4PQ+J7nsy4Pj4avCeBQQTcCfgTi7CTuJIlwF0EnwJ+Rp15vgzM4JEcM4Bn2E85Wf2Qq0b8CZo3yLgDtGgboPhO87NiRbCdaDvwDaBvWEzQ3tYx/wAIzX2kHAv7mQUD/wBXGSGz1LEu7KSXgLDJhiGjxrKBMwciNVGe+0PWmUt8MiLA2PFXypfKiD4KVHRGfIkJhcxFxT4BS2GGOQPie+ZFmOjnr3cWxVaDhDRe0Hsl+WNazZcFKJCQhBKHuA6ROV+AxkOuFux068C1YrMzp4AJh6NlfctcwMi/Y11KN/cSg7XfwZTKZFgZg2UuQ2UT0KJ5jeSMwQy8FKLBVIfGCxwTzKWHqBB0ymtj3PY+RT4Huj2I7PQ9SyszK8cTcCbgRSckdxHAXQnA7DsFzNiTZmIq6UJ9w9UbIZQF1mxXyxgT8JfInck97+BL2bEsUtqT0hVpRPwTu0PdY0oS0J4a5MzWx8GyPdjH4o/1TGbfIDHDW57P10msI9H5mngRcDfiMHsQ3F2OwSYReA9bmbcgg+IiuS5DIJgvDbDJ40vjUUhEXEzZOWfAkxJuJrZCopuJBYa4ZlP/AMFnqx1HVVE5Y8/87MpscIazd6+EcCFubKXGCCCQoLAvRBf09ELCyNlhZm9CvP7JDy+7kWEK3hrLQQ/sPeFsC+ewsilPY4zHKpV0r6wbsCxGdjcDFG9TYbKUYow9MQ5kDeWBqw8xmEwExsT/ANCizK/KZ6lncVmZGV4VdBPwJsMC4BLguo7DsO0S2MxNsE7ZIRkz3HaY0s6RLVRMJgU4Xob3yQ2RC4HI+Ym6MLbJCW9UbhGzU2QizYpvCjriXszQlehEJEQ9IfQ/0jDGg9mmJ6I1CfJVvmJ8QnwYb/wBmSBxAya0DYON2L9o1nvnQXuxLsQYMHHedp7Hsex7j7EsyoaQ2ilxuGRSlKR4JhS4RYQiwz8UsGd2QjRAu5d85eBkhC0GvuLhYUuMEhIQuQkOs2RdXX1Ys9FFKZK/G5jt+ibnOLwIWIei4S6FkQwFPRl0LTQu7E7roOht7HxPASlrFwm8ijY2NlKMXMbMTyL4IyBBV4seTohaN/dCpfl4wIoJBKJeBEmCD3OZkXcmcQ4jm4EzcTg1vOEglWpS1C5DNgOiU2glsnNh70cHPejBYvuZ7iLlijYXFBCq3NEYaK5rLgvfP5AF/BUaQ+AZ/sP0pR/JM34/Yl5E7Iy9eyAZNz+Ce8GTcR4DkEY0uRvkS2OqwG3JaH1Gj1Qz7CBIrtipiiiuT2PYYe6ktBspSlL4QhMKXGEJhMKUuLaWrGrRU5PsKeg5m/yMH2F7h4a5rjTUmEIQSEhmlfkDKZu6mFGiVbiLkvsUMLLuSPgGkLDS4FwhuD4JqjQVJRF2NMFDewyYa8RHJYNHhXBl+MBhvIbGxsuDZFzGE8ilywLnhNxiHIWNEnpjwZsh6Jn5s8KCCCK5BSS2Og4UXO4JvJwjkaEjVRbhs2VkNFK2g28lT2MtxPajRshOhr4NINRL7PBcMxM2ZpL4I3Itas1o2JC0CWA2/RDUnGtRORjLa4+52D3EcfdlrSB7wUyNl4GnJK4KkLghVoihe40Q0h+DwWeF9/F7KKPYZYgfhPClxmCYTBIUzJjRqG+hfNE7FbHs/iRpwZQhjTIeNwnihCrfJ9EQvZPREiLh6aSascy+lgTEiggguiGp7PsRkcI+ANoWgsURwFkHsRr6EE8wPkISIuQRBFuGssDZjjeQ2NlLg2WDZlLkJ5YSyLCbAgggjmyGZRRmJV0WUex8GZmUJhFFKdJ0CVbCc4K5Pc9yOcKeD1R7I98ECekHNxr3Y3Zm5FoGNxmvRYo34Ni0wNYPgi+hUrqLyEghbGXdDXkJ4G20G7dlidipluxDIjDTFxM2Qa1YjqzZCLYNM9xkIGgyyyyy/AKXErKXxesnZljMYQhCYwyWCsaUarA52cJnEi5ZmmcKMSDwDd4MUvlBIRX+qib1poKqr2RoUakEW7KIl+aduyOAkJgbj0Fn6OguvvhYNti+SPyFxuZHeDdkbAzF8hLJG2huFmUeCxjeYww2NjZcE8sFqJiYmZwtRnFyLmU0FqKCyCoXIsfRHMNAXUTcCfsIU+7Qk64JLjBacM9Rv0Vye7x7H2GqDR2PaRtUzQiZ1nsxRpMGRf7hnCMtFKBs0iHrXLqMVyTvBGLGBsNiisPkluQHhW0QuLCHdRrTNmFNgq2I9xV3o06I7SvIxjfkbGxhhhhl4yvwpS4ZnyVFZmQyKZ/QhksF8KNBntwa4jZmEOkaP8sDXBbbLBlul8khIQV3XbIjdZ6kU00GynqgqRTfGuNIISiQWWos82IS5LckWFpsoQn8hZ7DFHGbs5syq7vQeO2VyRlwYIbrKbDDFG8xvBvwQi5iEIbMueAnUNjYmWCcYtwnH0x5qmYJ1dosY7ELRFbIYvkwp5ZHB8R9vL9dGFtoLSKEs9Ro/kIejk2zfA1pXs2KhunFqhiVCQKCOMPtjWUXspBJBGFsWX0TEbmBjU1po2WiKNeyM92Q1ZLRDRaRDZ8sbi+IajDLLLLLFxnj8EZlyRwUZshUsGZCfRpcKUpUhjswK7mnKLlieb0KESSGWWzKVIZpfGCQkJDG4lSWrverI1XJ9Xgww2ro5K0dLGbvEELEZD9iMhaItNlFppu5vBd2cjc3FnFm5sh1mMYrJgZmDSlzExsilzG8L4o3EbiE8yiZkYLSFKJjbFFVCia4FDw/UrrCack8HphVzgpGexN7IbGwQc7ofYfENnQ98JzjAnd4Io0XhPXAz5PkqIxvfC3K5wZtAgcgP3NeawBbAvZFe7OQRGi0g3fI2bFdy9l8L7Y7LLLDDZfCnodmRCVosFbPbPkPQrEJhS+UMilLPAaoZTyM9FORtmdegaSs+Xgc4Ld4mL4XCEEiCCF+MicwSHQbNR+V6hUsW1NBYBBCEwXZTMKIzCy9lwaJxRq3tkcmX4De42eFmIWSn3G2RJZajTCkNlExMuQxcGzbwWCNzk3RublEx8xsuZqKUTGuQjRnVEzBqdheyojEgknFvCtuV84SiZiKUJpbFcYIJ2RGWCsrL2SM2UZlNhNFzBghq1gS2B1LZnuQho4Og2ltz5KiPoR4w0VzgpXhUXjA7MyEIp4NNWT7GK3OCMbjS4QhUUpB1RnuZED4nIx8cHQ4XLFNdCiRIUaoYzYUpfKEwSEKr9tkTf0BC1ISNkNoOi8DKii5K378N1Dbe7EhchIQhCz0EhRCwraIT0LXkvBEu7ECzfYQlzZbi0HNNiyIyR6r4LFTQaKyhn4VKUWDD0weht4LBG+HGG+CYnuWoo3cLhJ7DZNCig88WViXwpSNidgooSRGRS45EYGWLhBBFAoEjRYLwRydhOyK6Id6iNxk+i4e+CyilKZ4q3oihK1ZVHxGzMw5uJaKjbiFPdlEbsyRS+UJhSlwVsZ7sqWM+4y0tojbMxeDTFXyy4GG7LhS+cJgSoirvLhC1H/AXkFsjQd6FH2IXLhWxVl9cCQlwJCUwQsvZQWWCRTXJFn7BDgcZhMNc2JR1ktDTNzaRBVmSThsWs7GxYy4o3HiehsbYrY5Ebi1NhvIuZchtMHNCjExOMTG3wxqqJDSlKUpcIJ2J2LkJAkXlcSsvLH7josDPdk8czPki5E0iMNFtyrkSrDfJ8sPv5h0UpmRkMimZOz2JbHxLclSdx0TY26Q+Q6IuFLgkyYwhPJcKlhzG0txhsxnRE7Ylm4SRkSKPANn9OEFQj3HqSV8Ileo3ZCXtu8HxPZroOi6LtOTdjbbzzYkJc5C/AhZi6+4nBDXBCEy3IT2X3FwiwcZsWbr14O2ZjgjKpIs6yAXd6seS5Cwpo2x8/BCEbjGMY9MeMdzc2NsE8FGzGXC4lGUgfPwmKmEEiEl41FKzM+Soz2E5JDTdngq4RWRvbCrBBVxgpSlKV40uCyj2x6KUpmTxq5Jw0zNsc0RPLYuH3ka3SHyZjRoho61ZTMjE4saEwnhSlwyR0I2ZIfAbsYt0U1JDab7KUaoZreFL4TC4QgneDEtCcaj9MAUppKg4G2yiErFSPPsi4rGokJTtiXJoe9MKCTBLkpqX7Cz9DeyEIFrr14FlmxZsyZLDX0JVDgXN2RlVCzzHBsF68R+K0wYx4Pz3OTbBMbMuRS1YJ4JmjKUgzJiUUEpF4UpmQyKjPZGfKR2E9jqkd4WwOZkckDLxiLGeNLjMKXGrBRcLhCGWGeELBRmEwXNiOGxTskS1+0bTYarQadgzmUxYSUmCYQnhSlM8KZsyWrHxG7KNi06ghaqKaFClGiGzxpfCYXCCXA1nKQG6XyfOxEf+BQhKJRcIqQ2Zofgvc3ZNR42dCwgguhLD9n7OQRqIURfsJc3oO8kILHb1EmbLSwQ3FBL4Fg5oNpDd6IszIiHZm2PfJ6YmMeDwXhsJm+KYngmNkbiyY8NijeDCwJhfCo+DPovKHY2RsKaIWxYnaxCRoCRyLpKGvK+Br2z1SKbmZ8mWJTPwvhS40uMwzPkyMmGsz5FYj0CRatIidkrRBvydg+wzQl1fg11wTGYXCl8JhmTkhaIbbwaEroqJ3qFpEUoww3f0IaFwSol8jXqT6EmgcCK+zgQo34iiurgyQ+OF4G5BJbsXWayxvs+cEhZCVEj1hroJDQSojoIzFM3oO8kW9C0iO2IdehclFlmLPFWZ7sWSFg1dFq8B+TwMeD18F4bCN8ULBPMfB8mqwbY0ZRMeEMsM+D5SwHEitlD3CZuE2whL1r0LQV7MmiJ3v8Ag9ha4Q+QjwNFZmQmF8KXwvkzPkqxKz5EuhMIpFqZDIPuMMty2fIkLELwoTCl8JhCHomGeC2QtyfBO+ZSlGqGa3hfO4QTMSS7HashS0Qkl2NzUVIXpEF3XuyBS73Flh1ND2OCb6R8UkXBI9CUPZOTQQSLwJYW4Wm49Chb0RRH7FmOsloLP0WiYwQs1EJ7jZNQgpybQ1wYvDcYx+G2C8NhG+KFqbYMIehoEWPBSjIE8NlbIri2DFuxCUKRs2VNFez1L0ZuRX/6K90Q95mcQbdIbPfBRmR4kXjS+FxK/KrEuKTC5CUyMh7jUZZbsrBJiKKKMYzGjbwvl6IyIzeiLeHLrkNGio2epkhilGiGz+lcJyJvQkXZqIrQqJYdB9k7wuvahDIVsRR/UTllD9hLAbZqJCUEqLo9aiU9jc9irN4aiKai/Br6EmbHRb0ORfvhdkdI6QlssKaIebNMKNzMs6XrwH5oY/DY2wQsN8FqPXB64biwYpuah6jNcFE8iVoBL5Zk0+4yaQU9xbszPpF5M+zgDcZUyvCYk8KUuMwqxM/KrwVwTCcSii2KUlDUYYtlZBOIIooTGYUuGQ1M3jRUyFXohO9WJBOEao/sN2Qpq6MMUaIZbv6pfASSGBa7EEXgjmPvYjfwJNTRGSMwkJ8Fmojb+hbF25xhqJYJciV9CV00FkPYhRqU1wolRfg19CyKKehokP7sLsj8j8hfcxIPYZs9hhZFxhkSUwG89sGPw2HpghYb4bjweuKxbYbmg1Q2ZkeBivpGe4u5kdjqhlbMz5wnRME8biV4QyIwV4Twy8XrMxBFKZYUgYZfcbsrZBOIJRBBLGY3GEMVicsyxKZmW7LwhMxKEzJq4NWmZuGB4zVYNb8L9BBFKCYIXZBGhZJvoQo/4EEE6Eh0EjQRDdOCp/KMbrrFugkISNBLkl1LBsEKJclKLkfotFgS+hm74UWSiyzYss3qLl6jgS5DZ2Ni5wszM5s3hh4PFeBjxY9B6YLyeDwQsEIWC0Fxhmw1FMrZmfJl2fGEJjfClMyEMilwhPCrA8OjMmBGDLC4j7DLYrEilFiEljMbjI+BmI3ZC0QyxmTDoZsQUQqS3pW2Q61eBilGqGz8b9BUIyCZiVghKDHiRF/kiea7wLBZiyFmQ1sqez4Hl1nUS3YhCUFQlPYkOTMWZIWYshwJNiUPZaLlmol9ivo1w0E3Zq6xchZ5sbiFn7NMhjYlWPgo+QfYcfF47CN8GPFjHp5PB+C1Ebm4hPE8sDYeJWQn0KUzxpcYTwqwMs0ZkxIZYUuBpyMUV4QrAkQXgTGlwqwW9EU1ImrIWiG73KZkwalY7GSLwaas6orerKPEaI4Rs+pBBBITMUYILBEjtZ93FlTIVsSE+Bci/wDgHbZ1Ic9sj1aC6EuSFFyEjQe0gtFgfA3XhYWiU1wkVeg/iEqN7GnspmX4Cz9I1z2KausSns6GxZmg0QslR9WOOPN+TFix47jHoPxfluI4wWKNBqsTP//aAAwDAQACAAMAAAAQAd00lo8zz1AS3tKyoD4uLXtKn/rxEcA8mzleoPUX4XSM50+U4GV0v76y0sYl/wB8sUHP+tX3+4vTTtNJxMVOo5OFE0C0Z8x0MHlYGUwniQwwxVW9/wBxHfoFzrDILPkDRGTjbnE0yt1KwuARyYl7MbTlj783ZZYhCZt4cw+IMtZivPOTmk08gDhNXfDjhKRY8o9egG1gkEW6ARsMBbhDb4Lby88eAcnHagEFMbMvL6ozzgeSg6w5BevsvsU0KnrW/AhX8rt1v2lC5BYGD6fq3TfvGTAn0D9/RpKKNbk4WNLZHul44LX2kN3jbMMPHEIIEa0YnbyhbASF1nG3sd+8kABTkYyLx/n9vnIgiqqWRiOljoMqXsaC4/hRqZ0HNny5x/T+dYQ8GBYasaiLGQ9L/wBI01jC/OIGRdMOIBCPZojlhymdS0iChQllhVdMxsYW57+gtghG0LWN+67OzwXafOnQehoPzHbEARwK3iX/ADwtySL7v6QxPm3rTDedzoxugEeaQFPKigM8cnDj+kumEdHWZ97Mc1jiSqMNiABMnAU1eexvMduieotI/BF7pHNCT0+JKHmsN9azVhhCwH+AU6tyaTTkRR4zbVSnw4nxm8strTAmuzePS9jE2YXVdeHk6IH8rFtOpfoV7eZxq+au4chOvHJQ/f1b38+cgPtU92fWVpKSIbX1oMRPy8z8bK5oYQCW8fLNLj08LgQAMNvxofB/Yu0X4N4p4Hw9MX0WWmjZMfweHi8TQ7EO1J38YxJRakDZPuub4E85FCo+LGh3J5VNogYgAbGtVfT242CvX4lMMcR6QzzXOstorwd2QljCQuX6z+WV4VQiPfGGRmMEJt2l6k6J43egC7yb8pW367DvTGM58P6V8a5BfPeibxPE3jDgJRonDGvq6VRY0veGy5uphEYQGe1LnC3/AFuqVDVP7RaF6AvK5DlB+XIDtFz0D04apjafQk9mEsrcIcgnpfGcdUadKmnh2tmRlwb5jWQWKs2JtgAjtM0eR0sDruLjl61PUCErt0CpNU6gS2B+1FhvZOY03b0c19vhXTF5Xt6biH381+lG34hvBUKPKZeI5POl/AF20EB1VqHNEZaN/TN1pgfvQAdcX2Vee0nm6Zx/TrHIS9hhIOYnyA+Du82n6YTPOU61gAZ40TsTSizKw8tFgGXH6CTZ6hIqs6JfK2KO4dybXI/gCjrwqHHG2cKVsqXch3LsLHz+GMH9oGKN3WODf83ukm+TOzcKzdatiBkWVb2Z1c/GxGrjkcQCTL2v/eGO404Chx7PciiR9bj8Wmj2ELazHLGrBXZTKlyLdi4b/QrP8N+Jn9rWUe91lrNQNCyLgSm/amQ1z2nB8XIET97e72MpYxEXZmCd8q6VmbeS9w3HGl0l6kqysKvtTTcFYZXVqayVtqWD8b3CRvQ2wyL96/hlG2WBO5xLQfcu0vHBIxrsyhN02YbS2ASCEp1LPJpHMgx0MHnx1nh444QWitIhbNKGIw592KJivwRzrmZfASyzFcf3nyROkeEFlU7Oh2VYFEymlotljbyy1J94k75fY4twlRG7lxHpptPlqgInjtakjnnKm3oHW000MMU38sMfzDHGT4bZgCQMF7ChmhUkmY/ogStRtGXAYokW8o41NHYr9x5hnakD33s01ITtOZdgU3SjvZyQ+CeBAFcb/buiewlLAsM9888ijTzwhFiRCUoNo1Yhb6IaJKykFkSiOWrh05STInKomp5Ueys7uYMu7Wnyf+bWwqHTl1xxI9sCDs5+v74sjJujQWoUZb09anblH7rDDEMdIJ+J6ioVdCF7VvNXHfDxggH9vGPtiqvjQpW11RR/DV4Ag5dI2MPTr/8Ai3oZ/VG7eENLcbSl/uGL9RJAf3nK8NdMsCF0BvJ6kf8A7YIgVUmHUI5We/5wYyznW73fRXUrgQ368EunWPn0IyurwpCXMFjq+RQekSYY3J+ifOqSkB7iTlEg/Sws5qSk7CxyWaKY8hP3H1lNQxor0ZtUmGGGGnFMO1b8uu9DTxGsgTXsgXczUvWajLq7oCTcLGup8tTzjOGudQYd6Skus/L2zZ9Mn6M87HAglQU/sLzF/eM9fceL4V/C8TXOa75IaVm5+xuBBOOUrWGba6MfAbF5fnknpE4TVaDoq4AJHLwLa0UPTWHaTJXHOpQsmWy60LJ/jmxms/6/PSpUstrJY8j3YFe4qeP2WW2molBCPcLTTeQfgsHVub8H8SFctpvHnkdidz/5OIKZkJfwfnfgFXX8fD0xjAFE8hlQfMBD/wDGwiHyfAtXyl4V285mDf8AbD2AXI6IYSooYUoWem8wMYHPc0JBSwgCyU7UgeBphnQNZuE6GRf9q46drDVoDJGyoz5s+JwjzEqBnPS8J4FvkamuqCcfX7mC26wD70DRqeadDQkqu2UIXrV8KS5sOZiEb/tOMLwD41V1J35n446uKBCG4uAddsetOulkR3u289B1vKnWtfyda356MjGEWKOgkYteLmnxQ6r+GxbEj4brtzY3/ARzHxGNOMfwO989uTdaEluVRrModXLODcXtQpqneKVd2Cvwb5snL7Mm3Lfq4tbAb4BfJ9uiCcZeQxD/AAMjc39zrGPAzI60LeGvW0LgSewDgQgUMu4CfP8ADxghtMV/u/XvPYOtjhJoVn0u55IzuK/7g+fWKvdNwuIcQx0bjqdG4B09WnkE/fortNqYoxRe/lixy3w1sBlu3uSBIMpxE+77OFzFQ9RIb12RemoF+GY3/h3Gtofz3uNVoU2HXycBBsySebeQ/mI+BfyV+fzlGrh+BU6TF3/LnMZRGYkgMmvMl8vS0SJf/r5elHvF2VsEfIXNUT/MZKwKIJ6rTZuBA2PhpV4xhfrjzCsE1Tw10WBjga5uYBulR8BnF4+NRg/ClzE7JGegI8wQy28W68X7GvKt8AG/7NSXLSAIGyBvQnmu29BB5ok2Zci5okaTJHEBHhnG60I4PtiZrNJTuRpYZ+4VwLP8gwvaQzazlZ+K/wAtYK8/Rs30F7Q6CffesSbC7kCcsJUWaiC593Th0LMurA8czdRBVZ24huCF5eWaweaUFBmqnxIo0yg4bxzYVgzaWIFOWgPzriGr00Ts54FK9WQEkv2Fb9cCFCSbzwP8o/5VKpItQZIf9FCukJt6SvX27wUHZoo7g66l1NtgF+URzAy0SpSVTTBmYxQXaARweVarPIR6IggY1k+3o/gnjkOGFYxxyW6Dxu5LKuogoeQ21QkJyFLFDKKPjFESuqGJCYxlZ0nsozCyEVHtakJD/OcTgaNAn9keg1dkVWvqe3jH4Ksp3X7Ohd7c1hiNKU3UnV7/AJTz0WWqEG5nWI+zOJ2VzZhih619QaBe/oeAoz7vZyqXSEcbklT8Bp7lWj7RDJ9CwGe2m34Uu0l72Pq+UClchRXrVRYGZXDZbecHT5ztn612SYX396hsxhcmpp3gmWCUWpKNqdel6POzrs7UTwSHcNgbIHWRalsEF0YbCoLPHiznYuW5WoZlE3XQbnrcIjr4/wATrpgN/mJh0J+v1aZ7M7BfQ0t5V0bsn4ZX/wDL9nxeOx7MxnNlwt6Rl/JcOCUw/FBquRHOOasWSvdWZx+RC4ibe8qugEo90okLLVHxBDQtfECQo2ZZe2wC96vSb1OLzrI+7HWFprFXJlTQpjv5jI4QRyhWi0FleIeMpDyhIf7he5LTmAGTCDcf5JmFkAN0xdnrmMElfMGvcAl5ItsThCu4kb7ZlcJSsupS+YWKvkcLteF2n4zv5ht663fCatPYWX/V74PJyD9tT65/zmssQir9Od972hDTztSn8CXUMMcnRAjFQKrChSR11Z7MKxxp9kRADDkk61CT0gyRHjNdsXyqi0F9jeEsA9sT/LsYYs443jXCHYS9lgvxUzyudQ+1J0inTHWkFGTxrRzgic2gPEyc6B8XxWOUi4VdV6KmXxrjtG2ACcgfzLbVieRfKGMYEfLdsrXbdNvIKERAfFq9WGzomTCeB9RMPtHFLu0VXMWHio2++5oKVj3qLSyNLYuZ1lt3t3IHcrM9j8a9604XpjnEXvb43PPWW3yzuC+rjMNJypGHwWYN+fLAyMsaZtfhELQoPPDkzcGhbstYGYgOfHZehlPn9hGR6t1sJtsEGWDYGDwVl8HgFqLpAy89LRI7TNWNFn3b6mqSjM8EeyXHRf1qpbkZJ95F04zg45Cl3DBefs4oDYawIIvfhGVaAosW7s9IUnpDSOQYxlhQjKG5Gxs0W2Q8QzCSaqu3oYcYdu/KxanrhpTBQMRyXj6WP1RZX5MMdqiJKEklSmuCTpNXq99ZOavJMUPnJ9zTD9RA4/hTQn6Pms3nVCpn1jUXubAdptwB/wAjtxy9LBeza65aL8z2wCyCMyTjZRJg3sPmkFuYkXQG901y70N3ZBS6TveAyLLs7QH6Fd4Lg02qzpyoBsUOnYWfZWidSTHVgpl6z3zhl9FJtKwezajluwUeQLGj8ZnpD+yQZIzJSrguD5hz+iCqxklhyL50eUptvDRMlHMW+6dIIF5hyV+/Jeb6YJJRCYNWkjdtFg+s7rQrNo8pOaxOVpi6ElWOTzKRmsUak8+0ouYowcXGd8005da/9078+2eS65hWfDKhmy/q8mYGwLXmw98G9Fcq7J+j3U1FkKw0OD+/2484mISIkgoSIaUfTeZagJ1jE1htQyrgm94P5RwvRQgoFBAHKFCIggIO4EK137MXbWrlUD5Cww+59uFY0EmWFUglwYPU/iWem4ZHqLizf8i4T6wQT5e27NHmAA0sWOTE4u3kMVNQ+4t00JumGo5AtkkOJqbT441wfmZAlcOCa4KXUTDFiA408YBmSNCgw7rqw5SKcgZT3NhCenooGUNZ016SdZEe8Dc5MTcz58LuDheNA+Jw3AOEomjvjmiguDhzb9Ga4/jPz5DBt4062Fix8/Su6O8stQCzyqshJO90pOgOsOYlo3fI+PDkk8755+bhYENqWU8hi4KrPVeQ7IhVWk5/8eW5S+VUX6yY5f/EACkRAQEBAAEEAgEEAwADAQAAAAEAERAhMUFRIGFxobHB8DCBkUDR4fH/2gAIAQMBAT8Q4Kkkssssss+BEPw3gG3jq+FK1uWQ5Goggj4oIU+PX5WkOAEFkfEKlBYcbDbw223nra44tFh2nSPf4ZHIOPOFqC9mz7T8N/wbbbbbDDHARRBvB4bdLDgQIRCkOeQpxNfm8zEKUhCHJQiG2HksLCzjLOFmKyy4EsjhOcHG3Xk2GUnfj/HvyODgYZSu8xo4IjIhBBwBBEKQh8NfhmWWWcAggghCCyyyDnIILC6SkxiykxJ34EmXa22yyyIQ+PbbbYN6ysvG2/HYYIPgOcS4BycZUilx73drD2umCCCIcRDkIkSJOMssjjOAhwECyyzkyx42222WYxbbeCE6EzbLLI4CEKj8tt+W222228HAiHE54sjCEFk8keQDOS+bWOROPONbWWVLtW68bbbEQWvIlIcWEnxwnJhM1ZLLIOHExu3WFFOMhuKYX0s42223nG9szjedt4I8Dzb8E2WWTGvCQp85Uk4OOIZxhMyyyyzgEfJyMssbLOGWVgyvjZwsxTZvEhQwFtqwopwEKTFD4sLL2nhuQ7rltttt4GGLocMskiOXqjgyAsyOYp8baTJJjGLlkuS2xrajlnNBENvG22fFGPCyzxjY2uJSAcZDhQ4pnhlkKKAxejvaSzsyjvYtt4BZRPw22HiEsJE8BCDiNniIkLEGOsFj4TypMxiOJeZakxAHA2GBARkRGxsREhyrLIfBmbLl/wCHAKQ4IECy1ah2CwLeMIfNn3AmXuw9iZebLONGzsltlllnBMcRNtthiHGOwzxW6g4G3h8uzo4ZY5kicPEB4vws+rFiBAggwIYMDBbnBNmaptQogUZn6W/Vr1btW7V1gYhClIQmC0LFp7WniQBdgiXZu7EacSrw2Rrg0dzhmeWzUQ4hYWF4GGGxseEElsMYxqOKUs+8MJZvCtuPdjzQfzAgZeDKdp32tcAe49ljL4QyhsKJYe5Ae0FLLtJLcKw2FDtoXlkvPFiyOE4yJAIAttutkNhyHi18W3ey7uF4wyd+X3nXvBMZPyhO0E6RMwk4YWFhEI6e0vtAsPVhmZZBZZEhDhfFN2knEQPN0O8J5m5hrr8wemfCw80lqAQEKD5IaQ9pdsgJDvxBB4zvZd1tve8hgYCKT4tWKFFwWbDjLI7tPLpYWUAmr8XtXtSlp7x+52e5+0TF/bdsRBrDzBJOIcuhKeIfHB9ZRHHZOHXmGDPWR2seILp6k4ECIlKdjHBbtqfdwCtWo6QlnyEBmzBiISXZe03q+1nww3zwBks7u2Hm8LgnAAgCAmuuQTgE+tqH6urOJ1snpMWZgnmX4IPcjteMlO8Z8TKB2Nk9s4HIyyyzhnLl2j3S7ELqOMorfriNsPE4umCFIcsthQHmOEiiYhOBSeHq9opLgbGohE00e0qFBgPJYiMIBwly3mV7tt4CDjraSPcAkkx41Urgp7Su91wpIEQDxY9TPbgTItllkEPkTniyyyyyOAI4ENgjcQpMe5AO05eiWHUhbN+KZBE18QPVm34JZ45ThFMsXWGz6gXmwcBCOxC8WM7fmCEWIYyCVLSnvyyy6W86WSzYsSLT3YYDyWexL0s8sgu+T54XZPgLvzeixuvqU8WrvG9mX4kO/wAAcjOGWWWWWQcDKIjeA0Hu2DvL7MDseJm4XsR6rDvB5h94cg9oYFrMHDh3sLPsWMJ4QLMD3xBWnzPCH1moL1yPHrYwrdqx42xw1dbPu6WlmxZ4b5B90u1+O2nxDsS3tBgSpmoSF7X0SfctHieDPiBCEIBGQSyD5Lwro4Sl9Xtgd4FrK2naIJaWwtvuMgLC2AWLHAPuzNXKl+5+3wjE3nzZxt1tbeNvE+mfXOZjVrdbrxlllllnOWWWWXVbdm3CPFv1J6sO5K8XrlFra92rWyyyyyCN3T8BlnBsbYwuBpIWkFtO0qK9OC73i3WmXywHePXED4R4YUkdZApuXnId825ObFqXLbb/AHARNLHwG2JebwWnuR7sWIECydlfNluvtxKLVllnOWWWWWWWWX5wjzA7Mq9GF5i3cvCReLCwmvBkKTfEf0nzLuhGl7+FfWSuj4AmocOPaGwdpXQhd46sySPBKncQnvsOyX0no/XP/wCuD/8AUFei2nYdC6Xd99fEbu+kTr0jde2trawTRdHdsvPBnhvieA1btw2xiHvE94B2IJrplDdtkXeibp8csssss92Hiy/O3GkCU7l5l56Hni8N5Mnwnfi671t46S7ks7wMh2YUjsRAHdPhRDKXaLIOHSRCvbgTvfSwYz2F5E2B7F1ptAzimzdfdiuQN7s2+8QdMYMVEsb9H7Tf+lunOsZdQyInnXOHL5xejCyzgjLp7WmBZXaE8SHcvTvrkvEJ45ogDiGA42HaExsLbMictttttttyVbbeGWcS4R0g+zFkgTzviV7F2iH1n5ccssYUg/MqYtnDIOMi2zC7YdT3xz3KF308QF23imPNPEZkJwyS514sz9wdLpyv2b9k/a7R+Y7+aX6f4lTdJ/ol9d1nX8zjoY5I6UN0BLLLLLODzWDuT7poOB3LD45ssvxKe9izNfgO/gttWvgRs/KLOGWWWWWcMsssmJSA8QnZPczOqnFnxDOTGyyIuxFvQru7Ke7wjZ6Q3i1ZR7SerBf/AHIXtj/u+qV8wAbFP4jtfpL9u/RH7R6j8z2fm7H4/iNO79/xjq/t+5KsVHPR/FpC6Acf9Qb0u3b7jzh/eUwZZZZG2WcmWWf4seOt1utjY2NjxxzBAHiddiR4+eGWWWc9PVnGcCaherx1r5vQyUSdmzeXeajvztTr9RqxsHdsvNn5sexD4SnYtJD3tx5GxDpdvO0kjujpb/ikAdbOz1Ha2/FHs+pf8iP/ADk6PzfoP4ur892P67T/AGfiH/gn/wA38X7H+Jf4Mw/0/tFDqMXr17RsEtzp27bAdJ/eUwZZZZZZZY2NnGfMNjDzPoj0yrtD5l7BjrtcBHd0tHVlOzbo7l4ifIf+H/4BiD7j7X535z9+TVrgYiRcHvGYFmC5Cid13xbHrIO9qww4D8EfxDac/BdNPQNq5bj0tk31HaH/AAu9H6Zfp2/n/Es/Aftdl9kdR/XRl/Z9W4H2fvP/AIv4n0/D/E/6Hq60/wBsl0v1EgfsnefX7rVHpn8tllllllllnOWf4DnTtANkjYeyC75a9i9E7gF7g/8ACC/Pu3/g76tWrVu7Wz0u8HEVW11vO3Uw6R+3SyyerQt+hsPyQ6yKdv7/ANtfSbrO+Lsln4uJ1fhLr/E2/rv2f7X6oj9H/wB39H+pdL7P3l/R64X+l9XVf69IdReov3+y6R+CKVu9T9WyyyyyyyyzhlZjxPxdvjv1Hqu1n63dFCfEUmLEVln/AJwA/wAP/wDA0rB0N63dksGolZ27dmG0ehBmtQx9HVt2P9wLuP4nr98ulM7W3cg6bdFPZYF+f4uy/S8Rdj6nn+2Hq/N0/wCv9r9cR+n/AO7X+z1D9H95zf6dpCD7/wAx1/D/AIhh+X7Y6v2/bPMf30nnV9Q7u/8Aps+IKEh5kZhHqVKZ5errYwrUfSPrAeLB4SHYOHbzLd+Mss/wZZZZZZ/kABlnyB3imE1DfokOwSR7pO+t3vX+7ogECd5Qnd9W4h1IF/3dLJP5kyd5TzPSBs91OhfiP6n8XZEj+uL+0v3MPWfc/wBO7b+97q/D/wC4dB/XaeA/H73TX99rP73/ADLH/Xe1YNH9cgx1M/4uSu2P7rHghdLpKS/i+m+m+ux8T6Z9c+mT0kE8BwEQkQWMOHbkd2+6Q7WuQ5BwHIIfERN4bbbbbbbbbbbbZdJfMm83LxEP+X0/0n0uDvjZFm5DzsfidoPe7ZIJ7tuuWZFNOTddj+f4uy7Pwv19+2jv+2H/AKXefiy/r5jf9X8w0Nfx/m3o/vtLvwxP5/uy7/T2t9/b9S/qPcor++Myeuwu99F9E/i6+rrY2NkxEhJ8kbJwj3R7Y9se+KPqj6r8EULHkt27dqLniE5ItXZl3g2exKd2xa9Sna+yBHsX0X0X1WPV+N+NrwTZ+xKep+J13X/b37PV0YE6wfiPVZX3eaxjxWXbLqIyHOLiIPv+Lsl+mX/WWp+J/rX64n+l+94f73ul/vzdz8w6f1Dr+T+bBT6f5usoddfT95n/AA/UnAH1+03c/wBdRh/3/ccTgzZse4yyZMJIMGTJ+MbH3J9wvbC9xAgUGiBT7JXd+EG+i30v97PvZ97PvwZftvvn3Wfdn3Z92Pdh7sjOA0nSdJhP93+7r7hfd9l1SXi5wWcZBBgE4zzqYiDKXx6Rwn/Tb3QB037zvdI3Xr/F2QHX6h/3uv8A2u5/u6v9N3H973af3vHf+/Mdj7j/ALkD1fX/ALg7/vbT8Gzs/vrJ1ff7ZXR9P7yaz+sJ4nzv8SRYo4cUcR7wBsSHmyJEHiAQIuHXCcy9CR4g+o+t+EC9rrodbrR3kDWG6Fn1Zeb7I4k9RCgIebhPp4j3x7p95fbNvqvovovovovrvo4R/MK82XJkwgJoIJkSyazL6r6r6r6pADoXTLW7BE7AXkZJd8gm70O9tegk8wmTq95tvCJvpbZOr9x3ofrd8dfzIsZjdQ0dI671PeDnXteFZdYPSFnSCIyC7qGb/WRazLBjHdZ9Wvc/S9h+jB+P0YD/APl/XS38x7I9kf0Jbv8AtK//ABj1fozsxP0bFDP9Xr/aT3fa63e+6J4SPcWHrChjvHvPuie7J4XDLI6XSz5n1821mzyZYsPVh6sWWWWWWQWFlkDCPMY82fdn3EEE6y1w9STyWPUcUeImXOpBd5eZDxdrPFl7j/y7kX/cXxH3+rY7r7NyKkZNHUISJ6+ONyWWsQHVdZw9eoFrAsEXIHQkdg+BOhOhMCjn5s8jYV9F7/ezyE66TJ6IkW9RC8F9d6LXze6Pniop5ZTyyPuQ82D2LpuW7fqyfqtOjC+I3YSf03V2/eH23+7R5lE3777b7bTza98NtOM4E18QPgAuGORivfwTB6QSZjahKIPDYPqA2YdpkDpsh3jpyENm9/xYWp9mEJ/idcIKGyhfYJ25I/7s+r8XbHiATgZ3uibjyE1veZ/Ez+LvG/2EnD6iIiO8EbYwRA5CBAWC2K+CVlIegb3V3M6D3J2sidkGpzrbcH7293RskzoSAYa2kXcfW06HIfRfVB9WeTONh+A2221tWrVq14Zvsvun233x2WlsEi6r8+iD2QoI9UXvXmoBdgnTdhInfhbdOrbjt/wEXEsDbsl29DbPQY4g9X+iQHvB9A8yHoS0dgu5On4tPUl6C6AwF1kTjYYhTiGIU1GSCU9S7fCdeq6ca+rS/R8cCF0ONJIetoho6SHjpaJ33ttOx1n0C6XS6cb8En3fdfdfbPGYvw4alzyAt5vstLVrflbHDfRn4baBbHr6OIwE55PcW8lt3TvPZIqKR1tldpZP+UA1jywZxgstyZcbYCG26OK2De91W4dbJ0BbYTajkS2GIYhrPD9XrHasls6faLm7BadbqQhJkOW/RvIsbXQIL2l2QlSNcLf3z7Lfuftxxwxbba35W2t1uvOnu0928DPqT6n0ODdqJqjCxHJHhvq2/ce6GxF4YsHZu1nvDjlmMbMWAGdpw6HHT4B2+G3y78RGr5g4BDEOAYiCIIXRHtY+RlW2z4E23U2BGG6uJtvZOrHrTLnCstjZJZZBdLS0sWOTc1qVP2k+77OJ9V+F9VpF34h32su4uxTwVHqu9RUinpMtPhj0cCkpdtW9J6yyxZmat25XDbbbbeRhiJDEKIUgXaxFXJVT6gOnBttsPNscheG28ij3kTtffhq3a3W622Pd93Aj1P0t+r0W11cOnniUgIrMgWVgleJWdQ0PN5hQ/EB2jixBYmbHDPDcvhttvJtttvG87bDEXjEEF27ySZtiDal9i8zGJ4Nthug4HIYsstts44ON247tWybtcc2LFmxw6WlixIk+pfg4tPN1QviHh+WA7wdnaHDbbeSBYUK1wyzhtttlt43/AAbbFpAQwYLJPrLbTDbFe1l3t8R0hmLxtsesNvxDZbZbZlS22DZ6LrzvtPBZ9SprS1bFhwnxHqk8wJpYd4DxA9ixPMVx1gUQKFJBe7eZxDxSWTwXnSSf1KT0ll/y7wC8J0ggF9Jbx3YYYkerAC6u0PwBbbF0/wCAQtssvBtEcW7U1q2NqGwo9+AoPq+mExRhuqu8K2RJt3tCeL6obDS+YCXwSO5HuwfmF2JviT5YDzEEaJ0sRGOt0d4bwgkJ+e287wQhxJq23gt+DRGK7obctti22PgGPxBttsssNsM627UCIBH1tw+BQQZPUOFY6lvM7dO6Z01YD3nT6whd7wCTxBNnzB8ReC27M02eZDtkG0eOARJJKQvfDqp3mWPBrb/hPkHe0Hvjedlukl1yJCV6QiG22IbYYZ4DgfkBvDZ5FpkEQoIJp4I12IW15bPuxmPEcfKTp3hgl7C8Jxsu7AgeLB2vyvdAbfSfSWT9rWVlkcLcwb8rPuxJYTHJtll4235bYtuDHI8mvQvPBDoQFr1MRDbbEMMW2zBmbb8QPgGzw9IUOIPawLp7TWnzdZJ3kkp2keY12OK9i8NeMRw5OD4J8zYPNktPa3tvMNiYa/AIq38MxUttbfjlnJfaB8i22d6sDsnEt7QREWxwWw2w222/Abbb8AvDZZcCMeNiJFrwW1tKvZBuyHxJ5PohcPyx5rTJWPF6LT5tfBBtJ5urXjOcs5yDjIcD4ZBzvCweBvfvERERwW2w22y28Nttttttttttttl2Hrx03W/KxYiGoYFnla1VptQ+2IByLl/ETmNazVs9tiyznOQ5M4FM97oW8ZZy28L2QHe2wtWOnBERDFsdPjsvDbbbbbbbbbbbZbbZ78bbbEBD8WXK404N38Y3b4bb8T1aYbxCkzOlpbbbbAsQpR3ROFvGWWWZxtvBrte20O0x3243ki2ItiHjbZZZbbbbbbbbbbbbZbbZl4bxsRZBZJIkcNeNJm228ZztrG8HXtIh8sHxaHaGEllW85HBKQ9ph9JV78ZZy85x7Iw4ILq97ct4I42ON4PhtsttttttttttttttvG228CHFhaWSZuVeNOG/DLON4xiZlsDEIdLBNVKZeMssg5VLPdJdpHGWWcbzll2hMBGLbvaJvwIiIt4PhstttttvG22287bxvKy2hb4rtttttt5yxsult1tPHA5Bhx73QsSrTwc5ZZZHAPzN1Yq9/nlllll1e0AmLM79+Ft5OAiLY4OSWW3nfntvyZt4223/AAbbxqB5uhw1silAJJMW2xHOhb6utkFkQ9rB2lvJ8cgs5YJxLOLVg42X4Hw2I4LeVt+G28bbbzvO/BeP/8QAKREAAwABBAIABwEAAwEAAAAAAAERECExQVEgYTBxkaGxwfCBQNHx4f/aAAgBAgEBPxBlKUpSlKX4jRM0uFKUpfFspfMB5F8wKNjDY2UuDDDLLDDeGNEyQnhVhRGym4gIWaUpS5KUafA6hMXx34Qg1mlF4KUo2NjDY2PwBl40V8DveJh+AMMMXweGxtlFLhcJCQgkJCE/gCKUpfA6/wCMY0NDxRMvg2MMNjY2Uowwxci8AuFyUbKNlGxsbKUuDwpSoYbFCTEEhIQkJIT8QvhSl+IGiP4TGXxaGMoggniEwohfJqGxsbGx4GL4BBC+VKUo2NjDwUvgKio0IQSEhIQmbkVYlil8Qow0X/EYxsbYqIo2NjZSlEELg2NiHhagxseRcwSEkTF8mMYeK8DNlCbLilKJsQTCQilKUgsE8KMMUYZbbPYuLm4pRoXwW8MhMUbwbwpS+CYYYfhUYomJkIRiqEy+FKUo3kWWKUpSlykJIUE0UpcwQQSRS4MUV40GGGmDDLKylyUY18JjZSlLhjyPBSsrx5h5I8FExBFYUEiExRvIw/AGieFhOdBMTykJCRoaF8BXijEEDDvClGo+hRhisEgvC4LyedyUo2Ni+CNuINDGGXmLCYmJYUWIkggmysbLh0obGMYxwgJxNlZRJCVkYJGwpI8Gs65GWGGFFIGg0KexWyYaHg2wXqKilKPUgtClKUpRoaGvFjWBB0QQWBsYxAaZNFMRcKEwmFRNjZWDLcbDYaYwbDTGyUQTFCCVEEDQaDcXjRKJDQqGGGGWg1Qw2LCTHYJJDwJg3W6JErxEaFwYj4YAU08YQaL4GU6IMcjLDLEwaZZjSSPqh9Q+kbHHaJsZztx0KjQg3BoMFrYbIgX3IZBEhoNRoQiOEJnwJmUpfAPNWjYjYuwlHoRli7sSTdktkdSOSKhJYpRsbfA2GwhYjSlKxtmomxsrKwpSlKMao8DDxWIjRrGHGtgWJofIN9oS6DoJCSpkQ1G/Y4F3EpA0YieFGIwzL5GxmkbcIsMwyT8klQaiBMy2VlIGZGvDRGUJxPmk4ilEmDvInD2FPZighuqN4FHBLNGzEmhNlwqy2iMGxvgJ8ijZWUpS5Y8EGic1RGaggkbHSiysCCiiiig0DYtCD0H2Q0XAwNGNRbZFuDkYtRIwbBjApIyMooYK9xKhoRCMSLhISEhLEbKHHI75PYJpcmgl8luaUpcKUpSlwRbTGht8ABI1GhONGxkQ1xkaDJgwzRAgVFhkwJCIaQ2NBsJwPYJlsxobsbi0V0fIN2WGBO9xLyJcCS6FC4NcNRUREwxipCZMgpyxei7hRxIhwPuxqtiMIKChoJlKUpqJlKUpSlLgww/A26WtUxtbivch7MYLFSlKUbJjYbHzCvPAkJFEWemCizhF9xsGfkfZjJEmkaNmOsYHDvEhKEi4J4FDbKUo1EeEKU04Vim4KlxCmbsRSkINDqNJAkKUpSlKUpSlKUuGMZSjorYxsW7C+4zQsMDD24H0OINxXOFmeLQakj9i3IkGqEDEoeCo3ZWLCcJhrFLcSENCrCSS4mSIqwrwgTi8EpGBdQlRFm5Zgga4oZUXBqNcEvbClKUpSlLkbGUbGnwyhDWBHY+o7sNiUJBpGDbGYwoobjYbYGTBs0JPKivQXqL0E3WKEBOePUuaUnsXYe0V7CQiIsUpSlKUpSlKUpRKF2WagSCNCNxETFKUpSjwUbKUvhSlwyuCsZJewlsIbNyXviXKJA9AV9Y7Q1I9DTCU4OiPchXoTBMJ5EBAoaOBsNisrL4Ch8aOSXoJMjIx0ZjAmO0aNz2idyJGUpSlRV40pcjToaw32D6MSTZiW7EUVkUpcIJIYxrobLFI8KUpcIGgy3x32N0NWZoEXUfgh4ExCRtkpsfWxFcTPNOTYdqPNFNuEt8UDaibGrYrBeM9+I5BJKG1gw/EfIOKWJDpRiZEuRYKUqKvMBMuEDjGrHQ3gSGw7ELgNPJ85oO4ZE7kqKNmgng05Gj2G4gVKUozUgqE7gXIISkQ0NEaA14pkJAkISwtuofUKV0GlpXb/JqCaeB1J5FXZrub1qJtbMClKUuUG0JbsR5K8jZye0TORp5PePiwdAQ/IhyJezGm2F2C5WOpYmYqJEJiEIhIiEKUuSvDR4JGCCPJDkRN8HoEylLhohSlL4USohSRRkGvA6EaBaEr3LCLuWRdBtRbU3fmc/8AfyfoH1fIXZ7/AGNbgnY/jETNlEmlqqo9+iC4pcGFNhs4SPghk9nCY+Bj7BqGg5Q3jGukbyQwpCRhD5i+8iTIQRFWKUpS+IUpSjSY0Y1G62YgcpGouFLhSlKUpSCog1mlQ0IIaIZ5GIfoYyb1CYDrUh2nGPsGPuxtXzPyP8jaDd+RufP9jBslpfp+BIRDW+3+xc01bL8j01e7a+gmw3JexSlKiiyqUuIiLx0KsVRUVFRUVFRUIWXgbDbYn2K8BSlKUpfClLg8EDOMddF9CbBtwI8D40OcSHaVC2R+MKBVyJe8SB1YwSuhBRwQ3TUlR6DSj0HNbwi/ZuDX3xvrC/A+6f5F+gLq/m4/tv2fnfoX679jn1P2Jf4G4tG9/sx0LR1L6orC/wDsHcxaUpSlIKUpSlKXGg3B18C7h9okg+jGgSgymLF2JEzkj/iAB/258h8h8nnAw6fHsNUtheDYi9dhJoJPcQmGNEazY9Dam8a1PTJLTRXaRR8HwO/z2bv2P8P2L9V/kfV9M0D+aoX0b9k1vT/Av9PYka+b9n9bpj2r+0zSPZt/l/YbL2/wJG0v7QQuFKUpSlKUpSlzSlwpHJrEq9sUzK7PnIF1LilKX4AClKUvxQf2NAENWxRjC0JMPFp2QZ+hcUbiyvQ2hC1nC4GgkmCp07NgWle2aH+0P8f2J938n2A/vf8AQl9J+xfm/Al/DvBY/wCWjHofzqbj+bja16LU3zf4CUWSNr7L4QApRQQRQQnyVC5Gi5Gm/wBhM2Y/bwdFjzS5uKUpSlKUpSlLkpcLkY0AlDOhbZF9mOTA2vJPkZp2pOU9xWkuR7ekp2aA9DdCjGjZYuXpDNV9fvBfqmwL9wT7ZsfIX759gP7/AP0Javl/2fm/gW38bmhN6/oajX2/AljtfmaNrr8jd/O5q09sKamr/C8gKvYQJnAni7jsEoigvQSEUiNQ1PaM7K8jfsNJ7t4oQvEIQjIRkJ40pS5o2UpRspSlKUbGxozETRiKw3YwPuxoce4mrwVmuTso9GvqiPX1RdpJD5GHrC1X1+zcQa+zaN1fMT7Q9r9H5h/b5H3f/RNfyNbb5/guj+7lPk/0LV/mwmpvb/OoyJ0f+mdMb/8AwPBSlZSEjkSeT3HuPeLtF3C7TsCN+LZMGX4IZPARg/IOfH4xfn/eeyxpYeIU+Cui+hdQ01o8ESQcSlYhV9w3LsTE8F9aLdAUm1N/zmwJr/0af5CaPkfnC/z6E0vf6RPtNP8Ar9D3f3fAFP4tEaadfdpCfX7M/idDNJ/cxa90EIa+NEyiYgg2KGhYeKAjk9Y+ofUPpGhJUVFwacCUnkaEY2WNisw5cCJb4Gsat7FnziXE2D9yuy+y+y+z5h+xHLEbDUKC9SxaRhYoavBNRFokGLJ5EEJkey+jcflFJdQun/DZemJp/OBrX+8G1f7ZD2/I/KTT+OBKj2v0O7/xocHt+BPvfZm4/f5C0R+vuTQ30l+GUNxuWVkhCYTQyJFXYi7EtBYL7RTlDvQ0afQ36G3Q26G3QgTFlH8kT/zJ/wCZ/UH6j50fIPkHqR6kepfU9D6i631F1Pqet9R9b6j6H1H/AO4p/wDZ/Fn92fxZ/Bns/U9v6nsl7i9GXoxt0xi4f0JmzQ/JlGx9RlTRMaeiNYpeLXoUNUYx6OuGP9E3jb/wef6kq/vA9R/bGz+8Glnoa+uPb51+h9P8CE/nE/n0JY9Hk9/gNpS/ysss4X6YtoyHm1YtuD2NI8UCXiDExuGYjGh6j1FlkcjVqiluLCyPoPm/Ufe/qPhb6j6OPhY4BQ2/IadvvGrn7iP8hp7+x3pi5E/oM736D+7f0Kc/YT+fsLCHQJLcnz9j/wAAa/8Aw/qD7B9o+875WKv2FilKiDQHWp8xcLUT0Neh71aiFNkeofys9wEDQRigj2JN/sOaGnyKYTqIJxuJI0LYbrpuLcZfRcD7hqqjYhRvY72e40va4fI0r+H/AMNn+BfWlOhL0ohyMbsfcJfJDdjDbofH4UX2D6PydyFdFPZChIJ+UN3wJboq0FQJ70R0ITOC3AmYqajEgkhICNdIuYN7hncI26F0+GjNEg9Am6E3RXRZZZQ3xc+B3ZDZwekpuUx2IR9l3XCyyyh6D2VjWtHfDbcj1Md4houBjuqDxBIqOnoC4c/L2MSLcfuAWkNIlM1BoIFbhNkBIvyNdkFbTRiXo2I310J11K4H3j52JuWQd+D0nrxH0D0D1r6CXwLojYjl2+Y2QFuqHGCKEBAuuCrkT9jUeg9R6yHBC4PkITF9l9nzEdkkEdkYJJJJIIJIJJI6wUjTQ6xjXBoY2OO1sX1Gbhim+i6dfITGtJxiXVoo7DkCHTfWhvER76a/Ygbq5KZSg0l+BPic77AizNq67EV13NCELX0SqnyjiYbN2NBoMNh4QY0NhpjEIhIfJHrn/cJR1q+hu6j1NBMUU6Eu0JXsNjSJ+hrgde5ZRWSovLRWVmpGRkZGQhDU1IyYWegXUX4G3gdG7txNdcW0jJ9A1oxCupRJ0bcsWhsioRoTEuBYw+oSsiKMTGloJEOH+him+z/SDc1GOU+ELamMXJb/ANEKdfUMk9RKsxvWmNvUNXSHyDct4yMxDSGhBjQ4sIxsaicXZUkZ75YtA0NEEJhQgkJHzKDV6Ch34AaxdB6D1Hqyyfs+cnvwq9YugXUS4JERETDELuF0YengRLnrE6hAppxYJKPqJT0Q0VRDXfC2yZO4xGURGy1DSbLtCTIvAkSg02GiIhoJijNiREoZLKbDpCDg2MQigjEzRCT5voZgUkGiEEEhIgvYugghJCQsfrPSLqI6PkwhGQhCEITxhGRkZRXZ8xJGLLkg2xN+Lp0NsE8PcWppEYpFJtiVVs1F4JE+AKR0MYY1DDwNDGNgbb2LbiRhq1eiHCh9xYGhomCCQkQQQQsEwiouaXOpGRkIQgiIQjKKKxkg0KiRlJfCHWG8CexC5HOKV8nz514C0ETwUeYEITwaECDGqGGGGG7FsEJDXYMaiJDV3yQgg8lBCEIISuFLYXYSyQhCEZRZWE5CCog0kkDFlYRuTVuxKJHAkkQNRrwNxuGmxiiiy/I0YJEITCEIQnwGKR1jMDDbewnDm+AgcNwHYJg0QhPAIIQSGEiYJUSNRWzCGhUQT5x1hGRkJkgg0GjBBWCiMhPFlRBBS+EIQhCEJ8JkBr2Gux0thqcAY9xSFtBog61MtoE2oiWxCEIQhMEhBBYJg4YkJGgh4heFKVmpGUXlkiKhtYyMqXCmMtRWKM4QaFQ1GhIsMWyOLiPnE63Q9uxO1ioQJGLMJ8OYbmF+xsYFW4kXAikW2GhmmB5qQ1wQhBkITwBBeIGIJEFoMmPLkgmKiCcLG43GWgww0VuhJCTEniOySBqNBlC3YjyRwhv2Q2+52MfQW4OFjolo4nisZNVCcwKiovgzwY02MtCSEHmHz03nbG7LgyEwhCCoWYQWQsEwSEhho2jJyUNvLzxstRqU9j0AprqFpokNxbk9g3bDbljVuIF8IY5Gt2NW6EsN7IY7EwSbnA2CBZwA16I6H1mwiaoil8eDiG/GEFtGmaEJm0FrUMYaITCEILJMIJCRCCEGiEFoasEqjKMNjpGNpbsYRwjqQ6LbvFr4FNzZEUSjnsdL2Q2N8mrcTXR0IdnYxdiGauCIhCQmyFDDyFA0aswnw4G/lBxKs4C61Y8JHQbBkIbDRCYFgQQhCEJg0MTBhYPkUaDU9DVmsggiwTiXkSNhtISHcDnIm4xj5S2e4kbiRshdEUNFuNJE2QxqxME/PgIivEMCQSInw6XzhBegNdRO3oIWobGMaGhkGQgkIIJDQkQhCEIQhCEIJ8ElggQNUMN3sNt8A5KKo04Q+IdFiuSORI48IsVCEIQmL8OlxSlL4TwzD2JLQhjGMYyDIQgkIIQgkQhCExCEIQgtGNaEIaFKVlGGHXgs9Y4IMYabLIl+D7ooaFL8K5uVL5wTuHPREpXYQvBjxBog1SUhBIQSJiEJiEIQmIQhBbEITxhMIREzPMCcJiEIQmIRGCF86UpcmpCl84NFucYde4kdgvWWNjyyDQ0NcIkJgQSxMTEITwgkQgkJedLhRJkZDTEFghPCEJ4NEM4GwSbEUUJ40bKPAq8JC/AuJaIbe4g1iTxMZMwg0MSmEEJmExCEJmEIQhBFKPBWR4SITEIJEzS4mKXNGG8axYkvKjYw1NWwm5EoUvhS5Y3EBoSEhd8TwY8MZMMZMQSEvKeM8JiCxMVghCEJ4Upc6EYV5owxq8s8b4UeCgJVubFLil8LhRotxj2IJFRJLbE+DMvEwkJExPGE8J5JZhPKlzDQqKakNCjZTUrGPOGmKUo2U9xJL4VzYdBKIKhIty4mXl5g8smIIJec8J4TE8P/xAApEAEAAgEEAgICAgMBAQEAAAABABEhMUFRYRBxgZGhsSDRweHw8TBA/9oACAEBAAE/EJpr4rzvK8bQIGMyvFSpUqVKlSpX/wAa8V4qVKleASoEqVK8V4JKuVKfCvCpXUqaP4D08KlSvAy/B4IEIECECBCAqBKgQ9QIQECBA8KlHhUzL8VKleKlSv4CpUqVnwrwpCK/iFSvCoQSCEEh1CB8Qk6eAIGEBBgwYQoMGXLly5ZERMYuKRSKRfFeBIuIdIFbRRqhDawDSI6YmqMV3j4Yx8FjGMWLFixlLLQk6QgfEL7QMXKgFV4pr+EIwldSpXXkqVK6lSsSokqVK8VKlSoa+KhiVE8VKlSpVSvFSo+BKleKlSonhUqV4PNXFS0rxUrwQPAeAh4IEPFXCAgQgggIcoFSl2lpUqV5ruB34qVKlTTwFyvFeFSpUq/Gky8mXmp4XYSeAk4wggkBAIECBCAwIFQhBSEnfz187DFy4xiSmWZ3ZQ3lG0rxGsAi7Rm8WI7xhleFjGoiMLG4kYxPOQdIeIEBxDpAykslxZ3K6Nys9o+N/wCBUqVKlSpUqVUqyW8KlRJUqVKgSv4VKleKqVKlT3KvylyqlSokSVElPipXhVeK/jXgKB4CVAgSoECBAmOIHEIICECBAhAVpAlSpbmJKj4KleK/jUD+IU/wB083pLS8tx4YeUkktCsqVKlQgQQJUCBCCC8HLy3Hgv4+89pXmpUfCxYsTGEnKwPAsVYxuLFixY3GJGI8RHxX4ek9YSAlfLeEC4h4ITkJZrVxKaR8VSpUqVK8lSpVypUqUSpUr+AYqafwqV/AjmBKleK8aypUqVUqVEqVE/hRK8lpTK6lP8QYECECBAgQJUCECBAgQIECEAHipXhTK8KlSpUqVKlEPASvGkrqVKfIdPEkmkQleQkkgvD+EVLQioQ8B4GoMIJJIuKymWlp6T0ldRhK8LGERtGMS94iIcRI+BCJKjD42WWWWfWPSek9P4tdg4SV2h0h0hNYgeRp1gKzPSNGGKlSpUrxXipXipUqUysSpUqVKlR2R8Feah4SBK81NZUqVKlSvCokYqJEl+CV/AV4enh6SpUqBAgQIEqVDwAQOIQEIJBKloQeD0/gGK8lSvFSoECB14xxKJRKlSoQQCVKlR8GUIq4QQEqVcqWl/4EXEJIqVKlS0BgMCBQkUEwcaSmIEUUWLG2IsVGHEbjG4qLlpfjw9fBhrtGGGEjKvb+COkPAQLiHjOsJDAcQPFSr1hA/hUqV4qVKlV4VKlSpXipUqVKlSpUqVKzKlSoSpUqVK8DwWlSpUqJKlSo4Solx8CKEp/kAg/hl/AgIQQEIy2hBBAQgMDqBMeLcyqlSpUqVKj4ElSoQRQSpUqVPTw9PAUqYjKh4KlSoEDwVCSTp5yDzyaQEAlIGAgPAIBInaUbSse0XFvyNxP4NhfEXxFcRcv5KxHEesesXFxllCJHyySTpBwkgj0hBJFSUeKgSpUCVKleKlSpUqV4qCzoxr4VKlSvNeKlSpUrwbeHaVKleGEqUypUqJKlQPJqjDDDFeBlA8Ah/IIE8AYB8GstCSSCCCCAhbwkEV5K8KJUryV4UjNpTKh5APEqV1KlMqXLuVK8KSqlSqlSpUILQgcIJPAeRX8FUrwQuCwYMvxfh8MYxQ3jyRErKQzAlI32jfwNPFl6RhlEoQPA2y0swcFxDlAwG0JPPrKeElPHgJ2leK2lRPFSpUqBKleKlSvFy8RLlSpUqBKlSpXivFSpUqVMvCv/AMoAeCpXg+BvGH4eQ6QJhCGZXhSV8MIIiSc8LeA+G0JItCTwSSPT+AobwipXl9Z6/wA2DwYQEqVAlSpUMTWBXioRVSpUCFIQTTCBQk8FHipXUqV1A6lMrzfhh4k05leZQ3lYmMJE5jKy7gmLvAEEJSUjmUndGSQ0QPCkCxTtBMJOsOsoSpEPAggErqVKPFSoQXiu3ipUqVKlealSpUqVKlSpUqVKlSpUqVKxKlSpUqVKlSpVSpUOkqClpeHaUnRl4xX8B6eR6RlhP4AIQgwz5KYQQBA8BYQUy6VhBJJBB1goOX/lGkBDwvSPWIiSpUpK6lSoRRKePNcyvDTHgYea8On8FSkCBKlQj08bS0t/CV4WlpfmX/jAXYrmK5i+YvmL58SRbEH/AAMvhBEm8SREbRtvG0q5ZgIDiUOJYRlhfMtLQWCwhAZUxNfAvAg8EqVKlSpUqVKlSpUqVK8V/CoEqVKgSpUqV5KlSpUqVKhlUKSpUCVK8aSpVyn/AMQyy+ZUqEIQgwLlSpUCVAgMIEIEDwnikBIQfw+pUqV5LTMsiDHxVKhb+AIqUcSoxVSvJCEMwg8U81JOnnJDKEx4vw+KldSjiV1LS/mqIxGIxUfEW5nvAyptPTwpKCKEYTE8CxTmX4KIMpzEEYYYVlMqBA6hB4rJcqVMEoRm6Ut4PdlfwrxXipUqBKlSpXkriURipUqBKlSpVypUqVElSpUqV4LQpKgZ8KiRleCVCAh/A2GGGXzsvAIEIXCBAgQIEqEECh5KTTCCTz3xsv8AAzwMMMs3/nhaVK8VGMfJAgqC4PAECBAlSoeKlSvJbien8B6SvFxY3KlT4lPEp4l/4SpvGiIjFxSJOIiDLY3jCy/JbxKZXhSV4X4hATVmE6kvLWV5uFtoJ1YEgCfEEwIErzUrPipUqUSpUqVK8AhHSVKlSpUqVKlSpUqVKleFQgGVEgSoy/4VKlQPAP4imMvOP8/5SAwIXCCAgQggBD+BUpBwkgijwSokSVxK81KlEYYfHaV1K6lMzL8VElMSOI35uEPAIKhCEEDyDl4LwwlZSUlEoiSojKfCvNeFpbyMZjcTGGKZ2+B7RcYuL41gLDxBK/gaCWGktLmspgoeCoNtLusOsOstC8Lzp8FYluceCniVKlT2ltaleKgSpUqfUPUrqVKlSpUqVKlSpUqViVKlSpX8BUrqVKjcq/IleQlQJWJUPAx0xl8NvD4y8w28TxkBAhBAv/gCikknSWmXmzloqL8ldSuvFTEyjLFP4SkfFeFjUWX5BYIfElQglIVCoVMS/C5bMymVLTOWnpLz1nrPWPWM18aHkoiBERH8RBlVlSpXl9YSXh08KyhGpfizL+T08C0IBAG09J6S8FCA8Toiu0d2lggpCCMMolSpTpKeJRKlSpUqV/GvNSvNSpXmpUrxVeDLxZaSpUQ8VKryY8DLlwzAxCHwWUlSppDMqVKcQEr4XhSBBD+YgXhISRX8Bn/I3pEysTEERE8MrxV+N40ixfCMUy/gQQeIUYKlIVAgS0IMGXL8DDMLwgMI+Ewnw8K6iIiMMMJUuXGWH+MUVG28WW8z5lQIQRRAPJi7mWWhJ1g+INg4LiEFIeL1np/AEqxmc0FCiAp1lE+IVxAM6Mvx4UzNxlSoHPjHipUqVKlSpUqVK/hXivFQnGBKmiomM3PCojKly5aX4GEGKPwCNvD0RivFS6l5gwIQhKGEEhUEEHiHkCK8K2lSqgeMTEolOZTxfCymJjWM+s6SpmZiXrG/8et5CSCSSQhFAQhaEkniqpiEGoMgvBYl5ltC0A7+GMainPkGGHyAIosR4nrDpCCCK/hbMvhSAEA4hbaK7RHwgSraU4nrF8fwt+JdiO0SCQkwbS5lg2DNJUFBe4Z6QKhUKvWUdMS8RZFHipUqVKlSpULfwFSpUqVKlea8VCBF4JUqJE6iPBhhi0sbSq2gy5kjj8K/gCw0mkoZUqEGDBiJSBCCAg8DDB5riJ4oPCMfCy0qlpfiX4l+IviNoyoyv4FlmvgBxK4R4IiJ4BBAl4OXl+IOP4+mHWMPkEEHiSKWy2BFRY5g4zfCWYtxjEjDCoqW4l5bxv4JGopKcS12gKDQScvhC2gcToicQgJKSky2gnaWYLiC4g+IE2gTaNIyrmUJwmJRKT1nuwVQOpQ9TrLcyox5ikrxUqV4qVKlQSiKRB0lRPFRpKleFvCpV6SoRcwcQrykYRlSpUSVK/gxxI3gIYYYfNFE08YgQgQJaJi8g/gQTX8CVcpAwErKRER1KysrKSpGCdIkMKSnhmX4olHhVz0ldSnHiSSSQSR6Q6zolG0LmZT5SCMYlRVEj4b8wcKQgR1PAu4leokiCJ4IngiOCI4IjiJhEJhDiNG04ECLcRZ6w6QgEBx4CQwIHEBxDpBQcHBu0V2icQ6QPBAm0obRBtKIG0bZaVlBFmsWoEreFktlwbhmVcFAqaTDqE2WscJ6eHpA5lT4lTTSXfHhWLlUSpUrMq5UCVKlWypUqVKqDiKDLPDGPh/iC/AYovE8GWWsZZZbxRFQgwYMpAQfASkclUKBEjFlkGCcwqFQqYmIxioqIyxEOYsXFcy3M7paXiuYqdkvL8wcFB7k9YBgICA4h0gOIGDAYZh6mG0pKfwly2KxViPEu+ekBCR4gJACX3H3GuY1zGCETg/ACWS2KYxcuXLgwzAgQIEBA4nREiO0VnJOFB4h0hNCIILScESwWqTJqQbSUstGms1lJv8ALOD+CapVSoOfDLaekvqVMseFbTL+ErcBOX8Z9J6eDNmNceB4K6hfMx8RG0qWy8S4y4xiRI+blw8HFFCXEiRhESynmenhcgzaBPB58DGBCB4FxgMuRCJSreEiY8F2iNmB7MFl/Eu3IyNENTwhOCPqLHMSIxviXwl8JS2YcLODDij0jSB3FBgwYQuIR+ZcZmIYSgMLwcSiiWPGspKSjK+e8tLeLKR8QX4XKit4rzFeZ8yzmI8LZniA8SmWgMFz4S891Q+IHHlQwEoRKcJFMVY9sXiWd4q1YUdYAyw/ImjpH6ppp8eXyZQnS0DEQckNL9sRpZ/cWwjNWVRRqJ5LeSpU7+BAHErsx2MyraWJUpYYlEoyvMCm/Bginic5p81GZxzlpUSJEjLi/wAQPFH8LwMYYYVlyyD4FoB2lePN6wfEEbRCWPOqKDwIDLNoy9JjtAIbWGnCIjQwgvOnUhuE3BEYh1lm8umGXTpF8RZtETafEvqX1LcQ2jxu9G0+YHcw8C3QvCjwU5gJvAd4HFy7aPxOmIrSBAIgiZSIlSVhfSK2graVwnuUdyUTDWJ7EPtB2IztFbReEqPZLdw6Q6w6y3Etx4hQcH4DhG0OdU64sGASidZZmfChN8m8QiVd4yI0jtExRc1GNWGK1gmoTWAgTBgpNPcD+QJvgemaQy4VUdU3KtlG0DeVjw+vhwqVYdoLklzaDCpY5jfUuesf4NXmYaPhULRynv4AXMybxQiTRuPWUnsmDLaLNCD1HZMBVY+oyy9ouKieTyRVLIhv4SaMajF8DwQgQeYIwqAQEJUY9JhDEzTOswq1jRuyvRj8xXMeaWd5V7y7v5OjaAOZoSzdPATUEZ2iX5qZaQZBkOsN2DcSnxLYyBBWjLG8tzNZbiFm0PBBiJlvCCSS0BhIaHgAY7vHYJEu0W9pV7MerB1AxfhLeDwHkzs8TwxTaItottEO0pxPWek9ZXiV4lJQ4lUobT0SthBIrfztMEmEULiMHK5Yo3iUTYidolOcm5RkHCRNScKB2TYED2QBoS3EDvCovaCrPww2j9Ik0tGnhXgD4ZQJUqAkt3ljtKghhzM8yllQmOI+UkuoNwfCngNBW8RtKSnMslka2mJZMRp2gSiIxGIyupUqHgIEFeB1CEriJKlSmXBguYsSLFihBgzWAcQcICUsMF3hOky3iPMzzLliBQCCh0IcRL9pZFfIUIkjHtPeLlp6wEAwe/ABM4gxNooHOBolsG7S3EGRYUl4b8NEAJQlMSKxUXFinEOCVNBFuyKTLBbzlTmYt1inMr4BcVlsDAxCClXgUxVLN4JgoSSSHE64EJINJUKgCB4lpdl3ee2X4FOJfUy7QOp0w6QgMJIrKEdUhHSBFTiWt0C/wMS5/Utw5lTBM3QIl0T1NJs7gv2qbTHJBix9XDr6BxNbByZmL9wSoQjAhAMHMOUBCmXRPPi856RHESxCBNoufDB8CMdf/gKpxA3EiXSBb3AakVNUBA7wTmdngSSQFQYecRBjSVKlXCAgVFHHCvGHhjMZol4uLd5fn+VLuAMFhJNouMlRcWxXEtxLm0txFcRkCVS0FzKEDlmO7Q+hBekfMBA6lmpLoQ+02iBNoPUumkYgHhXxF8eK4GkgSHimzRCMEi3mX3CnmWy/WdcPiAQrKCe094M6xvvKysrAG0OsFxLcS3UV3g7sAIlvKNIJiMs5iSCYPMs8MsqVC0HCAQCAsHDvKrSVBi1CFSgWmiHClZQZgLUiWixN1zB3IRB0mvzR6QNbPmJZXxKKpBMvsILVQ5/AwZFe8yzRjxLW3D3EVicJohFrlp2hFPcBqB4YcvKhhbKg9I7S5Ri0bNmK9wtCfMS0qDCDnBtpQ0lzdi3eAy5ZBIdp7SkpAQDAQEElzXzcuXBJRgQ8dExgxYkuEB4npHrF8RXEpmZTAZTKYEFlEonTA8SkrK/zqgBG8ThEdoqCiqEi2kFbwalrUJshNhHQxDJ4wNEeBJyEMNCEDRpEwLaZahAe5cDyihCSzUqwraJy3mDcxHZjyxtKeIBKCIN5RFYt3irvMS+Uq3ie8QldiWdCD6EtQOfgC3lvAYKaEFQ3mUzSKnpAoSFOiLx4DxUJUwjmOIzVUIMxMYlvMzgILhxKj7okt+6BqBi9vlQWtp2jqIFtKGiwZuwXKUSkGUnSEZz1HZPuBF+UjRSVKuEVjSVAzAlDKlQPID5PT+AZtIoYIa1IoaTDeDN5ltKcR8EVKjF5N9+R8R8BPb4rN4d7gPOSIyngCRopcICCMsiEAgEKgHgsl3Es8FZTyDl9pVsy5zB+BRETaXMcyjvGHHhrG0WRUXN5ZmczKYIhXeAN5XmVlWF4OpEaRtE7wCeNVLG8VzFveW7yzeK2lWkD3ZUU5xJZgd/O8ECaEGRRGCDeKY9kVcwPmPIx5WPOx5Y8k90G5govEXhikESmED4jweJzUuCGkw2h6hbaI7RXWDAG0obS3adENQk4GIZWaqYtQZuS2ARFUoU71L4KjG3MZe4g2zDtcK1PbCrHRKpQfCMl0+47IZWafucX2Q2vyhbuhzYFy37mkH0wDh/xP7nCW8Ioaf4Ig8n0leFf/ABo8qN5aQdkJmNdUUaMFAOJ3SsJV5iOY9orloqQpKPg3zFopoTtSjdBajDzCcy6LKtpRLG0CEuXF4imJC4PKUeLtAT0wYiK0g8QWChBB0lIVh/DO+AcyHzEG8OSHJDgQ2mU2YsGPNtYAgCFouE7y+TF2id4b2iJwvDFKJhLjCSU4lI1MQCBKxHERxLbeMiQJGSmKl2e0ZI8RDicBEHaPSI4iIl2lnaI7TogTacCJNohEu9S/uHuQOJVmrBcJFxZqTcEBtANoCA4geCI7RD8iJaT8TMXB7jBKSHRBxcp4rOWAq4cR7/QgJVXcs5EsUIZ1MLw31LumTPNWKS89xqbX1Nz9U4U9T1+07LBzvBdl+4HovuB/wBkP9pLv7p/6UvP80U1VmsCVAlXAzKhALKHuAYVaJ8x1QTCBKleFQPI+CvFlLqXNfEfdYm2YDRiHMT1vweyeyPiHAhNoomSWwa0hblx6wk0IpSx9yV5G+I7AZe0hNeFLtC2jWVMP8AoFy8HLcRfETidEZpN2A3nJ8BrEgpbiXliIxuLFRfMWtY3M5UXudqDdWdjHusVvK8WWeFZHi4JOKwOzOBBkZiME1gSIQ4rh4EYtj5mFxRaAsGw6QPEocTBxKdyJRMXtFpfF5R7R5MQlEtxBtoJrOWA2gW0obR8RWKZd2gmJCm8CQPEBsQBtBEo6Esgd40Mw9QyxikXgQ+lxvIwS8pg3a6hWinAJhmhFbZGLswDcN6h+p6ijYEuCZSorHU5VDB6H6hANrJfiHpLO8uFQqBvs8X1SqgeFvAUryHTwqVKmdSZ5YEwhSdv5APAeSwwreUh4IZTiPUiOCJ4iUjHRL9p0TqikUS8xeJoZjeIUZgxlvB6GdOWNYbvK4yqFkMyvAUKQEPkhuVHfSdHwrWkscERpBQkeO6E2KW7QOpNQIriWeFPAeNGY7tF8RL0nMQxpEjSJpLMAjwRTtL8QtRNuILoEB0InUQ0PCdCp3wBGQIIyiUjUS9I7CC3gOIdJ0SpEESRW0Wlu8td57lk9JbYlOXwSChAYFtAtoH+HRMtpntC+09YdYRbaXZTiA4gDaVgWKbYl+ZeKmpc2VoCoSPX9U16IYysTVrNlb4mOV8QTlCBmCGywtrK1MC2m5pZ+poAlNgjaUlEZhaCI6H4l9HzL7kHlCuIVxCuGFQIELh41lSiBKNpUqVctAYKDmXnJPGwnhUqpX8QTqMoZWUlJVnXw9IniJdoDtL9p1TqnRBGhNtltyekRqQrgoxoy7GG/wCItJp4LGm8sbzgWCcwiU3iNYnRKNpRtDrG4icRCXqNG8LD0jfaPSdE6oG5Hilm0Bt4BeEz0JZtLcS0txLcShqR4JZpczbzcXPWekOsq2mMRAIPEHsRGhLIrWcsClOJlKEYKNIrvGVJfXgHiXQe8ICQHEOkIOkFBQg7QEoJTtLIJhfwBICUJSUlJSUlEo4gJTiPSK4nXL5bB+FWdE6Z0yvZKNiUSpUqVK8ElSosAdYOydjBm8LQpDtCD1iKsQGxFawconelTSLkIqekIpUBCKldQJXhUqVKlSvCpRKQIEq5XgliYsmm0ckbIV3nZ4C0Oks3CeiUuCA2p+ITczUIe8jTSQ0qZrsalSKkboxUICCr5PSZ7SztLoG0UNgzmjTWUILaA1g4BoSkcEI7S/aHxAbQBEcQYDET1nrKcRLtMGkKDxA4izQnRLbkXxF8S3Es7QgCU4jfaZQDadETxHrM9oPiC4i8ROJ0QeILaBIKbTCPhQItRTvEeY8mU5lZWHBAOJXULgMCFQqANodYPidELQSDYQGBAIBCvNeHr5SaykpASj/4V/8AjTx4U2SkhTUgcxDpC4MF2iG85Yd4XgwRhAgQJUqV1KlTOXmiKg/GviTn568yvM9/NRG20Rsito8Eb6lRDS4g4gnnwiFxmUwttN2WGsr6iTCnhi4Ie48c8SQ0VZVoYPYjjbFNk6k0pIKrCY1hN1UGbR2gjtobtB4jXaU7TNpOiAVjyNypyICUiovgcmI7z3l84X3lm8Xido8cS2jwxfaX7S25PWYRJrKJXCB1FdortDrA8QPEBxDghxQLaHFANpU2lHE9IjFRgngHg81fiW4luJfiXl+IQJC4hJ1h0h0h1npL8S/E6PERIEBQUFCCCQ/wFSpUqVKlSvFSpUqVKlSpUqVKlSiY86+a8rld0Ivti5bgnlCTWE1cJClG0AhfETBhCB5g28RCJL6fhFbGbmMTUpS9GB9fEGfErrwtLS0t5mFSmUwgwpmJSlkW2iZR2leIUg56eJJ4GBLo7eIzB7SrWB8Ms0RBaBm4PiagJEtWbzBbpxGduI63LN5ZAgOyM2gULwnAgYVmEuoyp2inaJE5nIjzx507UORO9LNVLt2X5fI0i5dFtZeANYA2gSdETiD4g+IKU+LhKekuyzLcz2lOYpEJnt5vSHn04hAYCBlJXiUcQOpbiF9oeOhFDaCbRrtK8QPEOOHJF7wTRhX8seK/nUt4WlpUqVK/hUqUeFSpUqVKlQXSTcT4jmbfE/piCbS7tKGYbQRxwriAJoQfUlvMpzCu8O0ICF9wU0WHM+4RLt0Fd5V7Eo7eIW8FvKlSqlSpbqW68KJR/wDgHFBQX8gUlESxvvPeVlUeCDsQDUnTLtoraCwna5uRDvPCBhmnwEbROI3EZjeMvc7krZV7jkeyhwlXgzM63koQhWDaqy9GDhiEsB7heg3Vohj0Ei7dfoI0xukVWwZZHpEcQW6Dlhk90CPAQApGpC2FhkqteB5nrKREcdIuZeNzaW4h1me09Z6zDaYbT4l9RXY8LS86PIX5gt2e3iGekFL+ekrKSo0bzVxBGgMWgwisDKSiY8tcx7eBHwVW0GgXeCNGDehtZdBvxUqVKlEomJZLnpLS2WzMzLZbLfCyUSpUqV/8bgw9o60PEmhlQYaMDBauU7oDszZGU6wBAzmCgjdlnXMq7Tp4BAgQIE0msPGGs7oNok10gYgSpUrw9JR2nvEpTtLbkE4hTAQCUSpSVxK8Y8kuXG4rLjTBZXLESAZV1JR2lGK8QhVoueysvxE4lOUo7mPf4yZtl5EEarv1RP23zNw9DUo8v0fxBVEb8tCWw2xlcHgH4iNsdtxJoxHuLTLjWIROxj4bCFRmgj5I21RM0k2Fb2tIavYSL9irmIhlineYFLCD7VUGGIDRAigQGMh8wUsuqZZQqfJ9SjdL9pwY+8BKSk9fMh2iWIlP4hfme09p7ynMBKyspxK6lMplpfiX4lpn4C9tzTyBoi27C7VAbwmvjWVieJTtKtoeooakD1h1RGjCBvaWbSiYThRdkRhOqQTeHNAMvzUxMTEqVKlSpXhXjPipUqVKlSpURl2VrXKtpbiAbMIapAboCBdyCa1DYEF2l3E6SL2Qt1TmkQ/0nROplzUlPC0OXgPww8FbTbFENPyljCYYDxGH5JrK+YSpUqVCKvaVYuYakrOktBy/krwRGLS0PBUYfAkSAy44hSZaw3wW7TolqAMSjEvRj2/mIgHGV+orSfjkTHNWzi9i2sqKD5hfURot3Sn1MhXonwREG9blQdgpu5hhAcyp8QWO0dkO8s5IJe0aEKYGBrAxC0Zl+aIUM+kP5jDtEGmTEyF5zB/qHGg9ZqmdsAgPUzlUJ5nj/wBQoSe3+YEb3Yy+pY2hHtCKlfxdUVLS8XF+KyX78fSW4npDp4fGV5lOZRzAcynMpKeHpPSUwF2lup6JjmXDADaVzaE0YidoXtE7S1mYTqhVjSm8qCSHmC2CWMtQjUyvl4CTwXLly5cvzXcruV5+Z8z5/ig1nZKS+pmB7oPxMtR4g8PARtE6kF0EgNmQ2p5V/M3VyndisX7xfVhbzK7Yp08BbxvPSYSpRKJXaVUqUY3Ul/eIJuDtY8LMCLySvH4fg+ZlBGFQhFBolj1liKJbj+CwiPE+IxJql5eenlrPXxrKQ4xojE1LlWwEVeixJSPpV+wn2gxwVP1ggfMw3vPxkvYTsq/4gEWF6YehKugPyy8C9JL4kw2PqLct2AJkw9qy/MsKpuQmL+sR17emL1PzNWaKHLwgTJ/2xhVCv5yuZKYmYPqGBHL7h+Y+7gOSFeslU6zK9ajVdHEoZWqEhwJPiZuYscnEsb2bYfhgbqNZBCU/+2Qmcdsn14Dyxp45bQV2i1vKcxHcrxPWX6lupfmX5l5bmWz5lfwuXLeJbLZbFeZb3L7RhaWsuX1AMREvuQcFQqUYTYlDkib0gW0LvKO87I03hMkdSamWCAGWY4CQzCTSZUrxUxMSyXLly5cuXLl/xQbyjvAg2Hlb4U8QqBDkRdoSAdyU5gnM6in3LbyprLoFIDRuDVJjqovevcLaMslHRl9pbiY7R/mwpFNSaoH4mq/RNAR6htBjrGJt58wPAgDkeyaJnsmkGL0Et3IIyjKRDExrGniyw9YjjwHNCCKSvMpKSiAQPELzrgK/S2C7DzKjIraCCAegs8gEpC9uf54JNJ62KMYaIrgijXrzExg+gCamPlFczIKILczNINBdCJ6UcguwHzMUw8AZq3O4W/Eslp7Q+GBNBsVv4lgpLcn8S/N7iKOgiBpLItNJkTCywepYE1fc/cqdLZygppPwXKwQUdpckjH/APFwe6/uFyCUIKwWOIQ/oLdL4Y+yKkRNKiWvgMfWCBYbn+6A37ZT9R7ESarZNd3zCaY+yEQ1j4uX/EJTBQ5zA2jLWx4rxaby4t4mZT4CN92e0r4KykpERCNRqJwj4MAZoiXNlDdJSlpSuWWSL6VBdmO8SJGWoeCMsPC8tL8+S5fnMCVK8M9mYSoECOs0fwFS3xgvJLdHK7CXOJaAyoWQWzA7sU1ndL94LC2oS3eL38JsorZjrD7hurhwQ2t/iXR3X4w2+L7J6m4T3AaiJ8pqSjFpb1HZWWdhlzU+IthPshGT8RWXvc1PPZNMD3N0u1GEpDZP5lPZjbkIDGW0VZRK8GWXrKQAlyyXLms3gFTGAt4drL8V5dS5ANsWyxpO3+EWVXtRr/miDV+43MV9R5sVFbs7IpLKXe2IK16gIfFnUrlPqNR5htk2iQYlk5yHSJ3TCC4tmUBrKskI1U9SlVNddJnq7VHh8LlwmKZPV+46hSlXqBZLK6wVaCaHVCsGyx9xbLvt+Ygdq/aa9/8AOYTuaEkZUGwjviNcLFAOOIzUYOn7JS4k+Ahg43Ax9SgWPavpKkodzJMpksYo58V/GpUuW8y3Mt5l+LlwuNGrNZjY0DdRjdiImLWb1OT5BdaC3gd5e6zdIF3lXeJ5iOZR0hoSO6ygRLeARWWZnrL9SHAQHQJ1EeAieJ0JUJISEChBASpUqVKJXipRKlEqV/KoQIHjMqELbwtuQ7H3LBqQxxCmxKNidKCakF3ScE+4w9YGDS2XaQBAIUiUR1tAbmU6L7jJqxjfh8x4KlfFPEpwTqJ0k1QTU0+It0x2KzQbIOhYIgMplMplSq8580Yjwt4DXGYx7gaiccmIsdt1qiLlvwr3GvWKY3EWB9xIeBiljAXiWukSypV+WA2usR1PslN1TNyZjpkTjH3NgPqJMIaD8kQCW6ez9Mp3cpipqrBj2qM1F3vBz7ESnLlfUVOdK+EXeySger+YPtxPwH7jaOf0RV7stPYjm2YvV7Zlo5bmSZH/AAhxk+3VL0gOnOcPSQwK/wD3EZ8ij8OZQne9vpgVTUlTgxK8aeKlkv8AhUx4BFhyZsqQ1rfmKwPaCbS+0VzHczYMc1MB3TfqK1GZbSkKbwkHzE3SzdlOh4CjeW7xTed0OaAwgcUIBceNZSV2ImPvLmhBwHiU8QviF8eCU8Q4ocU6Z0zpZ0s707k70v28Vt2Nd403ieDxiEPUIBvKcz3PFeSVK8ngU3guWHdl2wlv9kH+1ORijxERHEDmmA3RHQiOGLe0p/gEqVK8KlfwFSq8V/KpUrxUqGcFrc3ITaiRcHW3eLfcR1mXEeSfLEs/ZNQP5nPfRHwp3XFTAI2U6wNA+WM0fxLTAvgiksNMwLardcxIu/Uv1JWkEjMRGOzmA7tdZkRCZMN5Rd1H2xCMWvce/fJBMHoy+xDR6fgxBUac6RIeq36mZFgmv5g/lMaiqOSpgwMeyMU4g7LuyxO7ceDr/Mdev9Ivvy9uxLOZNbdX5n60VzXT4ZRGjP6YsqqwRiR+hvWINEVTAicIlrZFy0h7nh37IcUnufgYvUydSq281KlV/EIE5UUz2gyDgoA4lWsr0inCcBF9iLbE6Up2TqIvtHhnClG0BAHaBtoSu7zLdnuwrvBm/kyRAX8QpKyspKSiU8KlQlvMF5lW8q/ggXkx5v1HmR4GPZHtlu9+DweTMrvxmEqZmeIDxD1KgPMDuEqVKZSbT4leBreWb1P+DBf+4vCHYgjrU3hCtibdi6MxfErqVKJUqVKlMp4lPEp4lPEp8KJUqVMTHjMzKvWVKg6NkBcV4oNmvQiYylgGrMD7JL6i7zDsH0IG2l5YwtR9xSy8ealeLL7hpcQiom0LLcHk4qKqEC7WBTN680CfpmPrNU0rjDeg5+mVi+4TXouy1B2D8zQlBUoQtYfEzBAuX9Epr7iLKPBHkg453jWV3TxDtnC/cfyS5+x+Zgc6D/4CfAiFXo/SOvfi+7PcFLF/zcuH1HfIEjcAlabf9csHH+Ub2n8yi61T8Qku5fiHVUHUqOsxuizJWlJma07bem3JKAv/ANVoIZH/AMRlYs08X5CVMSzxdQgUtLyzTMpc+DskobkamPFeMecSiUSj+dSpXmpUqUypTKZTLS3EtxLS8v1L8kvyS/MvyS/M7CFIo2SvcnoljYl+CdhHoguzxtIkh5JXgqGZUp8h/A8Hi5cGZ4ns8D4XLcy5uwZ3CmogGsjay6gfqaIpBthDme0oiExsS/4V4r+AtHyqmZmZgMsFT+5L6Urm14lQiqsKGWscTJF7mHJmLaW6S8yoaS9rZQZL5lWsEN76ILQXxDNmLuCC49wawSGuZSIyzbab8kU/ATIQhap6hHDUuS/DDBBpmX+SE02lrbr1rFbP4CfWI8r3EP8AcbI/s7fhhhkGqA/iUY7vdD7Jm9qVmIz0WuBVMHmoB6B+JqVHg9TWTUhzKFKdWeIu/wCjMce+O82gx0+/1wNnL/iZekw6z8/qfk5Z6yL3JXLiBfg/UQvwiXHwsOjWw/EHrf5ypv8AuYs/K/jwAXPofmeh/wCOI6/6YRsotjWcWxHC+lqNOdSYlop4iWVuSl5JfT2syiDeofDKas058X/DXwTfzdaS2XLhfi5cv/8ADcU8XUioCbMCynhcv+IWlstlszLZbmLluZbLZbMxvmU8ynmV3DtjXJAaBmwH3F2ksSoErxrMz1/HMLhcuWy3qXLlkHuFJTcJfBgm9e50DKJncl/wz4L81AvaATZMHyR2aicIbMvxL9y/EtxKZTAgHaWdpZi7tOjxD3gN1U7rBLgihR9Q2YVywe18y21+pthV1My2+2OiA2ibqnxE7viOo+6clsNInxBNH+Ijce4Yin5lg0X0RjB0dTbAacbRfvRzOt0fcbPHEoUA6kVussCZT4ja6LDUkc7a+misX8wJ8HqXTSCyaFpyNZHWG+QHELo1zBaH6GG1YsVbeyXnbGrMsxGsJ0UjqH0q2iy9TSeprJm1Q6KMOzRFqcftHm7lK4I6HP64Ha/VNDwGMh5WYe/MlhYOYOl4g/EP1PRwhIPDlxc/piv8f5zM/wDcx0+1/EV8gkv4gyx8D+Ika9P1QekH8wG1oSVG6i47MWp8gcdwcuDeQNVuJo764dLrkgCvx/YGUYRf+AzUsROT+e8ua+DwLLeJjiUc+CT2iVv4qVKlSpcuXL6lkslyyaykbDEu+lIDWQuUMNTZxpre4IxPqUNCQNjNIF9S1XU3C9SvFE1hOo5q9zc7dy6g+kzLc5C4HVJ3H6CIjVfmJcvUwQz21BOAd3hqN6pBjMcZQej4CLpKdkTRf3CytPucmUOZguWWefFSpUqVKlZlSupUqVKYDAZTNYeb6lnm5cFluZbLZaekslwgQtBTqgW0BswO07lQXc8QO8RDcjw/iJ0hR2lnEE4gG0CcwHct3leSGxa1KCEHOaD0bxIzACstCAEmINDRUK4na2g0bQogWPrnCfbDZPzOj8EZAVrP2wRiA3A+pUaErtHC4FCxsEo4gUXLk8sFQ4Z3JRZ4f3mCwfTH8Rj/AISsaPj9iEDpYf8AHuNbQdExM4Ukg2N4lGisbBmU1+kg6gFV7RV8ZnDWQr6xQCJa40Z1Tr9ovvlK4D9yo5MudINDNSNyCj3itOERfLBWuD+5klap+JhmuHurfme4D+IqOl+4bfRmQN/0RWv+5ivrgKS//CO1f/hKfJ+8K3OP5mo8l8pTmH/qHCJUXDQ4MErjUkv/AAJ7G2nMtcz1IF6O0TLABsB3tAS+9z8wO1emEP4aS5cuekvLZaS0tl/wtlsv+dSpXhl8IqYE0wI66vqNXAA5YcUGyJnuk4iJu7+09kApCa4E3w+4qgh6l7G9x4vsR5o+CG8AepsKdlwDVB5qoVugOmCBdO8zIAkFAwPU0wLyMOgHPZBT8YmBJ+YP8MTExMTHgmJUqVCYlSpUqVKldSpUqVKleFSpXcqVLSmaTMFl8mHIzsfcOZncy3MtlsGDLl+Fy5fjMFBRw76rv/SA15QdA5IPGi8tLaeJYBpi2LaPqVQzto9rK7qGSWg7lETwhye43ATsRSm9q3cxcy8BlDFbDWO52lPg2gCiMFFC0uYYO4fakCaRegg3BUvxH6jL6RiHH7o8jVx9DFX5w0xKdbsvSOCLzsKZer9+CQ0GnJH+E/Em3TXwogXOrEYP1H50fsx+57GH5QynaOj6Z9jxtrK2osPP6YvRH7mo5T8R+gJ7aH8zWGofiOzp/uZTox9t+iXL2/cdr0R5OC/EvHiDv3GXei/MRBq/sipvGO9f9ssD/uo7+/4Yp3Y/8xfKYAQo0TXDFoWAyL2fUMgMGyCYRgwYMuXLly/Fy5cuX/C5f8Mw8n8alfyZf8kuIYiahmdHNiCKcv3mH0P0RFgzRE+pjPiJYpg4W+wxQ0J9xJQvZM78VUqECWXKcJGmqeiZ8Z8ExCvAwYMuXBl+Bgy4Msly5iY8VKH+Qby/EvwyhzAN4Pgg4EHpJ4FXEtNoy2JltLly5ct6lstlpLZbLlx3AB6MMXA7swKvziVqt53uZmusN9lf5jhCKRq1rEgAcLhrn1FE9ritvUHDGvUJDaw2XUdAKVoj/lhqWrb8z9oJ+YzqYl6AShoiazJLnNj8xlHEsZSGD2lDcI/SD4cIYv1hU/8AuphwF+pwBb+YRk9ygusTZziADriwMvAQuAVLVsJ4NJNftNGImTVhK+If3FidxWXcf/g5RW3/ABUwt6GO4zQ+ElXv+mYW4/zisc/qnaj+pWX/ADcsfv8AUVdD/cx+B/EfuTsfBfmL2T9Q30L9TEti/Ey6DFfU/wAzHscetkK1dF+Y/Zf4i85pNlNf2E+O/XG33lU+mVsdQ/mWsrRX9MIMuDLuXLly5cuXL8WS5cuXLly5cuX4uXLgy2Z8XMS5cuWMslkQeF+XBowP60tIJU+NDEZPTMmHxOQZc1IJn7p0Qk1hGufiUNC/EqYg/wCRRW4D3E6PjBDIQZcGXLIJ4JcGHk8XPmHi5cuXPb/6AA9pfmW5lzEs4l8JfB+56Mx4z4uXL8lvH3/l67jKeNL+1/1H9GRtcK4jumPgbM1eue0h+TJcIKAdFTKZFx/nFrCCbcsqYKK2I5gXMqnAi5IuePKDQ5ZUOp8zfxBUmfrPx4tk6vMPZzBYcf4E6lD7GVOBNZ7jZqijXqIIRRGTnTEsNCuZt2h7YmIaZDQRZ9oacQOTlw7zhy5/c/dLBjdWj9IBWBxfE2T/AEo6XpDUeevB/wDHtHm7/ua7mDbjBjxd5V736jrqf7jzdfpLLzfpA/Mu6v8Ayosev8JQ+H+or6Y5P0fmZjiJ05uUaV1H9wXY683SbULrPpv+amlb/pYwj2cMFLM1t+UZvCDLly5cGDLzLly5cuXL8X/AGUy0FLcS3iKD4goLiX4l+PAyU8ky6Wd6d7wCQDWKNwwP9aVbD4lezwLN06mPExkUjqnVOmJ7RLaPQltgly5cuEXLZe0GXLly4MuXLly+5cuWy5fhfhfhfhSUlJSekvyXLl+S5ZLlksmJjxX87fAYMqp1n8RrgvR7Y3nUOHTlmigQ9Ep8ZoCCyq8f3NR63RDqTVHg5mhuaMwceWWR+IG7ihqgOZm/MiTIzNNl/ECyCh6/qIGPOHaq1/qLJa/qgs9aP6gf9IuXnZ1cwg2tNmIL1Eti+IiMusr+pQ7oIltpYRNCfkRxIJA5pDsuL/cyHuEXoKrz/hM7YP1TqRX8RV60x/56TNJOv+HE1Hb9zUyNTrNMFz/7iL737jv/AJMS3QXwP7xf+eo4HA/UzLhfxFfSvxK+4PzBUiO4/wCQmwVg/DF7KjscU/CGtm0/zgwcfrmBXLT9Msxc3ceprvKPqB5l5bqHrLeAvMtly/C5cufMuWwYMuAgeIDiHSCYLTUBRY2IcghAiHOds7fB0Mq7MpxPQl+Zfme8pzK8nhTgQQtk0wupar2JEsnuQD8iO0/qO1UUxttPSIGFxDgPmW5isuXL8D+EHgPOPBcuXLlwXgf/AIAz/t/AWlpbLly/JSV8a+Nf5c9vD2lnhiJ/2MYyhKcNa4jOxZIT8eJtLmHSKgYkSYTJbgx1iAu6gmly0pEI4DYQiFsBGsA4nthrwrhQMn3GW5mmJ9xGXKlYiimyV6Qdn7pmzogXLw1ZF/jiX/v0aOYoM3JPlmEXcmvAAntLBzADAUph5JohW4i11GNbMTEe39zQn5kQkMNaruFj5YWD3A7FdypPf6lS2P1y3rP6lxlb4n6mQ4KOi5P8T83+5r4Bn4/RNUlgl/e/cFB/xU18hAwpv/SD/o2jG5lEF9H6ITdhQ1Fe9L/BO33906PfmiydA/hDGvlSPg/zw4nT/JhuA1StcxUoEDLlwi+5fcviEXL7uXLlwZbL8AKCbMG2YvDE4iwDedyHIguYdoDmHNCXROqU4JXm+o9WUboggk3xro4owpvRj9H7iNn3B38iCI/nHLXXuGhQumGohP8ABDErB+Zyr2QpqqC7kw/gFlw8VPE8y4MvuXCBfxM88/jv38ffwpKSnMpKSv8AL94OCgp7eFP5v4/zdJH45B0H8TBkoUasveqmroaIxZ5xEujH4vLu97GD5toV39y40ha0EQv3EXV/HmZ49QlJRS6g5ve2oF9w3Mq/xKoJOiaRyKQUIa4vJLmMtKoL1wR5jAFpNmYcfVF3MMANC0Hj9RaOgx9w5iAELfe0HAxzKBUrsYW/LCtU0y76jmV3CJa1bX13MQF4fqIaqsPxAw9v3NOfmQMDmG1hct0jMO/1i+yXrtUw9j+oQDQ/Qny0/iPov3R37z9R30Q9jB+IKLhfufOTNp/1XlE/mv3BX/VglvCceZf/AAivgQofCx4v+KmYvQZWrwRWDRT8E7Jfyc+HmH4x/JKweYZ8D9rEq8EAsybtLjqFf0h2/iXv/CXe8XQkF0g20E1qUMpA3YPWBbQDaHHAtpSAlJSVlZXyAUxLOZXkleYwaaEeAnQjzEQ1gluRXUU8fUeSPNFN4p3i5bwYWML4LLly5cVmeZnnwV5qVCXL8DLly5cGEPGPNy/N9y5bLlszM+Lr/wCQa7+Yi4vcvvwtL/i9/A8BNgvGP1iAEKhjIQ4CxSgI5qJOo7R1fxSxq+6QDpMosXA04OcaMzS78s0cRsglDSj52bMvUfsgSjDdBCtojSkHIBwS4W15NJlgvQShOXhhKMqrnMEMTAJY4gtmLQYIGAWXxPZ7/mKLXWGoaH7gprMjWKiQBbba9RbdMf1BY3qv1HBcfuhxjqSoNJYpR3fMfl/rFhM/g/Uw979TRf8AFJdCrfwlHC/ZHb81+orDhxV3r9TB8fsjzyQzfiecixz+W/cOr/0E9BJ+Yof1j+o8rW2e7rmvV+iZiBW3Y/zPt+CFufzHs2AH/B4nP1gxHH70VhJpTan2gXhhJ+EILTJqz2gyn8D7wpNGU3y4DUMPKvVnCEV4nZ5k7MOTO7O3B98OfBt0OVBWqxGE1ifCkDLeDGXGL4uWcy5cY9pSXLh+RLQJ4WBsJ6Y8L7hbTzFvcp4UgefE7wkg8BJNZWBgks5gnhZLJZcx/wDO/Ny/FfxuX4zLly5cuXLly5cvwGD4bSjbpmFQgoxKNTZGKhm1t9ot515ZlyY7hipzhleC3R7v3O2WXcOlceOY0Kgt0mDd/KTD09oFLH7RvwJIJLji6YjogiumsvefVGXVtoVVaNKMzSVeiVCC0Cqsi6aiADJCSkRWLyEeIJSBcpNXpUKBd2IE9OAypx1FWwEfqDC1QF6xf9W80Z+VKJ0IXP8AaLF3Osiv4phOaf8A1SBeBahw4lCcD9zN+U/Eu4EqNiXH7pknMjfTAX3zx9aY+z+4P+XZFrdK/mfSCbcED4eMA0UfuI7B/ER/zcTLoH5nqWWHEEYvNILb/uorD/iJiuG/KM9EQ6nCrrS4hmZLl84w+aKTwtAWgwaO1B9k8V+Ea7J7zBFG8r4HhJIGAsFCAuSHaHYhXedv8DxAlSo+QpxE4iRcaase0WEoltEcR6x6RfEsbRUvFDSDK7tLOZzVzU2mhVQYutgMr3tmB2+iLM2TuThS51HxOb6IbggtyXielvmdP7hwfuK1K+YGAgZWEngO0PtCDt5DyKeFJTwpKSvMpzMpWVlfGvjXz18a+FJSU8cf4BjR5DKbRvMnD7UdYGZqbWsS9HXCZbrCcQg59QCc7+2W2WEIhTQHoX2onp8tyg4UN1g+jHbD0Iqa/iLufvYuy3zG1tmN2LUW4oAcZgtvBIS7AGrNLXSMO1+yy5ZpHrR+uIOO4qWhXcRwylGzcv8AqHtWJUWoJtC8JtRxvDS2WS+kHxBKN8by9q6zH2v3NOfkRv7TPEueflBinZFfvI69Kf8AL4QqQLlf1MX0pJvcp+IlC8BlC9Zh/wA2ZVTr+4MLZo6/6cTD1Ia9/wDc1U3/AFJWkZUL8ytu/wDghnoln8/8w+wPzMk2ms/5gnuofmMLo/ijWFjk9yTuy/LPgv0SlNIgucGBhdEfhA1kvD3MWXNd/HxfcXuGtQwPSiLQ8qXaqWbp2ML8y+PgPjxjuCcQpt4igyDg4JguYLBYvIYFHg8pOydhA8k6FB/0YttCvD4i2jl3bO6GZ4IQ2hKDwpwEeOPBHj/MS2SvZHjfceEmbNQPWpRuSy5fkGX4EDiXBlwYQgfA8F9y4PgMHuU5J/7EpsPuXfEV4l8IdIXxLZbLTeW5lpaX58L+f3l/G09v4veX8T+EEEXGVoaKGMto3uzYuaK4Oyn3EYpNmGysvohbT6Iv/THa+if+DMkF5PuU8fmFoIBhRAahtCKA+I4hbmDMdvChRUeiC0qZcNphxM2O3CoCg6ERNluBo6XFvlwom7BFOKvSYSw2ci2gTMg52dpSjAHiiVTg0/UsMm8W7+X7ld7dz8iBeq4+QpeL7QNs6iZr2TFus03/AHRC0tuFzF+yI4VhrAo2air1YKH/AFcdv/mYfaf5gvkfrjr1v3PyEzXn9SKzx+6NKb0fiLD3T3IfmK+df8zVOh+Saz4HxL8ccQ+o+odx3V/CGu2M/wCwVQcr/XA0eoPhm4Zh+k03F2pnOQ/GVn4lEeks4lka7SucQDuDwgG06Hjf+NHpM5l4CQqFcynME5ntPae3iP4Twx8EkJAbwW8R0WPNHmYluxHeMV92PI+4837jzY8mdyUb5Vunale/4jyxbxr7EeOJ1SBjYRWnTC2oZU4iFZCCCn9QdU+oupf1E6W+yVFv4zc+WS4QmYQhCU7SpUSKPvP2mdRfKZgH5wOh+nA4faiDAfKaZ9iLqNCz9wH9wy5JB2lz2iDVI7ghGmYrohK94W83CB5l3vKlMp8UymUy0qp7Yaan3LOT7ghs+5S6PuJTOgqkwlb2ClNY2hSAUSOy+WOH9R0h+oBx+If+CYwV6gZcxiG6P7lOx1zFXQPmbj6Ed5R5N0c+FXU1ENpxKsIt4iFstVEyh9xdBoThvMEacWI1NGYKLi79Rg0UXpHFFUIlIhvBtO37mSe5oe4NlgG0B6ywNYq0+C8b8gjr/mzDX/biUQ5pMPhh0jVfxDQ60o7XEDX/AHZgvrUHpkhf9O0XwP7mA4UV8r9EPJBwX0D9TPqX8x0Oj+Z3g/uHovzJViZQP3H5x+SMS7H9R0pvfUOEwH7IK3Yv5irrH1BHk79S7cn5DDQNHwj6CRagXYRgZulOgnonuSnUrlK5yuTMNblG3jdWdGW7ZThMtBDoQFxOQTgJyCBbIcpDlIcpOhAcysr5PCy4HE3sB6qJ2SNhHiDKxvBjx4lLCzMvRjw4wmJgVBRtjwI8pO4noj1/kg2G+fCoE3AXSqF1gIDZ8oOQK7Sxu0W7LoGr/LNF+2AmuO5DtVAMmFQ+YcIYCbW9s3BjAX1IKCpzIjQPRhNKPhL/AFPkjbRPhgWB9jBp/liMn3RNEAX/AAZTfry+X9SGmD4Qaj6Ero+0ln+4j1RV2fco7PuY5JjklG1SoLmCN0B3eQ2W3dHnTvRTdHWfZN1b5l+WHM/cHusTXMVYFJmn7IRAYM1mXBYoc6y00WW5igAd1ayoJfxtMR9CZtIsVV8syqLsIqr6NiOlLG6DaY73lLNVmwlRruPRMETZ1GGsFogXcxeBDiGwytbii1oK5MKwXUpyagmW4ikg0YGlrXEo9Irftjq9zS9zUdIqO2/O9MwLwv14v+LeYVf9kVDzDD2E/wCvxNLCw8fuhr3JpPR3CvsEAIWI/iIdsD9w0/eLtJiw7KHLufomXQP8x3yl+4Jjo36lP/AuYDhJ8svxLm4fzEBJhPxMsLo79wRSdnwy08n5SqvSc4StP8kMA1Ul6R/Muy7P14U5leYh3ndGXZ4GFIweSdk7GV5fEPZQgOVCILVYFai/MRC8gNwpwPKvUgm3lY+HcqO8kdyorhXci9B9zYnwj4DJliuF+CcN4T91GBMr0x8GozXFMJyi4s/44/6CO3F2YccK92BaSC0ghaphfpkv3vRHdvGJzS6Uok0UtEfGxTV/mL1aKmZvIzdfrlOv1x8cp/5THc+rwkxlUIerk58Uf0sP6Sw/oTKf9kp1PswHf7sC3+7A7Xyw0n2PAIP9kP8AcQ1hwoyXx4Arsw3TLaF8Tg+qcH0RXT6Z/wCHOH65bp9ED0+qB5/BB6N7CCdb4RbPvCI4s9DOsS3dqnxKVE6CM9RagNCPmNt/kiu6s1d5ozAp7iUwxDIicJ0wRtYFXNdypmr4hwRaVHzmpZKExneAVhlcvUTOIcjYZYYlMSJaASp+Sb5EDVZcTlCghiyHigVN9I79r4dD3MFEnqQs2wx30B4QVfUpbj90/wCysSyBWXBT7EFrz+mG5Ct8fumJd57hP5mfd4dLz+iZjj/OHLzT+JnzAfll48fqiR8uK+Q35mXKlnb/ANkp5C/co5K/ma03I3oT7jtXT8zYC/8ACOnn/bFfGX6ie3DfcIoElhhYSekxFjc/qX4j1j0nyi+4+0tEYjEe4j3EIluQTSojGHZ4zlle8OWHLDnnLhM5Zy5yPAfzdnlQ8dcfiV7DAgf/AFBP9o8j7jTp9o8f2i20A6eEnwjvsCWlLIS6BNMFaVAJ6BgmieGVP7pX/dHhLuxbdHmQHb85X/axP+xOj7Je9T8pY/tQ4H5YBsfMC0++aIfzNEL5mhfKQDRPuAf8kGwvuatyDZkJghP/AC52/SHD9IBrA3otX+SP+7n/ALct3vmW/wBkE/sg+78w3ftgW/OWQGqw3IUaP1Ob6pyfXK9Zcn0T/wAlKv8ATP8AnI731EdwfRLNR9Eu1H0S7UfRHcH0luv4I7h9Iv8A0RX9ctkvsy7almz8w1A/M3USblvUu0L2QIe45zHo3H0mttMSkNmLvF3n28BcVWK31BZSvSciWNuKjE218UrFuKhTFympkhRfb0QI0f5ig5fcNOHaX+J1l7wSp0GjDpjULr3BCmr2l420sre+0I7BrY6bwIgAKyh+RbVYq9jNWKk9xWPqYW0V84Y8A0mrWd5UlbMyhv8Ai4aKuol2XS9ItdzLnmfElFZ4/ZAA9n6hIdl+Zm+y/mL5D9Ijpf5TWf8AiTNuV+2Xa/8AFRdZ+6afsX8ygRDQ/wDOOgF3JKxofsl3wUonJ+SEImUDA6AWDs4jnGSyvcQXbY/0RhhBGdczkKksaE0bJt13lpNArjnvoazQ/uhGRUXmE2Z/mXFKK/Uw3Spl/wA0DwV1EsG8BVBF2z9yw96Sim4QxpdkKy/mW9T2lVqB7mIucQbpmVbQfEFxBcSxqhMGIIq0ISYZRD41SnedkP4hyOYzmcyF18uIkB3fqJbfSO20A0/KLNn3KOr+4p/ZLGDeMssRL3MG5DWWumECjerJMZO4kYEbhLNyFltwQQNIu2YJ7gYDrBP+ii7j5n9sf6n+CKiv8IRWqfCas/DDXj2jgfuBNH2T/SM18vSTQH9CaI3qLf8AAy7NfuC7vuL7HzFtqFdpKbfzCfT4fB/pJX/WR/1OVbfxKdn4gWhfESzV8R0C+ibJfUD0T8Q2LfBKNn4lef2JXl+EYM9oXbQU/wBEU2PjNG+rE6fVmy+tFdPpReZllf6J1nxOYviP+snOIG2QQhc4IA3ZLnESEr5oTFydcl1tRwKg/ANQQ0N6vwZ6m8reUy8sQ6Y0gvRO0vS2lAcss0AhtRXuAzk9weaI4/zzaSXo34lsBfTn4nFCb+YzZSS4QynC7W2iV0mJ0g35hnKN8mDFogVqWPRE6JNV0ZFBFGpvAokF2SwGvBWspGxwnRjYRKmOYv8Al2O0PV6o2KKnqVMYHDEtEMUvE1oHqOWINBscxLiFWtpGGgxomszppuLJdNYF7gLzS7shhgMKXH2ne/aUL0hfAhVU6dhFugCyDmjCd1QXKsTURlvMq1DGSpZLsYuFGatR2hKlK5kymOkjniUkitHdKQQNBy3Lg1UNFEAgVws1csNGY8ogxTJwoKmZgLVSuIi7aDkjVh1RpmGTUYA5WuGY5YoYU1Qtar7lNlruKYc7CFrP4lu1vmOKTMg17igEi7dQuSOol9yolV/RDXU6JS4bxmAFv7gjIlAWR7TPmbiTmMUWvsjooXtcJqnRhQoBpUxU9Qx4/cYXZDkIHMxNZZpjjKpuFwSqJrWXby7eZxt4N94wrYuLwS9GXpW8GqjGm8CKgd1jnCPcRUYJYYVpU2mxZTldGVYl+5kqbHMzGTm4+Uji4IqgGhC6pDiXgSb0QyAaIJjd4NWAhTm1mO4VzUxySjmUcz0ffgpzPhPU+56EvAGiwdAfmfhWU0E/lNJkaKWuYDuexKynuIbVfEBVj0z+iwq4mzHzGajAmX3E3GfEdoPiOMQVpJBjJNGE/wBH4NZ/dMivtjtfZOD7ol/dP/XlH9kCmJgcG7i5ftj6v8cUzNMVf0RTX6TefpG3DX1D/wA0F/0h/wCCBefqDf8ApCr/AEjP+k2X0wGrTslcU6jRz7lyTWFZqVSaJDPIbVEN8q/qn/hR5P1P/O8N2YNvgrqizQe2U9heotqrZFnz5YyVBDLUuxNack5X1o9yo+mz8cEhpRegR0NvREduIUBHeHR4vzD9h5YrpCkVH0xTn5INszQERX2SyNW3sqv1UXitEeyUKiHHDELu4OV0czMDRqEV/MxMaTTMNC9GXMp6X9R5n04Ou1kNptkIy/U3DanErV66tf7jGz6UOGBVQtbENkPYaSm/YMo4y7kJakuY+eHVPvYkc3LHWvcRCaa3/uGg+t/uUf3v7liFBqvrvDmTa0f7mJuCX/dAzJWlsH3CGjNhf3AGb3AP8wOfgKwQYHMFlL/6cQmo3AX9E0WKWM8EW9IHP+qKpj723+JeHqK3Nqi8ZCtHMO/8otp8ML4Qm7AfSI/uhBNz5xG9KDP0EayPupZz9hB2p9pDSB8xDQvmUf2S9p+4Ds+5zGAzsl+If+KFGv6hy/qdr6hz/qHO+ppX4QLQ/UKv6yjT8Ilv8EEUJ8QTNfSCafTL/wBKItARaUafZlLAvmBYHzBqB93F1hc6xTCI9qV6PlH3GXTtgQJkjSDvBIW66RowJYbxHRjHonAYE2YmO0L4iNX5h/0EBqIPRvmC0SHZQQgdRA7b9x2H7j/vYzHXSg2RHZK9iNaxHnB2gOcJ1KDqAuv1RRSfqWf9YTT8PCIwkYhJFJDcPA7ZQOYrLdy0XzLG8MHMrD3geGGZpihpl3+8Js+4zZ9zhaIaI6umEHgcOjNmSjaOM8O3IuSEBlFu+0Ya21u4wARMw1cm3qKO8UnsxWtYrnMt5jcz3M9wvuC9YK1xMbvVQAwTrWN3CLVZMMxa3MQgMSlZKB1mVGH3VJs5e045cSso3mQLxCUh2gHi3GikcNiL0DAal1PuXVn8zTPQl1f1ErYL3W6ymKuEqFsy75jHSV6IgGlfuV5H3mWZze4kn7IbCN/T1LiasrazC7MawMUI6rlmHy5lML3jlg7prJve0X0XPDwpCo5GXwpApd/ek3lZmjCsGAsw7XBC6QmAErjhIBNTHcLW11pL8zsLmvB7UJLfAQPeKauCPoxWKOwxnSS7Ni4Zgj5rJlUKdVAaXOkI07UtnzpE4V1V7GJsB7Eq/XYnp6gjtU+E4x+MF0L0YtoyP8Fxbj4rmpfOYWXT9rP86M2ce41CsakEN0XzNoxX9EJ+hN+0Pq/zN8UC2ccqgLc/MBs+4P8Arg9Prmz+iB6H8ThD4gfH1A7E2BBfBMNTPdYlF4O2XoKx+guVIZ5mRAHTEUUPeJoX2RSvzRPdBW/sCUvxwj7rGiD4YLX8s3f2oto/EqaL1J+OUJG/sFG0XuH95wwIH99NBB0wl2nzNeEf7fP8YQ69/U6K/DNCXqaIIhqfzCdj5gu18kt2H1M3+sd0/DH/ANE0qCefqK8/Ut2+ksFfRFHT6y/T6mf7ahbT7kDb9iK0f5S3hflA2Gvw2JFf/RLP6/CL/wBhHfPsj/4k/wDAQpf0o7oRbtLnCOaKvWKgbH5hvD8w3PsgdwgeoTRMNU/FGc/imu/jm5+gn9OE1E+Ccy9E/wAKo6B/hgG/8poSoA0F6IH/AEwenwk/rCDWsrRKblBQfMAfujDUuhNZjBB6m2mpkm33R/2k/wDWh/tof7KH+6j3Ugdsrba4CPQZE92FjVlm8pAOqJMtLO8VIYd2KtmZbNQMZM2U2NTbBlDWrtMkNMcvxKQP1pUwBnbIXU4NwSLQ4LTN4iQia4g7guHqBaNstcFnUQ2F1Bi3cGhkd4Ogb3uGtun1CZKLDldJvU4dD1MnualDEobomA2lqUC2R3+aiCXpF6WQ1JHy5IaiXgm+JklMPGJbQYmo+yYOxKt3u4qvhrY9xvazHzOIg5So6lb/ADKdZAdFlHbeHZpFQcVTU2fiBAPyPaVTuSiixRpMsq2uu1+ZfABzwTUBwt+yArgMO2j9SsWr7YVZ/DHkdGl5YgTV+MN/RQWz9sPvfcbo+4TQPiaB9SaB9SaID4gcOYSnZKtyJwfUs/6Q2Z0QgFaSjT8YJuh/7IcI+YM1P5gOtvRCvL3ANCX4CehB5kVrKdZ3TiJnao5ZvQ4gwi5Eybf4CJWMEbFlNLjpZDxQXjdHEL4Ip+yFs7jJM2T0KlWy8KZ9JSEuvc0jbv7VSI7yejcQbxyElqnP+dYqqvaDEadRYvlPtSH4HsDkT0zZj7nAvln+wyqCtbfEddN/vEQ/3iWqYhq34mgEV70o2Mp2wrZDwYeGxx/QiWh+kp0H0iGn4ZTovpA3J9EQ0X0SrR/cRsvuO04zYgO4Idr7Ytp98dj7pfoHwyzQPhlmlYXkW2EO4nwRb+glr/hItrPVJHVSL1jU1+9FNfvR1D32y3X7Ja5+2P8At4tYCd4z3gd6sLbv1AO79Q5H6h2vxDgfqB7vsh/5k3Z8zA7HsQOpQbUoA5H8zeRYD1EsylX3JbWJ0Qzg9S+E0jwG6sr4UcuU7U7Wcli92XzLKhVi6d0S1rf1LQszLGoatUrLTDdeMBDHbmtojrFDW4x6IfW8Eq/HRtKJJtG7CksurlBkOEucOHJdX1AYJBxf5iXmMASqY3hGzKxx1Ws7daF9Moqt1REZV1pF4l8dJVuiQKAfLJupejLSBpv8y9EKhsTadAxKv3w7m+Y9mbjAFUOnMdTBpuB/nwP2wbCAMDDS/LDeb5hQtzcNcCj9Zgs66W2bJ+eUWXdfXNiK7BEgEmMf1QohSEymKYA5Yy2iIgqDVraVQA4XBCzpPsZhV1lsI3LcrCvbRJ8NkVwaFtRbiXbNSzvRsxDHL58qIwO1blDSYF6kHEOQzlR2mbp+iZ6fJiNdfkES1+BuC6W9DNRHxOC+2Vfso6BxN99EYByn5h/cM2Ye4cPwQHUnohuJ8zLd9zGAO9zog3l8ARq1Amqs2CUIJ0GLwCkO584Kal0CEVPDdFXYGi/uWBRglNLigjRl28JzKlH9pLhQ5mpH2IqdYO4RwpK2IcOY9BuRS/UVZuu1llwybYAyK+5gBXAOxq1BMEIqabzAXYBwb6grkoBdWpwBwBL4g9t8I39RXDDhjgDe2J6j2hSIU/RiNX8Qb8EOGP8AqQ80DvfqD8wnbtDj/EP/ACTs/U731Kc/qV5fUG9X1EXX6ykV4xLbwQhkiV4SvZK9kBHCV7PqZNH1Kv8ASdv4lO/4nZ+IWGX6gVrCbhNwwt/6ir0fuLTH5n/Fz/u4Dn7l7q/cKdWZtUGcP7lv90t2PmUv75dr98u1+2Xv+aXf7Id33A5YUY6RSQlMIlf8mAFjSHcxVpkmVtW1yMIeMOZccSlcSqQbqMFoPEzwlMQwMQDBq3HQd4A7mvHqODqoaA6mor8GDDXhQ9ReGCABMIi9Zd/4ZhXBc+RipqOeRiUtCUREDH5jJ3KXTUOiMUNVM0iZasoelDJoOFqlCca9TNDIj6YeFgz2XGy1S9RoH8y0GGRdGpIeqRPVCGFBcmg5mQBlUOCGwa4ImuJN7QijPEy90wJ6/UFM7SzIicYbIRuU34irvSIZykQXF9QgCOExNWnP/iiKU9Da9My8NFplBHYTXywHgQLqGr+Zi2Dy3npCKtGkOP8AK4CehvxMFK45Zz1ApMZWwfG04/0AL4jabB0LYV3Pnn+EFPvCrn5jq4L+BZh+i1HVB3HOHeZoPqRfQPiOkI2Z+Y6o+5/u8eJDoRmwH1OBTvEFofco700S/uBRu7P9hKsrU1RGAaEG7QTAUR1gG2YlRj8zUJ2iNj1cVFPcAaODaLV+g0IplRRFgsQTxVtZUZiO1PUdYOmsFSdWsKwalegmPM9kLwu32jlE9Rj5pVK3RFsWE3omnxMAFpkyzTJGiIiiKeGZGMDiWvmUpdAoh9SlDNKKzUdcSC4+pQ5kqRFALKYQpTkJRp8zP/UjtL7nD+cr0P3OKdtoUafRFdB+JxScBRbxi3afEW/1isF9Y36/fD/Zx3vun/tS3Cluw75a3j2eCxBUxgIxlXAhhiinBAHiI5J3EryR3tEeaXbxHioJRKcy4QeWdYWgzPaGFxAWWTQwfUOhtIDuwaQ0OkRk4zJcKppqUiaQKT6iyyxi0XGRlJS5m4IDEBRiVPqIQFSLRRmKyUeNw3BektC/tHd25SswBALGUUGJQwwy1bCVhVtFyUOPQQrcPRzDHJ1ALEJYAKepkjKNmUbhkhahyM6jGZP1iWjch/SEl3Yy3yfxMl3dQA95by/42ehf4Qs3RTIdY2G0aeiKB5RWG6JXzA3SFiRcKatYqGi7hTJqV0OYC9YS6OzMAVg0gUraB09oHhU3laxWIK7P8wP33kx5hwH+IM7bSyuF1KVaILZNXPgU+JULUtjnaXQXIVUGS0f8Rw9y8OFXSjm2IYtAP6jqcma3ioZUJbcc9w9ubU2WMCU4fxFbfwR1RHdiGuD5gmvDc/zF1I0mopgTcBNFXxLmE+YsnvGOpHwJzLuDFQOpqilu1wzaCVia9DSE4qJuFlmtQu2MwtW6Sx8FlEPRGrAXNN1FEUArbGVmipzTHsEMXuwh9Rpp4ssr8IqzJC5rGKODcidqCUnGhn1cNwKe5nzD1G+GOGmYIHj/ADEQU75BPqagTZyjGe7WIvZPmojpjZbJ9tOT8QtDwXafTK6Fbd77mOkwawh6K0GEC0rUVDileJTidE6J0E6J0TonROknSeH0+P1zt8DFkpzE8/mIv+0p/wCojlE8sT3MSiL5l+Zbll+ZflgpbmXZeDlpbme8x3lneCu8p4YK4b4imE+GaNNo0Q+37hvU9sN8PwhvHBuhA9T+YBr8Aw2v1gGrxqj/ABN2fmaWvuKCvswSNEzcXjvMCM19RLrvZlqMjMYF38TVAz1AxWptC3iQ9GD+wEdksuM2ssutEWC0cxQsDRhAlxwTHBXqCovq423aUYta6R5VkrmffKBeCWdAKlG8tOuIJ4pKC2IJVW2iwf6TGNnAAGD3UHUtT08RAQl64pNprI20P1CFRL3+oNGtyy1yMjMNO9XN3/6YT6n6lHYT8nia1y/cF6+03nJGMF5/RD4AteSLU5jtoXjJvcvAsoa1NpqrZgCFJtqVpqYoe3xGOmlbuBiVUXGbuJDq70obCDaCEu9jbXMugl9DpNUYDVVFWLLQ3Yxs2Lre2e0gxd3OO4EfdRA6kbi3iBRut5VlS1zmEN0MNlAWKmkBMUiaLOot+YiG6yM1YC2XuJcUjzVJqzc5bg8QDYgOficEUaoRTysr1LF5iv8AqM9Q+Llo9izGsPWlgH0aioI5EshXcbAIcyvV7npMFX6G/wDqaBWx0J8UwRtKJULG7r4Lnwzy0yxtpF2ZYOBjsjhIvQ9iBUNkKbpGblifNSzNItZVbCkB+AwwBEh72KqRFpvF0x1PdHiF7a6YBSThXFYE7ivE9J6T0nrL8S3iJX8aykrERPEZVFx5o80sy2ZhwMG0b4hpk+U1AfKaEnymjfXN0ntCKM+8YbvvCEElNP6bgH6ow1y+oPxAkevgCxpPnQ1B9yMAGh3sWXNL6l0vTMF0o9GL6j8VFtYFNT7lN0ztWdTAoBipL6TY/rFufqbV/Ufo/qY+Uw7UDrdEz8zOobgrdjerrKoTAnRv1Kqoksow1FWyUwaiC3ow4YXDDdgPrBf9E3n4y8VozZEIqq2IAKLsRaJDQXrDFUoWDEaJBVgFXMFRUroiOC002TMkjqKzGYPoX1cXq5eMQNuKsgvzMhuwFGAFdB5YmPkmLZ36qYGjbGYnptmy3n5EZtrCn5iwvUbjmGBIa2P5hBnFjAVwT7/KPSlZgr3QtZ/oglvMq6eUULArdUKYdUIKJsL+Jh05ufRCzFNWl7wV7m8YADL7hhTFBqSt3RU4XsJYMqpHUHs1G6V9LjSFYL5gM3YFviwrWGIqPTHaHXRzzCws6VE6rYC6diFS3VpoqupqgTEe01YGmmzhDyBKtlPUPJPuKqyRZaU7xA4T8NxbqR8pMq6QRZZn5hbd+iXaL5ZuQIWGjWhNKQOCbhCD2WAbBAIcIG3qG0LBtcTlVnASougSv3Db/OkDPxTL7Re/cN0sqejLNaE7kWFh0awSt0AysAMAZzwe44EVhpg9QUMTVZXBDTLL5nw+DPlHG/H3z3mczMcuMxYvMCbw8xgOmzM2tMrA20dYrPXkc9kbUezIPmJKAzQ2mZ9PZMEng5I3HbhTKsG67kOzLhqG9BFL59h3Ewv0qD5nvK8wMpKg3ZYNo/og+i/KaEny8SmhF7JqhPYIbvtCH+MkDlAf1BZXu+2Gu9aTXeqBD9yg8KCfvFYaL+yVTgenpCLmn0AluvwR1zfLO2+WDNH9yoLE5XyynUfYlTUPZlBb+RKdfjFlO99ODuHqENl8E4V+agG77UrtfZc4z6naA9RyI/2mGsX3NxBTVhtkD1k1EGyGDpGAaC4bJh/5Iqvwpsvpj5bsfubQCnXuA0zzUxNU2yf3F10RNY+glcksuOuY1UFHJKXDrAu8JEhqPHEAQ1WZhFhmMWgL1jFrTqhTeVoFpY06KjR6gB9x1qJteYBKZgO4oxmJhgIBTDPxS0IqyutMxAArodp7Y/Wwnq2uiLJWlzX0n3qG36RIMk0avqKCt0GYFCIVXEqhhYuFxMisGPUOFQ3FWqsEY8D1cPqsBTZ5YSAlmU3Zzd+yIYi2/gl0KTuXuwzAGkqW5h0iQkelRINtFbRe0NtOAIDvjR2QStBNIuBbUXKu7FVKvRM845aQvFdBHPucDBvR8CL/AHlDhMeKo3fumKljGVcAC8Smtc06EBgEC9RG7KDZZbsQsxXVgm0rliaBZqwHuYllmykL6FQ5ynYPbHHZP+DdmlR2tPxGwx2w+0ti7gxddzvKJW2I1R8tYKAts5eia9o+yTNjtHf34zUUJng8F/7DVlk3MVTPL2OUzzTmXXxy9xbxiJHLpeXiBRvIlQg2nQz8kQumb0/JFCL0zkTZuckW1DcgjAe3ZxqQM+k2Z3ZNCGCNgWDPJEGqPgh+woaD3pNoY/samAf5pAv1CUfhBLv0BHXfgjrPum8X5TlP7hpvgMNB9U7x7QnN8wlD/LZ/hO2bz41ORvqH9BAiWntAnG/uKf2HDYPsWUECvp6Amwp6EU5+OXr/AGJvF9xZqvuWwKo5IC1gHWAdWAbEo0Mo0MrcGYMTfb8ZoFeoEiH2PaEP3AJ/sr+pXpfQspyj2zcemSbb2wQLRMA6T2rBH42DafQZvGevAQV5f3A3VAss9oQv0pXmj6YcXFy/ZKalpCOjFZhzMmb8JA51nBLqigHIMHbD4hmeiYBlOUn2QVcthQOoy5YKbzmEqcxWw6GUB3Fl6hklgoHuozwW0NEvCQellZYlVSbOZqCO7pQXaOzUJaAhQUdy1CYth0B4gy2huli1nvE2NXcQAomkeeYwxLBvgxKcoUo6wFI72S1CsrMXcZ3lcqjqQtmodIW2h0gG0HeoDxAcQHYgnQgdoxlzwof2gEfjy7fiOt4ihHV3haKtGdE3KNihBFql3WbBFatCWSy5iwRVElCtfUAYZVrJ2Mu6U9ylrXqWdb+ZQ3PiZ6faF7oeiIXAqN0BFasFlhnBK7Wwf8R00qP06Rb/AKhFHp5/qQJ3nkRmCfHEKO9BNQf3Rmj9jG1ojl1gMZN9AhJUGugepeVHhEFVD3ZRtMdaJgYl4ziXeNJgxrBJcoPgrjMzXrG0yygJawWGcdRggiCRxzbsI6FMshUg4dYcCbiha9kZ5xGR/EVXBplg3DCa5hpx8QzDT3KND5IndRtcwZ3SJ0mKf8JZum9ObpPUbj1gSr/GEq0b3KWr8so/aVn+7M/xgJZoXoR2j6jrYnUiHWN7ZfqodoGVSh1hzyreU8SzxK9iUbJTsROd0vtf1NsnxB1z8oaL5iJ4exEj7YSx/kkq/RTKtVCrX0wJXp7RnKfbKv8ANMP1oZwB6EX2/WJqqhtqvzAbqYwhqJxkT3iels4n4i3T8IaZfUOVNUp8xuiR2rL4TQd1HrYddEGVaMy4pqAdIRrF3h0fJEJdv2QQgK5ne8Skf2h/soL5H5gaGB0YWle2CNRjgnIPqBbnxNleJ3HuEiqcET1N5xCAOPkIxZgodLplkgAR06R0uMoNKP8ASFK6gl5DpfbBcaa1ZWvNGEolY1bjtiu8zElefFQ3lABw/MRNb8KmulrWFGieIIyojgAog2A6gEoyuVNo+JZzNwrtma+ATfL20TRIbLZ+YLTiAfpLsq8jBtoicjCQDSV1UatBMs4/4lFR9wBqQ28S7Vy7QWU6oeoFo3G+8o62m6kZqP2mrWu4YYAhTVX1BNC3qPZpF3tlJbiV3TlwRmWNwaIYkL/u5ZOmFmI6quZqz4jZgIjKVwREa2H7lMGsaR75lWSYG/QRVXR/2QsdQxprFCXjxdHBzMOMEFbajo3iXss3mVhrbhnrCuqaRcrdZmcy8Myi5T7huJj7eYkQdy2MhBt2RQfhJUwCBcmqSQLbkUBgeahTVm8wwdokFB+NepTknYSvH0SvZOglePD3PH38RNBg2ifEB6SH4e2W6+xF9n83Kf0kwLUepr19QCf5UrDQL2IgY3tWUyvA9Ri5qPQR1H2RTX7EXUb5lm7CaGo+5Z1Mq2SrecaZVpPFN+j+oOwvqCbEv1a+ZfqPuGugHX6JuUg9yB2fLDac4R+JxqVynvEdBnUj6Icn1DCV1S4WlxGTu3EBr1uJXxGYc4ozC7cXGxFrsCp0ajoQAq7hVqEA3lG8qlayneU2j2nvM95XmUluhKOWvLVRxt6JiXL1LVlhWbOZSCkUtQwhFFotWZU4ll0iVXsgrl3aHFBdmD7MXzF1D4RepmzYLVoZQPRNmxMdCWZ2S3Me3gOYfiCS3aWsBaEHi7zoju0fic0NrC5ag7fU0YfLKNw9Q+bm/MdWFhZsSmpfUB/kT0PUZwJwTN4u5RlnommC8uZSxQiusGaFS+xbBu7qVaUhG3SJMV7icY3VS3SONgjCI+/RLXBNcyx7FDuABa+oWLK0Ba/EsmtkGr+oEGDLu+2LUBht+WIeytPQjdXxKzBUKNZf/kJeItRSwAsucvxPiStPiw6zCG+aJo9TJUwu5Uayzeaoql3Bz6j4jEKCujxHx9GM2+d09Mt9YdiMO++X+ooObEtfML6y/ZFKyJeW5lp7z5xcvxL8S+EvpPYlQs6wDdYA2uCGgguA+J2VOzFtZZ5Mrm5Tx9JQcEvcJzSS2xDdY8Kzic4JF/og6T+obUQ1lPbBNB8w2n4IDVPRDZP5gWjfbDRfJB0DiG5iOoI7lojusQ0tHaMdoJyo7xNvf0T8TSmr++02AdBDr9Sz8CTc1CQfgzNgblNR8fueT8FUah8QnLiK8v8Acla1dwWnPTQ/cvUWBhvM3RDdcNn+IjWUvOZk8h2Yhwj5mwR8x2H9zvfc1Yh6Itqs7mKbjDELK4IasD4fcdqDm4F0Wy7iNYjuuK2ajupG4nRANfDHAgnaU2CWdJd3l3vL8CS+pbAWHOEC4hJ0uCdovBF3h7wEBxAgDclSX5mrn3OKG+nKPuV1afEFWLhAgXEeyviUSgdZlehfcwAnoiuhXuBvmXaQA1gbfJmepcDiDXHomkQ7Y4He1v1MADT/AFxm2dlx9TiTXnMfp7hOfzCd/CRIyeo6+uYKtfJX+o0ENDd9EuLxih+9h4sxwTQorqU6+A3DTE/6otdsW3X5lBAf4CKMyiUJMtX43GNb8koHcxjxLyWjMLZi2TGK5l7isQeYiO9xxF+J0hIBQaIwAFWLdH9xwGJh5PiObqX1f1Ou7Ja+ZZhz4plM+SY5mOZjllncslncp5PaVN4HmVb+YpFtoG0i/aUpdr+Uv1rDlBvNge6gG5gWkgdJFdBldhKjJPUd5MQ5fmJ7Y7ZitgTYVF4dwhoj1EW+uU538lT/AB2ER+an5fKbmrj4Q11HDDXocrOAG8/WyBqKjpiPSvH1qQ+UW6r2ynV8R0AgWAmiVB6ib5J/cE11M19ucSLbR4J1S3EHPsl/Ie6W4nUy3EvxL8MvxFuzDnQci5TvMYx4YqU7wWoENckO9LOkPEJeWd5cqWlQgpDtKcyi50IJhJI3QipyQOIMAgagBMJSekux8QxFnJ+YexbK9UI2HrCUlgO46Kr4oh4tn2wswTDg8F+h9TcYLQvuHKBNo0WoHLMONuoqOIS1EF2ywUTjX7jxy1VOJmF8rEdMHM7CIaufxBaHfT7mUOFkWt0QAAAbGhFQiwp+d3jBI506HENcvUPj0TTlYTZDaKHbF5+osdhFo/zLPOdpY6pf6TslpZViOEwS2pSMzY3MKYNckremUtcyhTGM/cLER4iglxAVvKcQWsgusuXaQRoySpwZ298kWUmZHMsGaqmH0y3me0pzKykp5rzolu0p6DBYNvUE1gO6gOrDglOxANifHi+4lrCWrEIltENCPAjtVFt4pulu6zcv0M/EE5++RU1IeoROmdxmfSs2y+km9jphqdOZuDXCflrEVj1UaaR1HIriIfmENefbNca8R19Zs9+4aMx4qB/pAwto7mPtGbhH7pvTN0irzFMVPWes9ZltOxKcSvE6PNN2kQaEccEtwwTaCdoW2gOJwpvwmwE2JKNDLrRIrNajbq3KldSnknsyjiBKgTBL9QuBzCoeoJ0IqckBvA4gIBD1Ll+W0uEvvxu4F/3NPeaQPxHcfJhUpOiOFy5YmsRwEqls8sqMGPqFq+kuYXAqHqyuxAN8wqD2I8XmAIQ7YiJA3VEuG8xoiaMnWReqVjUl1zmF0Tk1liAWzRIUVszADUT9pgh4BUQgeluVwEbtnFDR9u0EAUflhmuCdCiD8cy9jTmECc3eXsQuXlr7js+TOpaK4IjFn6Sg9zIly9mvmNip+CaoWleSUpmbcvEz6y2GBH6MVmY4IRLGK9tDaFGCN4quAXMJNKNwcPxBAi4Nz+pbszphK+7A8w7pTtK9pR2JYbEr56R5Izq2ieIwwW3jzM2Vs/AITUN8p+8GJ+UOP82J+Eiob3HCTe6dx1u93N0uKEwPwJMER1G3vVP1hZ++5K1/cWbmTjkbqhG2ZuDNWzNms0IfUNgxPBAayXv5hNA+4nElu+X8sRpE7xbdim7PuVLulz3SzzLT1h1nrAyhKvBifEpl3ME7MEwvOmHWB4nSBcSxKG8QbxO0oingJXcq5UplVKLlG8q6Cy1/tK3IRd0GwLBWkj8ETdgEE2h0gIECVUxKeFsyw9ywlJct8ArglVUVbBeq41lzK7il9cFStoXvWADCcuCVLH0TE1WKUgMTS68SgxiWbV7iNTbDG1ByzGHWi5A8GqPOSOFVnxfwRYI4OD4gDSHxgkxAuZZKNfomloHQNWBrNmxh6NptZJM+xgQG9E0/cxkhZB+gNp9X6h7JdzHf0jPOkIGNOYZf8QwQXvjmKVwRPSOjE2CbGdy4Y7YYBLWpYs1PFnNaFlljMQLlsZxuf2wpT4hsXuTI9zVTHT6ihhR1HFFbEww4l7lmI6xm7rKZaVK7Jg2RPbEN0Q5Y7BHqRXBGZpBfE1LelNdEaCfvEz49sav5eaIvVT9MUm6ads3+HJOsOQj4/HzAegjS/gJ+pbP3/Ju37YbBRGifE3xNsEdqUHczdJIbG/c0YfUA0/GBxGTiI3KU/wBY8x+Zwj2zaqbG/qW6QzQ/M3Ko6pRTVmfCztCBwQSC4h0gCUeChtGScIpxFRtvMvA6z1iNITovqK3fUZDkIayBKmQR3V+oo0TFNASzqO4sXxFdSqikTKx4Q7RLbgl8qexhw/GAtCiEWu6sD2h0RG0TeHeYIMzxiHsgwYWwFlVvMEOJLJSyjdlEtXBENImqr3Nht1AmCPc1VrgxMygdzEGXNUfcYWB/zmYynXlmJwul5XxDcUN1yyhd+d4wBS53iBb9sXob6Q2+uu2W9n/nSJqycGiLHpby/EQftt+op70ZjpLbtRHSH7mXSYLwiVeByw8vsugdcykfNG69G0I3KdLc9AiA3tKNF27Q78jvDc/UtcBRFXGe4XZgZ7lkFYh3mvqDWv1FeX6md/qcErFWiUKv0Ra2ws+EyJpF8GG5jKLn5fBosoJWy8PEMKmHO01RaepZneXFxsR3mEdLhoVLNcxMwNmAYWQbjtYYpsS6Doi9E1lelP2iJuD2T8pMftNn9Dp+uzNu/wCZu6vJHSriwhcfHz9KSakvQn6Js/Ykm9X8wf8AtF7BFbkORm6gG7B7QkA2MHoZwn6gulIbqEAf5Ew1+kFraLn+bLNk+5Y2Pog9z0QmgvmbD7xWlE3D8TU/ulrdZTxLNoNBPMG2g+0VrF7+oV1IFrPchsSJpJwBLNaRLVYDQYraLNFLdHB90FhDoRc2N8TL3wVYfUNofqf1ZHSQE1p6hugfE/3xG0IwGybYxpqME2lWwSrfxdjExBL4PxK4y6FNVlW1wDQEpYJtBuuIBrAWywOJ+BMb/SWcLBrYJl1YdFguCBywK2meJnmUcwriWG86QNAqagzfSvc2C/1AGlHog1L9zV2K6VdEq1A+2EVXW5j6g18OMCC1U2Cf59iijoc5lmBRX2QGudqNkSHQS3TwY/aHoB+n8w7VF5uWQPt2WInPrDRqaq3Ok7sG6Yh51gj74lFUhDfRD7GVkhkP/LA+MgFBMa8QIzSac/bOtaX0hBYMD6IePuU7B+WGkFE2wxzFDBrM2cs1Dr+pdnb9w/48af4m/c2D5YAW/BFQ4I7HBjBXMoigXiXLPtSiiZGULMqcpUpszFNF8GIWyn2lmTMiYMVPTP1jPoi0x2bOkaicDePmCQ7S7eUtMCY9uO7nSYT2QR/4qNO9UmmG+Jq/j8gCmetsOMD6QNBtYdoFDjgexAtiFIPAgOGC2XzBeB7YV1Kc6fRAecC3/LKdicwRD+k2SxXRPti2gEV2HojrII3PmYOlhFIV8gNtDihwQW5CB4gwQTiHRmGxGmyO8ZXZm6HxNGR7gn7KA0PiA6sg+ftlGkU2D4msommN+pZqvcV0BBdUrMWbcfUpv0wa6ojGWD2I3BLNR9TVR9TnXxNij1MoqYU+gEVJ+ON1H1NsqW6rncQO76htj4ietxHSOhBQcEHvK9WANE/EBaAitwSuyYYLS9gEpaqEHWHWElJpp4smO0958oJoXBXj3NwrAgG7fqIHEB/tlTWGmLHgyeowRACxfB/UOUB8v1Eq396fUpYOqAbCt2JYEfiZQOjL9RrijTUeiLanw/4Ivb9Lo+pgSY30Iiq4tP3L5Jd2vzDk/PgggnSZRXw4DEeblDtYHvgNl7dpslGGvuaRsYafgBLaVhpx9sLYy+2ZufqWyhot5dpY5eYDnG7MFGCV93QgVbT9yzXBMtCXBu/US6Nd3iNCiCczUpwascLSo1mTcwkuglpL2fSjBx9wzTF8M2ZUl2qYRhc58d1ZlxmKyyLZX1MDc1NQhbEsKmZe5HojamzFwIdYg+oQreHtBuzBtFB9ocEOTAtWUQLaVNvC3EvKcJjqYluZ0qV2+7LcMsbD4it1Eckrwy+xjtARWLtVLe6CeYJtBIjaK2jNo7tHYBGJdKC6TCqCI6pK51MNtT/gyuP2ljVhDfx12Ut0cf2gzDpPWYnX1SLQv3LRfTLgMLvSo2kfuI1p7n+gJXuppn2gbVLDA9QlvDNLdrGTEeiAiNCpTt6QGxU1szaAcZg1GuXEUwnUsTgihlmLLAWsyKYldZa5YwXmaUxHFmA6XjCXUoHiLNq9x0z+IjLc5P3NzaJ6GbMk4EicxJtcR2MfUl3VSnEJII+UolhKecUVlzQhhwIBtfuC6GIdsAaRdJfmFOBZkFSX8J7YWmQgB9RkMHUAMAHP+5tm3O33NQPo0jz4LSNvRZwhf2F8nQgrCDra35f8QBXkFbY4GOVhqqfLSKWycGkqRlrBwj47ZoyggCroG8KOtmnF0Q3gGDfzS4oCrQartCm0adf/ADFL9ywejaGgC4y/zCBArn6leSjiF4VRx/cowZeJoz+mNmK7sOqDU4jIxgi1bbR9NTB2fLMSZUTWzuwXBwfmWiZe1MSayVyzHiOtm6YEMUmqMKF3Gj7Iw1cprc0oNKSsHiWh2Zbj6jrTSPeLB21mITWX5PmbkaNPmWFCDPZFEVWpCXENqaxgSnqfCPKEI9rOBs6GKOMVx+I9yJ4fuI4Plj6IvmK5ZbuWSlgoLiDYN2YrsxHZiN0fG8KhmoJqAnZQOl4Ir0BG6x6CYjBAbC6S1m3qOw0v0YbFPRORhrge2DNW+lxfwek/ZFFypa/Watn2zTwwehPic7Ic1NCb7mhh8T0o76iNJ9LlDdHdKlGnveyqSOT+yBWQ1qEp5oc5QXImlBLLKDZcuqE8Fy/w3Yaitb3bcNqwAMG+4bY+JnsCIu0uaxjWWblu6lFmAQ6xTbiKhEOZNRggGdWbqBNkijNotYRjbWNGsobwSCcREbbRTxNYeAmJQj1lvMv34qF7EE1wQHW2CGgi+Ylq3Bf5IW1pA9xm1TnQbiyK6oOosanlgGIO6fuaBEpwT2/1L5a8L/qKou0Or8QvkN3+EjbpU0ImAHpmRWPUHs+m8RaX2S5d7iSKdJ7Sy4m658RuLAEE2W4VD+4GCW1YuiX/AMS4lx3Dn0ktgO5g7YZubrBeMCUa68T/AMpQ9/qGFn3AvO3MuisO5Ra+4XqS6sIA1dWADMyy4EXVgbEwLfgiGN34nIWAFOW/EwLeuVitly625YrC1sOWasuUyscIwsPUM2ZIM5jPM3yVWlFdzAzCyPMa76zXHMTnJAlham+4XlptKbbM0VM17Rat2kZFCeSU5ryMU7Y/9Ebcp6vyzDhEEEc48yiNoXsIrxL95T3gm0Ewk6QbsxOkJhNwgtRDWWg9lgeiYH/TB9AQ3yeLuPQIiM7QnuK2l/QSGWpxKCfsxVc7YirJBej+Sb72hA6D0XNU9CNW99qaaHtuBhBaC9ER/dnGfzC7nqaMX3Aqi2oPUyh+i5p8u96mpn6pV+gNsBF8+EBsE3tYTS0ganF6CMofzky+C3Y1HFuOWLatyvQSjaMVNVgDiVNwmDWAvVBWqXaZMyZh+6xGJaxMutQkw+5c5J8zlbnq+48ISI2I3iypw8yq6YsXFSzGEPHx5W2lrKf/AGVMG8q4gnQYN1agG1+5QieY8SX1Sm4wo0hHUBqgdyJdEGpX7gtJn4hXVgBq9NJpx+P7Sw0D6mkNrxO6H1Iu5fAQWg9JHXKscR+YSwPgaxSsV3WJItly3aFtfFRrrEdswtUMuetMHt2lVJ53rvmFyCgaCXEBQBlXQnEZP/O4/GrtaeoXQWwW2/UUoKOpo1CYZPPErLdP3L2rOw/zAotQQrQ45iKlRvLWH9pjOeJm64mGX4IO6t/UoX+CXyfmWacSzrh+ZhS4qZlzRtNBMA4zK/ua2YxrIsYCbpqZoTVMvqK50poJhfuW6tJaWUuusK9JQ1sxA7JguXWbmksM/MtKucujLVT2pjMNnpjNDbRboCK8RSLt2UuZdtDqg+YJhfZiO7wHACFdUger+ILcwWigtjB9AS7UkSaMp1bP8Eoz/J4DL1B6JrC+iWfvQ2hPcHqSNLPUCsJYlzlaIFwR4EuCK7Ztpugr8Qf6I30VNT80n2WM+sIH9jNzPtgH8NFtGvUEU10XHsi+qlYisHB6QXKtR4uobdg3umORNr2WYj6pLU7B3NFV4pu9bQI2rdwn9E/1+FtU+CDqsYwFu8Thvpjb29M0gT/O02M+yHbA+UaymIf0Q3a+4G4SVt3lThZaxN+zlVKdRDIAeAZw5QLDIR73IbbmzAQEZtzG41KbS76l8rlOI02l/Us6XBeoX1WBNpYRrFspYBrmW7FQTqwCDwQtvUA3bgDSWlt5TvBukS3eo65xxMLUcy/be5QoWJm3eoAtQOVlkXX4j9fCEsIyxlgQF+GnWCjSaaqInaKAtZYOuRsXfELEjKMvt38HhEp1sZ+CNg6YuR2wdYpK8FsnBDHAhhRg/LEdviaqVvPEAP27sI267HERucbsSswdWAACg0mwON2DS34I15JdtUNYz7B+IKoaEdoNDVlBRMLmVDzCzNBxLM8zY48ZwmNlATShq8MA9+LI8MowxJiPdSiziWV8Fat5tQ0o+5W72Ydzb8zQNGUNfUdC9Y+2IY9uYS8jUoYQSdYnEs1ZuGD2XxfHD9ARXBB7zX/bN6I6Av4iGrLtiBtiaqvia2Kb4e5vPYhOF6hvb0TZ/nho59ypo/RHTD4Qyx+Uts37lwAIy2lNAuOijxEz2YbrR719xjSfETo1DrKOV8BK+l7lbidTFWSub65wCgU7Jg67ikBgOly7KkFnWbFIqv2xYNyPubofRA6g9gR1xesxo1HVIi4FDgB7gP6IJoX7hvq9Yjqk/MW1SC1MI7/U2jYrZIruEXDvIm4Z/ghL1oZtKgdGI6QDZgjRPudKd875/wBGW3hw1RHeCER6gJciIOgRUYyjFufF8EpYX5h1IA1ZYdxqxTNYEF6nfMBKhFBKGktLTMOmZEAmJZc7RODqBNXP3MI13Aiht5Y+9oJkEZYPllgWFlxpMwVgQkEKRWVaFsYPuHSOiFDYIt/1F3u2MMjHlVoJTfQK1uuYgaNVcEZmE2JZVGIZVlvEI7ZZf+xLMv3GcYHM103yw8TbzxETmhqzI4RAWkfmCcPlgmBr+pW3g3g1f1KgyO8Kq53Y4TG7AMLlZaS1mBLPtiB6SxmEmUzB4sjCly/JsjMqNsw/PLROrm9yXLJYShsnFMNzYWC4ZYr0Sx7JmY11IqnzEqrzKggcCkPE6IrtA3SA1EG9cNE2FND5l2gfENy/BDXM66SzX7TgM02epqsh+yJs/HbD0Td/hHUr8sy1J8yzqfE5z2guDO2Wpa4EtBp2sUz/AHDXLRHEW6EtgLQmlt8T/GKU1si6uHjutuPtmu4YLleiONbMSZmjO+Gpkme2I6LAXFvog9h7VENr0XHaX6xA9r8kpUPQTWm9M4Cw2UG1lHVr5gJNxBpl+It7sWweiGvUiGpmyQW0xjE9xOZ7xO0X4LEtzLwU3h3Z7sv4O6p2RTuicw3eBbzCWS4DxDKUG8C5gnSWfFXBO0FAkDglmEU1RBoS11O0waS4ibzbxDaUe4JWy7nxYhFCp9kHoTtyyneb7b1MbglnKr7i+GkpeoA8BA6gVmBcEALYLyjBovcqoFmnN0QAAAGgaEdkbYlBhlXByi/D6+3eXZYQoMw/c3kr0+47ppMsaOeYeWriBXHgILho6xGH/IxHloR0Y/2gbxuy1gyspQax1s+Zem8Ne5QX9QE1touD7Z94WMqGYQ1mEvMbIt0TM8EfmSzVKZX7+UdUMJfgXmZHqGLmEMiUJ6lycYndpM18wilp3lDTKWlmYtlDb4mRe5LLHslimjqdwsLlk6YlxnBgm0DwIDgvMROwgcx2ywGRNs2lA0AlH9Ivl9xG6+4jqPuUbr6j25hoEWbUT3jwuBrQ9sDUU0YHqa2nzNCl7KjOf8Soovcp4FZIg1213NUuO5qLrqaO/U6GOnMd/UdekA6jOSYaYHuPFeoPVPUHon3E6B6Jqf2S/wAFZqwBo/cBvcNMEo0qW2Yae2PQhwaUmKZWyaJaAQr5ogDWAuqwHBOdcDYizth8+aVzFcy3M957+Foc0vuwrAxh7sYUME1Zihyz4CAy++IAdzPFTLWEWhISYJS6EOcQMsSYCKf6gLKCIqMa4zBg+WCbvRFcGvUWtahVo92koADgJ3QDBlmttHUUNYJoXFOrKTLCX4C9IfaJc3mPiTWGD2zk6xcPbvALJQdBFNEbQkxWpQEw90l6HqMxq1LgUuVGlHExcE4JjL045lGWuEbiFCIMauY05O6gi6r3zEnO20ypx+pY2/3BWmVMUGVAVXa1ZsGrvBLvOrBsTBrMgu+kWj6YhFfO7L1hUt1lo3glpBouK1eI6F5mKjaWuXvhyTF4CLx4o6RVOCYHwVD3MA4zKR3G4eIUpsxt7ha281hrK1S7DU0hZ84ZYjciVHVr1LimGUTmmcEK0/GaY43YJtlD8UNxcdOQhp+InRIrb7s5Aj/qkb6pH2YrYCKbkU1/Ka1+U064VNw/gk1d+yZEhDWegzPxAE2C9y241wXHHX0I/wB1P0pJ+kc3A9sNyAmsCO4HoEx0qJN5Vvca6BOXUXuxTdlm8Fd5YaxvrTbEE0Qi3ArDUrHoqK6MqGiUSbNPvGdODSBDaj5m/fpB8PtYZgHxO8mxBGaqc1wzeH5weoHgVxLQSA8+LnpLeFrK9Jg1hLQWXaASlqwMsQ4EtdeoHMAJgg3CWe5nYhzWVwTDQi3f6msxL8BGWEaQgz8CIaUe4WjZo4fJNErN2WJCE3iuk1ViBlnHF3eFrLly4E5JwS6Y0VA2sbY1t774gQL1Qy+2YyW2cssx+jTk2v8AUdpsyaPnmb7BDB8yn+4aP8xVvD9pQ3q2InIxsEWhocEwXgcQaoxxChpzzFOj5Zdx/uK3GXmaDVTJOfwTHW2/ca+2Y880z4P3LeuCPQf1R0/OxGvMwOdZhImpGBr2lVHExLNKy6LGLrMkXWXiXiKhixCK1iyxYmRCvvKq6ZjOSbkwCSl6YXdTKbSgNky8HhemHKaOZu/B2S0vibcTbHhF9RepIvf6x3FjtfdijhE3lPKxMZe8W6Cw1emhy/bBM4Px4RHGW6mk/WQWE+lR1v8AZHQfqTbM6ZmvYM1pm7wbVwDQTDgjSEc3OpOqW71LOqlDfwPIRPciMSaE9KL73N6ppok1e0oHH34ic0TBh9QXRJWzPmc1eo719z9SMzSn8E0cD3mOsXxFOVX5iTeC3nAR+QndcI3hRmI7xtG5V6sp7gVM8T3LPcBdFDeoiDW3qU6W9y7QlazK7sd1OhLXUy1bgJQSypdz2+TMCpWLd5d+HtCHWMEMSrWktcfbGwUvE3VuiZFcTpDSQcQDeGaTfJZ1ajIjpHv4ZfFzLC3gTwmkJ0CWuLmnB0Qa9XBv5pVFrNgmSjLCyZaqqi1uNFn6iRGWpcE2+JyfUFf1Df8AUuz/AMQUYwbsVMGf1DDzDtxlgMrzuy7xglAo+Y3UYJi2P3ODT9wSxq0J2q0OIIFNY2y0NCNF9WhEqrjdiqONSWL6GAhCGrq8S5GWPvrLlnSWKQ3TJmQOJjWV+8cI28AcMcmLLxLsg4YoOEWsGpUqjSNzN4C6kdqMMcTIl5TLc94LK1NJmj1OZNEf1yg00S5fhEtxEms8sx2IW6CKRXWLuqss7ME6hyJANVhy3uGgE4RG5vqM0T7ZpFRrnxQVqvmavj3ASA0ubMlTQIjmUe5d0izgl74xvFMq0I10Ki+SMHvFcx3oy3X1B1CaYV8TXVROj7lBIbpbDoENgPRHjPbK9z1HRi+2bCTSFesRfH2Y6ivqWdU+2BJU3J6XLdEXyjK+anI+DtnDcSdkektlLMG8psLAWlPcvsnqbpX3NkRTovx4Shokq0v0lnSPQl3VYA2h6lOZqxLYdwQlsqHLEEdx4zKJ1MrtLOhM7tTR8sZ0xBcmM6QoOtTEgcMszxvsM+MPdNkm4S+WINIjGbYTB4ZYcCHLWJCGWiNi3ZCqf5hog6hYPRChVAG0SYym6sV6ErTrw2/cV2xlUJVtLtNOYO0FaQ7BmGawTR+iFw6tiFNPlgcCUdcc8yzAPRFoM7niY4IdUOP3Msun7gfQkS7h8ECzy60dWCFsBoSonXXqIHUcEFZcuqXptay/NSZKuWUirrKWsvYxuTWZhqmII4LLyzAwYvDFxFxFpB1jzLgYXJBpQakyqVA8MrpNF+IVtzFVuYUeoVbldIyofJKAaMqZ+ZhmjmabiLaw81O7xdSW3ZyMrlGkaxfMU0uLaYjvkU1Uo7g9k2iHuzbrmgQbChbQlmrL7xRqyztMNDxd0TvDs5imhHmqLbsVaCw0kbgHqc8jNT7mnialmUMEw0BDdMFao69/M0lhTuZohXtjqq+ot6p+ZRKp0nsRXLG/M6RtvKbx5owppFNYpzHrFI9sQhbQvxLNqO5U/wAcvav3HSUR0FsVdRTQxPS11F2A9znr1iDdUPzDctgBtLCdCWz3KE9IWwcAasonWK3iTl+pZxZ7ivVUx7iWv4lOgPcHknxu4e6vU/WQEo1+DQhrEdRXM3y47pFKXUTGHy9y5lhBaBseBtYWFXmtfJBng5w/9oPMKAoPCJ0I2xA0C1UyV0F6vUdZKKWsp1ml+BLtfggot0mXR+4aLcH5Y3AVBOueYW0llLpACvxOYPwQd29eEDp8mUK2/cSGibHMQdGhEwBnsEsHzIgU0fmJ8IQF653Y66RiM5aukGncFtRitVxLF1LXWO6MaJsi6EuWKvaXrFlLqVwy8MXEekvLFmXA5YuqLSMuLwMuvvMyHKf5MLHqUIsLE2Jr7GIWcQ7W8uNxpEEd8RvvFS8vO5i+ZbmLd5fcuWSkE7Q0xNoYnEc4g7sA1YHtCmhOksy3me2KN50R6xOQgu6zLaW8wtuwHaHwQ+rHsXNKfqC2Kgu7LurUq1Mr5eobyxxAJwX1EtR+Z0DKmhGF8k92PWL5qW5mESRTYWPEEW1ZnvCRXpL3IRTdiDnxDfY8D2JcAMAiGLfU+D3ANL4jqhSnge0V5T1iWcHvMNwYbAeAILxUy7zBLvaW9Ey1zCnBCt5U0JaNNWJJdoiLNE9pi9qIphGsGaF+4jVqfAFSsDwaszfyhG8QasM0zN8inXx0jCzWVK5mngt/cIP/ABF0RnuLWagunsLF/bNLAw1FDaxOCINcs0W6OIwegsx7MUlLwXHwl8vxl3tKtMvLDydYa8vEyaMv6h3Z/SJmtHMqKCGZV2wp7/Utf5IEbm8YFHy8yh1xAF3ojXfnY4grNHYlnOkRkxVLVrNyyzkp0iF8jCYGjWOVsaRaFbRmrpCLpwTViuMXRDWapcOL8RaIoXCMDiXiKFhZJcLKLh7mJGBaNV8QaE4lpUG1eCplD4DD6l1R6hgH95QPf8wLTMEzQBm1Q902i5oQQo2ly2ZnzKGrEe5bYj6Ik0SC3YUxV2qIv7JSUeLhexDiQHrSAapmzSjidYrpNxWG4maIQRoQ4BLcqK4+2PV8RLyx9Ywk3In3LbEeSp2bhwIW4JZqwO8AToXLehUXuCIdbepsL+4rQBHQ29TiUdxDT+JQflYEwe2FuPqI/wArFO/1BCdSC9QF5YrqB3Zg0LmeJ2YdIRUqPuKERFsp1UJ7UVoUeo2y49zVreoZoeII1bm3r0RgSuDBKkL0RkTVg6E1Riy6ly5c1gTTwFwgv31HimGH6RiqYAtYW1TPG/xD2BZZfsZQZZRjLuLeVLcMDmUw03cvoi+0aGCpSmq7zdWWl4OOYLNK4cwV/UTo05mWMDeKCj88waOTxB5+oV2gDBOCZKfLLDTN4Qfs5jRCP0kTqa04QezglnG3Fuyl34lZd2NubmG7fREDWkqhq1nAhVV4JYA64Je0ZbC4mrHWvKrWLcPWPEWCLBFA4l4ZcLrDaLA5y8vcW5XR8SwkMh5JXDzcch5i2Qi7PUwR2bMVfEv7TDvUlszKZZgnaDdo7ac1TboLQ/hYb+CuxLNCU+ogaxXoLBex2x3ZAfgIh0F9sq0D4l2n4hvjBtqg2rKGrKt7lOkW6Jd3ntPePdnU8B2wagzeV3ZXhYbBUv1aiN7ShpLbEs3mWrKQWxAW9QO9sKOIJC9j7lu6ER1ivaPCo8iBpuC6oG+jqU6j3CbPpxn9hNA4nTEb+xKbWwVoQbmK2nIwBtA4gneVIE9oUMqNDzMOonmLdpS6y9yL0E1Tj3F1m3qUGARjVZvLUG6RTK1+NWZUu5yj2jGuMZ0jrGXKcxi5ZL4hymDWZaEDmGHBC+h8zGBiUmcTSDMEtC1G4LqW3UIG9Qt+OIcoOBliOWIMGWJDgZeCDbNwNHjZcEzgEvaMvMBwyXk8Q3MC84cOYF1eDY5iUxRxA0a8wa0yzcih1BehC5Q1yhcTA1YLR4/cNHMItcxWprThDW23eJuY0WZ3gt1xuy9jA0ibBscw6Ly6wVjq7lU0DSJS9WUK3YehxvLFmDBLbbi3FCGtwNINCxZMvVixHiPSOpFiGkG2XpF1m0dmDAxd/CX4NBzD6GGdzAi4TclxLpZmqDg2mRW5GMRzMB5goJ2lu3gFAtoHUCWG8pOhC0tuyhqw2cwtFN3yIp1X1HRN9sa6b0RwgUy1iG0HzAtU+oaw+48vwiGgseIR3DMtWYNWWdxp1PeX0zLxCMHkzMbsonSKbx5Ms8LXSChNCHQsrdRKN1Y8KJNIpoS9MZq8Vg7SSp+Wx/SI0ezyzSAeo3eiW62lmgsV7BNw3FdCHPEFCuhLeNA8y9aUdw7X6mDSv3GKG/1OkRux4kbbzBqzqSvVE/WEEwQ7ZrCxTpAHW+iDaDliVo+DSEqIdRhrrNIbm8VFXVlh42ZcuDeCFtZYRbpK5YNOCX4N9zKOWVU4yvoERUQIR3CvkgxAM0maAjHoFBGXoSY1RcZafmORFci1Eq7Lancv5YW1lhnBMijRzCHGXmGGjLAznMGvP6Te1SgcEFwNJR2xrg1mWVxzM+hF2gmk6JedbsBo14iq6i0JkJnmLfBtCmjX9R/KzCW3fuWKdGsSL40m+x1gCaRLwOyVNpYK5YqFx2O0tepcW2aENAhvFULULRFHmPJLz8RYZeIsxcEXLBwxcJmg5HUHFS5gmYZeU5lxLvWL9orCc4NRbsQ3zJfMXfclwM6YAgCWeAvEzPb4BvRsriPbEGi9SvWCnQ+WaKr0TQln7iM/SDM2tvVSl9gw210I7b2MXtA7hFWrKN4sbXKGgRmzs+FLvACWE9Ja7TO7Me5TYlpayw3lZaWsBYcmFG1wFoUdyq1+kEcvuU4EeIsX0xKWqnAZdtHdPvMhE3Kxsx4y2ChXQWPUltQw6wgG+ZwR2gSUE10JbdCAe/cQaP1L6+WPJmjB9xe5bsSlneKGkVShqqOJYzV3EdeWYM4Iipu0ylBwTmjliowJqwzSbjHuXxFZfkhaWRZlc5ii9Dlm2FuZVumENAdzQmeYejLGoZVC5nN3/vZpV6BUEJZiAVtmWPtDTBalBEOPq0PUyoKVXBXTEscfcBm5YmTg4lnRAvGBzAoxg5hs0cwTyyzVrGzcEIHBG2I7TYNCdRfmcUP3P808zdRscRVdRdobbX2zYaPzHu+IWY6cnSBXb+IIFGhKDWULQebd0mGPtlz0RdXCWF0MEtV3YsxweHYhr6hpNQRaEUWkW2KDdi4ZeI8y5eYaMvGOXIxaYsx/iLkZQiZUi2XME5eAbJYMXYbThNiYYlMtKGrCthYH+2LWsyOqfRKNV9s4T4Q0i/qZuj3BZ+SmoPon5rKXGA9RdSdCo30TtY6Sd2q+o7Qvtj6kTzcpsRlZAi/MoTBOktdpndmOblDaW4lr4sInaWlrtPbUx2w6JXQlBrFG1zrRLPLLOprrHAmL2CM63NeEOO5TQBG3gjeEaMRpGa118BIQdZ0QBrKDQlXLeoDtjRwRPKyzpiPbct2KmvgEG7RJqxXZFusaL5IqwFEVebYVqKreOos8Eu6AOWA5ydygURh5TeIzpFkwa+Fy/wCNCWs7TYKOWOYLdyncHcNwe2aaWh6nxKFScAZZd8ueBBtX1Zl8ympjsILFntFAt11Bo7b5+YrV2WoI8cwOdZbr9Q4EFZy8QKz9IJzgcRQZwbEDk4JUUQpiM2YIHUu6NIcHyx0DBCrQG3MV0acR3b7MPeNjiLm1tfiZNfbOADV5mXpGyiWPRr3Lttg1jfeYCDK0Jlln9CVlDlmIOZjzmNtoS9GLaZTdeIQmsPMUWZeZeYOGLlLxNcN4OkNYQ8pFxg5i5YotEu5XIzIRakyRHcYKQg03GxNVxWXE9beojp7E4Ehjl/E/z7GZYds0F+Jp859nIufiCIWqy3QHtEtG6gYCH+SaMhqjY30JZ4DQe8DAJ6ly+5ZPSXlvmhqxBFbEslcso4meiVcoJRPeo2lmHbB4FmiFEXdC8QDrK6AjygG8A0YzvNwim8tYjaI6yjaJsTkagPc00AmvhVbRQ1Yk0Ij1EDVlNovMslkBYAasK2QbVolO9sqBvoLiINoHcx7Pnaayo4Jeh4HKIMrNMzNMirrLDuLLqXNYHjEaS10hzV1HaFOWaAW5YxeB3M1Y5YJrlm2WiLcGGE11HX1AgN8bfiUGZXRLsAZYJ0wcwGpLUjT3QVq9RQl5VfBHQ+YGX5idCHYfMMNC+UtW5ge0MoFGst06ShggCCvGkpVGNzL0GP2gj6SO6PqWbfZ5hAHwRQ5bUM4Pljaev5oYhQ727xAoAwEDqfEHIxtUAAEG3onLiVFS3WhLi/E1s5Ysy4sMQ09w1g0LFvFrNEXLHXyYdIpoYS4vDFCwl0zUgwaDHhIuPXgMhhDpkxLNcHBxLpqNFGWQfuhNcfSQBwe1L7H0R1iepfd+2HX3RJ/gjyIQ0PmL0o9RG7HkR5Jl3g3ZguCHaBlBxLl+W8td4C+FBqyiU2IqWt5UqUyq1ZiJbxOxFcx7SzoQuI2WbpCB1zNhFphqx3EFpO+M7x5ks3gnljNqnOw9i56CD7gDYhmAwjHEaSzpEd2KNYDSovRLd4rPcEIDaWdEKatxwtqptv3AJsTS1eIRgBy6xFbe0o9S2WmoMM08D7ZfBL5ZcvxUMS5cy6Q5R3QpzNELeWZdwdzRC3LANcvEF66SpgWwKU3WiYlDmnRAAAGgQY20TmlGBbKZK/0QMA4sxD9C2C4JYatvEL6E+iHH4lGfpEy0jQYbmAOMHMuYazVGQcnSD8EwjZ6EAmMftOOglTbFrE9Hc8ytG2hEu3K/EFWiNfyTRRqhh2gppelKGtrq8yxppvBa2iW+toKW6vhpj7i7StWYDq6zY2Jc3HmOms1ZtN/Dj3hp4ObR3jpHwHTw0MJcOLmyPIy/EMHA8Rfqa33FBi7Bl0GC7S8koo7+JsZknTD0PUq1H5jpLR4BFb16juGWup7E+2Zf2gnchyblTaVX8KEQRvLICzsyxKNCXim8158KlSooiDiIjximWaEpasV5YvRAatwBoQWU3ZVBNIvPjaALHfVLOtsRoRHVhtpwk5WCbQqA8V7hyYBx4pLXTE9seFOEjLeGO0axtpLwtMIG2WptEDzlhmAmCwHcxhXy6TWqnBEHgUxeWbzFdIt1mDVuXxjyu/43NYjG4qDoLZrWk220Dv8AUC6aSzswWhYARnsP7oEKcUIObL6QzlYJAXVojAQ0tliNnQsgyOV51ZfEUQDXLBEeiCYGspz9YOjo2Ik7RGiAHLLL3KM5PEQawtLs6IAluBH0BtFRb8EtWcEpcH8wgowGhFrbWXb3GmDXdgLGuxFTWXSCmutCFNxSpRqxVTTdgVRgJq20JbMS0Gi3eNCtCWJ0mutWUFR2xfAN47TVcG/mbCbng9ZtFyxeQdIoaeLi5YuSaCXjyWKjwQf6mMeI7EmpMp3wtMxXNSoodQs7jK6HuUb/AEnooPAJTuvxKe4DgmJiU2ly5ZKkXsS1LOrKGrLE6kszLLeFBPiL3UQ3iDTwMraS1BurC/LE6IBq3AGhL+JQ1ZQ0i4BAcxGhFd6lLqrBO0V1YDaAaEFxDlAQ9SlgPcJidCW+pYasQ4iuifGSj/HO2cxXVqI6ZmWrD2ZQasoaLnfUAy5iwBEvUdTZwRooH7RFaL3Em8timINWaRMcaTLqyw0zFWWHhfk8XAWPFcBoJruCZVgfBAuhUHJywI5XQCZJa9boe5BTLN1gcCW1QEJ0RSAVqrpLMGm7YcqrouCOw/MXVmWDBzBsEDJyyxRC0Z5QDLlhaIW24IAfkgYBoy8wNGWM3C7QQyov04mB9BzC3mFVuB+ZoDAhati5xrL0buvUENo/MHijQmbsmhLLe2OINzrCq3KgUr8sV9B5AVoNCNmiVgb6zROhllrexNWOPmMVsMEWGIFpHMbsVfUeIsuaiLEcOhBgzmXpFmLpNEHEvPhVSOoaiEPaZoNR7TAYKbl3TiYMcWltqgu7D5Q6TSXLly3zQltpaldygnpLS2UsIIDgmepfLGCSYdZbFtCZQbAe4LioHdgDQlvqdmV2zFeoLWANIppF9Wa6sE6EE1YH3OEg4jAGsANIDDlASFShxBbEt3alWqRBpN2MNYAnPGOgpr30mXbDlRK+3uNGqQDRn1NjghvVy+CCdFy9kQJ+5j+qTCdsUy5lFgmI3WVyy60Iqy5b5rxUqEO6EE1yyj+poGCHqh1EdYBMGLj+TfN6gI8gUXJ0g+yCcSvWbGU3FFRBNDqx4/OZfcJQ1SqEGDfcyWrYcobCO5wJgowSwdS7CFacDiKxME5pdHBLcQiaJDODBEwJ5mC6tiFrblgNI3dxumwjZJiGYawa/wDKmYsBqxTowYNekguL0IgFdJb9QRjnV+IuKfM+sll7i4N2L7GZD0mu/EbPLKsR+iLmLDKRjMQJzhm2bLHr4s2I+SGJvCG8dpqjoRhpDxoJqi0qOEmqDmDZHSQXaOrxBphpiwPE/9k='; }

/**
 * FEEDS / FULL TIME — auxiliares determinísticos para a escala justa.
 * Estas funções ainda precisam ser conectadas ao fluxo de escalas e à auditoria.
 * Não fazem gravações e não substituem autenticação/autorização server-side.
 */
const FT_ESCALA_REGRAS = Object.freeze({
  JANELA_VIAGENS_DIAS: 30,
  HORARIOS_LEMBRETE: ['06:00', '12:00', '18:00'],
  RECUSA_PENALIDADE: 'OPERACAO_ATUAL'
});

/**
 * Ordena elegíveis para uma operação (não para cada volta/carga individual).
 * Cada item esperado:
 * { motoristaId, nome, dataEntradaFila, operacoesHoje, operacoes30Dias,
 *   diasDisponivel30Dias, diasTrabalhados30Dias, ultimaCargaEm,
 *   elegivel, recusouOperacaoAtual }
 *
 * Assiduidade é retornada como componentes, sem peso numérico inventado.
 * Quem ainda não recebeu operação hoje sempre fica no grupo prioritário.
 */
function ordenarElegiveisEscalaFullTime(lista) {
  const itens = Array.isArray(lista) ? lista.slice() : [];
  const dataHora = function(v) {
    if (!v) return 0;
    const n = v instanceof Date ? v.getTime() : new Date(v).getTime();
    return isFinite(n) ? n : 0;
  };
  return itens.filter(function(m) {
    return m && m.elegivel !== false && m.recusouOperacaoAtual !== true && m.recusouCargaAtual !== true;
  }).sort(function(a, b) {
    const operacoesA = Math.max(0, Number(a.operacoesHoje) || 0);
    const operacoesB = Math.max(0, Number(b.operacoesHoje) || 0);
    if ((operacoesA === 0) !== (operacoesB === 0)) return operacoesA === 0 ? -1 : 1;

    // Critério de assiduidade combinado, sem pesos arbitrários:
    // compara primeiro a proporção de dias disponíveis e, em seguida,
    // a proporção de dias trabalhados entre os dias disponíveis.
    const dispA = Math.max(0, Number(a.diasDisponivel30Dias) || 0);
    const dispB = Math.max(0, Number(b.diasDisponivel30Dias) || 0);
    const assidA = dispA / FT_ESCALA_REGRAS.JANELA_VIAGENS_DIAS;
    const assidB = dispB / FT_ESCALA_REGRAS.JANELA_VIAGENS_DIAS;
    if (assidA !== assidB) return assidB - assidA;
    const trabA = dispA ? Math.max(0, Number(a.diasTrabalhados30Dias) || 0) / dispA : 0;
    const trabB = dispB ? Math.max(0, Number(b.diasTrabalhados30Dias) || 0) / dispB : 0;
    if (trabA !== trabB) return trabB - trabA;

    const operacoes30A = Math.max(0, Number(a.operacoes30Dias) || 0);
    const operacoes30B = Math.max(0, Number(b.operacoes30Dias) || 0);
    if (operacoes30A !== operacoes30B) return operacoes30A - operacoes30B;
    const filaA = dataHora(a.dataEntradaFila);
    const filaB = dataHora(b.dataEntradaFila);
    if (filaA !== filaB) return filaA - filaB;
    const ultimaA = dataHora(a.ultimaOperacaoEm || a.ultimaCargaEm) || 0;
    const ultimaB = dataHora(b.ultimaOperacaoEm || b.ultimaCargaEm) || 0;
    if (ultimaA !== ultimaB) return ultimaA - ultimaB;
    return String(a.nome || a.motoristaId || '').localeCompare(String(b.nome || b.motoristaId || ''), 'pt-BR');
  });
}

/** Retorna true quando a recusa deve retirar o motorista só desta operação. */
function recusaAplicaSomenteOperacaoAtualFullTime(status) {
  return String(status || '').toUpperCase() === 'RECUSOU' ||
         String(status || '').toUpperCase() === 'INDISPONIVEL';
}

/** Conta registros de viagem com data dentro dos últimos 30 dias, inclusive hoje. */
function contarOperacoesDistintasUltimos30DiasFullTime(registros, agora) {
  const fim = agora instanceof Date ? agora.getTime() : (agora ? new Date(agora).getTime() : Date.now());
  const inicio = fim - FT_ESCALA_REGRAS.JANELA_VIAGENS_DIAS * 24 * 60 * 60 * 1000;
  const idsVistos = {};
  (Array.isArray(registros) ? registros : []).forEach(function(r) {
    const data = r && (r.dataConclusao || r.concluidaEm || r.dataHora || r.data);
    const t = data instanceof Date ? data.getTime() : new Date(data).getTime();
    const status = String(r && r.status || '').toUpperCase();
    const id = String(r && (r.operacaoId || r.idOperacao) || '').trim();
    const statusOk = !status || ['CONCLUIDA','CONCLUÍDA','FINALIZADA','CONCLUIDO','CONCLUÍDO','ATIVA','EM_ANDAMENTO'].indexOf(status) !== -1;
    if (id && isFinite(t) && t >= inicio && t <= fim && statusOk) idsVistos[id] = true;
  });
  return Object.keys(idsVistos).length;
}

/** Define quais motoristas ainda precisam da confirmação diária. */
function motoristasSemConfirmacaoDiariaFullTime(motoristas, confirmacoes, dataISO) {
  const confirmados = {};
  (Array.isArray(confirmacoes) ? confirmacoes : []).forEach(function(c) {
    if (c && String(c.dataOperacao || c.data || '') === String(dataISO || '') &&
        String(c.statusDisponibilidade || c.status || '').toUpperCase() === 'DISPONIVEL') {
      confirmados[String(c.motoristaId || '')] = true;
    }
  });
  return (Array.isArray(motoristas) ? motoristas : []).filter(function(m) {
    return m && m.motoristaId && m.ativo !== false && !confirmados[String(m.motoristaId)];
  });
}


/**
 * FULL TIME — módulo inicial de operações e escala por operação.
 * Migração aditiva: não apaga nem reescreve registros existentes.
 */
function listarOperacoesFullTime(token) {
  const session = obterSessao_(token); exigirAdmin_(session);
  const movimentos = getSheet_('MOVIMENTACOES_OPERACAO').getDataRange().getValues();
  const viagensPorOperacao = {};
  movimentos.slice(1).forEach(function(r) {
    const id = String(r[2] || '');
    if (!id) return;
    const quantidade = Math.floor(Number(r[9] || 0));
    const legado = String(r[6] || '').toUpperCase() === 'SIM' ? 1 : 0;
    viagensPorOperacao[id] = (viagensPorOperacao[id] || 0) + (quantidade > 0 ? quantidade : legado);
  });
  const sh=getSheet_('OPERACOES'), grid=sh.getDataRange().getValues(), headers=grid[0].map(h=>String(h||'').trim().toUpperCase()), ix={};
  headers.forEach((h,i)=>{if(h&&!Object.prototype.hasOwnProperty.call(ix,h))ix[h]=i;});
  const val=(row,key)=>ix[key]===undefined?'':row[ix[key]];
  const horaTela=value=>{
    if(value===null||value===undefined||value==='')return '';
    if(value instanceof Date&&isFinite(value.getTime()))return Utilities.formatDate(value,Session.getScriptTimeZone(),'HH:mm');
    if(typeof value==='number'&&isFinite(value)){const n=Math.round((((value%1)+1)%1)*1440);return String(Math.floor(n/60)%24).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
    const raw=String(value).trim(),m=raw.match(/(?:^|\\s|T)(\\d{1,2}):(\\d{2})(?::\\d{2})?/);
    return m?String(Number(m[1])).padStart(2,'0')+':'+m[2]:raw;
  };
  const destSheet=getSheet_('DESTINOS_OPERACAO'),destGrid=destSheet&&destSheet.getLastRow()>1?destSheet.getDataRange().getValues():[];
  const dh=(destGrid[0]||[]).map(h=>String(h||'').trim().toUpperCase()),di={};dh.forEach((h,i)=>{if(h&&!Object.prototype.hasOwnProperty.call(di,h))di[h]=i;});
  const dv=(row,key)=>di[key]===undefined?'':row[di[key]],destinosPorOperacao={};
  destGrid.slice(1).forEach(r=>{const opId=String(dv(r,'OPERACAO_ID')||'');if(!opId)return;(destinosPorOperacao[opId]=destinosPorOperacao[opId]||[]).push({id:String(dv(r,'ID')||''),ordem:Number(dv(r,'ORDEM_ENTREGA')||0),cliente:String(dv(r,'CLIENTE_DESTINO')||''),local:String(dv(r,'LOCAL_ENTREGA')||''),cidadeUf:String(dv(r,'CIDADE_UF')||''),volume:Number(dv(r,'VOLUME_PREVISTO_TONELADAS')||0),dataPrevista:dv(r,'DATA_PREVISTA')||'',status:String(dv(r,'STATUS')||'')});});
  Object.keys(destinosPorOperacao).forEach(k=>destinosPorOperacao[k].sort((a,b)=>a.ordem-b.ordem));
  // Monta o formato legado diretamente da mesma leitura da guia OPERACOES.
  // Evita uma segunda ida ao Sheets apenas para reconstruir os campos da operação.
  const legacyFields=['DATA_OPERACAO','CLIENTE','NOME_OPERACAO','ORIGEM','DESTINO','CATEGORIA','VOLUME_TOTAL_TONELADAS','TOTAL_VIAGENS_PREVISTAS','SALDO_TONELADAS','OBSERVACOES','CRIADO_POR','VIAGENS_REALIZADAS','TIPO_OPERACAO'];
  return grid.slice(1).filter(row=>String(val(row,'ID')||'').trim()).map(row=>{
    const id=String(val(row,'ID')),legacy={id,criado:String(val(row,'CRIADO_EM')||''),status:String(val(row,'STATUS')||''),campos:legacyFields.map(k=>String(val(row,k)||''))};
    const previstas=Math.max(0,Math.floor(Number(val(row,'TOTAL_VIAGENS_PREVISTAS')||0)));
    const realizadas=Math.max(0,Math.floor(Number(val(row,'VIAGENS_REALIZADAS')||val(row,'TOTAL_VIAGENS_CONCLUIDAS')||viagensPorOperacao[id]||0)));
    return Object.assign({},legacy,{data:val(row,'DATA_OPERACAO'),cliente:val(row,'CLIENTE'),nome:val(row,'NOME_OPERACAO'),origem:val(row,'ORIGEM'),destino:val(row,'DESTINO'),destinosDetalhados:destinosPorOperacao[id]||[],categoria:val(row,'CATEGORIA'),volumeTotal:Number(val(row,'VOLUME_TOTAL_TONELADAS')||0),viagensPrevistas:previstas,tipoOperacao:val(row,'TIPO_OPERACAO')||'OUTRA',viagensRealizadas:realizadas,viagensRestantes:Math.max(0,previstas-realizadas),saldo:Number(val(row,'SALDO_TONELADAS')||0),observacoes:val(row,'OBSERVACOES'),criadoPor:val(row,'CRIADO_POR'),produto:val(row,'PRODUTO_SERVICO'),distanciaKm:Number(val(row,'DISTANCIA_KM')||0),prazoEntrega:val(row,'DATA_ENTREGA'),janelaInicio:horaTela(val(row,'JANELA_INICIO')),janelaFim:horaTela(val(row,'JANELA_FIM')),tempoEstimadoHoras:Number(val(row,'TEMPO_ESTIMADO_HORAS')||0),motoristasNecessarios:Math.max(0,Math.floor(Number(val(row,'MOTORISTAS_NECESSARIOS')||0)))});
  });
}
function salvarOperacaoFullTime(token, data) {
  const session=obterSessao_(token); exigirAdmin_(session); data=data||{};
  const dataOp=texto_(data.data,10), cliente=texto_(data.cliente,120), nome=texto_(data.nome,160);
  const origem=texto_(data.origem,160), destino=texto_(data.destino,160), categoria=texto_(data.categoria||'PADRAO',40).toUpperCase(), tipoOperacao=texto_(data.tipoOperacao||'OUTRA',40).toUpperCase();
  const volume=Number(String(data.volumeTotal||'').replace(',','.')), viagensPrevistas=Math.floor(Number(data.viagensPrevistas));
  const observacoes=texto_(data.observacoes,1000);
  const produto=texto_(data.produto,160), distanciaKm=Number(String(data.distanciaKm||'').replace(',','.'));
  const dataEntrega=texto_(data.dataEntrega,10), janelaInicio=texto_(data.janelaInicio,5), janelaFim=texto_(data.janelaFim,5);
  const tempoEstimadoHoras=Number(String(data.tempoEstimadoHoras||'').replace(',','.'));
  if(data.distanciaKm!=='' && data.distanciaKm!=null && !(distanciaKm>0&&isFinite(distanciaKm))) throw new Error('A distância deve ser informada em quilômetros e ser maior que zero.');
  if(dataEntrega && !/^\\d{4}-\\d{2}-\\d{2}$/.test(dataEntrega)) throw new Error('Informe uma data de entrega válida.');
  if(janelaInicio && !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(janelaInicio)) throw new Error('Horário inicial inválido.');
  if(janelaFim && !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(janelaFim)) throw new Error('Horário final inválido.');
  if(data.tempoEstimadoHoras!=='' && data.tempoEstimadoHoras!=null && !(tempoEstimadoHoras>0&&isFinite(tempoEstimadoHoras))) throw new Error('O tempo estimado deve ser maior que zero.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(dataOp) || isNaN(new Date(dataOp+'T12:00:00').getTime())) throw new Error('Informe uma data válida.');
  if(!cliente||!nome||!origem||!destino) throw new Error('Preencha cliente, nome da operação, origem e destino.');
  if(!['PADRAO','ALTO_DESEMPENHO','MANOBRA_DIFICIL','PRAZO_NAVIO'].includes(categoria)) throw new Error('Categoria de operação inválida.');
  if(!['DESCARGA_NAVIO','TRANSFERENCIA_FABRICAS','REMOCAO_INTERNA','OUTRA'].includes(tipoOperacao)) throw new Error('Tipo de operação inválido.');
  if(!(volume>0&&isFinite(volume))) throw new Error('O volume total deve ser maior que zero.');
  if(!(viagensPrevistas>0&&viagensPrevistas<=100000)) throw new Error('Informe a quantidade prevista de viagens.');
  const id=Utilities.getUuid(), now=new Date();
  const sh=getSheet_('OPERACOES');
  if(sh.getLastColumn()<16) throw new Error('A estrutura de Operações está desatualizada. Execute prepararBaseOperacionalFullTime() antes de continuar.');
  ftOperationAppendFullTime_(sh,{ID:id,CRIADO_EM:now,STATUS:'ABERTA',DATA_OPERACAO:dataOp,CLIENTE:cliente,NOME_OPERACAO:nome,ORIGEM:origem,DESTINO:destino,CATEGORIA:categoria,VOLUME_TOTAL_TONELADAS:volume,TOTAL_VIAGENS_PREVISTAS:viagensPrevistas,SALDO_TONELADAS:volume,OBSERVACOES:observacoes,CRIADO_POR:session.login,VIAGENS_REALIZADAS:0,TIPO_OPERACAO:tipoOperacao,PRODUTO_SERVICO:produto,DISTANCIA_KM:distanciaKm||'',DATA_ENTREGA:dataEntrega,JANELA_INICIO:janelaInicio,JANELA_FIM:janelaFim,TEMPO_ESTIMADO_HORAS:tempoEstimadoHoras||''});
  auditar_(session,'CRIAR','OPERACAO',id,nome+'; volume='+volume+' t; viagens previstas='+viagensPrevistas);
  return {ok:true,id:id,message:'Operação criada. Saldo inicial: '+volume+' t; '+viagensPrevistas+' viagem(ns) previstas.'};
}
function registrarMovimentacaoOperacaoFullTime(token, data) {
  const session=obterSessao_(token); exigirAdmin_(session); data=data||{};
  const operacaoId=texto_(data.operacaoId,100), conjuntoId=texto_(data.conjuntoId,100);
  const toneladas=Number(String(data.toneladas||'').replace(',','.'));
  const viagens=Math.floor(Number(data.viagens||0));
  const observacoes=texto_(data.observacoes,1000);
  if(!operacaoId||!conjuntoId) throw new Error('Selecione a operação e o conjunto.');
  if(!(toneladas>0&&isFinite(toneladas))) throw new Error('Informe as toneladas efetivamente movimentadas.');
  if(!(viagens>0&&viagens<=10000)) throw new Error('Informe a quantidade de viagens concluídas nesta movimentação.');
  const lock=LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const ops=getSheet_('OPERACOES'), rows=ops.getDataRange().getValues(), idx=rows.findIndex((r,i)=>i>0&&String(r[0])===operacaoId);
    if(idx<1) throw new Error('Operação não encontrada.');
    const op=rows[idx], status=String(op[2]||'');
    if(!['ABERTA','EM_ANDAMENTO'].includes(status)) throw new Error('A operação não está aberta para movimentação.');
    // Operações com destinos individualizados só podem movimentar pelo endpoint que recebe ID_DESTINO.
    if(typeof ftMvpHasDestinations_==='function' && ftMvpHasDestinations_(operacaoId)) throw new Error('Esta operação possui destinos individualizados. Selecione a empresa atendida e registre a entrega pelo formulário de destinos.');
    const saldo=Number(op[11]||0);
    if(toneladas>saldo+0.000001) throw new Error('A movimentação excede o saldo restante de '+saldo+' t.');
    const sets=[['ID','CRIADO_EM','STATUS','MOTORISTA_ID','CAVALO_ID','CARRETA_MEIO_ID','CARRETA_FINAL_ID','OBSERVACOES','ESTADO_CONSERVACAO','RESTRICOES','CAPACIDADE_UTIL_TONELADAS','ATUALIZADO_POR']].concat(listarRegistros_('CONJUNTOS').map(r=>[r.id,r.criado,r.status].concat(r.campos||[])));
    const setRow=sets.find((r,i)=>i>0&&String(r[0])===conjuntoId);
    if(!setRow||String(setRow[2])!=='ATIVO') throw new Error('O conjunto não está ativo.');
    const cond=String(setRow[8]||'APTO').toUpperCase();
    if(cond!=='APTO') throw new Error('O conjunto não está marcado como APTO. Conjuntos com restrição exigem validação explícita antes de movimentar cargas.');
    const parts=getSheet_('PARTICIPACAO_OPERACOES'), pRows=parts.getDataRange().getValues();
    const part=pRows.find((r,i)=>i>0&&String(r[2])===operacaoId&&String(r[3])===conjuntoId&&String(r[5])==='ATIVO');
    if(!part) throw new Error('O conjunto precisa estar previamente designado e ativo nesta operação antes de registrar movimentações.');
    const partId=String(part[0]);
    const moveId=Utilities.getUuid();
    const movimentos=getSheet_('MOVIMENTACOES_OPERACAO');
    if(movimentos.getLastColumn()<10 || ops.getLastColumn()<16) throw new Error('As colunas de controle de viagens ainda não foram preparadas. Execute prepararBaseOperacionalFullTime().');
    movimentos.appendRow([moveId,new Date(),operacaoId,partId,conjuntoId,toneladas,'SIM',observacoes,session.login,viagens]);
    const novoSaldo=Math.max(0,saldo-toneladas);
    ops.getRange(idx+1,3).setValue(novoSaldo<=0.000001?'CONCLUIDA':'EM_ANDAMENTO');
    ops.getRange(idx+1,12).setValue(novoSaldo);
    const pIndex=pRows.findIndex((r,i)=>i>0&&String(r[0])===partId);
    const partRowIndex=pIndex>=1?pIndex+1:parts.getLastRow();
    parts.getRange(partRowIndex,10).setValue(Number(parts.getRange(partRowIndex,10).getValue()||0)+toneladas);
    parts.getRange(partRowIndex,11).setValue(Number(parts.getRange(partRowIndex,11).getValue()||0)+viagens);
    const operationMap=ftOperationHeaderMap_(ops);
    const tripsCol=operationMap.VIAGENS_REALIZADAS;
    if(tripsCol===undefined) throw new Error('A guia OPERACOES não possui coluna de viagens realizadas/concluídas.');
    const totalTrips=Math.max(0,Math.floor(Number(op[tripsCol]||0)))+viagens;
    ops.getRange(idx+1,tripsCol+1).setValue(totalTrips);
    auditar_(session,'REGISTRAR_MOVIMENTACAO','OPERACAO',operacaoId,toneladas+' t; '+viagens+' viagem(ns); conjunto '+conjuntoId+'; saldo '+novoSaldo+' t');
    return {ok:true,saldoRestante:novoSaldo,viagensRealizadas:totalTrips,status:novoSaldo<=0.000001?'CONCLUIDA':'EM_ANDAMENTO',message:'Movimentação registrada: '+viagens+' viagem(ns). Saldo restante: '+novoSaldo+' t.'};
  } finally { lock.releaseLock(); }
}
function remanejarConjuntoOperacaoFullTime(token, data) {
  const session=obterSessao_(token); exigirAdmin_(session); data=data||{};
  const operacaoAtual=texto_(data.operacaoAtualId,100), operacaoDestino=texto_(data.operacaoDestinoId,100), conjuntoId=texto_(data.conjuntoId,100), motivo=texto_(data.motivo,500);
  if(!operacaoAtual||!operacaoDestino||!conjuntoId||!motivo) throw new Error('Informe operação de origem, destino, conjunto e justificativa.');
  if(operacaoAtual===operacaoDestino) throw new Error('A operação de destino deve ser diferente da atual.');
  const ops=getSheet_('OPERACOES').getDataRange().getValues();
  const validOp=id=>ops.some((r,i)=>i>0&&String(r[0])===id&&['ABERTA','EM_ANDAMENTO'].includes(String(r[2])));
  if(!validOp(operacaoAtual)||!validOp(operacaoDestino)) throw new Error('As duas operações precisam estar abertas ou em andamento.');
  const sh=getSheet_('PARTICIPACAO_OPERACOES'), rows=sh.getDataRange().getValues(), idx=rows.findIndex((r,i)=>i>0&&String(r[2])===operacaoAtual&&String(r[3])===conjuntoId&&String(r[5])==='ATIVO');
  if(idx<1) throw new Error('Não existe participação ativa desse conjunto na operação de origem.');
  throw new Error('Regra de integridade: após o aceite do motorista, a escala fica bloqueada. Não é permitido remanejar ou substituir uma participação confirmada. Registre o encerramento/retorno pelo fluxo operacional.');
  sh.getRange(idx+1,6).setValue('SAIU'); sh.getRange(idx+1,8).setValue(new Date()); sh.getRange(idx+1,12).setValue(motivo); sh.getRange(idx+1,13).setValue(session.login);
  const id=Utilities.getUuid(); sh.appendRow([id,new Date(),operacaoDestino,conjuntoId,String(rows[idx][4]||''),'ATIVO',new Date(),'','','0',0,'Transferência: '+motivo,session.login]);
  auditar_(session,'REMANEJAR_CONJUNTO','OPERACAO',operacaoAtual,'Conjunto '+conjuntoId+' transferido para '+operacaoDestino+'. Motivo: '+motivo);
  return {ok:true,message:'Remanejamento registrado. O histórico da operação anterior foi preservado.'};
}
function retornarConjuntoOperacaoFullTime(token, data) {
  const session=obterSessao_(token); exigirAdmin_(session); data=data||{};
  const operacaoId=texto_(data.operacaoId,100), conjuntoId=texto_(data.conjuntoId,100), motivo=texto_(data.motivo,500);
  if(!operacaoId||!conjuntoId||!motivo) throw new Error('Informe operação, conjunto e motivo do retorno.');
  const lock=LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh=getSheet_('PARTICIPACAO_OPERACOES'), rows=sh.getDataRange().getValues();
    const headers=rows[0].map(v=>String(v||'').trim().toUpperCase()), ix={};
    headers.forEach((h,i)=>{if(h&&ix[h]===undefined)ix[h]=i;});
    const idx=rows.findIndex((r,i)=>i>0&&String(r[ix.OPERACAO_ID]||'')===operacaoId&&String(r[ix.CONJUNTO_ID]||'')===conjuntoId&&String(r[ix.STATUS_PARTICIPACAO]||'').toUpperCase()==='SAIU');
    if(idx<1) throw new Error('Não foi encontrada uma saída anterior que permita registrar o retorno.');
    if(rows.some((r,i)=>i>0&&i!==idx&&String(r[ix.CONJUNTO_ID]||'')===conjuntoId&&['OFERTADA','ACEITA','ATIVO','SAIU','EM_VIAGEM'].includes(String(r[ix.STATUS_PARTICIPACAO]||'').toUpperCase()))) {
      throw new Error('Este conjunto ainda possui outra oferta ou participação em andamento.');
    }
    sh.getRange(idx+1,ix.STATUS_PARTICIPACAO+1).setValue('RETORNOU');
    if(ix.RETORNO_EM!==undefined)sh.getRange(idx+1,ix.RETORNO_EM+1).setValue(new Date());
    if(ix.MOTIVO!==undefined)sh.getRange(idx+1,ix.MOTIVO+1).setValue('Retorno: '+motivo);
    if(ix.REGISTRADO_POR!==undefined)sh.getRange(idx+1,ix.REGISTRADO_POR+1).setValue(session.login);
    auditar_(session,'RETORNO_CONJUNTO','OPERACAO',operacaoId,'Conjunto '+conjuntoId+' retornou e foi liberado para nova escala. Motivo: '+motivo);
    return {ok:true,message:'Retorno registrado. O conjunto foi liberado para uma nova escala.'};
  } finally {lock.releaseLock();}
}

function designarConjuntoOperacaoFullTime(token, data) {
  const session = obterSessao_(token); exigirAdmin_(session);
  throw new Error('A designação direta foi desativada. Envie uma oferta ao motorista e aguarde o aceite para confirmar a participação.');
}

function FT_dataChaveElegibilidade_(v) {
  if (!v) return '';
  if (v instanceof Date && isFinite(v.getTime())) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const s=String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0,10);
  const br=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return br[3]+'-'+br[2]+'-'+br[1];
  const d=new Date(s);
  return isFinite(d.getTime())?Utilities.formatDate(d,Session.getScriptTimeZone(),'yyyy-MM-dd'):'';
}
function FT_normalizarTipoDocumento_(v) {
  return String(v||'').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9]/g,'');
}
function FT_documentosToxicologicoPorMotorista_() {
  const sh=getSheet_('DOCUMENTOS'), grid=sh.getDataRange().getValues(), result={};
  if (grid.length<2) return result;
  const headers=grid[0].map(v=>String(v||'').trim().toUpperCase()), ix={};
  headers.forEach((h,i)=>{if(h&&!Object.prototype.hasOwnProperty.call(ix,h))ix[h]=i;});
  ['STATUS','TIPO_DOCUMENTO','ENTIDADE','ID_EXTERNO','DATA_VALIDADE'].forEach(k=>{
    if(ix[k]===undefined) throw new Error('Cabeçalho obrigatório ausente em DOCUMENTOS: '+k);
  });
  grid.slice(1).forEach(r=>{
    const entity=FT_normalizarTipoDocumento_(r[ix.ENTIDADE]), type=FT_normalizarTipoDocumento_(r[ix.TIPO_DOCUMENTO]);
    if (!['MOTORISTA','MOTORISTAS','DRIVER'].includes(entity)) return;
    if (!['TOXICOLOGICO','EXAMETOXICOLOGICO','TOXICOLOGICOCNH'].includes(type)) return;
    const id=String(r[ix.ID_EXTERNO]||'').trim(); if(!id)return;
    const status=FT_normalizarTipoDocumento_(r[ix.STATUS]), validStatus=['APROVADO','ATIVO','VALIDO','REGULAR','CONFERIDO'].includes(status);
    const item={validStatus,expiry:FT_dataChaveElegibilidade_(r[ix.DATA_VALIDADE]),status:String(r[ix.STATUS]||'')};
    if(!result[id] || (item.validStatus && (!result[id].validStatus || item.expiry>result[id].expiry))) result[id]=item;
  });
  return result;
}
function ordenarCandidatosOperacaoFullTime(token, operacaoId) {
  const session=obterSessao_(token); exigirAdmin_(session);
  const opSheet=getSheet_('OPERACOES'),opGrid=opSheet.getDataRange().getValues(),opHeaders=(opGrid[0]||[]).map(v=>String(v||'').trim().toUpperCase()),opIx={};
  opHeaders.forEach((h,i)=>{if(h&&opIx[h]===undefined)opIx[h]=i;});
  const opRow=opGrid.slice(1).find(r=>String(r[opIx.ID]||'')===String(operacaoId));
  if(!opRow) throw new Error('Operação não encontrada.');
  const op={id:String(opRow[opIx.ID]),data:opRow[opIx.DATA_OPERACAO],categoria:String(opRow[opIx.CATEGORIA]||'PADRAO'),volumeTotal:Number(opRow[opIx.VOLUME_TOTAL_TONELADAS]||0),viagensPrevistas:Number(opRow[opIx.TOTAL_VIAGENS_PREVISTAS]||0)};
  const operationDay=FT_dataChaveElegibilidade_(op.data);
  const sets=listarRegistros_('CONJUNTOS'), drivers=listarRegistros_('MOTORISTAS'), driverById={};
  drivers.forEach(d=>driverById[String(d.id)]=d);
  const toxByDriver=FT_documentosToxicologicoPorMotorista_();
  const partsSh=getSheet_('PARTICIPACAO_OPERACOES'), partsGrid=partsSh.getDataRange().getValues();
  const pHeaders=(partsGrid[0]||[]).map(v=>String(v||'').trim().toUpperCase()), pi={};
  pHeaders.forEach((h,i)=>{if(h&&pi[h]===undefined)pi[h]=i;});
  const blocking=new Set(['OFERTADA','ACEITA','ATIVO','SAIU','EM_VIAGEM']),busySets=new Set(),busyDrivers=new Set(),alreadyHandledInOperation=new Set();
  partsGrid.slice(1).forEach(r=>{
    if(String(r[pi.OPERACAO_ID]||'')===String(operacaoId)&&['NAO_RESPONDEU','EXPIRADA','RECUSADA','ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(String(r[pi.STATUS_PARTICIPACAO]||'').trim().toUpperCase())){
      const offerDate=pi.DATA_OPERACAO_OFERTA===undefined?'':String(r[pi.DATA_OPERACAO_OFERTA]||'').slice(0,10);
      const offerStart=pi.HORARIO_OPERACAO_OFERTA===undefined?'':String(r[pi.HORARIO_OPERACAO_OFERTA]||'').trim();
      const offerEnd=pi.JANELA_FIM_OFERTA===undefined?'':String(r[pi.JANELA_FIM_OFERTA]||'').trim();
      const currentStart=String(opRow[opIx.JANELA_INICIO]||'').trim(),currentEnd=String(opRow[opIx.JANELA_FIM]||'').trim();
      const currentDate=opRow[opIx.DATA_OPERACAO] instanceof Date?Utilities.formatDate(opRow[opIx.DATA_OPERACAO],Session.getScriptTimeZone(),'yyyy-MM-dd'):String(opRow[opIx.DATA_OPERACAO]||'').slice(0,10);
      const sameSchedule=!!offerDate&&offerDate===currentDate&&offerStart===currentStart&&offerEnd===currentEnd;
      if(!sameSchedule)return;
      const handledDriver=String(r[pi.MOTORISTA_ID]||'');if(handledDriver)alreadyHandledInOperation.add(handledDriver);
    }
    const status=String(r[pi.STATUS_PARTICIPACAO]||'').trim().toUpperCase();
    if(!blocking.has(status))return;
    if(status==='OFERTADA'){
      const offerDate=pi.DATA_OPERACAO_OFERTA===undefined?'':String(r[pi.DATA_OPERACAO_OFERTA]||'').slice(0,10);
      const offerStart=pi.HORARIO_OPERACAO_OFERTA===undefined?'':String(r[pi.HORARIO_OPERACAO_OFERTA]||'').trim();
      const offerEnd=pi.JANELA_FIM_OFERTA===undefined?'':String(r[pi.JANELA_FIM_OFERTA]||'').trim();
      const currentDate=opRow[opIx.DATA_OPERACAO] instanceof Date?Utilities.formatDate(opRow[opIx.DATA_OPERACAO],Session.getScriptTimeZone(),'yyyy-MM-dd'):String(opRow[opIx.DATA_OPERACAO]||'').slice(0,10);
      if(!offerDate||offerDate!==currentDate||offerStart!==String(opRow[opIx.JANELA_INICIO]||'').trim()||offerEnd!==String(opRow[opIx.JANELA_FIM]||'').trim())return;
      const raw=pi.EXPIRA_EM!==undefined?r[pi.EXPIRA_EM]:'';
      const expiry=raw instanceof Date?raw.getTime():new Date(raw).getTime();
      if(!isFinite(expiry)||expiry<=Date.now())return;
    }
    const sid=String(r[pi.CONJUNTO_ID]||''),did=String(r[pi.MOTORISTA_ID]||'');
    if(sid)busySets.add(sid);if(did)busyDrivers.add(did);
  });
  const availSh=getSheet_('DISPONIBILIDADE_DIARIA'),availGrid=availSh.getDataRange().getValues();
  const ah=(availGrid[0]||[]).map(v=>String(v||'').trim().toUpperCase()),ai={};
  ah.forEach((h,i)=>{if(h&&ai[h]===undefined)ai[h]=i;});
  const availabilityForDay={};
  availGrid.slice(1).forEach(r=>{
    const day=FT_dataChaveElegibilidade_(r[ai.DATA_OPERACAO]),did=String(r[ai.MOTORISTA_ID]||'');
    if(day===operationDay&&did)availabilityForDay[did]=String(r[ai.STATUS_DISPONIBILIDADE]||'').trim().toUpperCase();
  });
  const since=new Date();since.setDate(since.getDate()-29);since.setHours(0,0,0,0);
  const sinceKey=Utilities.formatDate(since,Session.getScriptTimeZone(),'yyyy-MM-dd'),today=Utilities.formatDate(new Date(),Session.getScriptTimeZone(),'yyyy-MM-dd');
  const historyByDriver={};
  partsGrid.slice(1).forEach(r=>{
    const did=String(r[pi.MOTORISTA_ID]||''),day=FT_dataChaveElegibilidade_(r[pi.INICIO_EM]),oid=String(r[pi.OPERACAO_ID]||'');
    if(!did||!day||day<sinceKey||day>today)return;
    const h=historyByDriver[did]||(historyByDriver[did]={operations:new Set(),days:new Set(),today:0,last:''});
    h.operations.add(oid);h.days.add(day);if(day===today)h.today++;if(!h.last||day>h.last)h.last=day;
  });
  const queueGrid=getSheet_('FILA_MOTORISTAS').getDataRange().getValues(),qh=(queueGrid[0]||[]).map(v=>String(v||'').trim().toUpperCase()),qi={};
  qh.forEach((h,i)=>{if(h&&qi[h]===undefined)qi[h]=i;});
  const queueByDriver={};queueGrid.slice(1).forEach(r=>{const did=String(r[qi.MOTORISTA_ID]||'');if(did)queueByDriver[did]=r;});
  const volume=Math.max(0,Number(op.volumeTotal)||0),trips=Math.max(0,Number(op.viagensPrevistas)||0),averageLoad=trips>0?volume/trips:0;
  const candidates=sets.map(s=>{
    const f=s.camposPorNome||{},did=String(f.MOTORISTA_ID||''),driver=driverById[did],df=driver?.camposPorNome||{};
    const cap=Number(String(f.CAPACIDADE_UTIL_TONELADAS||'').replace(',','.'))||0,condition=String(f.ESTADO_CONSERVACAO||'').trim().toUpperCase();
    const cnhExpiry=FT_dataChaveElegibilidade_(df.CNH_VALIDADE),cnhValid=!!cnhExpiry&&(!operationDay||cnhExpiry>=operationDay);
    const category=String(df.CNH_CATEGORIA||'').trim().toUpperCase(),hasTrailer=!!(f.CARRETA_MEIO_ID||f.CARRETA_FINAL_ID);
    const categoryValid=hasTrailer?category==='E':['C','D','E'].includes(category);
    const tox=toxByDriver[did],toxValid=!!tox&&tox.validStatus&&!!tox.expiry&&(!operationDay||tox.expiry>=operationDay);
    const availability=availabilityForDay[did]||'NAO_INFORMADA',availabilityOk=availability!=='INDISPONIVEL';
    const capacityOk=cap>0&&(!averageLoad||cap>=averageLoad),setBusy=busySets.has(String(s.id)),driverBusy=busyDrivers.has(did);
    const hist=historyByDriver[did]||{operations:new Set(),days:new Set(),today:0,last:''},queue=queueByDriver[did],reasons=[];
    if(!driver||driver.status!=='ATIVO')reasons.push('Motorista não está aprovado/ativo');
    if(s.status!=='ATIVO')reasons.push('Conjunto não está ativo');
    if(!cnhExpiry)reasons.push('Validade da CNH não informada');else if(!cnhValid)reasons.push('CNH vencida na data da operação');
    if(!categoryValid)reasons.push(hasTrailer?'CNH categoria E exigida para conjunto com carreta':'Categoria da CNH incompatível');
    if(!tox)reasons.push('Exame toxicológico não cadastrado');
    else if(!tox.validStatus)reasons.push('Exame toxicológico sem aprovação documental');
    else if(!tox.expiry)reasons.push('Validade do exame toxicológico não informada');
    else if(!toxValid)reasons.push('Exame toxicológico vencido na data da operação');
    if(condition!=='APTO')reasons.push('Conjunto não está APTO');
    if(!capacityOk)reasons.push('Capacidade útil insuficiente ou não informada');
    if(!availabilityOk)reasons.push('Motorista indisponível na data');
    if(setBusy)reasons.push('Conjunto já possui oferta/escala em andamento');
    if(driverBusy)reasons.push('Motorista já possui oferta/escala em andamento');
    const alreadyHandled=alreadyHandledInOperation.has(did);
    if(alreadyHandled)reasons.push('Motorista já foi convocado nesta operação e não pode receber nova oferta');
    const eligible=reasons.length===0;
    return {id:String(s.id),driverId:did,driverName:String(df.NOME_COMPLETO||''),cavaloId:String(f.CAVALO_ID||''),capacity:cap,condition,restrictions:String(f.RESTRICOES||''),eligible,statusElegibilidade:eligible?'APTO':(!driver||driver.status!=='ATIVO'||s.status!=='ATIVO'||setBusy||driverBusy||alreadyHandled?'BLOQUEADO':'PENDENTE_REGULARIZACAO'),motivosElegibilidade:reasons,operacoesHoje:hist.today,operacoes30Dias:hist.operations.size,diasDisponivel30Dias:0,diasTrabalhados30Dias:hist.days.size,dataEntradaFila:queue?queue[1]:s.criado,ultimaOperaEm:hist.last,disponibilidadeData:availability,capacidadeCompativel:capacityOk,cnhValida:cnhValid,categoriaCnhValida:categoryValid,exameToxicologicoValido:toxValid,motivoInelegibilidade:reasons.join('; ')};
  });
  const eligible=candidates.filter(c=>c.eligible),byCategory=eligible.filter(c=>op.categoria!=='ALTO_DESEMPENHO'||c.capacity>0);
  const ordered=ordenarElegiveisEscalaFullTime(byCategory.map(c=>({...c,elegivel:true,recusouOperacaoAtual:false})));
  if(op.categoria==='ALTO_DESEMPENHO')ordered.sort((a,b)=>b.capacity-a.capacity);
  if(op.categoria==='MANOBRA_DIFICIL')ordered.sort((a,b)=>a.capacity-b.capacity);
  const orderById={};ordered.forEach((c,i)=>orderById[c.id]=i+1);
  return candidates.map(c=>({...c,posicao:orderById[c.id]||null})).sort((a,b)=>{
    if(a.eligible!==b.eligible)return a.eligible?-1:1;
    if(a.eligible)return a.posicao-b.posicao;
    return String(a.driverName).localeCompare(String(b.driverName),'pt-BR');
  });
}

function FT_DIAGNOSTICAR_BASE_CENTRAL_20261111() {
  const props = PropertiesService.getScriptProperties();
  const registryId = props.getProperty('FT_REGISTRY_DATABASE_ID');
  const authId = props.getProperty('FT_DATABASE_ID');
  if (!registryId) throw new Error('FT_REGISTRY_DATABASE_ID não está configurado.');
  const ss = SpreadsheetApp.openById(registryId);
  const names = ['MOTORISTAS','CAVALOS','CARRETAS','CONJUNTOS','DOCUMENTOS','OPERACOES','PARTICIPACAO_OPERACOES','MOVIMENTACOES_OPERACAO'];
  const result = {
    executadoEm: new Date().toISOString(),
    planilhaPrincipalId: registryId,
    baseAutenticacaoSeparada: !!authId && authId !== registryId,
    guias: names.map(function(name) {
      const sh = ss.getSheetByName(name);
      if (!sh) return { guia: name, existe: false, registros: 0, cabecalhos: [] };
      const width = sh.getLastColumn();
      const headers = width ? sh.getRange(1,1,1,width).getDisplayValues()[0] : [];
      const rows = sh.getLastRow();
      return {
        guia: name,
        existe: true,
        registros: Math.max(0, rows - 1),
        colunas: width,
        cabecalhos: headers,
        primeiraLinha: rows > 1 ? sh.getRange(2,1,1,width).getDisplayValues()[0] : []
      };
    }),
    leituraBackend: ['MOTORISTAS','CAVALOS','CARRETAS','CONJUNTOS','OPERACOES'].map(function(name) {
      try {
        return { guia: name, registrosLidos: listarRegistros_(name).length };
      } catch (e) {
        return { guia: name, erro: String(e && e.message || e) };
      }
    })
  };
  Logger.log('FULL TIME — DIAGNÓSTICO DA BASE CENTRAL: ' + JSON.stringify(result));
  return result;
}


/**
 * Contrato canônico das guias operacionais da Full Time.
 * Auditoria somente leitura: não cria, renomeia nem altera cabeçalhos/dados.
 */
function FT_AUDITAR_CONTRATO_CABECALHOS_20261111() {
  const expectedId='11f2Z2ojMpGI4BSMtRA3CtvwFqy0dnVtA3-CArYr2HdE';
  const registryId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID')||'';
  if(registryId!==expectedId) throw new Error('FT_REGISTRY_DATABASE_ID não aponta para a planilha principal autorizada.');
  const ss=SpreadsheetApp.openById(registryId);
  const schemas={
    MOTORISTAS:['ID','CRIADO_EM','STATUS','NOME_COMPLETO','CPF','TELEFONE','EMAIL','CNH_NUMERO','CNH_CATEGORIA','CNH_VALIDADE','CIDADE_UF','OBSERVACOES'],
    CAVALOS:['ID','CRIADO_EM','STATUS','PLACA','MARCA','MODELO','ANO','TARA_TONELADAS','PBTC_MAX_TONELADAS','OBSERVACOES','CAPACIDADE_CARGA_TONELADAS'],
    CARRETAS:['ID','CRIADO_EM','STATUS','PLACA','TIPO_CARRETA','TARA_TONELADAS','CAPACIDADE_CARGA_TONELADAS','PBTC_MAX_TONELADAS','OBSERVACOES'],
    CONJUNTOS:['ID','CRIADO_EM','STATUS','MOTORISTA_ID','CAVALO_ID','CARRETA_MEIO_ID','CARRETA_FINAL_ID','OBSERVACOES','ESTADO_CONSERVACAO','RESTRICOES','CAPACIDADE_UTIL_TONELADAS','ATUALIZADO_POR'],
    DOCUMENTOS:['ID_DOCUMENTO','CRIADO_EM','STATUS','TIPO_DOCUMENTO','ENTIDADE','ID_EXTERNO','NUMERO_DOCUMENTO','DATA_EMISSAO','DATA_VALIDADE','OBSERVACOES'],
    OPERACOES:['ID','CRIADO_EM','STATUS','DATA_OPERACAO','CLIENTE','NOME_OPERACAO','ORIGEM','DESTINO','CATEGORIA','VOLUME_TOTAL_TONELADAS','TOTAL_VIAGENS_PREVISTAS','SALDO_TONELADAS','OBSERVACOES','CRIADO_POR','VIAGENS_REALIZADAS','TIPO_OPERACAO','PRODUTO_SERVICO','DISTANCIA_KM','DATA_ENTREGA','JANELA_INICIO','JANELA_FIM','TEMPO_ESTIMADO_HORAS'],
    PARTICIPACAO_OPERACOES:['ID','CRIADO_EM','OPERACAO_ID','CONJUNTO_ID','MOTORISTA_ID','STATUS_PARTICIPACAO','INICIO_EM','SAIDA_EM','RETORNO_EM','TONELADAS_MOVIMENTADAS','VIAGENS_CONCLUIDAS','MOTIVO','REGISTRADO_POR','OFERTADA_EM','RESPONDIDA_EM','EXPIRA_EM','ORIGEM_OFERTA','OBSERVACOES_OFERTA','DATA_OPERACAO_OFERTA','HORARIO_OPERACAO_OFERTA','JANELA_FIM_OFERTA'],
    MOVIMENTACOES_OPERACAO:['ID','DATA_HORA','OPERACAO_ID','PARTICIPACAO_ID','CONJUNTO_ID','TONELADAS','VIAGEM_CONCLUIDA','OBSERVACOES','REGISTRADO_POR','QUANTIDADE_VIAGENS'],
    LOCAIS:['ID','CRIADO_EM','STATUS','NOME_LOCAL','CLIENTE','TIPO_LOCAL','ENDERECO','CIDADE_UF','REGRAS_OBSERVACOES'],
    REGRAS_OPERACIONAIS:['ID','CRIADO_EM','STATUS','LOCAL_ID','PESO_MIN_TONELADAS','PESO_MAX_TONELADAS','TIPO_CAVALO','TIPO_CARRETA','EXIGENCIAS','OBSERVACOES'],
    DISPONIBILIDADE_DIARIA:['ID','CRIADO_EM','DATA_OPERACAO','MOTORISTA_ID','STATUS_DISPONIBILIDADE','CONFIRMADO_EM','INDISPONIVEL_EM','MOTIVO','ATUALIZADO_POR'],
    FILA_MOTORISTAS:['ID','DATA_ENTRADA','MOTORISTA_ID','CONJUNTO_ID','STATUS_FILA','ULTIMA_OFERTA_EM','ULTIMA_OPERACAO_CONCLUIDA_EM','VIAGENS_PERIODO','OBSERVACOES'],
    EVENTOS_ESCALA:['ID','DATA_HORA','TIPO_EVENTO','OPERACAO_ID','MOTORISTA_ID','CONJUNTO_ID','POSICAO_ANTERIOR','POSICAO_NOVA','MOTIVO','REGISTRADO_POR','OFERTA_ID'],
    ENTRADA_OPERACOES_IA:['ID','RECEBIDO_EM','ORIGEM_MENSAGEM','MENSAGEM_BRUTA','CLIENTE','NOME_OPERACAO','ORIGEM','DESTINO','DATA_OPERACAO','VOLUME_TONELADAS','VIAGENS_PREVISTAS','PRODUTO','TIPO_OPERACAO','STATUS_INTERPRETACAO','OPERACAO_ID','OBSERVACOES','INTERPRETACAO_JSON','PROCESSADO_EM']
  };
  const comparar=(a,b)=>a.length===b.length&&a.every((v,i)=>String(v).trim().toUpperCase()===String(b[i]).trim().toUpperCase());
  const guias=Object.keys(schemas).map(name=>{
    const sh=ss.getSheetByName(name);
    if(!sh)return {guia:name,ok:false,erro:'GUIA_AUSENTE',esperado:schemas[name]};
    const atual=sh.getLastColumn()?sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0].map(v=>String(v||'').trim()):[];
    const ok=comparar(atual,schemas[name]);
    return {guia:name,ok:ok,colunasAtuais:atual.length,colunasEsperadas:schemas[name].length,cabecalhosAtuais:atual,cabecalhosEsperados:ok?undefined:schemas[name]};
  });
  const result={planilhaId:registryId,planilhaNome:ss.getName(),baseAutenticacaoSeparada:!!PropertiesService.getScriptProperties().getProperty('FT_DATABASE_ID')&&PropertiesService.getScriptProperties().getProperty('FT_DATABASE_ID')!==registryId,guiasOk:guias.filter(x=>x.ok).length,guiasComDivergencia:guias.filter(x=>!x.ok).length,guias:guias};
  Logger.log('FULLTIME_CONTRATO_CABECALHOS: '+JSON.stringify(result));
  return result;
}


/**
 * GERA DOCUMENTOS FICTÍCIOS DE EXAME TOXICOLÓGICO PARA HOMOLOGAÇÃO.
 * Restrito a cadastros cujo nome começa com "Motorista Fictício".
 * Não altera MOTORISTAS, CNH, conjuntos ou documentos reais.
 * Idempotente: não duplica documento de teste já aprovado e válido.
 */
function FT_GERAR_DOCUMENTOS_TOXICOLOGICOS_FICTICIOS_20261112() {
  const sh = getSheet_('DOCUMENTOS');
  const lastCol = sh.getLastColumn();
  if (lastCol < 1 || sh.getLastRow() < 1) throw new Error('Guia DOCUMENTOS sem cabeçalho.');
  const headers = sh.getRange(1,1,1,lastCol).getDisplayValues()[0].map(v=>String(v||'').trim().toUpperCase());
  const ix = {};
  headers.forEach((h,i)=>{if(h&&!Object.prototype.hasOwnProperty.call(ix,h))ix[h]=i;});
  const required = ['ID_DOCUMENTO','CRIADO_EM','STATUS','TIPO_DOCUMENTO','ENTIDADE','ID_EXTERNO','NUMERO_DOCUMENTO','DATA_EMISSAO','DATA_VALIDADE','OBSERVACOES'];
  const missing = required.filter(k=>ix[k]===undefined);
  if(missing.length) throw new Error('Cabeçalhos ausentes em DOCUMENTOS: '+missing.join(', '));

  const drivers = listarRegistros_('MOTORISTAS').filter(d=>/^motorista fict[ií]cio\b/i.test(String(d.nome||d.campos?.[0]||'')));
  if(!drivers.length) throw new Error('Nenhum cadastro com nome "Motorista Fictício" foi encontrado. Nenhum dado foi gravado.');

  const now = new Date();
  const issue = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const expiry = new Date(2030, 11, 31);
  const values = sh.getLastRow()>1 ? sh.getRange(2,1,sh.getLastRow()-1,lastCol).getValues() : [];
  const existing = new Set();
  values.forEach(row=>{
    const ent=FT_normalizarTipoDocumento_(row[ix.ENTIDADE]);
    const typ=FT_normalizarTipoDocumento_(row[ix.TIPO_DOCUMENTO]);
    const id=String(row[ix.ID_EXTERNO]||'').trim();
    const st=FT_normalizarTipoDocumento_(row[ix.STATUS]);
    const valid=FT_dataChaveElegibilidade_(row[ix.DATA_VALIDADE]);
    if(['MOTORISTA','MOTORISTAS','DRIVER'].includes(ent) &&
       ['TOXICOLOGICO','EXAMETOXICOLOGICO','TOXICOLOGICOCNH'].includes(typ) &&
       id && ['APROVADO','ATIVO','VALIDO','REGULAR','CONFERIDO'].includes(st) &&
       valid && valid>='2026-11-12') existing.add(id);
  });

  const pending = drivers.filter(d=>d.id&&!existing.has(String(d.id)));
  if(pending.length) {
    const rows = pending.map(d=>{
      const row = new Array(lastCol).fill('');
      row[ix.ID_DOCUMENTO]='DOC-TESTE-'+Utilities.getUuid();
      row[ix.CRIADO_EM]=now;
      row[ix.STATUS]='APROVADO';
      row[ix.TIPO_DOCUMENTO]='EXAME TOXICOLÓGICO';
      row[ix.ENTIDADE]='MOTORISTA';
      row[ix.ID_EXTERNO]=String(d.id);
      row[ix.NUMERO_DOCUMENTO]='TESTE-FICTICIO-'+String(d.id).slice(-8);
      row[ix.DATA_EMISSAO]=issue;
      row[ix.DATA_VALIDADE]=expiry;
      row[ix.OBSERVACOES]='DADO FICTÍCIO — HOMOLOGAÇÃO DE ESCALA AUTOMÁTICA. NÃO POSSUI VALIDADE LEGAL.';
      return row;
    });
    sh.getRange(sh.getLastRow()+1,1,rows.length,lastCol).setValues(rows);
  }
  const result={sucesso:true,modo:'HOMOLOGACAO_COM_DADOS_FICTICIOS',motoristasFicticiosEncontrados:drivers.length,documentosNovos:pending.length,jaPossuiDocumentoAprovadoValido:drivers.length-pending.length,validadeAte:'31/12/2030',aviso:'Documentos exclusivamente fictícios para testes; não representam exames reais.'};
  Logger.log('FULL TIME — DOCUMENTOS FICTÍCIOS: '+JSON.stringify(result));
  return result;
}


/** Histórico operacional individual do motorista — consulta administrativa. */
function obterHistoricoMotoristaFullTime(token,motoristaId){
  const session=obterSessao_(token);exigirAdmin_(session);
  motoristaId=texto_(motoristaId,120);if(!motoristaId)throw new Error('Motorista não informado.');
  const dateOut=v=>{
    if(v===null||v===undefined||v==='')return '';
    if(v instanceof Date)return isNaN(v.getTime())?'':Utilities.formatDate(v,Session.getScriptTimeZone(),'dd/MM/yyyy HH:mm:ss');
    return String(v);
  };
  const driver=listarRegistros_('MOTORISTAS').find(x=>String(x.id)===motoristaId);
  if(!driver)throw new Error('Motorista não encontrado.');
  const psh=getSheet_('PARTICIPACAO_OPERACOES'),pgrid=psh.getDataRange().getValues(),ph=(pgrid[0]||[]).map(v=>String(v||'').trim().toUpperCase()),pi={};
  ph.forEach((h,i)=>{if(h&&pi[h]===undefined)pi[h]=i;});
  ['MOTORISTA_ID','OPERACAO_ID','STATUS_PARTICIPACAO'].forEach(k=>{if(pi[k]===undefined)throw new Error('Coluna '+k+' não encontrada em PARTICIPACAO_OPERACOES.');});
  const osh=getSheet_('OPERACOES'),ogrid=osh.getDataRange().getValues(),oh=(ogrid[0]||[]).map(v=>String(v||'').trim().toUpperCase()),oi={};
  oh.forEach((h,i)=>{if(h&&oi[h]===undefined)oi[h]=i;});
  const ops={};ogrid.slice(1).forEach(r=>{const id=String(r[oi.ID]||'');if(id)ops[id]={id,nome:String(r[oi.NOME_OPERACAO]||''),status:String(r[oi.STATUS]||''),data:dateOut(r[oi.DATA_OPERACAO]),origem:String(r[oi.ORIGEM]||''),destino:String(r[oi.DESTINO]||''),cliente:String(r[oi.CLIENTE]||'')};});
  const sets=listarRegistros_('CONJUNTOS'),setById={};sets.forEach(s=>{setById[String(s.id)]={id:String(s.id),nome:'Conjunto '+String(s.id).slice(-6),capacidade:String(s.camposPorNome?.CAPACIDADE_UTIL_TONELADAS||'')};});
  const history=pgrid.slice(1).map(r=>{
    if(String(r[pi.MOTORISTA_ID]||'')!==motoristaId)return null;
    let status=String(r[pi.STATUS_PARTICIPACAO]||'').trim().toUpperCase();
    const rawExpiry=pi.EXPIRA_EM!==undefined?r[pi.EXPIRA_EM]:'',expiryMs=rawExpiry instanceof Date?rawExpiry.getTime():new Date(rawExpiry).getTime();
    if(status==='OFERTADA'&&(!isFinite(expiryMs)||expiryMs<=Date.now()))status='NAO_RESPONDEU';
    if(status==='EXPIRADA')status='NAO_RESPONDEU';
    const opId=String(r[pi.OPERACAO_ID]||''),setId=String(r[pi.CONJUNTO_ID]||'');
    return {id:String(r[pi.ID]||''),status,operacao:ops[opId]||{id:opId,nome:'Operação não localizada',status:'',data:'',origem:'',destino:'',cliente:''},conjunto:setById[setId]||{id:setId,nome:setId?'Conjunto '+setId.slice(-6):'—',capacidade:''},criadoEm:dateOut(r[pi.CRIADO_EM]),ofertadaEm:dateOut(pi.OFERTADA_EM!==undefined?r[pi.OFERTADA_EM]:''),respondidaEm:dateOut(pi.RESPONDIDA_EM!==undefined?r[pi.RESPONDIDA_EM]:''),inicioEm:dateOut(pi.INICIO_EM!==undefined?r[pi.INICIO_EM]:''),saidaEm:dateOut(pi.SAIDA_EM!==undefined?r[pi.SAIDA_EM]:''),retornoEm:dateOut(pi.RETORNO_EM!==undefined?r[pi.RETORNO_EM]:''),expiraEm:dateOut(pi.EXPIRA_EM!==undefined?r[pi.EXPIRA_EM]:''),motivo:String((pi.MOTIVO!==undefined?r[pi.MOTIVO]:'')||''),origemOferta:String((pi.ORIGEM_OFERTA!==undefined?r[pi.ORIGEM_OFERTA]:'')||'')};
  }).filter(Boolean).sort((a,b)=>String(b.ofertadaEm||b.criadoEm).localeCompare(String(a.ofertadaEm||a.criadoEm)));
  const active=history.find(h=>['ACEITA','ATIVO','SAIU','EM_VIAGEM'].includes(h.status));
  const latest=history[0]||null;
  const counts={convocacoes:history.length,aceitas:history.filter(h=>['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(h.status)).length,recusadas:history.filter(h=>h.status==='RECUSADA').length,expiradas:history.filter(h=>h.status==='NAO_RESPONDEU'||h.status==='EXPIRADA').length,participacoesConcluidas:history.filter(h=>h.status==='RETORNOU').length};
  return {motorista:{id:String(driver.id),nome:String(driver.camposPorNome?.NOME_COMPLETO||''),status:String(driver.status||''),cnhCategoria:String(driver.camposPorNome?.CNH_CATEGORIA||''),cnhValidade:String(driver.camposPorNome?.CNH_VALIDADE||'')},statusAtual:active?active.status:latest?latest.status:'SEM_CONVOCACAO',operacaoAtual:active?active.operacao:null,counts,history};
}



/**
 * AUDITORIA SOMENTE LEITURA — vínculo de motoristas e ofertas.
 * Não grava, cria, exclui, renomeia nem altera dados ou cabeçalhos.
 * Executar manualmente no Apps Script: FT_AUDITAR_VINCULOS_E_OFERTAS_20261113
 */
/**
 * Saneia contas fictícias legadas e reafirma os vínculos das 40 contas atuais.
 * Remove somente logins motora01..motora40; preserva contas atuais, admins,
 * motoristas, conjuntos, operações, participações e eventos.
 */
function FT_CORRIGIR_CONTAS_MOTORISTAS_TESTE_20261113() {
  const auth=SpreadsheetApp.openById(getDbId_());
  const registryId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
  if(!registryId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
  const registry=SpreadsheetApp.openById(registryId);
  const users=auth.getSheetByName('USUARIOS'), driversSh=registry.getSheetByName('MOTORISTAS');
  if(!users||!driversSh)throw new Error('Guia USUARIOS ou MOTORISTAS ausente.');
  const headerMap=sh=>{
    const h=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0],m={};
    h.forEach((v,i)=>{const k=String(v||'').trim().toUpperCase();if(k&&m[k]===undefined)m[k]=i;});
    return m;
  };
  const um=headerMap(users),dm=headerMap(driversSh);
  ['LOGIN','PERFIL','MOTORISTA_ID','ATIVO','EMAIL','NOME'].forEach(k=>{if(um[k]===undefined)throw new Error('Cabeçalho ausente em USUARIOS: '+k);});
  ['ID','EMAIL','NOME_COMPLETO'].forEach(k=>{if(dm[k]===undefined)throw new Error('Cabeçalho ausente em MOTORISTAS: '+k);});
  const ur=users.getDataRange().getValues(),dr=driversSh.getDataRange().getValues();
  const drivers=dr.slice(1).filter(r=>String(r[dm.ID]||'').trim());
  const driverByEmail={};
  drivers.forEach(r=>{const e=String(r[dm.EMAIL]||'').trim().toLowerCase();if(e){if(driverByEmail[e])throw new Error('E-mail duplicado em MOTORISTAS: '+e);driverByEmail[e]=r;}});
  const legacy=[],current=[],otherMotorist=[];
  ur.slice(1).forEach((r,i)=>{
    if(String(r[um.PERFIL]||'').toUpperCase()!=='MOTORISTA')return;
    const login=String(r[um.LOGIN]||'').trim().toLowerCase();
    if(/^motora(?:0[1-9]|[1-3][0-9]|40)$/.test(login))legacy.push({row:i+2,login});
    else if(/^[^\s@]+@example\.test$/i.test(login)||/^[^\s@]+@example\.test$/i.test(String(r[um.EMAIL]||'')))current.push({row:i+2,login,email:String(r[um.EMAIL]||r[um.LOGIN]||'').trim().toLowerCase(),name:String(r[um.NOME]||'').trim(),motoristaId:String(r[um.MOTORISTA_ID]||'').trim()});
    else otherMotorist.push(login);
  });
  if(drivers.length!==40)throw new Error('Proteção: esperados exatamente 40 motoristas; encontrados '+drivers.length+'. Nada foi alterado.');
  if(legacy.length!==40)throw new Error('Proteção: esperadas exatamente 40 contas legadas motora01..40; encontradas '+legacy.length+'. Nada foi alterado.');
  if(current.length!==40)throw new Error('Proteção: esperadas exatamente 40 contas atuais com e-mail .test; encontradas '+current.length+'. Nada foi alterado.');
  if(otherMotorist.length)throw new Error('Existem outras contas MOTORISTA fora dos dois grupos esperados: '+otherMotorist.join(', ')+'. Nada foi alterado.');
  const seen=new Set(),updates=[];
  current.forEach(a=>{
    const d=driverByEmail[a.email];
    if(!d)throw new Error('Conta atual sem motorista correspondente por e-mail: '+a.login+'. Nada foi alterado.');
    const id=String(d[dm.ID]).trim(),name=String(d[dm.NOME_COMPLETO]||'').trim();
    if(a.name&&name&&a.name.toUpperCase()!==name.toUpperCase())throw new Error('Nome divergente para '+a.login+': '+a.name+' / '+name+'. Nada foi alterado.');
    if(seen.has(id))throw new Error('Mais de uma conta atual aponta para o mesmo motorista: '+id+'. Nada foi alterado.');
    seen.add(id);updates.push({row:a.row,id,login:a.login});
  });
  if(seen.size!==40)throw new Error('Proteção: não foi possível vincular exatamente os 40 motoristas. Nada foi alterado.');
  // Primeiro reafirma os 40 vínculos por e-mail; depois exclui apenas as 40 contas legadas.
  updates.forEach(x=>users.getRange(x.row,um.MOTORISTA_ID+1).setValue(x.id));
  legacy.sort((a,b)=>b.row-a.row).forEach(x=>users.deleteRow(x.row));
  const result={ok:true,contasLegadasExcluidas:legacy.length,contasAtuaisPreservadas:current.length,vinculosAtualizados:updates.length,motoristasPreservados:drivers.length,outrasContasMotorista:otherMotorist.length,baseAutenticacao:auth.getId(),baseOperacional:registryId,escopo:'Somente USUARIOS: contas fictícias legadas motora01..motora40'};
  Logger.log('FULL TIME — SANEAMENTO DE CONTAS FICTÍCIAS: '+JSON.stringify(result));
  return result;
}

function FT_AUDITAR_VINCULOS_E_OFERTAS_20261113() {
  const props=PropertiesService.getScriptProperties();
  const registryId=props.getProperty('FT_REGISTRY_DATABASE_ID')||'';
  const authId=props.getProperty(FT_CONFIG.DB_PROPERTY)||'';
  if(!registryId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
  if(!authId)throw new Error('FT_DATABASE_ID não configurado.');
  const registry=SpreadsheetApp.openById(registryId);
  const auth=SpreadsheetApp.openById(authId);
  const read=(ss,name)=>{
    const sh=ss.getSheetByName(name);
    if(!sh)throw new Error('Guia obrigatória ausente: '+name+' em '+ss.getName());
    const grid=sh.getDataRange().getValues();
    const headers=(grid[0]||[]).map(v=>String(v||'').trim().toUpperCase());
    const ix={};headers.forEach((h,i)=>{if(h&&ix[h]===undefined)ix[h]=i;});
    return {sheet:sh,headers,ix,rows:grid.slice(1).filter(r=>r.some(v=>v!==''&&v!==null))};
  };
  const users=read(auth,'USUARIOS');
  const drivers=read(registry,'MOTORISTAS');
  const sets=read(registry,'CONJUNTOS');
  const parts=read(registry,'PARTICIPACAO_OPERACOES');
  const ops=read(registry,'OPERACOES');
  const events=registry.getSheetByName('EVENTOS_ESCALA');
  const get=(r,ix,k)=>ix[k]===undefined?'':r[ix[k]];
  const norm=v=>String(v==null?'':v).trim();
  const driverById=new Map(),opById=new Map(),setById=new Map();
  drivers.rows.forEach(r=>{const id=norm(get(r,drivers.ix,'ID'));if(id&&!driverById.has(id))driverById.set(id,r);});
  ops.rows.forEach(r=>{const id=norm(get(r,ops.ix,'ID'));if(id&&!opById.has(id))opById.set(id,r);});
  sets.rows.forEach(r=>{const id=norm(get(r,sets.ix,'ID'));if(id&&!setById.has(id))setById.set(id,r);});
  const duplicate=(rows,ix,key)=>{
    const map={};rows.forEach(r=>{const v=norm(get(r,ix,key));if(v)(map[v]||(map[v]=0),map[v]++);});
    return Object.keys(map).filter(k=>map[k]>1).map(k=>({valor:k,ocorrencias:map[k]}));
  };
  const accounts=users.rows.map(r=>({
    usuarioId:norm(get(r,users.ix,'ID')),
    login:norm(get(r,users.ix,'LOGIN')),
    nome:norm(get(r,users.ix,'NOME')),
    perfil:norm(get(r,users.ix,'PERFIL')).toUpperCase(),
    ativo:String(get(r,users.ix,'ATIVO')).toUpperCase()==='TRUE',
    motoristaId:norm(get(r,users.ix,'MOTORISTA_ID'))
  }));
  const driverAccounts=accounts.filter(a=>a.perfil==='MOTORISTA');
  const accountAudit=driverAccounts.map(a=>{
    const d=driverById.get(a.motoristaId);
    return {usuarioId:a.usuarioId,login:a.login,nomeConta:a.nome,motoristaId:a.motoristaId,
      contaAtiva:a.ativo,cadastroEncontrado:!!d,
      nomeCadastro:d?norm(get(d,drivers.ix,'NOME_COMPLETO')):'',
      statusCadastro:d?norm(get(d,drivers.ix,'STATUS')):'',
      divergenciaNome:!!(d&&a.nome&&norm(get(d,drivers.ix,'NOME_COMPLETO'))&&a.nome.toUpperCase()!==norm(get(d,drivers.ix,'NOME_COMPLETO')).toUpperCase()),
      problema:!a.motoristaId?'MOTORISTA_ID_VAZIO':!d?'MOTORISTA_ID_SEM_CADASTRO':!a.ativo?'CONTA_INATIVA':''
    };
  });
  const participationAudit=parts.rows.map(r=>{
    const id=norm(get(r,parts.ix,'ID')),driverId=norm(get(r,parts.ix,'MOTORISTA_ID'));
    const opId=norm(get(r,parts.ix,'OPERACAO_ID')),setId=norm(get(r,parts.ix,'CONJUNTO_ID'));
    const status=norm(get(r,parts.ix,'STATUS_PARTICIPACAO')).toUpperCase();
    const expRaw=get(r,parts.ix,'EXPIRA_EM');
    const exp=expRaw instanceof Date?expRaw.getTime():new Date(expRaw).getTime();
    return {ofertaId:id,motoristaId:driverId,nomeMotorista:driverById.has(driverId)?norm(get(driverById.get(driverId),drivers.ix,'NOME_COMPLETO')):'',
      operacaoId:opId,operacaoEncontrada:opById.has(opId),nomeOperacao:opById.has(opId)?norm(get(opById.get(opId),ops.ix,'NOME_OPERACAO')):'',
      conjuntoId:setId,conjuntoEncontrado:setById.has(setId),status,expiraEm:expRaw instanceof Date?expRaw.toISOString():norm(expRaw),
      ofertaVencida:status==='OFERTADA'&&(!isFinite(exp)||exp<=Date.now()),
      motoristaEncontrado:driverById.has(driverId)};
  });
  const offersByDriver={};
  participationAudit.forEach(o=>{if(o.motoristaId)(offersByDriver[o.motoristaId]||(offersByDriver[o.motoristaId]=[])).push(o);});
  const setDriverAudit=sets.rows.map(r=>{
    const setId=norm(get(r,sets.ix,'ID')),driverId=norm(get(r,sets.ix,'MOTORISTA_ID'));
    return {conjuntoId:setId,motoristaId:driverId,nomeMotorista:driverById.has(driverId)?norm(get(driverById.get(driverId),drivers.ix,'NOME_COMPLETO')):'',
      motoristaEncontrado:driverById.has(driverId),statusConjunto:norm(get(r,sets.ix,'STATUS'))};
  });
  const issues=[];
  accountAudit.forEach(a=>{if(a.problema)issues.push({tipo:a.problema,usuarioId:a.usuarioId,login:a.login,motoristaId:a.motoristaId});if(a.divergenciaNome)issues.push({tipo:'NOME_DIVERGENTE_CONTA_CADASTRO',usuarioId:a.usuarioId,motoristaId:a.motoristaId,nomeConta:a.nomeConta,nomeCadastro:a.nomeCadastro});});
  const accountsPerDriver={};driverAccounts.forEach(a=>{if(a.motoristaId)(accountsPerDriver[a.motoristaId]||(accountsPerDriver[a.motoristaId]=[])).push(a.login);});
  Object.keys(accountsPerDriver).forEach(id=>{if(accountsPerDriver[id].length>1)issues.push({tipo:'MAIS_DE_UMA_CONTA_POR_MOTORISTA',motoristaId:id,logins:accountsPerDriver[id]});});
  participationAudit.forEach(o=>{
    if(!o.motoristaEncontrado)issues.push({tipo:'OFERTA_COM_MOTORISTA_INEXISTENTE',ofertaId:o.ofertaId,motoristaId:o.motoristaId});
    if(!o.operacaoEncontrada)issues.push({tipo:'OFERTA_COM_OPERACAO_INEXISTENTE',ofertaId:o.ofertaId,operacaoId:o.operacaoId});
    if(!o.conjuntoEncontrado)issues.push({tipo:'OFERTA_COM_CONJUNTO_INEXISTENTE',ofertaId:o.ofertaId,conjuntoId:o.conjuntoId});
    if(o.ofertaVencida)issues.push({tipo:'OFERTA_VENCIDA_AINDA_OFERTADA',ofertaId:o.ofertaId,motoristaId:o.motoristaId,operacaoId:o.operacaoId,expiraEm:o.expiraEm});
  });
  setDriverAudit.forEach(s=>{if(s.motoristaId&&!s.motoristaEncontrado)issues.push({tipo:'CONJUNTO_COM_MOTORISTA_INEXISTENTE',conjuntoId:s.conjuntoId,motoristaId:s.motoristaId});});
  const byStatus={};participationAudit.forEach(o=>byStatus[o.status]=(byStatus[o.status]||0)+1);
  const result={
    executadoEm:new Date().toISOString(),modo:'SOMENTE_LEITURA',
    bases:{principalId:registryId,autenticacaoId:authId,basesSeparadas:registryId!==authId},
    contagens:{contas:accounts.length,contasMotorista:driverAccounts.length,motoristas:drivers.rows.length,conjuntos:sets.rows.length,operacoes:ops.rows.length,participacoes:parts.rows.length,ofertasPorStatus:byStatus},
    contasMotorista:accountAudit,
    conjuntos:setDriverAudit,
    ofertas:participationAudit,
    duplicidades:{idsUsuarios:duplicate(users.rows,users.ix,'ID'),logins:duplicate(users.rows,users.ix,'LOGIN'),idsMotoristas:duplicate(drivers.rows,drivers.ix,'ID'),idsConjuntos:duplicate(sets.rows,sets.ix,'ID'),idsOperacoes:duplicate(ops.rows,ops.ix,'ID'),idsParticipacoes:duplicate(parts.rows,parts.ix,'ID')},
    eventosEscala:{guiaExiste:!!events,registros:events?Math.max(0,events.getLastRow()-1):0},
    problemas:issues
  };
  const countByType={};issues.forEach(x=>countByType[x.tipo]=(countByType[x.tipo]||0)+1);
  const userByLogin={};accounts.forEach(a=>{userByLogin[a.login.toLowerCase()]=a;});
  const driverIdentity=drivers.rows.map(r=>({
    id:norm(get(r,drivers.ix,'ID')),
    nome:norm(get(r,drivers.ix,'NOME_COMPLETO')),
    email:norm(get(r,drivers.ix,'EMAIL')).toLowerCase()
  }));
  const accountIdentity=driverAccounts.map(a=>{
    const raw=users.rows.find(r=>norm(get(r,users.ix,'LOGIN')).toLowerCase()===a.login.toLowerCase());
    return {login:a.login,nomeConta:a.nome,emailConta:raw?norm(get(raw,users.ix,'EMAIL')).toLowerCase():'',motoristaIdAtual:a.motoristaId};
  });
  const identityCrosscheck=accountIdentity.map(a=>{
    const byEmail=a.emailConta?driverIdentity.filter(d=>d.email&&d.email===a.emailConta):[];
    const byName=a.nomeConta?driverIdentity.filter(d=>d.nome&&d.nome.toUpperCase()===a.nomeConta.toUpperCase()):[];
    return {login:a.login,nomeConta:a.nomeConta,emailConta:a.emailConta,motoristaIdAtual:a.motoristaId,
      candidatosEmail:byEmail.map(d=>({id:d.id,nome:d.nome,email:d.email})),
      candidatosNome:byName.map(d=>({id:d.id,nome:d.nome,email:d.email})),
      correspondenciaUnica:byEmail.length===1?'EMAIL':byName.length===1?'NOME':(byEmail.length>1||byName.length>1?'AMBIGUA':'NAO_IDENTIFICADA'),
      idCandidato:byEmail.length===1?byEmail[0].id:byName.length===1?byName[0].id:''
    };
  });
  const identityCounts={};
  identityCrosscheck.forEach(x=>identityCounts[x.correspondenciaUnica]=(identityCounts[x.correspondenciaUnica]||0)+1);
  const compact={
    executadoEm:result.executadoEm,modo:result.modo,bases:result.bases,contagens:result.contagens,
    resumoIdentidade:identityCounts,
    contasComCorrespondencia:identityCrosscheck.filter(x=>x.idCandidato).map(x=>({login:x.login,idCandidato:x.idCandidato,metodo:x.correspondenciaUnica})),
    contasSemCorrespondencia:identityCrosscheck.filter(x=>!x.idCandidato).map(x=>({login:x.login,nomeConta:x.nomeConta,motoristaIdAtual:x.motoristaIdAtual})),
    idsMotoristasCadastrados:driverIdentity.map(d=>d.id),
    duplicidades:result.duplicidades,eventosEscala:result.eventosEscala,problemasPorTipo:countByType
  };

  Logger.log('FULL TIME — AUDITORIA DE VÍNCULOS E OFERTAS: '+JSON.stringify(compact));
  return result;
}

/**
 * Diagnóstico pontual: compara contas, cadastros, conjuntos e ofertas pendentes.
 * SOMENTE LEITURA. Não cria, altera ou exclui dados.
 * Execute no editor Apps Script e consulte o Registro de execução.
 */
function FT_DIAGNOSTICAR_PORTAL_OFERTAS_20261113() {
  const props=PropertiesService.getScriptProperties();
  const authId=props.getProperty('FT_DATABASE_ID');
  const registryId=props.getProperty('FT_REGISTRY_DATABASE_ID');
  if(!authId||!registryId)throw new Error('IDs das bases não configurados.');
  const auth=SpreadsheetApp.openById(authId),reg=SpreadsheetApp.openById(registryId);
  const read=(ss,name)=>{
    const sh=ss.getSheetByName(name);
    if(!sh)throw new Error('Guia ausente: '+name);
    const v=sh.getDataRange().getValues(),h=(v[0]||[]).map(x=>String(x||'').trim().toUpperCase()),ix={};
    h.forEach((x,i)=>{if(x&&ix[x]===undefined)ix[x]=i;});
    return {rows:v.slice(1),ix};
  };
  const users=read(auth,'USUARIOS'),drivers=read(reg,'MOTORISTAS'),sets=read(reg,'CONJUNTOS'),parts=read(reg,'PARTICIPACAO_OPERACOES');
  const val=(r,ix,k)=>ix[k]===undefined?'':String(r[ix[k]]==null?'':r[ix[k]]).trim();
  const driverById=new Map(drivers.rows.map(r=>[val(r,drivers.ix,'ID'),r]));
  const accountByDriver=new Map();
  users.rows.forEach(r=>{
    if(val(r,users.ix,'PERFIL').toUpperCase()!=='MOTORISTA')return;
    const id=val(r,users.ix,'MOTORISTA_ID');
    if(id)accountByDriver.set(id,{login:val(r,users.ix,'LOGIN'),nome:val(r,users.ix,'NOME'),ativo:val(r,users.ix,'ATIVO')});
  });
  const setById=new Map(sets.rows.map(r=>[val(r,sets.ix,'ID'),r]));
  const offers=parts.rows.filter(r=>val(r,parts.ix,'STATUS_PARTICIPACAO').toUpperCase()==='OFERTADA')
    .map(r=>{
      const driverId=val(r,parts.ix,'MOTORISTA_ID'),setId=val(r,parts.ix,'CONJUNTO_ID'),opId=val(r,parts.ix,'OPERACAO_ID');
      const d=driverById.get(driverId),a=accountByDriver.get(driverId),set=setById.get(setId);
      return {ofertaId:val(r,parts.ix,'ID'),motoristaId:driverId,
        nomeCadastro:d?val(d,drivers.ix,'NOME_COMPLETO'):'MOTORISTA_NAO_ENCONTRADO',
        conta:a||null,conjuntoId:setId,motoristaDoConjunto:set?val(set,sets.ix,'MOTORISTA_ID'):'CONJUNTO_NAO_ENCONTRADO',
        operacaoId:opId,origemOferta:val(r,parts.ix,'ORIGEM_OFERTA'),
        expiraEm:parts.ix.EXPIRA_EM!==undefined&&r[parts.ix.EXPIRA_EM] instanceof Date?r[parts.ix.EXPIRA_EM].toISOString():val(r,parts.ix,'EXPIRA_EM')};
    });
  const result={
    executadoEm:new Date().toISOString(),modo:'SOMENTE_LEITURA',
    bases:{autenticacao:authId,operacional:registryId},
    cabecalhosParticipacao:{motoristaId:parts.ix.MOTORISTA_ID,id:parts.ix.ID,status:parts.ix.STATUS_PARTICIPACAO,operacaoId:parts.ix.OPERACAO_ID,conjuntoId:parts.ix.CONJUNTO_ID},
    contasMotorista:users.rows.filter(r=>val(r,users.ix,'PERFIL').toUpperCase()==='MOTORISTA').length,
    motoristas:drivers.rows.length,ofertasOfertadas:offers.length,ofertas:offers
  };
  Logger.log('FULL TIME — DIAGNÓSTICO PORTAL x CONVOCAÇÃO: '+JSON.stringify(result));
  return result;
}


/**
 * Exclusão lógica protegida de operação.
 * Nunca apaga linhas, destinos, tickets, comprovantes ou histórico.
 * Só permite marcar EXCLUIDA uma operação ABERTA sem qualquer vínculo operacional.
 */
function excluirOperacaoSeguraFullTime(token, operacaoId) {
  const session=obterSessao_(token); exigirAdmin_(session);
  operacaoId=texto_(operacaoId,100);
  if(!operacaoId)throw new Error('Informe a operação que deseja excluir.');
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try {
    const registryId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');if(!registryId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
    const ss=SpreadsheetApp.openById(registryId);
    const ops=ss.getSheetByName('OPERACOES');if(!ops)throw new Error('Guia OPERACOES não encontrada.');
    const grid=ops.getDataRange().getValues(),headers=(grid[0]||[]).map(v=>String(v||'').trim().toUpperCase()),ix={};
    headers.forEach((h,i)=>{if(h&&ix[h]===undefined)ix[h]=i;});
    if(ix.ID===undefined||ix.STATUS===undefined)throw new Error('Estrutura de OPERACOES incompatível. Exclusão bloqueada.');
    const rowIndex=grid.findIndex((r,i)=>i>0&&String(r[ix.ID]||'')===operacaoId);
    if(rowIndex<1)throw new Error('Operação não encontrada.');
    const row=grid[rowIndex],status=String(row[ix.STATUS]||'').trim().toUpperCase();
    if(status!=='ABERTA')throw new Error('Somente operações com status ABERTA podem ser excluídas. Operações antigas, em andamento ou concluídas devem ser encerradas/inativadas, nunca apagadas.');
    const dependencies=['PARTICIPACAO_OPERACOES','MOVIMENTACOES_OPERACAO','TICKETS','ALOCACAO_DESTINOS','CONTROLE_EQUIPE_OPERACAO'];
    const linked=[];
    dependencies.forEach(name=>{
      const sh=ss.getSheetByName(name);if(!sh||sh.getLastRow()<2)return;
      const h=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0].map(v=>String(v||'').trim().toUpperCase());
      const col=h.indexOf('OPERACAO_ID');
      if(col<0)throw new Error('Não foi possível verificar vínculos na guia '+name+'. Exclusão bloqueada por segurança.');
      const values=sh.getRange(2,col+1,sh.getLastRow()-1,1).getDisplayValues();
      const count=values.filter(v=>String(v[0]||'')===operacaoId).length;
      if(count)linked.push(name+': '+count);
    });
    if(linked.length)throw new Error('Exclusão bloqueada. A operação possui histórico/vínculos: '+linked.join('; ')+'. Nenhum dado foi alterado.');
    ops.getRange(rowIndex+1,ix.STATUS+1).setValue('EXCLUIDA');
    if(typeof auditar_==='function')auditar_(session,'EXCLUSAO_LOGICA','OPERACAO',operacaoId,'Operação marcada como EXCLUIDA; dados preservados integralmente.');
    return {ok:true,id:operacaoId,status:'EXCLUIDA',message:'Operação marcada como excluída. Nenhuma linha, destino ou histórico foi apagado.'};
  } finally {lock.releaseLock();}
}

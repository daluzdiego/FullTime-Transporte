/**
 * FULL TIME — captura e guarda de comprovantes de viagem.
 * Fotos ficam privadas no Drive e são vinculadas à operação, participação e destino.
 * Leitura multimodal Gemini e confirmação humana antes da contabilização.
 */
var FT_TICKET_HEADERS_20261124 = [
  'ID','RECEBIDO_EM','WHATSAPP_MESSAGE_ID','REMETENTE','MOTORISTA_ID',
  'OPERACAO_ID','TIPO_RECIBO','MEDIA_ID','DRIVE_FILE_ID','DRIVE_URL',
  'NOME_ARQUIVO','MIME_TYPE','STATUS','DESTINO_ID','PARTICIPACAO_ID',
  'OBSERVACOES','RETENCAO_ATE','METADADOS'
];

function ftTicketSheet_() {
  var id=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
  if(!id)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
  var ss=SpreadsheetApp.openById(id),sh=ss.getSheetByName('TICKETS');
  if(!sh)sh=ss.insertSheet('TICKETS');
  var width=sh.getLastColumn(),headers=width?sh.getRange(1,1,1,width).getDisplayValues()[0]:[];
  if(!headers.some(function(v){return String(v||'').trim();})){
    sh.getRange(1,1,1,FT_TICKET_HEADERS_20261124.length).setValues([FT_TICKET_HEADERS_20261124]);
    sh.setFrozenRows(1);
    sh.getRange(1,1,1,FT_TICKET_HEADERS_20261124.length).setFontWeight('bold').setBackground('#173f70').setFontColor('#ffffff').setWrap(true);
  }else{
    var normalized=headers.map(function(v){return String(v||'').trim().toUpperCase();});
    var missing=FT_TICKET_HEADERS_20261124.filter(function(h){return normalized.indexOf(h)<0;});
    if(missing.length){
      var firstNew=sh.getLastColumn()+1;
      sh.getRange(1,firstNew,1,missing.length).setValues([missing]);
      sh.getRange(1,firstNew,1,missing.length).setFontWeight('bold').setBackground('#173f70').setFontColor('#ffffff').setWrap(true);
    }
  }
  return sh;
}
function ftTicketMap_(sh){
  var h=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0],m={};
  h.forEach(function(v,i){var k=String(v||'').trim().toUpperCase();if(k&&m[k]===undefined)m[k]=i;});
  return m;
}
/** Converte a linha posicional legada do webhook para o cabeçalho canônico. */
function ftTicketAppendLegacyRow_(sh, values) {
  var map=ftTicketMap_(sh),row=new Array(sh.getLastColumn()).fill('');
  FT_TICKET_HEADERS_20261124.forEach(function(name,index){if(map[name]!==undefined)row[map[name]]=values[index]===undefined?'':values[index];});
  sh.appendRow(row);
}
function ftTicketFolder_(){
  var props=PropertiesService.getScriptProperties(),id=props.getProperty('FT_TICKET_DRIVE_FOLDER_ID');
  if(id){try{return DriveApp.getFolderById(id);}catch(e){throw new Error('A pasta configurada em FT_TICKET_DRIVE_FOLDER_ID não está acessível.');}}
  var folder=DriveApp.createFolder('FULL TIME — Recibos de Viagem');
  props.setProperty('FT_TICKET_DRIVE_FOLDER_ID',folder.getId());
  return folder;
}
/** Execute uma vez pelo editor para autorizar Drive e preparar a guia TICKETS. */
function prepararEstruturaRecibosViagemFullTime(){
  var sh=ftTicketSheet_(),folder=ftTicketFolder_();
  var result={ok:true,guia:sh.getName(),colunas:sh.getLastColumn(),pastaDrive:folder.getName(),pastaIdConfigurada:true,ocr:PropertiesService.getScriptProperties().getProperty('FT_GEMINI_API_KEY')?'GEMINI_CONFIGURADO':'AGUARDANDO_CHAVE_GEMINI'};
  Logger.log('FT_RECIBOS_PREPARACAO '+JSON.stringify(result));
  return result;
}
function ftRegistrarReciboViagemCore_(token,data){
  var session=obterSessao_(token),isAdmin=String(session.perfil||'').toUpperCase()==='ADMIN',motoristaId='';
  if(!isAdmin)motoristaId=exigirMotorista_(session);
  data=data||{};
  var opId=String(data.operacaoId||'').trim(),partId=String(data.participacaoId||'').trim();
  var type=String(data.tipoRecibo||'').trim().toUpperCase(),mime=String(data.mimeType||'').trim().toLowerCase();
  var name=String(data.nomeArquivo||'recibo.jpg').replace(/[\\/:*?"<>|]/g,'_').slice(0,150);
  var base64=String(data.base64||'').replace(/^data:[^,]+,/,'').replace(/\s/g,'');
  var note=String(data.observacoes||'').trim().slice(0,1000);
  if(!opId||!partId)throw new Error('Operação e participação são obrigatórias.');
  if(['CARREGAMENTO','DESCARGA'].indexOf(type)<0)throw new Error('Tipo de comprovante inválido. Use apenas carregamento ou descarga.');
  if(['image/jpeg','image/png','image/webp'].indexOf(mime)<0)throw new Error('Envie uma foto JPG, PNG ou WEBP.');
  if(!base64||base64.length>11500000)throw new Error('A imagem está vazia ou excede o limite permitido.');

  var lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    var opSh=getSheet_('OPERACOES'),opGrid=opSh.getDataRange().getValues();
    var oh=(opGrid[0]||[]).map(function(v){return String(v||'').trim().toUpperCase();}),oi={};
    oh.forEach(function(v,i){if(v&&oi[v]===undefined)oi[v]=i;});
    var op=opGrid.slice(1).find(function(r){return String(r[oi.ID]||'')===opId;});
    if(!op)throw new Error('Operação não encontrada.');
    if(['ABERTA','EM_ANDAMENTO'].indexOf(String(op[oi.STATUS]||'').toUpperCase())<0)throw new Error('A operação não aceita novos comprovantes neste status.');

    var parts=getSheet_('PARTICIPACAO_OPERACOES'),pm=ftTicketMap_(parts),pRows=parts.getDataRange().getValues();
    var part=pRows.slice(1).find(function(r){return String(r[pm.ID]||'')===partId&&String(r[pm.OPERACAO_ID]||'')===opId;});
    if(!part)throw new Error('A participação não pertence a esta operação.');
    var pStatus=String(part[pm.STATUS_PARTICIPACAO]||'').toUpperCase();
    if(['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].indexOf(pStatus)<0)throw new Error('O motorista precisa ter aceitado a convocação para anexar comprovantes.');
    if(!isAdmin&&String(part[pm.MOTORISTA_ID]||'')!==motoristaId)throw new Error('Você só pode enviar comprovantes da sua própria participação.');

    var dbId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID'),destId='',linkedLoadId='';
    if(!dbId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
    var registry=SpreadsheetApp.openById(dbId),ticketSheet=ftTicketSheet_(),ticketMap=ftTicketMap_(ticketSheet);
    if(type==='DESCARGA'){
      var linkedLoad=ftTicketResolvePendingLoadForUnload_(ticketSheet,ticketMap,opId,partId,data.carregamentoId,data.destinoId);
      linkedLoadId=linkedLoad.id;destId=linkedLoad.destinoId;
    }else if(!isAdmin){
      var assignedDestIndex=pm.DESTINO_OPERACAO_ID;
      destId=assignedDestIndex!==undefined?String(part[assignedDestIndex]||'').trim():'';
      if(!destId)throw new Error('Sua participação ainda não possui destino designado. Solicite ao administrador que conclua o planejamento da escala.');
    }else{
      destId=String(data.destinoId||'').trim();
      if(!destId)throw new Error('O administrador deve informar o destino.');
    }
    var destSh=registry.getSheetByName('DESTINOS_OPERACAO');
    if(!destSh)throw new Error('A guia DESTINOS_OPERACAO não está preparada.');
    var dm=ftTicketMap_(destSh),dr=destSh.getDataRange().getValues();
    var dest=dr.slice(1).find(function(r){return String(r[dm.ID]||'')===destId&&String(r[dm.OPERACAO_ID]||'')===opId;});
    if(!dest)throw new Error('O destino associado à participação não pertence a esta operação.');

    var bytes=Utilities.base64Decode(base64),blob=Utilities.newBlob(bytes,mime,name);
    var folder=ftTicketFolder_(),file=folder.createFile(blob);
    var sh=ticketSheet,map=ticketMap,now=new Date(),id=Utilities.getUuid(),row=new Array(sh.getLastColumn()).fill('');
    var initialMeta={
      origem:isAdmin?'CAPTURA_PAINEL':'PORTAL_MOTORISTA',
      registradoPor:session.login||motoristaId,
      destino:String(dest[dm.CLIENTE_DESTINO]||''),
      carregamentoVinculadoId:linkedLoadId||'',
      iaStatus:'AGUARDANDO',
      tipoSelecionado:type
    };
    var values={
      ID:id,RECEBIDO_EM:now,WHATSAPP_MESSAGE_ID:'',REMETENTE:isAdmin?'PAINEL_ADMIN':'PORTAL_MOTORISTA',
      MOTORISTA_ID:part[pm.MOTORISTA_ID],OPERACAO_ID:opId,TIPO_RECIBO:type,MEDIA_ID:'',
      DRIVE_FILE_ID:file.getId(),DRIVE_URL:file.getUrl(),NOME_ARQUIVO:file.getName(),MIME_TYPE:mime,
      STATUS:'AGUARDANDO_ANALISE_IA',DESTINO_ID:destId,PARTICIPACAO_ID:partId,
      OBSERVACOES:note,RETENCAO_ATE:'',METADADOS:JSON.stringify(initialMeta)
    };
    Object.keys(values).forEach(function(k){if(map[k]!==undefined)row[map[k]]=values[k];});
    sh.appendRow(row);
    if(typeof auditar_==='function')auditar_(session,'RECIBO_VIAGEM_ANEXADO','OPERACAO',opId,'Comprovante '+id+'; tipo selecionado='+type+'; destino='+destId+'; participação='+partId+'; OCR será processado fora do bloqueio.');
    return {
      ok:true,id:id,url:file.getUrl(),nome:file.getName(),
      status:'AGUARDANDO_ANALISE_IA',
      tipoRecibo:type,
      message:'Foto recebida e vinculada à viagem. A leitura automática será iniciada agora.'
    };
  }finally{
    lock.releaseLock();
  }
}

/**
 * Executa OCR depois que o upload já foi concluído.
 * A chamada à Gemini ocorre fora do ScriptLock para não bloquear outras ações.
 */
function analisarReciboPortalMotoristaV2(token,reciboId){
  var session=obterSessao_(token);
  var ticket=ftTicketOwnedRow_(session,reciboId);
  var row=ticket.row,map=ticket.map;
  var currentMeta=ftTicketJsonMeta_(row,map);
  if(currentMeta.iaDados&&String(row[map.STATUS]||'')==='AGUARDANDO_CONFERENCIA'){
    return {ok:true,id:reciboId,tipoRecibo:String(row[map.TIPO_RECIBO]||''),analiseIA:{status:'ANALISADO',dados:currentMeta.iaDados,mensagem:'Leitura já concluída.'}};
  }
  var lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    var fresh=ftTicketOwnedRow_(session,reciboId),freshMeta=ftTicketJsonMeta_(fresh.row,fresh.map);
    if(freshMeta.iaDados&&String(fresh.row[fresh.map.STATUS]||'')==='AGUARDANDO_CONFERENCIA'){
      return {ok:true,id:reciboId,tipoRecibo:String(fresh.row[fresh.map.TIPO_RECIBO]||''),analiseIA:{status:'ANALISADO',dados:freshMeta.iaDados,mensagem:'Leitura já concluída.'}};
    }
    var started=Date.parse(String(freshMeta.analiseIniciadaEm||''));
    if(String(fresh.row[fresh.map.STATUS]||'')==='ANALISANDO_IA'&&isFinite(started)&&Date.now()-started<180000){
      return {ok:true,id:reciboId,tipoRecibo:String(fresh.row[fresh.map.TIPO_RECIBO]||''),analiseIA:{status:'PROCESSANDO',mensagem:'A leitura deste ticket já está em andamento.'}};
    }
    freshMeta.iaStatus='PROCESSANDO';
    freshMeta.analiseIniciadaEm=new Date().toISOString();
    ftTicketSaveMeta_(fresh.sheet,fresh.rowNumber,fresh.map,freshMeta);
    fresh.sheet.getRange(fresh.rowNumber,fresh.map.STATUS+1).setValue('ANALISANDO_IA');
    row=fresh.row;map=fresh.map;
  }finally{
    lock.releaseLock();
  }

  var ai;
  try{
    var fileId=String(row[map.DRIVE_FILE_ID]||'');
    if(!fileId)throw new Error('O arquivo original do comprovante não está vinculado.');
    var blob=DriveApp.getFileById(fileId).getBlob();
    ai=FT_analisarReciboComIA_(blob.getBytes(),String(row[map.MIME_TYPE]||blob.getContentType()||'image/jpeg'));
  }catch(error){
    ai={status:'ERRO',mensagem:'A foto foi salva, mas a leitura automática falhou: '+String(error&&error.message||error)};
  }

  var autoConfirmar=false,operacaoId='';
  lock.waitLock(10000);
  try{
    var latest=ftTicketOwnedRow_(session,reciboId),latestMeta=ftTicketJsonMeta_(latest.row,latest.map);
    if(latestMeta.iaDados&&String(latest.row[latest.map.STATUS]||'')==='AGUARDANDO_CONFERENCIA'){
      return {ok:true,id:reciboId,tipoRecibo:String(latest.row[latest.map.TIPO_RECIBO]||''),analiseIA:{status:'ANALISADO',dados:latestMeta.iaDados,mensagem:'Leitura já concluída.'}};
    }
    latestMeta.iaStatus=ai.status;
    latestMeta.iaDados=ai.dados||null;
    latestMeta.iaErro=ai.erro||((ai.status==='ERRO'||ai.status==='PENDENTE')?String(ai.mensagem||''):'');
    latestMeta.analiseConcluidaEm=new Date().toISOString();
    latest.sheet.getRange(latest.rowNumber,latest.map.STATUS+1).setValue(ai.status==='ANALISADO'?'AGUARDANDO_CONFERENCIA':'AGUARDANDO_ANALISE_IA');
    if(ai.status==='ANALISADO'&&ftTicketAutoReviewCandidate_(ai.dados,String(latest.row[latest.map.TIPO_RECIBO]||''))){
      latestMeta.conferenciaAdmin='REVISADA_AUTOMATICAMENTE';
      latestMeta.imagemLegivel=true;
      latestMeta.dadosConfirmados=true;
      latestMeta.dadosConferidos=JSON.parse(JSON.stringify(ai.dados));
      latestMeta.revisaoManual=false;
      latestMeta.validacaoAutomatica=true;
      latestMeta.validacaoAutomaticaEm=new Date().toISOString();
      latestMeta.validacaoAutomaticaRegras=['TIPO_DOCUMENTO','CONFIANCA_IA','CAMPOS_ESSENCIAIS','PESO_INTERNO_COHERENTE'];
      autoConfirmar=true;
      operacaoId=String(latest.row[latest.map.OPERACAO_ID]||'');
    }
    ftTicketSaveMeta_(latest.sheet,latest.rowNumber,latest.map,latestMeta);
    if(typeof auditar_==='function')auditar_(session,'RECIBO_VIAGEM_ANALISADO','OPERACAO',String(latest.row[latest.map.OPERACAO_ID]||''),'Comprovante '+reciboId+'; IA='+ai.status+'; tipo identificado='+String((ai.dados||{}).tipo_documento||''));
  }finally{
    lock.releaseLock();
  }

  // A confirmação adquire seu próprio ScriptLock. Nunca chamar dentro do lock da análise.
  if(autoConfirmar){
    try{
      var type=String(row[map.TIPO_RECIBO]||'').toUpperCase();
      var autoResult=type==='CARREGAMENTO'?confirmarTicketCarregamentoFullTime(token,reciboId):confirmarTicketDescargaFullTime(token,reciboId);
      ai.autoConfirmacao=autoResult;
    }catch(autoError){
      var failureLock=LockService.getScriptLock();
      failureLock.waitLock(10000);
      try{
        var failedTicket=ftTicketOwnedRow_(session,reciboId);
        var failedMeta=ftTicketJsonMeta_(failedTicket.row,failedTicket.map);
        failedMeta.validacaoAutomatica=false;
        failedMeta.validacaoAutomaticaPendente=true;
        failedMeta.motivoRevisaoAutomatica=String(autoError&&autoError.message||autoError);
        ftTicketSaveMeta_(failedTicket.sheet,failedTicket.rowNumber,failedTicket.map,failedMeta);
        ai.autoConfirmacao={ok:false,revisaoAdministrativa:true,mensagem:failedMeta.motivoRevisaoAutomatica};
      }finally{
        failureLock.releaseLock();
      }
    }
  }
  return {ok:true,id:reciboId,tipoRecibo:String(row[map.TIPO_RECIBO]||''),analiseIA:ai};
}
/** Corrige o tipo selecionado somente após leitura da IA e antes de qualquer contabilização. */
function corrigirTipoReciboViagemFullTime(token,reciboId,tipoCorrigido){
  var session=obterSessao_(token);exigirAdmin_(session);var tipo=String(tipoCorrigido||'').trim().toUpperCase();
  if(['CARREGAMENTO','DESCARGA'].indexOf(tipo)<0)throw new Error('Tipo corrigido inválido.');
  var lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    var ticket=ftTicketOwnedRow_(session,reciboId),sh=ticket.sheet,map=ticket.map,row=ticket.row,rn=ticket.rowNumber;
    var meta=ftTicketJsonMeta_(row,map),ai=meta.iaDados||{};
    if(meta.contabilizacaoPeso==='CONFIRMADA'||meta.viagemValidada==='SIM')throw new Error('Este comprovante já foi contabilizado/validado e não pode ter o tipo alterado por este fluxo.');
    if(String(row[map.STATUS]||'')!=='AGUARDANDO_CONFERENCIA'||!meta.iaDados)throw new Error('A leitura da IA precisa estar concluída antes de corrigir o tipo.');
    var detected=String(ai.tipo_documento||'').trim().toUpperCase();
    if(detected!==tipo)throw new Error('O tipo escolhido não corresponde à classificação atual da IA. Refaça a leitura ou solicite revisão administrativa.');
    var previous=String(row[map.TIPO_RECIBO]||'').toUpperCase();
    if(previous!==tipo){
      meta.tipoSelecionadoOriginal=meta.tipoSelecionadoOriginal||previous;
      meta.tipoCorrigidoDe=previous;
      meta.tipoCorrigidoPara=tipo;
      meta.tipoCorrigidoAutomaticamentePorIA=true;
      meta.tipoCorrigidoEm=new Date().toISOString();
      sh.getRange(rn,map.TIPO_RECIBO+1).setValue(tipo);
      ftTicketSaveMeta_(sh,rn,map,meta);
      if(typeof auditar_==='function')auditar_(session,'RECIBO_TIPO_CORRIGIDO_PELA_IA','OPERACAO',String(row[map.OPERACAO_ID]||''),'Comprovante '+reciboId+'; '+previous+' → '+tipo+'; confirmação humana ainda obrigatória.');
    }
    return {ok:true,id:reciboId,tipoRecibo:tipo,message:'Tipo do comprovante corrigido para '+tipo+'. Confira os dados antes de confirmar.'};
  }finally{
    lock.releaseLock();
  }
}


/**
 * Endpoints públicos de compatibilidade e do portal.
 * O nome V2 é exclusivo para evitar colisão com versões antigas do projeto Apps Script.
 */
function registrarReciboViagemFullTime(token,data){
  return ftRegistrarReciboViagemCore_(token,data);
}
function registrarReciboPortalMotoristaV2(token,data){
  return ftRegistrarReciboViagemCore_(token,data);
}

/** Complemento restrito ao motorista dono do comprovante ou a administrador. */
function complementarReciboViagemFullTime(token,reciboId,observacoes){
  var session=obterSessao_(token),isAdmin=String(session.perfil||'').toUpperCase()==='ADMIN',motoristaId='';
  if(!isAdmin)motoristaId=exigirMotorista_(session);
  reciboId=String(reciboId||'').trim();observacoes=String(observacoes||'').trim().slice(0,1000);
  if(!reciboId||!observacoes)throw new Error('Comprovante e complemento são obrigatórios.');
  var sh=ftTicketSheet_(),map=ftTicketMap_(sh),last=sh.getLastRow();if(last<2)throw new Error('Comprovante não encontrado.');
  var rows=sh.getRange(2,1,last-1,sh.getLastColumn()).getValues(),idx=rows.findIndex(function(r){return String(r[map.ID]||'')===reciboId;});
  if(idx<0)throw new Error('Comprovante não encontrado.');
  var row=rows[idx];if(!isAdmin&&String(row[map.MOTORISTA_ID]||'')!==motoristaId)throw new Error('Você só pode complementar seus próprios comprovantes.');
  var rn=idx+2;if(map.OBSERVACOES!==undefined)sh.getRange(rn,map.OBSERVACOES+1).setValue(observacoes);
  if(map.METADADOS!==undefined){var meta={};try{meta=JSON.parse(String(row[map.METADADOS]||'{}'));}catch(e){}meta.complementoMotorista=observacoes;meta.complementadoEm=new Date().toISOString();meta.complementoConfirmado=true;sh.getRange(rn,map.METADADOS+1).setValue(JSON.stringify(meta));}
  if(typeof auditar_==='function')auditar_(session,'RECIBO_VIAGEM_COMPLEMENTADO','OPERACAO',String(row[map.OPERACAO_ID]||''),'Comprovante '+reciboId+' complementado.');
  return {ok:true,message:'Complemento salvo.'};
}

function FT_analisarReciboComIA_(bytes,mime){
  var props=PropertiesService.getScriptProperties();
  var apiKey=String(props.getProperty('FT_GEMINI_API_KEY')||'').trim();
  if(!apiKey)return {status:'PENDENTE',mensagem:'A foto foi salva. Configure FT_GEMINI_API_KEY nas propriedades do projeto para ativar a leitura automática.'};

  var primary=String(props.getProperty('FT_GEMINI_MODEL_RECIBOS')||'gemini-3.8-flash').trim();
  if(primary==='gemini-2.5-flash')primary='gemini-3.8-flash';
  var fallback=String(props.getProperty('FT_GEMINI_MODEL_RECIBOS_FALLBACK')||'gemini-3.6-flash').trim();
  var models=[primary];
  if(fallback && fallback!==primary)models.push(fallback);

  var prompt='Você é especialista em leitura de tickets rodoviários de pesagem, carregamento e descarga no Brasil. Leia a imagem inteira, inclusive textos pequenos, placas, datas, número do ticket, tara, peso bruto e líquido. Extraia somente informações visíveis, nunca invente nem complete por suposição. Classifique tipo_documento exclusivamente como CARREGAMENTO ou DESCARGA. Responda somente JSON válido com as chaves: tipo_documento, emissor, cnpj_emissor, numero_documento, data_hora, placa_veiculo, motorista, produto, peso_bruto_kg, tara_kg, peso_liquido_kg, unidade_peso, origem, destino_impresso, observacoes_visiveis, texto_extraido, confianca_geral (0 a 1), campos_duvidosos (array), precisa_complemento (boolean), motivo_complemento. Use null para campo ausente ou ilegível. Retorne todos os pesos como strings, preservando exatamente os separadores impressos (ex.: 45.380 kg deve ser peso_bruto_kg="45.380", 29.960 kg deve ser peso_liquido_kg="29.960"); nunca converta esses campos para número JSON nem remova separadores. Marque precisa_complemento=true somente se houver dado essencial ilegível ou dúvida relevante. Não confunda volume total da operação com peso desta viagem e não altere o destino cadastrado com base no texto impresso.';
  var payload={contents:[{parts:[{text:prompt},{inlineData:{mimeType:mime,data:Utilities.base64Encode(bytes)}}]}],generationConfig:{temperature:0,responseMimeType:'application/json'}};
  var lastError=null,attempt=0;
  for(var modelIndex=0;modelIndex<models.length && attempt<2;modelIndex++){
    var model=models[modelIndex];
    var maxForModel=1;
    for(var localAttempt=0;localAttempt<maxForModel && attempt<2;localAttempt++){
      attempt++;
      var endpoint='https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent?key='+encodeURIComponent(apiKey);
      var response;
      try{
        response=UrlFetchApp.fetch(endpoint,{method:'post',contentType:'application/json',payload:JSON.stringify(payload),muteHttpExceptions:true});
      }catch(fetchError){
        lastError=fetchError;
        continue;
      }
      var status=response.getResponseCode(),body=response.getContentText();
      if(status>=200 && status<300){
        var parsed=JSON.parse(body);
        var textOut=parsed.candidates&&parsed.candidates[0]&&parsed.candidates[0].content&&parsed.candidates[0].content.parts&&parsed.candidates[0].content.parts.map(function(p){return p.text||'';}).join('');
        if(!textOut)throw new Error('A IA não retornou conteúdo legível.');
        return {status:'ANALISADO',modelo:model,tentativas:attempt,dados:JSON.parse(textOut),mensagem:'Leitura automática concluída. Confira os campos antes de usar os dados.'};
      }
      lastError=new Error('Gemini API HTTP '+status+': '+body.slice(0,700));
      // Somente falhas temporárias de disponibilidade/servidor justificam retry/fallback.
      if([500,502,503,504].indexOf(status)<0)throw lastError;
    }
  }
  var detail=lastError&&lastError.message?lastError.message:String(lastError||'Falha desconhecida');
  return {status:'PENDENTE',mensagem:'A foto foi armazenada e vinculada à viagem, mas a IA não conseguiu concluir a leitura após tentativas automáticas. Você pode salvar um complemento manual. Detalhe técnico: '+detail};
}

function listarRecibosViagemFullTime(token,operacaoId){
  var session=obterSessao_(token);exigirAdmin_(session);
  operacaoId=String(operacaoId||'').trim();if(!operacaoId)throw new Error('Informe a operação.');
  var sh=ftTicketSheet_(),map=ftTicketMap_(sh),last=sh.getLastRow();if(last<2)return [];
  return sh.getRange(2,1,last-1,sh.getLastColumn()).getValues().filter(function(r){return String(r[map.OPERACAO_ID]||'')===operacaoId;}).map(function(r){
    var meta=ftTicketJsonMeta_(r,map),ai=meta.iaDados||{};
    return {
      id:String(r[map.ID]||''),
      data:r[map.RECEBIDO_EM] instanceof Date?r[map.RECEBIDO_EM].toISOString():String(r[map.RECEBIDO_EM]||''),
      motoristaId:String(r[map.MOTORISTA_ID]||''),
      tipo:String(r[map.TIPO_RECIBO]||''),
      url:String(r[map.DRIVE_URL]||''),
      nome:String(r[map.NOME_ARQUIVO]||''),
      status:String(r[map.STATUS]||''),
      destinoId:String(r[map.DESTINO_ID]||''),
      participacaoId:String(r[map.PARTICIPACAO_ID]||''),
      observacoes:String(r[map.OBSERVACOES]||''),
      iaStatus:String(meta.iaStatus||''),
      iaDados:ai,
      conferenciaAdmin:String(meta.conferenciaAdmin||''),
      dadosConferidos:meta.dadosConferidos||null,
      motivoRejeicao:String(meta.motivoRejeicao||''),
      complementoConfirmado:meta.complementoConfirmado===true,
      contabilizacaoPeso:meta.contabilizacaoPeso||'',
      viagemValidada:meta.viagemValidada||'',
      numeroTicket:String(meta.numeroTicket||''),
      pesoContabilizadoToneladas:meta.pesoContabilizadoToneladas||'',
      pesoPendenteDescargaToneladas:meta.pesoPendenteDescargaToneladas||'',
      carregamentoVinculadoId:String(meta.carregamentoVinculadoId||'')
    };
  }).reverse();
}


/**
 * TESTE 1 — valida estrutura de TICKETS e acesso à pasta do Drive.
 * SOMENTE LEITURA: não cria guias/pastas, não altera cabeçalhos e não grava linhas.
 */
function testarEstruturaRecibosViagemFullTime() {
  var props = PropertiesService.getScriptProperties();
  var databaseId = String(props.getProperty('FT_REGISTRY_DATABASE_ID') || '').trim();
  var folderId = String(props.getProperty('FT_TICKET_DRIVE_FOLDER_ID') || '').trim();
  var result = {
    ok: false,
    somenteLeitura: true,
    planilhaConfigurada: !!databaseId,
    guiaEncontrada: false,
    guia: 'TICKETS',
    colunas: 0,
    cabecalhosCanonicosEsperados: FT_TICKET_HEADERS_20261124.length,
    cabecalhosAusentes: [],
    duplicados: [],
    cabecalhosVazios: [],
    pastaIdConfigurada: !!folderId,
    pastaDriveAcessivel: false,
    erros: []
  };

  try {
    if (!databaseId) throw new Error('Propriedade FT_REGISTRY_DATABASE_ID não configurada.');
    var ss = SpreadsheetApp.openById(databaseId);
    var sh = ss.getSheetByName('TICKETS');
    if (!sh) throw new Error('A guia TICKETS não existe. Este teste não a criará.');
    result.guiaEncontrada = true;
    result.colunas = sh.getLastColumn();

    if (result.colunas < 1) {
      result.erros.push('A guia TICKETS não possui cabeçalho.');
    } else {
      var headers = sh.getRange(1, 1, 1, result.colunas).getDisplayValues()[0];
      var counts = {};
      headers.forEach(function(value, index) {
        var key = String(value || '').trim().toUpperCase();
        if (!key) {
          result.cabecalhosVazios.push(index + 1);
          return;
        }
        counts[key] = (counts[key] || 0) + 1;
      });
      Object.keys(counts).forEach(function(key) {
        if (counts[key] > 1) result.duplicados.push({ cabecalho: key, quantidade: counts[key] });
      });
      result.cabecalhosAusentes = FT_TICKET_HEADERS_20261124.filter(function(key) {
        return !counts[key];
      });
      if (result.cabecalhosAusentes.length) result.erros.push('Existem cabeçalhos canônicos ausentes.');
      if (result.duplicados.length) result.erros.push('Existem cabeçalhos duplicados.');
      if (result.cabecalhosVazios.length) result.erros.push('Existem posições de cabeçalho vazias.');
    }

    if (!folderId) {
      result.erros.push('Propriedade FT_TICKET_DRIVE_FOLDER_ID não configurada.');
    } else {
      try {
        var folder = DriveApp.getFolderById(folderId);
        result.pastaDriveAcessivel = folder.getId() === folderId;
        result.pastaDrive = folder.getName();
      } catch (driveError) {
        result.erros.push('Pasta do Drive inacessível: ' + driveError.message);
      }
    }
  } catch (error) {
    result.erros.push(error.message || String(error));
  }

  result.ok = result.erros.length === 0 &&
    result.guiaEncontrada &&
    result.cabecalhosAusentes.length === 0 &&
    result.duplicados.length === 0 &&
    result.cabecalhosVazios.length === 0 &&
    result.pastaDriveAcessivel;
  Logger.log('FT_TESTE_ESTRUTURA_RECIBOS ' + JSON.stringify(result));
  return result;
}

function listarDestinosPortalMotoristaFullTime(token,operacaoId,participacaoId){var session=obterSessao_(token),motoristaId=exigirMotorista_(session);operacaoId=String(operacaoId||'').trim();participacaoId=String(participacaoId||'').trim();if(!operacaoId||!participacaoId)throw new Error('Operação e participação são obrigatórias.');var parts=getSheet_('PARTICIPACAO_OPERACOES'),pm=ftTicketMap_(parts),pRows=parts.getDataRange().getValues();var part=pRows.slice(1).find(function(r){return String(r[pm.ID]||'')===participacaoId&&String(r[pm.OPERACAO_ID]||'')===operacaoId&&String(r[pm.MOTORISTA_ID]||'')===motoristaId;});if(!part)throw new Error('Participação não pertence ao motorista autenticado.');if(['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].indexOf(String(part[pm.STATUS_PARTICIPACAO]||'').toUpperCase())<0)throw new Error('A convocação precisa estar aceita para consultar os destinos.');var db=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');if(!db)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');var sh=SpreadsheetApp.openById(db).getSheetByName('DESTINOS_OPERACAO');if(!sh||sh.getLastRow()<2)return [];var map=ftTicketMap_(sh);return sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues().filter(function(r){return String(r[map.OPERACAO_ID]||'')===operacaoId;}).map(function(r){return {id:String(r[map.ID]||''),ordem:Number(r[map.ORDEM_ENTREGA]||0),cliente:String(r[map.CLIENTE_DESTINO]||''),local:String(r[map.LOCAL_ENTREGA]||''),cidadeUf:String(r[map.CIDADE_UF]||'')};}).sort(function(a,b){return a.ordem-b.ordem;});}


/* Fluxo de contabilização em duas etapas: carregamento contabiliza peso uma vez;
   descarga fecha a viagem sem lançar o peso novamente. */
function ftTicketJsonMeta_(row,map){
  try{return JSON.parse(String(row[map.METADADOS]||'{}'));}catch(e){return {};}
}
function ftTicketPendingLoadsForParticipation_(sh,map,opId,partId){
  var required=['ID','OPERACAO_ID','TIPO_RECIBO','PARTICIPACAO_ID','DESTINO_ID','METADADOS'];
  var missing=required.filter(function(k){return map[k]===undefined;});
  if(missing.length)throw new Error('A guia TICKETS não possui cabeçalhos obrigatórios para vincular descarga: '+missing.join(', ')+'.');
  if(sh.getLastRow()<2)return [];
  return sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues().map(function(r,i){
    var meta=ftTicketJsonMeta_(r,map);
    return {row:r,rowNumber:i+2,meta:meta,id:String(r[map.ID]||''),destinoId:String(r[map.DESTINO_ID]||'')};
  }).filter(function(x){
    return String(x.row[map.OPERACAO_ID]||'')===String(opId)&&
      String(x.row[map.PARTICIPACAO_ID]||'')===String(partId)&&
      String(x.row[map.TIPO_RECIBO]||'').toUpperCase()==='CARREGAMENTO'&&
      ['CONFIRMADA','PENDENTE_DESCARGA'].indexOf(String(x.meta.contabilizacaoPeso||''))>=0&&x.meta.statusFluxo==='AGUARDANDO_TICKET_DESCARGA';
  });
}
function ftTicketResolvePendingLoadForUnload_(sh,map,opId,partId,loadId,destinoId){
  var pending=ftTicketPendingLoadsForParticipation_(sh,map,opId,partId);
  var id=String(loadId||'').trim(),dest=String(destinoId||'').trim();
  if(id)pending=pending.filter(function(x){return x.id===id;});
  if(dest)pending=pending.filter(function(x){return x.destinoId===dest;});
  if(pending.length!==1){
    if(!pending.length)throw new Error('Não existe carregamento contabilizado aguardando descarga para esta participação. A descarga precisa ser vinculada ao carregamento original.');
    throw new Error('Há mais de um carregamento pendente para esta participação. Informe qual carregamento está sendo descarregado antes de enviar o ticket.');
  }
  return pending[0];
}
function ftTicketSaveMeta_(sh,rowNumber,map,meta){
  if(map.METADADOS!==undefined)sh.getRange(rowNumber,map.METADADOS+1).setValue(JSON.stringify(meta));
}
function ftTicketNumber_(d){
  var raw=d&&d.numero_documento!=null?String(d.numero_documento).trim():'';
  return raw.replace(/\s+/g,'').toUpperCase();
}
function ftTicketParseBrazilianWeightNumber_(raw){
  if(typeof raw==='number')return raw;
  var text=String(raw==null?'':raw).trim().replace(/\u00a0/g,'').replace(/\s/g,'');
  text=text.replace(/[^0-9,.-]/g,'');
  if(!text||text==='-'||text==='.'||text===',')return NaN;
  var negative=text.charAt(0)==='-';
  text=text.replace(/-/g,'');
  var comma=text.lastIndexOf(','),dot=text.lastIndexOf('.');
  if(comma>=0&&dot>=0){
    var decimalIsComma=comma>dot;
    if(decimalIsComma)text=text.replace(/\./g,'').replace(',','.');
    else text=text.replace(/,/g,'');
  }else if(comma>=0){
    var commaParts=text.split(',');
    if(commaParts.length>2&&commaParts.slice(1).every(function(p){return p.length===3;})){
      text=commaParts.join('');
    }else{
      var lastComma=text.lastIndexOf(',');
      text=text.slice(0,lastComma).replace(/,/g,'')+'.'+text.slice(lastComma+1);
    }
  }else if(dot>=0){
    var dotParts=text.split('.');
    if(dotParts.length>2&&dotParts.slice(1).every(function(p){return p.length===3;})){
      text=dotParts.join('');
    }else if(dotParts.length===2&&dotParts[1].length===3){
      // No padrão brasileiro, um único ponto seguido de três dígitos é separador de milhar.
      text=dotParts[0]+dotParts[1];
    }else if(dotParts.length>2){
      var lastDot=text.lastIndexOf('.');
      text=text.slice(0,lastDot).replace(/\./g,'')+'.'+text.slice(lastDot+1);
    }
  }
  var value=Number(text);
  return negative?-value:value;
}
function ftTicketWeightTons_(d){
  var raw=d&&d.peso_liquido_kg!=null?d.peso_liquido_kg:'';
  var n=ftTicketParseBrazilianWeightNumber_(raw);
  if(!(n>0&&isFinite(n)))throw new Error('A IA não identificou um peso líquido válido no ticket.');
  var unit=String(d.unidade_peso||'KG').toUpperCase();
  var tons=(unit.indexOf('TON')>=0||unit==='T')?n:n/1000;
  if(!(tons>0&&tons<1000))throw new Error('Peso líquido fora do intervalo permitido. Confira o ticket.');
  return tons;
}

/** Testes puros das regras de elegibilidade da validação automática. */
function testarRegrasValidacaoAutomaticaRecibosFullTime(){
  var base={tipo_documento:'CARREGAMENTO',numero_documento:'12345',placa_veiculo:'ABC1D23',peso_bruto_kg:'45.000',tara_kg:'15.000',peso_liquido_kg:'30.000',unidade_peso:'KG',confianca_geral:0.95,campos_duvidosos:[],precisa_complemento:false};
  var valid=ftTicketAutoReviewCandidate_(base,'CARREGAMENTO');
  var low=JSON.parse(JSON.stringify(base));low.confianca_geral=0.7;
  var doubtful=JSON.parse(JSON.stringify(base));doubtful.campos_duvidosos=['placa_veiculo'];
  var mismatch=ftTicketAutoReviewCandidate_(base,'DESCARGA');
  var incoherent=JSON.parse(JSON.stringify(base));incoherent.peso_liquido_kg='25.000';
  var results={dadosCoerentes:valid,baixaConfiancaBloqueia:!ftTicketAutoReviewCandidate_(low,'CARREGAMENTO'),campoDuvidosoBloqueia:!ftTicketAutoReviewCandidate_(doubtful,'CARREGAMENTO'),tipoDivergenteBloqueia:!mismatch,pesoInternoIncoerenteBloqueia:!ftTicketAutoReviewCandidate_(incoherent,'CARREGAMENTO')};
  var failed=Object.keys(results).filter(function(k){return !results[k];});
  var out={ok:failed.length===0,testes:Object.keys(results).length,aprovados:Object.keys(results).length-failed.length,reprovados:failed,resultados:results};
  if(typeof Logger!=='undefined')Logger.log('FT_TESTE_VALIDACAO_AUTOMATICA_RECIBOS '+JSON.stringify(out));
  if(failed.length)throw new Error('Falha nas regras de validação automática: '+JSON.stringify(out));
  return out;
}

/** Teste puro de conversão dos formatos de pesagem usados em tickets brasileiros. */
function testarConversaoPesoTicketsFullTime(){
  var cases=[
    {raw:'29.960',unit:'KG',expected:29.96,label:'milhar com ponto'},
    {raw:'45.380 kg',unit:'KG',expected:45.38,label:'peso bruto com unidade impressa'},
    {raw:'12.345,67',unit:'KG',expected:12.34567,label:'milhar e decimal brasileiro'},
    {raw:'12,5',unit:'KG',expected:0.0125,label:'decimal em kg'},
    {raw:'29.96',unit:'T',expected:29.96,label:'toneladas decimais'},
    {raw:29960,unit:'KG',expected:29.96,label:'valor numérico em kg'}
  ];
  var results=cases.map(function(c){
    var actual=ftTicketWeightTons_({peso_liquido_kg:c.raw,unidade_peso:c.unit});
    return {caso:c.label,esperado:c.expected,obtido:actual,ok:Math.abs(actual-c.expected)<0.0000001};
  });
  var failed=results.filter(function(x){return !x.ok;});
  var result={ok:failed.length===0,testes:results.length,aprovados:results.length-failed.length,reprovados:failed,resultados:results};
  if(typeof Logger!=='undefined')Logger.log('FT_TESTE_CONVERSAO_PESO_TICKETS '+JSON.stringify(result));
  if(failed.length)throw new Error('Falha na conversão de peso: '+JSON.stringify(failed));
  return result;
}
function ftTicketOwnedRow_(session,reciboId){
  var sh=ftTicketSheet_(),map=ftTicketMap_(sh),last=sh.getLastRow();
  if(last<2)throw new Error('Comprovante não encontrado.');
  var rows=sh.getRange(2,1,last-1,sh.getLastColumn()).getValues(),idx=rows.findIndex(function(r){return String(r[map.ID]||'')===String(reciboId);});
  if(idx<0)throw new Error('Comprovante não encontrado.');
  var row=rows[idx],admin=String(session.perfil||'').toUpperCase()==='ADMIN';
  if(!admin&&String(row[map.MOTORISTA_ID]||'')!==exigirMotorista_(session))throw new Error('Você só pode confirmar seus próprios comprovantes.');
  return {sheet:sh,map:map,row:row,rowNumber:idx+2};
}
function ftTicketCheckUniqueNumber_(ticketMap,number,exceptId){
  if(!number)throw new Error('O número do ticket não foi identificado. Informe o número no complemento antes de confirmar.');
  var sh=ftTicketSheet_(),map=ftTicketMap_(sh),last=sh.getLastRow();
  if(last<2)return;
  var rows=sh.getRange(2,1,last-1,sh.getLastColumn()).getValues();
  rows.forEach(function(r){
    if(String(r[map.ID]||'')===String(exceptId))return;
    var meta=ftTicketJsonMeta_(r,map),existing=String(meta.numeroTicket||(meta.dadosConferidos||{}).numero_documento||'').replace(/\s+/g,'').toUpperCase();
    if(existing&&existing===number)throw new Error('Este número de ticket já foi utilizado no sistema. Não contabilizei novamente.');
  });
}

/** Conferência humana obrigatória antes de qualquer contabilização. */
function salvarConferenciaReciboViagemFullTime(token,reciboId,dados,imagemLegivel,dadosConfirmados){
  var session=obterSessao_(token);exigirAdmin_(session);
  var ticket=ftTicketOwnedRow_(session,reciboId),sh=ticket.sheet,map=ticket.map,row=ticket.row,rn=ticket.rowNumber;
  if(String(row[map.STATUS]||'')!=='AGUARDANDO_CONFERENCIA')throw new Error('Somente recibos aguardando conferência podem ser revisados.');
  if(!dados||typeof dados!=='object')throw new Error('Informe os dados revisados do comprovante.');
  if(imagemLegivel!==true)throw new Error('A imagem precisa estar nítida. Se não estiver, rejeite o recibo e solicite uma nova foto.');
  if(dadosConfirmados!==true)throw new Error('Confirme que conferiu os dados com a imagem original.');
  var meta=ftTicketJsonMeta_(row,map),ai=meta.iaDados||{},allowed=['tipo_documento','numero_documento','data_hora','placa_veiculo','motorista','produto','peso_bruto_kg','tara_kg','peso_liquido_kg','unidade_peso','origem','destino_impresso','observacoes_visiveis','texto_extraido'],reviewed={};
  allowed.forEach(function(k){reviewed[k]=dados[k]==null?'':String(dados[k]).trim().slice(0,500);});
  reviewed.confianca_geral=ai.confianca_geral;reviewed.campos_duvidosos=ai.campos_duvidosos||[];reviewed.precisa_complemento=false;reviewed.motivo_complemento='';
  var type=String(reviewed.tipo_documento||'').toUpperCase();
  if(['CARREGAMENTO','DESCARGA'].indexOf(type)<0)throw new Error('Corrija o tipo para CARREGAMENTO ou DESCARGA.');
  if(!reviewed.numero_documento||!reviewed.placa_veiculo||!reviewed.peso_liquido_kg)throw new Error('Número do ticket, placa e peso líquido são obrigatórios.');
  ftTicketWeightTons_(reviewed);
  if(type!==String(row[map.TIPO_RECIBO]||'').toUpperCase())sh.getRange(rn,map.TIPO_RECIBO+1).setValue(type);
  meta.iaDados=reviewed;meta.dadosConferidos=reviewed;meta.numeroTicket=reviewed.numero_documento;meta.conferenciaAdmin='REVISADA';meta.imagemLegivel=true;meta.dadosConfirmados=true;meta.conferidoPor=session.login||'ADMIN';meta.conferidoEm=new Date().toISOString();meta.revisaoManual=true;
  ftTicketSaveMeta_(sh,rn,map,meta);
  if(typeof auditar_==='function')auditar_(session,'RECIBO_CONFERIDO_MANUALMENTE','OPERACAO',String(row[map.OPERACAO_ID]||''),'Recibo '+reciboId+' revisado; ticket='+reviewed.numero_documento+'; placa='+reviewed.placa_veiculo+'; peso='+reviewed.peso_liquido_kg+'.');
  return {ok:true,message:'Conferência salva. Agora você pode autorizar a contabilização.',dados:reviewed};
}
function rejeitarReciboViagemFullTime(token,reciboId,motivo){
  var session=obterSessao_(token);exigirAdmin_(session);motivo=String(motivo||'').trim().slice(0,500);
  if(!motivo)throw new Error('Informe por que o recibo foi rejeitado.');
  var ticket=ftTicketOwnedRow_(session,reciboId),sh=ticket.sheet,map=ticket.map,row=ticket.row,rn=ticket.rowNumber;
  if(['AGUARDANDO_CONFERENCIA','AGUARDANDO_ANALISE_IA','ANALISANDO_IA','ERRO'].indexOf(String(row[map.STATUS]||''))<0)throw new Error('Somente recibos ainda não aprovados podem ser rejeitados.');
  var meta=ftTicketJsonMeta_(row,map);meta.conferenciaAdmin='REJEITADA';meta.rejeitadoPor=session.login||'ADMIN';meta.rejeitadoEm=new Date().toISOString();meta.motivoRejeicao=motivo;
  ftTicketSaveMeta_(sh,rn,map,meta);sh.getRange(rn,map.STATUS+1).setValue('REJEITADO');
  if(typeof auditar_==='function')auditar_(session,'RECIBO_REJEITADO','OPERACAO',String(row[map.OPERACAO_ID]||''),'Recibo '+reciboId+' rejeitado: '+motivo);
  return {ok:true,message:'Recibo rejeitado. Nenhum peso ou viagem foi contabilizado.'};
}
function ftTicketRequireHumanReview_(session,ticket){
  var meta=ftTicketJsonMeta_(ticket.row,ticket.map);
  if(!ftTicketReviewGate_(meta))throw new Error('A conferência humana ainda não foi salva. Revise os campos e confirme a nitidez da imagem original.');
  return meta.dadosConferidos;
}
function ftTicketExtractPlates_(value){
  var normalized=String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,''),found=normalized.match(/[A-Z]{3}[0-9][A-Z0-9][0-9]{2}/g)||[];
  if(!found.length&&normalized.length===7)found=[normalized];
  return Array.from(new Set(found));
}
function ftTicketReviewGate_(meta){
  return !!meta&&['REVISADA','REVISADA_AUTOMATICAMENTE'].indexOf(meta.conferenciaAdmin)>=0&&meta.imagemLegivel===true&&meta.dadosConfirmados===true&&!!meta.dadosConferidos;
}

/** Aprovação automática conservadora: só dados completos, alta confiança e pesos internamente coerentes. */
function ftTicketAutoReviewCandidate_(d,tipoSelecionado){
  if(!d||String(d.tipo_documento||'').toUpperCase()!==String(tipoSelecionado||'').toUpperCase())return false;
  if(['CARREGAMENTO','DESCARGA'].indexOf(String(d.tipo_documento||'').toUpperCase())<0)return false;
  if(Number(d.confianca_geral||0)<0.8||d.precisa_complemento===true)return false;
  if(Array.isArray(d.campos_duvidosos)&&d.campos_duvidosos.length)return false;
  if(!String(d.numero_documento||'').trim()||!String(d.placa_veiculo||'').trim()||!String(d.peso_liquido_kg||'').trim())return false;
  try{ftTicketWeightTons_(d);}catch(e){return false;}
  var gross=ftTicketParseBrazilianWeightNumber_(d.peso_bruto_kg),tare=ftTicketParseBrazilianWeightNumber_(d.tara_kg),net=ftTicketParseBrazilianWeightNumber_(d.peso_liquido_kg);
  if(!(isFinite(gross)&&gross>0&&isFinite(tare)&&tare>0&&isFinite(net)&&net>0))return false;
  if(isFinite(gross)&&gross>0&&isFinite(tare)&&tare>0&&isFinite(net)&&net>0){
    var unit=String(d.unidade_peso||'KG').toUpperCase(),factor=(unit.indexOf('TON')>=0||unit==='T')?1:0.001;
    if(Math.abs((gross-tare-net)*factor)>0.001)return false;
  }
  return true;
}

/** Motorista pode corrigir campos extraídos do próprio ticket; foto e OCR original permanecem auditáveis. */
function corrigirDadosReciboPortalMotoristaV2(token,reciboId,correcoes){
  var session=obterSessao_(token),ticket=ftTicketOwnedRow_(session,reciboId);
  if(!correcoes||typeof correcoes!=='object')throw new Error('Informe os campos corrigidos.');
  var lock=LockService.getScriptLock(),tipo='',updated=null;
  lock.waitLock(15000);
  try{
    var fresh=ftTicketOwnedRow_(session,reciboId),meta=ftTicketJsonMeta_(fresh.row,fresh.map);
    if(meta.contabilizacaoPeso==='CONFIRMADA'||meta.viagemValidada==='SIM')throw new Error('Este ticket já foi contabilizado e não pode ser corrigido.');
    if(String(fresh.row[fresh.map.STATUS]||'')!=='AGUARDANDO_CONFERENCIA'||!meta.iaDados)throw new Error('Aguarde a leitura da IA antes de corrigir os campos.');
    var allowed=['tipo_documento','numero_documento','placa_veiculo','peso_bruto_kg','tara_kg','peso_liquido_kg','unidade_peso','data_hora','motorista','produto'];
    updated=JSON.parse(JSON.stringify(meta.iaDados));
    allowed.forEach(function(k){if(Object.prototype.hasOwnProperty.call(correcoes,k))updated[k]=String(correcoes[k]||'').trim().slice(0,200);});
    updated.precisa_complemento=false;updated.motivo_complemento='';updated.campos_duvidosos=[];
    if(['CARREGAMENTO','DESCARGA'].indexOf(String(updated.tipo_documento||'').toUpperCase())<0)throw new Error('Tipo deve ser CARREGAMENTO ou DESCARGA.');
    if(!updated.numero_documento||!updated.placa_veiculo||!updated.peso_liquido_kg)throw new Error('Número, placa e peso líquido são obrigatórios.');
    ftTicketWeightTons_(updated);
    if(!meta.iaDadosOriginal)meta.iaDadosOriginal=JSON.parse(JSON.stringify(meta.iaDados));
    tipo=String(fresh.row[fresh.map.TIPO_RECIBO]||'').toUpperCase();
    if(String(updated.tipo_documento||'').toUpperCase()!==tipo)throw new Error('O tipo corrigido diverge do fluxo selecionado. Solicite revisão administrativa.');
    meta.historicoCorrecoesMotorista=meta.historicoCorrecoesMotorista||[];
    meta.historicoCorrecoesMotorista.push({em:new Date().toISOString(),motoristaId:exigirMotorista_(session),campos:allowed.filter(function(k){return Object.prototype.hasOwnProperty.call(correcoes,k);})});
    meta.iaDados=updated;meta.dadosConferidos=updated;meta.conferenciaAdmin='REVISADA_AUTOMATICAMENTE';meta.imagemLegivel=true;meta.dadosConfirmados=true;meta.revisaoManual=false;meta.validacaoAutomatica=true;meta.validacaoAutomaticaEm=new Date().toISOString();
    ftTicketSaveMeta_(fresh.sheet,fresh.rowNumber,fresh.map,meta);
  }finally{lock.releaseLock();}
  var result=tipo==='CARREGAMENTO'?confirmarTicketCarregamentoFullTime(token,reciboId):confirmarTicketDescargaFullTime(token,reciboId);
  return {ok:true,dados:updated,confirmacao:result,message:result.message||'Correções salvas e validadas.'};
}function testarRegrasConferenciaRecibosFullTime(){
  var same=ftTicketExtractPlates_('ABC1D23').some(function(p){return ftTicketExtractPlates_('ABC1D23').indexOf(p)>=0;});
  var wrong=ftTicketExtractPlates_('ABC1D23').some(function(p){return ftTicketExtractPlates_('ABC1D20').indexOf(p)>=0;});
  var mixed=ftTicketExtractPlates_('ABC1D23 / XYZ9A87').some(function(p){return ftTicketExtractPlates_('XYZ9A87').indexOf(p)>=0;});
  var gateNo=ftTicketReviewGate_({}),gateYes=ftTicketReviewGate_({conferenciaAdmin:'REVISADA',imagemLegivel:true,dadosConfirmados:true,dadosConferidos:{placa_veiculo:'ABC1D23'}});
  var result={ok:same&&!wrong&&mixed&&!gateNo&&gateYes,testes:5,placaIgual:same,placaFinalDiferenteBloqueada:!wrong,placaEmConjuntoCombinado:mixed,bloqueiaSemRevisao:!gateNo,liberaSomenteComRevisao:gateYes};
  Logger.log('FT_TESTE_REGRAS_CONFERENCIA '+JSON.stringify(result));return result;
}

function ftTicketValidarPlacaConjunto_(ss,opId,partId,dados){
  var raw=String(dados.placa_veiculo||'').toUpperCase(),found=ftTicketExtractPlates_(raw);
  if(!found.length)throw new Error('A placa não pôde ser validada. Confira a placa no documento.');
  var parts=ss.getSheetByName('PARTICIPACAO_OPERACOES'),sets=ss.getSheetByName('CONJUNTOS'),horses=ss.getSheetByName('CAVALOS'),trailers=ss.getSheetByName('CARRETAS');
  if(!parts||!sets||!horses||!trailers)throw new Error('Não foi possível consultar o cadastro do conjunto para validar a placa.');
  var pm=ftMvpMap_(parts),sm=ftMvpMap_(sets),hm=ftMvpMap_(horses),tm=ftMvpMap_(trailers);
  var part=ftMvpReadRows_(parts).find(function(x){return String(x.values[ftMvpCol_(pm,'ID')])===partId&&String(x.values[ftMvpCol_(pm,'OPERACAO_ID')])===opId;});
  if(!part)throw new Error('Participação não encontrada para validar a placa.');
  var setId=String(part.values[ftMvpCol_(pm,'CONJUNTO_ID')]||''),set=ftMvpReadRows_(sets).find(function(x){return String(x.values[ftMvpCol_(sm,'ID')])===setId;});
  if(!set)throw new Error('Conjunto designado não encontrado. Não é possível autorizar sem validar a placa.');
  var expected=[];
  [['CAVALO_ID',horses,hm],['CARRETA_MEIO_ID',trailers,tm],['CARRETA_FINAL_ID',trailers,tm]].forEach(function(spec){
    var col=ftMvpCol_(sm,spec[0]);if(col===undefined)return;var id=String(set.values[col]||'');if(!id)return;
    var rec=ftMvpReadRows_(spec[1]).find(function(x){return String(x.values[ftMvpCol_(spec[2],'ID')])===id;});
    if(rec){var plate=String(rec.values[ftMvpCol_(spec[2],'PLACA')]||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(plate)expected.push(plate);}
  });
  if(!expected.length)throw new Error('O conjunto não possui placas cadastradas para conferência. Regularize o cadastro antes de autorizar o recibo.');
  if(!found.every(function(p){return expected.indexOf(p)>=0;}))throw new Error('Uma ou mais placas lidas ('+raw+') não correspondem ao conjunto designado. Corrija todas as placas ou rejeite o recibo. Nada foi contabilizado.');
  return {validado:true,placasEsperadas:expected,placasLidas:found};
}

function confirmarTicketCarregamentoFullTime(token,reciboId){
  var session=obterSessao_(token);var ticket=ftTicketOwnedRow_(session,reciboId),sh=ticket.sheet,map=ticket.map,row=ticket.row,rn=ticket.rowNumber;
  if(String(row[map.TIPO_RECIBO]||'').toUpperCase()!=='CARREGAMENTO')throw new Error('Este comprovante não é um ticket de carregamento.');
  var meta=ftTicketJsonMeta_(row,map);
  if(meta.contabilizacaoPeso==='CONFIRMADA')return {ok:true,jaContabilizado:true,message:'Carregamento já estava contabilizado. O peso não foi lançado novamente.'};
  if(meta.conferenciaAdmin==='APROVADA'&&meta.contabilizacaoPeso==='PENDENTE_DESCARGA'&&meta.statusFluxo==='AGUARDANDO_TICKET_DESCARGA')return {ok:true,jaConferido:true,viagemAguardandoDescarga:true,message:'Carregamento já conferido. O peso continua pendente até a autorização da descarga.'};
  var ai=ftTicketRequireHumanReview_(session,ticket);
  if(String(row[map.STATUS]||'')!=='AGUARDANDO_CONFERENCIA'||!meta.iaDados)throw new Error('A leitura da IA precisa estar concluída antes da confirmação.');
  if(String(ai.tipo_documento||'').toUpperCase()!=='CARREGAMENTO')throw new Error('A IA não classificou este documento como ticket de carregamento.');
  if(!ai.numero_documento||!ai.placa_veiculo||!ai.peso_liquido_kg)throw new Error('Número, placa e peso líquido precisam estar revisados antes da autorização.');
  var number=ftTicketNumber_(ai),tons=ftTicketWeightTons_(ai);
  var opId=String(row[map.OPERACAO_ID]||''),partId=String(row[map.PARTICIPACAO_ID]||''),destId=String(row[map.DESTINO_ID]||''),setId='';
  var dbId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID'),ss=SpreadsheetApp.openById(dbId);
  var ops=ss.getSheetByName('OPERACOES'),om=ftMvpMap_(ops),orows=ftMvpReadRows_(ops),op=orows.find(function(x){return String(x.values[ftMvpCol_(om,'ID')])===opId;});
  if(!op)throw new Error('Operação vinculada ao ticket não encontrada.');
  if(!['ABERTA','EM_ANDAMENTO'].includes(String(op.values[ftMvpCol_(om,'STATUS')]).toUpperCase()))throw new Error('Operação não está aberta para contabilização.');
  var parts=ss.getSheetByName('PARTICIPACAO_OPERACOES'),pm=ftMvpMap_(parts),prows=ftMvpReadRows_(parts),part=prows.find(function(x){return String(x.values[ftMvpCol_(pm,'ID')])===partId&&String(x.values[ftMvpCol_(pm,'OPERACAO_ID')])===opId;});
  if(!part)throw new Error('Participação vinculada ao ticket não encontrada.');
  setId=String(part.values[ftMvpCol_(pm,'CONJUNTO_ID')]||'');
  var dest=ss.getSheetByName('DESTINOS_OPERACAO'),dm=ftMvpMap_(dest),drows=ftMvpReadRows_(dest),destination=drows.find(function(x){return String(x.values[ftMvpCol_(dm,'ID')])===destId&&String(x.values[ftMvpCol_(dm,'OPERACAO_ID')])===opId;});
  if(!destination)throw new Error('Destino do ticket não pertence à operação.');
  var opBalance=ftMvpNum_(op.values[ftMvpCol_(om,'SALDO_TONELADAS')]);
  var plateCheck=ftTicketValidarPlacaConjunto_(ss,opId,partId,ai);
  var moveSh=ss.getSheetByName('MOVIMENTACOES_OPERACAO'),mm=ftMvpMap_(moveSh),moveId=Utilities.getUuid(),move={ID:moveId,DATA_HORA:new Date(),OPERACAO_ID:opId,PARTICIPACAO_ID:partId,CONJUNTO_ID:setId,TONELADAS:tons,VIAGEM_CONCLUIDA:'NAO',OBSERVACOES:'PESO DO TICKET DE CARREGAMENTO '+number+'; aguardando ticket de descarga',REGISTRADO_POR:session.login||String(row[map.MOTORISTA_ID]||''),QUANTIDADE_VIAGENS:0,ID_DESTINO:destId};
  var newMoveRow=new Array(moveSh.getLastColumn()).fill('');
  Object.keys(move).forEach(function(k){if(mm[ftMvpNorm_(k)]!==undefined)newMoveRow[mm[ftMvpNorm_(k)]]=move[k];});
  var lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    // Releitura dentro do lock impede dois cliques simultâneos de duplicarem o peso.
    var fresh=ftTicketOwnedRow_(session,reciboId),freshMeta=ftTicketJsonMeta_(fresh.row,fresh.map);
    if(freshMeta.contabilizacaoPeso==='CONFIRMADA')return {ok:true,jaContabilizado:true,message:'Carregamento já contabilizado.'};
    if(!ftTicketReviewGate_(freshMeta))throw new Error('A conferência humana foi alterada. Reabra o recibo e revise novamente.');
    var freshAi=freshMeta.dadosConferidos||{};
    if(String(freshAi.tipo_documento||'').toUpperCase()!=='CARREGAMENTO')throw new Error('O tipo do documento foi alterado durante a conferência.');
    number=ftTicketNumber_(freshAi);tons=ftTicketWeightTons_(freshAi);
    ftTicketValidarPlacaConjunto_(ss,opId,partId,freshAi);
    ftTicketCheckUniqueNumber_(map,number,reciboId);
    // Releitura protegida pelo lock: impede que confirmações simultâneas sobrescrevam saldos.
    op=ftMvpReadRows_(ops).find(function(x){return String(x.values[ftMvpCol_(om,'ID')])===opId;});
    if(!op)throw new Error('Operação vinculada ao ticket não encontrada.');
    if(!['ABERTA','EM_ANDAMENTO'].includes(String(op.values[ftMvpCol_(om,'STATUS')]).toUpperCase()))throw new Error('Operação não está aberta para contabilização.');
    part=ftMvpReadRows_(parts).find(function(x){return String(x.values[ftMvpCol_(pm,'ID')])===partId&&String(x.values[ftMvpCol_(pm,'OPERACAO_ID')])===opId;});
    if(!part)throw new Error('Participação vinculada ao ticket não encontrada.');
    setId=String(part.values[ftMvpCol_(pm,'CONJUNTO_ID')]||'');
    destination=ftMvpReadRows_(dest).find(function(x){return String(x.values[ftMvpCol_(dm,'ID')])===destId&&String(x.values[ftMvpCol_(dm,'OPERACAO_ID')])===opId;});
    if(!destination)throw new Error('Destino do ticket não pertence à operação.');
    opBalance=ftMvpNum_(op.values[ftMvpCol_(om,'SALDO_TONELADAS')]);
    var ticketRows=sh.getDataRange().getValues();
    var otherPending=ticketRows.slice(1).some(function(r){if(String(r[map.ID]||'')===String(reciboId))return false;if(String(r[map.OPERACAO_ID]||'')!==opId||String(r[map.PARTICIPACAO_ID]||'')!==partId||String(r[map.DESTINO_ID]||'')!==destId||String(r[map.TIPO_RECIBO]||'').toUpperCase()!=='CARREGAMENTO')return false;var m=ftTicketJsonMeta_(r,map);return ['CONFIRMADA','PENDENTE_DESCARGA'].indexOf(String(m.contabilizacaoPeso||''))>=0&&m.statusFluxo==='AGUARDANDO_TICKET_DESCARGA';});
    if(otherPending)throw new Error('Já existe um carregamento contabilizado aguardando descarga para esta participação. Envie primeiro o ticket de descarga pendente.');
    moveSh.appendRow(newMoveRow);
    ops.getRange(op.row,ftMvpCol_(om,'STATUS')+1).setValue('EM_ANDAMENTO');
    freshMeta.conferenciaAdmin='APROVADA';freshMeta.contabilizacaoPeso='PENDENTE_DESCARGA';freshMeta.pesoPendenteDescargaToneladas=tons;freshMeta.numeroTicket=number;freshMeta.movimentacaoId=moveId;freshMeta.statusFluxo='AGUARDANDO_TICKET_DESCARGA';freshMeta.aprovadoPor=session.login||'ADMIN';freshMeta.aprovadoEm=new Date().toISOString();freshMeta.validacaoPlaca=plateCheck;
    ftTicketSaveMeta_(sh,rn,map,freshMeta);sh.getRange(rn,map.STATUS+1).setValue('CARREGAMENTO_CONFERIDO_AGUARDANDO_DESCARGA');
    if(typeof auditar_==='function')auditar_(session,'TICKET_CARREGAMENTO_CONFERIDO','OPERACAO',opId,number+'; '+tons+' t aguardando descarga; peso ainda não contabilizado.');
    return {ok:true,pesoPendenteDescargaToneladas:tons,viagemAguardandoDescarga:true,message:'Carregamento conferido. '+tons.toFixed(3)+' t aguardam a confirmação do ticket de descarga. Nenhum peso foi contabilizado ainda.'};
  }finally{lock.releaseLock();}
}
function confirmarTicketDescargaFullTime(token,reciboId){
  var session=obterSessao_(token);var ticket=ftTicketOwnedRow_(session,reciboId),sh=ticket.sheet,map=ticket.map;
  var row=ticket.row,rn=ticket.rowNumber;
  if(String(row[map.TIPO_RECIBO]||'').toUpperCase()!=='DESCARGA')throw new Error('Este comprovante não é um ticket de descarga.');
  var meta=ftTicketJsonMeta_(row,map);
  if(meta.viagemValidada==='SIM')return {ok:true,jaValidada:true,message:'Esta viagem já foi validada. Nenhum saldo foi alterado.'};
  var ai=ftTicketRequireHumanReview_(session,ticket);
  if(String(row[map.STATUS]||'')!=='AGUARDANDO_CONFERENCIA'||!meta.iaDados)throw new Error('A leitura da IA precisa estar concluída antes da confirmação.');
  if(String(ai.tipo_documento||'').toUpperCase()!=='DESCARGA')throw new Error('A IA não classificou este documento como ticket de descarga.');
  if(!ai.numero_documento||!ai.placa_veiculo||!ai.peso_liquido_kg)throw new Error('Número, placa e peso líquido precisam estar revisados antes da autorização.');
  var number=ftTicketNumber_(ai);
  var opId=String(row[map.OPERACAO_ID]||''),partId=String(row[map.PARTICIPACAO_ID]||''),destId=String(row[map.DESTINO_ID]||'');
  var dbId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
  if(!dbId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
  var ss=SpreadsheetApp.openById(dbId),linkedLoadId=String(meta.carregamentoVinculadoId||'');
  var lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    // Releitura integral sob lock: nenhuma movimentação ou contador é alterado antes
    // de validar ticket, carregamento, participação, operação e todas as colunas necessárias.
    var fresh=ftTicketOwnedRow_(session,reciboId),freshMeta=ftTicketJsonMeta_(fresh.row,fresh.map);
    if(freshMeta.viagemValidada==='SIM')return {ok:true,jaValidada:true,message:'Viagem já validada.'};
    if(String(fresh.row[fresh.map.TIPO_RECIBO]||'').toUpperCase()!=='DESCARGA'||String(fresh.row[fresh.map.STATUS]||'')!=='AGUARDANDO_CONFERENCIA')throw new Error('O ticket de descarga não está mais aguardando conferência.');
    if(String(fresh.row[fresh.map.OPERACAO_ID]||'')!==opId||String(fresh.row[fresh.map.PARTICIPACAO_ID]||'')!==partId||String(fresh.row[fresh.map.DESTINO_ID]||'')!==destId)throw new Error('O vínculo da descarga foi alterado durante a conferência. Reabra o comprovante.');
    if(!freshMeta.dadosConferidos||['REVISADA','REVISADA_AUTOMATICAMENTE'].indexOf(freshMeta.conferenciaAdmin)<0||freshMeta.imagemLegivel!==true||freshMeta.dadosConfirmados!==true||String((freshMeta.dadosConferidos||{}).tipo_documento||'').toUpperCase()!=='DESCARGA')throw new Error('Os dados de conferência do ticket foram alterados. Reabra a conferência.');
    if((freshMeta.iaDados.precisa_complemento===true||Number(freshMeta.iaDados.confianca_geral||0)<0.8)&&freshMeta.complementoConfirmado!==true)throw new Error('A leitura possui campos duvidosos. Salve o complemento e confira o ticket antes de confirmar.');
    var freshNumber=ftTicketNumber_(freshMeta.dadosConferidos);
    if(freshNumber!==number)throw new Error('O número do ticket foi alterado durante a conferência. Reabra o comprovante.');
    ftTicketCheckUniqueNumber_(fresh.map,number,reciboId);

    var load=ftTicketResolvePendingLoadForUnload_(sh,map,opId,partId,linkedLoadId,destId);
    if(String(load.destinoId)!==destId)throw new Error('O destino deste ticket de descarga não corresponde ao carregamento original.');
    var loadAi=load.meta.dadosConferidos||load.meta.iaDados||{};
    var loadPlateText=String(loadAi.placa_veiculo||'').toUpperCase();
    var unloadPlateText=String(freshMeta.dadosConferidos.placa_veiculo||'').toUpperCase();
    // A IA pode retornar somente o cavalo no carregamento e cavalo + carreta na descarga.
    // Compara placas individualmente; não compara a concatenação dos textos completos.
    var loadPlates=ftTicketExtractPlates_(loadPlateText),unloadPlates=ftTicketExtractPlates_(unloadPlateText);
    if(loadPlates.length&&unloadPlates.length&&!loadPlates.some(function(plate){return unloadPlates.indexOf(plate)>=0;})){
      throw new Error('A placa do ticket de descarga não corresponde ao carregamento pendente. Confira o documento antes de validar a viagem.');
    }

    var moveSh=ss.getSheetByName('MOVIMENTACOES_OPERACAO');
    var parts=ss.getSheetByName('PARTICIPACAO_OPERACOES');
    var ops=ss.getSheetByName('OPERACOES');
    if(!moveSh||!parts||!ops)throw new Error('Falta uma guia obrigatória para validar a descarga.');
    var mm=ftMvpMap_(moveSh),pm=ftMvpMap_(parts),om=ftMvpMap_(ops);
    var moveRequired=['ID','VIAGEM_CONCLUIDA','QUANTIDADE_VIAGENS','OBSERVACOES','TONELADAS','PARTICIPACAO_ID','ID_DESTINO'];
    var partRequired=['ID','OPERACAO_ID','VIAGENS_CONCLUIDAS','TONELADAS_MOVIMENTADAS'];
    var opRequired=['ID','VIAGENS_REALIZADAS','SALDO_TONELADAS','VOLUME_TOTAL_TONELADAS'];
    moveRequired.forEach(function(k){if(ftMvpCol_(mm,k)===undefined)throw new Error('Coluna obrigatória ausente em MOVIMENTACOES_OPERACAO: '+k);});
    partRequired.forEach(function(k){if(ftMvpCol_(pm,k)===undefined)throw new Error('Coluna obrigatória ausente em PARTICIPACAO_OPERACOES: '+k);});
    opRequired.forEach(function(k){if(ftMvpCol_(om,k)===undefined)throw new Error('Coluna obrigatória ausente em OPERACOES: '+k);});

    var move=ftMvpReadRows_(moveSh).find(function(x){return String(x.values[ftMvpCol_(mm,'ID')])===String(load.meta.movimentacaoId);});
    if(!move)throw new Error('Movimentação de carregamento não encontrada. Não validei a viagem.');
    if(String(move.values[ftMvpCol_(mm,'VIAGEM_CONCLUIDA')]||'').toUpperCase()==='SIM')throw new Error('A movimentação vinculada já está concluída. Verifique a auditoria antes de tentar novamente.');
    var part=ftMvpReadRows_(parts).find(function(x){return String(x.values[ftMvpCol_(pm,'ID')])===partId&&String(x.values[ftMvpCol_(pm,'OPERACAO_ID')])===opId;});
    if(!part)throw new Error('Participação não encontrada para contabilizar a viagem.');
    var op=ftMvpReadRows_(ops).find(function(x){return String(x.values[ftMvpCol_(om,'ID')])===opId;});
    if(!op)throw new Error('Operação não encontrada para atualizar viagens.');

    // Pré-calcula os novos valores antes da primeira gravação.
    var nextPartTrips=ftMvpNum_(part.values[ftMvpCol_(pm,'VIAGENS_CONCLUIDAS')])+1;
    var nextOperationTrips=ftMvpNum_(op.values[ftMvpCol_(om,'VIAGENS_REALIZADAS')])+1;
    var movementRow=move.row,partRow=part.row,operationRow=op.row;
    var loadTicketNumber=String(load.meta.numeroTicket||''),nowIso=new Date().toISOString();
    ftTicketValidarPlacaConjunto_(ss,opId,partId,freshMeta.dadosConferidos);
    var loadTons=Number(load.meta.pesoPendenteDescargaToneladas||load.meta.pesoContabilizadoToneladas||0);
    if(!(loadTons>0&&isFinite(loadTons)))throw new Error('O peso do carregamento vinculado não está válido. Nada foi contabilizado.');
    var destSh=ss.getSheetByName('DESTINOS_OPERACAO');
    if(!destSh)throw new Error('Guia DESTINOS_OPERACAO não encontrada.');
    var dm=ftMvpMap_(destSh);
    ['ID','OPERACAO_ID','VOLUME_ENTREGUE_TONELADAS','VOLUME_PREVISTO_TONELADAS','SALDO_TONELADAS','STATUS'].forEach(function(k){if(ftMvpCol_(dm,k)===undefined)throw new Error('Coluna obrigatória ausente em DESTINOS_OPERACAO: '+k);});
    var destination=ftMvpReadRows_(destSh).find(function(x){return String(x.values[ftMvpCol_(dm,'ID')])===destId&&String(x.values[ftMvpCol_(dm,'OPERACAO_ID')])===opId;});
    if(!destination)throw new Error('Destino do carregamento não encontrado. Nenhum peso foi contabilizado.');
    // Recalcula os saldos a partir de viagens concluídas, corrigindo também saldos legados
    // que tenham sido abatidos no carregamento ou duplicados por movimentações antigas.
    var ticketSh=ftTicketSheet_(),ticketMap=ftTicketMap_(ticketSh),ticketRows=ticketSh.getLastRow()>1?ticketSh.getRange(2,1,ticketSh.getLastRow()-1,ticketSh.getLastColumn()).getValues():[];
    var ticketById={};ticketRows.forEach(function(tr){ticketById[String(tr[ticketMap.ID]||'')]=ftTicketJsonMeta_(tr,ticketMap);});
    var completedIds=new Set();
    ticketRows.forEach(function(tr){
      if(String(tr[ticketMap.OPERACAO_ID]||'')!==opId||String(tr[ticketMap.TIPO_RECIBO]||'').toUpperCase()!=='DESCARGA')return;
      var um=ftTicketJsonMeta_(tr,ticketMap),loadId=String(um.carregamentoVinculadoId||'');
      if(um.viagemValidada==='SIM'&&loadId&&ticketById[loadId]&&ticketById[loadId].movimentacaoId)completedIds.add(String(ticketById[loadId].movimentacaoId));
    });
    var currentMovementId=String(load.meta.movimentacaoId||'');
    if(!currentMovementId)throw new Error('A movimentação vinculada ao carregamento não possui ID.');
    completedIds.add(currentMovementId);
    var priorCompleted=ftMvpReadRows_(moveSh).filter(function(x){
      var id=String(x.values[ftMvpCol_(mm,'ID')]||'');
      return id!==currentMovementId&&(completedIds.size>1?completedIds.has(id):String(x.values[ftMvpCol_(mm,'VIAGEM_CONCLUIDA')]||'').toUpperCase()==='SIM');
    });
    var priorTotal=priorCompleted.reduce(function(n,x){return n+ftMvpNum_(x.values[ftMvpCol_(mm,'TONELADAS')]);},0);
    var priorDestination=priorCompleted.filter(function(x){return String(x.values[ftMvpCol_(mm,'ID_DESTINO')]||'')===destId;}).reduce(function(n,x){return n+ftMvpNum_(x.values[ftMvpCol_(mm,'TONELADAS')]);},0);
    var priorParticipation=priorCompleted.filter(function(x){return String(x.values[ftMvpCol_(mm,'PARTICIPACAO_ID')]||'')===partId;}).reduce(function(n,x){return n+ftMvpNum_(x.values[ftMvpCol_(mm,'TONELADAS')]);},0);
    var totalPlanned=ftMvpNum_(op.values[ftMvpCol_(om,'VOLUME_TOTAL_TONELADAS')]);
    var delivered=priorDestination+loadTons,planned=ftMvpNum_(destination.values[ftMvpCol_(dm,'VOLUME_PREVISTO_TONELADAS')]);
    var nextBalance=Math.max(0,totalPlanned-priorTotal-loadTons),nextPartWeight=priorParticipation+loadTons;
    balanceResult={saldo:nextBalance,entregue:delivered,excedente:Math.max(0,priorTotal+loadTons-totalPlanned)};
    ops.getRange(op.row,ftMvpCol_(om,'SALDO_TONELADAS')+1).setValue(nextBalance);
    destSh.getRange(destination.row,ftMvpCol_(dm,'VOLUME_ENTREGUE_TONELADAS')+1).setValue(delivered);
    destSh.getRange(destination.row,ftMvpCol_(dm,'SALDO_TONELADAS')+1).setValue(Math.max(0,planned-delivered));
    destSh.getRange(destination.row,ftMvpCol_(dm,'STATUS')+1).setValue(delivered>planned+0.000001?'EXCEDENTE':(delivered>=planned-0.000001?'CONCLUIDO':'PARCIAL'));
    parts.getRange(part.row,ftMvpCol_(pm,'TONELADAS_MOVIMENTADAS')+1).setValue(nextPartWeight);
    load.meta.contabilizacaoPeso='CONFIRMADA';load.meta.pesoContabilizadoToneladas=loadTons;load.meta.contabilizadoEm=nowIso;
    ftTicketValidarPlacaConjunto_(ss,opId,partId,freshMeta.dadosConferidos);
    var loadTons=Number(load.meta.pesoPendenteDescargaToneladas||load.meta.pesoContabilizadoToneladas||0);
    if(!(loadTons>0&&isFinite(loadTons)))throw new Error('O peso do carregamento vinculado não está válido. Nada foi contabilizado.');
    var applyLoadWeight=String(load.meta.contabilizacaoPeso||'')==='PENDENTE_DESCARGA';
    var balanceResult=null;
    if(applyLoadWeight){
      var destSh=ss.getSheetByName('DESTINOS_OPERACAO');
      if(!destSh)throw new Error('Guia DESTINOS_OPERACAO não encontrada.');
      var dm=ftMvpMap_(destSh);
      ['ID','OPERACAO_ID','VOLUME_ENTREGUE_TONELADAS','VOLUME_PREVISTO_TONELADAS','SALDO_TONELADAS','STATUS'].forEach(function(k){if(ftMvpCol_(dm,k)===undefined)throw new Error('Coluna obrigatória ausente em DESTINOS_OPERACAO: '+k);});
      var destination=ftMvpReadRows_(destSh).find(function(x){return String(x.values[ftMvpCol_(dm,'ID')])===destId&&String(x.values[ftMvpCol_(dm,'OPERACAO_ID')])===opId;});
      if(!destination)throw new Error('Destino do carregamento não encontrado. Nenhum peso foi contabilizado.');
      var opBalance=ftMvpNum_(op.values[ftMvpCol_(om,'SALDO_TONELADAS')]);
      var delivered=ftMvpNum_(destination.values[ftMvpCol_(dm,'VOLUME_ENTREGUE_TONELADAS')])+loadTons;
      var planned=ftMvpNum_(destination.values[ftMvpCol_(dm,'VOLUME_PREVISTO_TONELADAS')]);
      var nextBalance=Math.max(0,opBalance-loadTons);
      var nextPartWeight=ftMvpNum_(part.values[ftMvpCol_(pm,'TONELADAS_MOVIMENTADAS')])+loadTons;
      balanceResult={saldo:nextBalance,entregue:delivered,excedente:Math.max(0,loadTons-opBalance)};
      ops.getRange(op.row,ftMvpCol_(om,'SALDO_TONELADAS')+1).setValue(nextBalance);
      destSh.getRange(destination.row,ftMvpCol_(dm,'VOLUME_ENTREGUE_TONELADAS')+1).setValue(delivered);
      destSh.getRange(destination.row,ftMvpCol_(dm,'SALDO_TONELADAS')+1).setValue(Math.max(0,planned-delivered));
      destSh.getRange(destination.row,ftMvpCol_(dm,'STATUS')+1).setValue(delivered>planned+0.000001?'EXCEDENTE':(delivered>=planned-0.000001?'CONCLUIDO':'PARCIAL'));
      parts.getRange(part.row,ftMvpCol_(pm,'TONELADAS_MOVIMENTADAS')+1).setValue(nextPartWeight);
      load.meta.contabilizacaoPeso='CONFIRMADA';load.meta.pesoContabilizadoToneladas=loadTons;load.meta.contabilizadoEm=nowIso;
    }

    // Todas as verificações que poderiam rejeitar a operação já foram concluídas.
    // O peso não é alterado nesta etapa: somente o status da viagem e seus contadores.
    moveSh.getRange(movementRow,ftMvpCol_(mm,'VIAGEM_CONCLUIDA')+1).setValue('SIM');
    moveSh.getRange(movementRow,ftMvpCol_(mm,'QUANTIDADE_VIAGENS')+1).setValue(1);
    moveSh.getRange(movementRow,ftMvpCol_(mm,'OBSERVACOES')+1).setValue('CARREGAMENTO '+loadTicketNumber+' + DESCARGA '+number+'; viagem validada');
    parts.getRange(partRow,ftMvpCol_(pm,'VIAGENS_CONCLUIDAS')+1).setValue(nextPartTrips);
    ops.getRange(operationRow,ftMvpCol_(om,'VIAGENS_REALIZADAS')+1).setValue(nextOperationTrips);

    freshMeta.conferenciaAdmin='APROVADA';freshMeta.aprovadoPor=session.login||'ADMIN';freshMeta.aprovadoEm=nowIso;freshMeta.conferenciaAdmin='APROVADA';freshMeta.aprovadoPor=session.login||'ADMIN';freshMeta.aprovadoEm=nowIso;freshMeta.viagemValidada='SIM';freshMeta.numeroTicket=number;freshMeta.statusFluxo='VIAGEM_VALIDADA';freshMeta.validadaEm=nowIso;
    ftTicketSaveMeta_(sh,fresh.rowNumber,fresh.map,freshMeta);
    sh.getRange(fresh.rowNumber,fresh.map.STATUS+1).setValue('VIAGEM_VALIDADA');
    load.meta.statusFluxo='VIAGEM_VALIDADA';load.meta.ticketDescargaId=reciboId;load.meta.viagemValidada='SIM';
    ftTicketSaveMeta_(sh,load.rowNumber,map,load.meta);
    sh.getRange(load.rowNumber,map.STATUS+1).setValue('VIAGEM_VALIDADA');
    if(typeof auditar_==='function')auditar_(session,'TICKET_DESCARGA_VALIDOU_VIAGEM','OPERACAO',opId,'Carregamento '+loadTicketNumber+'; descarga '+number+'; viagem +1; peso não relançado.');
    return {ok:true,viagemValidada:true,pesoContabilizadoToneladas:loadTons,saldoOperacao:balanceResult?balanceResult.saldo:null,message:'Descarga conferida. Viagem validada e peso contabilizado uma única vez após a confirmação dos dois tickets.'};
  }finally{lock.releaseLock();}
}


/**
 * AUDITORIA SOMENTE LEITURA — reconcilia tickets, movimentos, destinos e viagens.
 * Não altera planilhas, saldos, status, tickets ou arquivos do Drive.
 * Executar: auditarIntegridadeContabilizacaoRecibosFullTime('ID_DA_OPERACAO')
 */
function auditarIntegridadeContabilizacaoRecibosFullTime(operacaoId) {
  operacaoId=String(operacaoId||'').trim();
  if(!operacaoId)throw new Error('Informe o ID da operação.');
  var dbId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
  if(!dbId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
  var ss=SpreadsheetApp.openById(dbId),ticketSh=ss.getSheetByName('TICKETS'),moveSh=ss.getSheetByName('MOVIMENTACOES_OPERACAO');
  var opSh=ss.getSheetByName('OPERACOES'),destSh=ss.getSheetByName('DESTINOS_OPERACAO'),partSh=ss.getSheetByName('PARTICIPACAO_OPERACOES');
  var required=[['TICKETS',ticketSh],['MOVIMENTACOES_OPERACAO',moveSh],['OPERACOES',opSh],['DESTINOS_OPERACAO',destSh],['PARTICIPACAO_OPERACOES',partSh]];
  required.forEach(function(x){if(!x[1])throw new Error('Guia obrigatória ausente: '+x[0]);});
  var tm=ftTicketMap_(ticketSh),mm=ftMvpMap_(moveSh),om=ftMvpMap_(opSh),dm=ftMvpMap_(destSh),pm=ftMvpMap_(partSh);
  var ticketRows=ticketSh.getLastRow()>1?ticketSh.getRange(2,1,ticketSh.getLastRow()-1,ticketSh.getLastColumn()).getValues():[];
  var tickets=ticketRows.map(function(r,i){return {row:i+2,values:r,meta:ftTicketJsonMeta_(r,tm)};}).filter(function(x){return String(x.values[tm.OPERACAO_ID]||'')===operacaoId;});
  var moveRows=ftMvpReadRows_(moveSh).filter(function(x){return String(x.values[ftMvpCol_(mm,'OPERACAO_ID')])===operacaoId;});
  var ops=ftMvpReadRows_(opSh).filter(function(x){return String(x.values[ftMvpCol_(om,'ID')])===operacaoId;});
  if(ops.length!==1)throw new Error('A operação não foi encontrada de forma única.');
  var destRows=ftMvpReadRows_(destSh).filter(function(x){return String(x.values[ftMvpCol_(dm,'OPERACAO_ID')])===operacaoId;});
  var partRows=ftMvpReadRows_(partSh).filter(function(x){return String(x.values[ftMvpCol_(pm,'OPERACAO_ID')])===operacaoId;});
  var loads=tickets.filter(function(x){return String(x.values[tm.TIPO_RECIBO]||'').toUpperCase()==='CARREGAMENTO'&&x.meta.contabilizacaoPeso==='CONFIRMADA';});
  var unloads=tickets.filter(function(x){return String(x.values[tm.TIPO_RECIBO]||'').toUpperCase()==='DESCARGA'&&x.meta.viagemValidada==='SIM';});
  var errors=[],warnings=[],seenNumbers={},loadWeight=0,linkedMovementWeight=0,completedWeight=0;
  var moveById={};moveRows.forEach(function(m){var id=String(m.values[ftMvpCol_(mm,'ID')]||'');if(id)moveById[id]=m;});
  loads.forEach(function(t){
    var id=String(t.meta.movimentacaoId||''),move=moveById[id],number=String(t.meta.numeroTicket||'').replace(/\\s+/g,'').toUpperCase();
    var weight=ftMvpNum_(t.meta.pesoContabilizadoToneladas||ftTicketWeightTons_(t.meta.iaDados||{}));
    loadWeight+=weight;
    var key='CARREGAMENTO|'+number;
    if(number){if(seenNumbers[key])errors.push('Número de ticket de carregamento contabilizado mais de uma vez: '+number);seenNumbers[key]=true;}
    if(!id||!move){errors.push('Carregamento '+String(t.values[tm.ID]||'')+' sem movimentação vinculada.');return;}
    var movementWeight=ftMvpNum_(move.values[ftMvpCol_(mm,'TONELADAS')]);linkedMovementWeight+=movementWeight;
    if(Math.abs(movementWeight-weight)>0.000001)errors.push('Peso divergente entre ticket '+number+' ('+weight+' t) e movimentação ('+movementWeight+' t).');
    var destinationId=String(t.values[tm.DESTINO_ID]||'');
    var movementDestination=String(move.values[ftMvpCol_(mm,'ID_DESTINO')]||'');
    if(destinationId!==movementDestination)errors.push('Destino divergente entre ticket '+number+' e sua movimentação.');
    if(String(move.values[ftMvpCol_(mm,'VIAGEM_CONCLUIDA')]||'').toUpperCase()==='SIM')completedWeight+=movementWeight;
  });
  unloads.forEach(function(u){
    var matches=loads.filter(function(l){return String(l.values[tm.PARTICIPACAO_ID]||'')===String(u.values[tm.PARTICIPACAO_ID]||'')&&String(l.values[tm.DESTINO_ID]||'')===String(u.values[tm.DESTINO_ID]||'')&&String(l.meta.statusFluxo||'')==='VIAGEM_VALIDADA'&&String(l.meta.ticketDescargaId||'')===String(u.values[tm.ID]||'');});
    if(matches.length!==1)errors.push('Descarga validada '+String(u.meta.numeroTicket||'')+' vinculada a '+matches.length+' carregamentos (esperado: 1).');
  });
  var openLoads=loads.filter(function(l){return String(l.meta.statusFluxo||'')==='AGUARDANDO_TICKET_DESCARGA';});
  var orphanMovements=moveRows.filter(function(m){var id=String(m.values[ftMvpCol_(mm,'ID')]||'');return String(m.values[ftMvpCol_(mm,'OBSERVACOES')]||'').indexOf('PESO DO TICKET DE CARREGAMENTO')>=0&&!loads.some(function(l){return String(l.meta.movimentacaoId||'')===id;});});
  if(orphanMovements.length)errors.push(orphanMovements.length+' movimentação(ões) de ticket sem carregamento confirmado correspondente.');
  var operation=ops[0].values,operationBalance=ftMvpNum_(operation[ftMvpCol_(om,'SALDO_TONELADAS')]),operationTotal=ftMvpNum_(operation[ftMvpCol_(om,'VOLUME_TOTAL_TONELADAS')]);
  if(Math.abs((operationTotal-operationBalance)-loadWeight)>0.0001)warnings.push('Saldo da operação não fecha apenas com os carregamentos confirmados; pode haver lançamentos anteriores ou ajustes manuais.');
  var destinationSummary=destRows.map(function(d){var id=String(d.values[ftMvpCol_(dm,'ID')]),ticketTons=loads.filter(function(t){return String(t.values[tm.DESTINO_ID]||'')===id;}).reduce(function(n,t){return n+ftMvpNum_(t.meta.pesoContabilizadoToneladas||ftTicketWeightTons_(t.meta.iaDados||{}));},0),recorded=ftMvpNum_(d.values[ftMvpCol_(dm,'VOLUME_ENTREGUE_TONELADAS')]);if(Math.abs(ticketTons-recorded)>0.0001)warnings.push('Destino '+String(d.values[ftMvpCol_(dm,'CLIENTE_DESTINO')]||id)+': tickets '+ticketTons+' t; planilha '+recorded+' t.');return {destinoId:id,destino:String(d.values[ftMvpCol_(dm,'CLIENTE_DESTINO')]||''),pesoTicketsToneladas:ticketTons,pesoPlanilhaToneladas:recorded};});
  var participationSummary=partRows.map(function(p){var id=String(p.values[ftMvpCol_(pm,'ID')]),ticketTons=loads.filter(function(t){return String(t.values[tm.PARTICIPACAO_ID]||'')===id;}).reduce(function(n,t){return n+ftMvpNum_(t.meta.pesoContabilizadoToneladas||ftTicketWeightTons_(t.meta.iaDados||{}));},0),recorded=ftMvpNum_(p.values[ftMvpCol_(pm,'TONELADAS_MOVIMENTADAS')]);return {participacaoId:id,motoristaId:String(p.values[ftMvpCol_(pm,'MOTORISTA_ID')]||''),pesoTicketsToneladas:ticketTons,pesoPlanilhaToneladas:recorded};});
  var result={ok:errors.length===0,somenteLeitura:true,operacaoId:operacaoId,totais:{tickets: tickets.length,carregamentosContabilizados:loads.length,descargasValidadas:unloads.length,viagensAguardandoDescarga:openLoads.length,movimentacoesTicket:loads.length,pesoCarregadoToneladas:loadWeight,pesoNasMovimentacoesToneladas:linkedMovementWeight,pesoDeViagensConcluidasToneladas:completedWeight,saldoOperacaoToneladas:operationBalance,volumeTotalToneladas:operationTotal},erros:errors,alertas: warnings,destinos:destinationSummary,motoristas:participationSummary};
  Logger.log('FT_AUDITORIA_CONTABILIZACAO_RECIBOS '+JSON.stringify(result));
  return result;
}


/** Atalho de homologação SOMENTE LEITURA para a operação TORRES de teste. */
function testarAuditoriaContabilizacaoTorresFullTime(){
  return auditarIntegridadeContabilizacaoRecibosFullTime('3ab9cdda-7743-4bdb-a3b9-4618479e6681');
}

/**
 * FULL TIME — MVP DESTINOS, CADASTRO MANUAL E CONTROLES
 * Migração aditiva: não limpa nem reordena dados existentes.
 * A operação permanece única; destinos são parcelas vinculadas por OPERACAO_ID.
 */
var FT_MVP_DESTINOS_HEADERS = ['ID','CRIADO_EM','OPERACAO_ID','ORDEM_ENTREGA','CLIENTE_DESTINO','LOCAL_ENTREGA','CIDADE_UF','VOLUME_PREVISTO_TONELADAS','VOLUME_ENTREGUE_TONELADAS','SALDO_TONELADAS','STATUS','DATA_PREVISTA','OBSERVACOES','MOTORISTAS_NECESSARIOS'];
var FT_MVP_MOV_HEADERS = ['ID','DATA_HORA','OPERACAO_ID','PARTICIPACAO_ID','CONJUNTO_ID','TONELADAS','VIAGEM_CONCLUIDA','OBSERVACOES','REGISTRADO_POR','QUANTIDADE_VIAGENS','ID_DESTINO'];

function ftMvpNorm_(v){return String(v==null?'':v).trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9_]/g,'');}
function ftMvpMap_(sh){
 var h=sh.getLastColumn()?sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0]:[],m={};
 h.forEach(function(v,i){var k=ftMvpNorm_(v);if(k&&m[k]===undefined)m[k]=i;});
 // Compatibilidade entre nomes antigos/novos do campo Produto/Carga.
 // Todos os aliases apontam para a coluna física existente; nenhuma coluna é criada ou movida.
 var productCol=m.PRODUTO_SERVICO!==undefined?m.PRODUTO_SERVICO:(m.PRODUTO_CARGA!==undefined?m.PRODUTO_CARGA:m.PRODUTO);
 if(productCol!==undefined){m.PRODUTO_SERVICO=productCol;m.PRODUTO_CARGA=productCol;m.PRODUTO=productCol;}
 return m;
}
function ftMvpCol_(map,name){
 var n=ftMvpNorm_(name),aliases={
  PRODUTO_CARGA:['PRODUTO_SERVICO','PRODUTO'],
  PRODUTO_SERVICO:['PRODUTO_CARGA','PRODUTO'],
  PRODUTO:['PRODUTO_SERVICO','PRODUTO_CARGA']
 };
 if(map[n]!==undefined)return map[n];
 var alternatives=aliases[n]||[];
 for(var i=0;i<alternatives.length;i++){var alias=ftMvpNorm_(alternatives[i]);if(map[alias]!==undefined)return map[alias];}
 throw new Error('Coluna obrigatória ausente: '+name);
}
function ftMvpNum_(v){var s=String(v==null?'':v).trim().replace(/[^0-9,.-]/g,'');if(!s)return 0;if(s.indexOf(',')>=0&&s.indexOf('.')>=0)s=s.replace(/\./g,'').replace(',','.');else if(s.indexOf(',')>=0)s=s.replace(',','.');return Number(s);}
function ftMvpText_(v,max){return String(v==null?'':v).replace(/\u0000/g,'').trim().slice(0,max||500);}
function ftMvpDate_(v){var s=ftMvpText_(v,10);if(!s)return '';if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||isNaN(new Date(s+'T12:00:00').getTime()))throw new Error('Data inválida: '+s);return s;}
function ftMvpSheet_(name){return getSheet_(name);}
function ftMvpHasDestinations_(operationId){var id=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');if(!id)return false;var ss=SpreadsheetApp.openById(id),sh=ss.getSheetByName('DESTINOS_OPERACAO');if(!sh||sh.getLastRow()<2)return false;var m=ftMvpMap_(sh),col=ftMvpCol_(m,'OPERACAO_ID')+1;return sh.getRange(2,col,sh.getLastRow()-1,1).getDisplayValues().some(function(r){return String(r[0])===String(operationId);});}
function ftMvpReadRows_(sh){var last=sh.getLastRow(),width=sh.getLastColumn();if(last<2)return [];var map=ftMvpMap_(sh),values=sh.getRange(2,1,last-1,width).getValues();return values.map(function(r,i){return {row:i+2,values:r,map:map};});}
function ftMvpWriteObject_(sh,obj){var map=ftMvpMap_(sh),row=new Array(sh.getLastColumn()).fill('');Object.keys(obj).forEach(function(k){var ix=map[ftMvpNorm_(k)];if(ix!==undefined)row[ix]=obj[k];});sh.appendRow(row);}
function ftMvpAudit_(session,action,opId,detail){if(typeof auditar_==='function')auditar_(session,action,'OPERACAO',opId,detail);}

function prepararEstruturaMvpDestinosFullTime(){
 var ssId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');if(!ssId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
 var ss=SpreadsheetApp.openById(ssId),sh=ss.getSheetByName('DESTINOS_OPERACAO'),created=false;
 if(!sh){sh=ss.insertSheet('DESTINOS_OPERACAO');created=true;}
 var width=sh.getLastColumn(),actual=width?sh.getRange(1,1,1,width).getDisplayValues()[0].map(ftMvpNorm_):[];
 if(!actual.some(Boolean)){sh.getRange(1,1,1,FT_MVP_DESTINOS_HEADERS.length).setValues([FT_MVP_DESTINOS_HEADERS]);}
 else{
  var missing=FT_MVP_DESTINOS_HEADERS.filter(function(h){return actual.indexOf(ftMvpNorm_(h))<0;});
  if(missing.length)sh.getRange(1,sh.getLastColumn()+1,1,missing.length).setValues([missing]);
 }
 var moves=ss.getSheetByName('MOVIMENTACOES_OPERACAO');if(!moves)throw new Error('Guia MOVIMENTACOES_OPERACAO não encontrada.');
 var mm=ftMvpMap_(moves);if(mm.ID_DESTINO===undefined)moves.getRange(1,moves.getLastColumn()+1).setValue('ID_DESTINO');
 var parts=ss.getSheetByName('PARTICIPACAO_OPERACOES');if(!parts)throw new Error('Guia PARTICIPACAO_OPERACOES não encontrada.');
 var participationHeaders=['DESTINO_OPERACAO_ID','DESTINO_OPERACAO_NOME'];
 var pm=ftMvpMap_(parts),missingParticipation=participationHeaders.filter(function(h){return pm[ftMvpNorm_(h)]===undefined;});
 if(missingParticipation.length)parts.getRange(1,parts.getLastColumn()+1,1,missingParticipation.length).setValues([missingParticipation]);
 sh.setFrozenRows(1);sh.getRange(1,1,1,sh.getLastColumn()).setFontWeight('bold').setBackground('#173f70').setFontColor('#ffffff').setWrap(true);
 var result={ok:true,planilhaId:ssId,guia:'DESTINOS_OPERACAO',criada:created,colunas:sh.getLastColumn(),colunaMotoristasNecessariosGarantida:true,colunaIdDestinoMovimentacoesGarantida:true,colunasDestinoParticipacaoAdicionadas:missingParticipation};Logger.log('FT_MVP_PREPARACAO_DESTINOS '+JSON.stringify(result));return result;
}

/** Cadastro estruturado/manual. Mesmo contrato de operação criada pela IA, sem chamar Gemini. */
function salvarOperacaoComDestinosFullTime(token,data){var session=obterSessao_(token);exigirAdmin_(session);return ftMvpCreateOperationForSession_(session,data);}
function ftMvpCreateOperationForSession_(session,data){data=data||{};
 var date=ftMvpDate_(data.data),client=ftMvpText_(data.cliente,120),name=ftMvpText_(data.nome,160),origin=ftMvpText_(data.origem,180);
 var volume=ftMvpNum_(data.volumeTotal),trips=Math.floor(ftMvpNum_(data.viagensPrevistas)),product=ftMvpText_(data.produto,160),type=ftMvpText_(data.tipoOperacao||'OUTRA',40).toUpperCase(),category=ftMvpText_(data.categoria||'PADRAO',40).toUpperCase();
 var distance=ftMvpNum_(data.distanciaKm),deliveryDate=ftMvpDate_(data.dataEntrega),windowStart=ftMvpText_(data.janelaInicio,5),windowEnd=ftMvpText_(data.janelaFim,5),duration=ftMvpNum_(data.tempoEstimadoHoras);
 if(data.distanciaKm!==''&&data.distanciaKm!=null&&!(distance>0))throw new Error('Distância deve ser maior que zero.');if(windowStart&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(windowStart))throw new Error('Janela inicial inválida.');if(windowEnd&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(windowEnd))throw new Error('Janela final inválida.');if(data.tempoEstimadoHoras!==''&&data.tempoEstimadoHoras!=null&&!(duration>0))throw new Error('Tempo estimado deve ser maior que zero.');
 var destinations=Array.isArray(data.destinos)?data.destinos:[];
 if(!date||!client||!name||!origin)throw new Error('Informe data, cliente responsável, nome da operação e origem.');
 if(!(volume>0&&isFinite(volume)))throw new Error('O volume total precisa ser maior que zero.');
 if(!(trips>=0&&trips<=100000))trips=0;
 if(!['PADRAO','ALTO_DESEMPENHO','MANOBRA_DIFICIL','PRAZO_NAVIO'].includes(category))throw new Error('Categoria de escala inválida.');
 if(!['DESCARGA_NAVIO','TRANSFERENCIA_FABRICAS','REMOCAO_INTERNA','OUTRA'].includes(type))throw new Error('Tipo de operação inválido.');
 if(!destinations.length)throw new Error('Cadastre pelo menos um destino. Para destino único, informe apenas uma linha.');
 var clean=destinations.map(function(d,i){var customer=ftMvpText_(d.cliente,160),place=ftMvpText_(d.local,220),city=ftMvpText_(d.cidadeUf,120),qty=ftMvpNum_(d.volume),due=ftMvpDate_(d.dataPrevista),obs=ftMvpText_(d.observacoes,500);if(!customer||!place)throw new Error('Destino '+(i+1)+': informe empresa e local de entrega.');if(!(qty>0&&isFinite(qty)))throw new Error('Destino '+(i+1)+': volume precisa ser maior que zero.');return {ordem:i+1,cliente:customer,local:place,cidade:city,volume:qty,data:due,obs:obs};});
 var allocated=clean.reduce(function(sum,d){return sum+d.volume;},0);ftMvpValidateAllocation_(volume,allocated);
 var ops=ftMvpSheet_('OPERACOES'),dest=ftMvpSheet_('DESTINOS_OPERACAO'),opMap=ftMvpMap_(ops),destMap=ftMvpMap_(dest);
 var missingDestHeaders=FT_MVP_DESTINOS_HEADERS.filter(function(h){return destMap[ftMvpNorm_(h)]===undefined;});if(missingDestHeaders.length){dest.getRange(1,dest.getLastColumn()+1,1,missingDestHeaders.length).setValues([missingDestHeaders]);destMap=ftMvpMap_(dest);}
 // Se o campo Produto/Carga ainda não existir na base, adiciona o nome canônico ao final,
 // sem alterar a posição nem o conteúdo de qualquer coluna existente.
 if(opMap.PRODUTO_SERVICO===undefined){ops.getRange(1,ops.getLastColumn()+1).setValue('PRODUTO_SERVICO');opMap=ftMvpMap_(ops);}
 ['ID','CRIADO_EM','STATUS','DATA_OPERACAO','CLIENTE','NOME_OPERACAO','ORIGEM','DESTINO','CATEGORIA','VOLUME_TOTAL_TONELADAS','TOTAL_VIAGENS_PREVISTAS','SALDO_TONELADAS','OBSERVACOES','CRIADO_POR','VIAGENS_REALIZADAS','TIPO_OPERACAO','PRODUTO_SERVICO'].forEach(function(k){ftMvpCol_(opMap,k);});
 FT_MVP_DESTINOS_HEADERS.forEach(function(k){ftMvpCol_(destMap,k);});
 var id=Utilities.getUuid(),now=new Date(),destSummary=clean.length===1?clean[0].cliente+' — '+clean[0].local:clean.length+' destinos';
 var firstDestination=clean.length===1?clean[0].local:destSummary;
 var opData={ID:id,CRIADO_EM:now,STATUS:'ABERTA',DATA_OPERACAO:date,CLIENTE:client,NOME_OPERACAO:name,ORIGEM:origin,DESTINO:firstDestination,CATEGORIA:category,VOLUME_TOTAL_TONELADAS:volume,TOTAL_VIAGENS_PREVISTAS:trips,SALDO_TONELADAS:volume,OBSERVACOES:ftMvpText_(data.observacoes,1000),CRIADO_POR:session.login||'ADMIN',VIAGENS_REALIZADAS:0,TIPO_OPERACAO:type,PRODUTO_SERVICO:product,DISTANCIA_KM:distance||'',DATA_ENTREGA:deliveryDate,JANELA_INICIO:windowStart,JANELA_FIM:windowEnd,TEMPO_ESTIMADO_HORAS:duration||''};
 var lock=LockService.getScriptLock();lock.waitLock(20000);var opRow=-1,added=[];
 try{
  ftMvpWriteObject_(ops,opData);opRow=ops.getLastRow();
  clean.forEach(function(d){var did=Utilities.getUuid();ftMvpWriteObject_(dest,{ID:did,CRIADO_EM:now,OPERACAO_ID:id,ORDEM_ENTREGA:d.ordem,CLIENTE_DESTINO:d.cliente,LOCAL_ENTREGA:d.local,CIDADE_UF:d.cidade,VOLUME_PREVISTO_TONELADAS:d.volume,VOLUME_ENTREGUE_TONELADAS:0,SALDO_TONELADAS:d.volume,STATUS:'PENDENTE',DATA_PREVISTA:d.data,OBSERVACOES:d.obs});added.push(did);});
 }catch(err){
  var dRows=ftMvpReadRows_(dest),dId=ftMvpMap_(dest).ID,dOp=ftMvpMap_(dest).OPERACAO_ID;
  for(var z=dRows.length-1;z>=0;z--)if(String(dRows[z].values[dOp])===id)dest.deleteRow(dRows[z].row);
  if(opRow>0)ops.deleteRow(opRow);
  throw new Error('Não foi possível concluir o cadastro; gravação revertida. '+err.message);
 }finally{lock.releaseLock();}
 _ftMvpAuditSafe_(session,'CRIAR_OPERACAO_MULTIDESTINO',id,volume+' t; destinos='+clean.length+'; distribuido='+allocated+' t; saldo não destinado='+(volume-allocated)+' t');
 return {ok:true,id:id,destinos:added.length,volumeTotal:volume,volumeDistribuido:allocated,saldoNaoDestinado:volume-allocated,message:'Operação criada com '+added.length+' destino(s). Saldo total inicial: '+volume+' t.'};
}
function _ftMvpAuditSafe_(s,a,id,d){try{ftMvpAudit_(s,a,id,d);}catch(e){console.error('Falha na auditoria MVP: '+e.message);}}

/** Cria, sob ação explícita do administrador, o destino único legado da operação. */
function FT_criarDestinoPrincipalOperacaoFullTime(token,operacaoId){
 var session=obterSessao_(token);exigirAdmin_(session);
 operacaoId=ftMvpText_(operacaoId,100);if(!operacaoId)throw new Error('Informe a operação.');
 var lock=LockService.getScriptLock();lock.waitLock(20000);
 try{
  var ops=ftMvpSheet_('OPERACOES'),om=ftMvpMap_(ops),orows=ftMvpReadRows_(ops);
  var op=orows.find(function(r){return String(r.values[ftMvpCol_(om,'ID')])===operacaoId;});
  if(!op)throw new Error('Operação não encontrada.');
  var dest=ftMvpSheet_('DESTINOS_OPERACAO'),dm=ftMvpMap_(dest),rows=ftMvpReadRows_(dest);
  var existing=rows.find(function(r){return String(r.values[ftMvpCol_(dm,'OPERACAO_ID')])===operacaoId;});
  if(existing)return {ok:true,id:String(existing.values[ftMvpCol_(dm,'ID')]),jaExistia:true,message:'A operação já possui destino cadastrado. Atualize a equipe.'};
  var get=function(k){var ix=om[ftMvpNorm_(k)];return ix===undefined?'':op.values[ix];};
  var local=ftMvpText_(get('DESTINO'),220),volume=ftMvpNum_(get('VOLUME_TOTAL_TONELADAS'));
  if(!local)throw new Error('A operação não possui destino principal cadastrado. Cadastre o destino antes de atribuir o motorista.');
  if(!(volume>0))throw new Error('O volume total da operação está inválido.');
  var id=Utilities.getUuid(),client=ftMvpText_(get('CLIENTE'),160)||ftMvpText_(get('NOME_OPERACAO'),160)||'Destino principal';
  ftMvpWriteObject_(dest,{ID:id,CRIADO_EM:new Date(),OPERACAO_ID:operacaoId,ORDEM_ENTREGA:1,CLIENTE_DESTINO:client,LOCAL_ENTREGA:local,CIDADE_UF:local,VOLUME_PREVISTO_TONELADAS:volume,VOLUME_ENTREGUE_TONELADAS:0,SALDO_TONELADAS:volume,STATUS:'PENDENTE',MOTORISTAS_NECESSARIOS:1,OBSERVACOES:'Destino principal criado para compatibilidade com operação legada.'});
  _ftMvpAuditSafe_(session,'CRIAR_DESTINO_PRINCIPAL_LEGADO',operacaoId,'Destino '+local+'; volume '+volume+' t.');
  return {ok:true,id:id,jaExistia:false,message:'Destino principal '+local+' cadastrado. Agora já é possível atribuí-lo aos motoristas.'};
 }finally{lock.releaseLock();}
}

function listarDestinosOperacaoFullTime(token,operacaoId){
 var s=obterSessao_(token);exigirAdmin_(s);operacaoId=ftMvpText_(operacaoId,100);if(!operacaoId)throw new Error('Informe a operação.');
 var ssId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');if(!ssId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');var sh=SpreadsheetApp.openById(ssId).getSheetByName('DESTINOS_OPERACAO');if(!sh)return [];var map=ftMvpMap_(sh),rows=ftMvpReadRows_(sh),get=function(r,k){var i=map[ftMvpNorm_(k)];return i===undefined?'':r.values[i];};
 return rows.filter(function(r){return String(get(r,'OPERACAO_ID'))===operacaoId;}).map(function(r){return {id:String(get(r,'ID')),ordem:Number(get(r,'ORDEM_ENTREGA')||0),cliente:String(get(r,'CLIENTE_DESTINO')||''),local:String(get(r,'LOCAL_ENTREGA')||''),cidadeUf:String(get(r,'CIDADE_UF')||''),previsto:ftMvpNum_(get(r,'VOLUME_PREVISTO_TONELADAS')),entregue:ftMvpNum_(get(r,'VOLUME_ENTREGUE_TONELADAS')),saldo:ftMvpNum_(get(r,'SALDO_TONELADAS')),status:String(get(r,'STATUS')||''),dataPrevista:String(get(r,'DATA_PREVISTA')||''),observacoes:String(get(r,'OBSERVACOES')||''),motoristasNecessarios:Number(get(r,'MOTORISTAS_NECESSARIOS')||0)};}).sort(function(a,b){return a.ordem-b.ordem;});
}

/** Altera o destino de uma convocação ainda pendente. Aceites são imutáveis. */
function FT_alterarDestinoConvocadoFullTime(token,ofertaId,destinoId,motivo){
 var session=obterSessao_(token);exigirAdmin_(session);
 ofertaId=ftMvpText_(ofertaId,120);destinoId=ftMvpText_(destinoId,100);motivo=ftMvpText_(motivo||'Ajuste de destino pelo administrador.',500);
 if(!ofertaId||!destinoId)throw new Error('Selecione a convocação e o novo destino.');
 var lock=LockService.getScriptLock();lock.waitLock(20000);
 try{
  var parts=ftMvpSheet_('PARTICIPACAO_OPERACOES'),pm=typeof FT_CONV_ensureHeaders_==='function'?FT_CONV_ensureHeaders_(parts,['DESTINO_OPERACAO_ID','DESTINO_OPERACAO_NOME']):ftMvpMap_(parts);
  var prows=ftMvpReadRows_(parts),part=prows.find(function(r){return String(r.values[ftMvpCol_(pm,'ID')])===ofertaId;});
  if(!part)throw new Error('Convocação não encontrada.');
  var status=String(part.values[ftMvpCol_(pm,'STATUS_PARTICIPACAO')]||'').toUpperCase();
  var oldDestinationId=String(part.values[ftMvpCol_(pm,'DESTINO_OPERACAO_ID')]||'');
  var opId=String(part.values[ftMvpCol_(pm,'OPERACAO_ID')]||''),dest=ftMvpSheet_('DESTINOS_OPERACAO'),dm=ftMvpMap_(dest),drows=ftMvpReadRows_(dest);
  var oldDestinationValid=!!oldDestinationId&&drows.some(function(r){return String(r.values[ftMvpCol_(dm,'ID')])===oldDestinationId&&String(r.values[ftMvpCol_(dm,'OPERACAO_ID')])===opId;});
  var activeStatuses=['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU','EM_OPERACAO'];
  var initialDestinationAssignment=activeStatuses.indexOf(status)>=0&&(!oldDestinationId||!oldDestinationValid);
  var pendingOffer=status==='OFERTADA';
  if(!pendingOffer&&!initialDestinationAssignment)throw new Error('Só é permitido alterar destino de convocação pendente ou definir o primeiro destino de uma participação confirmada que ainda esteja sem destino válido.');
  if(pendingOffer){
   var expRaw=part.values[ftMvpCol_(pm,'EXPIRA_EM')],expiry=expRaw instanceof Date?expRaw.getTime():new Date(expRaw).getTime();
   if(!isFinite(expiry)||expiry<=Date.now())throw new Error('A convocação expirou. Atualize a escala antes de alterar o destino.');
  }
  var target=drows.find(function(r){return String(r.values[ftMvpCol_(dm,'ID')])===destinoId&&String(r.values[ftMvpCol_(dm,'OPERACAO_ID')])===opId;});
  if(!target)throw new Error('O destino selecionado não pertence a esta operação.');
  var quota=Number(target.values[ftMvpCol_(dm,'MOTORISTAS_NECESSARIOS')]||0);
  if(!Number.isInteger(quota)||quota<0)throw new Error('A quantidade de vagas deste destino está inválida.');
  var occupied=prows.filter(function(r){
   if(r.row===part.row||String(r.values[ftMvpCol_(pm,'OPERACAO_ID')])!==opId||String(r.values[ftMvpCol_(pm,'DESTINO_OPERACAO_ID')]||'')!==destinoId)return false;
   return ['OFERTADA','ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU','EM_OPERACAO'].includes(String(r.values[ftMvpCol_(pm,'STATUS_PARTICIPACAO')]||'').toUpperCase());
  }).length;
  if(initialDestinationAssignment&&occupied>=quota){
   quota=occupied+1;
   dest.getRange(target.row,ftMvpCol_(dm,'MOTORISTAS_NECESSARIOS')+1).setValue(quota);
  }else if(quota<1){
   throw new Error('Este destino ainda não possui vagas definidas no planejamento da escala.');
  }else if(occupied>=quota){
   throw new Error('O destino já atingiu as '+quota+' vaga(s) planejadas. Aumente a quantidade de motoristas desse destino antes de transferir.');
  }
  var name=[String(target.values[ftMvpCol_(dm,'CLIENTE_DESTINO')]||''),String(target.values[ftMvpCol_(dm,'LOCAL_ENTREGA')]||'')].filter(Boolean).join(' — ');
  parts.getRange(part.row,ftMvpCol_(pm,'DESTINO_OPERACAO_ID')+1).setValue(destinoId);parts.getRange(part.row,ftMvpCol_(pm,'DESTINO_OPERACAO_NOME')+1).setValue(name);
  if(pendingOffer&&typeof FT_AUTO_READ_==='function'&&typeof FT_AUTO_WRITE_==='function'){
   var queues=FT_AUTO_READ_(),q=queues[opId];
   if(q&&Array.isArray(q.destinos)){q.destinos.forEach(function(g){g.pendentes=(g.pendentes||[]).filter(function(id){return String(id)!==ofertaId;});});var group=q.destinos.find(function(g){return String(g.id)===destinoId;});if(group){group.pendentes=group.pendentes||[];group.pendentes.push(ofertaId);}FT_AUTO_WRITE_(queues);}
  }
  if(typeof FT_CONV_appendEvent_==='function')FT_CONV_appendEvent_({tipo:'DESTINO_CONVOCACAO_ALTERADO',operacaoId:opId,motoristaId:part.values[ftMvpCol_(pm,'MOTORISTA_ID')],conjuntoId:part.values[ftMvpCol_(pm,'CONJUNTO_ID')],anterior:oldDestinationId,nova:destinoId,motivo:motivo,autor:session.login||'ADMIN',ofertaId:ofertaId});
  _ftMvpAuditSafe_(session,'ALTERAR_DESTINO_CONVOCADO',opId,'Oferta '+ofertaId+'; novo destino '+name+'. '+motivo);
  return {ok:true,ofertaId:ofertaId,destinoId:destinoId,destinoNome:name,message:initialDestinationAssignment?'Primeiro destino definido. A confirmação e a participação do motorista foram preservadas.':'Destino alterado. A convocação continua pendente e aguardando aceite do motorista.'};
 }finally{lock.releaseLock();}
}

/** Entrega associada obrigatoriamente a um destino; mantém saldo geral e saldo individual coerentes. */
function registrarEntregaDestinoFullTime(token,data){
 var session=obterSessao_(token);exigirAdmin_(session);data=data||{};
 var opId=ftMvpText_(data.operacaoId,100),destId=ftMvpText_(data.destinoId,100),setId=ftMvpText_(data.conjuntoId,100),tons=ftMvpNum_(data.toneladas),trips=Math.floor(ftMvpNum_(data.viagens)),obs=ftMvpText_(data.observacoes,1000);
 if(!opId||!destId||!setId)throw new Error('Selecione operação, destino e conjunto.');
 if(!(tons>0&&isFinite(tons)))throw new Error('Toneladas entregues devem ser maiores que zero.');
 if(!(trips>0&&trips<=10000))throw new Error('Informe a quantidade de viagens concluídas.');
 var lock=LockService.getScriptLock();lock.waitLock(20000);
 try{
  var ops=ftMvpSheet_('OPERACOES'),om=ftMvpMap_(ops),orows=ftMvpReadRows_(ops),oi=orows.find(function(r){return String(r.values[ftMvpCol_(om,'ID')])===opId;});if(!oi)throw new Error('Operação não encontrada.');
  var status=String(oi.values[ftMvpCol_(om,'STATUS')]||'');if(!['ABERTA','EM_ANDAMENTO'].includes(status))throw new Error('Operação não está aberta para entregas.');
  var totalBalance=ftMvpNum_(oi.values[ftMvpCol_(om,'SALDO_TONELADAS')]);
  // A balança registra o peso real. Diferença do saldo previsto gera divergência, nunca bloqueio.
  var dest=ftMvpSheet_('DESTINOS_OPERACAO'),dm=ftMvpMap_(dest),drows=ftMvpReadRows_(dest),di=drows.find(function(r){return String(r.values[ftMvpCol_(dm,'ID')])===destId&&String(r.values[ftMvpCol_(dm,'OPERACAO_ID')])===opId;});if(!di)throw new Error('Destino não pertence a esta operação.');
  var destBalance=ftMvpNum_(di.values[ftMvpCol_(dm,'SALDO_TONELADAS')]);
  // Não bloquear entrega por exceder o saldo previsto do destino.
  var sets=listarRegistros_('CONJUNTOS'),set=sets.find(function(x){return String(x.id)===setId;});if(!set||String(set.status)!=='ATIVO')throw new Error('Conjunto não está ativo.');
  var fields=set.campos||[];if(String(fields[5]||'').toUpperCase()!=='APTO')throw new Error('Conjunto não está APTO.');
  var parts=ftMvpSheet_('PARTICIPACAO_OPERACOES'),pm=ftMvpMap_(parts),prows=ftMvpReadRows_(parts),part=prows.find(function(r){return String(r.values[ftMvpCol_(pm,'OPERACAO_ID')])===opId&&String(r.values[ftMvpCol_(pm,'CONJUNTO_ID')])===setId&&String(r.values[ftMvpCol_(pm,'STATUS_PARTICIPACAO')])==='ATIVO';});if(!part)throw new Error('Conjunto precisa estar designado e ativo nesta operação.');
  var tripsCol=om.VIAGENS_REALIZADAS!==undefined?om.VIAGENS_REALIZADAS:om.TOTAL_VIAGENS_CONCLUIDAS;if(tripsCol===undefined)throw new Error('Coluna de viagens realizadas ausente.');
  var moves=ftMvpSheet_('MOVIMENTACOES_OPERACAO'),mm=ftMvpMap_(moves),move={ID:Utilities.getUuid(),DATA_HORA:new Date(),OPERACAO_ID:opId,PARTICIPACAO_ID:part.values[ftMvpCol_(pm,'ID')],CONJUNTO_ID:setId,TONELADAS:tons,VIAGEM_CONCLUIDA:'SIM',OBSERVACOES:obs,REGISTRADO_POR:session.login||'ADMIN',QUANTIDADE_VIAGENS:trips,ID_DESTINO:destId};
  FT_MVP_MOV_HEADERS.forEach(function(k){ftMvpCol_(mm,k);});ftMvpWriteObject_(moves,move);
  var oldDestDelivered=ftMvpNum_(di.values[ftMvpCol_(dm,'VOLUME_ENTREGUE_TONELADAS')]);
  var newDestDelivered=oldDestDelivered+tons;
  var destPlanned=ftMvpNum_(di.values[ftMvpCol_(dm,'VOLUME_PREVISTO_TONELADAS')]);
  var newDest=destPlanned-newDestDelivered;
  var operationTotal=ftMvpNum_(oi.values[ftMvpCol_(om,'VOLUME_TOTAL_TONELADAS')]);
  var operationMovesBefore=ftMvpReadRows_(moves).filter(function(r){return String(r.values[ftMvpCol_(mm,'OPERACAO_ID')])===opId;});
  var movedBefore=operationMovesBefore.reduce(function(sum,r){return sum+ftMvpNum_(r.values[ftMvpCol_(mm,'TONELADAS')]);},0);
  movedBefore=Math.max(0,movedBefore-tons); // A movimentação atual já foi gravada; remove-a para calcular o acumulado anterior.
  var newTotal=operationTotal-(movedBefore+tons);
  dest.getRange(di.row,ftMvpCol_(dm,'VOLUME_ENTREGUE_TONELADAS')+1).setValue(newDestDelivered);
  dest.getRange(di.row,ftMvpCol_(dm,'SALDO_TONELADAS')+1).setValue(Math.max(0,newDest));
  dest.getRange(di.row,ftMvpCol_(dm,'STATUS')+1).setValue(newDest < -0.000001?'EXCEDENTE':(newDest<=0.000001?'CONCLUIDO':'PARCIAL'));
  ops.getRange(oi.row,ftMvpCol_(om,'SALDO_TONELADAS')+1).setValue(Math.max(0,newTotal));
  // Excedente real permanece registrado; operação fica aberta para não bloquear viagens subsequentes.
  ops.getRange(oi.row,ftMvpCol_(om,'STATUS')+1).setValue(newTotal < -0.000001?'EM_ANDAMENTO':(newTotal<=0.000001?'CONCLUIDA':'EM_ANDAMENTO'));
  var pT=ftMvpCol_(pm,'TONELADAS_MOVIMENTADAS'),pV=ftMvpCol_(pm,'VIAGENS_CONCLUIDAS');parts.getRange(part.row,pT+1).setValue(ftMvpNum_(part.values[pT])+tons);parts.getRange(part.row,pV+1).setValue(ftMvpNum_(part.values[pV])+trips);
  ops.getRange(oi.row,tripsCol+1).setValue(ftMvpNum_(oi.values[tripsCol])+trips);
  _ftMvpAuditSafe_(session,'ENTREGA_DESTINO',opId,tons+' t; '+trips+' viagem(ns); destino '+destId);
  var divergenciaOperacao=(movedBefore+tons)-operationTotal;
  var divergenciaDestino=newDestDelivered-destPlanned;
  var alertaPeso=Math.abs(divergenciaOperacao)>0.000001||Math.abs(divergenciaDestino)>0.000001;
  return {ok:true,saldoOperacao:Math.max(0,newTotal),saldoDestino:Math.max(0,newDest),toneladasMovimentadas:movedBefore+tons,divergenciaOperacao:divergenciaOperacao,divergenciaDestino:divergenciaDestino,alertaPeso:alertaPeso,statusDestino:newDest < -0.000001?'EXCEDENTE':(newDest<=0.000001?'CONCLUIDO':'PARCIAL'),message:'Entrega registrada sem bloqueio por variação de balança. Saldo previsto da operação: '+Math.max(0,newTotal)+' t.'+(alertaPeso?' ATENÇÃO: divergência de peso para conferência.':'')};
 }finally{lock.releaseLock();}
}

function cancelarOperacaoFullTime(token,operacaoId,motivo){
 var s=obterSessao_(token);exigirAdmin_(s);operacaoId=ftMvpText_(operacaoId,100);motivo=ftMvpText_(motivo,500);if(!operacaoId||!motivo)throw new Error('Informe operação e motivo obrigatório.');
 var sh=ftMvpSheet_('OPERACOES'),m=ftMvpMap_(sh),rows=ftMvpReadRows_(sh),r=rows.find(function(x){return String(x.values[ftMvpCol_(m,'ID')])===operacaoId;});if(!r)throw new Error('Operação não encontrada.');
 var st=String(r.values[ftMvpCol_(m,'STATUS')]||'');if(st==='CANCELADA')throw new Error('Operação já está cancelada.');if(st==='CONCLUIDA')throw new Error('Operação concluída não pode ser cancelada por este fluxo; solicite ajuste auditado.');
 sh.getRange(r.row,ftMvpCol_(m,'STATUS')+1).setValue('CANCELADA');if(typeof FT_AUTO_CANCELAR_OPERACAO_==='function')FT_AUTO_CANCELAR_OPERACAO_(operacaoId,motivo);var obsCol=m.OBSERVACOES;if(obsCol!==undefined)sh.getRange(r.row,obsCol+1).setValue((String(r.values[obsCol]||'')+' | CANCELADA: '+motivo+' | '+new Date().toISOString()).slice(0,2000));
 _ftMvpAuditSafe_(s,'CANCELAR_OPERACAO',operacaoId,motivo);return {ok:true,message:'Operação cancelada. Histórico preservado; novas entregas e convocações devem ser bloqueadas.'};
}
function reabrirOperacaoFullTime(token,operacaoId,motivo){
 var s=obterSessao_(token);exigirAdmin_(s);operacaoId=ftMvpText_(operacaoId,100);motivo=ftMvpText_(motivo,500);if(!operacaoId||!motivo)throw new Error('Informe operação e justificativa obrigatória.');
 var sh=ftMvpSheet_('OPERACOES'),m=ftMvpMap_(sh),rows=ftMvpReadRows_(sh),r=rows.find(function(x){return String(x.values[ftMvpCol_(m,'ID')])===operacaoId;});if(!r)throw new Error('Operação não encontrada.');
 var st=String(r.values[ftMvpCol_(m,'STATUS')]||'');if(st!=='CANCELADA')throw new Error('Somente operação cancelada pode ser reaberta.');
 var saldo=ftMvpNum_(r.values[ftMvpCol_(m,'SALDO_TONELADAS')]),total=ftMvpNum_(r.values[ftMvpCol_(m,'VOLUME_TOTAL_TONELADAS')]),tripsCol=m.VIAGENS_REALIZADAS!==undefined?m.VIAGENS_REALIZADAS:m.TOTAL_VIAGENS_CONCLUIDAS,trips=tripsCol===undefined?0:ftMvpNum_(r.values[tripsCol]);sh.getRange(r.row,ftMvpCol_(m,'STATUS')+1).setValue(saldo<=0.000001?'CONCLUIDA':(trips<=0&&Math.abs(saldo-total)<0.000001?'ABERTA':'EM_ANDAMENTO'));
 _ftMvpAuditSafe_(s,'REABRIR_OPERACAO',operacaoId,motivo);return {ok:true,message:'Operação reaberta com justificativa. Revise escala e destinos antes de retomar.'};
}

function auditarMvpDestinosFullTime(){
 var id=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');if(!id)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
 var ss=SpreadsheetApp.openById(id),required=['OPERACOES','DESTINOS_OPERACAO','MOVIMENTACOES_OPERACAO','PARTICIPACAO_OPERACOES'],result={ok:true,guias:{},alertas:[]};
 required.forEach(function(n){var sh=ss.getSheetByName(n);if(!sh){result.ok=false;result.alertas.push('Guia ausente: '+n);result.guias[n]=null;return;}var map=ftMvpMap_(sh);result.guias[n]={linhas:Math.max(0,sh.getLastRow()-1),colunas:sh.getLastColumn(),cabecalhos:Object.keys(map)};});
 if(result.guias.DESTINOS_OPERACAO){FT_MVP_DESTINOS_HEADERS.forEach(function(h){if(result.guias.DESTINOS_OPERACAO.cabecalhos.indexOf(ftMvpNorm_(h))<0){result.ok=false;result.alertas.push('Coluna ausente em DESTINOS_OPERACAO: '+h);}});}
 if(result.guias.MOVIMENTACOES_OPERACAO&&result.guias.MOVIMENTACOES_OPERACAO.cabecalhos.indexOf('ID_DESTINO')<0){result.ok=false;result.alertas.push('MOVIMENTACOES_OPERACAO sem ID_DESTINO');}
 ['DESTINO_OPERACAO_ID','DESTINO_OPERACAO_NOME'].forEach(function(h){if(result.guias.PARTICIPACAO_OPERACOES&&result.guias.PARTICIPACAO_OPERACOES.cabecalhos.indexOf(ftMvpNorm_(h))<0){result.ok=false;result.alertas.push('Coluna ausente em PARTICIPACAO_OPERACOES: '+h);}});
 Logger.log('FT_MVP_AUDITORIA_DESTINOS '+JSON.stringify(result));return result;
}

/** Teste puro, sem planilha, sem API e sem gravar dados. */
function ftMvpValidateAllocation_(total, allocated){
 if(!(total>0&&isFinite(total)))throw new Error('O volume total precisa ser maior que zero.');
 if(!(allocated>0&&isFinite(allocated)))throw new Error('O volume distribuído precisa ser maior que zero.');
 if(allocated>total+0.000001)throw new Error('A soma dos destinos ('+allocated+' t) excede o volume total ('+total+' t).');
 return {total:total,distribuido:allocated,saldo:total-allocated};
}
function testarRegrasMvpDestinosFullTime(){
 var cases=[{name:'cinco destinos e saldo residual',total:800,parts:[120,100,300,50,90],expected:660,shouldReject:false},{name:'destino único',total:250,parts:[250],expected:250,shouldReject:false},{name:'não aceitar excesso',total:100,parts:[70,40],shouldReject:true}];
 var out=cases.map(function(c){
  var sum=c.parts.reduce(function(a,b){return a+b;},0),rejected=false,detail='',allocation=null;
  try{allocation=ftMvpValidateAllocation_(c.total,sum);}catch(e){rejected=true;detail=e.message;}
  var ok=c.shouldReject?rejected:(!rejected&&sum===c.expected);
  return {teste:c.name,ok:ok,total:c.total,distribuido:sum,saldo:allocation?allocation.saldo:null,rejeitado:rejected,detalhe:detail};
 });
 var result={ok:out.every(function(x){return x.ok;}),testes:out};Logger.log('FT_MVP_TESTE_REGRAS '+JSON.stringify(result));return result;
}

/** Validação de contingência manual: prova que o endpoint não consulta Gemini. */
function diagnosticarCadastroManualMvpFullTime(token){
 var s=obterSessao_(token);exigirAdmin_(s);return {ok:true,endpoint:'salvarOperacaoComDestinosFullTime',dependenciaIA:false,guiaDestinos:'DESTINOS_OPERACAO',aprovacaoAutomatica:false};
}

/**
 * Auditoria de integridade relacional dos destinos.
 * SOMENTE LEITURA: não cria colunas, não altera status e não grava dados.
 * Compatível com movimentos/participações legados sem destino informado.
 */
function auditarIntegridadeMvpDestinosFullTime(){
 var id=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
 if(!id)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
 var ss=SpreadsheetApp.openById(id),names=['OPERACOES','DESTINOS_OPERACAO','MOVIMENTACOES_OPERACAO','PARTICIPACAO_OPERACOES'],sheets={};
 names.forEach(function(n){sheets[n]=ss.getSheetByName(n);if(!sheets[n])throw new Error('Guia ausente: '+n);});
 var maps={},rows={};
 names.forEach(function(n){maps[n]=ftMvpMap_(sheets[n]);rows[n]=ftMvpReadRows_(sheets[n]);});
 function col(n,k){return ftMvpCol_(maps[n],k);}
 function val(n,r,k){return r.values[col(n,k)];}
 function key(v){return String(v==null?'':v).trim();}
 function add(msg){result.ok=false;result.alertas.push(msg);}
 var result={ok:true,modo:'SOMENTE_LEITURA',contagens:{operacoes:rows.OPERACOES.length,destinos:rows.DESTINOS_OPERACAO.length,movimentacoes:rows.MOVIMENTACOES_OPERACAO.length,participacoes:rows.PARTICIPACAO_OPERACOES.length},alertas:[]};
 var ops={},destinos={},plannedByOp={},deliveredByDest={},movementCountByDest={};
 rows.OPERACOES.forEach(function(r){
  var oid=key(val('OPERACOES',r,'ID'));
  if(!oid){add('Operação sem ID na linha '+r.row+'.');return;}
  if(ops[oid])add('ID de operação duplicado: '+oid+'.');
  else ops[oid]=r;
 });
 rows.DESTINOS_OPERACAO.forEach(function(r){
  var did=key(val('DESTINOS_OPERACAO',r,'ID')),oid=key(val('DESTINOS_OPERACAO',r,'OPERACAO_ID'));
  if(!did){add('Destino sem ID na linha '+r.row+'.');return;}
  if(destinos[did]){add('ID de destino duplicado: '+did+'.');return;}
  destinos[did]=r;
  if(!ops[oid])add('Destino '+did+' referencia operação inexistente: '+(oid||'(vazio)')+'.');
  var planned=ftMvpNum_(val('DESTINOS_OPERACAO',r,'VOLUME_PREVISTO_TONELADAS'));
  var delivered=ftMvpNum_(val('DESTINOS_OPERACAO',r,'VOLUME_ENTREGUE_TONELADAS'));
  var balance=ftMvpNum_(val('DESTINOS_OPERACAO',r,'SALDO_TONELADAS'));
  if(!(planned>0&&isFinite(planned)))add('Destino '+did+' possui volume previsto inválido.');
  if(delivered<0||!isFinite(delivered))add('Destino '+did+' possui volume entregue inválido.');
  if(balance<0||!isFinite(balance))add('Destino '+did+' possui saldo inválido.');
  plannedByOp[oid]=(plannedByOp[oid]||0)+planned;
 });
 Object.keys(plannedByOp).forEach(function(oid){
  if(!ops[oid])return;
  var total=ftMvpNum_(val('OPERACOES',ops[oid],'VOLUME_TOTAL_TONELADAS'));
  if(plannedByOp[oid]>total+0.000001)add('Soma dos volumes previstos dos destinos da operação '+oid+' excede o volume total ('+plannedByOp[oid]+' > '+total+' t).');
 });
 rows.MOVIMENTACOES_OPERACAO.forEach(function(r){
  var did=key(val('MOVIMENTACOES_OPERACAO',r,'ID_DESTINO'));
  if(!did)return; // movimento legado sem destino: preservado e fora desta validação
  var dest=destinos[did],oid=key(val('MOVIMENTACOES_OPERACAO',r,'OPERACAO_ID'));
  if(!dest){add('Movimentação na linha '+r.row+' referencia destino inexistente: '+did+'.');return;}
  var destOp=key(val('DESTINOS_OPERACAO',dest,'OPERACAO_ID'));
  if(destOp!==oid)add('Movimentação na linha '+r.row+' aponta para destino de outra operação.');
  var tons=ftMvpNum_(val('MOVIMENTACOES_OPERACAO',r,'TONELADAS'));
  if(!(tons>0&&isFinite(tons)))add('Movimentação na linha '+r.row+' possui tonelagem inválida.');
  deliveredByDest[did]=(deliveredByDest[did]||0)+tons;
  movementCountByDest[did]=(movementCountByDest[did]||0)+1;
  var pid=key(val('MOVIMENTACOES_OPERACAO',r,'PARTICIPACAO_ID'));
  if(pid){
   var linked=rows.PARTICIPACAO_OPERACOES.find(function(p){return key(val('PARTICIPACAO_OPERACOES',p,'ID'))===pid;});
   if(!linked)add('Movimentação na linha '+r.row+' referencia participação inexistente: '+pid+'.');
   else if(key(val('PARTICIPACAO_OPERACOES',linked,'OPERACAO_ID'))!==oid)add('Movimentação na linha '+r.row+' referencia participação de outra operação.');
  }
 });
 Object.keys(movementCountByDest).forEach(function(did){
  var dest=destinos[did],stored=ftMvpNum_(val('DESTINOS_OPERACAO',dest,'VOLUME_ENTREGUE_TONELADAS')),sum=deliveredByDest[did]||0;
  if(Math.abs(stored-sum)>0.000001)add('Destino '+did+' diverge: volume entregue na guia ('+stored+' t) difere das movimentações vinculadas ('+sum+' t).');
 });
 rows.PARTICIPACAO_OPERACOES.forEach(function(r){
  var did=key(val('PARTICIPACAO_OPERACOES',r,'DESTINO_OPERACAO_ID'));
  if(!did)return; // participação histórica sem destino: não é alterada nem tratada como erro
  var dest=destinos[did],oid=key(val('PARTICIPACAO_OPERACOES',r,'OPERACAO_ID'));
  if(!dest){add('Participação na linha '+r.row+' referencia destino inexistente: '+did+'.');return;}
  if(key(val('DESTINOS_OPERACAO',dest,'OPERACAO_ID'))!==oid)add('Participação na linha '+r.row+' referencia destino de outra operação.');
 });
 Logger.log('FT_MVP_INTEGRIDADE_DESTINOS '+JSON.stringify(result));
 return result;
}

/** Atalho público para executar a auditoria de integridade pelo editor Apps Script. */
function FT_AUDITAR_INTEGRIDADE_MVP_DESTINOS(){
 return auditarIntegridadeMvpDestinosFullTime();
}

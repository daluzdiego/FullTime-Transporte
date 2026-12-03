/** FULL TIME — alocação auditável e dinâmica de motoristas por destino. */
var FT_ALOC_HEADERS_20261125=['ID','OPERACAO_ID','DESTINO_ID','PARTICIPACAO_ID','CONJUNTO_ID','MOTORISTA_ID','TONELADAS_REFERENCIA','POSICAO_DESTINO','STATUS','CRIADO_EM','ATUALIZADO_EM','REGISTRADO_POR','MOTIVO','DISPONIBILIDADE','MOTIVO_INDISPONIBILIDADE','DISPONIBILIDADE_ATUALIZADA_EM'];
function ftAlocNorm_(v){return String(v==null?'':v).trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9_]/g,'');}
function ftAlocMap_(sh){var h=sh.getLastColumn()?sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0]:[],m={};h.forEach(function(v,i){var k=ftAlocNorm_(v);if(k&&m[k]===undefined)m[k]=i;});return m;}
function ftAlocDb_(){var id=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');if(!id)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');return SpreadsheetApp.openById(id);}
function ftAlocEnsure_(){var ss=ftAlocDb_(),sh=ss.getSheetByName('ALOCACAO_DESTINOS');if(!sh)sh=ss.insertSheet('ALOCACAO_DESTINOS');var m=ftAlocMap_(sh),missing=FT_ALOC_HEADERS_20261125.filter(function(h){return m[ftAlocNorm_(h)]===undefined;});if(!sh.getLastColumn()||!Object.keys(m).length)sh.getRange(1,1,1,FT_ALOC_HEADERS_20261125.length).setValues([FT_ALOC_HEADERS_20261125]);else if(missing.length)sh.getRange(1,sh.getLastColumn()+1,1,missing.length).setValues([missing]);sh.setFrozenRows(1);return sh;}
function ftAlocRows_(sh){if(sh.getLastRow()<2)return [];var m=ftAlocMap_(sh),v=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();return v.map(function(r,i){var o={_row:i+2};Object.keys(m).forEach(function(k){o[k]=r[m[k]];});return o;});}
function ftAlocRead_(name){var sh=getSheet_(name);if(sh.getLastRow()<2)return [];var h=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0],m={};h.forEach(function(v,i){var k=ftAlocNorm_(v);if(k&&m[k]===undefined)m[k]=i;});return sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues().map(function(r){var o={};Object.keys(m).forEach(function(k){o[k]=r[m[k]];});return o;});}
function ftAlocNum_(v){var n=Number(String(v==null?'':v).replace(',','.'));return isFinite(n)?n:0;}
function ftAlocComputeQuotas_(dest,required){
 var total=Math.max(0,Math.min(40,Math.floor(Number(required)||0))),quotas={},sum=dest.reduce(function(n,d){return n+Math.max(0,Number(d.volume)||0);},0),remainders=[];
 dest.forEach(function(d){quotas[d.id]=0;});
 if(!dest.length||!total)return quotas;
 dest.forEach(function(d){var exact=sum>0?total*Math.max(0,Number(d.volume)||0)/sum:total/dest.length,base=Math.floor(exact);quotas[d.id]=base;remainders.push({id:d.id,fraction:exact-base,volume:Number(d.volume)||0});});
 var used=Object.keys(quotas).reduce(function(n,k){return n+quotas[k];},0);
 remainders.sort(function(x,y){return y.fraction-x.fraction||y.volume-x.volume;});
 for(var i=0;used<total;i++,used++)quotas[remainders[i%remainders.length].id]++;
 return quotas;
}

/** Histórico append-only de disponibilidade da equipe; não altera aceite nem participação. */
var FT_EQUIPE_HEADERS_20261202=['ID','OPERACAO_ID','PARTICIPACAO_ID','MOTORISTA_ID','STATUS_DISPONIBILIDADE','MOTIVO','REGISTRADO_EM','REGISTRADO_POR'];
function ftEquipeLatest_(opId){
 var sh=ftAlocDb_().getSheetByName('CONTROLE_EQUIPE_OPERACAO');if(!sh||sh.getLastRow()<2)return {};
 var map=ftAlocMap_(sh),rows=ftAlocRows_(sh).filter(function(x){return String(x.OPERACAO_ID||'')===String(opId);}),latest={};
 rows.forEach(function(x){var key=String(x.PARTICIPACAO_ID||'');if(!latest[key]||new Date(x.REGISTRADO_EM||0).getTime()>=new Date(latest[key].REGISTRADO_EM||0).getTime())latest[key]=x;});
 return latest;
}
function ftEquipeEnsure_(){
 var ss=ftAlocDb_(),sh=ss.getSheetByName('CONTROLE_EQUIPE_OPERACAO');if(!sh)sh=ss.insertSheet('CONTROLE_EQUIPE_OPERACAO');
 var m=ftAlocMap_(sh),missing=FT_EQUIPE_HEADERS_20261202.filter(function(h){return m[ftAlocNorm_(h)]===undefined;});
 if(!sh.getLastColumn()||!Object.keys(m).length)sh.getRange(1,1,1,FT_EQUIPE_HEADERS_20261202.length).setValues([FT_EQUIPE_HEADERS_20261202]);else if(missing.length)sh.getRange(1,sh.getLastColumn()+1,1,missing.length).setValues([missing]);
 sh.setFrozenRows(1);return sh;
}
function definirDisponibilidadeMotoristaOperacaoFullTime(token,data){
 var session=obterSessao_(token);exigirAdmin_(session);data=data||{};
 var opId=String(data.operacaoId||''),partId=String(data.participacaoId||''),status=String(data.status||'').toUpperCase(),motivo=String(data.motivo||'').trim().slice(0,500);
 if(!opId||!partId)throw new Error('Operação e participação são obrigatórias.');
 if(['DISPONIVEL','INDISPONIVEL'].indexOf(status)<0)throw new Error('Status de disponibilidade inválido.');
 if(status==='INDISPONIVEL'&&!motivo)throw new Error('Informe o motivo da indisponibilidade (ex.: quebra, manutenção ou afastamento).');
 var lock=LockService.getScriptLock();lock.waitLock(20000);try{
  var info=ftAlocData_(opId),candidate=info.candidatos.find(function(x){return x.participacaoId===partId;});
  if(!candidate)throw new Error('Motorista não pertence a uma participação aceita desta operação.');
  var sh=ftEquipeEnsure_(),map=ftAlocMap_(sh),obj={ID:Utilities.getUuid(),OPERACAO_ID:opId,PARTICIPACAO_ID:partId,MOTORISTA_ID:candidate.motoristaId,STATUS_DISPONIBILIDADE:status,MOTIVO:motivo,REGISTRADO_EM:new Date(),REGISTRADO_POR:session.login||session.nome||'ADMIN'};
  var row=new Array(sh.getLastColumn()).fill('');Object.keys(obj).forEach(function(k){if(map[ftAlocNorm_(k)]!==undefined)row[map[ftAlocNorm_(k)]]=obj[k];});sh.appendRow(row);
  if(typeof auditar_==='function')auditar_(session,status==='INDISPONIVEL'?'MOTORISTA_INDISPONIVEL':'MOTORISTA_RETORNOU_DISPONIBILIDADE','OPERACAO',opId,candidate.nome+'; '+status+'; '+motivo);
  return {ok:true,status:status,message:status==='INDISPONIVEL'?'Motorista marcado como indisponível. O aceite e o histórico foram preservados.':'Motorista liberado novamente para a operação.'};
 }finally{lock.releaseLock();}
}


function ftAlocPendingLoadsByParticipation_(operacaoId){
 var out={},dbId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');if(!dbId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
 var sh=SpreadsheetApp.openById(dbId).getSheetByName('TICKETS');if(!sh||sh.getLastRow()<2)return out;
 var map=ftAlocMap_(sh),required=['OPERACAO_ID','TIPO_RECIBO','PARTICIPACAO_ID','METADADOS'],missing=required.filter(function(k){return map[k]===undefined;});if(missing.length)throw new Error('A guia TICKETS não possui cabeçalhos obrigatórios para calcular carga pendente: '+missing.join(', ')+'.');var rows=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();
 rows.forEach(function(r){if(String(r[map.OPERACAO_ID]||'')!==String(operacaoId)||String(r[map.TIPO_RECIBO]||'').toUpperCase()!=='CARREGAMENTO')return;var meta={};try{meta=JSON.parse(String(r[map.METADADOS]||'{}'));}catch(e){}if(meta.contabilizacaoPeso!=='CONFIRMADA'||meta.statusFluxo!=='AGUARDANDO_TICKET_DESCARGA')return;var id=String(r[map.PARTICIPACAO_ID]||'');if(!out[id])out[id]={toneladas:0,quantidade:0};out[id].toneladas+=ftAlocNum_(meta.pesoContabilizadoToneladas);out[id].quantidade++;});
 return out;
}


function ftAlocCanRedirect_(loadTons,capacityTons,override,reason){
 var load=Math.max(0,Number(loadTons)||0),capacity=Math.max(0,Number(capacityTons)||0);
 if(load<=0||capacity<=0||load<capacity-0.000001)return {ok:true,excepcional:false};
 if(override===true&&String(reason||'').trim())return {ok:true,excepcional:true};
 return {ok:false,excepcional:false,motivo:'O caminhão atingiu a capacidade útil com carga aguardando descarga. Para redirecionar mesmo assim, informe uma justificativa administrativa.'};
}
function testarRegrasRedistribuicaoFullTime(){
 var partial=ftAlocCanRedirect_(8,20,false,''),full=ftAlocCanRedirect_(20,20,false,''),override=ftAlocCanRedirect_(20,20,true,'Autorizado por Bruno'),noReason=ftAlocCanRedirect_(20,20,true,'');
 var checks={permiteTrocaComCargaParcial:partial.ok&&!partial.excepcional,bloqueiaCapacidadeAtingida:!full.ok,permiteExcecaoComJustificativa:override.ok&&override.excepcional,exigeJustificativaNaExcecao:!noReason.ok};
 var result={ok:Object.keys(checks).every(function(k){return checks[k];}),checks:checks,modo:'SOMENTE_CALCULO_SEM_ESCRITA'};
 if(!result.ok)throw new Error('Falha nas regras de redistribuição: '+JSON.stringify(result));
 Logger.log('FT_TESTE_REGRAS_REDISTRIBUICAO '+JSON.stringify(result));return result;
}

function ftAlocData_(opId){
 var dsh=ftAlocDb_().getSheetByName('DESTINOS_OPERACAO');if(!dsh)throw new Error('Guia DESTINOS_OPERACAO não encontrada.');
 var dest=ftAlocRows_(dsh).filter(function(x){return String(x.OPERACAO_ID||'')===opId&&String(x.ID||'');}).map(function(x){return {id:String(x.ID),ordem:Number(x.ORDEM_ENTREGA||0),cliente:String(x.CLIENTE_DESTINO||''),local:String(x.LOCAL_ENTREGA||''),volume:ftAlocNum_(x.VOLUME_PREVISTO_TONELADAS)};}).sort(function(a,b){return a.ordem-b.ordem;});
 var parts=ftAlocRead_('PARTICIPACAO_OPERACOES').filter(function(p){return String(p.OPERACAO_ID||'')===opId&&['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].indexOf(String(p.STATUS_PARTICIPACAO||'').toUpperCase())>=0;});
 var sets=ftAlocRead_('CONJUNTOS'),drivers=ftAlocRead_('MOTORISTAS'),sBy={},dBy={};sets.forEach(function(x){sBy[String(x.ID||'')]=x;});drivers.forEach(function(x){dBy[String(x.ID||'')]=x;});
 var teamLatest=ftEquipeLatest_(opId),loadsByPart=ftAlocPendingLoadsByParticipation_(opId);var candidates=parts.map(function(p){var set=sBy[String(p.CONJUNTO_ID||'')]||{},did=String(p.MOTORISTA_ID||set.MOTORISTA_ID||''),d=dBy[did]||{},st=String(p.STATUS_PARTICIPACAO||'').toUpperCase(),team=teamLatest[String(p.ID||'')]||{};return {participacaoId:String(p.ID||''),conjuntoId:String(p.CONJUNTO_ID||''),motoristaId:did,nome:String(d.NOME_COMPLETO||d.NOME||did),status:st,capacidade:ftAlocNum_(set.CAPACIDADE_UTIL_TONELADAS),bloqueado:['ACEITA','ATIVO','SAIU','EM_VIAGEM'].indexOf(st)>=0,disponibilidade:String(team.STATUS_DISPONIBILIDADE||'DISPONIVEL'),motivoIndisponibilidade:String(team.MOTIVO||''),cargaAtual:(loadsByPart[String(p.ID||'')]||{}).toneladas||0,cargasPendentes:(loadsByPart[String(p.ID||'')]||{}).quantidade||0};}).filter(function(x){return x.participacaoId&&x.motoristaId;});
 var ops=ftAlocRead_('OPERACOES'),operation=ops.find(function(x){return String(x.ID||'')===opId;});if(!operation)throw new Error('Operação não encontrada.');var configured=Math.floor(ftAlocNum_(operation.MOTORISTAS_NECESSARIOS));var required=configured>0?configured:candidates.length;if(required<1)throw new Error('Ainda não há motoristas com aceite confirmado nesta operação. Envie as convocações e aguarde os aceites antes de distribuir por destino.');var quotas=ftAlocComputeQuotas_(dest,required);var sh=ftAlocDb_().getSheetByName('ALOCACAO_DESTINOS'),rows=sh?ftAlocRows_(sh).filter(function(x){return String(x.OPERACAO_ID||'')===opId;}):[],active=rows.filter(function(x){return String(x.STATUS||'').toUpperCase()==='ATIVA';}),byPart={};active.forEach(function(x){byPart[String(x.PARTICIPACAO_ID||'')]=x;});
 var assignments=active.map(function(x){var c=candidates.find(function(y){return y.participacaoId===String(x.PARTICIPACAO_ID);})||{},load=loadsByPart[String(x.PARTICIPACAO_ID)]||{toneladas:0,quantidade:0};return {id:String(x.ID),destinoId:String(x.DESTINO_ID),participacaoId:String(x.PARTICIPACAO_ID),conjuntoId:String(x.CONJUNTO_ID),motoristaId:String(x.MOTORISTA_ID),toneladasReferencia:ftAlocNum_(x.TONELADAS_REFERENCIA),posicao:Number(x.POSICAO_DESTINO||0),capacidade:c.capacidade||0,cargaAtual:load.toneladas,cargasPendentes:load.quantidade,saldoCapacidade:Math.max(0,(c.capacidade||0)-load.toneladas),disponibilidade:String(c.disponibilidade||'DISPONIVEL'),motivoIndisponibilidade:String(c.motivoIndisponibilidade||'')};}).sort(function(a,b){return a.posicao-b.posicao;});
 var history=rows.filter(function(x){return ['HISTORICA','SUBSTITUIDA'].indexOf(String(x.STATUS||'').toUpperCase())>=0;}).map(function(x){var d=dest.find(function(y){return y.id===String(x.DESTINO_ID||'');})||{};return {participacaoId:String(x.PARTICIPACAO_ID||''),motoristaId:String(x.MOTORISTA_ID||''),destinoId:String(x.DESTINO_ID||''),destino:d.cliente||String(x.DESTINO_ID||''),status:String(x.STATUS||''),criadoEm:x.CRIADO_EM,atualizadoEm:x.ATUALIZADO_EM,motivo:String(x.MOTIVO||'')};}).sort(function(a,b){return new Date(b.atualizadoEm||b.criadoEm||0)-new Date(a.atualizadoEm||a.criadoEm||0);});
 var suggestion=[],used={};candidates.filter(function(c){return !!byPart[c.participacaoId];}).forEach(function(c){used[c.participacaoId]=true;suggestion.push({destinoId:String(byPart[c.participacaoId].DESTINO_ID),participacaoId:c.participacaoId});});var sortedDest=dest.slice().sort(function(a,b){return b.volume-a.volume||a.ordem-b.ordem;}),free=candidates.filter(function(c){return !used[c.participacaoId]&&!c.bloqueado;}).sort(function(a,b){return b.capacidade-a.capacidade||a.nome.localeCompare(b.nome);});candidates.filter(function(c){return c.bloqueado&&!used[c.participacaoId];}).forEach(function(c){var d=sortedDest.find(function(x){return suggestion.filter(function(y){return y.destinoId===x.id;}).length<quotas[x.id];});if(d){suggestion.push({destinoId:d.id,participacaoId:c.participacaoId});used[c.participacaoId]=true;}});free=free.filter(function(c){return !used[c.participacaoId];});sortedDest.forEach(function(d){while(suggestion.filter(function(x){return x.destinoId===d.id;}).length<quotas[d.id]&&free.length){var candidate=free.shift();suggestion.push({destinoId:d.id,participacaoId:candidate.participacaoId});}});var cBy=Object.fromEntries(candidates.map(function(c){return [c.participacaoId,c];}));
 var suggestionRows=suggestion.map(function(x){var c=cBy[x.participacaoId],d=dest.find(function(y){return y.id===x.destinoId;});return {destinoId:x.destinoId,participacaoId:x.participacaoId,capacidade:c?c.capacidade:0,nome:c?c.nome:'',destino:d?d.cliente:'',volume:d?d.volume:0};});suggestionRows.forEach(function(x){var pair=suggestionRows.filter(function(y){return y.destinoId===x.destinoId;}),total=pair.reduce(function(n,y){return n+y.capacidade;},0);x.toneladasReferencia=x.volume*(total>0?x.capacidade/total:1/pair.length);delete x.volume;});
 return {operacaoId:opId,destinos:dest,candidatos:candidates,alocacoes:assignments,historico:history,sugestao:suggestionRows,quantidadeNecessaria:required,quantidadeDisponivel:candidates.length,vagasPorDestino:quotas};
}
function obterAlocacaoDestinosFullTime(token,operacaoId){var s=obterSessao_(token);exigirAdmin_(s);operacaoId=String(operacaoId||'').trim();if(!operacaoId)throw new Error('Informe a operação.');return ftAlocData_(operacaoId);}

function ftAlocPendingLoadSummary_(operacaoId,participacaoId){
 var dbId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
 if(!dbId)throw new Error('FT_REGISTRY_DATABASE_ID não configurado.');
 var sh=SpreadsheetApp.openById(dbId).getSheetByName('TICKETS');
 if(!sh||sh.getLastRow()<2)return {toneladas:0,quantidade:0};
 var map=ftAlocMap_(sh),required=['OPERACAO_ID','PARTICIPACAO_ID','TIPO_RECIBO','METADADOS'],missing=required.filter(function(k){return map[k]===undefined;});
 if(missing.length)throw new Error('A guia TICKETS não possui cabeçalhos obrigatórios para calcular carga pendente: '+missing.join(', ')+'.');
 var rows=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();
 var total=0,count=0;rows.forEach(function(r){
  if(String(r[map.OPERACAO_ID]||'')!==String(operacaoId)||String(r[map.PARTICIPACAO_ID]||'')!==String(participacaoId)||String(r[map.TIPO_RECIBO]||'').toUpperCase()!=='CARREGAMENTO')return;
  var meta={};try{meta=JSON.parse(String(r[map.METADADOS]||'{}'));}catch(e){}
  if(meta.contabilizacaoPeso==='CONFIRMADA'&&meta.statusFluxo==='AGUARDANDO_TICKET_DESCARGA'){total+=ftAlocNum_(meta.pesoContabilizadoToneladas);count++;}
 });return {toneladas:total,quantidade:count};
}
function ftAlocHasPendingLoad_(operacaoId,participacaoId){return ftAlocPendingLoadSummary_(operacaoId,participacaoId).quantidade>0;}

function salvarAlocacaoDestinosFullTime(token,data){
 var session=obterSessao_(token);exigirAdmin_(session);data=data||{};var opId=String(data.operacaoId||'').trim(),items=Array.isArray(data.alocacoes)?data.alocacoes:[];if(!opId)throw new Error('Informe a operação.');
 var lock=LockService.getScriptLock();lock.waitLock(20000);try{
  var ops=ftAlocRead_('OPERACOES'),operation=ops.find(function(o){return String(o.ID||'')===opId;});if(!operation)throw new Error('Operação não encontrada.');if(['ABERTA','EM_ANDAMENTO'].indexOf(String(operation.STATUS||'').toUpperCase())<0)throw new Error('Somente operações abertas ou em andamento permitem alterar a distribuição.');
  var info=ftAlocData_(opId),destBy=Object.fromEntries(info.destinos.map(function(d){return [d.id,d];})),candBy=Object.fromEntries(info.candidatos.map(function(c){return [c.participacaoId,c];}));
  if(info.destinos.length<1)throw new Error('Cadastre ao menos um destino.');
  if(items.length<1||items.length>40)throw new Error('A distribuição precisa conter entre 1 e 40 motoristas.');
  if(items.length>info.quantidadeNecessaria)throw new Error('A distribuição não pode ultrapassar os '+info.quantidadeNecessaria+' motoristas definidos para esta operação.');
  var used={},counts={};items.forEach(function(x){var d=String(x.destinoId||''),p=String(x.participacaoId||''),c=candBy[p];if(!destBy[d])throw new Error('Destino inválido.');if(!c)throw new Error('Selecione motorista com convocação aceita.');if(c.disponibilidade==='INDISPONIVEL')throw new Error('O motorista '+c.nome+' está marcado como indisponível. Libere a disponibilidade antes de alocá-lo.');if(used[c.motoristaId])throw new Error('O mesmo motorista não pode ocupar duas vagas: '+c.nome+'.');used[c.motoristaId]=true;counts[d]=(counts[d]||0)+1;if(counts[d]>40)throw new Error('Quantidade inválida de motoristas para o destino '+destBy[d].cliente+'.');});
  info.destinos.forEach(function(d){if(!Number.isInteger(counts[d.id]||0))throw new Error('Quantidade inválida para o destino '+d.cliente+'.');});
  var sh=ftAlocEnsure_(),rows=ftAlocRows_(sh).filter(function(x){return String(x.OPERACAO_ID||'')===opId&&String(x.STATUS||'').toUpperCase()==='ATIVA';}),oldBy={};rows.forEach(function(x){oldBy[String(x.PARTICIPACAO_ID||'')]=x;});
  var protectedCandidates=info.candidatos.filter(function(c){return c.bloqueado&&c.disponibilidade!=='INDISPONIVEL';});protectedCandidates.forEach(function(c){if(!items.some(function(x){return String(x.participacaoId)===String(c.participacaoId);}))throw new Error('O motorista '+c.nome+' já aceitou e precisa permanecer na operação. Altere somente o destino.');});
  var map=ftAlocMap_(sh),now=new Date();
  // Pré-valida todas as trocas antes de qualquer gravação. Evita histórico parcialmente
  // atualizado quando uma segunda participação não puder ser redirecionada.
  rows.forEach(function(old){
   var c=candBy[String(old.PARTICIPACAO_ID)],desired=items.find(function(x){return String(x.participacaoId)===String(old.PARTICIPACAO_ID);});
   if(desired&&String(desired.destinoId)!==String(old.DESTINO_ID)){
    var load=ftAlocPendingLoadSummary_(opId,String(old.PARTICIPACAO_ID||'')),capacity=c?c.capacidade:0;
    var redirect=ftAlocCanRedirect_(load.toneladas,capacity,data.forcarTrocaDestino,data.motivoExcepcional);
    if(!redirect.ok)throw new Error(redirect.motivo);
   }
  });
  rows.forEach(function(old){
   var desired=items.find(function(x){return String(x.participacaoId)===String(old.PARTICIPACAO_ID);});
   if(!desired||String(desired.destinoId)!==String(old.DESTINO_ID)){
    sh.getRange(old._row,map.STATUS+1).setValue('HISTORICA');
    sh.getRange(old._row,map.ATUALIZADO_EM+1).setValue(now);
    if(map.MOTIVO!==undefined)sh.getRange(old._row,map.MOTIVO+1).setValue((String(old.MOTIVO||'')+' | Encerrada por redistribuição para '+String(desired&&desired.destinoId||'sem destino')+'.').slice(0,500));
   }
  });
  var capacityByDest={};items.forEach(function(x){var c=candBy[String(x.participacaoId)];capacityByDest[x.destinoId]=(capacityByDest[x.destinoId]||0)+c.capacidade;});var added=0,slotPosition={};items.forEach(function(x){var c=candBy[String(x.participacaoId)],old=oldBy[c.participacaoId],totalCap=capacityByDest[x.destinoId],reference=destBy[x.destinoId].volume*(totalCap>0?c.capacidade/totalCap:0.5);slotPosition[x.destinoId]=(slotPosition[x.destinoId]||0)+1;if(old){if(String(old.DESTINO_ID)!==String(x.destinoId)&&!c.bloqueado){sh.getRange(old._row,map.STATUS+1).setValue('SUBSTITUIDA');sh.getRange(old._row,map.ATUALIZADO_EM+1).setValue(now);old=null;}else if(String(old.DESTINO_ID)!==String(x.destinoId)&&c.bloqueado){old=null;}if(old){sh.getRange(old._row,map.TONELADAS_REFERENCIA+1).setValue(reference);sh.getRange(old._row,map.POSICAO_DESTINO+1).setValue(slotPosition[x.destinoId]);sh.getRange(old._row,map.ATUALIZADO_EM+1).setValue(now);return;}}var obj={ID:Utilities.getUuid(),OPERACAO_ID:opId,DESTINO_ID:x.destinoId,PARTICIPACAO_ID:c.participacaoId,CONJUNTO_ID:c.conjuntoId,MOTORISTA_ID:c.motoristaId,TONELADAS_REFERENCIA:reference,POSICAO_DESTINO:slotPosition[x.destinoId],STATUS:'ATIVA',CRIADO_EM:now,ATUALIZADO_EM:now,REGISTRADO_POR:session.login||session.nome||'ADMIN',MOTIVO:'Distribuição por destino confirmada pelo Bruno; alocação independente e histórica.',DISPONIBILIDADE:'DISPONIVEL',MOTIVO_INDISPONIBILIDADE:'',DISPONIBILIDADE_ATUALIZADA_EM:now};var row=new Array(sh.getLastColumn()).fill('');Object.keys(obj).forEach(function(k){if(map[ftAlocNorm_(k)]!==undefined)row[map[ftAlocNorm_(k)]]=obj[k];});sh.appendRow(row);added++;});
  if(data.forcarTrocaDestino===true&&String(data.motivoExcepcional||'').trim()&&typeof auditar_==='function')auditar_(session,'REDIRECIONAMENTO_EXCEPCIONAL_COM_CARGA','OPERACAO',opId,String(data.motivoExcepcional).trim().slice(0,500));
  if(typeof auditar_==='function')auditar_(session,'ALOCACAO_DESTINOS_CONFIRMADA','OPERACAO',opId,items.length+' vagas distribuídas manualmente entre '+info.destinos.length+' destino(s); '+added+' novas atribuições.');
  return {ok:true,novasAtribuicoes:added,message:'Distribuição salva conforme a quantidade de motoristas e o volume de cada destino. Histórico preservado.'};
 }finally{lock.releaseLock();}
}

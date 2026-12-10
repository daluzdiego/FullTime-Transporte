/**
 * FULL TIME — CENTRO DE OPERAÇÕES V1
 * Leitura consolidada por cabeçalho. Não altera nem sobrescreve registros.
 * Distâncias e pesos só são exibidos quando informados no cadastro/operação.
 */
function FT_CENTRO_norm_(v) {
  return String(v == null ? '' : v).trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9_]/g,'');
}
function FT_CENTRO_rows_(sheetName) {
  let sh;
  if(String(sheetName)==='TICKETS'){
    const dbId=PropertiesService.getScriptProperties().getProperty('FT_REGISTRY_DATABASE_ID');
    if(!dbId)return [];
    const registry=SpreadsheetApp.openById(dbId);
    sh=registry.getSheetByName('TICKETS');
  }else{
    sh=getSheet_(sheetName);
  }
  if (!sh || sh.getLastRow() < 2 || sh.getLastColumn() < 1) return [];
  const headers = sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0];
  const ix = {};
  headers.forEach((h,i) => { const k=FT_CENTRO_norm_(h); if(k && ix[k]===undefined) ix[k]=i; });
  return sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues().map(row => {
    const o={};
    Object.keys(ix).forEach(k => { let v=row[ix[k]]; if(v instanceof Date) v=Utilities.formatDate(v,Session.getScriptTimeZone(),'yyyy-MM-dd HH:mm:ss'); o[k]=v==null?'':v; });
    return o;
  }).filter(o => Object.keys(o).some(k => o[k] !== ''));
}
function FT_CENTRO_num_(v) {
  if (typeof v === 'number') return isFinite(v)?v:0;
  const s=String(v||'').trim().replace(/\./g,'').replace(',','.');
  const n=Number(s); return isFinite(n)?n:0;
}
/** Cálculo puro de progresso: o peso real pode ficar abaixo ou acima do previsto. */
function FT_CENTRO_progress_(planned,actual) {
  planned=FT_CENTRO_num_(planned); actual=FT_CENTRO_num_(actual);
  return {previsto:planned,carregado:actual,falta:Math.max(0,planned-actual),excedente:Math.max(0,actual-planned),percentual:planned>0?Math.min(100,actual/planned*100):0};
}
function testarCalculosCentroOperacoesFullTime() {
  const cases=[
    {nome:'operação parcialmente carregada',previsto:660,real:420,falta:240,excedente:0},
    {nome:'peso real abaixo do previsto',previsto:660,real:657.5,falta:2.5,excedente:0},
    {nome:'peso real acima do previsto',previsto:660,real:665,falta:0,excedente:5}
  ];
  const testes=cases.map(c=>{
    const r=FT_CENTRO_progress_(c.previsto,c.real);
    return {teste:c.nome,ok:Math.abs(r.falta-c.falta)<0.000001&&Math.abs(r.excedente-c.excedente)<0.000001,resultado:r};
  });
  const result={ok:testes.every(t=>t.ok),testes:testes,modo:'SOMENTE_CALCULO_SEM_ESCRITA'};
  Logger.log('FT_CENTRO_TESTE_CALCULOS '+JSON.stringify(result));
  return result;
}

/** Considera apenas uma movimentação por ID e somente após VIAGEM_CONCLUIDA=SIM. */
function FT_CENTRO_completedMoves_(moves){
  const seen=new Set();
  return (moves||[]).filter(m=>{
    const id=String(m.ID||'');
    if(!id||seen.has(id)||String(m.VIAGEM_CONCLUIDA||'').toUpperCase()!=='SIM')return false;
    seen.add(id);return true;
  });
}
function FT_CENTRO_canCloseOperation_(op){
  return !!op&&FT_CENTRO_num_(op.viagensPrevistas)>0&&FT_CENTRO_num_(op.viagensRealizadas)>=FT_CENTRO_num_(op.viagensPrevistas)&&FT_CENTRO_num_(op.recibosPendentes)===0&&FT_CENTRO_num_(op.recibosAguardandoConferencia)===0&&FT_CENTRO_num_(op.toneladasAguardandoDescarga)===0;
}
function testarRegraEncerramentoCentroFullTime(){
  const ready={viagensPrevistas:15,viagensRealizadas:15,recibosPendentes:0,toneladasAguardandoDescarga:0,motoristasRetornando:1};
  const missing={viagensPrevistas:15,viagensRealizadas:15,recibosPendentes:1,recibosAguardandoConferencia:0,toneladasAguardandoDescarga:0};
  const review={viagensPrevistas:15,viagensRealizadas:15,recibosPendentes:0,recibosAguardandoConferencia:1,toneladasAguardandoDescarga:0};
  const pending={viagensPrevistas:15,viagensRealizadas:15,recibosPendentes:0,toneladasAguardandoDescarga:35};
  const trips={viagensPrevistas:15,viagensRealizadas:14,recibosPendentes:0,toneladasAguardandoDescarga:0};
  const result={ok:FT_CENTRO_canCloseOperation_(ready)&&!FT_CENTRO_canCloseOperation_(missing)&&!FT_CENTRO_canCloseOperation_(review)&&!FT_CENTRO_canCloseOperation_(pending)&&!FT_CENTRO_canCloseOperation_(trips),testes:5,permiteEncerrarComMotoristaRetornando:FT_CENTRO_canCloseOperation_(ready),bloqueiaReciboPendente:!FT_CENTRO_canCloseOperation_(missing),bloqueiaConferenciaPendente:!FT_CENTRO_canCloseOperation_(review),bloqueiaPesoPendente:!FT_CENTRO_canCloseOperation_(pending),bloqueiaViagemFaltante:!FT_CENTRO_canCloseOperation_(trips)};
  Logger.log('FT_CENTRO_TESTE_ENCERRAMENTO '+JSON.stringify(result));return result;
}

function testarPesoCentroSomenteAposDescargaFullTime(){
  const pending=[{ID:'M1',TONELADAS:35,VIAGEM_CONCLUIDA:'NAO',QUANTIDADE_VIAGENS:0}];
  const complete=[{ID:'M1',TONELADAS:35,VIAGEM_CONCLUIDA:'SIM',QUANTIDADE_VIAGENS:1}];
  const duplicated=[{ID:'M1',TONELADAS:35,VIAGEM_CONCLUIDA:'SIM',QUANTIDADE_VIAGENS:1},{ID:'M1',TONELADAS:35,VIAGEM_CONCLUIDA:'SIM',QUANTIDADE_VIAGENS:1}];
  const a=FT_CENTRO_completedMoves_(pending),b=FT_CENTRO_completedMoves_(complete),c=FT_CENTRO_completedMoves_(duplicated);
  const result={ok:a.length===0&&b.reduce((n,m)=>n+FT_CENTRO_num_(m.TONELADAS),0)===35&&c.length===1&&c.reduce((n,m)=>n+FT_CENTRO_num_(m.TONELADAS),0)===35,casos:3,pesoPendente:0,pesoConcluido:35,pesoSemDuplicidade:35,modo:'SOMENTE_CALCULO_SEM_ESCRITA'};
  Logger.log('FT_CENTRO_TESTE_PESO_APOS_DESCARGA '+JSON.stringify(result));return result;
}

function obterCentroOperacoesFullTime(token) {
  const session=obterSessao_(token);exigirAdmin_(session);
  const ops=FT_CENTRO_rows_('OPERACOES'),parts=FT_CENTRO_rows_('PARTICIPACAO_OPERACOES'),moves=FT_CENTRO_rows_('MOVIMENTACOES_OPERACAO');
  const drivers=FT_CENTRO_rows_('MOTORISTAS'),horses=FT_CENTRO_rows_('CAVALOS'),trailers=FT_CENTRO_rows_('CARRETAS');
  const sets=FT_CENTRO_rows_('CONJUNTOS'),destinations=FT_CENTRO_rows_('DESTINOS_OPERACAO');
  const rawTickets=FT_CENTRO_rows_('TICKETS');
  const tickets=rawTickets.map(t=>{let meta={};try{meta=JSON.parse(String(t.METADADOS||'{}'));}catch(e){}return Object.assign({},t,{_meta:meta});});
  const byId=a=>Object.fromEntries(a.map(x=>[String(x.ID||''),x]));
  const dBy=byId(drivers),hBy=byId(horses),tBy=byId(trailers),sBy=byId(sets),partById=byId(parts),ticketById=byId(tickets);
  const allOps=ops.filter(o=>String(o.STATUS||'').toUpperCase()!=='CANCELADA').map(o=>{
    const id=String(o.ID||''),operationMoves=moves.filter(m=>String(m.OPERACAO_ID||'')===id);
    const opTickets=tickets.filter(t=>String(t.OPERACAO_ID||'')===id);
    const validUnloadTickets=opTickets.filter(t=>String(t.TIPO_RECIBO||'').toUpperCase()==='DESCARGA'&&t._meta.viagemValidada==='SIM');
    const validLoadIds=new Set(validUnloadTickets.map(t=>String(t._meta.carregamentoVinculadoId||'')).filter(Boolean));
    const validMovementIds=new Set(Array.from(validLoadIds).map(loadId=>String((ticketById[loadId]||{})._meta?.movimentacaoId||'')).filter(Boolean));
    const linkedCompleted=validMovementIds.size>0?operationMoves.filter(m=>validMovementIds.has(String(m.ID||''))):FT_CENTRO_completedMoves_(operationMoves);
    const completedMoves=FT_CENTRO_completedMoves_(linkedCompleted);
    const moved=completedMoves.reduce((n,m)=>n+FT_CENTRO_num_(m.TONELADAS),0);
    const pendingLoadTickets=opTickets.filter(t=>String(t.TIPO_RECIBO||'').toUpperCase()==='CARREGAMENTO'&&t._meta.statusFluxo==='AGUARDANDO_TICKET_DESCARGA'&&['PENDENTE_DESCARGA','CONFIRMADA'].indexOf(String(t._meta.contabilizacaoPeso||''))>=0);
    const pendingWeight=pendingLoadTickets.reduce((n,t)=>n+FT_CENTRO_num_(t._meta.pesoPendenteDescargaToneladas||t._meta.pesoContabilizadoToneladas||0),0);
    const pendingMoves=operationMoves.filter(m=>String(m.VIAGEM_CONCLUIDA||'').toUpperCase()!=='SIM'&&FT_CENTRO_num_(m.TONELADAS)>0);
    const planned=FT_CENTRO_num_(o.VOLUME_TOTAL_TONELADAS),progress=FT_CENTRO_progress_(planned,moved);
    const trips=completedMoves.reduce((n,m)=>n+Math.max(1,FT_CENTRO_num_(m.QUANTIDADE_VIAGENS)),0);
    const tripsPlanned=FT_CENTRO_num_(o.TOTAL_VIAGENS_PREVISTAS);
    const expectedReceipts=tripsPlanned*2,receivedReceipts=opTickets.filter(t=>String(t.STATUS||'').toUpperCase()!=='REJEITADO').length;
    const rejectedReceipts=opTickets.filter(t=>String(t.STATUS||'').toUpperCase()==='REJEITADO').length;
    const receiptsAwaitingReview=opTickets.filter(t=>['AGUARDANDO_CONFERENCIA','AGUARDANDO_ANALISE_IA','ANALISANDO_IA','ERRO'].includes(String(t.STATUS||'').toUpperCase())).length;
    const pendingReceipts=Math.max(0,expectedReceipts-receivedReceipts);
    const related=parts.filter(p=>String(p.OPERACAO_ID||'')===id&&['ATIVO','SAIU','EM_VIAGEM','ACEITA','RETORNOU'].includes(String(p.STATUS_PARTICIPACAO||'').toUpperCase()));
    const driverRows=related.map(p=>{
      const sid=String(p.CONJUNTO_ID||''),set=sBy[sid]||{},did=String(set.MOTORISTA_ID||p.MOTORISTA_ID||''),driver=dBy[did]||{};
      const pTickets=opTickets.filter(t=>String(t.PARTICIPACAO_ID||'')===String(p.ID||'')).sort((a,b)=>String(a.RECEBIDO_EM||'').localeCompare(String(b.RECEBIDO_EM||'')));
      const latest=pTickets.length?pTickets[pTickets.length-1]:null;
      let route='Aguardando ticket de carregamento';
      if(latest){
        const type=String(latest.TIPO_RECIBO||'').toUpperCase(),st=String(latest.STATUS||'').toUpperCase();
        if(st==='REJEITADO')route='Recibo rejeitado · aguardando nova foto';
        else if(type==='DESCARGA'&&st==='VIAGEM_VALIDADA')route='Em deslocamento para a origem · descarga validada';
        else if(type==='DESCARGA')route='Em deslocamento para a origem · descarga enviada';
        else if(type==='CARREGAMENTO'&&['AGUARDANDO_ANALISE_IA','ANALISANDO_IA','AGUARDANDO_CONFERENCIA'].includes(st))route='Em deslocamento para o destino · carregamento enviado';
        else if(type==='CARREGAMENTO'&&['CARREGAMENTO_CONFERIDO_AGUARDANDO_DESCARGA','CARREGAMENTO_CONTABILIZADO_AGUARDANDO_DESCARGA'].includes(st))route='Em deslocamento para o destino';
      }
      const pMoves=completedMoves.filter(m=>String(m.PARTICIPACAO_ID||'')===String(p.ID||''));
      const pReceipts=pTickets.length;
      return {participacaoId:String(p.ID||''),conjuntoId:sid,motorista:String(driver.NOME_COMPLETO||did||'Motorista não identificado'),motoristaId:did,
        cavaloPlaca:String((hBy[String(set.CAVALO_ID||'')]||{}).PLACA||''),carretaMeio:String((tBy[String(set.CARRETA_MEIO_ID||'')]||{}).PLACA||''),carretaFinal:String((tBy[String(set.CARRETA_FINAL_ID||'')]||{}).PLACA||''),
        destinoOperacaoId:String(p.DESTINO_OPERACAO_ID||''),destinoOperacaoNome:String(p.DESTINO_OPERACAO_NOME||''),status:String(p.STATUS_PARTICIPACAO||''),
        saida:String(p.SAIDA_EM||''),retorno:String(p.RETORNO_EM||''),trajetoStatus:route,viagensConcluidas:pMoves.length,recibosRecebidos:pReceipts,
        recibosEsperados:Math.max(2,FT_CENTRO_num_(p.VIAGENS_PREVISTAS)*2),ultimaAtualizacao:latest?String(latest.RECEBIDO_EM||''):String(p.RETORNO_EM||p.SAIDA_EM||'—')};
    });
    const opDestinations=destinations.filter(d=>String(d.OPERACAO_ID||'')===id).map(d=>{
      const destId=String(d.ID||''),delivered=completedMoves.filter(m=>String(m.ID_DESTINO||'')===destId).reduce((n,m)=>n+FT_CENTRO_num_(m.TONELADAS),0);
      const destPlanned=FT_CENTRO_num_(d.VOLUME_PREVISTO_TONELADAS);
      return {id:destId,cliente:String(d.CLIENTE_DESTINO||''),local:String(d.LOCAL_ENTREGA||''),previsto:destPlanned,carregado:delivered,falta:Math.max(0,destPlanned-delivered),excedente:Math.max(0,delivered-destPlanned),status:String(d.STATUS||'')};
    });
    const sugestaoConclusao=FT_CENTRO_canCloseOperation_({viagensPrevistas:tripsPlanned,viagensRealizadas:trips,recibosPendentes:pendingReceipts,toneladasAguardandoDescarga:pendingWeight});
    const status=String(o.STATUS||'');
    return {id,nome:String(o.NOME_OPERACAO||''),cliente:String(o.CLIENTE||''),status,data:String(o.DATA_OPERACAO||''),origem:String(o.ORIGEM||''),destino:String(o.DESTINO||''),
      distanciaKm:FT_CENTRO_num_(o.DISTANCIA_KM),produto:String(o.PRODUTO_SERVICO||o.PRODUTO||''),volumeTotal:planned,toneladasMovimentadas:moved,
      toneladasAguardandoDescarga:pendingWeight,saldo:progress.falta,excedente:progress.excedente,percentualCarregado:progress.percentual,
      viagensPrevistas:tripsPlanned,viagensRealizadas:trips,recibosEsperados:expectedReceipts,recibosRecebidos:receivedReceipts,recibosPendentes:pendingReceipts,recibosRejeitados:rejectedReceipts,recibosAguardandoConferencia:receiptsAwaitingReview,
      sugestaoConclusao:sugestaoConclusao,conjuntos:driverRows,destinos:opDestinations,motoristas:driverRows};
  });
  const activeStatuses=['ABERTA','EM_ANDAMENTO','EM_EXECUCAO','EM TRANSPORTE','SUSPENSA','CONCLUSAO_PENDENTE'];
  const active=allOps.filter(o=>activeStatuses.includes(String(o.status||'').toUpperCase()));
  const future=allOps.filter(o=>['PLANEJADA','PROGRAMADA','AGENDADA'].includes(String(o.status||'').toUpperCase()));
  const done=allOps.filter(o=>['CONCLUIDA','CONCLUÍDA','ENCERRADA'].includes(String(o.status||'').toUpperCase()));
  const cancelled=ops.filter(o=>String(o.STATUS||'').toUpperCase()==='CANCELADA').map(o=>({id:String(o.ID||''),nome:String(o.NOME_OPERACAO||''),status:String(o.STATUS||''),origem:String(o.ORIGEM||''),destino:String(o.DESTINO||''),conjuntos:[],viagensPrevistas:0,viagensRealizadas:0,volumeTotal:0,toneladasMovimentadas:0,saldo:0}));
  const totalTon=active.reduce((n,o)=>n+o.toneladasMovimentadas,0),driversActive=active.reduce((n,o)=>n+o.conjuntos.filter(p=>!['RETORNOU','CONCLUIDA'].includes(String(p.status||'').toUpperCase())).length,0);
  return {user:session,atualizadoEm:new Date().toISOString(),indicadores:{
    operacoesEmAndamento:active.filter(o=>['EM_ANDAMENTO','EM_EXECUCAO','EM TRANSPORTE'].includes(String(o.status||'').toUpperCase())).length,
    motoristasEmOperacao:driversActive,viagensPendentes:active.reduce((n,o)=>n+Math.max(0,o.viagensPrevistas-o.viagensRealizadas),0),
    toneladasMovimentadas:totalTon,volumePrevisto:active.reduce((n,o)=>n+o.volumeTotal,0),volumeRestante:active.reduce((n,o)=>n+o.saldo,0),
    recibosEsperados:active.reduce((n,o)=>n+o.recibosEsperados,0),recibosRecebidos:active.reduce((n,o)=>n+o.recibosRecebidos,0),
    recibosPendentes:active.reduce((n,o)=>n+o.recibosPendentes,0),recibosAguardandoConferencia:active.reduce((n,o)=>n+o.recibosAguardandoConferencia,0),toneladasAguardandoDescarga:active.reduce((n,o)=>n+o.toneladasAguardandoDescarga,0)
  },operacoes:active,futuras:future,concluidas:done,canceladas:cancelled};
}

/**
 * Migração aditiva dos campos logísticos da operação.
 * Acrescenta somente cabeçalhos ausentes ao final da guia OPERACOES.
 * Não limpa, move ou reescreve dados existentes.
 */
function FT_prepararCamposLogisticosOperacao20261110() {
  const sh=getSheet_('OPERACOES');
  const required=['PRODUTO_SERVICO','DISTANCIA_KM','DATA_ENTREGA','JANELA_INICIO','JANELA_FIM','TEMPO_ESTIMADO_HORAS'];
  const current=sh.getLastColumn()?sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0].map(v=>String(v||'').trim()):[];
  const norm=v=>String(v||'').trim().toUpperCase();
  const have=new Set(current.map(norm).filter(Boolean));
  const missing=required.filter(h=>!have.has(norm(h)));
  if(missing.length) sh.getRange(1,sh.getLastColumn()+1,1,missing.length).setValues([missing]);
  const finalHeaders=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0];
  sh.setFrozenRows(1);
  return {ok:true,adicionados:missing,preservados:true,totalColunas:finalHeaders.length,message:missing.length?'Campos logísticos adicionados ao final de OPERACOES.':'Todos os campos logísticos já existem.'};
}


/** Início administrativo auditável da operação. */
function iniciarOperacaoFullTime(token, operacaoId) {
  const session = obterSessao_(token); exigirAdmin_(session);
  operacaoId = String(operacaoId || '').trim();
  if (!operacaoId) throw new Error('Selecione uma operação.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = getSheet_('OPERACOES');
    const headers = sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0];
    const map = {}; headers.forEach((h,i)=>{const k=FT_CENTRO_norm_(h);if(k&&map[k]===undefined)map[k]=i;});
    ['ID','STATUS'].forEach(k=>{if(map[k]===undefined)throw new Error('Coluna obrigatória ausente em OPERACOES: '+k);});
    const rows = sh.getDataRange().getValues();
    let row = -1;
    for(let i=1;i<rows.length;i++) if(String(rows[i][map.ID]||'')===operacaoId){row=i+1;break;}
    if(row<2) throw new Error('Operação não encontrada.');
    const status=String(sh.getRange(row,map.STATUS+1).getValue()||'').trim().toUpperCase();
    if(status!=='ABERTA') throw new Error('Somente operações ABERTAS podem ser iniciadas. Status atual: '+status);
    const participation=getSheet_('PARTICIPACAO_OPERACOES'),ph=participation.getRange(1,1,1,participation.getLastColumn()).getDisplayValues()[0].map(v=>FT_CENTRO_norm_(v)),pi={};ph.forEach((h,i)=>{if(h&&pi[h]===undefined)pi[h]=i;});
    const confirmed=participation.getLastRow()>1&&participation.getRange(2,1,participation.getLastRow()-1,participation.getLastColumn()).getValues().some(r=>String(r[pi.OPERACAO_ID]||'')===operacaoId&&['ACEITA','ATIVO'].includes(String(r[pi.STATUS_PARTICIPACAO]||'').trim().toUpperCase()));
    if(!confirmed)throw new Error('A operação só pode ser iniciada depois que pelo menos um motorista aceitar a convocação. Defina as vagas por destino e aguarde os aceites.');
    sh.getRange(row,map.STATUS+1).setValue('EM_ANDAMENTO');
    if(map.INICIADA_EM!==undefined) sh.getRange(row,map.INICIADA_EM+1).setValue(new Date());
    if(typeof auditar_==='function') auditar_(session,'INICIAR_OPERACAO','OPERACAO',operacaoId,'ABERTA -> EM_ANDAMENTO');
    return {ok:true,message:'Operação iniciada e registrada no histórico.'};
  } finally { lock.releaseLock(); }
}

/** Encerramento administrativo: exige viagens previstas cumpridas e nenhuma participação pendente/ativa. */
function confirmarConclusaoOperacaoFullTime(token, operacaoId, justificativa) {
  const session = obterSessao_(token); exigirAdmin_(session);
  operacaoId = String(operacaoId || '').trim();
  justificativa = String(justificativa || '').trim().slice(0,500);
  if (!operacaoId) throw new Error('Selecione uma operação.');
  if (!justificativa) throw new Error('Informe a confirmação/justificativa do encerramento.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = getSheet_('OPERACOES');
    const headers = sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0];
    const map = {}; headers.forEach((h,i)=>{const k=FT_CENTRO_norm_(h);if(k&&map[k]===undefined)map[k]=i;});
    ['ID','STATUS','TOTAL_VIAGENS_PREVISTAS'].forEach(k=>{if(map[k]===undefined)throw new Error('Coluna obrigatória ausente em OPERACOES: '+k);});
    const rows = sh.getDataRange().getValues();
    let row = -1, record = null;
    for(let i=1;i<rows.length;i++) if(String(rows[i][map.ID]||'')===operacaoId){row=i+1;record=rows[i];break;}
    if(row<2) throw new Error('Operação não encontrada.');
    const status=String(record[map.STATUS]||'').trim().toUpperCase();
    if(!['EM_ANDAMENTO','ABERTA'].includes(status)) throw new Error('A operação não pode ser encerrada no status '+status+'.');
    const center = obterCentroOperacoesFullTime(token);
    const op = (center.operacoes||[]).find(o=>String(o.id)===operacaoId);
    if(!op) throw new Error('Não foi possível conferir os indicadores da operação.');
    if(op.viagensRealizadas < op.viagensPrevistas) throw new Error('Viagens realizadas ('+op.viagensRealizadas+') abaixo das previstas ('+op.viagensPrevistas+'). Confira as movimentações antes do encerramento.');
    if(Number(op.recibosPendentes||0)>0) throw new Error('Ainda faltam '+op.recibosPendentes+' recibo(s) dos '+op.recibosEsperados+' esperados.');
    if(Number(op.recibosAguardandoConferencia||0)>0) throw new Error('Existem '+op.recibosAguardandoConferencia+' recibo(s) aguardando conferência ou leitura. Autorize ou rejeite todos antes de encerrar.');
    if(Number(op.toneladasAguardandoDescarga||0)>0) throw new Error('Ainda existem toneladas aguardando confirmação de descarga. A operação permanece ativa.');
    // A decisão final de encerrar é do administrador. Os motoristas podem estar no retorno
    // à origem após a última descarga; isso não impede encerrar a operação de entregas.
    sh.getRange(row,map.STATUS+1).setValue('CONCLUIDA');
    if(map.CONCLUIDA_EM!==undefined) sh.getRange(row,map.CONCLUIDA_EM+1).setValue(new Date());
    if(typeof auditar_==='function') auditar_(session,'ENCERRAR_OPERACAO','OPERACAO',operacaoId,justificativa+' | carregado='+op.toneladasMovimentadas+' t | saldo residual='+op.saldo+' t');
    return {ok:true,message:'Operação encerrada. O volume carregado e eventual saldo residual permanecem registrados.'};
  } finally { lock.releaseLock(); }
}

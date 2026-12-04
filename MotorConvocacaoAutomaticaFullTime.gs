
/** Reposiciona o motorista no fim da fila geral sem apagar nem alterar o histórico operacional. */
function FT_colocarMotoristaNoFinalDaFila_(motoristaId, motivo){
  motoristaId=String(motoristaId||'').trim();if(!motoristaId)return false;
  const sh=getSheet_('FILA_MOTORISTAS'),map=FT_AUTO_MAP_(sh);
  if(map.MOTORISTA_ID===undefined||map.DATA_ENTRADA===undefined)return false;
  const last=sh.getLastRow();if(last<2)return false;
  const data=sh.getRange(2,1,last-1,sh.getLastColumn()).getValues();
  const idx=data.findIndex(r=>String(r[map.MOTORISTA_ID]||'').trim()===motoristaId);
  if(idx<0)return false;
  const row=idx+2,now=new Date();
  sh.getRange(row,map.DATA_ENTRADA+1).setValue(now);
  if(map.ULTIMA_OFERTA_EM!==undefined)sh.getRange(row,map.ULTIMA_OFERTA_EM+1).setValue(now);
  if(map.OBSERVACOES!==undefined){
    const current=String(data[idx][map.OBSERVACOES]||'');
    const note='Reposicionado ao final da fila: '+String(motivo||'convocação encerrada')+'.';
    sh.getRange(row,map.OBSERVACOES+1).setValue((current?current+' | ':'')+note);
  }
  return true;
}


/** Agenda vigente da operação; ofertas antigas deixam de valer quando data/horário mudam. */
function FT_AUTO_agendaAtual_(opId){
 const sh=getSheet_('OPERACOES'),m=FT_AUTO_MAP_(sh),rows=sh.getDataRange().getValues();
 const r=rows.slice(1).find(x=>String(x[m.ID]||'')===String(opId));
 if(!r)throw new Error('Operação não encontrada para validar a agenda.');
 const date=r[m.DATA_OPERACAO] instanceof Date?Utilities.formatDate(r[m.DATA_OPERACAO],Session.getScriptTimeZone(),'yyyy-MM-dd'):String(r[m.DATA_OPERACAO]||'').slice(0,10);
 return {data:date,horario:String(r[m.JANELA_INICIO]||'').trim(),fim:String(r[m.JANELA_FIM]||'').trim()};
}
function FT_AUTO_agendaOfertaIgual_(row,map,agenda){
 const d=map.DATA_OPERACAO_OFERTA===undefined?'':String(row[map.DATA_OPERACAO_OFERTA]||'').slice(0,10);
 const h=map.HORARIO_OPERACAO_OFERTA===undefined?'':String(row[map.HORARIO_OPERACAO_OFERTA]||'').trim();
 const f=map.JANELA_FIM_OFERTA===undefined?'':String(row[map.JANELA_FIM_OFERTA]||'').trim();
 return !!d&&d===agenda.data&&h===agenda.horario&&f===agenda.fim;
}
function FT_AUTO_prepararCabecalhosAgenda_(sh){
 const required=['DATA_OPERACAO_OFERTA','HORARIO_OPERACAO_OFERTA','JANELA_FIM_OFERTA'];
 const have=new Set(sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0].map(v=>String(v||'').trim().toUpperCase()));
 const missing=required.filter(h=>!have.has(h));
 if(missing.length)sh.getRange(1,sh.getLastColumn()+1,1,missing.length).setValues([missing]);
 return FT_AUTO_MAP_(sh);
}
function FT_AUTO_prepararCabecalhosDestino_(sh){
 const required=['DATA_OPERACAO_OFERTA','HORARIO_OPERACAO_OFERTA','JANELA_FIM_OFERTA','DESTINO_OPERACAO_ID','DESTINO_OPERACAO_NOME'];
 const have=new Set(sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0].map(v=>String(v||'').trim().toUpperCase()));
 const missing=required.filter(h=>!have.has(h));
 if(missing.length)sh.getRange(1,sh.getLastColumn()+1,1,missing.length).setValues([missing]);
 return FT_AUTO_MAP_(sh);
}

/** FULL TIME — FILA AUTOMÁTICA DE CONVOCAÇÃO. Prazo de resposta: 6 horas. */
const FT_AUTO_PROP_='FT_AUTO_QUEUES_V1';
const FT_AUTO_TTL_=6*60*60*1000;
function FT_AUTO_MAP_(s){const h=s.getRange(1,1,1,s.getLastColumn()).getDisplayValues()[0],m={};h.forEach((v,i)=>{const k=String(v||'').trim().toUpperCase();if(k&&m[k]===undefined)m[k]=i;});return m;}
function FT_AUTO_READ_(){return JSON.parse(PropertiesService.getScriptProperties().getProperty(FT_AUTO_PROP_)||'{}');}
function FT_AUTO_WRITE_(q){PropertiesService.getScriptProperties().setProperty(FT_AUTO_PROP_,JSON.stringify(q));}
function FT_AUTO_TRIGGER_(){if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='FT_processarFilasConvocacaoAutomatica'))ScriptApp.newTrigger('FT_processarFilasConvocacaoAutomatica').timeBased().everyMinutes(1).create();}
/** Distribui candidatos únicos por destino, priorizando maior volume por vaga e preservando a ordem de fila dentro de cada grupo. */
function FT_AUTO_distribuirCandidatosPorDestino_(groups,candidates){
 const remainingTotal=(groups||[]).reduce((n,g)=>n+Math.max(0,Number(g.remaining)||0),0);
 if(remainingTotal<1)throw new Error('Não há vagas restantes para distribuir.');
 if((candidates||[]).length<remainingTotal)throw new Error('Candidatos elegíveis insuficientes para as vagas restantes.');
 const active=(groups||[]).filter(g=>Number(g.remaining||0)>0).sort((a,b)=>(Number(b.volume||0)/Number(b.vagas||1))-(Number(a.volume||0)/Number(a.vagas||1))||String(a.id).localeCompare(String(b.id)));
 const extra=candidates.length-remainingTotal,shares=active.map(g=>({g,n:Math.floor(extra*Number(g.remaining||0)/remainingTotal)}));
 let distributed=shares.reduce((n,x)=>n+x.n,0),left=extra-distributed;
 shares.sort((a,b)=>(Number(b.g.volume||0)/Number(b.g.vagas||1))-(Number(a.g.volume||0)/Number(a.g.vagas||1)));
 for(let i=0;i<left;i++)shares[i%shares.length].n++;
 let cursor=0;
 shares.forEach(x=>{
  const count=Number(x.g.remaining||0)+x.n;
  x.g.lista=(candidates||[]).slice(cursor,cursor+count).map(c=>({conjuntoId:String(c.id),motoristaId:String(c.driverId),nome:String(c.driverName||''),posicao:c.posicao,capacidade:Number(c.capacity||0)}));
  x.g.volumePorMotorista=Number(x.g.volume||0)/Math.max(1,Number(x.g.vagas||0));
  cursor+=count;
 });
 const ids=(groups||[]).flatMap(g=>(g.lista||[]).map(c=>c.conjuntoId));
 const drivers=(groups||[]).flatMap(g=>(g.lista||[]).map(c=>c.motoristaId));
 if(new Set(ids).size!==ids.length)throw new Error('Falha interna: um conjunto foi distribuído para mais de um destino.');
 if(new Set(drivers).size!==drivers.length)throw new Error('Falha interna: um motorista foi distribuído para mais de um destino.');
 return {remainingTotal:remainingTotal,candidatosDistribuidos:cursor,grupos:groups};
}
function FT_TESTAR_DISTRIBUICAO_ESCALA_POR_DESTINO_(){
 const groups=[100,500,200,400,300].map((volume,i)=>({id:'D'+(i+1),volume:volume,vagas:2,remaining:2,lista:[]}));
 const candidates=Array.from({length:40},(_,i)=>({id:'S'+(i+1),driverId:'M'+(i+1),driverName:'Motorista '+(i+1),capacity:40-i,posicao:i+1}));
 const result=FT_AUTO_distribuirCandidatosPorDestino_(groups,candidates),ids=groups.flatMap(g=>g.lista.map(c=>c.conjuntoId));
 const drivers=groups.flatMap(g=>g.lista.map(c=>c.motoristaId));
 const high=groups.find(g=>g.volume===500),low=groups.find(g=>g.volume===100);
 const priority=!!high&&!!low&&high.lista[0]?.conjuntoId==='S1'&&low.lista[0]?.conjuntoId==='S33';
 const valid=groups.every(g=>g.lista.length>=g.vagas)&&ids.length===40&&new Set(ids).size===40&&new Set(drivers).size===40&&priority;
 const output={ok:valid,destinos:groups.length,vagas:groups.reduce((n,g)=>n+g.vagas,0),candidatosDistribuidos:result.candidatosDistribuidos,semDuplicidade:new Set(ids).size===ids.length,semMotoristaDuplicado:new Set(drivers).size===drivers.length,priorizaMaiorVolumePorVaga:priority,modo:'SOMENTE_CALCULO_SEM_PLANILHA_SEM_CONVOCACAO'};
 if(!valid)throw new Error('Falha no teste de distribuição por destino: '+JSON.stringify(output));
 Logger.log('FT_TESTE_DISTRIBUICAO_ESCALA_DESTINO '+JSON.stringify(output));return output;
}

function FT_iniciarConvocacaoAutomaticaFullTime(token,data){
 const u=obterSessao_(token);exigirAdmin_(u);data=data||{};
 const opId=texto_(data.operacaoId,100),requested=Array.isArray(data.destinos)?data.destinos:[];
 if(!opId||!requested.length)throw new Error('Selecione a operação e informe a quantidade de motoristas para cada destino.');
 const lock=LockService.getScriptLock();lock.waitLock(20000);let q;
 try{
  const all=FT_AUTO_READ_();
  if(all[opId]?.status==='EM_ANDAMENTO'){FT_AUTO_RECONCILIAR_FILA_(opId,all[opId]);if(all[opId]?.status==='EM_ANDAMENTO')throw new Error('Já existe uma convocação ativa para esta operação.');FT_AUTO_WRITE_(all);}
  const previousQueues=JSON.parse(JSON.stringify(all));
  const os=getSheet_('OPERACOES'),om=FT_AUTO_MAP_(os),or=os.getDataRange().getValues(),op=or.slice(1).find(r=>String(r[om.ID])===opId);
  if(!op||String(op[om.STATUS]||'').toUpperCase()!=='ABERTA')throw new Error('A escala inicial só pode ser definida para uma operação com status ABERTA.');
  const ds=getSheet_('DESTINOS_OPERACAO'),dm=FT_AUTO_MAP_(ds);
  if(dm.MOTORISTAS_NECESSARIOS===undefined){ds.getRange(1,ds.getLastColumn()+1).setValue('MOTORISTAS_NECESSARIOS');}
  const dmap=FT_AUTO_MAP_(ds),drows=ds.getDataRange().getValues();
  const operationDestinations=drows.slice(1).filter(r=>String(r[dmap.OPERACAO_ID]||'')===opId);
  if(!operationDestinations.length)throw new Error('Esta operação não possui destinos cadastrados.');
  const requestedMap={};
  requested.forEach(x=>{
   const id=texto_(x.destinoId,100),v=Number(x.vagas);
   if(!id||!Number.isInteger(v)||v<0||v>40)throw new Error('Cada destino deve ter uma quantidade inteira entre 0 e 40 motoristas.');
   if(requestedMap[id]!==undefined)throw new Error('Um destino foi informado mais de uma vez.');
   requestedMap[id]=v;
  });
  const groups=operationDestinations.map(r=>{
   const id=String(r[dmap.ID]||''),v=requestedMap[id];
   if(v===undefined)throw new Error('Informe a quantidade de motoristas para todos os destinos da operação.');
   return {id:id,nome:[String(r[dmap.CLIENTE_DESTINO]||''),String(r[dmap.LOCAL_ENTREGA]||'')].filter(Boolean).join(' — '),volume:Number(r[dmap.VOLUME_PREVISTO_TONELADAS]||0),vagas:v,lista:[],cursor:0,aceitas:0,pendentes:[]};
  });
  if(Object.keys(requestedMap).some(id=>!groups.some(g=>g.id===id)))throw new Error('Foi informado um destino que não pertence à operação.');
  const totalVagas=groups.reduce((n,g)=>n+g.vagas,0);
  if(totalVagas<1||totalVagas>40)throw new Error('A soma das vagas por destino deve ficar entre 1 e 40 motoristas.');
  const ps=getSheet_('PARTICIPACAO_OPERACOES'),pm=FT_AUTO_prepararCabecalhosDestino_(ps),participations=ps.getDataRange().getValues(),currentAgenda=FT_AUTO_agendaAtual_(opId);
  const unassignedExisting=participations.slice(1).filter(r=>String(r[pm.OPERACAO_ID]||'')===opId&&!String(r[pm.DESTINO_OPERACAO_ID]||'').trim()&&['OFERTADA','ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(String(r[pm.STATUS_PARTICIPACAO]||'').trim().toUpperCase()));
  if(unassignedExisting.length)throw new Error('Esta operação possui '+unassignedExisting.length+' convocação(ões)/participação(ões) anterior(es) sem destino vinculado. Faça a conferência dessas participações antes de iniciar a nova escala por destino. Nenhuma nova oferta foi criada.');
  groups.forEach(g=>{
   const related=participations.slice(1).filter(r=>String(r[pm.OPERACAO_ID]||'')===opId&&String(r[pm.DESTINO_OPERACAO_ID]||'')===g.id);
   g.aceitas=related.filter(r=>['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(String(r[pm.STATUS_PARTICIPACAO]||'').trim().toUpperCase())).length;
   g.pendentes=related.filter(r=>{if(String(r[pm.STATUS_PARTICIPACAO]||'').trim().toUpperCase()!=='OFERTADA'||!FT_AUTO_agendaOfertaIgual_(r,pm,currentAgenda))return false;const raw=r[pm.EXPIRA_EM],ex=raw instanceof Date?raw.getTime():new Date(raw).getTime();return isFinite(ex)&&ex>Date.now();}).map(r=>String(r[pm.ID]||''));
   g.remaining=Math.max(0,g.vagas-g.aceitas-g.pendentes.length);
  });
  const remainingTotal=groups.reduce((n,g)=>n+g.remaining,0);
  if(remainingTotal<1)throw new Error('Todos os lugares planejados já estão ocupados por aceites ou convocações aguardando resposta. Nenhuma convocação adicional foi criada.');
  const seenDrivers=new Set();
  const candidates=ordenarCandidatosOperacaoFullTime(token,opId).filter(x=>{const driver=String(x.driverId||'');if(x.eligible!==true||!driver||seenDrivers.has(driver))return false;seenDrivers.add(driver);return true;});
  if(candidates.length<remainingTotal)throw new Error('Há '+candidates.length+' conjunto(s) elegível(is) disponível(is), mas faltam '+remainingTotal+' motorista(s) para completar as vagas ainda abertas. Ajuste as quantidades ou regularize a frota.');
  FT_AUTO_distribuirCandidatosPorDestino_(groups,candidates);
  // Salva vagas e fila de forma coordenada; se a gravação da fila falhar, restaura as vagas anteriores.
  const quotaSnapshots=groups.map(g=>{const index=drows.findIndex((r,i)=>i>0&&String(dmap.ID!==undefined?r[dmap.ID]:'')===g.id&&String(dmap.OPERACAO_ID!==undefined?r[dmap.OPERACAO_ID]:'')===opId);return {row:index+1,old:index>=1?drows[index][dmap.MOTORISTAS_NECESSARIOS]:''};});
  const allCandidates=groups.flatMap(g=>g.lista.map(c=>Object.assign({},c,{destinoOperacaoId:g.id,destinoOperacaoNome:g.nome})));
  q={id:'AUTO-'+Utilities.getUuid(),operacaoId:opId,vagas:totalVagas,lista:allCandidates,destinos:groups,cursor:0,aceitas:0,pendentes:[],status:'EM_ANDAMENTO',criadaEm:new Date().toISOString()};
  all[opId]=q;
  try{
   groups.forEach(g=>{const index=drows.findIndex((r,i)=>i>0&&String(r[dmap.ID]||'')===g.id&&String(r[dmap.OPERACAO_ID]||'')===opId);if(index>=1)ds.getRange(index+1,dmap.MOTORISTAS_NECESSARIOS+1).setValue(g.vagas);});
   FT_AUTO_WRITE_(all);FT_AUTO_TRIGGER_();
  }catch(saveError){
   quotaSnapshots.forEach(x=>{if(x.row>1)ds.getRange(x.row,dmap.MOTORISTAS_NECESSARIOS+1).setValue(x.old);});
   try{FT_AUTO_WRITE_(previousQueues);}catch(rollbackError){console.error('Falha ao restaurar fila anterior: '+rollbackError.message);}
   throw new Error('Não foi possível salvar a fila da escala. As vagas anteriores foram restauradas. '+saveError.message);
  }
 }finally{lock.releaseLock();}
 const r=FT_processarFilasConvocacaoAutomatica();
 return {ok:true,id:q.id,vagas:q.vagas,destinos:q.destinos.map(g=>({destinoId:g.id,nome:g.nome,vagas:g.vagas})),totalElegiveis:q.lista.length,ofertasIniciais:r.ofertasCriadas||0,message:'Escala distribuída por destino e convocações iniciadas. O sistema respeitará as vagas de cada destino e chamará os próximos elegíveis em caso de recusa ou expiração.'};
}


/** Valida alteração de vagas sem cancelar ofertas pendentes nem mexer em aceites. */
function FT_AUTO_VALIDAR_AJUSTE_VAGAS_(anterior,novo,aceitas,pendentes){
 anterior=Number(anterior||0);novo=Number(novo);aceitas=Number(aceitas||0);pendentes=Number(pendentes||0);
 if(!Number.isInteger(novo)||novo<0||novo>40)throw new Error('A quantidade de vagas deve ser um número inteiro entre 0 e 40.');
 if(novo<aceitas)throw new Error('Não é possível reduzir para '+novo+' vaga(s): já existem '+aceitas+' motorista(s) que aceitaram ou estão vinculados. Aceites nunca são removidos.');
 return {anterior:anterior,novo:novo,ocupadas:aceitas+pendentes,delta:novo-anterior,cancelarPendentes:Math.max(0,aceitas+pendentes-novo)};
}

/**
 * Ajusta vagas por destino durante a fila ativa/concluída.
 * Aumentos reaproveitam candidatos ainda não chamados e só depois consultam novos elegíveis.
 * Reduções preservam aceites e cancelam, com histórico, somente ofertas pendentes excedentes.
 */
function FT_atualizarPlanejamentoVagasPorDestinoFullTime(token,data){
 const session=obterSessao_(token);exigirAdmin_(session);data=data||{};
 const opId=texto_(data.operacaoId,100),requested=Array.isArray(data.destinos)?data.destinos:[];
 if(!opId||!requested.length)throw new Error('Informe a operação e as vagas de todos os destinos.');
 const lock=LockService.getScriptLock();lock.waitLock(20000);
 let result;
 try{
  const all=FT_AUTO_READ_(),q=all[opId],oldQueue=JSON.parse(JSON.stringify(all));
  if(!q||!Array.isArray(q.destinos)||!q.destinos.length)throw new Error('Esta operação ainda não possui uma fila por destino. Inicie a escala inicial primeiro.');
  const os=getSheet_('OPERACOES'),om=FT_AUTO_MAP_(os),opRows=os.getDataRange().getValues(),op=opRows.slice(1).find(r=>String(r[om.ID]||'')===opId);
  if(!op||!['ABERTA','EM_ANDAMENTO'].includes(String(op[om.STATUS]||'').trim().toUpperCase()))throw new Error('Somente operações ABERTAS ou EM_ANDAMENTO podem ter vagas ajustadas.');
  const ds=getSheet_('DESTINOS_OPERACAO'),dm=FT_AUTO_MAP_(ds);
  if(dm.MOTORISTAS_NECESSARIOS===undefined){ds.getRange(1,ds.getLastColumn()+1).setValue('MOTORISTAS_NECESSARIOS');}
  const dmap=FT_AUTO_MAP_(ds),drows=ds.getDataRange().getValues();
  const destRows=drows.slice(1).map((r,i)=>({row:i+2,values:r})).filter(x=>String(x.values[dmap.OPERACAO_ID]||'')===opId);
  if(!destRows.length)throw new Error('A operação não possui destinos cadastrados.');
  const req={};
  requested.forEach(x=>{
   const id=texto_(x.destinoId,100),v=Number(x.vagas);
   if(!id||!Number.isInteger(v)||v<0||v>40)throw new Error('Informe vagas inteiras entre 0 e 40 para cada destino.');
   if(req[id]!==undefined)throw new Error('Destino repetido no planejamento.');
   req[id]=v;
  });
  if(destRows.some(x=>req[String(x.values[dmap.ID]||'')]===undefined)||Object.keys(req).some(id=>!destRows.some(x=>String(x.values[dmap.ID]||'')===id)))throw new Error('Informe exatamente todos os destinos desta operação.');
  const total=destRows.reduce((n,x)=>n+req[String(x.values[dmap.ID]||'')],0);
  if(total<1||total>40)throw new Error('A soma das vagas deve ficar entre 1 e 40 motoristas.');
  const ps=getSheet_('PARTICIPACAO_OPERACOES'),pm=FT_AUTO_prepararCabecalhosDestino_(ps),parts=ps.getDataRange().getValues(),agenda=FT_AUTO_agendaAtual_(opId);
  const candidatesByGroup=[];
  const allQueueCandidates=(q.destinos||[]).flatMap(g=>g.lista||[]);
  const reservedSets=new Set(allQueueCandidates.map(c=>String(c.conjuntoId||'')));
  const reservedDrivers=new Set(allQueueCandidates.map(c=>String(c.motoristaId||'')));
  parts.slice(1).forEach(r=>{
   if(String(r[pm.OPERACAO_ID]||'')!==opId)return;
   const st=String(r[pm.STATUS_PARTICIPACAO]||'').trim().toUpperCase();
   if(['OFERTADA','ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU','RECUSADA','NAO_RESPONDEU','EXPIRADA','CANCELADA_ADMIN','CANCELADA_SUBSTITUICAO','CANCELADA_REPROGRAMACAO','CANCELADA_OPERACAO','CANCELADA_REDUCAO_VAGAS'].includes(st)){
    reservedSets.add(String(r[pm.CONJUNTO_ID]||''));reservedDrivers.add(String(r[pm.MOTORISTA_ID]||''));
   }
  });
  q.destinos.forEach(g=>{
   const id=String(g.id),dest=destRows.find(x=>String(x.values[dmap.ID]||'')===id);
   if(!dest)throw new Error('A fila contém destino que não existe mais na operação: '+id);
   const related=parts.slice(1).filter(r=>String(r[pm.OPERACAO_ID]||'')===opId&&String(r[pm.DESTINO_OPERACAO_ID]||'')===id);
   const accepted=related.filter(r=>['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(String(r[pm.STATUS_PARTICIPACAO]||'').trim().toUpperCase())).length;
   const pendingRows=parts.slice(1).map((r,i)=>({r:r,row:i+2})).filter(x=>{
    const r=x.r;if(String(r[pm.OPERACAO_ID]||'')!==opId||String(r[pm.DESTINO_OPERACAO_ID]||'')!==id||String(r[pm.STATUS_PARTICIPACAO]||'').trim().toUpperCase()!=='OFERTADA'||!FT_AUTO_agendaOfertaIgual_(r,pm,agenda))return false;
    const raw=r[pm.EXPIRA_EM],exp=raw instanceof Date?raw.getTime():new Date(raw).getTime();return isFinite(exp)&&exp>Date.now();
   });
   const pending=pendingRows.length,next=req[id],change=FT_AUTO_VALIDAR_AJUSTE_VAGAS_(g.vagas,next,accepted,pending);
   g.aceitas=accepted;g.pendentes=pendingRows.map(x=>String(x.r[pm.ID]||''));
   g.remaining=Math.max(0,next-accepted-pending);
   candidatesByGroup.push({group:g,dest:dest,change:change,accepted:accepted,pending:pending,pendingRows:pendingRows});
  });
  const need=candidatesByGroup.reduce((n,x)=>n+Math.max(0,x.change.delta),0);
  if(need>0){
   const seenFreshDrivers=new Set();
   const fresh=ordenarCandidatosOperacaoFullTime(token,opId).filter(x=>{const driver=String(x.driverId||'');if(x.eligible!==true||!driver||reservedSets.has(String(x.id))||reservedDrivers.has(driver)||seenFreshDrivers.has(driver))return false;seenFreshDrivers.add(driver);return true;});
   if(fresh.length<need){
    // Primeiro contabiliza candidatos ainda não consumidos já reservados no grupo que está sendo ampliado.
    const spare=candidatesByGroup.reduce((n,x)=>n+Math.max(0,(x.group.lista||[]).length-Number(x.group.cursor||0)),0);
    if(fresh.length+spare<need)throw new Error('Não há candidatos elegíveis suficientes para aumentar as vagas. Necessários '+need+'; disponíveis '+(fresh.length+spare)+'. Nenhuma alteração foi salva.');
   }
   let freshIndex=0;
   candidatesByGroup.forEach(x=>{
    let add=Math.max(0,x.change.delta);
    const g=x.group,spare=Math.max(0,(g.lista||[]).length-Number(g.cursor||0));
    add=Math.max(0,add-spare);
    while(add>0&&freshIndex<fresh.length){
     const c=fresh[freshIndex++];
     g.lista=g.lista||[];
     g.lista.push({conjuntoId:String(c.id),motoristaId:String(c.driverId),nome:String(c.driverName||''),posicao:c.posicao,capacidade:Number(c.capacity||0)});
     reservedSets.add(String(c.id));reservedDrivers.add(String(c.driverId));add--;
    }
    if(add>0)throw new Error('Não foi possível completar a fila adicional do destino '+g.nome+'. Nenhuma convocação foi enviada.');
   });
  }
  const quotaSnapshots=candidatesByGroup.map(x=>({row:x.dest.row,old:x.dest.values[dmap.MOTORISTAS_NECESSARIOS]}));
  const cancellationSnapshots=[];
  candidatesByGroup.forEach(x=>{
   const g=x.group,idsToCancel=new Set();
   if(x.change.cancelarPendentes>0){
    const newest=x.pendingRows.slice().sort((a,b)=>{
     const av=a.r[pm.OFERTADA_EM] instanceof Date?a.r[pm.OFERTADA_EM].getTime():new Date(a.r[pm.OFERTADA_EM]||0).getTime();
     const bv=b.r[pm.OFERTADA_EM] instanceof Date?b.r[pm.OFERTADA_EM].getTime():new Date(b.r[pm.OFERTADA_EM]||0).getTime();
     return bv-av;
    }).slice(0,x.change.cancelarPendentes);
    newest.forEach(p=>{
     const r=p.r,snapshot={row:p.row,status:r[pm.STATUS_PARTICIPACAO],respondida:pm.RESPONDIDA_EM===undefined?undefined:r[pm.RESPONDIDA_EM],motivo:pm.MOTIVO===undefined?undefined:r[pm.MOTIVO],observacoes:pm.OBSERVACOES_OFERTA===undefined?undefined:r[pm.OBSERVACOES_OFERTA],ofertaId:String(r[pm.ID]||''),motoristaId:String(r[pm.MOTORISTA_ID]||''),conjuntoId:String(r[pm.CONJUNTO_ID]||'')};
     cancellationSnapshots.push(snapshot);idsToCancel.add(snapshot.ofertaId);
     ps.getRange(p.row,pm.STATUS_PARTICIPACAO+1).setValue('CANCELADA_REDUCAO_VAGAS');
     if(pm.RESPONDIDA_EM!==undefined)ps.getRange(p.row,pm.RESPONDIDA_EM+1).setValue(new Date());
     if(pm.MOTIVO!==undefined)ps.getRange(p.row,pm.MOTIVO+1).setValue('Convocação cancelada porque Bruno reduziu as vagas do destino antes do aceite.');
     if(pm.OBSERVACOES_OFERTA!==undefined)ps.getRange(p.row,pm.OBSERVACOES_OFERTA+1).setValue('Cancelada por redução de vagas em '+new Date().toISOString()+'.');
    });
   }
   g.pendentes=(g.pendentes||[]).filter(id=>!idsToCancel.has(String(id)));
   g.vagas=req[String(g.id)];
   g.remaining=Math.max(0,Number(g.vagas||0)-Number(g.aceitas||0)-(g.pendentes||[]).length);
  });
  q.vagas=total;q.status='EM_ANDAMENTO';delete q.concluidaEm;delete q.motivoConclusao;
  try{
   candidatesByGroup.forEach(x=>ds.getRange(x.dest.row,dmap.MOTORISTAS_NECESSARIOS+1).setValue(x.group.vagas));
   FT_AUTO_WRITE_(all);FT_AUTO_TRIGGER_();
  }catch(saveError){
   quotaSnapshots.forEach(x=>ds.getRange(x.row,dmap.MOTORISTAS_NECESSARIOS+1).setValue(x.old));
   cancellationSnapshots.forEach(x=>{
    ps.getRange(x.row,pm.STATUS_PARTICIPACAO+1).setValue(x.status);
    if(pm.RESPONDIDA_EM!==undefined)ps.getRange(x.row,pm.RESPONDIDA_EM+1).setValue(x.respondida);
    if(pm.MOTIVO!==undefined)ps.getRange(x.row,pm.MOTIVO+1).setValue(x.motivo);
    if(pm.OBSERVACOES_OFERTA!==undefined)ps.getRange(x.row,pm.OBSERVACOES_OFERTA+1).setValue(x.observacoes);
   });
   try{FT_AUTO_WRITE_(oldQueue);}catch(rollbackError){console.error('Falha ao restaurar fila anterior: '+rollbackError.message);}
   throw new Error('Não foi possível salvar o novo planejamento. As vagas e ofertas anteriores foram restauradas. '+saveError.message);
  }
  cancellationSnapshots.forEach(x=>{
   if(typeof FT_CONV_appendEvent_==='function')FT_CONV_appendEvent_({tipo:'OFERTA_CANCELADA_REDUCAO_VAGAS',operacaoId:opId,motoristaId:x.motoristaId,conjuntoId:x.conjuntoId,anterior:'OFERTADA',nova:'CANCELADA_REDUCAO_VAGAS',motivo:'Vaga removida pelo administrador antes do aceite.',autor:session.login||'ADMIN',ofertaId:x.ofertaId});
  });
  result={ok:true,vagas:total,destinos:q.destinos.map(g=>({destinoId:g.id,nome:g.nome,vagas:g.vagas,aceitas:g.aceitas||0,pendentes:(g.pendentes||[]).length,filaRestante:Math.max(0,(g.lista||[]).length-Number(g.cursor||0))})),message:'Planejamento atualizado. Aceites foram preservados; ofertas pendentes excedentes foram canceladas somente quando necessário para reduzir vagas. Aumentos adicionam candidatos à fila do destino.'};
 }finally{lock.releaseLock();}
 const processed=FT_processarFilasConvocacaoAutomatica();
 result.ofertasIniciais=processed.ofertasCriadas||0;
 const latest=FT_AUTO_READ_()[opId];
 if(latest){
  result.status=latest.status;
  result.destinos=(latest.destinos||[]).map(g=>({destinoId:g.id,nome:g.nome,vagas:g.vagas,aceitas:g.aceitas||0,pendentes:(g.pendentes||[]).length,filaRestante:Math.max(0,(g.lista||[]).length-Number(g.cursor||0))}));
 }
 return result;
}

function FT_TESTAR_AJUSTE_VAGAS_POR_DESTINO_(){
 const ok1=FT_AUTO_VALIDAR_AJUSTE_VAGAS_(2,4,1,1).delta===2;
 const ok2=FT_AUTO_VALIDAR_AJUSTE_VAGAS_(4,3,1,1).delta===-1;
 const cancel=FT_AUTO_VALIDAR_AJUSTE_VAGAS_(4,1,1,2).cancelarPendentes===2;
 let rejected=false;try{FT_AUTO_VALIDAR_AJUSTE_VAGAS_(4,0,1,1);}catch(e){rejected=/aceites nunca são removidos/i.test(e.message);}
 let invalid=false;try{FT_AUTO_VALIDAR_AJUSTE_VAGAS_(2,41,0,0);}catch(e){invalid=/entre 0 e 40/i.test(e.message);}
 const result={ok:ok1&&ok2&&cancel&&rejected&&invalid,testes:5,aumento:ok1,reducaoPreservandoAceites:ok2,cancelaSomenteOfertasPendentesExcedentes:cancel,bloqueiaReducaoAbaixoDeAceites:rejected,bloqueiaAcimaDoLimite:invalid,modo:'SOMENTE_CALCULO_SEM_PLANILHA_SEM_CONVOCACAO'};
 if(!result.ok)throw new Error('Falha no teste de ajuste de vagas: '+JSON.stringify(result));
 Logger.log('FT_TESTE_AJUSTE_VAGAS_DESTINO '+JSON.stringify(result));return result;
}

/** Executa somente testes puros da escala; não acessa planilhas, não cria ofertas e não envia mensagens. */
function FT_EXECUTAR_TESTES_PUROS_ESCALA_DESTINO_(){
 const tests=[
  FT_TESTAR_DISTRIBUICAO_ESCALA_POR_DESTINO_(),
  FT_TESTAR_AJUSTE_VAGAS_POR_DESTINO_(),
  testarRegraEdicaoConvocacaoFullTime(),
  testarRegrasMvpDestinosFullTime()
 ];
 const result={ok:tests.every(t=>t&&t.ok===true),modo:'SOMENTE_TESTES_PUROS_SEM_PLANILHA_SEM_CONVOCACAO_SEM_EMAIL',testes:tests};
 Logger.log('FT_RESULTADO_TESTES_PUROS_ESCALA_DESTINO '+JSON.stringify(result));
 if(!result.ok)throw new Error('Um ou mais testes puros da escala por destino falharam: '+JSON.stringify(result));
 return result;
}

/** Reconcilia fila persistida com o estado efetivo das ofertas na planilha. */
function FT_AUTO_RECONCILIAR_FILA_(opId,q){
 const sh=getSheet_('PARTICIPACAO_OPERACOES'),m=FT_AUTO_prepararCabecalhosDestino_(sh),rows=sh.getDataRange().getValues(),agenda=FT_AUTO_agendaAtual_(opId);
 let accepted=0,pending=[];
 rows.slice(1).forEach((r,i)=>{
  if(String(r[m.OPERACAO_ID]||'')!==String(opId))return;
  let st=String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase();
  if(st==='OFERTADA'&&!FT_AUTO_agendaOfertaIgual_(r,m,agenda)){
   sh.getRange(i+2,m.STATUS_PARTICIPACAO+1).setValue('CANCELADA_REPROGRAMACAO');
   if(m.RESPONDIDA_EM!==undefined)sh.getRange(i+2,m.RESPONDIDA_EM+1).setValue(new Date());
   r[m.STATUS_PARTICIPACAO]='CANCELADA_REPROGRAMACAO';st='CANCELADA_REPROGRAMACAO';
   if(typeof FT_CONV_appendEvent_==='function')FT_CONV_appendEvent_({tipo:'OFERTA_CANCELADA_REPROGRAMACAO',operacaoId:opId,motoristaId:r[m.MOTORISTA_ID],conjuntoId:r[m.CONJUNTO_ID],anterior:'OFERTADA',nova:st,motivo:'Data ou janela da operação foi alterada; oferta anterior cancelada para nova convocação.',autor:'MOTOR_RECONCILIACAO',ofertaId:r[m.ID]});
  }
  if(st==='EXPIRADA')st='NAO_RESPONDEU';
  if(st==='OFERTADA'){
   const ex=r[m.EXPIRA_EM] instanceof Date?r[m.EXPIRA_EM].getTime():new Date(r[m.EXPIRA_EM]).getTime();
   if(!isFinite(ex)||ex<=Date.now()){
    sh.getRange(i+2,m.STATUS_PARTICIPACAO+1).setValue('NAO_RESPONDEU');
    if(m.RESPONDIDA_EM!==undefined&&!r[m.RESPONDIDA_EM])sh.getRange(i+2,m.RESPONDIDA_EM+1).setValue(new Date());
    st='NAO_RESPONDEU';r[m.STATUS_PARTICIPACAO]='NAO_RESPONDEU';FT_colocarMotoristaNoFinalDaFila_(r[m.MOTORISTA_ID],'não respondeu em 6 horas');
    if(typeof FT_CONV_appendEvent_==='function')FT_CONV_appendEvent_({tipo:'OFERTA_EXPIRADA',operacaoId:opId,motoristaId:r[m.MOTORISTA_ID],conjuntoId:r[m.CONJUNTO_ID],anterior:'OFERTADA',nova:'NAO_RESPONDEU',motivo:'Não respondeu em 6 horas; motorista reposicionado ao final da fila.',autor:'MOTOR_RECONCILIACAO',ofertaId:r[m.ID]});
   }
  }
  if(String(r[m.ORIGEM_OFERTA]||'')!=='FILA_AUTOMATICA')return;
  if(st==='ACEITA'||st==='ATIVO'){accepted++;return;}
  if(st==='OFERTADA')pending.push(String(r[m.ID]||''));
 });
 if(Array.isArray(q.destinos)&&q.destinos.length){
  q.destinos.forEach(g=>{
   const related=rows.slice(1).filter(r=>String(r[m.OPERACAO_ID]||'')===String(opId)&&String(r[m.DESTINO_OPERACAO_ID]||'')===String(g.id));
   g.aceitas=related.filter(r=>['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase())).length;
   g.pendentes=related.filter(r=>String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase()==='OFERTADA'&&FT_AUTO_agendaOfertaIgual_(r,m,agenda)).map(r=>String(r[m.ID]||''));
  });
  q.aceitas=q.destinos.reduce((n,g)=>n+Number(g.aceitas||0),0);q.pendentes=q.destinos.reduce((a,g)=>a.concat(g.pendentes||[]),[]);
  q.cursor=q.destinos.reduce((n,g)=>n+Number(g.cursor||0),0);
  const allAccepted=q.destinos.every(g=>Number(g.aceitas||0)>=Number(g.vagas||0));
  const allExhausted=q.destinos.every(g=>!(g.pendentes||[]).length&&Number(g.cursor||0)>=(g.lista||[]).length);
  if(allAccepted||allExhausted){q.status='CONCLUIDA';q.concluidaEm=q.concluidaEm||new Date().toISOString();q.motivoConclusao=allAccepted?'VAGAS_PREENCHIDAS':'FILA_ESGOTADA';}
  return q;
 }
 q.aceitas=accepted;q.pendentes=pending;
 if(accepted>=Number(q.vagas||0)||(!pending.length&&Number(q.cursor||0)>=((q.lista||[]).length))){
  q.status='CONCLUIDA';q.concluidaEm=q.concluidaEm||new Date().toISOString();q.motivoConclusao=accepted>=Number(q.vagas||0)?'VAGAS_PREENCHIDAS':'FILA_ESGOTADA';
 }
 return q;
}

function FT_AUTO_AGENDAR_LEMBRETES_EMAIL_(){
 if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='FT_processarLembretesEmailConvocacao_'))
  ScriptApp.newTrigger('FT_processarLembretesEmailConvocacao_').timeBased().everyHours(1).create();
}
function FT_processarLembretesEmailConvocacao_(){
 const sh=getSheet_('PARTICIPACAO_OPERACOES'),m=FT_AUTO_prepararCabecalhosAgenda_(sh),rows=sh.getDataRange().getValues();
 FT_AUTO_enviarLembretesEmail_(sh,m,rows);
 const pending=rows.slice(1).some(r=>String(r[m.STATUS_PARTICIPACAO]||'').toUpperCase()==='OFERTADA'&&(()=>{const x=r[m.EXPIRA_EM] instanceof Date?r[m.EXPIRA_EM].getTime():new Date(r[m.EXPIRA_EM]).getTime();return isFinite(x)&&x>Date.now();})());
 if(!pending)ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='FT_processarLembretesEmailConvocacao_').forEach(t=>ScriptApp.deleteTrigger(t));
}
function FT_AUTO_enviarLembretesEmail_(sh,m,rows){
 const props=PropertiesService.getScriptProperties(),now=Date.now();
 const ds=getSheet_('MOTORISTAS'),dm=FT_AUTO_MAP_(ds),dv=ds.getDataRange().getValues(),emails={};
 dv.slice(1).forEach(r=>{const id=String(r[dm.ID]||'').trim();if(id)emails[id]=String(dm.EMAIL!==undefined?r[dm.EMAIL]||'':'').trim();});
 rows.slice(1).forEach(r=>{
  if(String(r[m.STATUS_PARTICIPACAO]||'').toUpperCase()!=='OFERTADA')return;
  const exp=r[m.EXPIRA_EM] instanceof Date?r[m.EXPIRA_EM].getTime():new Date(r[m.EXPIRA_EM]).getTime();
  const sentRaw=m.OFERTADA_EM!==undefined?r[m.OFERTADA_EM]:r[m.CRIADO_EM];
  const sent=sentRaw instanceof Date?sentRaw.getTime():new Date(sentRaw).getTime();
  if(!isFinite(exp)||exp<=now||!isFinite(sent)||now-sent<3600000)return;
  const email=emails[String(r[m.MOTORISTA_ID]||'').trim()];if(!email||email.indexOf('@')<1)return;
  const key='FT_OFFER_EMAIL_REMINDER_'+String(r[m.ID]||'').replace(/[^A-Za-z0-9]/g,'_');
  const last=Number(props.getProperty(key)||0);if(now-last<3600000)return;
  const os=getSheet_('OPERACOES'),om=FT_AUTO_MAP_(os),ov=os.getDataRange().getValues();
  const op=ov.slice(1).find(x=>String(x[om.ID]||'')===String(r[m.OPERACAO_ID]||''));
  const name=op&&om.NOME_OPERACAO!==undefined?String(op[om.NOME_OPERACAO]||'Operação Full Time'):'Operação Full Time';
  const url=ScriptApp.getService().getUrl();
  MailApp.sendEmail({to:email,subject:'Lembrete de convocação — '+name,body:'Você tem uma convocação aguardando resposta para a operação '+name+'. Acesse o Portal do Motorista para aceitar ou recusar. O prazo total é de 6 horas.'+(url?'\n\nPortal: '+url:'')+'\n\nMensagem automática.'});
  props.setProperty(key,String(now));
 });
}
function FT_AUTO_PROCESSAR_GRUPOS_(opId,q,sh,m,rows,agenda){
 let created=0;
 (q.destinos||[]).slice().sort((a,b)=>(Number(b.volume||0)/Math.max(1,Number(b.vagas||0)))-(Number(a.volume||0)/Math.max(1,Number(a.vagas||0)))).forEach(g=>{
  let accepted=0,pending=[];
  rows.slice(1).forEach((r,i)=>{
   if(String(r[m.OPERACAO_ID]||'')!==String(opId)||String(r[m.DESTINO_OPERACAO_ID]||'')!==String(g.id))return;
   let st=String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase();
   if(st==='OFERTADA'&&!FT_AUTO_agendaOfertaIgual_(r,m,agenda)){
    sh.getRange(i+2,m.STATUS_PARTICIPACAO+1).setValue('CANCELADA_REPROGRAMACAO');r[m.STATUS_PARTICIPACAO]='CANCELADA_REPROGRAMACAO';
    if(m.RESPONDIDA_EM!==undefined)sh.getRange(i+2,m.RESPONDIDA_EM+1).setValue(new Date());
    FT_CONV_appendEvent_({tipo:'OFERTA_CANCELADA_REPROGRAMACAO',operacaoId:opId,motoristaId:r[m.MOTORISTA_ID],conjuntoId:r[m.CONJUNTO_ID],anterior:'OFERTADA',nova:'CANCELADA_REPROGRAMACAO',motivo:'Agenda alterada; oferta anterior cancelada.',autor:'MOTOR_AUTOMATICO',ofertaId:r[m.ID]});return;
   }
   if(st==='OFERTADA'){
    const raw=r[m.EXPIRA_EM],expiry=raw instanceof Date?raw.getTime():new Date(raw).getTime();
    if(!isFinite(expiry)||expiry<=Date.now()){
     sh.getRange(i+2,m.STATUS_PARTICIPACAO+1).setValue('NAO_RESPONDEU');r[m.STATUS_PARTICIPACAO]='NAO_RESPONDEU';
     if(m.RESPONDIDA_EM!==undefined&&!r[m.RESPONDIDA_EM])sh.getRange(i+2,m.RESPONDIDA_EM+1).setValue(new Date());
     FT_colocarMotoristaNoFinalDaFila_(r[m.MOTORISTA_ID],'não respondeu em 6 horas');
     FT_CONV_appendEvent_({tipo:'OFERTA_EXPIRADA',operacaoId:opId,motoristaId:r[m.MOTORISTA_ID],conjuntoId:r[m.CONJUNTO_ID],anterior:'OFERTADA',nova:'NAO_RESPONDEU',motivo:'Prazo de 6 horas expirado; motorista movido ao fim da fila.',autor:'MOTOR_AUTOMATICO',ofertaId:r[m.ID]});return;
    }
    pending.push(String(r[m.ID]||''));return;
   }
   if(['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(st))accepted++;
  });
  g.aceitas=accepted;g.pendentes=pending;
  while(g.aceitas+g.pendentes.length<Number(g.vagas||0)&&g.cursor<(g.lista||[]).length){
   const candidate=g.lista[g.cursor++];
   const already=rows.slice(1).some(r=>String(r[m.OPERACAO_ID]||'')===String(opId)&&String(r[m.MOTORISTA_ID]||'')===String(candidate.motoristaId)&&['NAO_RESPONDEU','EXPIRADA','RECUSADA','CANCELADA_ADMIN','CANCELADA_SUBSTITUICAO','CANCELADA_REPROGRAMACAO','CANCELADA_OPERACAO','CANCELADA_REDUCAO_VAGAS','ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase())&&String(r[m.DESTINO_OPERACAO_ID]||'')===String(g.id));
   if(already)continue;
   const busy=rows.slice(1).some(r=>{
    const st=String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase();
    if(!['OFERTADA','ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(st))return false;
    if(st==='OFERTADA'){const raw=r[m.EXPIRA_EM],expiry=raw instanceof Date?raw.getTime():new Date(raw).getTime();if(!isFinite(expiry)||expiry<=Date.now())return false;}
    return String(r[m.CONJUNTO_ID]||'')===String(candidate.conjuntoId)||String(r[m.MOTORISTA_ID]||'')===String(candidate.motoristaId);
   });
   if(busy)continue;
   const now=new Date(),id='OFT-'+Utilities.getUuid(),row=new Array(sh.getLastColumn()).fill('');
   const fields={ID:id,CRIADO_EM:now,OPERACAO_ID:opId,CONJUNTO_ID:candidate.conjuntoId,MOTORISTA_ID:candidate.motoristaId,STATUS_PARTICIPACAO:'OFERTADA',INICIO_EM:'',SAIDA_EM:'',RETORNO_EM:'',TONELADAS_MOVIMENTADAS:0,VIAGENS_CONCLUIDAS:0,MOTIVO:'Convocação automática para '+g.nome+' — posição '+candidate.posicao+'. Responda em até 6 horas.',REGISTRADO_POR:'MOTOR_AUTOMATICO',OFERTADA_EM:now,RESPONDIDA_EM:'',EXPIRA_EM:new Date(now.getTime()+FT_AUTO_TTL_),ORIGEM_OFERTA:'FILA_AUTOMATICA',OBSERVACOES_OFERTA:'Destino definido pela escala por peso. A oferta depende de aceite do motorista.',DATA_OPERACAO_OFERTA:agenda.data,HORARIO_OPERACAO_OFERTA:agenda.horario,JANELA_FIM_OFERTA:agenda.fim,DESTINO_OPERACAO_ID:g.id,DESTINO_OPERACAO_NOME:g.nome};
   Object.keys(fields).forEach(k=>{if(m[k]!==undefined)row[m[k]]=fields[k];});
   sh.appendRow(row);rows.push(row);g.pendentes.push(id);created++;
   FT_CONV_appendEvent_({tipo:'OFERTA_ENVIADA',operacaoId:opId,motoristaId:candidate.motoristaId,conjuntoId:candidate.conjuntoId,anterior:'',nova:'OFERTADA',motivo:'Fila automática por destino '+g.nome+'; posição '+candidate.posicao+'.',autor:'MOTOR_AUTOMATICO',ofertaId:id});
  }
 });
 q.aceitas=(q.destinos||[]).reduce((n,g)=>n+Number(g.aceitas||0),0);
 q.pendentes=(q.destinos||[]).reduce((a,g)=>a.concat(g.pendentes||[]),[]);
 q.cursor=(q.destinos||[]).reduce((n,g)=>n+Number(g.cursor||0),0);
 const allAccepted=(q.destinos||[]).every(g=>Number(g.aceitas||0)>=Number(g.vagas||0));
 const allExhausted=(q.destinos||[]).every(g=>!g.pendentes.length&&Number(g.cursor||0)>=(g.lista||[]).length);
 if(allAccepted||allExhausted){q.status='CONCLUIDA';q.concluidaEm=q.concluidaEm||new Date().toISOString();q.motivoConclusao=allAccepted?'VAGAS_PREENCHIDAS':'FILA_ESGOTADA';}
 return created;
}

function FT_processarFilasConvocacaoAutomatica(){
 const lock=LockService.getScriptLock();if(!lock.tryLock(10000))return {ok:false,bloqueado:true};
 try{
  const queues=FT_AUTO_READ_(),sh=getSheet_('PARTICIPACAO_OPERACOES'),m=FT_AUTO_prepararCabecalhosDestino_(sh),rows=sh.getDataRange().getValues();let created=0;
  FT_AUTO_enviarLembretesEmail_(sh,m,rows);
  Object.keys(queues).forEach(opId=>{
   const q=queues[opId];if(!q||q.status!=='EM_ANDAMENTO')return;const agenda=FT_AUTO_agendaAtual_(opId);let pending=[];
   if(Array.isArray(q.destinos)&&q.destinos.length){created+=FT_AUTO_PROCESSAR_GRUPOS_(opId,q,sh,m,rows,agenda);return;}
   q.pendentes.forEach(id=>{
    const n=rows.findIndex((r,i)=>i>0&&String(r[m.ID])===id);if(n<1)return;const r=rows[n];let st=String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase();
    if(st==='OFERTADA'&&!FT_AUTO_agendaOfertaIgual_(r,m,agenda)){
      sh.getRange(n+1,m.STATUS_PARTICIPACAO+1).setValue('CANCELADA_REPROGRAMACAO');r[m.STATUS_PARTICIPACAO]='CANCELADA_REPROGRAMACAO';
      if(m.RESPONDIDA_EM!==undefined)sh.getRange(n+1,m.RESPONDIDA_EM+1).setValue(new Date());
      FT_CONV_appendEvent_({tipo:'OFERTA_CANCELADA_REPROGRAMACAO',operacaoId:opId,motoristaId:r[m.MOTORISTA_ID],conjuntoId:r[m.CONJUNTO_ID],anterior:'OFERTADA',nova:'CANCELADA_REPROGRAMACAO',motivo:'Data ou janela da operação alterada; oferta anterior cancelada.',autor:'MOTOR_AUTOMATICO',ofertaId:id});return;
    }
    if(st==='ATIVO'||st==='ACEITA'){q.aceitas++;return;}
    if(['RECUSADA','EXPIRADA','NAO_RESPONDEU','RETORNOU'].includes(st))return;
    if(st!=='OFERTADA')return;
    const ex=r[m.EXPIRA_EM] instanceof Date?r[m.EXPIRA_EM].getTime():new Date(r[m.EXPIRA_EM]).getTime();
    if(!isFinite(ex)||ex<=Date.now()){
      sh.getRange(n+1,m.STATUS_PARTICIPACAO+1).setValue('NAO_RESPONDEU');r[m.STATUS_PARTICIPACAO]='NAO_RESPONDEU';
      if(m.RESPONDIDA_EM!==undefined&&!r[m.RESPONDIDA_EM])sh.getRange(n+1,m.RESPONDIDA_EM+1).setValue(new Date());
      FT_colocarMotoristaNoFinalDaFila_(r[m.MOTORISTA_ID],'não respondeu em 6 horas');
      if(typeof FT_CONV_appendEvent_==='function')FT_CONV_appendEvent_({tipo:'OFERTA_EXPIRADA',operacaoId:opId,motoristaId:r[m.MOTORISTA_ID],conjuntoId:r[m.CONJUNTO_ID],anterior:'OFERTADA',nova:'NAO_RESPONDEU',motivo:'Não respondeu em 6 horas; motorista reposicionado ao final da fila.',autor:'MOTOR_AUTOMATICO',ofertaId:id});
      return;
    }
    pending.push(id);
   });
   q.pendentes=pending;
   while(q.aceitas+q.pendentes.length<q.vagas&&q.cursor<q.lista.length){
    const c=q.lista[q.cursor++];
    const alreadyInOperation=rows.slice(1).some(r=>String(r[m.OPERACAO_ID]||'')===String(opId)&&String(r[m.MOTORISTA_ID]||'')===String(c.motoristaId)&&['NAO_RESPONDEU','EXPIRADA','RECUSADA','ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase())&&FT_AUTO_agendaOfertaIgual_(r,m,agenda));
    if(alreadyInOperation)continue;
    const busy=rows.slice(1).some(r=>{
      const st=String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase();
      if(!['OFERTADA','ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(st))return false;
      if(st==='OFERTADA'){const raw=r[m.EXPIRA_EM],expiry=raw instanceof Date?raw.getTime():new Date(raw).getTime();if(!isFinite(expiry)||expiry<=Date.now())return false;}
      return String(r[m.CONJUNTO_ID]||'')===String(c.conjuntoId)||String(r[m.MOTORISTA_ID]||'')===String(c.motoristaId);
    });
    if(busy)continue;
    const now=new Date(),id='OFT-'+Utilities.getUuid(),row=new Array(sh.getLastColumn()).fill('');
    const fields={ID:id,CRIADO_EM:now,OPERACAO_ID:opId,CONJUNTO_ID:c.conjuntoId,MOTORISTA_ID:c.motoristaId,STATUS_PARTICIPACAO:'OFERTADA',INICIO_EM:'',SAIDA_EM:'',RETORNO_EM:'',TONELADAS_MOVIMENTADAS:0,VIAGENS_CONCLUIDAS:0,MOTIVO:'Convocação automática — posição '+c.posicao+'. Responda em até 6 horas.',REGISTRADO_POR:'MOTOR_AUTOMATICO',OFERTADA_EM:now,RESPONDIDA_EM:'',EXPIRA_EM:new Date(now.getTime()+FT_AUTO_TTL_),ORIGEM_OFERTA:'FILA_AUTOMATICA',OBSERVACOES_OFERTA:'Reposição automática em caso de recusa ou expiração.',DATA_OPERACAO_OFERTA:agenda.data,HORARIO_OPERACAO_OFERTA:agenda.horario,JANELA_FIM_OFERTA:agenda.fim};
    Object.keys(fields).forEach(k=>{if(m[k]!==undefined)row[m[k]]=fields[k];});
    sh.appendRow(row);rows.push(row);q.pendentes.push(id);created++;
    FT_CONV_appendEvent_({tipo:'OFERTA_ENVIADA',operacaoId:opId,motoristaId:c.motoristaId,conjuntoId:c.conjuntoId,anterior:'',nova:'OFERTADA',motivo:'Fila automática, posição '+c.posicao+', prazo de 6 horas.',autor:'MOTOR_AUTOMATICO',ofertaId:id});
   }
   if(q.aceitas>=q.vagas||(!q.pendentes.length&&q.cursor>=q.lista.length)){q.status='CONCLUIDA';q.concluidaEm=new Date().toISOString();q.motivoConclusao=q.aceitas>=q.vagas?'VAGAS_PREENCHIDAS':'FILA_ESGOTADA';}
  });
  FT_AUTO_WRITE_(queues);
  if(!Object.keys(queues).some(k=>queues[k].status==='EM_ANDAMENTO'))ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='FT_processarFilasConvocacaoAutomatica').forEach(t=>ScriptApp.deleteTrigger(t));
  return {ok:true,ofertasCriadas:created};
 }finally{lock.releaseLock();}
}

/** Executar uma vez pelo editor Apps Script para regularizar ofertas OFERTADA cujo prazo já venceu. Preserva as linhas e o histórico. */
function FT_reconciliarOfertasExpiradasFullTime(){
 const lock=LockService.getScriptLock();lock.waitLock(20000);
 try{
  const sh=getSheet_('PARTICIPACAO_OPERACOES'),m=FT_AUTO_MAP_(sh),rows=sh.getDataRange().getValues(),now=Date.now(),stamp=new Date();
  ['ID','OPERACAO_ID','MOTORISTA_ID','CONJUNTO_ID','STATUS_PARTICIPACAO','EXPIRA_EM'].forEach(k=>{if(m[k]===undefined)throw new Error('Coluna '+k+' ausente em PARTICIPACAO_OPERACOES.');});
  let expired=0;
  rows.slice(1).forEach((r,i)=>{
   if(String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase()!=='OFERTADA')return;
   const raw=r[m.EXPIRA_EM],ex=raw instanceof Date?raw.getTime():new Date(raw).getTime();
   if(isFinite(ex)&&ex>now)return;
   sh.getRange(i+2,m.STATUS_PARTICIPACAO+1).setValue('NAO_RESPONDEU');
   if(m.RESPONDIDA_EM!==undefined)sh.getRange(i+2,m.RESPONDIDA_EM+1).setValue(stamp);
   FT_colocarMotoristaNoFinalDaFila_(r[m.MOTORISTA_ID],'não respondeu em 6 horas');
   if(typeof FT_CONV_appendEvent_==='function')FT_CONV_appendEvent_({tipo:'OFERTA_EXPIRADA',operacaoId:r[m.OPERACAO_ID],motoristaId:r[m.MOTORISTA_ID],conjuntoId:r[m.CONJUNTO_ID],anterior:'OFERTADA',nova:'NAO_RESPONDEU',motivo:'Não respondeu em 6 horas; motorista reposicionado ao final da fila.',autor:'SISTEMA_RECONCILIACAO',ofertaId:r[m.ID]});
   expired++;
  });
  const queues=FT_AUTO_READ_();
  Object.keys(queues).forEach(opId=>{const q=queues[opId];if(q&&q.status==='EM_ANDAMENTO')FT_AUTO_RECONCILIAR_FILA_(opId,q);});
  FT_AUTO_WRITE_(queues);
  if(!Object.keys(queues).some(k=>queues[k]?.status==='EM_ANDAMENTO'))ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='FT_processarFilasConvocacaoAutomatica').forEach(t=>ScriptApp.deleteTrigger(t));
  return {sucesso:true,ofertasSemRespostaRegularizadas:expired,filasConcluidas:Object.values(queues).filter(q=>q?.status==='CONCLUIDA').length,aviso:'Nenhuma linha foi excluída; somente status de ofertas com prazo vencido foram atualizados.'};
 }finally{lock.releaseLock();}
}

function FT_AUTO_CANCELAR_OPERACAO_(opId,motivo){
 const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{
  const queues=FT_AUTO_READ_(),q=queues[String(opId)];
  if(q&&q.status==='EM_ANDAMENTO'){q.status='CANCELADA';q.canceladaEm=new Date().toISOString();q.motivoCancelamento=String(motivo||'Operação cancelada');q.pendentes=[];FT_AUTO_WRITE_(queues);}
  const sh=getSheet_('PARTICIPACAO_OPERACOES'),m=FT_AUTO_MAP_(sh),rows=sh.getDataRange().getValues(),now=new Date();let cancelled=0;
  rows.slice(1).forEach((r,i)=>{if(String(r[m.OPERACAO_ID]||'')!==String(opId)||String(r[m.STATUS_PARTICIPACAO]||'').toUpperCase()!=='OFERTADA')return;sh.getRange(i+2,m.STATUS_PARTICIPACAO+1).setValue('CANCELADA_OPERACAO');if(m.RESPONDIDA_EM!==undefined)sh.getRange(i+2,m.RESPONDIDA_EM+1).setValue(now);if(m.MOTIVO!==undefined)sh.getRange(i+2,m.MOTIVO+1).setValue('Operação cancelada: '+String(motivo||''));cancelled++;});
  const current=FT_AUTO_READ_();if(!Object.keys(current).some(k=>current[k]&&current[k].status==='EM_ANDAMENTO'))ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='FT_processarFilasConvocacaoAutomatica').forEach(t=>ScriptApp.deleteTrigger(t));
  return {ok:true,ofertasCanceladas:cancelled};
 }finally{lock.releaseLock();}
}
function FT_statusConvocacaoAutomaticaFullTime(token,opId){const u=obterSessao_(token);exigirAdmin_(u);const q=FT_AUTO_READ_()[String(opId)];if(!q)return {ativa:false,status:'NAO_INICIADA'};return {ativa:q.status==='EM_ANDAMENTO',status:q.status,vagas:q.vagas,aceitas:q.aceitas,pendentes:(q.pendentes||[]).length,filaRestante:(q.lista||[]).length-Number(q.cursor||0),destinos:(q.destinos||[]).map(g=>({destinoId:g.id,nome:g.nome,vagas:g.vagas,aceitas:g.aceitas||0,pendentes:(g.pendentes||[]).length,filaRestante:(g.lista||[]).length-Number(g.cursor||0)}))};}
/** Ponto de entrada público para executar os testes puros pelo editor do Apps Script. */
function EXECUTAR_TESTES_PUROS_ESCALA_DESTINO(){
  return FT_EXECUTAR_TESTES_PUROS_ESCALA_DESTINO_();
}

/**
 * Diagnóstico operacional SOMENTE LEITURA da escala por destino.
 * Não grava quotas, não persiste filas, não cria gatilhos, não cria ofertas e não envia mensagens.
 * Executar passando token administrativo e ID da operação de HOMOLOGAÇÃO.
 */
function FT_DIAGNOSTICAR_DISTRIBUICAO_REAL_DESTINOS(token, operacaoId) {
  var session = obterSessao_(token);
  exigirAdmin_(session);
  operacaoId = texto_(operacaoId, 100);
  if (!operacaoId) throw new Error('Informe o ID da operação de homologação.');

  var opSheet = getSheet_('OPERACOES');
  var opMap = FT_AUTO_MAP_(opSheet);
  var opRows = opSheet.getDataRange().getValues();
  var op = opRows.slice(1).find(function(r) { return String(r[opMap.ID] || '') === operacaoId; });
  if (!op) throw new Error('Operação não encontrada.');
  var status = String(op[opMap.STATUS] || '').trim().toUpperCase();
  if (status !== 'ABERTA' && status !== 'EM_ANDAMENTO') throw new Error('A operação precisa estar ABERTA ou EM_ANDAMENTO.');

  var destSheet = getSheet_('DESTINOS_OPERACAO');
  var destMap = FT_AUTO_MAP_(destSheet);
  ['ID','OPERACAO_ID','VOLUME_PREVISTO_TONELADAS','MOTORISTAS_NECESSARIOS'].forEach(function(k) {
    if (destMap[k] === undefined) throw new Error('Coluna obrigatória ausente em DESTINOS_OPERACAO: ' + k + '. Diagnóstico interrompido sem alterações.');
  });
  var destRows = destSheet.getDataRange().getValues().slice(1).filter(function(r) {
    return String(r[destMap.OPERACAO_ID] || '') === operacaoId;
  });
  if (!destRows.length) throw new Error('A operação não possui destinos cadastrados.');

  var partsSheet = getSheet_('PARTICIPACAO_OPERACOES');
  var partsMap = FT_AUTO_MAP_(partsSheet);
  ['OPERACAO_ID','DESTINO_OPERACAO_ID','STATUS_PARTICIPACAO','EXPIRA_EM','MOTORISTA_ID','CONJUNTO_ID'].forEach(function(k) {
    if (partsMap[k] === undefined) throw new Error('Coluna obrigatória ausente em PARTICIPACAO_OPERACOES: ' + k + '. Diagnóstico interrompido sem alterações.');
  });
  var parts = partsSheet.getDataRange().getValues().slice(1);
  var agenda = FT_AUTO_agendaAtual_(operacaoId);
  var groups = destRows.map(function(r) {
    var id = String(r[destMap.ID] || '');
    var quotaRaw = r[destMap.MOTORISTAS_NECESSARIOS];
    var quota = quotaRaw === '' || quotaRaw === null ? NaN : Number(quotaRaw);
    if (!id) throw new Error('Destino sem ID. Diagnóstico interrompido.');
    if (!Number.isInteger(quota) || quota < 0 || quota > 40) throw new Error('Defina uma quantidade inteira entre 0 e 40 em MOTORISTAS_NECESSARIOS para todos os destinos. Destino: ' + id);
    var related = parts.filter(function(p) {
      return String(p[partsMap.OPERACAO_ID] || '') === operacaoId &&
        String(p[partsMap.DESTINO_OPERACAO_ID] || '') === id;
    });
    var accepted = related.filter(function(p) {
      return ['ACEITA','ATIVO','SAIU','EM_VIAGEM','RETORNOU'].includes(String(p[partsMap.STATUS_PARTICIPACAO] || '').trim().toUpperCase());
    }).length;
    var pending = related.filter(function(p) {
      if (String(p[partsMap.STATUS_PARTICIPACAO] || '').trim().toUpperCase() !== 'OFERTADA') return false;
      if (!FT_AUTO_agendaOfertaIgual_(p, partsMap, agenda)) return false;
      var raw = p[partsMap.EXPIRA_EM];
      var exp = raw instanceof Date ? raw.getTime() : new Date(raw).getTime();
      return isFinite(exp) && exp > Date.now();
    }).length;
    return {
      id: id,
      nome: [String(r[destMap.CLIENTE_DESTINO] || ''), String(r[destMap.LOCAL_ENTREGA] || '')].filter(Boolean).join(' — '),
      volume: Number(r[destMap.VOLUME_PREVISTO_TONELADAS] || 0),
      vagas: quota,
      aceitas: accepted,
      pendentes: pending,
      remaining: Math.max(0, quota - accepted - pending),
      lista: [],
      cursor: 0
    };
  });
  var totalVagas = groups.reduce(function(n,g) { return n + g.vagas; }, 0);
  if (totalVagas < 1 || totalVagas > 40) throw new Error('A soma das vagas planejadas deve ficar entre 1 e 40.');

  var allCandidates = ordenarCandidatosOperacaoFullTime(token, operacaoId);
  var eligible = allCandidates.filter(function(c) { return c.eligible === true; });
  var seenDrivers = new Set();
  var uniqueEligible = eligible.filter(function(c) {
    var id = String(c.driverId || '');
    if (!id || seenDrivers.has(id)) return false;
    seenDrivers.add(id);
    return true;
  });
  var remainingTotal = groups.reduce(function(n,g) { return n + g.remaining; }, 0);
  var enough = uniqueEligible.length >= remainingTotal;
  var simulated = null;
  if (remainingTotal > 0 && enough) {
    var candidates = uniqueEligible.map(function(c) {
      return {id:String(c.id),driverId:String(c.driverId),driverName:String(c.driverName || ''),capacity:Number(c.capacity || 0),posicao:c.posicao};
    });
    simulated = FT_AUTO_distribuirCandidatosPorDestino_(groups, candidates);
  }
  var result = {
    ok: remainingTotal === 0 || enough,
    modo: 'SOMENTE_LEITURA_SEM_GRAVACAO_SEM_FILA_SEM_GATILHO_SEM_OFERTA_SEM_EMAIL',
    operacaoId: operacaoId,
    statusOperacao: status,
    destinos: groups.map(function(g) {
      return {
        destinoId:g.id,
        nome:g.nome,
        vagasPlanejadas:g.vagas,
        aceitas:g.aceitas,
        ofertasPendentes:g.pendentes,
        vagasRestantes:g.remaining,
        volumePrevisto:g.volume,
        motoristasSimulados:g.lista.length,
        semExcederVagas:g.lista.length <= g.remaining
      };
    }),
    totalVagasPlanejadas:totalVagas,
    vagasAindaAbertas:remainingTotal,
    conjuntosElegiveis:eligible.length,
    motoristasElegiveisUnicos:uniqueEligible.length,
    candidatosInsuficientes:!enough,
    distribuicaoSimuladaSemDuplicidade:simulated ? new Set(groups.flatMap(function(g){return g.lista.map(function(c){return c.driverId;});})).size === simulated.candidatosDistribuidos : remainingTotal === 0,
    ofertasCriadas:0,
    dadosAlterados:false
  };
  Logger.log('FT_DIAGNOSTICO_DISTRIBUICAO_REAL_DESTINOS ' + JSON.stringify(result));
  return result;
}

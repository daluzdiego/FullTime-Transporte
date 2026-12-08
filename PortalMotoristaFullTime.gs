/**
 * FULL TIME — Portal seguro do motorista
 * O vínculo do motorista é obtido da sessão autenticada, nunca do navegador.
 */
function exigirMotorista_(session) {
  if (!session || String(session.perfil || '').toUpperCase() !== 'MOTORISTA')
    throw new Error('Acesso restrito ao portal do motorista.');
  if (!session.motoristaId) throw new Error('Esta conta ainda não está vinculada a um cadastro de motorista.');
  return String(session.motoristaId);
}

function FT_MOTORISTA_headerMap_(sh) {
  const headers=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0], map={};
  headers.forEach((v,i)=>{const k=String(v||'').trim().toUpperCase();if(k&&!Object.prototype.hasOwnProperty.call(map,k))map[k]=i;});
  return map;
}

/**
 * Converte valores retornados ao navegador para tipos aceitos pelo google.script.run.
 * Objetos Date não podem atravessar o limite Apps Script -> navegador.
 */
function FT_MOTORISTA_serializarValor_(value) {
  if (value instanceof Date) {
    if (!isFinite(value.getTime())) return '';
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss");
  }
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return String(value);
}

function obterPortalMotoristaFullTime(token) {
  const session=obterSessao_(token), motoristaId=exigirMotorista_(session);
  const parts=getSheet_('PARTICIPACAO_OPERACOES');
  const required=['DATA_OPERACAO_OFERTA','HORARIO_OPERACAO_OFERTA','JANELA_FIM_OFERTA','DESTINO_OPERACAO_ID','DESTINO_OPERACAO_NOME'];
  const have=new Set(parts.getRange(1,1,1,parts.getLastColumn()).getDisplayValues()[0].map(v=>String(v||'').trim().toUpperCase()));
  const missing=required.filter(h=>!have.has(h));if(missing.length)parts.getRange(1,parts.getLastColumn()+1,1,missing.length).setValues([missing]);
  const pmap=FT_MOTORISTA_headerMap_(parts);
  const rows=parts.getDataRange().getValues();
  const own=rows.slice(1).filter(r=>String(r[pmap.MOTORISTA_ID]||'').trim()===motoristaId);
  const driverRecord=listarRegistros_('MOTORISTAS').find(d=>String(d.id||'').trim()===motoristaId);
  if(!driverRecord)throw new Error('O usuário está vinculado ao motorista '+motoristaId+', mas esse ID não foi encontrado na guia MOTORISTAS. Corrija MOTORISTA_ID na guia USUARIOS.');
  const driverFields=driverRecord.camposPorNome||{};
  const driverName=String(driverFields.NOME_COMPLETO||driverRecord.nome||session.nome||'Motorista');
  const opsSheet=getSheet_('OPERACOES'), omap=FT_MOTORISTA_headerMap_(opsSheet), opRows=opsSheet.getDataRange().getValues();
  const ops={};
  opRows.slice(1).forEach(r=>{ops[String(r[omap.ID]||'')]={
    id:String(r[omap.ID]||''),status:String(r[omap.STATUS]||''),data:FT_MOTORISTA_serializarValor_(r[omap.DATA_OPERACAO]),
    cliente:String(r[omap.CLIENTE]||''),nome:String(r[omap.NOME_OPERACAO]||''),
    origem:String(r[omap.ORIGEM]||''),destino:String(r[omap.DESTINO]||''),
    produto:String(r[omap.PRODUTO_SERVICO]||''),distanciaKm:r[omap.DISTANCIA_KM]||'',
    dataEntrega:FT_MOTORISTA_serializarValor_(r[omap.DATA_ENTREGA]),janelaInicio:FT_MOTORISTA_serializarValor_(r[omap.JANELA_INICIO]),janelaFim:FT_MOTORISTA_serializarValor_(r[omap.JANELA_FIM]),
    tempoEstimadoHoras:r[omap.TEMPO_ESTIMADO_HORAS]||'',volume:Number(r[omap.VOLUME_TOTAL_TONELADAS]||0)
  };});
  const now=Date.now(), offers=own.map(r=>{
    const op=ops[String(r[pmap.OPERACAO_ID]||'')]||{};
    const snapDate=String(r[pmap.DATA_OPERACAO_OFERTA]||'').slice(0,10),snapStart=String(r[pmap.HORARIO_OPERACAO_OFERTA]||'').trim(),snapEnd=String(r[pmap.JANELA_FIM_OFERTA]||'').trim();
    const currentDate=op.data instanceof Date?Utilities.formatDate(op.data,Session.getScriptTimeZone(),'yyyy-MM-dd'):String(op.data||'').slice(0,10);
    const scheduleChanged=!!snapDate&&(snapDate!==currentDate||snapStart!==String(op.janelaInicio||'').trim()||snapEnd!==String(op.janelaFim||'').trim());
    const expires=r[pmap.EXPIRA_EM] instanceof Date?r[pmap.EXPIRA_EM]:new Date(r[pmap.EXPIRA_EM]);
    let status=String(r[pmap.STATUS_PARTICIPACAO]||'').toUpperCase();
    if(status==='OFERTADA'&&scheduleChanged)status='CANCELADA_REPROGRAMACAO';
    else if(status==='OFERTADA'&&(!isFinite(expires.getTime())||expires.getTime()<=now))status='NAO_RESPONDEU';
    return {
      id:String(r[pmap.ID]||''),operacaoId:String(r[pmap.OPERACAO_ID]||''),status:status,ofertadaEm:FT_MOTORISTA_serializarValor_(r[pmap.OFERTADA_EM]||r[pmap.CRIADO_EM]),
      expiraEm:FT_MOTORISTA_serializarValor_(r[pmap.EXPIRA_EM]),expirada:status==='NAO_RESPONDEU'||status==='EXPIRADA',agendaAlterada:status==='CANCELADA_REPROGRAMACAO',
      observacoes:String((pmap.OBSERVACOES_OFERTA!==undefined?r[pmap.OBSERVACOES_OFERTA]:'')||r[pmap.MOTIVO]||''),
      destinoOperacaoId:String(pmap.DESTINO_OPERACAO_ID!==undefined?r[pmap.DESTINO_OPERACAO_ID]||'':''),destinoOperacaoNome:String(pmap.DESTINO_OPERACAO_NOME!==undefined?r[pmap.DESTINO_OPERACAO_NOME]||'':''),
      operacao:op,conjuntoId:String(r[pmap.CONJUNTO_ID]||'')
    };
  }).filter(o=>o.id).sort((a,b)=>new Date(b.ofertadaEm||0)-new Date(a.ofertadaEm||0));
  const counts={pendentes:offers.filter(o=>o.status==='OFERTADA'&&!o.expirada).length,aceitas:offers.filter(o=>o.status==='ACEITA'||o.status==='ATIVO').length,recusadas:offers.filter(o=>o.status==='RECUSADA').length,expiradas:offers.filter(o=>o.status==='NAO_RESPONDEU'||o.status==='EXPIRADA').length};
  return {user:{nome:driverName,email:session.email,perfil:session.perfil},motoristaId,diagnosticoVinculo:{motoristaId,nomeCadastro:driverName,ofertasVinculadas:own.length,ofertasPendentes:counts.pendentes},ofertas:offers,counts};
}

/**
 * Alias de compatibilidade: versões publicadas do portal podem chamar V2.
 * Mantém o mesmo contrato e as mesmas validações do endpoint canônico.
 */
function obterPortalMotoristaFullTimeV2(token) {
  return obterPortalMotoristaFullTime(token);
}

function responderOfertaMotoristaFullTime(token, ofertaId, resposta, observacao) {
  const session=obterSessao_(token), motoristaId=exigirMotorista_(session);
  ofertaId=texto_(ofertaId,120); resposta=String(resposta||'').trim().toUpperCase();
  if(!ofertaId||!['ACEITA','RECUSADA'].includes(resposta))throw new Error('Resposta inválida.');
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try {
    const sh=getSheet_('PARTICIPACAO_OPERACOES');
    const map=FT_MOTORISTA_headerMap_(sh),rows=sh.getDataRange().getValues();
    let idx=-1,record=null;
    for(let i=1;i<rows.length;i++)if(String(rows[i][map.ID]||'')===ofertaId){idx=i;record=rows[i];break;}
    if(idx<1||String(record[map.MOTORISTA_ID]||'')!==motoristaId)throw new Error('Oferta não encontrada para este motorista.');
    if(String(record[map.STATUS_PARTICIPACAO]||'').toUpperCase()!=='OFERTADA')throw new Error('Esta oferta já foi respondida ou não está mais pendente.');
    const expires=record[map.EXPIRA_EM] instanceof Date?record[map.EXPIRA_EM]:new Date(record[map.EXPIRA_EM]);
    if(!isFinite(expires.getTime())||expires.getTime()<=Date.now()){
      const now=new Date();
      sh.getRange(idx+1,map.STATUS_PARTICIPACAO+1).setValue('NAO_RESPONDEU');
      if(map.RESPONDIDA_EM!==undefined)sh.getRange(idx+1,map.RESPONDIDA_EM+1).setValue(now);
      FT_colocarMotoristaNoFinalDaFila_(motoristaId,'não respondeu em 6 horas');
      FT_CONV_appendEvent_({tipo:'OFERTA_EXPIRADA',operacaoId:record[map.OPERACAO_ID],motoristaId,conjuntoId:record[map.CONJUNTO_ID],anterior:'OFERTADA',nova:'NAO_RESPONDEU',motivo:'Prazo de resposta encerrado.',autor:session.email,ofertaId});
      auditar_(session,'OFERTA_EXPIRADA','OPERACAO',String(record[map.OPERACAO_ID]),ofertaId);
      return {ok:false,status:'EXPIRADA',message:'O prazo desta oferta expirou. Solicite uma nova convocação.'};
    }
    const now=new Date(),note=texto_(observacao,500);
    sh.getRange(idx+1,map.STATUS_PARTICIPACAO+1).setValue(resposta==='ACEITA'?'ACEITA':'RECUSADA');
    if(resposta==='ACEITA'&&map.INICIO_EM!==undefined)sh.getRange(idx+1,map.INICIO_EM+1).setValue(now);
    if(map.RESPONDIDA_EM!==undefined)sh.getRange(idx+1,map.RESPONDIDA_EM+1).setValue(now);
    if(note&&map.MOTIVO!==undefined)sh.getRange(idx+1,map.MOTIVO+1).setValue(note);
    if(resposta==='RECUSADA')FT_colocarMotoristaNoFinalDaFila_(motoristaId,'recusou a convocação');
    FT_CONV_appendEvent_({tipo:resposta==='ACEITA'?'ESCALA_CONFIRMADA':'OFERTA_RECUSADA',
      operacaoId:record[map.OPERACAO_ID],motoristaId,conjuntoId:record[map.CONJUNTO_ID],
      anterior:'OFERTADA',nova:resposta,motivo:note||'Resposta registrada pelo portal do motorista.',
      autor:session.email,ofertaId});
    auditar_(session,'RESPOSTA_OFERTA_MOTORISTA','OPERACAO',String(record[map.OPERACAO_ID]),ofertaId+' -> '+resposta);
    return {ok:true,status:resposta==='ACEITA'?'ATIVO':'RECUSADA',message:resposta==='ACEITA'?'Aceite registrado. Aguarde a confirmação da escala pela administração.':'Recusa registrada. O próximo motorista será chamado automaticamente.'};
  } finally {lock.releaseLock();}
}

/** Confirmação administrativa posterior ao aceite do motorista. */
function confirmarAceiteOfertaAdminFullTime(token, ofertaId) {
  const session=obterSessao_(token);exigirAdmin_(session);
  ofertaId=texto_(ofertaId,120);
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try {
    const sh=getSheet_('PARTICIPACAO_OPERACOES'),map=FT_MOTORISTA_headerMap_(sh),rows=sh.getDataRange().getValues();
    const idx=rows.findIndex((r,i)=>i>0&&String(r[map.ID]||'')===ofertaId);
    if(idx<1)throw new Error('Oferta não encontrada.');
    const r=rows[idx],status=String(r[map.STATUS_PARTICIPACAO]||'').toUpperCase();
    if(status!=='ACEITA')throw new Error('Somente ofertas aceitas pelo motorista podem ser confirmadas.');
    const expires=r[map.EXPIRA_EM] instanceof Date?r[map.EXPIRA_EM]:new Date(r[map.EXPIRA_EM]);
    if(!isFinite(expires.getTime())||expires.getTime()<Date.now())throw new Error('O prazo da oferta expirou. Não é possível ativar esta escala.');
    const opSh=getSheet_('OPERACOES'),opGrid=opSh.getDataRange().getValues(),oh=opGrid[0].map(v=>String(v||'').trim().toUpperCase()),oi={};
    oh.forEach((h,i)=>{if(h&&oi[h]===undefined)oi[h]=i;});
    const op=opGrid.slice(1).find(x=>String(x[oi.ID]||'')===String(r[map.OPERACAO_ID]));
    if(!op||!['ABERTA','EM_ANDAMENTO'].includes(String(op[oi.STATUS]||'').toUpperCase()))throw new Error('A operação não está aberta para ativação.');
    const all=rows.slice(1);
    const conflict=all.some((x,i)=>i!==idx-1&&['OFERTADA','ACEITA','ATIVO','SAIU','EM_VIAGEM'].includes(String(x[map.STATUS_PARTICIPACAO]||'').toUpperCase())&&
      (String(x[map.CONJUNTO_ID]||'')===String(r[map.CONJUNTO_ID]||'')||String(x[map.MOTORISTA_ID]||'')===String(r[map.MOTORISTA_ID]||'')));
    if(conflict)throw new Error('O motorista ou conjunto já possui outra oferta ou escala em andamento.');
    const now=new Date();
    sh.getRange(idx+1,map.STATUS_PARTICIPACAO+1).setValue('ATIVO');
    if(map.INICIO_EM!==undefined)sh.getRange(idx+1,map.INICIO_EM+1).setValue(now);
    if(map.REGISTRADO_POR!==undefined)sh.getRange(idx+1,map.REGISTRADO_POR+1).setValue(session.email||session.login);
    FT_CONV_appendEvent_({tipo:'ESCALA_CONFIRMADA',operacaoId:r[map.OPERACAO_ID],motoristaId:r[map.MOTORISTA_ID],
      conjuntoId:r[map.CONJUNTO_ID],anterior:'ACEITA',nova:'ATIVO',motivo:'Aceite do motorista confirmado pela administração.',
      autor:session.email||session.login,ofertaId});
    auditar_(session,'CONFIRMAR_ESCALA','OPERACAO',String(r[map.OPERACAO_ID]),ofertaId+' ativada após aceite.');
    return {ok:true,message:'Escala confirmada. O conjunto está ativo na operação.'};
  } finally {lock.releaseLock();}
}


function listarOfertasAceitasAdminFullTime(token) {
  const session=obterSessao_(token);exigirAdmin_(session);
  const sh=getSheet_('PARTICIPACAO_OPERACOES'),map=FT_MOTORISTA_headerMap_(sh),rows=sh.getDataRange().getValues();
  const ops=getSheet_('OPERACOES'),omap=FT_MOTORISTA_headerMap_(ops),orows=ops.getDataRange().getValues(),byId={};
  orows.slice(1).forEach(r=>byId[String(r[omap.ID]||'')]={nome:String(r[omap.NOME_OPERACAO]||''),origem:String(r[omap.ORIGEM]||''),destino:String(r[omap.DESTINO]||'')});
  const drivers=FT_CENTRO_rows_('MOTORISTAS'),driverNames={};
  drivers.forEach(d=>driverNames[String(d.ID)]=String(d.NOME_COMPLETO||''));
  return rows.slice(1).filter(r=>['ACEITA','ATIVO'].includes(String(r[map.STATUS_PARTICIPACAO]||'').toUpperCase())).map(r=>{
    const op=byId[String(r[map.OPERACAO_ID]||'')]||{};
    return {id:String(r[map.ID]||''),motorista:driverNames[String(r[map.MOTORISTA_ID]||'')]||String(r[map.MOTORISTA_ID]||''),operacao:op.nome||String(r[map.OPERACAO_ID]||''),origem:op.origem||'',destino:op.destino||'',conjuntoId:String(r[map.CONJUNTO_ID]||''),aceitaEm:r[map.RESPONDIDA_EM]||''};
  });
}

/**
 * Diagnóstico sem escrita: compara as ofertas efetivas dos motoristas fictícios
 * 023, 024, 025 e 039 com o estado persistido da fila automática.
 * Execute pelo editor do Apps Script. Não cria, cancela ou altera ofertas.
 */
function FT_DIAGNOSTICAR_DIVERGENCIA_CONVOCACOES_20261113(){
  const ids=['023','024','025','039'].map(n=>'FT-TESTE-20261111-MOT-'+n);
  const sh=getSheet_('PARTICIPACAO_OPERACOES'),m=FT_MOTORISTA_headerMap_(sh);
  const required=['ID','OPERACAO_ID','MOTORISTA_ID','STATUS_PARTICIPACAO','CONJUNTO_ID'];
  required.forEach(k=>{if(m[k]===undefined)throw new Error('Cabeçalho ausente: '+k);});
  const rows=sh.getDataRange().getValues().slice(1);
  const details=ids.map(id=>{
    const own=rows.filter(r=>String(r[m.MOTORISTA_ID]||'').trim()===id);
    const statuses={};
    own.forEach(r=>{const st=String(r[m.STATUS_PARTICIPACAO]||'').trim().toUpperCase();statuses[st]=(statuses[st]||0)+1;});
    return {motoristaId:id,participacoes:own.length,statuses,ultimas:own.slice(-5).reverse().map(r=>({
      ofertaId:String(r[m.ID]||''),operacaoId:String(r[m.OPERACAO_ID]||''),
      conjuntoId:String(r[m.CONJUNTO_ID]||''),status:String(r[m.STATUS_PARTICIPACAO]||''),
      origem:m.ORIGEM_OFERTA===undefined?'':String(r[m.ORIGEM_OFERTA]||''),
      expiraEm:m.EXPIRA_EM===undefined?'':String(r[m.EXPIRA_EM]||'')
    }))};
  });
  const queues=typeof FT_AUTO_READ_==='function'?FT_AUTO_READ_():{};
  const queueSummary=Object.keys(queues).map(opId=>({
    operacaoId:opId,status:queues[opId].status,cursor:queues[opId].cursor,
    vagas:queues[opId].vagas,pendentes:queues[opId].pendentes||[],
    aceitas:queues[opId].aceitas
  }));
  const result={modo:'SOMENTE_LEITURA',totalParticipacoes:rows.length,motoristas:details,filasAutomaticas:queueSummary};
  Logger.log('FULL TIME — DIVERGENCIA CONVOCACOES: '+JSON.stringify(result));
  return result;
}

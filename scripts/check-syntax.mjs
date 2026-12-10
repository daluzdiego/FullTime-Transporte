import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const files = execFileSync('git', ['ls-files', '*.gs'], { encoding: 'utf8' }).trim().split('\n').filter((file) => Boolean(file) && !file.startsWith('archive/'));
if (!files.length) throw new Error('Nenhum arquivo .gs encontrado.');
const serverBundle = files.map((file) => '\n;/* FILE: ' + file + ' */\n' + readFileSync(file, 'utf8')).join('\n');
new vm.Script(serverBundle, { filename: 'apps-script-server-bundle.js' });
console.log('OK: sintaxe conjunta de ' + files.length + ' arquivos .gs.');

const testSandbox = { Logger: { log() {} }, console };
vm.runInNewContext(serverBundle, testSandbox, { filename: 'apps-script-test-bundle.js', timeout: 10000 });
const pureScaleTests = testSandbox.FT_EXECUTAR_TESTES_PUROS_ESCALA_DESTINO_;
if (typeof pureScaleTests !== 'function') throw new Error('Função FT_EXECUTAR_TESTES_PUROS_ESCALA_DESTINO_ não encontrada.');
const pureScaleResult = pureScaleTests();
if (!pureScaleResult || pureScaleResult.ok !== true) throw new Error('Falha nos testes puros da escala por destino.');
console.log('OK: testes puros da escala por destino — ' + pureScaleResult.testes.length + ' grupos aprovados.');

const ticketWeightTests = testSandbox.testarConversaoPesoTicketsFullTime;
if (typeof ticketWeightTests !== 'function') throw new Error('Função testarConversaoPesoTicketsFullTime não encontrada.');
const ticketWeightResult = ticketWeightTests();
if (!ticketWeightResult || ticketWeightResult.ok !== true) throw new Error('Falha nos testes de conversão de peso dos tickets.');
console.log('OK: conversão de peso dos tickets — ' + ticketWeightResult.aprovados + '/' + ticketWeightResult.testes + ' casos aprovados.');

const receiptReviewTests = testSandbox.testarRegrasConferenciaRecibosFullTime;
if (typeof receiptReviewTests !== 'function') throw new Error('Função testarRegrasConferenciaRecibosFullTime não encontrada.');
const receiptReviewResult = receiptReviewTests();
if (!receiptReviewResult || receiptReviewResult.ok !== true) throw new Error('Falha nas regras de conferência humana/placas.');
console.log('OK: conferência humana e validação de placas — ' + receiptReviewResult.testes + ' casos aprovados.');

const centerWeightTests = testSandbox.testarPesoCentroSomenteAposDescargaFullTime;
if (typeof centerWeightTests !== 'function') throw new Error('Função testarPesoCentroSomenteAposDescargaFullTime não encontrada.');
const centerWeightResult = centerWeightTests();
if (!centerWeightResult || centerWeightResult.ok !== true) throw new Error('Falha no cálculo de peso somente após descarga.');
console.log('OK: peso contabilizado somente após descarga — ' + centerWeightResult.casos + ' casos aprovados.');

const closeOperationTests = testSandbox.testarRegraEncerramentoCentroFullTime;
if (typeof closeOperationTests !== 'function') throw new Error('Função testarRegraEncerramentoCentroFullTime não encontrada.');
const closeOperationResult = closeOperationTests();
if (!closeOperationResult || closeOperationResult.ok !== true) throw new Error('Falha nas regras de encerramento do Centro de Operações.');
console.log('OK: encerramento administrativo após viagens/recibos — ' + closeOperationResult.testes + ' casos aprovados.');


const html = readFileSync('Index.html', 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
if (!scripts.length) throw new Error('Nenhum script inline encontrado em Index.html.');
scripts.forEach((match, index) => {
  const source = match[1].replace(/<\?!=\s*JSON\.stringify\(RESET_TOKEN\)\s*\?>/g, 'null');
  new vm.Script(source, { filename: 'Index.html:inline-script-' + (index + 1) });
});
console.log('OK: sintaxe de ' + scripts.length + ' bloco(s) JavaScript do Index.html.');

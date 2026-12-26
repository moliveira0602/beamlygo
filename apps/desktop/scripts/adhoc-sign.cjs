/**
 * Sem certificado da Apple, assina a app inteira "ad hoc". Sem isto fica só a assinatura parcial do
 * binário do Electron, e o macOS diz que a app descarregada está "danificada", sem forma de a abrir.
 * Não substitui a assinatura e a notarização: o macOS continua a pedir "Abrir mesmo assim".
 */
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' }); // falha o build se ficar inválida
};

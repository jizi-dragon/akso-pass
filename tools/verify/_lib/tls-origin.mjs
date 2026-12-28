// 浏览器回归用的本机 HTTPS 站点：真实网络/Cookie 路径，不依赖公网或云端。
import https from 'node:https';
import 'reflect-metadata';
import * as x509 from '@peculiar/x509';

x509.cryptoProvider.set(globalThis.crypto);

/**
 * 启动仅监听指定回环地址 443 的自签证书站点（与真实平台同源，但不访问公网）。
 * 多个脚本需要并行时各用一个 -127.0.0.0/8 地址，避免抢同一个 443 端口。
 */
export async function startTlsOrigin(handler, { host = '127.0.0.1' } = {}) {
  const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
  const keys = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  const cert = await x509.X509CertificateGenerator.createSelfSigned({
    serial: '01',
    name: 'CN=qllocal.test',
    notBefore: new Date(Date.now() - 864e5),
    notAfter: new Date(Date.now() + 365 * 864e5),
    keys,
    alg,
    extensions: [new x509.SubjectAlternativeNameExtension([
      { type: 'dns', value: 'qllocal.test' },
      { type: 'ip', value: host },
    ])],
  });
  const keyB64 = Buffer.from(await crypto.subtle.exportKey('pkcs8', keys.privateKey))
    .toString('base64')
    .replace(/(.{64})/g, '$1\n');
  const server = https.createServer({
    key: `-----BEGIN PRIVATE KEY-----\n${keyB64}\n-----END PRIVATE KEY-----\n`,
    cert: cert.toString('pem'),
  }, handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(443, host, resolve);
  });
  return { server, origin: `https://${host}`, port: 443, close: () => server.close() };
}

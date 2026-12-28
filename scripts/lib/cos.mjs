// COS 上传（Signature V5）；密钥只从环境变量读，不落文件
import { createHash, createHmac } from 'node:crypto'

function readEnv(primary, fallback) {
  const value = process.env[primary] ?? (fallback ? process.env[fallback] : undefined)
  return value ?? ''
}

export function createCos() {
  const bucket = process.env.AKSO_COS_BUCKET ?? 'jizi-1345427022'
  const region = process.env.AKSO_COS_REGION ?? 'ap-shanghai'
  const secretId = readEnv('AKSO_COS_SECRET_ID', 'COS_SECRET_ID')
  const secretKey = readEnv('AKSO_COS_SECRET_KEY', 'COS_SECRET_KEY')
  if (secretId === '' || secretKey === '') {
    throw new Error('缺少 AKSO_COS_SECRET_ID / AKSO_COS_SECRET_KEY（或复用 COS_SECRET_ID / COS_SECRET_KEY）')
  }
  const host = `${bucket}.cos.${region}.myqcloud.com`
  const sha1 = (value) => createHash('sha1').update(value).digest('hex')
  const hmac = (key, value) => createHmac('sha1', key).update(value).digest('hex')

  function authorization(method, path) {
    const now = Math.floor(Date.now() / 1000)
    const keyTime = `${now};${now + 600}`
    const signKey = hmac(secretKey, keyTime)
    const httpString = `${method}\n${path}\n\nhost=${host}\n`
    const stringToSign = `sha1\n${keyTime}\n${sha1(httpString)}\n`
    return `q-sign-algorithm=sha1&q-ak=${secretId}&q-sign-time=${keyTime}&q-key-time=${keyTime}&q-header-list=host&q-url-param-list=&q-signature=${hmac(signKey, stringToSign)}`
  }

  function objectPath(key) {
    return '/' + key.split('/').map((segment) => encodeURIComponent(segment)).join('/')
  }

  async function put(key, body, contentType) {
    const path = objectPath(key)
    const headers = { Authorization: authorization('put', path), 'Content-Length': String(body.length) }
    if (contentType) headers['Content-Type'] = contentType
    const response = await fetch(`https://${host}${path}`, { method: 'PUT', headers, body })
    if (response.status !== 200) {
      const text = await response.text()
      throw new Error(`COS PUT ${key} -> ${response.status} ${text.slice(0, 200)}`)
    }
  }

  async function head(key) {
    const path = objectPath(key)
    const response = await fetch(`https://${host}${path}`, {
      method: 'HEAD',
      headers: { Authorization: authorization('head', path) },
    })
    return response.status
  }

  return { put, head }
}

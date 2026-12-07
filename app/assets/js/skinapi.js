/**
 * Minecraft 프로필(스킨 · 망토) API.
 *
 * 바닐라 런처와 minecraft.net이 쓰는 공식 API입니다.
 * 요청은 렌더러의 브라우저 fetch 대신 Node https로 보냅니다. (CORS 제한을 피하기 위함)
 */
const https = require('https')
const { URL } = require('url')

const PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile'

/**
 * HTTPS 요청을 보내고 { status, body(Buffer) }를 돌려줍니다.
 */
function request(method, url, { headers = {}, body = null } = {}) {
    return new Promise((resolve, reject) => {
        const u = new URL(url)
        const req = https.request({
            method,
            hostname: u.hostname,
            path: u.pathname + u.search,
            headers: {
                'User-Agent': 'PenguinServerLauncher',
                ...headers,
                ...(body != null ? { 'Content-Length': body.length } : {})
            },
            timeout: 20000
        }, (res) => {
            const chunks = []
            res.on('data', (c) => chunks.push(c))
            res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }))
        })
        req.on('timeout', () => req.destroy(new Error('요청 시간이 초과되었습니다.')))
        req.on('error', reject)
        if (body != null) {
            req.write(body)
        }
        req.end()
    })
}

/**
 * API 오류를 사용자에게 보여줄 문장으로 바꿉니다.
 */
function apiError(status, body) {
    let detail = ''
    try {
        const json = JSON.parse(body.toString('utf8'))
        detail = json.errorMessage || json.error || ''
    } catch (_err) {
        detail = ''
    }

    let message = `요청에 실패했습니다. (${status})`
    if (status === 401) {
        message = '로그인이 만료되었습니다. 계정을 다시 로그인해 주세요.'
    } else if (status === 429) {
        message = '요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.'
    } else if (status === 400) {
        message = '스킨 파일을 확인해 주세요. (64×64 또는 64×32 PNG)'
    } else if (status === 404) {
        message = '마인크래프트 프로필을 찾을 수 없습니다.'
    }

    const err = new Error(message)
    err.status = status
    err.detail = detail
    return err
}

function authHeader(accessToken) {
    return { Authorization: `Bearer ${accessToken}` }
}

/**
 * 프로필 조회: { id, name, skins: [{ id, state, url, variant }], capes: [{ id, state, url, alias }] }
 */
exports.getProfile = async function(accessToken) {
    const res = await request('GET', PROFILE_URL, { headers: authHeader(accessToken) })
    if (res.status !== 200) {
        throw apiError(res.status, res.body)
    }
    return JSON.parse(res.body.toString('utf8'))
}

/**
 * 스킨 업로드. variant는 'classic' 또는 'slim'.
 */
exports.uploadSkin = async function(accessToken, pngBuffer, variant) {
    const boundary = `----PenguinSkin${Date.now().toString(16)}`
    const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="variant"\r\n\r\n${variant}\r\n`),
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="skin.png"\r\nContent-Type: image/png\r\n\r\n`),
        pngBuffer,
        Buffer.from(`\r\n--${boundary}--\r\n`)
    ])
    const res = await request('POST', `${PROFILE_URL}/skins`, {
        headers: { ...authHeader(accessToken), 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        body
    })
    if (res.status !== 200) {
        throw apiError(res.status, res.body)
    }
    return JSON.parse(res.body.toString('utf8'))
}

/**
 * 착용할 망토를 바꿉니다. capeId가 null이면 망토를 벗습니다.
 */
exports.setActiveCape = async function(accessToken, capeId) {
    let res
    if (capeId == null) {
        res = await request('DELETE', `${PROFILE_URL}/capes/active`, { headers: authHeader(accessToken) })
    } else {
        const body = Buffer.from(JSON.stringify({ capeId }))
        res = await request('PUT', `${PROFILE_URL}/capes/active`, {
            headers: { ...authHeader(accessToken), 'Content-Type': 'application/json' },
            body
        })
    }
    if (res.status !== 200) {
        throw apiError(res.status, res.body)
    }
}

/**
 * 텍스처(스킨 · 망토) 이미지를 받아 Buffer로 돌려줍니다.
 */
exports.downloadTexture = async function(url) {
    const res = await request('GET', String(url).replace(/^http:\/\//, 'https://'))
    if (res.status !== 200) {
        throw new Error(`텍스처를 받지 못했습니다. (${res.status})`)
    }
    return res.body
}

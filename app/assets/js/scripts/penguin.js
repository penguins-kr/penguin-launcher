/**
 * 펭귄서버 런처 메인 화면 스크립트.
 *
 * landing.js 다음에 불러오며, 목업 디자인에 맞춘 화면 동작을 담당합니다.
 * - 서버 상태 표시 (직접 서버 목록 핑을 보내 확인)
 * - 계정 드롭다운 메뉴
 * - 패치노트 목록과 상세 보기 (펭귄서버 위키에서 자동으로 불러옴)
 */


// 기존 Helios 뉴스 슬라이드 기능은 이 디자인에서 쓰지 않습니다.
document.getElementById('newsButton').onclick = null

/* -------------------------------------------------------------------------- */
/* 서버 상태                                                                   */
/* -------------------------------------------------------------------------- */

// Helios 기본 상태 확인(helios-core)은 응답을 5조각까지만 받아서, 서버 아이콘이 큰 서버(Velocity 등)는
// 오프라인으로 잘못 나올 때가 있습니다. 그래서 상태 확인을 여기서 따로 합니다.
const pgNet = require('net')
const pgDns = require('dns').promises

const pgStatusDot = document.getElementById('pgStatusDot')
const pgStatusText = document.getElementById('pgStatusText')
const PENGUIN_STATUS_INTERVAL = 60 * 1000
let pgStatusTimer = null
let pgStatusRequest = 0

function pgVarInt(value) {
    const bytes = []
    do {
        let b = value & 0x7f
        value >>>= 7
        if (value !== 0) {
            b |= 0x80
        }
        bytes.push(b)
    } while (value !== 0)
    return Buffer.from(bytes)
}

// 버퍼의 offset 위치에서 VarInt를 읽습니다. 아직 덜 받았으면 null.
function pgReadVarInt(buffer, offset) {
    let value = 0
    for (let i = 0; i < 5; i++) {
        if (offset + i >= buffer.length) {
            return null
        }
        const b = buffer[offset + i]
        value |= (b & 0x7f) << (7 * i)
        if ((b & 0x80) === 0) {
            return { value, size: i + 1 }
        }
    }
    throw new Error('잘못된 VarInt')
}

// 마인크래프트 서버 목록 핑. 응답 전체를 받을 때까지 기다린 뒤 { online, max }를 돌려줍니다.
function pgPingServer(host, port) {
    return new Promise((resolve, reject) => {
        const socket = pgNet.connect({ host, port })
        let data = Buffer.alloc(0)

        socket.setTimeout(5000, () => {
            socket.destroy()
            reject(new Error('시간 초과'))
        })
        socket.on('error', (err) => {
            socket.destroy()
            reject(err)
        })
        socket.on('connect', () => {
            const hostBytes = Buffer.from(host, 'utf8')
            const handshake = Buffer.concat([
                pgVarInt(0x00), pgVarInt(47),
                pgVarInt(hostBytes.length), hostBytes,
                Buffer.from([(port >> 8) & 0xff, port & 0xff]),
                pgVarInt(1)
            ])
            socket.write(Buffer.concat([pgVarInt(handshake.length), handshake]))
            socket.write(Buffer.from([0x01, 0x00]))
        })
        socket.on('data', (chunk) => {
            data = Buffer.concat([data, chunk])
            try {
                const length = pgReadVarInt(data, 0)
                if (length == null || data.length < length.size + length.value) {
                    return
                }
                const packetId = pgReadVarInt(data, length.size)
                const strLength = pgReadVarInt(data, length.size + packetId.size)
                const start = length.size + packetId.size + strLength.size
                const json = JSON.parse(data.slice(start, start + strLength.value).toString('utf8'))
                socket.end()
                resolve({ online: json.players?.online ?? 0, max: json.players?.max ?? 0 })
            } catch (err) {
                socket.destroy()
                reject(err)
            }
        })
    })
}

// 'host:port' 또는 'host'. 포트가 없으면 마인크래프트처럼 SRV 레코드를 먼저 찾아봅니다.
async function pgResolveServerAddress(address) {
    const [host, portText] = String(address).split(':')
    if (portText) {
        return { host, port: Number(portText) }
    }
    try {
        const records = await pgDns.resolveSrv(`_minecraft._tcp.${host}`)
        if (records.length) {
            return { host: records[0].name, port: records[0].port }
        }
    } catch (_err) {
        // SRV 레코드가 없으면 기본 포트를 씁니다.
    }
    return { host, port: 25565 }
}

function setPenguinStatus(state) {
    pgStatusDot.setAttribute('state', state)
    pgStatusText.textContent = state === 'online' ? '온라인' : state === 'offline' ? '오프라인' : '상태 확인 중…'
}

async function refreshPenguinStatus() {
    const request = ++pgStatusRequest

    try {
        const distro = await DistroAPI.getDistribution()
        const serv = distro.getServerById(ConfigManager.getSelectedServer())
        if (serv == null) {
            setPenguinStatus('offline')
            return
        }

        const { host, port } = await pgResolveServerAddress(serv.rawServer.address)
        let online = false
        // 일시적인 끊김으로 오프라인이 뜨지 않도록 한 번 더 시도합니다.
        for (let i = 0; i < 2 && !online; i++) {
            try {
                await pgPingServer(host, port)
                online = true
            } catch (err) {
                console.warn('[Penguin] 서버 상태 확인 실패', err && err.message)
            }
        }

        // 그 사이에 서버를 바꿨다면 이전 결과는 버립니다.
        if (request === pgStatusRequest) {
            setPenguinStatus(online ? 'online' : 'offline')
        }
    } catch (_err) {
        if (request === pgStatusRequest) {
            setPenguinStatus('offline')
        }
    }
}

function startPenguinStatus() {
    refreshPenguinStatus()
    clearInterval(pgStatusTimer)
    pgStatusTimer = setInterval(refreshPenguinStatus, PENGUIN_STATUS_INTERVAL)
}

/* -------------------------------------------------------------------------- */
/* 서버 정보 (마크 버전, 서버 선택 버튼)                                        */
/* -------------------------------------------------------------------------- */

const pgServerButton = document.getElementById('server_selection_button')

function renderPenguinServerInfo() {
    DistroAPI.getDistribution().then(distro => {
        const serv = distro.getServerById(ConfigManager.getSelectedServer())

        if (serv != null) {
            document.getElementById('pgMcVersion').textContent = serv.rawServer.minecraftVersion
        }

        // 서버 정보가 바뀌면(처음 불러올 때, 서버를 바꿀 때) 상태도 다시 확인합니다.
        startPenguinStatus()

        // 서버가 여러 개일 때만 서버 선택 버튼을 보여줍니다.
        if (distro.servers.length > 1) {
            pgServerButton.setAttribute('multi', '')
        } else {
            pgServerButton.removeAttribute('multi')
        }
    }).catch(() => {})
}

new MutationObserver(renderPenguinServerInfo).observe(pgServerButton, { childList: true, characterData: true, subtree: true })

/* -------------------------------------------------------------------------- */
/* 계정 카드와 드롭다운                                                         */
/* -------------------------------------------------------------------------- */

const pgAccount = document.getElementById('pgAccount')
const pgAccountMenu = document.getElementById('pgAccountMenu')
const pgAvatar = document.getElementById('avatarContainer')

function penguinHeadURL(uuid, size) {
    return `https://mc-heads.net/avatar/${uuid}/${size}`
}

function renderPenguinAccountMenu() {
    const accounts = Object.values(ConfigManager.getAuthAccounts())
    const selected = ConfigManager.getSelectedAccount()

    pgAccountMenu.innerHTML = ''

    for (const acc of accounts) {
        const item = document.createElement('button')
        const isSelected = selected != null && selected.uuid === acc.uuid

        item.className = 'pgMenuItem'
        item.innerHTML = `<span class="pgMenuAvatar" style="background-image: url('${penguinHeadURL(acc.uuid, 26)}')"></span>`
            + `<span class="pgMenuName"></span>`
            + (isSelected ? '<span class="pgMenuCheck">&#10003;</span>' : '')
        item.querySelector('.pgMenuName').textContent = acc.displayName
        item.onclick = () => {
            closePenguinAccountMenu()
            if (!isSelected) {
                setSelectedAccount(acc.uuid)
            }
        }
        pgAccountMenu.appendChild(item)
    }

    pgAccountMenu.insertAdjacentHTML('beforeend', '<hr>')

    const addItem = document.createElement('button')
    addItem.className = 'pgMenuItem'
    addItem.textContent = '＋ 계정 추가'
    addItem.onclick = () => {
        closePenguinAccountMenu()
        switchView(getCurrentView(), VIEWS.waiting, 500, 500, () => {
            ipcRenderer.send(MSFT_OPCODE.OPEN_LOGIN, VIEWS.landing, VIEWS.landing)
        })
    }
    pgAccountMenu.appendChild(addItem)

    const skinItem = document.createElement('button')
    skinItem.className = 'pgMenuItem'
    skinItem.textContent = '스킨 · 망토 변경'
    skinItem.onclick = () => {
        closePenguinAccountMenu()
        // penguinskin.js
        openPenguinSkinEditor()
    }
    pgAccountMenu.appendChild(skinItem)

    if (selected != null) {
        const logoutItem = document.createElement('button')
        logoutItem.className = 'pgMenuItem pgDanger'
        logoutItem.textContent = '로그아웃'
        logoutItem.onclick = async () => {
            closePenguinAccountMenu()
            // 설정 화면의 기존 로그아웃 기능을 그대로 사용합니다.
            await prepareSettings()
            const logoutButton = document.querySelector(`.settingsAuthAccount[uuid="${selected.uuid}"] .settingsAuthAccountLogOut`)
            if (logoutButton != null) {
                logoutButton.click()
            }
        }
        pgAccountMenu.appendChild(logoutItem)
    }
}

function closePenguinAccountMenu() {
    pgAccount.removeAttribute('open')
}

pgAccount.onclick = (e) => {
    if (pgAccountMenu.contains(e.target)) {
        return
    }
    if (pgAccount.hasAttribute('open')) {
        closePenguinAccountMenu()
    } else {
        renderPenguinAccountMenu()
        pgAccount.setAttribute('open', '')
    }
}

document.addEventListener('click', (e) => {
    if (!pgAccount.contains(e.target)) {
        closePenguinAccountMenu()
    }
})

// landing.js의 updateSelectedAccount를 감싸서, 계정이 바뀔 때 머리 아바타를 표시합니다.
const pgOriginalUpdateSelectedAccount = updateSelectedAccount
updateSelectedAccount = function(authUser) {
    pgOriginalUpdateSelectedAccount(authUser)

    if (authUser != null && authUser.uuid != null) {
        pgAvatar.style.backgroundImage = `url('${penguinHeadURL(authUser.uuid, 76)}')`
    } else {
        pgAvatar.style.backgroundImage = ''
    }
}
updateSelectedAccount(ConfigManager.getSelectedAccount())

/* -------------------------------------------------------------------------- */
/* 패치노트 (펭귄서버 위키 https://penguinwiki.kr/patch.html 과 같은 데이터)     */
/* -------------------------------------------------------------------------- */

// 위키는 Firebase(Firestore)에 패치노트를 저장합니다. 위키 페이지와 같은 공개 데이터를 읽습니다.
const PENGUIN_FIRESTORE = 'https://firestore.googleapis.com/v1/projects/penguin-wiki/databases/(default)/documents'
const PENGUIN_PATCH_MAX = 30

const pgNoticeList = document.getElementById('pgNoticeList')
let pgPatchNotes = []
let pgPatchCategories = []

function pgEsc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]))
}

function pgSafeColor(c, fallback = '#5F5E5A') {
    return /^#[0-9a-f]{3,8}$/i.test(String(c ?? '')) ? c : fallback
}

// 오늘 날짜(한국 시간) 'YYYY-MM-DD'
function pgTodayKST() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

// Firestore REST 값 → 일반 JS 값
function pgFsValue(v) {
    if (v == null) {
        return null
    }
    if ('stringValue' in v) {
        return v.stringValue
    }
    if ('booleanValue' in v) {
        return v.booleanValue
    }
    if ('integerValue' in v) {
        return Number(v.integerValue)
    }
    if ('doubleValue' in v) {
        return v.doubleValue
    }
    if ('timestampValue' in v) {
        return v.timestampValue
    }
    if ('arrayValue' in v) {
        return (v.arrayValue.values || []).map(pgFsValue)
    }
    if ('mapValue' in v) {
        return pgFsFields(v.mapValue.fields || {})
    }
    return null
}

function pgFsFields(fields) {
    const out = {}
    for (const [k, v] of Object.entries(fields || {})) {
        out[k] = pgFsValue(v)
    }
    return out
}

// 위키와 같은 제목 규칙: 제목을 비워 두면 「11월 5일 패치노트」
function pgPatchTitle(n) {
    if (n.titleManual && n.title) {
        return n.title
    }
    const [, m, d] = String(n.date || '').split('-').map(Number)
    return m && d ? `${m}월 ${d}일 패치노트` : '패치노트'
}

// 위키 본문 문법 → HTML (위키 content.js의 renderPatchBody와 같은 규칙, 표는 단순화)
function pgInline(text) {
    let s = pgEsc(text)
    s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>')
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
    return s
}

function pgRenderPatchBody(body) {
    const color = (name) => pgSafeColor(pgPatchCategories.find((c) => c.name === name)?.color)
    const lines = String(body || '').replace(/\r/g, '').split('\n')
    let html = ''
    let depth = 0
    const closeTo = (d) => { while (depth > d) { html += '</ul>'; depth-- } }
    const openTo = (d) => { while (depth < d) { html += '<ul>'; depth++ } }

    for (const raw of lines) {
        const line = raw.replace(/\t/g, '  ')
        const cat = line.match(/^\s*\[([^\]]{1,40})\]\s*(.*)$/)
        const hd = line.match(/^\s*#{1,4}\s+(.+)$/)
        const li = line.match(/^(\s*)(ㆍ|-|\*(?!\*)|•)\s*(.*)$/)

        if (cat) {
            closeTo(0)
            html += `<h4 class="pgPatchCat"><span style="background:${color(cat[1].trim())}">${pgEsc(cat[1].trim())}</span>${cat[2] ? pgInline(cat[2]) : ''}</h4>`
        } else if (hd) {
            closeTo(0)
            html += `<h5 class="pgPatchSub">${pgInline(hd[1].trim())}</h5>`
        } else if (li) {
            const d = li[1].length >= 2 ? 2 : 1
            closeTo(d)
            openTo(d)
            html += `<li>${pgInline(li[3].replace(/^ㆍ\s*/, ''))}</li>`
        } else if (line.trim()) {
            closeTo(0)
            html += `<p>${pgInline(line.trim())}</p>`
        } else {
            closeTo(0)
        }
    }
    closeTo(0)
    return html
}

async function pgLoadPatchNotes() {
    const query = {
        structuredQuery: {
            from: [{ collectionId: 'patchNotes' }],
            where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'published' } } }
        }
    }
    const [noteRes, catRes] = await Promise.all([
        fetch(`${PENGUIN_FIRESTORE}:runQuery`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query) }),
        fetch(`${PENGUIN_FIRESTORE}/patchCategories?pageSize=100`)
    ])
    if (!noteRes.ok) {
        throw new Error(`patchNotes ${noteRes.status}`)
    }

    const today = pgTodayKST()
    const notes = (await noteRes.json())
        .filter((r) => r.document)
        .map((r) => pgFsFields(r.document.fields))
        // 예약 게시(미래 날짜)는 위키와 같이 그 날짜가 되어야 보입니다.
        .filter((n) => String(n.date || '') <= today)
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, PENGUIN_PATCH_MAX)

    let cats = []
    if (catRes.ok) {
        cats = ((await catRes.json()).documents || []).map((d) => pgFsFields(d.fields))
    }
    return { notes, cats }
}

function renderPenguinPatchNotes() {
    document.getElementById('pgNoticeCount').textContent = pgPatchNotes.length ? `${pgPatchNotes.length}건` : ''
    pgNoticeList.innerHTML = ''

    if (!pgPatchNotes.length) {
        pgNoticeList.innerHTML = '<li class="pgNoticeEmpty">아직 등록된 패치노트가 없습니다.</li>'
        return
    }

    const today = pgTodayKST()
    pgPatchNotes.forEach((note, index) => {
        const li = document.createElement('li')
        const button = document.createElement('button')
        const [, m, d] = String(note.date || '').split('-')
        // 최근 3일 안에 올라온 패치노트에 N 표시
        const isNew = note.date && (new Date(today) - new Date(note.date)) / 86400000 <= 3

        button.innerHTML = '<span class="pgNoticeItemTitle"></span>'
            + (isNew ? '<span class="pgNew">N</span>' : '')
            + `<span class="pgNoticeDate">${m && d ? `${m}.${d}` : ''}</span>`
        button.querySelector('.pgNoticeItemTitle').textContent = pgPatchTitle(note)
        button.onclick = () => openPenguinPatchNote(index)
        li.appendChild(button)
        pgNoticeList.appendChild(li)
    })
}

const pgPatchModal = document.getElementById('pgPatchModal')
let pgPatchIndex = -1

function openPenguinPatchNote(index) {
    const note = pgPatchNotes[index]
    const [y, m, d] = String(note.date || '').split('-')

    pgPatchIndex = index
    document.getElementById('pgNoticeTitle').textContent = pgPatchTitle(note)
    document.getElementById('pgNoticeMeta').textContent = y ? `${y}년 ${Number(m)}월 ${Number(d)}일` : ''
    document.getElementById('pgNoticeBody').innerHTML = pgRenderPatchBody(note.body)
    document.getElementById('pgNoticeBody').scrollTop = 0
    // 목록은 최신순이므로 '이전'은 더 오래된 글(다음 인덱스)입니다.
    document.getElementById('pgPatchPrev').disabled = index >= pgPatchNotes.length - 1
    document.getElementById('pgPatchNext').disabled = index <= 0
    pgPatchModal.setAttribute('open', '')
}

function closePenguinPatchNote() {
    pgPatchModal.removeAttribute('open')
    pgPatchIndex = -1
}

async function refreshPenguinPatchNotes() {
    try {
        const { notes, cats } = await pgLoadPatchNotes()
        pgPatchNotes = notes
        pgPatchCategories = cats
        renderPenguinPatchNotes()
    } catch (err) {
        console.warn('[Penguin] 패치노트를 불러오지 못했습니다.', err)
        if (!pgPatchNotes.length) {
            document.getElementById('pgNoticeCount').textContent = ''
            pgNoticeList.innerHTML = '<li class="pgNoticeEmpty">패치노트를 불러오지 못했습니다.</li>'
        }
    }
}

document.getElementById('pgPatchModalClose').onclick = closePenguinPatchNote
document.getElementById('pgPatchPrev').onclick = () => openPenguinPatchNote(pgPatchIndex + 1)
document.getElementById('pgPatchNext').onclick = () => openPenguinPatchNote(pgPatchIndex - 1)

// 바깥 어두운 영역을 누르면 닫습니다.
pgPatchModal.addEventListener('click', (e) => {
    if (e.target === pgPatchModal) {
        closePenguinPatchNote()
    }
})

// Esc로 닫고, 좌우 화살표로 이전/다음 패치노트를 봅니다.
document.addEventListener('keydown', (e) => {
    if (!pgPatchModal.hasAttribute('open')) {
        return
    }
    if (e.key === 'Escape') {
        closePenguinPatchNote()
    } else if (e.key === 'ArrowLeft' && pgPatchIndex < pgPatchNotes.length - 1) {
        openPenguinPatchNote(pgPatchIndex + 1)
    } else if (e.key === 'ArrowRight' && pgPatchIndex > 0) {
        openPenguinPatchNote(pgPatchIndex - 1)
    }
})

pgNoticeList.innerHTML = '<li class="pgNoticeEmpty">불러오는 중…</li>'
refreshPenguinPatchNotes()
// 런처를 켜 둔 동안 새 패치노트가 올라오면 반영되도록 10분마다 다시 불러옵니다.
setInterval(refreshPenguinPatchNotes, 10 * 60 * 1000)

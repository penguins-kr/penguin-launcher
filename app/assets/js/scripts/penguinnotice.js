/**
 * 펭귄서버 런처 위쪽 배너: 점검 · 긴급 공지, 런처 업데이트 안내.
 *
 * penguin.js 다음에 불러옵니다.
 * 업데이트 배너는 uicore.js의 showUpdateUI가 업데이트를 다 받았을 때 showPenguinUpdateBanner로 띄웁니다.
 * R2에 올린 notice.json을 1분마다 읽어서 메인 화면 위쪽에 배너로 보여 줍니다.
 * 점검 시간 동안 게임 시작을 막을 수도 있습니다.
 *
 * notice.json 예시
 * {
 *     "enabled": true,                          // false면 배너를 숨깁니다.
 *     "id": "2026-12-11-점검",                  // 공지마다 다르게. 닫기 버튼으로 숨긴 공지를 구분합니다.
 *     "type": "maintenance",                    // info(안내) / warning(주의) / maintenance(점검)
 *     "title": "정기 점검",
 *     "message": "12월 11일 22:00 ~ 23:00 점검합니다.",
 *     "link": "https://penguinwiki.kr/",        // 선택. 넣으면 "자세히" 버튼이 생깁니다.
 *     "start": "2026-12-11T22:00:00+09:00",     // 선택. 점검 시작 시각 (이때부터 게임 시작을 막음)
 *     "end": "2026-12-11T23:00:00+09:00",       // 선택. 이 시각이 지나면 배너가 사라집니다.
 *     "blockLaunch": true                       // true면 start ~ end 사이에 게임 시작을 막습니다.
 * }
 */

// 테스트할 때는 PENGUIN_NOTICE_URL 환경 변수로 다른 주소를 쓸 수 있습니다.
const PENGUIN_NOTICE_URL = process.env.PENGUIN_NOTICE_URL || 'https://files.penguins.kr/notice.json'
const PENGUIN_NOTICE_TYPES = ['info', 'warning', 'maintenance']
const PENGUIN_NOTICE_DISMISS_KEY = 'pgNoticeDismissed'

const pgAlert = document.getElementById('pgAlert')
const pgLaunchButton = document.getElementById('launch_button')
const pgLaunchButtonHTML = pgLaunchButton.innerHTML

let pgAlertNotice = null

function pgNoticeTime(value) {
    if (value == null || value === '') {
        return null
    }
    const time = new Date(value).getTime()
    return Number.isNaN(time) ? null : time
}

function pgNoticeTimeText(time) {
    return new Date(time).toLocaleString('ko-KR', {
        timeZone: 'Asia/Seoul',
        month: 'long',
        day: 'numeric',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit'
    })
}

// notice.json 내용을 검사해서, 화면에 쓸 수 있는 형태로 바꿉니다. 보여 줄 게 없으면 null.
function pgParseNotice(raw) {
    if (raw == null || typeof raw !== 'object' || raw.enabled !== true) {
        return null
    }
    if (typeof raw.message !== 'string' || raw.message.trim() === '') {
        return null
    }

    const notice = {
        id: String(raw.id ?? raw.message),
        type: PENGUIN_NOTICE_TYPES.includes(raw.type) ? raw.type : 'info',
        title: typeof raw.title === 'string' ? raw.title : '',
        message: raw.message,
        link: null,
        start: pgNoticeTime(raw.start),
        end: pgNoticeTime(raw.end),
        blockLaunch: raw.blockLaunch === true
    }

    // 링크는 http(s) 주소만 받습니다.
    if (typeof raw.link === 'string' && /^https?:\/\//i.test(raw.link)) {
        notice.link = raw.link
    }
    return notice
}

function pgIsNoticeExpired(notice) {
    return notice.end != null && Date.now() >= notice.end
}

function pgIsLaunchBlocked() {
    const notice = pgAlertNotice
    if (notice == null || !notice.blockLaunch || pgIsNoticeExpired(notice)) {
        return false
    }
    return notice.start == null || Date.now() >= notice.start
}

function pgIsNoticeDismissed(notice) {
    return localStorage.getItem(PENGUIN_NOTICE_DISMISS_KEY) === notice.id
}

function renderPenguinNotice() {
    const notice = pgAlertNotice
    const blocked = pgIsLaunchBlocked()

    // 게임 시작 버튼 모양
    if (blocked) {
        pgLaunchButton.classList.add('pgBlocked')
        pgLaunchButton.textContent = '점검 중'
    } else if (pgLaunchButton.classList.contains('pgBlocked')) {
        pgLaunchButton.classList.remove('pgBlocked')
        pgLaunchButton.innerHTML = pgLaunchButtonHTML
    }

    // 배너. 점검으로 게임 시작을 막는 동안에는 닫아도 다시 보여 줍니다.
    if (notice == null || pgIsNoticeExpired(notice) || (!blocked && pgIsNoticeDismissed(notice))) {
        pgAlert.removeAttribute('open')
        pgAlert.innerHTML = ''
        return
    }

    let when = ''
    if (notice.start != null && notice.end != null) {
        when = `${pgNoticeTimeText(notice.start)} ~ ${pgNoticeTimeText(notice.end)}`
    } else if (notice.start != null) {
        when = `${pgNoticeTimeText(notice.start)}부터`
    } else if (notice.end != null) {
        when = `${pgNoticeTimeText(notice.end)}까지`
    }

    const label = { info: '안내', warning: '주의', maintenance: '점검' }[notice.type]
    pgAlert.dataset.type = notice.type
    pgAlert.innerHTML = `
        <span class="pgAlertTag">${blocked ? '점검 중' : label}</span>
        <div class="pgAlertBody">
            ${notice.title ? `<b class="pgAlertTitle">${pgEsc(notice.title)}</b>` : ''}
            <span class="pgAlertMsg">${pgEsc(notice.message)}</span>
            ${when ? `<span class="pgAlertWhen">${pgEsc(when)}</span>` : ''}
        </div>
        ${notice.link ? `<a class="pgAlertLink" href="${pgEsc(notice.link)}">자세히 보기</a>` : ''}
        ${blocked ? '' : '<button class="pgAlertClose" title="닫기">✕</button>'}
    `
    pgAlert.setAttribute('open', '')

    const closeButton = pgAlert.querySelector('.pgAlertClose')
    if (closeButton != null) {
        closeButton.onclick = () => {
            localStorage.setItem(PENGUIN_NOTICE_DISMISS_KEY, notice.id)
            renderPenguinNotice()
        }
    }
}

async function refreshPenguinNotice() {
    try {
        const res = await fetch(`${PENGUIN_NOTICE_URL}?t=${Date.now()}`, { cache: 'no-store' })
        if (res.status === 404) {
            // 파일이 없으면 공지가 없는 것으로 봅니다.
            pgAlertNotice = null
        } else if (res.ok) {
            pgAlertNotice = pgParseNotice(await res.json())
        } else {
            throw new Error(`HTTP ${res.status}`)
        }
    } catch (err) {
        // 일시적으로 못 불러오면 마지막으로 받은 공지를 그대로 유지합니다.
        console.warn('[PenguinNotice] 공지를 불러오지 못했습니다.', err)
    }
    renderPenguinNotice()
}

// 점검 중에는 게임 시작을 막고 안내창을 띄웁니다.
// landing.js의 실행 처리보다 먼저 받도록 capture 단계에서 가로챕니다.
pgLaunchButton.addEventListener('click', (e) => {
    if (!pgIsLaunchBlocked()) {
        return
    }
    e.stopImmediatePropagation()
    e.preventDefault()

    const notice = pgAlertNotice
    let desc = pgEsc(notice.message)
    if (notice.end != null) {
        desc += `<br><br>점검 종료 예정: <b>${pgEsc(pgNoticeTimeText(notice.end))}</b>`
    }
    setOverlayContent(notice.title ? pgEsc(notice.title) : '서버 점검 중', desc, '확인')
    setOverlayHandler(null)
    toggleOverlay(true)
}, true)

refreshPenguinNotice()
// 공지는 1분마다 다시 불러오고, 시작·종료 시각은 15초마다 다시 확인합니다.
setInterval(refreshPenguinNotice, 60 * 1000)
setInterval(renderPenguinNotice, 15 * 1000)

/* -------------------------------------------------------------------------- */
/* 런처 업데이트 배너                                                          */
/* -------------------------------------------------------------------------- */

const pgUpdate = document.getElementById('pgUpdate')
// 닫기를 누른 버전. 런처를 다시 켜기 전까지는 같은 버전 알림을 다시 띄우지 않습니다.
let pgUpdateDismissedVersion = null

function showPenguinUpdateBanner(info) {
    const version = info?.version != null ? String(info.version) : ''
    if (version !== '' && version === pgUpdateDismissedVersion) {
        return
    }

    // macOS는 자동 설치가 안 되므로 설치 파일 다운로드 페이지를 엽니다.
    const isMacDownload = typeof info?.darwindownload === 'string'
    const actionLabel = isMacDownload ? '다운로드' : '재시작'
    const message = isMacDownload
        ? '새 버전이 출시되었습니다. 설치 파일을 다운로드하여 설치하시기 바랍니다.'
        : '새 버전이 다운로드되었습니다. 재시작 시 적용되며, 런처 종료 시 자동으로 설치됩니다.'

    pgUpdate.innerHTML = `
        <span class="pgAlertTag">업데이트</span>
        <div class="pgAlertBody">
            <b class="pgAlertTitle">런처 업데이트${version ? ` v${pgEsc(version)}` : ''}</b>
            <span class="pgAlertMsg">${message}</span>
        </div>
        <button class="pgAlertLink">${actionLabel}</button>
        <button class="pgAlertClose" title="닫기">✕</button>
    `
    pgUpdate.setAttribute('open', '')

    pgUpdate.querySelector('.pgAlertLink').onclick = () => {
        if (isMacDownload) {
            shell.openExternal(info.darwindownload)
        } else if (isDev) {
            console.warn('[PenguinUpdate] 개발 모드에서는 업데이트를 설치할 수 없습니다.')
        } else {
            ipcRenderer.send('autoUpdateAction', 'installUpdateNow')
        }
    }
    pgUpdate.querySelector('.pgAlertClose').onclick = () => {
        pgUpdateDismissedVersion = version
        pgUpdate.removeAttribute('open')
    }
}

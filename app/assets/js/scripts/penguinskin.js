/**
 * 펭귄서버 런처: 스킨 · 망토 변경 창.
 *
 * penguin.js 다음에 불러옵니다. 계정 메뉴의 "스킨 · 망토 변경"에서 열립니다.
 * - 3D 미리보기: skinview3d
 * - 저장: Minecraft 공식 프로필 API (app/assets/js/skinapi.js)
 */

// 이 묶음 파일은 환경에 따라 module.exports 대신 전역 변수(skinview3d)로 등록되므로 둘 다 확인합니다.
const pgSkinView3d = (() => {
    const loaded = require('skinview3d/bundles/skinview3d.bundle.js')
    return loaded.SkinViewer ? loaded : globalThis.skinview3d
})()
const PenguinSkinApi = require('./assets/js/skinapi')

const pgSkinModal = document.getElementById('pgSkinModal')
const pgSkinCanvas = document.getElementById('pgSkinCanvas')
const pgSkinStatus = document.getElementById('pgSkinStatus')
const pgSkinApply = document.getElementById('pgSkinApply')
const pgSkinFileInput = document.getElementById('pgSkinFileInput')
const pgSkinFileName = document.getElementById('pgSkinFileName')
const pgCapeList = document.getElementById('pgCapeList')

let pgSkinViewer = null
// 창을 열 때 불러온 값과, 사용자가 고른 값을 따로 둡니다. 둘이 다를 때만 저장 요청을 보냅니다.
const pgSkinState = {
    loading: false,
    saving: false,
    currentSkin: null,      // Buffer: 지금 계정에 적용된 스킨
    newSkin: null,          // Buffer: 새로 고른 PNG
    originalVariant: 'classic',
    variant: 'classic',
    originalCapeId: null,
    capeId: null,
    capes: []               // [{ id, alias, dataUrl }]
}

function pgPngDataUrl(buffer) {
    return `data:image/png;base64,${buffer.toString('base64')}`
}

function pgLoadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error('이미지를 읽지 못했습니다.'))
        img.src = src
    })
}

function setPenguinSkinStatus(text, type = '') {
    pgSkinStatus.textContent = text
    pgSkinStatus.setAttribute('type', type)
}

function refreshPenguinSkinControls() {
    document.querySelectorAll('.pgSkinModel').forEach((b) => {
        b.toggleAttribute('selected', b.dataset.variant === pgSkinState.variant)
    })
    pgCapeList.querySelectorAll('.pgCape').forEach((b) => {
        b.toggleAttribute('selected', (b.dataset.capeId || null) === pgSkinState.capeId)
    })

    const changed = pgSkinState.newSkin != null
        || pgSkinState.variant !== pgSkinState.originalVariant
        || pgSkinState.capeId !== pgSkinState.originalCapeId
    pgSkinApply.disabled = pgSkinState.loading || pgSkinState.saving || !changed
}

/* -------------------------------------------------------------------------- */
/* 3D 미리보기                                                                 */
/* -------------------------------------------------------------------------- */

function ensurePenguinSkinViewer() {
    if (pgSkinViewer == null) {
        pgSkinViewer = new pgSkinView3d.SkinViewer({
            canvas: pgSkinCanvas,
            width: 250,
            height: 330
        })
        pgSkinViewer.animation = new pgSkinView3d.WalkingAnimation()
        pgSkinViewer.animation.speed = 0.6
        pgSkinViewer.zoom = 0.85
        pgSkinViewer.controls.enableZoom = false
    }
    pgSkinViewer.renderPaused = false
    return pgSkinViewer
}

async function updatePenguinSkinPreview() {
    const viewer = ensurePenguinSkinViewer()
    const skin = pgSkinState.newSkin || pgSkinState.currentSkin

    if (skin != null) {
        await viewer.loadSkin(pgPngDataUrl(skin), { model: pgSkinState.variant === 'slim' ? 'slim' : 'default' })
    }

    const cape = pgSkinState.capes.find((c) => c.id === pgSkinState.capeId)
    if (cape != null) {
        await viewer.loadCape(cape.dataUrl)
    } else {
        viewer.loadCape(null)
    }
}

/* -------------------------------------------------------------------------- */
/* 망토 목록                                                                   */
/* -------------------------------------------------------------------------- */

// 망토 텍스처(64×32)에서 앞면(10×16)만 잘라 썸네일을 만듭니다.
async function penguinCapeThumb(dataUrl) {
    const img = await pgLoadImage(dataUrl)
    const scale = img.width / 64
    const canvas = document.createElement('canvas')
    canvas.width = 30
    canvas.height = 48
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(img, 1 * scale, 1 * scale, 10 * scale, 16 * scale, 0, 0, 30, 48)
    return canvas.toDataURL()
}

async function renderPenguinCapes() {
    pgCapeList.innerHTML = ''

    const none = document.createElement('button')
    none.className = 'pgCape'
    none.dataset.capeId = ''
    none.innerHTML = '<span class="pgCapeThumb pgCapeNone">&#10005;</span><span class="pgCapeName">없음</span>'
    none.onclick = () => selectPenguinCape(null)
    pgCapeList.appendChild(none)

    for (const cape of pgSkinState.capes) {
        const button = document.createElement('button')
        button.className = 'pgCape'
        button.dataset.capeId = cape.id
        button.title = cape.alias
        button.innerHTML = `<img class="pgCapeThumb" src="${await penguinCapeThumb(cape.dataUrl)}" alt=""><span class="pgCapeName"></span>`
        button.querySelector('.pgCapeName').textContent = cape.alias
        button.onclick = () => selectPenguinCape(cape.id)
        pgCapeList.appendChild(button)
    }

    if (!pgSkinState.capes.length) {
        pgCapeList.insertAdjacentHTML('beforeend', '<span class="pgCapeEmpty">가지고 있는 망토가 없습니다.</span>')
    }
}

function selectPenguinCape(capeId) {
    if (pgSkinState.loading || pgSkinState.saving) {
        return
    }
    pgSkinState.capeId = capeId
    refreshPenguinSkinControls()
    updatePenguinSkinPreview().catch(() => {})
}

/* -------------------------------------------------------------------------- */
/* 창 열기 · 불러오기                                                           */
/* -------------------------------------------------------------------------- */

async function loadPenguinSkinProfile() {
    const account = ConfigManager.getSelectedAccount()
    if (account == null || account.type !== 'microsoft') {
        throw new Error('마이크로소프트 계정으로 로그인해야 스킨을 바꿀 수 있습니다.')
    }

    const valid = await AuthManager.validateSelected()
    if (!valid) {
        throw new Error('로그인이 만료되었습니다. 계정을 다시 로그인해 주세요.')
    }

    const profile = await PenguinSkinApi.getProfile(ConfigManager.getSelectedAccount().accessToken)
    const activeSkin = (profile.skins || []).find((s) => s.state === 'ACTIVE') || (profile.skins || [])[0]
    const activeCape = (profile.capes || []).find((c) => c.state === 'ACTIVE')

    pgSkinState.currentSkin = activeSkin ? await PenguinSkinApi.downloadTexture(activeSkin.url) : null
    pgSkinState.originalVariant = activeSkin && String(activeSkin.variant).toLowerCase() === 'slim' ? 'slim' : 'classic'
    pgSkinState.variant = pgSkinState.originalVariant
    pgSkinState.originalCapeId = activeCape ? activeCape.id : null
    pgSkinState.capeId = pgSkinState.originalCapeId
    pgSkinState.capes = await Promise.all((profile.capes || []).map(async (c) => ({
        id: c.id,
        alias: c.alias || '망토',
        dataUrl: pgPngDataUrl(await PenguinSkinApi.downloadTexture(c.url))
    })))
}

async function openPenguinSkinEditor() {
    pgSkinModal.setAttribute('open', '')
    pgSkinState.newSkin = null
    pgSkinFileInput.value = ''
    pgSkinFileName.textContent = '현재 스킨'
    pgSkinState.loading = true
    refreshPenguinSkinControls()
    setPenguinSkinStatus('스킨 정보를 불러오는 중…')

    try {
        await loadPenguinSkinProfile()
        await renderPenguinCapes()
        await updatePenguinSkinPreview()
        setPenguinSkinStatus('')
    } catch (err) {
        console.warn('[Penguin] 스킨 정보를 불러오지 못했습니다.', err)
        setPenguinSkinStatus(err.message || '스킨 정보를 불러오지 못했습니다.', 'error')
    } finally {
        pgSkinState.loading = false
        refreshPenguinSkinControls()
    }
}

function closePenguinSkinEditor() {
    if (pgSkinState.saving) {
        return
    }
    pgSkinModal.removeAttribute('open')
    if (pgSkinViewer != null) {
        pgSkinViewer.renderPaused = true
    }
}

/* -------------------------------------------------------------------------- */
/* 파일 · 모델 선택                                                             */
/* -------------------------------------------------------------------------- */

document.getElementById('pgSkinFileButton').onclick = () => {
    if (!pgSkinState.loading && !pgSkinState.saving) {
        pgSkinFileInput.click()
    }
}

pgSkinFileInput.onchange = async () => {
    const file = pgSkinFileInput.files[0]
    if (file == null) {
        return
    }

    try {
        const buffer = Buffer.from(await file.arrayBuffer())
        const img = await pgLoadImage(pgPngDataUrl(buffer))
        if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) {
            setPenguinSkinStatus('스킨은 64×64 또는 64×32 크기의 PNG 파일이어야 합니다.', 'error')
            pgSkinFileInput.value = ''
            return
        }

        pgSkinState.newSkin = buffer
        pgSkinFileName.textContent = file.name
        setPenguinSkinStatus('')
        refreshPenguinSkinControls()
        await updatePenguinSkinPreview()
    } catch (err) {
        setPenguinSkinStatus('이미지를 읽지 못했습니다. PNG 파일인지 확인해 주세요.', 'error')
    }
}

document.querySelectorAll('.pgSkinModel').forEach((b) => {
    b.onclick = () => {
        if (pgSkinState.loading || pgSkinState.saving) {
            return
        }
        pgSkinState.variant = b.dataset.variant
        refreshPenguinSkinControls()
        updatePenguinSkinPreview().catch(() => {})
    }
})

/* -------------------------------------------------------------------------- */
/* 적용                                                                        */
/* -------------------------------------------------------------------------- */

// 스킨 이미지에서 얼굴(+모자 레이어)을 잘라 계정 카드 아바타로 씁니다.
async function penguinFaceDataUrl(buffer) {
    const img = await pgLoadImage(pgPngDataUrl(buffer))
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 64
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64)
    ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64)
    return canvas.toDataURL()
}

pgSkinApply.onclick = async () => {
    pgSkinState.saving = true
    refreshPenguinSkinControls()
    setPenguinSkinStatus('적용하는 중…')

    try {
        const valid = await AuthManager.validateSelected()
        if (!valid) {
            throw new Error('로그인이 만료되었습니다. 계정을 다시 로그인해 주세요.')
        }
        const token = ConfigManager.getSelectedAccount().accessToken

        const skinChanged = pgSkinState.newSkin != null || pgSkinState.variant !== pgSkinState.originalVariant
        if (skinChanged) {
            // 모델만 바꾼 경우에도 API는 이미지를 함께 보내야 하므로 현재 스킨을 다시 올립니다.
            const buffer = pgSkinState.newSkin || pgSkinState.currentSkin
            if (buffer == null) {
                throw new Error('올릴 스킨 파일을 먼저 골라 주세요.')
            }
            await PenguinSkinApi.uploadSkin(token, buffer, pgSkinState.variant)
            pgSkinState.currentSkin = buffer
            pgSkinState.newSkin = null
            pgSkinState.originalVariant = pgSkinState.variant
            pgSkinFileName.textContent = '현재 스킨'
            pgSkinFileInput.value = ''
            document.getElementById('avatarContainer').style.backgroundImage = `url('${await penguinFaceDataUrl(buffer)}')`
        }

        if (pgSkinState.capeId !== pgSkinState.originalCapeId) {
            await PenguinSkinApi.setActiveCape(token, pgSkinState.capeId)
            pgSkinState.originalCapeId = pgSkinState.capeId
        }

        setPenguinSkinStatus('적용했어요! 게임에는 다음 접속부터 반영됩니다.', 'success')
    } catch (err) {
        console.warn('[Penguin] 스킨 적용 실패', err)
        setPenguinSkinStatus(err.message || '적용하지 못했습니다.', 'error')
    } finally {
        pgSkinState.saving = false
        refreshPenguinSkinControls()
    }
}

/* -------------------------------------------------------------------------- */
/* 닫기                                                                        */
/* -------------------------------------------------------------------------- */

document.getElementById('pgSkinClose').onclick = closePenguinSkinEditor

pgSkinModal.addEventListener('click', (e) => {
    if (e.target === pgSkinModal) {
        closePenguinSkinEditor()
    }
})

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pgSkinModal.hasAttribute('open')) {
        closePenguinSkinEditor()
    }
})

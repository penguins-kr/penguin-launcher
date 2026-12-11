/**
 * 펭귄서버 기본 게임 설정.
 *
 * 배포 파일로 받은 인스턴스 안의 penguin-defaults 폴더 내용을,
 * 게임 폴더에 같은 이름의 파일이 "없을 때만" 복사합니다.
 * 처음 설치한 유저는 기본 설정(언어, GUI 배율 등)으로 시작하고,
 * 이후 유저가 바꾼 설정은 덮어쓰지 않습니다.
 *
 * penguin-defaults 폴더 자체는 런처가 실행할 때마다 배포 파일과 맞추므로,
 * 기본값을 바꾸려면 Nebula의 servers/<서버>/files/penguin-defaults 안의 파일만 고치면 됩니다.
 */

const fs = require('fs-extra')
const path = require('path')
const { LoggerUtil } = require('helios-core')

const logger = LoggerUtil.getLogger('PenguinDefaults')

const DEFAULTS_DIR = 'penguin-defaults'

async function copyMissing(srcDir, destDir, copied) {
    const entries = await fs.readdir(srcDir, { withFileTypes: true })
    for (const entry of entries) {
        const src = path.join(srcDir, entry.name)
        const dest = path.join(destDir, entry.name)

        if (entry.isDirectory()) {
            await copyMissing(src, dest, copied)
        } else if (entry.isFile() && !(await fs.pathExists(dest))) {
            await fs.ensureDir(destDir)
            await fs.copy(src, dest)
            copied.push(dest)
        }
    }
}

/**
 * 게임 폴더에 없는 기본 설정 파일을 복사합니다. 실패해도 게임 실행은 막지 않습니다.
 *
 * @param {string} gameDir 서버 인스턴스 폴더 (예: .penguinlauncher/instances/penguin-26.1.2)
 */
exports.applyDefaults = async function(gameDir) {
    const srcDir = path.join(gameDir, DEFAULTS_DIR)
    try {
        if (!(await fs.pathExists(srcDir))) {
            return
        }
        const copied = []
        await copyMissing(srcDir, gameDir, copied)
        if (copied.length > 0) {
            logger.info(`Applied default game settings: ${copied.map(p => path.relative(gameDir, p)).join(', ')}`)
        }
    } catch (err) {
        logger.error('Failed to apply default game settings.', err)
    }
}

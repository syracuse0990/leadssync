// Offline renderer. Only the MP4 and poster ship to visitors.
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fps = 30
const tmp = await mkdtemp(join(tmpdir(), 'leadssync-tour-'))
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
let encoder

async function prepare() {
  const page = await browser.newPage({
    viewport: { width: 1260, height: 640 },
    deviceScaleFactor: 1.5,
    locale: 'en-US',
    timezoneId: 'UTC',
  })
  page.on('pageerror', (err) => console.error(err.message))
  await page.clock.setFixedTime(new Date('2026-12-18T12:00:00Z'))
  await page.goto(server.resolvedUrls.local[0] + 'tour.html', { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    // Use the actual rendered card geometry so its landing matches the next lane.
    await document.fonts.ready
    const [first, second] = document.querySelectorAll('.lane')
    const card = first.querySelector('[data-task="web-18"]')
    const style = document.getElementById('frame').style
    style.setProperty(
      '--lane-step',
      second.getBoundingClientRect().x - first.getBoundingClientRect().x + 'px',
    )
    style.setProperty(
      '--card-step',
      card.nextElementSibling.getBoundingClientRect().y - card.getBoundingClientRect().y + 'px',
    )
  })
  const session = await page.context().newCDPSession(page)
  async function capture(time, format = 'jpeg') {
    await page.evaluate(async (seconds) => {
      window.seek(seconds)
      await Promise.all([...document.images].filter((img) => !img.complete).map((img) => img.decode()))
    }, time)
    const { data } = await session.send('Page.captureScreenshot', {
      format,
      quality: format === 'webp' ? 88 : 97,
      optimizeForSpeed: true,
      clip: { x: 0, y: 0, width: 1260, height: 640, scale: 1.5 },
    })
    return Buffer.from(data, 'base64')
  }
  return { page, capture }
}

try {
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome' })
  const { page, capture } = await prepare()
  const { chapters, chapterSeconds } = await page.evaluate(() => ({
    chapters: window.chapters,
    chapterSeconds: window.chapterSeconds,
  }))
  const frames = chapters.length * chapterSeconds * fps
  const marks = chapters.map((title, i) =>
    [
      '[CHAPTER]',
      'TIMEBASE=1/1000',
      'START=' + i * chapterSeconds * 1000,
      'END=' + (i + 1) * chapterSeconds * 1000,
      'title=' + title,
    ].join('\n'),
  )
  await writeFile(
    join(tmp, 'chapters.txt'),
    ';FFMETADATA1\ntitle=LeadsSync product tour\n' + marks.join('\n'),
  )
  await writeFile(join(tmp, 'tour.webp'), await capture(0, 'webp'))
  const cameras = [{ capture }, await prepare(), await prepare()]
  encoder = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-c:v',
      'mjpeg',
      '-i',
      'pipe:0',
      '-f',
      'ffmetadata',
      '-i',
      join(tmp, 'chapters.txt'),
      '-map_metadata',
      '1',
      '-map_chapters',
      '1',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-vf',
      'scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-g',
      String(chapterSeconds * fps),
      '-sc_threshold',
      '0',
      '-movflags',
      '+faststart',
      join(tmp, 'tour.mp4'),
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  const exit = once(encoder, 'close')
  for (let i = 0; i < frames; i += cameras.length) {
    if (i % (chapterSeconds * fps) === 0) console.log('Rendering', chapters[i / (chapterSeconds * fps)])
    const batch = await Promise.all(
      cameras.slice(0, frames - i).map(({ capture }, j) => capture((i + j) / fps)),
    )
    for (const frame of batch) {
      if (!encoder.stdin.write(frame)) await once(encoder.stdin, 'drain')
    }
  }
  encoder.stdin.end()
  const [code] = await exit
  if (code !== 0) throw new Error('FFmpeg exited with code ' + code)
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    join(tmp, 'tour.mp4'),
    '-vf',
    'scale=1008:512:flags=lanczos',
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '19',
    '-g',
    String(chapterSeconds * fps),
    '-sc_threshold',
    '0',
    '-movflags',
    '+faststart',
    join(tmp, 'tour-mobile.mp4'),
  ])
  for (const asset of ['tour.mp4', 'tour-mobile.mp4', 'tour.webp']) {
    await copyFile(join(tmp, asset), join('public', 'leadssync-' + asset))
  }
  console.log('Rendered', frames, 'frames')
} finally {
  encoder?.kill()
  await browser?.close()
  await server.close()
  await rm(tmp, { recursive: true, force: true })
}

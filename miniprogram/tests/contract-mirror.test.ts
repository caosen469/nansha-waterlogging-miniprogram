// 契约镜像防漂移测试：miniprogram/lib/* 必须与 Web 前端单一真值源逐字节一致。
// 改 frontend/src/types.ts 或 labels.ts 后，需同步复制到 miniprogram/lib/（见 README）。
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const mirrorTypes = readFileSync(new URL('../lib/types.ts', import.meta.url), 'utf8')
const sourceTypes = readFileSync(new URL('../../frontend/src/types.ts', import.meta.url), 'utf8')
const mirrorLabels = readFileSync(new URL('../lib/labels.ts', import.meta.url), 'utf8')
const sourceLabels = readFileSync(new URL('../../frontend/src/labels.ts', import.meta.url), 'utf8')

describe('契约镜像与 Web 前端单一真值源一致', () => {
  it('lib/types.ts 与 frontend/src/types.ts 逐字节一致', () => {
    expect(mirrorTypes).toBe(sourceTypes)
  })

  it('lib/labels.ts 与 frontend/src/labels.ts 逐字节一致', () => {
    expect(mirrorLabels).toBe(sourceLabels)
  })
})
